//! The narrow provider bridge: ONE command (`lb_bridge`) reachable from the
//! provider webview, granted via a capability that contains nothing else.
//!
//! The page may only ever report: hello, ready, login_state, assistant_message,
//! rpc_result. It can NEVER read or write files — all file/tool work flows from
//! the agent loop (Rust) to the page via eval, never the other way around.
//!
//! Security: every bridge message is bound to a per-mount random nonce and a
//! host allowlist. RPC results and assistant messages are restricted to the
//! provider's primary origin; auth hosts may only report load/login state.

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use serde_json::Value;
use tauri::{Manager, State};
use tokio::sync::oneshot;

pub const MAX_BRIDGE_MSG: usize = 512 * 1024;

/// Only these message types may arrive from the provider page. Anything else
/// is rejected — file operations from the page were removed (CC-B2/A2): the
/// page is untrusted https content and must never touch the workspace.
/// `watch_state` is metadata-only lifecycle diagnostics from the response
/// watch (phase/reason booleans — never page text). `response_error` reports
/// that the provider page ended generation without producing an assistant
/// reply (page-side error/interruption), so the wait fails honestly instead of
/// running to the full response deadline.
pub const ALLOWED_TYPES: &[&str] = &[
    "hello",
    "ready",
    "login_state",
    "assistant_message",
    // Display-only streaming preview (capped tail); never parsed as a reply.
    "assistant_partial",
    "rpc_result",
    "watch_state",
    "response_error",
    // v1.6.0 human verification & session recovery + v1.5.0 attachment
    // progress: metadata-only notices (no page or prompt text) surfaced to
    // the user so automation pauses instead of clicking through walls.
    "human_verification_required",
    "session_expired",
    "attachment_progress",
];

/// A6: the managed sign-in popup (popup::POPUP_LABEL) may ONLY speak the
/// popup protocol. The popup page is untrusted auth content: it can never
/// report ready / login_state / assistant pushes, so a captured popup page
/// cannot forge provider traffic even if it guesses the popup nonce.
pub const POPUP_TYPES: &[&str] = &["popup_close", "open_popup", "popup_relay"];

/// Which message types a webview label may send to the bridge. The provider
/// page speaks the runtime protocol; the sign-in popup speaks only the popup
/// protocol; every other label (the app UI, any future webview) may not speak
/// at all.
pub fn types_for_label(label: &str) -> Option<&'static [&'static str]> {
    match label {
        "provider" => Some(ALLOWED_TYPES),
        crate::popup::POPUP_LABEL => Some(POPUP_TYPES),
        _ => None,
    }
}

static SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Default)]
pub struct BridgeHub {
    /// id -> (nonce, sender) for pending long-lived RPCs.
    pub pending: Mutex<HashMap<String, (String, oneshot::Sender<Value>)>>,
    /// Bounded ring of recently cancelled RPC ids, so a LATE result for a
    /// cancelled/timed-out call is diagnosed as exactly that instead of being
    /// misreported as an unknown id or a nonce problem.
    recent_cancelled: Mutex<VecDeque<String>>,
    /// Per-mount nonce, set by webprov on every mount. Re-randomized so a page
    /// captured before a remount cannot answer afterwards.
    pub nonce: Mutex<String>,
    /// A6: per-popup nonce for the managed sign-in webview. Rotated whenever
    /// a popup opens, so a page captured from a closed popup cannot keep
    /// speaking the popup protocol.
    popup_nonce: Mutex<String>,
    /// Current mount's origin policy; cleared on unmount.
    origin: Mutex<Option<BridgeOrigin>>,
    /// A6: the popup's origin policy — the same allowlist as the provider
    /// mount, tracked separately so closing the popup can revoke it without
    /// touching the live provider policy.
    popup_origin: Mutex<Option<BridgeOrigin>>,
    /// Bounded ring of recent bridge events for diagnostics (bug reports).
    pub log: Mutex<Vec<String>>,
    pub log_path: Mutex<Option<PathBuf>>,
    pub log_write_error: Mutex<Option<String>>,
}

#[derive(Clone)]
struct BridgeOrigin {
    adapter_url: String,
    primary_host: String,
    auth_domains: Vec<String>,
}

impl BridgeHub {
    /// Rotate the per-mount nonce (called on every webview mount).
    pub fn new_nonce(&self) -> String {
        let n = format!("n{:032x}", uuid::Uuid::new_v4().as_u128());
        *self.nonce.lock().unwrap() = n.clone();
        self.note(format!("nonce rotated ({})", &n[..8]));
        n
    }

    pub fn current_nonce(&self) -> String {
        self.nonce.lock().unwrap().clone()
    }

    pub fn set_origin(&self, adapter_url: &str, primary_host: &str, auth_domains: &[String]) {
        *self.origin.lock().unwrap() = Some(BridgeOrigin {
            adapter_url: adapter_url.to_string(),
            primary_host: primary_host.to_string(),
            auth_domains: auth_domains.to_vec(),
        });
    }

    pub fn clear_origin(&self) {
        *self.origin.lock().unwrap() = None;
        // A6: the sign-in popup belongs to the provider session — revoking the
        // mount's origin policy revokes the popup protocol with it, so a
        // popup outliving its provider mount cannot keep speaking.
        self.clear_popup();
    }

    /// A6: the live provider mount's origin policy, so the managed sign-in
    /// popup can share the same allowlist. None while no provider is mounted.
    pub fn provider_policy(&self) -> Option<(String, String, Vec<String>)> {
        self.origin
            .lock()
            .unwrap()
            .as_ref()
            .map(|origin| {
                (
                    origin.adapter_url.clone(),
                    origin.primary_host.clone(),
                    origin.auth_domains.clone(),
                )
            })
    }

    /// A6: rotate the popup nonce. Called when a managed popup opens.
    pub fn new_popup_nonce(&self) -> String {
        let n = format!("n{:032x}", uuid::Uuid::new_v4().as_u128());
        *self.popup_nonce.lock().unwrap() = n.clone();
        self.note(format!("popup nonce rotated ({})", &n[..8]));
        n
    }

    pub fn current_popup_nonce(&self) -> String {
        self.popup_nonce.lock().unwrap().clone()
    }

    /// A6: the popup shares the provider mount's allowlist.
    pub fn set_popup_origin(&self, adapter_url: &str, primary_host: &str, auth_domains: &[String]) {
        *self.popup_origin.lock().unwrap() = Some(BridgeOrigin {
            adapter_url: adapter_url.to_string(),
            primary_host: primary_host.to_string(),
            auth_domains: auth_domains.to_vec(),
        });
    }

    /// A6: revoke the popup protocol entirely (window closed or provider
    /// unmounted). Kills both the origin policy and the nonce.
    pub fn clear_popup(&self) {
        *self.popup_origin.lock().unwrap() = None;
        *self.popup_nonce.lock().unwrap() = String::new();
    }

    fn popup_origin_allowed(&self, url: &tauri::Url) -> bool {
        self.popup_origin
            .lock()
            .unwrap()
            .as_ref()
            .map(|origin| {
                crate::webprov::provider_url_allowed(
                    url,
                    &origin.adapter_url,
                    &origin.primary_host,
                    &origin.auth_domains,
                    false,
                )
            })
            .unwrap_or(false)
    }

    /// A6: caller policy check for the managed-popup command — same allowlist
    /// the bridge applies to provider messages. Public so the dedicated
    /// `ui_open_signin_popup` command can validate its engine-truth caller.
    pub fn origin_allowed(&self, url: &tauri::Url, primary_only: bool) -> bool {
        self.origin
            .lock()
            .unwrap()
            .as_ref()
            .map(|origin| {
                crate::webprov::provider_url_allowed(
                    url,
                    &origin.adapter_url,
                    &origin.primary_host,
                    &origin.auth_domains,
                    primary_only,
                )
            })
            .unwrap_or(false)
    }

    /// Only the provider's own origin may establish an authenticated session.
    /// Auth hosts may report loading/signed-out/challenge, never `logged_in`.
    pub fn primary_origin_allowed(&self, url: &tauri::Url) -> bool {
        self.origin_allowed(url, true)
    }

    /// Upper bound for one persisted bridge line. The ring is 200 lines, so
    /// the whole file stays below ~400 KiB even with hostile page input.
    const MAX_NOTE_CHARS: usize = 2048;

    pub(crate) fn note(&self, line: String) {
        // AIQ-1 Track D: the bridge log is a persisted diagnostics sink, so
        // every line passes the same redaction as the main log before it is
        // stored, and no line can exceed the per-line cap. Page-controlled
        // text (login reasons, watch notes) previously landed here raw.
        let stamped = format!(
            "[{}] {}",
            crate::history::now_ms(),
            crate::app_log::redact(&line)
        );
        {
            let mut log = self.log.lock().unwrap();
            let mut bounded = stamped;
            if bounded.len() > Self::MAX_NOTE_CHARS {
                // Truncate on a char boundary; fall back to a byte cut that is
                // checked against the string's length, never a raw index.
                let mut cut = Self::MAX_NOTE_CHARS;
                while cut > 0 && !bounded.is_char_boundary(cut) {
                    cut -= 1;
                }
                bounded.truncate(cut);
                bounded.push('…');
            }
            log.push(bounded);
            if log.len() > 200 {
                let over = log.len() - 200;
                log.drain(..over);
            }
        }
        self.persist_log();
    }

    pub fn set_log_path(&self, path: PathBuf) {
        *self.log_path.lock().unwrap() = Some(path);
        self.persist_log();
    }

    fn persist_log(&self) {
        let path = self.log_path.lock().unwrap().clone();
        let Some(path) = path else { return };
        let contents = self.log.lock().unwrap().join("\n");
        let result = path
            .parent()
            .map(std::fs::create_dir_all)
            .unwrap_or_else(|| Ok(()))
            .and_then(|()| std::fs::write(path, contents));
        *self.log_write_error.lock().unwrap() = result.err().map(|e| e.to_string());
    }

    pub fn log_path(&self) -> Option<PathBuf> {
        self.log_path.lock().unwrap().clone()
    }

    pub fn log_write_error(&self) -> Option<String> {
        self.log_write_error.lock().unwrap().clone()
    }

    pub fn events(&self) -> Vec<String> {
        self.log.lock().unwrap().clone()
    }

    /// Register a pending RPC bound to the current nonce; returns (id, nonce, rx).
    /// The Rust side evals `window.__LB__.call(method, argJson, id, nonce)`.
    pub fn begin(&self) -> (String, String, oneshot::Receiver<Value>) {
        let id = format!("r{}", SEQ.fetch_add(1, Ordering::Relaxed));
        let nonce = self.current_nonce();
        let (tx, rx) = oneshot::channel();
        self.pending
            .lock()
            .unwrap()
            .insert(id.clone(), (nonce.clone(), tx));
        self.note(format!("rpc begin {id}"));
        (id, nonce, rx)
    }

    /// Resolve an RPC only if the id exists AND the nonce matches the mount.
    /// Failure diagnostics distinguish the three real cases:
    ///   - live id, wrong nonce      -> kept pending, "nonce mismatch"
    ///   - id cancelled/timed out    -> "late result for cancelled rpc"
    ///   - never seen                -> "unknown rpc id"
    pub fn resolve(&self, id: &str, nonce: &str, value: Value) -> bool {
        enum Case {
            Resolved(oneshot::Sender<Value>),
            NonceMismatch,
            LateCancelled,
            Unknown,
        }
        let case = {
            let mut p = self.pending.lock().unwrap();
            match p.get(id) {
                Some((n, _)) if n == nonce => Case::Resolved(p.remove(id).expect("just checked").1),
                Some(_) => Case::NonceMismatch,
                None => {
                    let mut recent = self.recent_cancelled.lock().unwrap();
                    if let Some(pos) = recent.iter().position(|c| c == id) {
                        recent.remove(pos);
                        Case::LateCancelled
                    } else {
                        Case::Unknown
                    }
                }
            }
        };
        match case {
            Case::Resolved(tx) => {
                self.note(format!("rpc resolve {id}"));
                let _ = tx.send(value);
                true
            }
            Case::NonceMismatch => {
                self.note(format!(
                    "rejected rpc_result id={id} (nonce mismatch; call kept pending)"
                ));
                false
            }
            Case::LateCancelled => {
                self.note(format!(
                    "late result for cancelled/timed-out rpc {id} (ignored; outcome stays unknown)"
                ));
                false
            }
            Case::Unknown => {
                self.note(format!("unknown rpc id {id} (ignored)"));
                false
            }
        }
    }

    pub fn cancel(&self, id: &str) {
        if self.pending.lock().unwrap().remove(id).is_some() {
            {
                let mut recent = self.recent_cancelled.lock().unwrap();
                recent.push_back(id.to_string());
                if recent.len() > 50 {
                    recent.pop_front();
                }
            }
            self.note(format!("rpc cancel {id}"));
        }
    }

    pub async fn wait(rx: oneshot::Receiver<Value>, timeout_ms: u64) -> Result<Value, String> {
        match tokio::time::timeout(std::time::Duration::from_millis(timeout_ms), rx).await {
            Ok(Ok(v)) => Ok(v),
            Ok(Err(_)) => Err("bridge channel dropped (webview closed?)".into()),
            Err(_) => Err("bridge timeout".into()),
        }
    }
}

#[derive(serde::Deserialize)]
struct BridgeMsg {
    t: String,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    nonce: Option<String>,
    #[serde(default)]
    v: Option<String>,
    // login_state / assistant_message extra fields arrive inside v as JSON.
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    state: Option<String>,
    #[serde(default)]
    reason: Option<String>,
    #[serde(default)]
    seq: Option<u64>,
    #[serde(default)]
    runtime_id: Option<String>,
    /// Per-send correlation ID generated by Rust and echoed by every push
    /// belonging to that send. Missing/stale IDs are rejected so a late reply
    /// from an earlier round can never satisfy a later wait.
    #[serde(default)]
    request_id: Option<String>,
    #[serde(default)]
    text: Option<String>,
    /// AIQ-2: monotonic page delivery marks (extract/completion/push),
    /// metadata only. Sanitized against a fixed stage allowlist before use.
    #[serde(default)]
    marks: Option<Vec<crate::delivery::DeliveryMarkRaw>>,
    // watch_state extra fields (metadata only).
    #[serde(default)]
    phase: Option<String>,
    #[serde(default)]
    note: Option<String>,
    #[serde(default)]
    reply_seen: Option<bool>,
    #[serde(default)]
    truncated: Option<bool>,
    // response_error extra fields (short category + bounded message; never
    // prompt or reply text).
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    message: Option<String>,
    // v1.5.0 / v1.6.0 notice extras (metadata only: verification kind/hint,
    // attachment index/total). Defaults keep older runtime pushes valid.
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    hint: Option<String>,
    #[serde(default)]
    index: Option<u64>,
    #[serde(default)]
    total: Option<u64>,
    // A6 popup protocol extras: the relayed postMessage payload (arbitrary
    // JSON, bounded by MAX_BRIDGE_MSG like every bridge message) and the
    // page-claimed source origin (diagnostics only; the relayed message's
    // origin is computed from the popup webview's real URL, never claimed).
    #[serde(default)]
    data: Option<Value>,
    #[serde(default)]
    source_origin: Option<String>,
}

/// The single intake command. Keep it boring: validate caller, parse, route.
#[tauri::command]
pub async fn lb_bridge(
    webview: tauri::Webview,
    hub: State<'_, std::sync::Arc<BridgeHub>>,
    msg: String,
) -> Result<Value, String> {
    // Only the provider webview and the managed sign-in popup may call this.
    // The ui webview ("hello" from local pages) was accepted before; that is
    // also home to demo-chat via app:// URLs — the demo adapter runs on the ui
    // webview as app:// content through the SAME provider label. Keep strictly
    // to the two provider surfaces, each with its own protocol.
    let label = webview.label().to_string();
    let Some(allowed_types) = types_for_label(&label) else {
        return Err(format!("lb_bridge: unexpected caller webview '{label}'"));
    };
    // A6: popup pages speak ONLY the popup protocol; the provider page
    // speaks the runtime protocol. The two sets are disjoint.
    let from_popup = label == crate::popup::POPUP_LABEL;
    if hub.log_path().is_none() {
        if let Ok(path) = webview
            .app_handle()
            .path()
            .app_data_dir()
            .map(|dir| dir.join(crate::app_log::BRIDGE_LOG_FILE))
        {
            hub.set_log_path(path);
        }
    }
    if msg.len() > MAX_BRIDGE_MSG {
        // Note but don't fail hard on size — reject politely.
        hub.note(format!("oversized message: {} bytes", msg.len()));
        return Err(format!(
            "lb_bridge: message exceeds {} bytes",
            MAX_BRIDGE_MSG
        ));
    }
    let parsed: BridgeMsg =
        serde_json::from_str(&msg).map_err(|e| format!("lb_bridge: bad message: {e}"))?;
    if !allowed_types.contains(&parsed.t.as_str()) {
        hub.note(format!("rejected message type '{}'", parsed.t));
        return Err(format!(
            "lb_bridge: message type '{}' is not allowed",
            parsed.t
        ));
    }
    let current_url = webview
        .url()
        .map_err(|e| format!("lb_bridge: could not read caller URL: {e}"))?;
    let primary_only = matches!(
        parsed.t.as_str(),
        "ready" | "assistant_message" | "assistant_partial" | "rpc_result" | "response_error"
    );
    // A6: the popup is validated against its own origin policy and its own
    // nonce — a popup page never learns the provider mount's nonce.
    if from_popup {
        if !hub.popup_origin_allowed(&current_url) {
            hub.note(format!(
                "rejected {} from disallowed popup origin {}",
                parsed.t,
                safe_url_origin(current_url.as_str())
            ));
            return Err(format!(
                "lb_bridge: message '{}' rejected from disallowed origin",
                parsed.t
            ));
        }
        if !nonce_matches(&hub.current_popup_nonce(), parsed.nonce.as_deref()) {
            hub.note(format!(
                "rejected {} with missing/stale popup nonce",
                parsed.t
            ));
            return Err(format!(
                "lb_bridge: message '{}' rejected (bad or missing nonce)",
                parsed.t
            ));
        }
    } else if !hub.origin_allowed(&current_url, primary_only) {
        hub.note(format!(
            "rejected {} from disallowed origin {}",
            parsed.t,
            safe_url_origin(current_url.as_str())
        ));
        return Err(format!(
            "lb_bridge: message '{}' rejected from disallowed origin",
            parsed.t
        ));
    } else {
        let expected_nonce = hub.current_nonce();
        if !nonce_matches(&expected_nonce, parsed.nonce.as_deref()) {
            hub.note(format!(
                "rejected {} with missing/stale mount nonce",
                parsed.t
            ));
            return Err(format!(
                "lb_bridge: message '{}' rejected (bad or missing nonce)",
                parsed.t
            ));
        }
    }
    match parsed.t.as_str() {
        "hello" => {
            hub.note(format!(
                "hello from {}",
                safe_url_origin(parsed.url.as_deref().unwrap_or_default())
            ));
            Ok(Value::Null)
        }
        // A2: the page may never read or write files — no file_op here.
        "ready" => {
            let runtime_id = parsed
                .runtime_id
                .as_deref()
                .ok_or("lb_bridge: ready missing runtime ID")?;
            if !(8..=128).contains(&runtime_id.len())
                || !runtime_id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            {
                return Err("lb_bridge: ready has invalid runtime ID".into());
            }
            hub.note("page ready".into());
            crate::webprov::on_page_ready(&webview.app_handle().clone(), runtime_id);
            Ok(Value::Null)
        }
        "login_state" => {
            let st = parsed.state.clone().unwrap_or_else(|| "unknown".into());
            let url = parsed.url.clone().unwrap_or_default();
            let reason = parsed.reason.clone().unwrap_or_default();
            hub.note(format!(
                "login_state {st} url={} reason={}",
                safe_url_origin(&url),
                // Page-controlled text: bounded before it reaches the log
                // ring even though note() applies a line-wide cap too.
                bounded_note(&reason)
            ));
            crate::webprov::on_login_state(
                &webview,
                &webview.app_handle().clone(),
                st,
                safe_url_origin(&url),
                reason,
            );
            Ok(Value::Null)
        }
        "assistant_message" => {
            // AIQ-2: receipt timestamp starts the Rust clock domain for the
            // delivery timeline (validation + seq gate + transcript emit).
            let received = std::time::Instant::now();
            let text = parsed.text.clone().unwrap_or_default();
            let seq = parsed.seq.unwrap_or(0);
            let runtime_id = parsed
                .runtime_id
                .as_deref()
                .ok_or("lb_bridge: assistant_message missing runtime ID")?;
            let request_id = parsed
                .request_id
                .as_deref()
                .ok_or("lb_bridge: assistant_message missing request ID")?;
            // B2: a foreign page (navigation inside the provider webview) does
            // not know the per-mount nonce; reject its pushes so it cannot
            // inject fake assistant replies into a running task.
            let nonce = parsed.nonce.clone().unwrap_or_default();
            if nonce.is_empty() || nonce != hub.current_nonce() {
                hub.note(format!(
                    "rejected assistant_message seq={seq} (bad/missing nonce)"
                ));
                return Err("lb_bridge: assistant_message rejected (bad or missing nonce)".into());
            }
            // AIQ-2: page delivery marks are metadata only and sanitized
            // before anything downstream sees them.
            let (marks, retries) = crate::delivery::sanitize_marks(parsed.marks.clone().unwrap_or_default());
            hub.note(format!(
                "assistant_message request={} seq={} len={} retries={received_retries} marks={marks_len}",
                short_id(request_id),
                seq,
                text.len(),
                received_retries = retries,
                marks_len = marks.len(),
            ));
            crate::webprov::on_assistant_message_timed(
                &webview,
                runtime_id,
                request_id,
                text,
                seq,
                received,
                marks,
            );
            Ok(Value::Null)
        }
        // Display-only preview of an in-progress reply. Carries no completion
        // semantics: the agent only consumes `assistant_message`.
        "assistant_partial" => {
            let text = parsed.text.clone().unwrap_or_default();
            let runtime_id = parsed
                .runtime_id
                .as_deref()
                .ok_or("lb_bridge: assistant_partial missing runtime ID")?;
            let request_id = parsed
                .request_id
                .as_deref()
                .ok_or("lb_bridge: assistant_partial missing request ID")?;
            hub.note(format!(
                "assistant_partial request={} len={} truncated={}",
                short_id(request_id),
                text.len(),
                parsed.truncated.unwrap_or(false)
            ));
            crate::webprov::on_assistant_partial(
                &webview,
                runtime_id,
                request_id,
                text,
                parsed.truncated.unwrap_or(false),
            );
            Ok(Value::Null)
        }
        // v1.5.0 / v1.6.0: metadata-only notices. They carry no page or prompt
        // text; they tell the user the automation is PAUSED and waiting for
        // them (consent wall / CAPTCHA / expired session) or how far the
        // attachment uploads got.
        "human_verification_required" => {
            let kind = parsed.kind.clone().unwrap_or_else(|| "unknown".to_string());
            let hint = parsed.hint.clone().unwrap_or_default();
            hub.note(format!("human_verification_required kind={kind}"));
            crate::webprov::on_runtime_notice(&webview, "human-verification-required", &kind, &hint);
            Ok(Value::Null)
        }
        "session_expired" => {
            hub.note("session_expired".to_string());
            crate::webprov::on_runtime_notice(&webview, "session-expired", "", "");
            Ok(Value::Null)
        }
        "attachment_progress" => {
            let index = parsed.index.unwrap_or(0);
            let total = parsed.total.unwrap_or(0);
            hub.note(format!("attachment_progress {index}/{total}"));
            crate::webprov::on_runtime_notice(&webview, "attachment-progress", "", &format!("{index}/{total}"));
            Ok(Value::Null)
        }
        "rpc_result" => {
            let id = parsed
                .id
                .clone()
                .ok_or("lb_bridge: rpc_result missing id")?;
            let nonce = parsed.nonce.clone().unwrap_or_default();
            let raw = parsed.v.as_deref().unwrap_or("null");
            let value: Value = serde_json::from_str(raw).unwrap_or(Value::Null);
            if !hub.resolve(&id, &nonce, value) {
                return Err("lb_bridge: rpc rejected (unknown id or bad nonce)".into());
            }
            Ok(Value::Null)
        }
        // The page's completion watch ended without a reply (provider error,
        // interrupted generation, or a removed response). Wake the waiter with
        // a failure instead of leaving it to the full response deadline.
        "response_error" => {
            let runtime_id = parsed
                .runtime_id
                .as_deref()
                .ok_or("lb_bridge: response_error missing runtime ID")?;
            let request_id = parsed
                .request_id
                .as_deref()
                .ok_or("lb_bridge: response_error missing request ID")?;
            hub.note(format!(
                "response_error request={} code={}",
                short_id(request_id),
                parsed.code.as_deref().unwrap_or("provider_error")
            ));
            crate::webprov::on_response_error(
                &webview,
                runtime_id,
                request_id,
                parsed
                    .message
                    .as_deref()
                    .unwrap_or("the provider ended generation without a reply"),
            );
            Ok(Value::Null)
        }
        // Metadata-only diagnostics from the response watch. No page text is
        // carried; the nonce/origin gates above still apply in full.
        "watch_state" => {
            hub.note(format!(
                "watch_state request={} phase={} note={} reply_seen={}",
                short_id(parsed.request_id.as_deref().unwrap_or("")),
                parsed.phase.as_deref().unwrap_or("?"),
                parsed
                    .note
                    .as_deref()
                    .map(|n| bounded_note(n))
                    .unwrap_or_default(),
                parsed.reply_seen.unwrap_or(false)
            ));
            Ok(Value::Null)
        }
        // A6: the managed sign-in popup protocol. These arms are only
        // reachable from the popup label (POPUP_TYPES routing above); a
        // provider page cannot send them and a popup page cannot send
        // anything else. Metadata only: the popup's own URL origin is used
        // for the relay, never the page-claimed source_origin.
        "popup_close" => {
            hub.note("popup_close".into());
            crate::popup::popup_close_requested(&webview.app_handle().clone());
            Ok(Value::Null)
        }
        "open_popup" => {
            let target = parsed
                .url
                .clone()
                .ok_or("lb_bridge: open_popup missing url")?;
            hub.note(format!(
                "open_popup {}",
                safe_url_origin(&target)
            ));
            crate::popup::popup_open_requested(&webview.app_handle().clone(), &target);
            Ok(Value::Null)
        }
        "popup_relay" => match parsed.kind.as_deref() {
            Some("message") => {
                hub.note(format!(
                    "popup_relay message claimed_origin={}",
                    bounded_note(parsed.source_origin.as_deref().unwrap_or_default())
                ));
                let data = parsed.data.clone().unwrap_or(Value::Null);
                crate::popup::popup_relay_message(&webview, data);
                Ok(Value::Null)
            }
            Some("navigate") => {
                let target = parsed
                    .url
                    .clone()
                    .ok_or("lb_bridge: popup_relay navigate missing url")?;
                hub.note(format!(
                    "popup_relay navigate {}",
                    safe_url_origin(&target)
                ));
                crate::popup::popup_relay_navigate(&webview.app_handle().clone(), &target);
                Ok(Value::Null)
            }
            other => Err(format!(
                "lb_bridge: popup_relay has invalid kind '{}'",
                other.unwrap_or("?")
            )),
        },
        // ALLOWED_TYPES check above makes this arm unreachable; keep for safety.
        other => Err(format!("lb_bridge: unknown message type '{other}'")),
    }
}

fn safe_url_origin(value: &str) -> String {
    let Ok(url) = tauri::Url::parse(value) else {
        return "[invalid URL]".into();
    };
    match (url.scheme(), url.host_str()) {
        ("http" | "https", Some(host)) => {
            let port = url.port().map(|p| format!(":{p}")).unwrap_or_default();
            format!("{}://{}{}", url.scheme(), host, port)
        }
        _ => "[non-web URL]".into(),
    }
}

/// First 8 characters of an opaque correlation ID for logs; never the full ID.
fn short_id(id: &str) -> String {
    id.chars().take(8).collect()
}

/// Bound page-controlled diagnostic text (`reason`, `note`) before it is
/// written into the persisted bridge log. The line-wide cap in `note()` is
/// the hard guarantee; this keeps the individual fields readable instead of
/// letting one hostile page fill a line with junk (AIQ-1 Track D).
fn bounded_note(text: &str) -> String {
    const MAX_NOTE_FIELD_CHARS: usize = 300;
    if text.chars().count() <= MAX_NOTE_FIELD_CHARS {
        return text.to_string();
    }
    let mut cut = text
        .char_indices()
        .nth(MAX_NOTE_FIELD_CHARS)
        .map(|(i, _)| i)
        .unwrap_or(text.len());
    while cut > 0 && !text.is_char_boundary(cut) {
        cut -= 1;
    }
    format!("{}…", &text[..cut])
}

fn nonce_matches(expected: &str, provided: Option<&str>) -> bool {
    !expected.is_empty() && provided == Some(expected)
}

/// Startup self-check: a static assertion that every `State<T>` requested by an
/// app command is actually `.manage()`d in lib.rs. If a command needs an
/// unmanaged type, Tauri silently rejects ALL calls; this table makes that a
/// test failure instead of a silent runtime outage.
pub fn managed_types_expected() -> &'static [&'static str] {
    &[
        "settings::SettingsStore",
        "ui::WorkspaceSlot",
        "Arc<bridge::BridgeHub>",
        "Arc<browser_bridge::BrowserBridgeHub>",
        "Arc<webprov::WebviewState>",
        "Arc<history::HistoryStore>",
        "Arc<providers::RelaySlot>",
        "Arc<request::RequestRegistry>",
        "Arc<action::ActionLedger>",
        "agent::ActiveAgent",
        "terminal::TermState",
        "adapters::AdaptersState",
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::run_checks;
    use serde_json::json;

    #[test]
    fn bridge_origin_is_limited_to_mount_hosts() {
        let hub = BridgeHub::default();
        hub.set_origin(
            "https://chatgpt.com",
            "chatgpt.com",
            &["accounts.google.com".into()],
        );
        assert!(hub.origin_allowed(&tauri::Url::parse("https://chatgpt.com/c/1").unwrap(), true));
        assert!(hub.origin_allowed(
            &tauri::Url::parse("https://accounts.google.com/login").unwrap(),
            false
        ));
        assert!(!hub.origin_allowed(
            &tauri::Url::parse("https://accounts.google.com/login").unwrap(),
            true
        ));
        assert!(!hub.origin_allowed(&tauri::Url::parse("https://evil.example/").unwrap(), false));
        hub.clear_origin();
        assert!(!hub.origin_allowed(&tauri::Url::parse("https://chatgpt.com/").unwrap(), false));
    }

    /// A6: the sign-in popup speaks ONLY the popup protocol, and only the
    /// two provider surfaces speak at all. The popup and provider type sets
    /// are disjoint, so a captured popup page can never forge provider
    /// traffic even if it guesses a nonce.
    #[test]
    fn the_sign_in_popup_speaks_only_the_popup_protocol() {
        assert_eq!(
            POPUP_TYPES,
            &["popup_close", "open_popup", "popup_relay"]
        );
        assert_eq!(types_for_label("provider"), Some(ALLOWED_TYPES));
        assert_eq!(
            types_for_label(crate::popup::POPUP_LABEL),
            Some(POPUP_TYPES)
        );
        assert_eq!(types_for_label("ui"), None);
        assert_eq!(types_for_label("main"), None);
        assert_eq!(types_for_label("provider-popup-typo"), None);
        for provider_type in ALLOWED_TYPES {
            assert!(
                !POPUP_TYPES.contains(provider_type),
                "the popup must not be able to send provider type '{provider_type}'"
            );
        }
        for popup_type in POPUP_TYPES {
            assert!(
                !ALLOWED_TYPES.contains(popup_type),
                "the provider page must not be able to send popup type '{popup_type}'"
            );
        }
    }

    /// A6: the popup nonce and origin policy are separate from the provider
    /// mount's, and closing the popup revokes only the popup's.
    #[test]
    fn popup_nonce_and_origin_are_separate_from_the_provider_mount() {
        let hub = BridgeHub::default();
        hub.set_origin("https://chatgpt.com", "chatgpt.com", &["accounts.google.com".into()]);
        hub.set_popup_origin("https://chatgpt.com", "chatgpt.com", &["accounts.google.com".into()]);
        let popup_nonce = hub.new_popup_nonce();
        let mount_nonce = hub.new_nonce();
        assert_ne!(popup_nonce, mount_nonce, "popup and mount nonces are distinct");
        // The popup origin accepts sign-in hosts; the provider mount's
        // primary-only check does not.
        assert!(hub.popup_origin_allowed(&tauri::Url::parse("https://accounts.google.com/x").unwrap()));
        assert!(!hub.primary_origin_allowed(&tauri::Url::parse("https://accounts.google.com/x").unwrap()));
        // Both accept the primary host.
        assert!(hub.popup_origin_allowed(&tauri::Url::parse("https://chatgpt.com/").unwrap()));
        // Revoking the popup leaves the provider mount fully intact.
        hub.clear_popup();
        assert!(!hub.popup_origin_allowed(&tauri::Url::parse("https://accounts.google.com/x").unwrap()));
        assert_eq!(hub.current_popup_nonce(), "");
        assert!(hub.primary_origin_allowed(&tauri::Url::parse("https://chatgpt.com/").unwrap()));
        assert_ne!(hub.current_nonce(), "");
        // And revoking the provider origin does not grant the popup anything.
        hub.set_popup_origin("https://chatgpt.com", "chatgpt.com", &["accounts.google.com".into()]);
        hub.clear_origin();
        assert!(!hub.origin_allowed(&tauri::Url::parse("https://chatgpt.com/").unwrap(), false));
        assert!(hub.popup_origin_allowed(&tauri::Url::parse("https://chatgpt.com/").unwrap()));
    }

    #[test]
    fn every_bridge_message_requires_the_current_mount_nonce() {
        assert!(nonce_matches("mount-1", Some("mount-1")));
        assert!(!nonce_matches("mount-1", Some("mount-2")));
        assert!(!nonce_matches("mount-1", None));
        assert!(!nonce_matches("", Some("")));
    }

    /// The r8 regression: a call that times out is cancelled; its result then
    /// arrives late. The late result must be ignored AND diagnosed as a late
    /// result for a cancelled call — not as an unknown id — while a live call
    /// with a wrong nonce is kept pending rather than destroyed.
    #[test]
    fn late_results_and_nonce_mismatches_are_diagnosed_distinctly() {
        let hub = BridgeHub::default();
        hub.new_nonce();
        let nonce = hub.current_nonce();

        // Live id, wrong nonce: kept pending, diagnosed as nonce mismatch.
        let (id_live, _nonce_live, _rx_live) = hub.begin();
        assert!(!hub.resolve(&id_live, "forged", Value::Null));
        assert!(
            hub.events().iter().any(|l| l.contains("nonce mismatch")),
            "nonce case diagnosed"
        );
        // ...and the correct nonce still resolves afterwards.
        assert!(hub.resolve(&id_live, &nonce, Value::Null));

        // Cancelled (timed-out) id: late result is ignored and diagnosed.
        let (id_late, _nonce_late, _rx_late) = hub.begin();
        hub.cancel(&id_late);
        assert!(!hub.resolve(&id_late, &nonce, Value::Null));
        assert!(
            hub.events()
                .iter()
                .any(|l| l.contains("late result for cancelled/timed-out rpc")
                    && l.contains(&id_late)),
            "late-result case diagnosed"
        );

        // Never-seen id: diagnosed as unknown, not as a nonce problem.
        assert!(!hub.resolve("r99999", &nonce, Value::Null));
        assert!(
            hub.events()
                .iter()
                .any(|l| l.contains("unknown rpc id r99999")),
            "unknown-id case diagnosed"
        );
    }

    /// The r8 lifecycle regression: begin a send RPC, time it out (cancel),
    /// then a late result arrives for that same id.
    ///
    /// Verifies:
    ///   - a live call with the right nonce resolves exactly once,
    ///   - a cancelled call's late result is ignored (no duplicate resolution),
    ///   - a different live call is unaffected by the cancellation,
    ///   - the outcome stays "unknown" (nothing is resent).
    #[test]
    fn r8_send_lifecycle_cancel_then_late_result() {
        let hub = BridgeHub::default();
        hub.new_nonce();
        let nonce = hub.current_nonce();

        // r8: begin the send_message RPC.
        let (id_r8, _nonce_r8, rx_r8) = hub.begin();

        // A concurrent live call (r9) must not be affected by r8's cancellation.
        let (id_r9, _nonce_r9, rx_r9) = hub.begin();

        // Simulate Rust's 25s budget expiring: r8 is cancelled.
        hub.cancel(&id_r8);

        // r8's late result arrives after cancellation: ignored, diagnosed,
        // and does NOT resolve the rx (outcome stays unknown).
        let late_value = json!({"sent": true, "submission_confirmed": false});
        assert!(!hub.resolve(&id_r8, &nonce, late_value));
        assert!(
            hub.events().iter().any(
                |l| l.contains("late result for cancelled/timed-out rpc") && l.contains(&id_r8)
            ),
            "r8 late result diagnosed as cancelled"
        );

        // r9 (live, correct nonce) still resolves normally — no cross-talk.
        assert!(hub.resolve(
            &id_r9,
            &nonce,
            json!({"sent": true, "submission_confirmed": true})
        ));
        assert!(
            hub.events()
                .iter()
                .any(|l| l.contains(&format!("rpc resolve {id_r9}"))),
            "r9 resolved normally"
        );

        // Receivers go out of scope here; nothing is resent.
        drop(rx_r8);
        drop(rx_r9);
    }

    /// A1: the bridge command's State type must match what lib.rs manages.
    /// Tauri rejects every call when a command's `State<T>` is not managed, so
    /// every RPC from the page would time out. This is the regression test that
    /// previously hung in production.
    #[test]
    fn bridge_hub_is_managed_as_arc() {
        // lib.rs must manage Arc<BridgeHub>; the command signature must match.
        assert!(run_checks().contains("Arc<bridge::BridgeHub>"));
        // And the hub exposes nonce + events API that webprov uses.
        let hub = BridgeHub::default();
        let n1 = hub.current_nonce();
        assert!(n1.is_empty(), "no nonce until first mount");
        hub.new_nonce();
        let n2 = hub.current_nonce();
        assert_ne!(n1, n2, "nonce rotated on mount");
        assert_eq!(n2.len(), 33, "n + 32 hex chars");
        // resolve with wrong nonce must NOT resolve. Use the id `begin`
        // actually allocated: rpc ids come from a process-global counter, so
        // hardcoding "r1" only works when no other test has begun an RPC first.
        let (id, nonce, _rx) = hub.begin();
        assert!(
            !hub.resolve(&id, "forged", Value::Null),
            "foreign page without nonce cannot resolve"
        );
        assert!(
            hub.resolve(&id, &nonce, Value::Null),
            "correct nonce resolves"
        );
        // Allowed types list contains exactly the page-safe set.
        assert_eq!(
            ALLOWED_TYPES,
            &[
                "hello",
                "ready",
                "login_state",
                "assistant_message",
                "assistant_partial",
                "rpc_result",
                "watch_state",
                "response_error",
                "human_verification_required",
                "session_expired",
                "attachment_progress"
            ]
        );
        // Events ring is bounded.
        for i in 0..300 {
            hub.note(format!("line {i}"));
        }
        assert!(hub.events().len() <= 200);
        assert_eq!(
            safe_url_origin("https://user:pass@example.com/path?token=secret#fragment"),
            "https://example.com"
        );
        let sanitized =
            safe_url_origin("https://example.com/path?token=secret#access_token=secret");
        assert!(!sanitized.contains("secret"));
        assert_eq!(sanitized, "https://example.com");
        assert_eq!(safe_url_origin("file:///C:/secret"), "[non-web URL]");
        assert_eq!(safe_url_origin("not a URL"), "[invalid URL]");
    }
}
