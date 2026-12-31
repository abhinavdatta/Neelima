//! Web provider: drives the embedded provider web chat through the adapter
//! runtime. ONE provider webview alive at a time. When the user clicks Chat the
//! webview is HIDDEN (kept alive; the page never reloads mid-conversation) —
//! it is destroyed only on explicit Close, a profile change, or >10 min idle
//! with no running task, and NEVER while an agent task is active. Per-profile
//! isolation: data_directory (Windows/Linux) or data_store_identifier (macOS).
//!
//! Push events (A3): the page posts `ready`, `login_state` and
//! `assistant_message` on its own; Rust stores the latest state in WebviewState
//! and waits with tokio Notify/watch + timeouts. NO polling loops anywhere.
//!
//! Navigation guard (B1, SEC-001 follow-up): `on_navigation` and the popup
//! handler allow only the adapter's allowed domain + its auth domains. Anything
//! else is cancelled inside Neelima with a warning — never handed to the system
//! browser.

use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::webview::NewWindowResponse;
use tauri::{Emitter, Manager, Position, Size, State, Webview, WebviewBuilder, WebviewUrl};
use tokio::sync::Notify;

use crate::adapters::Adapter;
use crate::bridge::BridgeHub;
use crate::providers::ScreenshotImage;

pub const PROVIDER_LABEL: &str = "provider";

/// Idle time after which a hidden provider webview may be destroyed.
pub const HIDDEN_IDLE_DESTROY_MS: u64 = 10 * 60 * 1000;

/// Default RPC budget for quick page calls (ping, page_info, new_chat).
pub const CALL_TIMEOUT_MS: u64 = 10_000;
/// Budget for `send_message`. The page-side worst case is
/// `waitForSendButton(3000) + waitSubmission(8000)` ≈ 11 s and always resolves;
/// this budget must EXCEED it so the RPC is never cancelled mid-submission
/// (a cancelled send is an unknown outcome that must not be retried).
pub const SEND_CALL_TIMEOUT_MS: u64 = 25_000;
/// After an unconfirmed submission the prompt may or may not have entered the
/// conversation. Wait a bounded time for a reply push instead of the full
/// provider timeout, so an unknown outcome is reported promptly and honestly.
pub const UNCONFIRMED_REPLY_WAIT_MS: u64 = 90_000;

/// AIQ-4C: version of Neelima's own browser-AI integration acknowledgement.
/// A materially relevant change BUMPS this constant, which re-requests
/// acknowledgement before the next browser prompt (per-provider ack map).
pub const BROWSER_AI_POLICY_VERSION: &str = "2026-12-28";

/// AIQ-4: the browser-AI actions that require consent. Enforcement happens
/// at the ONLY choke point that drives the provider page (send_with_images)
/// plus the task-start context gate in ui.rs — frontend checks never count.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BrowserAiAction {
    /// Submit a typed prompt (UI automation of the provider composer).
    SendPrompt,
    /// Attach image(s) to a prompt (implies SendPrompt's checks).
    AttachImages,
}

/// AIQ-4: pure consent gate — emergency stop, per-provider policy
/// acknowledgement (current version), connect permission, per-action
/// permissions. Returns a user-actionable refusal; an Err NEVER reaches the
/// provider page. Note: `automate_ui` is required for SendPrompt because
/// submitting a prompt through the provider page IS UI automation; both
/// switches exist so either one independently pauses the integration.
/// `detect_subscription` has NO runtime path in this build: no subscription
/// detection code exists, and any future implementation must call this gate
/// with a dedicated action before touching anything.
pub fn browser_ai_consent_gate(
    settings: &crate::settings::BrowserAiSettings,
    provider_id: &str,
    adapter_id: Option<&str>,
    action: BrowserAiAction,
) -> Result<(), String> {
    if settings.emergency_stop {
        return Err(
            "browser AI emergency stop is active — turn it off in Settings → Safety & Data to resume"
                .into(),
        );
    }
    // Per-provider policy acknowledgement at the CURRENT version. Accept the
    // saved profile id in either spelling (bare or `web:`), the adapter id
    // (for example "chatgpt") and the global opt-in key "*".
    let bare = provider_id.strip_prefix("web:").unwrap_or(provider_id);
    let version_ok = |key: &str| {
        settings
            .policy_ack
            .get(key)
            .map(|ack| ack.version == BROWSER_AI_POLICY_VERSION)
            .unwrap_or(false)
    };
    let ack_ok = version_ok(bare)
        || version_ok(provider_id)
        || adapter_id.map(version_ok).unwrap_or(false)
        || version_ok("*");
    if !ack_ok {
        let name = adapter_id.unwrap_or(bare);
        let display = match name.to_ascii_lowercase().as_str() {
            "chatgpt" => "ChatGPT",
            "claude" => "Claude",
            "gemini" => "Gemini",
            "deepseek" => "DeepSeek",
            _ => name,
        };
        return Err(format!(
            "policy acknowledgement required for {display} — open Settings → Safety & Data → Browser AI, acknowledge the integration policy ({BROWSER_AI_POLICY_VERSION}) for this provider, and save"
        ));
    }
    if !settings.connect_provider {
        return Err("browser AI connect permission is off for this integration — enable it in Settings → Safety & Data".into());
    }
    match action {
        BrowserAiAction::SendPrompt => {
            if !settings.send_prompts {
                return Err("browser AI send-prompts permission is off — enable it in Settings → Safety & Data".into());
            }
            if !settings.automate_ui {
                return Err("browser AI automation permission is off — submitting a prompt drives the provider's own UI, so it needs the automation permission".into());
            }
        }
        BrowserAiAction::AttachImages => {
            // Images ride a prompt: all prompt checks apply, plus files.
            self::browser_ai_consent_gate(settings, provider_id, adapter_id, BrowserAiAction::SendPrompt)?;
            if !settings.send_files {
                return Err("browser AI send-files permission is off — enable it in Settings → Safety & Data to attach files or images".into());
            }
        }
    }
    Ok(())
}

// Response-contract lifecycle states, the terminal guard and the transition
// table live in `crate::request` — the canonical, provider-independent model
// shared with local inference providers and the manual relay (Step 2). They
// are re-exported here so the web provider's contract surface stays stable.
pub use crate::request::{
    allow_request_state, is_terminal_request_state, REQUEST_CANCELLED, REQUEST_CANCEL_REQUESTED,
    REQUEST_COMPLETED, REQUEST_CREATED, REQUEST_FAILED, REQUEST_STREAMING,
    REQUEST_SUBMISSION_UNCONFIRMED, REQUEST_SUBMITTED, REQUEST_SUBMITTING, REQUEST_TIMED_OUT,
};

/// Terminal state for an unsuccessful reply wait (cancelled vs timed_out).
pub use crate::request::reply_wait_state;

/// The single message used when the provider window cannot be re-pointed at a
/// different profile during a running task. A constant so the send path can
/// tell this BUSY state apart from real page drift instead of string-matching
/// an inline literal.
pub const PROFILE_LOCKED: &str = "cannot change provider profile while an agent task is active";

/// Coarse, non-sensitive failure category for diagnostics and the UI. Never
/// carries prompt or reply text.
pub fn error_category(e: &ProviderError) -> &'static str {
    match e {
        ProviderError::NeedsLogin => "login_required",
        ProviderError::BridgeUnreachable(_) => "page_unavailable",
        ProviderError::ProfileLocked(_) => "busy",
        ProviderError::ProfileNeedsClose(_) => "busy",
        ProviderError::PageChanged(_) => "page_changed",
        ProviderError::Timeout(_) => "timeout",
        ProviderError::SendFailed(_) => "send_failed",
        ProviderError::NotAuthorized(_) => "not_authorized",
        ProviderError::PolicyRefused(_) => "outbound_policy",
    }
}

/// 3S-4b-5: classify a mount failure for the caller that asked for it. A
/// silent authoring run can only be stopped by a profile switch that its own
/// busy claim is guarding against, so it gets an actionable close-the-pane
/// message instead of the normal "an agent task is active" wording. Normal
/// Chat keeps the existing classification.
fn mount_failure(silent: bool, error: String) -> ProviderError {
    if error == PROFILE_LOCKED {
        if silent {
            ProviderError::ProfileNeedsClose(
                "the provider window is open for a different profile".into(),
            )
        } else {
            ProviderError::ProfileLocked(error)
        }
    } else {
        ProviderError::PageChanged(error)
    }
}

/// 3S-4b-2 post-audit: the one Rust-side submission-start linearization point.
/// It runs inside `send_inner` immediately before the page-side submit RPC, so
/// no asynchronous provider work can sit between the decision and the request
/// that acts on it. `None` (normal Chat) keeps the existing behaviour.
pub fn commit_submission(guard: Option<&SubmitGuard>) -> Result<(), ProviderError> {
    match guard {
        Some(guard) => guard().map_err(ProviderError::NotAuthorized),
        None => Ok(()),
    }
}

/// 3S-4b-3: generic provider notifications are attributable, so the normal Chat
/// surface can ignore the ones a silent authoring run produced while the
/// authoring dialog still receives login and bridge-failure information.
fn provider_notice(kind: &str, adapter: &str, reason: &str, silent: bool) -> Value {
    json!({
        "kind": kind,
        "adapter": adapter,
        "reason": reason,
        "silent": silent,
    })
}

/// True while a silent authoring execution owns the provider page. Page-level
/// events (mount/unmount/ready) use this instead of a provider flag, because
/// they are emitted by free functions that never see a `WebProvider`.
pub fn authoring_page_active(state: &WebviewState) -> bool {
    state.authoring_lease.owner().is_some()
}

fn mounted_adapter_id(state: &WebviewState) -> String {
    state
        .mounted
        .lock()
        .unwrap()
        .as_ref()
        .map(|m| m.adapter_id.clone())
        .unwrap_or_else(|| "web".into())
}

/// Emit one lifecycle transition (metadata only). Returns false when the
/// transition was suppressed by the terminal-state guard.
fn emit_request_state(
    app: &tauri::AppHandle,
    state: &WebviewState,
    provider: &str,
    request_id: &str,
    next: &str,
    category: Option<&str>,
) -> bool {
    // Step 2: the shared registry is the canonical gate — it validates the
    // transition, enforces at most one terminal outcome per request across
    // ALL providers, and builds the metadata-only event payload. `begin` here
    // is defensive: a request whose `created` event was missed (e.g. an older
    // page session) is registered on first contact, never re-created.
    let registry = crate::request::registry_of(app);
    let task_id = state.active_task.lock().unwrap().clone();
    let conversation_id = state.active_conversation.lock().unwrap().clone();
    registry.begin(
        request_id,
        provider,
        task_id.as_deref(),
        conversation_id.as_deref(),
    );
    match registry.transition(request_id, next, category) {
        Some(record) => {
            use tauri::Emitter;
            let _ = app.emit(
                "evt",
                crate::request::request_event_payload(&record, category),
            );
            true
        }
        None => false,
    }
}

/// Deletion bookkeeping for provider profiles, guarded by `lifecycle` so a
/// mount and a clear can never disagree about what is safe to open.
#[derive(Debug, Default)]
pub struct ProfileClear {
    /// The profile whose data directory is being deleted right now.
    pub active: Option<String>,
    /// Profiles a failed clear may have partially removed. A mount for one of
    /// these is refused until a clear confirms its directory is gone, so a
    /// half-wiped profile is never reopened as a working session.
    pub incomplete: BTreeSet<String>,
}

/// 3S-4b-2 post-audit: which authoring execution currently owns the shared
/// provider webview. Ownership is what makes shared cleanup safe: a request may
/// abort the page-side reply watch, clear `task_active` and hide the pane only
/// while it still holds this lease. A newer request may take the lease over (the
/// slot is single-flight, so that only happens after the previous request was
/// cancelled, expired or finished), and a cancelled request loses it
/// synchronously in `ui_skill_author_cancel`.
#[derive(Default)]
pub struct ExecutionLease {
    owner: Mutex<Option<String>>,
}

impl ExecutionLease {
    pub fn owner(&self) -> Option<String> {
        self.owner.lock().unwrap().clone()
    }

    pub fn is_owned_by(&self, request_id: &str) -> bool {
        self.owner.lock().unwrap().as_deref() == Some(request_id)
    }

    /// Take the lease for `request_id`, returning the previous owner (if any).
    fn claim(&self, request_id: &str) -> Option<String> {
        self.owner.lock().unwrap().replace(request_id.to_string())
    }

    /// Run `f` only while `request_id` still holds the lease, so the caller's
    /// decision (submission-start) and the ownership it depends on cannot be
    /// separated by a takeover.
    pub fn while_owned_by<R>(&self, request_id: &str, f: impl FnOnce() -> R) -> Option<R> {
        let owner = self.owner.lock().unwrap();
        if owner.as_deref() != Some(request_id) {
            return None;
        }
        Some(f())
    }

    /// Run `cleanup` only while `request_id` still holds the lease, so nothing
    /// can take the lease over in the middle of the shared cleanup. This is the
    /// decision `release_webview` makes; it is public so the ownership rules can
    /// be tested without a Tauri app handle.
    pub fn revoke_if(&self, request_id: &str, cleanup: impl FnOnce()) -> bool {
        let mut owner = self.owner.lock().unwrap();
        if owner.as_deref() != Some(request_id) {
            return false;
        }
        cleanup();
        *owner = None;
        true
    }
}

#[derive(Default)]
pub struct WebviewState {
    /// The currently-mounted provider webview session, if any.
    pub mounted: Mutex<Option<MountedProfile>>,
    /// Which profile is mid-deletion, and which profiles a failed deletion left
    /// partially removed. Checked under `lifecycle`: a mount or a second clear
    /// must never touch a half-deleted profile.
    pub clearing: Mutex<ProfileClear>,
    /// Serializes mount/unmount/destroy so a stale timer cannot pass a
    /// generation check and then unmount a replacement that mounted in between.
    pub lifecycle: Mutex<()>,
    /// Monotonic identity for provider mounts. A timer captured for an older
    /// mount must never destroy a newer one.
    pub session_seq: AtomicU64,
    /// Latest idle-cleanup timer token. Scheduling a new timer invalidates
    /// older callbacks even when they share the same session.
    pub idle_timer_token: AtomicU64,
    /// v1.5.0: images staged for the NEXT send_message (data URLs). The
    /// adapter runtime uploads them through the provider's own file input and
    /// verifies the upload before the prompt is submitted; the staging slot
    /// is consumed by exactly one send.
    pub pending_images: Mutex<Vec<String>>,
    /// Whether the provider pane is currently hidden (including hidden while a
    /// task or probe is active, where no idle timer is running yet).
    pub hidden: AtomicBool,
    /// A READY probe owns the shared provider lifecycle until it finishes.
    pub probe_active: AtomicBool,
    /// Provider pane geometry in PHYSICAL pixels relative to the window client area.
    pub rect: Mutex<Rect>,
    /// Inspector mode target for capture.
    pub inspector: Mutex<Option<InspectorSession>>,
    /// Latest page-reported login state (push events; no polling).
    pub login: Mutex<LoginState>,
    /// Set when the page posted `ready` (then cleared by waiters).
    pub ready: Arc<Notify>,
    pub page_ready: AtomicBool,
    /// Push notification for changes to the page's login posture.
    pub login_changed: Arc<Notify>,
    /// Last assistant message pushed by the page, keyed by seq.
    pub last_message: Mutex<(u64, String)>,
    /// Runtime identity reported by the current injected adapter instance.
    pub runtime_session: Mutex<Option<String>>,
    /// Sequence captured immediately before a send, so a fast reply cannot be
    /// missed if it arrives before the agent begins waiting.
    pub response_baseline: std::sync::atomic::AtomicU64,
    /// Last reply text visible on the page immediately BEFORE a send. The
    /// read-only backstop uses it to tell a genuinely new answer from the
    /// previous turn that is still rendered in the same provider chat.
    pub response_baseline_text: Mutex<String>,
    /// Correlation ID of the send currently awaiting a reply. Pushes carrying
    /// any other (or no) ID belong to an earlier round and are rejected.
    pub active_request: Mutex<Option<String>>,
    /// Incremented so waiters know a new message arrived.
    pub message_notify: Arc<Notify>,
    /// TCSO / stream relay: latest streaming text from the page.
    pub stream: Mutex<String>,
    /// When the webview was last hidden (for the idle destroy sweep).
    pub hidden_since: Mutex<Option<Instant>>,
    /// Whether an agent task is currently using this webview.
    pub task_active: Mutex<bool>,
    /// Which authoring execution owns the shared webview (3S-4b-2). Only the
    /// owner may clear `task_active`, abort the reply watch or hide the pane.
    pub authoring_lease: ExecutionLease,
    /// Chat started flag for the current task (A8: new_chat once per task).
    pub chat_started_for: Mutex<Option<String>>,
    /// Whether the provider webview is parked off-screen instead of hidden
    /// (parking keeps WebView2 timers live during a task).
    pub parked: Mutex<bool>,
    /// Last bridge error string, for diagnostics.
    pub last_bridge_error: Mutex<Option<String>>,
    /// Set when the last send was clicked but the provider did not confirm the
    /// prompt entered its conversation (unknown outcome — never resent).
    pub submission_unconfirmed: Mutex<Option<String>>,
    /// Page-reported generation failure for the active request (request ID,
    /// bounded message). Wakes the reply waiter with an honest failure instead
    /// of letting it run to the full response deadline.
    pub response_error: Mutex<Option<(String, String)>>,
    /// Whether the first streaming transition was already emitted for the
    /// active request (partial previews can arrive many times).
    pub request_streaming: Mutex<bool>,
    /// Task and conversation identity of the active request, kept for the
    /// shared request registry's correlation + diagnostics (Step 2).
    pub active_task: Mutex<Option<String>>,
    pub active_conversation: Mutex<Option<String>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MountedProfile {
    pub profile_id: String,
    pub adapter_id: String,
    /// Unique per mount, so delayed cleanup cannot target a replacement.
    pub generation: u64,
}

/// Three-state login posture (A4): a bridge failure is NEVER "logged out".
#[derive(Debug, Clone, PartialEq)]
pub enum LoginState {
    Loading { reason: String, url: String },
    Unknown { reason: String, url: String },
    LoggedIn { url: String },
    LoggedOut { url: String },
    Challenge { reason: String, url: String },
}

impl Default for LoginState {
    fn default() -> Self {
        LoginState::Loading {
            reason: "provider page has not loaded yet".into(),
            url: String::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Debug, Clone)]
pub struct InspectorSession {
    pub req_id: String,
    pub kind: String,
    pub selectors: Vec<(String, String)>,
    pub name: String,
    pub url: String,
}

fn data_dir_for(app: &tauri::AppHandle, profile_id: &str) -> Result<std::path::PathBuf, String> {
    let profiles = profiles_dir(app)?;
    let base = profile_dir_path(&profiles, profile_id)?;
    std::fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    // P1a: the identity checks are lexical, so they cannot see a junction or
    // symlink already planted at the profile path. The on-disk result is
    // checked too, before any browser data is written into it.
    confine_profile_dir(&profiles, &base)?;
    Ok(base)
}

/// P1a: the profile identity arrives from the frontend, so it is validated
/// before it becomes a path component, and the resulting directory must stay a
/// direct child of the profile store. Validation lives here, at path
/// construction, so no caller can build an unconfined data directory.
pub(crate) fn profile_dir_path(
    profiles: &std::path::Path,
    profile_id: &str,
) -> Result<std::path::PathBuf, String> {
    if !valid_profile_id(profile_id) {
        return Err("invalid provider profile ID".into());
    }
    let dir = profiles.join(profile_id);
    if dir.parent() != Some(profiles) {
        return Err("invalid provider profile ID".into());
    }
    Ok(dir)
}

/// P1a: a validated identity can still resolve outside the store if the path
/// is a reparse point (symlink, junction). After the directory exists, reject
/// any reparse point at the store or the profile and require the profile to be
/// a direct child of the canonical store. Both sides are canonicalized, so the
/// `\\?\` prefix Windows returns compares equal. Modelled on the canonical
/// checks in `clear_profile_session`.
pub(crate) fn confine_profile_dir(
    profiles: &std::path::Path,
    dir: &std::path::Path,
) -> Result<(), String> {
    let store_meta = std::fs::symlink_metadata(profiles).map_err(|e| e.to_string())?;
    if is_reparse_point(&store_meta) || !store_meta.is_dir() {
        return Err("provider profile storage is not a safe directory".into());
    }
    let dir_meta = std::fs::symlink_metadata(dir).map_err(|e| e.to_string())?;
    if is_reparse_point(&dir_meta) || !dir_meta.is_dir() {
        return Err("provider session path is not a regular directory".into());
    }
    let store_canon = profiles.canonicalize().map_err(|e| e.to_string())?;
    let dir_canon = dir.canonicalize().map_err(|e| e.to_string())?;
    if dir_canon.parent() != Some(store_canon.as_path()) {
        return Err("provider session path escaped its storage directory".into());
    }
    Ok(())
}

fn is_reparse_point(meta: &std::fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

fn profiles_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("provider-profiles"))
}

/// Sibling marker written just before a profile is wiped and removed only once
/// the directory is confirmed gone. Because it sits outside the profile, it
/// survives a crash or restart, so a wipe interrupted half-way cannot be
/// mistaken for a usable profile later.
const CLEAR_MARKER_SUFFIX: &str = ".clear-pending";

fn clear_marker_path(profiles: &std::path::Path, profile_id: &str) -> std::path::PathBuf {
    profiles.join(format!("{profile_id}{CLEAR_MARKER_SUFFIX}"))
}

fn pending_clear_marker(profiles: &std::path::Path, profile_id: &str) -> bool {
    std::fs::symlink_metadata(clear_marker_path(profiles, profile_id)).is_ok()
}

/// 16-byte stable store id for macOS WKWebsiteDataStore (per-profile isolation).
#[cfg(target_os = "macos")]
fn store_id(profile_id: &str) -> [u8; 16] {
    let mut out = [0u8; 16];
    let mut h1: u64 = 0xcbf29ce484222325;
    let mut h2: u64 = 0x9e3779b97f4a7c15;
    for b in profile_id.as_bytes() {
        h1 ^= *b as u64;
        h1 = h1.wrapping_mul(0x100000001b3);
        h2 = h2.wrapping_add((*b as u64).wrapping_mul(31)).rotate_left(7);
    }
    out[..8].copy_from_slice(&h1.to_le_bytes());
    out[8..].copy_from_slice(&h2.to_le_bytes());
    out
}

pub fn injection_script(adapter: &Adapter, mount_nonce: &str) -> String {
    let cfg = serde_json::to_string(adapter).unwrap_or_else(|_| "{}".into());
    format!(
        "window.__LB_NONCE__ = {:?};\nwindow.__LB_ADAPTER__ = {cfg};\n{}",
        mount_nonce,
        include_str!("adapter_runtime.js")
    )
}

#[derive(Clone)]
pub struct WebProvider {
    pub app: tauri::AppHandle,
    pub profile_id: String,
    pub adapter: Adapter,
    pub hub: Arc<BridgeHub>,
    pub state: Arc<WebviewState>,
    /// Generation of the provider session this send used, captured after the
    /// mount step. A probe uses it to schedule cleanup for that exact session.
    pub session: Option<u64>,
    /// 3S-4b-2: an isolated authoring exchange. The page, login and reply
    /// machinery are identical to normal Chat, but no request-registry entry,
    /// normal provider lifecycle state or task ledger entry is created. The
    /// authoring runner emits its own `skill-authoring` events.
    pub silent: bool,
    /// 3S-4b-2 post-audit: the Rust-side submission-start decision. It is
    /// called immediately before the page-side submit RPC, so a mode change,
    /// cancellation or supersession that wins before that instant refuses the
    /// send. `None` for normal Chat, which keeps its existing behaviour.
    pub submit_guard: Option<SubmitGuard>,
}

/// The submission-start gate. Returning `Err` must prevent the page submit RPC.
pub type SubmitGuard = Arc<dyn Fn() -> Result<(), String> + Send + Sync>;

impl WebProvider {
    /// 3S-4b-2 authoring provider: the approved profile/adapter snapshot only.
    /// Callers must not pass a re-read configuration here, so the page that is
    /// mounted is the one the user consented to.
    pub fn new_authoring(
        app: tauri::AppHandle,
        profile_id: String,
        adapter: Adapter,
        hub: Arc<BridgeHub>,
        state: Arc<WebviewState>,
    ) -> Self {
        WebProvider {
            app,
            profile_id,
            adapter,
            hub,
            state,
            session: None,
            silent: true,
            submit_guard: None,
        }
    }

    pub fn describe(&self) -> String {
        format!("{} ({})", self.adapter.name, self.adapter.url)
    }

    /// Fire a method call into the page (no per-call response expected).
    /// B2: every call carries the per-mount nonce so pushes that originate in
    /// this conversation stay authenticated.
    fn fire(&self, method: &str, arg: &Value) -> Result<(), String> {
        let wv = self
            .app
            .get_webview(PROVIDER_LABEL)
            .ok_or("provider webview is not open")?;
        let nonce = self.hub.current_nonce();
        let js = format!(
            "window.__LB__ && window.__LB__.call({:?}, {:?}, null, {:?})",
            method,
            serde_json::to_string(arg).unwrap_or_else(|_| "{}".into()),
            nonce
        );
        wv.eval(js).map_err(|e| format!("eval failed: {e}"))
    }

    async fn call(&self, method: &str, arg: &Value) -> Result<Value, ProviderError> {
        self.call_with_timeout(method, arg, CALL_TIMEOUT_MS).await
    }

    async fn call_with_timeout(
        &self,
        method: &str,
        arg: &Value,
        timeout_ms: u64,
    ) -> Result<Value, ProviderError> {
        let wv = self.app.get_webview(PROVIDER_LABEL).ok_or_else(|| {
            ProviderError::BridgeUnreachable(set_bridge_err(
                &self.state.last_bridge_error,
                "provider webview is not open".into(),
            ))
        })?;
        let arg_json = serde_json::to_string(arg).map_err(|e| {
            ProviderError::SendFailed(format!("could not serialize provider call: {e}"))
        })?;
        let (req_id, nonce, rx) = self.hub.begin();
        let js = format!(
            "window.__LB__ && window.__LB__.call({:?}, {:?}, {:?}, {:?})",
            method, arg_json, req_id, nonce
        );
        if let Err(e) = wv.eval(js) {
            self.hub.cancel(&req_id);
            return Err(ProviderError::SendFailed(set_bridge_err(
                &self.state.last_bridge_error,
                format!("eval failed: {e}"),
            )));
        }
        let reply = crate::bridge::BridgeHub::wait(rx, timeout_ms)
            .await
            .map_err(|e| {
                self.hub.cancel(&req_id);
                ProviderError::Timeout(set_bridge_err(&self.state.last_bridge_error, e))
            })?;
        if reply["ok"] == false {
            return Err(ProviderError::SendFailed(
                reply["error"]
                    .as_str()
                    .unwrap_or("provider call failed")
                    .to_string(),
            ));
        }
        Ok(reply.get("value").cloned().unwrap_or(Value::Null))
    }

    /// A6: wait for the page's `ready` push before any RPC/fire.
    async fn wait_ready(&self, timeout_ms: u64) -> Result<(), String> {
        if self.state.page_ready.load(Ordering::Acquire) {
            return Ok(());
        }
        if !self.silent {
            let _ = self.app.emit(
                "evt",
                json!({"kind": "provider-waiting", "what": "page-load", "adapter": self.adapter.name}),
            );
        }
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(format!(
                    "provider page never became ready in {timeout_ms} ms — can't reach {} (bridge unreachable)",
                    self.adapter.name
                ));
            }
            let notified = self.state.ready.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            if self.state.page_ready.load(Ordering::Acquire) {
                return Ok(());
            }
            let notified = tokio::select! {
                _ = &mut notified => true,
                _ = tokio::time::sleep(left) => false,
            };
            if notified && self.state.page_ready.load(Ordering::Acquire) {
                return Ok(());
            }
        }
    }

    /// Read the current login posture from push events (NOT from polling).
    async fn await_login(&self, timeout_secs: u64) -> Result<LoginState, String> {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(timeout_secs);
        loop {
            let notified = self.state.login_changed.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            let cur = self.state.login.lock().unwrap().clone();
            if matches!(cur, LoginState::LoggedIn { .. }) {
                return Ok(cur);
            }
            tokio::select! {
                _ = &mut notified => {},
                _ = tokio::time::sleep_until(deadline) => {
                    return Err(format!("login wait timed out after {timeout_secs}s"));
                }
            }
        }
    }

    async fn await_known_login(&self, timeout: Duration) -> Result<LoginState, String> {
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            let notified = self.state.login_changed.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            let cur = self.state.login.lock().unwrap().clone();
            if !matches!(cur, LoginState::Unknown { .. } | LoginState::Loading { .. }) {
                return Ok(cur);
            }
            tokio::select! {
                _ = &mut notified => {},
                _ = tokio::time::sleep_until(deadline) => {
                    return Err("page did not report a login state".into());
                }
            }
        }
    }

    /// Emit one lifecycle transition for this provider (metadata only). Silent
    /// authoring requests deliberately create no registry/ledger entry: the
    /// authoring runner owns their lifecycle.
    fn emit_state(&self, request_id: &str, next: &str, category: Option<&str>) {
        if self.silent {
            return;
        }
        emit_request_state(
            &self.app,
            &self.state,
            &self.adapter.id,
            request_id,
            next,
            category,
        );
    }

    /// 3S-4b-2: mount the approved page and click the adapter's new-chat
    /// control, reporting whether a real control was found. This performs no
    /// prompt submission. A `false` result means the declared control is not
    /// present on the page; the caller must return to consent rather than send
    /// into an unknown conversation.
    pub async fn start_new_chat(&mut self) -> Result<bool, ProviderError> {
        if !is_mounted(&self.state, &self.profile_id, &self.adapter.id) {
            let silent = self.silent;
            mount(&self.app, &self.profile_id, &self.adapter, &self.state)
                .await
                .map_err(|e| mount_failure(silent, e))?;
        }
        self.session = current_session_generation(&self.state);
        self.wait_ready(20_000).await.map_err(|e| {
            ProviderError::BridgeUnreachable(set_bridge_err(&self.state.last_bridge_error, e))
        })?;
        let info = self.call("page_info", &json!(null)).await?;
        match info["login"]["state"].as_str().unwrap_or("unknown") {
            "logged_out" | "challenge" => return Err(ProviderError::NeedsLogin),
            _ => {}
        }
        let clicked = self.call("new_chat", &json!(null)).await?;
        Ok(clicked["clicked"].as_bool() == Some(true))
    }

    /// Start one request: assign its correlation ID, emit `created`, run the
    /// send path, and report exactly one terminal `failed` if it errors.
    pub async fn send(
        &mut self,
        conversation_id: &str,
        task_id: &str,
        text: &crate::outbound::Reviewed,
        first_of_task: bool,
    ) -> Result<(), ProviderError> {
        self.send_with_images(conversation_id, task_id, text, first_of_task, &[]).await
    }

    /// v1.5.0: queue the prompt AND stage its images for the page-side upload.
    /// The images are consumed by exactly one send_message round; if the send
    /// never happens, the staging slot is cleared on the next stage call so
    /// nothing leaks into a later prompt.
    pub async fn send_with_images(
        &mut self,
        conversation_id: &str,
        task_id: &str,
        text: &crate::outbound::Reviewed,
        first_of_task: bool,
        images: &[ScreenshotImage],
    ) -> Result<(), ProviderError> {
        // AIQ-4: consent gate — re-read from settings on EVERY send so
        // revocation (and the emergency stop) takes effect immediately; the
        // refusal happens BEFORE anything is staged or the page is touched.
        {
            let settings = self.app.state::<crate::settings::SettingsStore>().get();
            let action = if images.is_empty() {
                BrowserAiAction::SendPrompt
            } else {
                BrowserAiAction::AttachImages
            };
            browser_ai_consent_gate(&settings.browser_ai, &self.profile_id, Some(&self.adapter.id), action)
                .map_err(ProviderError::NotAuthorized)?;
        }
        {
            let mut staged = self.state.pending_images.lock().unwrap();
            staged.clear();
            staged.extend(
                images
                    .iter()
                    .map(|image| format!("data:{};base64,{}", image.mime, image.data)),
            );
        }
        let text = text.as_str();
        // One correlation ID per send: Rust generates it, the page echoes it on
        // every push, and on_assistant_message rejects anything else. This is
        // what stops an abandoned round's late completion from being used as
        // the answer to a newer prompt.
        let request_id = format!(
            "{task_id}.{}",
            &uuid::Uuid::new_v4().simple().to_string()[..8]
        );
        *self.state.active_request.lock().unwrap() = Some(request_id.clone());
        *self.state.response_error.lock().unwrap() = None;
        *self.state.request_streaming.lock().unwrap() = false;
        *self.state.active_task.lock().unwrap() = Some(task_id.to_string());
        *self.state.active_conversation.lock().unwrap() = Some(conversation_id.to_string());
        // AIQ-1 Track D: stamp the main log with the round's correlation ids
        // so `neelima.log` alone can order provider rounds (the detailed
        // per-stage trace stays in provider-bridge.log; no text is carried).
        let _ = crate::app_log::write(
            "provider",
            &format!(
                "browser round start task={task_id} request={} conversation={conversation_id}",
                &request_id[request_id.len().saturating_sub(8)..]
            ),
        );
        // AIQ-5: input-side usage estimate for the browser path. The output
        // side merges into the SAME event at delivery (record() merges by
        // request_id — a retried or backstop-delivered round is never
        // double-counted). Estimates only; no text is stored.
        if let Some(store) = self.app.try_state::<Arc<crate::usage::UsageStore>>() {
            let _ = store.record(
                &self.app,
                crate::usage::UsageEvent {
                    request_id: request_id.clone(),
                    provider: format!("web:{}", mounted_adapter_id(&self.state)),
                    model: self.adapter.id.clone(),
                    ts: crate::history::now_ms(),
                    tokens_in: Some(crate::usage::estimate_tokens(text.chars().count())),
                    tokens_out: None,
                    cached: None,
                    reasoning: None,
                    cost: None,
                    source: "estimated".into(),
                    retry_of: None,
                    pricing_version: None,
                    via: None,
                },
            );
        }
        self.emit_state(&request_id, REQUEST_CREATED, None);
        let result = self
            .send_inner(&request_id, conversation_id, text, first_of_task)
            .await;
        if let Err(e) = &result {
            self.emit_state(&request_id, REQUEST_FAILED, Some(error_category(e)));
        }
        result
    }

    async fn send_inner(
        &mut self,
        request_id: &str,
        conversation_id: &str,
        text: &str,
        first_of_task: bool,
    ) -> Result<(), ProviderError> {
        // Phase 3J: bounded, metadata-only trace of each pre-send stage, so a
        // slow acknowledgement can be attributed to a specific stage instead of
        // guessed at. No prompt or reply text is carried.
        let send_started = std::time::Instant::now();
        self.hub.note(format!(
            "submit trace rid={}: send_inner start",
            &request_id[request_id.len().saturating_sub(8)..]
        ));
        self.state.stream.lock().unwrap().clear();
        if !is_mounted(&self.state, &self.profile_id, &self.adapter.id) {
            let silent = self.silent;
            mount(&self.app, &self.profile_id, &self.adapter, &self.state)
                .await
                .map_err(|e| mount_failure(silent, e))?;
        }
        // Capture the exact session this send is about to use. Cleanup after
        // a probe compares this generation, so a concurrent Close/replacement
        // cannot make the probe schedule work for a different provider.
        self.session = current_session_generation(&self.state);
        // Keep the provider page hidden during ordinary work. The UI only
        // reveals it after an explicit sign-in action or a login-required event.

        // A6: never assume the page is up before the first push event.
        self.wait_ready(20_000).await.map_err(|e| {
            ProviderError::BridgeUnreachable(set_bridge_err(&self.state.last_bridge_error, e))
        })?;
        // A first page load can post `ready` after this send claimed the
        // correlation slot, and `on_page_ready` clears that slot. Re-assert it
        // so the reply push for this exact send is still accepted.
        *self.state.active_request.lock().unwrap() = Some(request_id.to_string());
        self.hub.note(format!(
            "submit trace: page ready at +{}ms",
            send_started.elapsed().as_millis()
        ));

        // Ask the page directly what it sees. This single probe drives both the
        // login gate and the composer check (no duplicate RPCs).
        let info_start = std::time::Instant::now();
        let info = match self.call("page_info", &json!(null)).await {
            Ok(info) => {
                self.hub.note(format!(
                    "submit trace: pre-send page_info resolved in {}ms",
                    info_start.elapsed().as_millis()
                ));
                info
            }
            Err(e) => {
                self.hub.note(format!(
                    "submit trace: pre-send page_info failed after {}ms",
                    info_start.elapsed().as_millis()
                ));
                return Err(e);
            }
        };
        let page_login_state = info["login"]["state"].as_str().unwrap_or("unknown");
        let input_found = info["input_found"].as_bool() == Some(true);

        match page_login_state {
            "logged_in" => {}
            "logged_out" | "challenge" => {
                let reason = info["login"]["reason"]
                    .as_str()
                    .unwrap_or("sign-in is required")
                    .to_string();
                let _ = self.app.emit(
                    "evt",
                    provider_notice(
                        "provider-login-required",
                        &self.adapter.name,
                        &reason,
                        self.silent,
                    ),
                );
                // Give the user a bounded window to finish signing in inside the
                // provider window before failing the send.
                match self.await_login(180).await {
                    Ok(_) => {}
                    Err(_) => return Err(ProviderError::NeedsLogin),
                }
            }
            _ => {
                // "unknown"/"loading": the detector could not positively confirm
                // an authenticated session. A visible, editable composer with no
                // login/challenge signals is enough to ATTEMPT the send — the
                // submission-confirmation + response-push path decides the real
                // outcome, and unknown outcomes are never resent.
                if input_found {
                    let reason = info["login"]["reason"]
                        .as_str()
                        .unwrap_or("provider login state is unverified")
                        .to_string();
                    *self.state.submission_unconfirmed.lock().unwrap() = None;
                    let _ = self.app.emit(
                        "evt",
                        provider_notice(
                            "provider-login-unverified",
                            &self.adapter.name,
                            &reason,
                            self.silent,
                        ),
                    );
                } else {
                    // No composer and no definitive state: give the SPA a
                    // bounded chance to finish rendering before declaring it
                    // unreachable.
                    match self.await_known_login(Duration::from_secs(30)).await {
                        Ok(LoginState::LoggedIn { .. }) => {}
                        Ok(LoginState::LoggedOut { .. }) | Ok(LoginState::Challenge { .. }) => {
                            let _ = self.app.emit(
                                "evt",
                                provider_notice(
                                    "provider-login-required",
                                    &self.adapter.name,
                                    "sign-in is required",
                                    self.silent,
                                ),
                            );
                            return Err(ProviderError::NeedsLogin);
                        }
                        _ => {
                            let e = actionable_composer_error(&self.state.login.lock().unwrap());
                            let e = set_bridge_err(&self.state.last_bridge_error, e);
                            let _ = self.app.emit(
                                "evt",
                                provider_notice(
                                    "provider-bridge-unreachable",
                                    &self.adapter.name,
                                    &e,
                                    self.silent,
                                ),
                            );
                            return Err(ProviderError::BridgeUnreachable(e));
                        }
                    }
                }
            }
        }

        // Reuse the provider chat for every task in the same stable Neelima
        // conversation. A different conversation starts a new provider chat.
        let already = self.state.chat_started_for.lock().unwrap().clone();
        let new_chat_start = std::time::Instant::now();
        if should_start_provider_chat(first_of_task, already.as_deref(), conversation_id) {
            if let Err(e) = self.fire("new_chat", &json!(null)) {
                return Err(ProviderError::PageChanged(format!(
                    "could not start a provider chat: {e}"
                )));
            }
            self.hub.note(format!(
                "submit trace: new_chat fired in {}ms",
                new_chat_start.elapsed().as_millis()
            ));
            *self.state.chat_started_for.lock().unwrap() = Some(conversation_id.to_string());
        } else {
            self.hub.note(format!(
                "submit trace: new_chat skipped at +{}ms",
                new_chat_start.elapsed().as_millis()
            ));
        }

        // Ensure the composer still exists immediately before the send; an SPA
        // navigation between the probe above and the send can invalidate it.
        if page_login_state == "logged_in" || input_found {
            let recheck_start = std::time::Instant::now();
            let info = if page_login_state == "logged_in" {
                match self.call("page_info", &json!(null)).await {
                    Ok(info) => {
                        self.hub.note(format!(
                            "submit trace: send recheck page_info resolved in {}ms",
                            recheck_start.elapsed().as_millis()
                        ));
                        info
                    }
                    Err(e) => return Err(e),
                }
            } else {
                info.clone()
            };
            if info["input_found"].as_bool() != Some(true) {
                return Err(ProviderError::PageChanged(format!(
                    "chat composer is no longer available (page state: {})",
                    info["login"]["reason"].as_str().unwrap_or("unknown")
                )));
            }
        }

        let baseline = self.state.last_message.lock().unwrap().0;
        self.state
            .response_baseline
            .store(baseline, Ordering::Release);
        // Snapshot the reply text already on screen. One reused provider chat
        // keeps the previous answer mounted, so "has a reply" alone is not
        // proof that the NEW prompt was answered.
        let capture_start = std::time::Instant::now();
        let baseline_text = capture_reply_detail(&self.app, &self.hub, 3_000)
            .await
            .ok()
            .flatten()
            .and_then(|v| v["text"].as_str().map(str::to_owned))
            .unwrap_or_default();
        self.hub.note(format!(
            "submit trace: reply baseline captured in {}ms len={}",
            capture_start.elapsed().as_millis(),
            baseline_text.len()
        ));
        *self.state.response_baseline_text.lock().unwrap() = baseline_text.clone();
        *self.state.submission_unconfirmed.lock().unwrap() = None;

        // A10 + budget: trust only the explicit acknowledgement returned after
        // the provider UI confirms that the submitted prompt entered its chat.
        // The page-side path always resolves (~11 s worst case) — this budget is
        // larger, so the RPC is never cancelled mid-submission.
        self.hub.note(format!(
            "submit trace: submitting at +{}ms",
            send_started.elapsed().as_millis()
        ));
        // 3S-4b-2 post-audit: the submission-start linearization point. Every
        // stage above is setup that cannot transmit; this decision is the last
        // Rust-side check before the page is asked to submit, so a mode change,
        // cancellation or supersession that wins before it refuses the send
        // instead of racing the click. A refusal returns here without ever
        // evaluating the page call.
        if let Err(error) = commit_submission(self.submit_guard.as_ref()) {
            self.hub
                .note("submit trace: submission refused by the execution guard".into());
            return Err(error);
        }
        let send_rpc_start = std::time::Instant::now();
        self.emit_state(request_id, REQUEST_SUBMITTING, None);
        // Bind the correlation ID in the page runtime itself before submitting.
        // Every assistant push from this round must carry this ID; a stale
        // previous ID would be rejected by the request registry and the reply
        // would only arrive through the slower read-only backstop.
        if let Err(e) = self.fire("set_request", &json!({ "request_id": request_id })) {
            self.hub
                .note(format!("submit trace: set_request fire failed: {e}"));
        }
        let result = self
            .call_with_timeout(
                "send_message",
                &json!({
                    "text": text,
                    "quiet_ms": self.adapter.quiet_ms,
                    "request_id": request_id,
                    // v1.5.0: staged images ride to the runtime, which uploads
                    // them through the provider's own file input and verifies
                    // the upload BEFORE submitting; a failed upload aborts the
                    // send before anything reaches the model.
                    "images": std::mem::take(&mut *self.state.pending_images.lock().unwrap()),
                    // Phase 3O checkpoint 3: the page chain clamps every
                    // pre-click stage to this shared deadline, so it always
                    // resolves INSIDE the RPC budget and SEND_IN_FLIGHT can
                    // never outlive the send (the live follow-up submits
                    // stalled past 25s and latched the busy flag).
                    "budget_ms": SEND_CALL_TIMEOUT_MS - 2_000,
                }),
                SEND_CALL_TIMEOUT_MS,
            )
            .await;
        self.hub.note(format!(
            "submit trace: send_message rpc done at {}ms submit_confirmed={}",
            send_rpc_start.elapsed().as_millis(),
            result
                .as_ref()
                .ok()
                .and_then(|v| v["submission_confirmed"].as_bool())
                .unwrap_or(false)
        ));
        let result = result?;
        classify_send_result(&self.state, &result)?;
        // Metadata-only lifecycle event: identifies the last successful stage
        // without carrying prompt or response text.
        self.emit_state(
            request_id,
            if result["submission_confirmed"].as_bool() == Some(true) {
                REQUEST_SUBMITTED
            } else {
                REQUEST_SUBMISSION_UNCONFIRMED
            },
            None,
        );

        // Read-only backstop. The page's own completion watch is the primary
        // path; this covers the cases where it is silenced (renderer
        // throttling, an SPA container swap, selector drift, a stuck stop
        // control). It NEVER resends the prompt and NEVER touches the page.
        //
        // Delivery rule: a non-empty reply that differs from the pre-send text,
        // no streaming stop control, and the same text on two consecutive
        // polls. Two agreeing reads keep half-streamed tool blocks from being
        // delivered as if they were complete.
        let net_app = self.app.clone();
        let net_state = self.state.clone();
        let net_hub = self.hub.clone();
        let net_silent = self.silent;
        let net_baseline = baseline;
        let net_timeout_ms = self.adapter.response_timeout_ms;
        let net_request_id = request_id.to_string();
        tauri::async_runtime::spawn(async move {
            let started = tokio::time::Instant::now();
            let deadline = started + Duration::from_millis(net_timeout_ms);
            let mut stable: Option<String> = None;
            // AIQ-2: adaptive poll schedule. The old fixed 5 s cadence meant a
            // backstop-only delivery waited up to 5 s for the first read and
            // another 5 s for the confirming read (AIQ-0 hypothesis 1: 10–13 s
            // flat after page completion). The rules are UNCHANGED — read-only
            // RPC, candidate rule, two agreeing reads, deliver once, deadline —
            // only the spacing adapts:
            //   first probe 1.5 s after submission;
            //   2.5 s cadence while no candidate exists (still generating);
            //   1.5 s follow-up once a stable candidate exists (tight pair).
            // Worst case from completion drops to ~4 s; a generation-stable
            // reply costs the same small number of RPCs as before.
            let mut poll_delay = Duration::from_millis(1_500);
            loop {
                tokio::time::sleep(poll_delay).await;
                if !*net_state.task_active.lock().unwrap() {
                    return; // task finished or aborted; nothing to deliver to
                }
                if net_state.response_baseline.load(Ordering::Acquire) != net_baseline {
                    return; // a newer send owns the reply slot now
                }
                let already = {
                    let (seq, text) = net_state.last_message.lock().unwrap().clone();
                    seq > net_baseline && !text.trim().is_empty()
                };
                if already {
                    return; // the watch delivered first
                }
                let detail = capture_reply_detail(&net_app, &net_hub, 8_000)
                    .await
                    .ok()
                    .flatten();
                let candidate = backstop_candidate(detail.as_ref(), &baseline_text);
                match candidate {
                    Some(text) if stable.as_deref() == Some(text.as_str()) => {
                        let mut last = net_state.last_message.lock().unwrap();
                        if last.0 > net_baseline {
                            return; // lost the race with the watch: deliver once
                        }
                        last.0 = net_baseline + 1;
                        last.1 = text.clone();
                        drop(last);
                        // AIQ-2: record the backstop leg in the delivery ring.
                        // `received_ms` is rewound to the poller spawn (≈
                        // submission) so the Rust segment reports the honest
                        // submission→delivery span instead of a fake ~0.
                        {
                            let store = net_app
                                .state::<Arc<crate::delivery::DeliveryTimelineStore>>();
                            let elapsed_ms = started.elapsed().as_millis() as u64;
                            store.record(crate::delivery::DeliveryTimelineRecord {
                                request_id: net_request_id.clone(),
                                seq: net_baseline + 1,
                                adapter: mounted_adapter_id(&net_state),
                                received_ms: crate::history::now_ms()
                                    .saturating_sub(elapsed_ms),
                                page_marks: Vec::new(),
                                accept_ms: None,
                                delivered_ms: Some(crate::history::now_ms()),
                                via: "backstop",
                                text_len: text.len(),
                                push_retries: 0,
                            });
                        }
                        // The page watch is the primary reporter; when the
                        // backstop wins instead, close the lifecycle here so
                        // the contract still reports one terminal state. Emit
                        // the state BEFORE waking the agent, so a fast next
                        // round cannot observe a stale "streaming" status.
                        if !net_silent {
                            let provider = mounted_adapter_id(&net_state);
                            let state_ref: &WebviewState = &net_state;
                            emit_request_state(
                                &net_app,
                                state_ref,
                                &provider,
                                &net_request_id,
                                REQUEST_COMPLETED,
                                None,
                            );
                        }
                        net_state.message_notify.notify_one();
                        net_hub.note(format!(
                            "backstop delivered reply after {}ms (len={})",
                            started.elapsed().as_millis(),
                            text.len()
                        ));
                        let _ = net_app.emit(
                            "evt",
                            json!({"kind": "assistant-captured", "at_ms": 0, "len": text.len(), "silent": net_silent}),
                        );
                        return;
                    }
                    other => {
                        stable = other;
                        // Adaptive spacing (see the comment above): once a
                        // stable candidate exists the confirming read comes
                        // 1.5 s later; otherwise keep a 2.5 s probe cadence.
                        poll_delay = if stable.is_some() {
                            Duration::from_millis(1_500)
                        } else {
                            Duration::from_millis(2_500)
                        };
                    }
                }
                if tokio::time::Instant::now() >= deadline {
                    net_hub.note("backstop gave up at the reply deadline".into());
                    return;
                }
            }
        });
        Ok(())
    }

    /// Wait for the assistant message push (A3). Cancel-safe via Notify.
    pub async fn wait_reply(&mut self, cancel: Arc<Notify>) -> Result<String, String> {
        let start_seq = self.state.response_baseline.load(Ordering::Acquire);
        // An unconfirmed submission may or may not have reached the provider:
        // wait a bounded window for a reply push, then report the uncertainty
        // instead of sitting out the full provider timeout.
        let unconfirmed = self.state.submission_unconfirmed.lock().unwrap().clone();
        let timeout = if unconfirmed.is_some() {
            Duration::from_millis(UNCONFIRMED_REPLY_WAIT_MS.min(self.adapter.response_timeout_ms))
        } else {
            Duration::from_millis(self.adapter.response_timeout_ms)
        };
        let outcome = wait_for_reply_state(&self.state, start_seq, timeout, cancel).await;
        match outcome {
            Ok(text) => Ok(text),
            Err(e) => {
                let provider_failure = self.state.response_error.lock().unwrap().is_some();
                let request_id = self.state.active_request.lock().unwrap().clone();
                // AIQ-1 Track D: the failure boundary is stamped into the main
                // log with the same correlation ids as the round start, so the
                // two lines bracket every failed round in neelima.log alone.
                if let Some(request_id) = request_id.as_deref() {
                    let _ = crate::app_log::write(
                        "provider",
                        &format!(
                            "browser round failed request={} category={} detail={}",
                            &request_id[request_id.len().saturating_sub(8)..],
                            if provider_failure {
                                "provider_error"
                            } else if e == "stopped" {
                                "cancelled"
                            } else if e.contains("response timeout") {
                                "timeout"
                            } else {
                                "reply_wait_failed"
                            },
                            if e.chars().count() > 200 {
                                format!("{}…", e.chars().take(200).collect::<String>())
                            } else {
                                e.clone()
                            }
                        ),
                    );
                    if provider_failure {
                        self.emit_state(request_id, REQUEST_FAILED, Some("provider_error"));
                    } else if e == "stopped" {
                        // C5: report the cancel REQUEST first, then its
                        // completion — the two are distinguishable.
                        self.emit_state(request_id, REQUEST_CANCEL_REQUESTED, None);
                        self.emit_state(request_id, reply_wait_state(&e), None);
                    } else {
                        self.emit_state(request_id, reply_wait_state(&e), None);
                    }
                }
                // Tear down the page-side watch. Waiting again after it has
                // finished is not allowed, and a late completion push must not
                // land in the next request's window.
                let _ = self.fire("cancel_response", &json!(null));
                if let Some(note) = self.state.submission_unconfirmed.lock().unwrap().clone() {
                    if e.contains("response timeout") {
                        return Err(format!(
                            "{} and no assistant reply arrived within {}s. The prompt outcome is unknown — Neelima did NOT resend it. Open the provider window to check the conversation, then retry or start a new task.",
                            note,
                            timeout.as_secs()
                        ));
                    }
                }
                Err(e)
            }
        }
    }
}

/// One-shot, read-only reply capture from the provider page via the
/// `capture_reply` page method. Returns Some(text) only when the page reports
/// a present, non-empty reply candidate. Never resends anything.
pub async fn capture_reply_once(
    app: &tauri::AppHandle,
    hub: &Arc<BridgeHub>,
    timeout_ms: u64,
) -> Result<Option<String>, String> {
    match capture_reply_detail(app, hub, timeout_ms).await {
        Ok(Some(v)) => {
            let has_reply = v["has_reply"].as_bool() == Some(true);
            let text = v["text"].as_str().unwrap_or("").to_string();
            if has_reply && !text.trim().is_empty() {
                Ok(Some(text))
            } else {
                Ok(None)
            }
        }
        Ok(None) => Ok(None),
        Err(e) => Err(e),
    }
}

/// Full `capture_reply` payload (text, assistant count, stop-control state).
/// Metadata only — the payload never leaves this process except as the reply
/// text the agent already needs. Returns None when the page did not answer.
pub async fn capture_reply_detail(
    app: &tauri::AppHandle,
    hub: &Arc<BridgeHub>,
    timeout_ms: u64,
) -> Result<Option<Value>, String> {
    let Some(wv) = app.get_webview(PROVIDER_LABEL) else {
        return Ok(None);
    };
    let (req_id, nonce, rx) = hub.begin();
    let js = format!(
        "window.__LB__ && window.__LB__.call('capture_reply', null, {:?}, {:?})",
        req_id, nonce
    );
    if let Err(e) = wv.eval(js) {
        hub.cancel(&req_id);
        return Err(format!("capture eval failed: {e}"));
    }
    match BridgeHub::wait(rx, timeout_ms).await {
        Ok(v) if v["ok"] == true => Ok(Some(v["value"].clone())),
        Ok(_) => Ok(None),
        Err(_) => {
            hub.cancel(&req_id);
            Ok(None)
        }
    }
}

async fn wait_for_reply_state(
    state: &WebviewState,
    start_seq: u64,
    timeout: Duration,
    cancel: Arc<Notify>,
) -> Result<String, String> {
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        let notified = state.message_notify.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        // A page-reported generation failure ends the wait immediately; the
        // agent must not sit out the full provider deadline after an error.
        if let Some((_, message)) = state.response_error.lock().unwrap().clone() {
            return Err(format!("provider reported an error: {message}"));
        }
        let (seq, text) = state.last_message.lock().unwrap().clone();
        if seq > start_seq && !text.trim().is_empty() {
            return Ok(text);
        }
        tokio::select! {
            _ = &mut notified => {},
            _ = cancel.notified() => return Err("stopped".into()),
            _ = tokio::time::sleep_until(deadline) => {
                return Err("response timeout waiting for the assistant message".into());
            },
        }
    }
}

/// The read-only backstop's delivery rule. A candidate must be a real reply,
/// not the previous turn still mounted in a reused provider chat, and not a
/// reply that is still streaming.
fn backstop_candidate(detail: Option<&Value>, baseline_text: &str) -> Option<String> {
    let v = detail?;
    let has_reply = v["has_reply"].as_bool() == Some(true);
    let streaming = v["stop_visible"].as_bool() == Some(true);
    let text = v["text"].as_str().unwrap_or("").trim().to_string();
    (!text.is_empty() && has_reply && !streaming && text != baseline_text).then_some(text)
}

fn actionable_composer_error(state: &LoginState) -> String {
    let reason = match state {
        LoginState::Unknown { reason, .. } | LoginState::Loading { reason, .. } => reason.as_str(),
        LoginState::Challenge { reason, .. } => reason.as_str(),
        LoginState::LoggedOut { .. } => "sign-in is required",
        LoginState::LoggedIn { .. } => {
            "provider chat was reported ready, but its composer could not be reached"
        }
    };
    format!("{reason}. Open the provider sign-in window to refresh it, or choose a configured Ollama/LM Studio model. Neelima did not submit the prompt.")
}

impl From<ProviderError> for String {
    fn from(e: ProviderError) -> String {
        e.message()
    }
}

/// Typed provider errors; the agent surfaces these without silently changing
/// providers or moving the conversation out of Neelima.
#[derive(Debug, Clone)]
pub enum ProviderError {
    NeedsLogin,
    BridgeUnreachable(String),
    /// A DIFFERENT provider profile is mounted while this task is running, so
    /// no send can be attempted. This is not page drift and must never be
    /// reported as "provider page changed" — that message would send the user
    /// hunting for stale selectors while the real cause is provider switching.
    ProfileLocked(String),
    /// 3S-4b-5: a silent authoring run found the shared provider window still
    /// open for another profile. This is the same safe busy refusal as
    /// `ProfileLocked`, but "finish or stop the running task" is misleading
    /// here: the only task is the authoring request itself and the finished
    /// page simply belongs to a different profile. Closing the pane is the
    /// repair, and nothing has been transmitted at this point.
    ProfileNeedsClose(String),
    PageChanged(String),
    Timeout(String),
    SendFailed(String),
    /// 3S-4b-2 post-audit: the Rust-side submission-start decision refused. The
    /// page-side submit RPC was never evaluated, so nothing was transmitted.
    NotAuthorized(String),
    /// SEC-002 Phase B: the central outbound content policy refused this
    /// message. No transport was reached, so nothing was transmitted and no
    /// retry may resend the unreviewed text.
    PolicyRefused(String),
}

impl ProviderError {
    pub fn message(&self) -> String {
        match self {
            ProviderError::NeedsLogin => "Provider sign-in or verification is required. Open the provider sign-in window, complete it, then retry; or select a configured API/local model.".into(),
            ProviderError::BridgeUnreachable(d) => format!("can't reach the provider page ({d})"),
            ProviderError::ProfileLocked(d) => format!(
                "{d}. Neelima kept the provider window it is already using; finish or stop the running task before switching providers, then retry."
            ),
            ProviderError::ProfileNeedsClose(d) => format!(
                "{d}. Nothing was sent. Close the provider window in Settings → Providers, then start the authoring request again."
            ),
            ProviderError::PageChanged(d) => {
                format!("provider page changed (selectors may be stale): {d}")
            }
            ProviderError::Timeout(d) => format!("provider timeout: {d}"),
            ProviderError::SendFailed(d) => format!("send failed: {d}"),
            ProviderError::NotAuthorized(d) => format!("submission refused before sending: {d}"),
            // Already a complete, sanitized sentence from `outbound::authorize`.
            ProviderError::PolicyRefused(d) => d.clone(),
        }
    }
}

impl std::fmt::Display for ProviderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message())
    }
}

fn classify_send_result(state: &WebviewState, result: &Value) -> Result<(), ProviderError> {
    match result["error_type"].as_str() {
        // Nothing was clicked / nothing was submitted: a known, safe failure.
        Some("page_changed") => Err(ProviderError::PageChanged(
            result["error"]
                .as_str()
                .unwrap_or("provider input selector is missing")
                .to_string(),
        )),
        // The click happened but the provider did not confirm the prompt
        // entered its conversation. Outcome UNKNOWN: continue (the response
        // watch stays armed in the page), remember the uncertainty, and never
        // resend. wait_reply reports it honestly if no reply arrives.
        Some("send_unconfirmed") => {
            let note = result["warning"]
                .as_str()
                .unwrap_or("the provider did not confirm the prompt entered its conversation")
                .to_string();
            *state.submission_unconfirmed.lock().unwrap() = Some(note);
            Ok(())
        }
        Some(_) => Err(ProviderError::SendFailed(
            result["error"]
                .as_str()
                .unwrap_or("provider rejected the send")
                .to_string(),
        )),
        None => Ok(()),
    }
}

fn set_bridge_err(slot: &Mutex<Option<String>>, e: String) -> String {
    *slot.lock().unwrap() = Some(e.clone());
    e
}

pub fn is_mounted(state: &WebviewState, profile_id: &str, adapter_id: &str) -> bool {
    state
        .mounted
        .lock()
        .unwrap()
        .as_ref()
        .map(|m| m.profile_id == profile_id && m.adapter_id == adapter_id)
        .unwrap_or(false)
}

fn mounted_profile_matches(
    current: Option<&MountedProfile>,
    profile_id: &str,
    adapter_id: &str,
) -> bool {
    current
        .map(|m| m.profile_id == profile_id && m.adapter_id == adapter_id)
        .unwrap_or(false)
}

/// Identity of the live provider mount. `None` means there is no session.
pub fn current_session_generation(state: &WebviewState) -> Option<u64> {
    state.mounted.lock().unwrap().as_ref().map(|m| m.generation)
}

/// Push-event intake from bridge.rs.
pub fn on_page_ready(app: &tauri::AppHandle, runtime_id: &str) {
    let st: State<'_, Arc<WebviewState>> = app.state();
    if !valid_runtime_id(runtime_id) {
        return;
    }
    *st.runtime_session.lock().unwrap() = Some(runtime_id.to_string());
    *st.last_message.lock().unwrap() = (0, String::new());
    st.response_baseline.store(0, Ordering::Release);
    // A (re)loaded document has no send bound to it; drop any stale ID so a
    // previous page's completion cannot answer this page's request.
    *st.active_request.lock().unwrap() = None;
    *st.response_error.lock().unwrap() = None;
    *st.request_streaming.lock().unwrap() = false;
    *st.active_task.lock().unwrap() = None;
    *st.active_conversation.lock().unwrap() = None;
    st.stream.lock().unwrap().clear();
    st.page_ready.store(true, Ordering::Release);
    st.ready.notify_waiters();
    let _ = app.emit(
        "evt",
        json!({"kind": "provider-page-ready", "silent": authoring_page_active(&st)}),
    );
}

pub fn on_login_state(
    webview: &Webview,
    app: &tauri::AppHandle,
    state_s: String,
    url: String,
    reason: String,
) {
    let st: State<'_, Arc<WebviewState>> = app.state();
    // SEC-001 follow-up: `logged_in` is accepted only from the provider's own
    // primary origin. The app surface (tauri.localhost / app origins), an auth
    // hop, or any other page may report loading/signed-out/challenge/unknown,
    // but can never establish an authenticated provider session.
    let primary_origin = webview
        .url()
        .ok()
        .map(|current| {
            app.try_state::<Arc<BridgeHub>>()
                .map(|hub| hub.primary_origin_allowed(&current))
                .unwrap_or(false)
        })
        .unwrap_or(false);
    let next = reported_login_state(&state_s, &url, &reason, primary_origin);
    let (emitted_state, emitted_reason) = match &next {
        LoginState::LoggedIn { .. } => ("logged_in", String::new()),
        LoginState::LoggedOut { .. } => ("logged_out", String::new()),
        LoginState::Loading { reason, .. } => ("loading", reason.clone()),
        LoginState::Challenge { reason, .. } => ("challenge", reason.clone()),
        LoginState::Unknown { reason, .. } => ("unknown", reason.clone()),
    };
    {
        let mut login = st.login.lock().unwrap();
        *login = next;
    }
    // 3S-4b-3: `provider-login-state` is a Chat surface signal (it can move the
    // provider pane and toast). During a silent authoring run the page's login
    // pushes must update state and wake the authoring waiter, but must not
    // repaint Chat; the authoring dialog learns the outcome from the
    // `login_required` frame instead.
    if !authoring_page_active(&st) {
        let _ = app.emit(
            "evt",
            json!({"kind": "provider-login-state", "state": emitted_state, "url": url, "reason": emitted_reason}),
        );
    }
    st.login_changed.notify_waiters();
}

/// Streaming preview only. Rejected unless it belongs to the live page and
/// the send Rust is currently waiting on; it never feeds the agent loop.
pub fn on_assistant_partial(
    webview: &Webview,
    runtime_id: &str,
    request_id: &str,
    text: String,
    truncated: bool,
) {
    if text.trim().is_empty() {
        return;
    }
    if let Some(app) = webview.app_handle_or_empty() {
        let st: State<'_, Arc<WebviewState>> = app.state();
        let accepted = {
            let current_runtime = st.runtime_session.lock().unwrap();
            let active_request = st.active_request.lock().unwrap();
            current_runtime.as_deref() == Some(runtime_id)
                && active_request.as_deref() == Some(request_id)
        };
        if !accepted {
            let _ = app.emit(
                "evt",
                json!({"kind": "assistant-partial-rejected", "request_id": request_id}),
            );
            return;
        }
        {
            let mut stream = st.stream.lock().unwrap();
            if *stream == text {
                return; // nothing new to display
            }
            *stream = text.clone();
        }
        // First preview of this request: report the streaming transition once.
        let mark_streaming = {
            let mut streamed = st.request_streaming.lock().unwrap();
            let first = !*streamed;
            *streamed = true;
            first
        };
        // 3S-4b-3: a silent authoring execution consumes its reply from this
        // state directly. Its preview and registry transition must not reach
        // the normal Chat surfaces, because the preview carries the reply text.
        let quiet = authoring_page_active(&st);
        if mark_streaming && !quiet {
            let provider = mounted_adapter_id(&st);
            let state_ref: &WebviewState = &st;
            emit_request_state(
                &app,
                state_ref,
                &provider,
                request_id,
                REQUEST_STREAMING,
                None,
            );
        }
        if !quiet {
            let _ = app.emit(
                "evt",
                json!({
                    "kind": "assistant-partial",
                    "request_id": request_id,
                    "text": text,
                    "truncated": truncated
                }),
            );
        }
    }
}

/// Page-side generation failure (provider error banner, interrupted stream,
/// removed response). Only the active request may fail; a stale report is
/// diagnosed and dropped. Never carries prompt/reply text.
pub fn on_response_error(webview: &Webview, runtime_id: &str, request_id: &str, message: &str) {
    if let Some(app) = webview.app_handle_or_empty() {
        let st: State<'_, Arc<WebviewState>> = app.state();
        let accepted = {
            let current_runtime = st.runtime_session.lock().unwrap();
            let active_request = st.active_request.lock().unwrap();
            current_runtime.as_deref() == Some(runtime_id)
                && active_request.as_deref() == Some(request_id)
        };
        if !accepted {
            let _ = app.emit(
                "evt",
                json!({
                    "kind": "assistant-push-rejected",
                    "request_id": request_id,
                    "reason": "stale provider error report"
                }),
            );
            return;
        }
        let bounded: String = message.chars().take(300).collect();
        *st.response_error.lock().unwrap() = Some((request_id.to_string(), bounded));
        st.message_notify.notify_one();
    }
}

pub fn on_assistant_message(
    webview: &Webview,
    runtime_id: &str,
    request_id: &str,
    text: String,
    seq: u64,
) {
    // Compatibility wrapper: callers without timeline data (tests, older
    // entry points) get an untimed record path.
    on_assistant_message_timed(
        webview,
        runtime_id,
        request_id,
        text,
        seq,
        std::time::Instant::now(),
        Vec::new(),
    );
}

/// AIQ-2: full entry point with delivery-timeline data. `received` starts
/// the Rust clock domain; `marks` are the sanitized page-clock marks.
pub fn on_assistant_message_timed(
    webview: &Webview,
    runtime_id: &str,
    request_id: &str,
    text: String,
    seq: u64,
    received: std::time::Instant,
    marks: Vec<crate::delivery::DeliveryMark>,
) {
    let _ = webview;
    if let Some(app) = webview.app_handle_or_empty() {
        let st: State<'_, Arc<WebviewState>> = app.state();
        let accepted = {
            let current_runtime = st.runtime_session.lock().unwrap();
            let active_request = st.active_request.lock().unwrap().clone();
            let mut last = st.last_message.lock().unwrap();
            if current_runtime
                .as_deref()
                .map(|current| {
                    accept_assistant_push(
                        current,
                        last.0,
                        runtime_id,
                        seq,
                        active_request.as_deref(),
                        request_id,
                    )
                })
                .unwrap_or(false)
                && !text.trim().is_empty()
            {
                *last = (seq, text.clone());
                true
            } else {
                false
            }
        };
        // AIQ-2: record the round in the delivery ring regardless of the
        // accept decision — a REJECTED push is exactly the signal the latency
        // investigation needs (AIQ-0 hypothesis 1 discriminator), so it is
        // kept with via="rejected" semantics via no marks/legs. Rejected
        // records are cheap metadata and make the backstop share measurable.
        {
            let store = app.state::<Arc<crate::delivery::DeliveryTimelineStore>>();
            if accepted {
                let adapter = mounted_adapter_id(&st);
                // AIQ-5: merge the output-side estimate into the round's
                // usage event (the store merges by request_id).
                if let Some(store) = app.try_state::<Arc<crate::usage::UsageStore>>() {
                    let _ = store.record(
                        &app,
                        crate::usage::UsageEvent {
                            request_id: request_id.to_string(),
                            provider: format!("web:{adapter}"),
                            model: String::new(),
                            ts: crate::history::now_ms(),
                            tokens_in: None,
                            tokens_out: Some(crate::usage::estimate_tokens(text.len())),
                            cached: None,
                            reasoning: None,
                            cost: None,
                            source: "estimated".into(),
                            retry_of: None,
                            pricing_version: None,
                            via: Some("push".into()),
                        },
                    );
                }
                let push_retries = marks
                    .iter()
                    .filter(|m| m.s.starts_with("push_retry_"))
                    .count() as u32;
                store.record(crate::delivery::DeliveryTimelineRecord {
                    request_id: request_id.to_string(),
                    seq,
                    adapter,
                    received_ms: crate::history::now_ms(),
                    page_marks: marks,
                    accept_ms: Some(received.elapsed().as_millis() as u64),
                    delivered_ms: None,
                    via: "push",
                    text_len: text.len(),
                    push_retries,
                });
            } else {
                store.record(crate::delivery::DeliveryTimelineRecord {
                    request_id: request_id.to_string(),
                    seq,
                    adapter: String::new(),
                    received_ms: crate::history::now_ms(),
                    page_marks: Vec::new(),
                    accept_ms: Some(received.elapsed().as_millis() as u64),
                    delivered_ms: None,
                    via: "rejected",
                    text_len: text.len(),
                    push_retries: 0,
                });
            }
        }
        if !accepted {
            // Correlation rejections must be diagnosable: a silently dropped
            // push looks identical to "no response ever arrived" and wastes a
            // live debugging session. Diagnose stale runtime vs stale seq.
            let (current_runtime, last_seq, active_request) = {
                let current_runtime = st.runtime_session.lock().unwrap();
                let last = st.last_message.lock().unwrap();
                let active = st.active_request.lock().unwrap().clone();
                (current_runtime.clone(), last.0, active)
            };
            let reason = match current_runtime.as_deref() {
                None => "no page ready has been processed yet",
                Some(current) if current != runtime_id => "stale runtime (page reloaded mid-wait)",
                Some(_) if active_request.as_deref() != Some(request_id) => {
                    "stale request (reply belongs to an earlier send)"
                }
                Some(_) if seq <= last_seq => "stale sequence (duplicate or late push)",
                Some(_) => "empty response text",
            };
            let _ = app.emit(
                "evt",
                json!({
                    "kind": "assistant-push-rejected",
                    "request_id": request_id,
                    "seq": seq,
                    "reason": reason
                }),
            );
            return;
        }
        // A delivered reply is positive proof of an authenticated provider
        // session: flip the login posture so the sign-in card stops claiming
        // "unknown" for a profile that is demonstrably chatting.
        {
            let mut login = st.login.lock().unwrap();
            if !matches!(*login, LoginState::LoggedIn { .. }) {
                let url = match &*login {
                    LoginState::LoggedIn { url }
                    | LoginState::LoggedOut { url }
                    | LoginState::Unknown { url, .. }
                    | LoginState::Loading { url, .. }
                    | LoginState::Challenge { url, .. } => url.clone(),
                };
                *login = LoginState::LoggedIn { url };
            }
        }
        st.stream.lock().unwrap().clear();
        st.message_notify.notify_one();
        st.login_changed.notify_waiters();
        // 3S-4b-3: the authoring waiter was just notified from `last_message`.
        // Everything below is normal-Chat reporting (a completion marker, a
        // request-registry transition and a login toast), so a silent authoring
        // execution must not emit any of it.
        if !authoring_page_active(&st) {
            let _ = app.emit(
                "evt",
                json!({
                    "kind": "assistant-stream-complete",
                    "request_id": request_id,
                    "len": text.len()
                }),
            );
            let provider = mounted_adapter_id(&st);
            let state_ref: &WebviewState = &st;
            emit_request_state(
                &app,
                state_ref,
                &provider,
                request_id,
                REQUEST_COMPLETED,
                None,
            );
            let _ = app.emit(
                "evt",
                json!({"kind": "provider-login-state", "state": "logged_in", "url": "", "reason": "assistant reply received"}),
            );
        }
    }
}

fn valid_runtime_id(value: &str) -> bool {
    (8..=128).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

fn should_start_provider_chat(
    first_of_task: bool,
    active_conversation: Option<&str>,
    conversation_id: &str,
) -> bool {
    first_of_task && active_conversation != Some(conversation_id)
}

fn accept_runtime_sequence(
    current_runtime: &str,
    last_seq: u64,
    incoming_runtime: &str,
    incoming_seq: u64,
) -> bool {
    current_runtime == incoming_runtime && incoming_seq > last_seq
}

/// Every push must match the live page instance, be newer than the last
/// delivered sequence, AND belong to the send Rust is currently waiting on.
/// The request check is what prevents a late completion from an abandoned
/// round being used as the answer to a newer prompt.
fn accept_assistant_push(
    current_runtime: &str,
    last_seq: u64,
    incoming_runtime: &str,
    incoming_seq: u64,
    active_request: Option<&str>,
    incoming_request: &str,
) -> bool {
    accept_runtime_sequence(current_runtime, last_seq, incoming_runtime, incoming_seq)
        && active_request == Some(incoming_request)
}

/// Small helper so tests can compile without a real Webview handle.
trait WebviewHelper {
    fn app_handle_or_empty(&self) -> Option<tauri::AppHandle>;
}

impl WebviewHelper for Webview {
    fn app_handle_or_empty(&self) -> Option<tauri::AppHandle> {
        Some(self.app_handle().clone())
    }
}

/// Create (or re-point) the single provider webview. Destroys a previous one,
/// rotates the bridge nonce, and installs the navigation guard (B1).
pub async fn mount(
    app: &tauri::AppHandle,
    profile_id: &str,
    adapter: &Adapter,
    state: &WebviewState,
) -> Result<(), String> {
    // P1a: reject a malformed profile identity before any adapter work, any
    // marker check or any directory is built from it.
    if !valid_profile_id(profile_id) {
        return Err("invalid provider profile ID".into());
    }
    let _lifecycle = state.lifecycle.lock().unwrap();
    ensure_profile_ready(state, profile_id)?;
    // The marker outlives a crash: a wipe interrupted before this start leaves
    // one behind, and the profile stays closed until a clear confirms it gone.
    if valid_profile_id(profile_id) && pending_clear_marker(&profiles_dir(app)?, profile_id) {
        return Err(profile_incomplete_message(profile_id));
    }
    let hub: State<'_, Arc<BridgeHub>> = app.state();
    let current = state.mounted.lock().unwrap().clone();
    if mounted_profile_matches(current.as_ref(), profile_id, &adapter.id)
        && app.get_webview(PROVIDER_LABEL).is_some()
    {
        return Ok(());
    }
    if current.is_some() && *state.task_active.lock().unwrap() {
        return Err(PROFILE_LOCKED.to_string());
    }
    unmount_locked(app, state);
    let mount_nonce = hub.new_nonce();
    // Reset watch state for a fresh page.
    state.page_ready.store(false, Ordering::Release);
    *state.login.lock().unwrap() = LoginState::Loading {
        reason: "provider document is loading".into(),
        url: String::new(),
    };
    *state.last_message.lock().unwrap() = (0, String::new());
    *state.runtime_session.lock().unwrap() = None;
    *state.chat_started_for.lock().unwrap() = None;
    *state.last_bridge_error.lock().unwrap() = None;
    *state.hidden_since.lock().unwrap() = None;
    *state.parked.lock().unwrap() = false;

    let window = app.get_window("main").ok_or("main window missing")?;
    let script = injection_script(adapter, &mount_nonce);
    let url = if let Some(rest) = adapter.url.strip_prefix("app://") {
        WebviewUrl::App(rest.to_string().into())
    } else {
        WebviewUrl::External(
            tauri::Url::parse(&adapter.url).map_err(|e| format!("bad adapter url: {e}"))?,
        )
    };
    let start_domain = if adapter.allowed_domain.is_empty() {
        allowed_host(adapter)
    } else {
        adapter.allowed_domain.clone()
    };
    let auth_list = adapter.auth_domains.clone();
    hub.set_origin(&adapter.url, &start_domain, &auth_list);
    let adapter_url = adapter.url.clone();
    let adapter_name = adapter.name.clone();
    let nav_app = app.clone();
    let mut builder = WebviewBuilder::new(PROVIDER_LABEL, url)
        .initialization_script(script)
        .focused(false);
    #[cfg(windows)]
    {
        // Keep WebView2 timers and rendering live while the pane is parked or
        // hidden during a task. The first flag list is Tauri's Windows default
        // --disable-features set (kept intact); the rest disable background
        // throttling so a busy task is never slowed by pane visibility.
        builder = builder.additional_browser_args(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows",
        );
    }
    let nav_adapter = adapter_name.clone();
    let nav_adapter_url = adapter_url.clone();
    let nav_primary = start_domain.clone();
    let nav_auth = auth_list.clone();
    let builder = builder.on_navigation(move |url| {
        if provider_url_allowed(url, &nav_adapter_url, &nav_primary, &nav_auth, false) {
            log_navigation("allow", "top", url.host_str().unwrap_or(""), &nav_adapter, "");
            return true;
        }
        let host = url.host_str().unwrap_or(url.scheme()).to_string();
        log_navigation("deny", "top", &host, &nav_adapter, "not_allowlisted");
        let _ = nav_app.emit(
            "evt",
            json!({
                "kind": "notify",
                "level": "warn",
                "text": format!(
                    "Blocked navigation to {host}. Only {nav_adapter} and its sign-in pages may load in the provider window — nothing was opened outside Neelima."
                )
            }),
        );
        false
    });
    // SEC-001 follow-up: a popup is a second navigation surface and must obey
    // the same policy. This build has no governed second webview (no bridge
    // nonce, no navigation guard), so every request is denied explicitly rather
    // than left to WebView2's default, which hands the URL to the system
    // browser. The policy result is recorded so an approved popup flow can be
    // designed deliberately later.
    let popup_app = app.clone();
    let popup_adapter = adapter_name.clone();
    let popup_adapter_url = adapter_url.clone();
    let popup_primary = start_domain.clone();
    let popup_auth = auth_list.clone();
    let mut builder = builder.on_new_window(move |url, _features| {
        let host = url.host_str().unwrap_or(url.scheme()).to_string();
        let policy_allows =
            provider_url_allowed(&url, &popup_adapter_url, &popup_primary, &popup_auth, false);
        log_navigation(
            if policy_allows {
                "deny_allowed_by_policy"
            } else {
                "deny"
            },
            "popup",
            &host,
            &popup_adapter,
            if policy_allows {
                "popup_unsupported"
            } else {
                "not_allowlisted"
            },
        );
        let _ = popup_app.emit(
            "evt",
            json!({
                "kind": "notify",
                "level": "warn",
                "text": format!(
                    "Blocked a popup to {host}. Provider popups are never opened outside Neelima."
                )
            }),
        );
        NewWindowResponse::Deny
    });
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        builder = builder.data_directory(data_dir_for(app, profile_id)?);
    }
    #[cfg(target_os = "macos")]
    {
        builder = builder.data_store_identifier(store_id(profile_id));
    }
    let mut rect = *state.rect.lock().unwrap();
    // Guard against geometry reported before the pane ever rendered.
    if rect.w <= 1 || rect.h <= 1 {
        if let Ok(sz) = window.inner_size() {
            let dpr = window.scale_factor().unwrap_or(1.0);
            let w = (sz.width as f64 / dpr).max(400.0) as i32;
            let h = (sz.height as f64 / dpr - 120.0).max(300.0) as i32;
            rect = Rect {
                x: 272,
                y: 46,
                w,
                h,
            };
        }
    }
    let webview = window
        .add_child(
            builder,
            Position::Physical(tauri::PhysicalPosition::new(rect.x, rect.y)),
            Size::Physical(tauri::PhysicalSize::new(
                rect.w.max(1) as u32,
                rect.h.max(1) as u32,
            )),
        )
        .map_err(|e| format!("add_child failed: {e}"))?;
    let generation = state.session_seq.fetch_add(1, Ordering::AcqRel) + 1;
    *state.mounted.lock().unwrap() = Some(MountedProfile {
        profile_id: profile_id.to_string(),
        adapter_id: adapter.id.clone(),
        generation,
    });
    // add_child creates a visible child by default. Hide it immediately;
    // explicit login/inspector entry points reveal it after mount returns.
    hide_if_any(app, state);
    let _ = webview; // kept alive by the manager
    let _ = app.emit(
        "evt",
        serde_json::json!({
            "kind": "provider-mounted",
            "profile": profile_id,
            "adapter": adapter.id,
            "silent": authoring_page_active(state),
        }),
    );
    Ok(())
}

/// B1: public host extractor for URLs (used when saving user-built adapters).
pub fn host_of(url: &str) -> String {
    if url.starts_with("app://") {
        return String::new();
    }
    tauri::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_string()))
        .unwrap_or_default()
}

/// Extract the host of the adapter start URL. Bundled app pages use an empty
/// network-host allowlist and are checked against the internal app origin.
fn allowed_host(adapter: &Adapter) -> String {
    if adapter.url.starts_with("app://") {
        return String::new();
    }
    tauri::Url::parse(&adapter.url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_string()))
        .unwrap_or_default()
}

pub fn domain_allowed(host: &str, start: &str, auth: &[String]) -> bool {
    let host = host.to_ascii_lowercase();
    let start = start.to_ascii_lowercase();
    if host == start {
        return true;
    }
    // Subdomains of the start domain are allowed (login flows bounce through sso).
    if !start.is_empty() && host.ends_with(&format!(".{start}")) {
        return true;
    }
    auth.iter().any(|a| {
        let a = a.trim().trim_start_matches('.').to_ascii_lowercase();
        host == a || host.ends_with(&format!(".{a}"))
    })
}

pub fn provider_url_allowed(
    url: &tauri::Url,
    adapter_url: &str,
    primary_host: &str,
    auth_domains: &[String],
    primary_only: bool,
) -> bool {
    if adapter_url.starts_with("app://") {
        return matches!(url.scheme(), "app" | "tauri") && url.host_str() == Some("localhost")
            || matches!(url.scheme(), "http" | "https")
                && url.host_str() == Some("tauri.localhost");
    }
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    if domain_allowed(host, primary_host, &[]) {
        return true;
    }
    !primary_only && domain_allowed(host, "", auth_domains)
}

pub fn unmount_if_any(app: &tauri::AppHandle, state: &WebviewState) {
    let _lifecycle = state.lifecycle.lock().unwrap();
    unmount_locked(app, state);
}

/// Unmount while the caller holds `state.lifecycle`.
fn unmount_locked(app: &tauri::AppHandle, state: &WebviewState) {
    let had = state.mounted.lock().unwrap().take();
    // Invalidate both session-bound and timer-bound callbacks before closing.
    state.session_seq.fetch_add(1, Ordering::AcqRel);
    state.idle_timer_token.fetch_add(1, Ordering::AcqRel);
    state.hidden.store(true, Ordering::Release);
    if let Some(wv) = app.get_webview(PROVIDER_LABEL) {
        let _ = wv.close();
    }
    if let Some(hub) = app.try_state::<Arc<BridgeHub>>() {
        hub.clear_origin();
    }
    state.page_ready.store(false, Ordering::Release);
    state.login_changed.notify_waiters();
    state.ready.notify_waiters();
    *state.hidden_since.lock().unwrap() = None;
    if had.is_some() {
        let _ = app.emit(
            "evt",
            serde_json::json!({
                "kind": "provider-unmounted",
                "silent": authoring_page_active(state),
            }),
        );
    }
}

/// Retry budget for clearing a provider profile. WebView2 released the folder
/// in about three seconds in the native reproduction; the cap keeps a wedged
/// browser from hanging the command forever.
#[derive(Debug, Clone, Copy)]
struct ClearRetry {
    deadline: Duration,
    max_attempts: u32,
    initial_delay: Duration,
    max_delay: Duration,
}

const CLEAR_RETRY: ClearRetry = ClearRetry {
    deadline: Duration::from_secs(6),
    max_attempts: 12,
    initial_delay: Duration::from_millis(100),
    max_delay: Duration::from_millis(750),
};

/// Errors produced while the WebView2 browser process still owns files in the
/// profile. Retrying anything else (a permissions failure on a parent, an I/O
/// error) would only delay an honest error.
fn transient_profile_lock(error: &std::io::Error) -> bool {
    matches!(error.kind(), std::io::ErrorKind::PermissionDenied)
        || matches!(
            error.raw_os_error(),
            Some(5) | Some(16) | Some(32) | Some(145)
        )
}

fn profile_clearing_message(profile_id: &str) -> String {
    format!("provider session data for '{profile_id}' is being cleared; try again in a moment")
}

fn profile_incomplete_message(profile_id: &str) -> String {
    format!(
        "provider session data for '{profile_id}' was only partially cleared and is blocked: run Clear session again before using this provider"
    )
}

/// A mount may not open a profile that is being deleted or that a failed clear
/// left partially removed. Only the affected profile is blocked; every other
/// provider keeps mounting normally.
fn ensure_profile_ready(state: &WebviewState, profile_id: &str) -> Result<(), String> {
    let clearing = state.clearing.lock().unwrap();
    if clearing.active.as_deref() == Some(profile_id) {
        return Err(profile_clearing_message(profile_id));
    }
    if clearing.incomplete.contains(profile_id) {
        return Err(profile_incomplete_message(profile_id));
    }
    Ok(())
}

/// Clears are serialized: a second wipe never runs while one is in flight.
fn ensure_no_active_clear(state: &WebviewState) -> Result<(), String> {
    match state.clearing.lock().unwrap().active.as_ref() {
        Some(profile) => Err(profile_clearing_message(profile)),
        None => Ok(()),
    }
}

/// Drop a profile's partial-clear verdict. Called only when its directory is
/// confirmed absent (or was never there at all).
fn forget_partial_clear(state: &WebviewState, profile_id: &str) {
    state.clearing.lock().unwrap().incomplete.remove(profile_id);
}

/// Delete a profile directory, retrying only lock-related errors. A missing
/// directory means the profile is already clear. Sleeps are injected so the
/// retry policy can be tested without wall-clock delays or sleeping threads.
fn remove_profile_dir_with_retry<F, S>(
    target: &std::path::Path,
    policy: ClearRetry,
    mut remove: F,
    mut sleep: S,
) -> Result<(), String>
where
    F: FnMut() -> std::io::Result<()>,
    S: FnMut(Duration),
{
    let started = Instant::now();
    let mut delay = policy.initial_delay;
    let mut attempts = 0u32;
    loop {
        attempts += 1;
        match remove() {
            Ok(()) => return Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(error) if transient_profile_lock(&error) => {
                if attempts >= policy.max_attempts || started.elapsed() >= policy.deadline {
                    return Err(format!(
                        "could not clear provider session: {error} ({}; attempts: {attempts} over {:.1}s)",
                        target.display(),
                        started.elapsed().as_secs_f32()
                    ));
                }
                let remaining = policy.deadline.saturating_sub(started.elapsed());
                sleep(delay.min(remaining));
                delay = (delay * 2).min(policy.max_delay);
            }
            Err(error) => return Err(format!("could not clear provider session: {error}")),
        }
    }
}

/// Resolve a finished clear attempt. The filesystem is the authority: a profile
/// counts as cleared only when its directory is confirmed absent. Anything else
/// — a lock, an I/O error, a panicking worker — leaves the profile marked
/// incomplete so no mount can reopen a half-wiped session. Called with
/// `lifecycle` held.
#[cfg(any(target_os = "windows", target_os = "linux"))]
fn settle_clear(
    state: &WebviewState,
    profile_id: &str,
    target: &std::path::Path,
    marker: &std::path::Path,
    deleted: Result<(), String>,
) -> Result<(), String> {
    let absent = matches!(
        std::fs::symlink_metadata(target),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound
    );
    // The attempt is over in every outcome: releasing `active` here is what
    // makes the profile mountable (or explicitly blocked) again, and a stuck
    // slot would refuse every later mount and clear for this profile.
    {
        let mut clearing = state.clearing.lock().unwrap();
        if clearing.active.as_deref() == Some(profile_id) {
            clearing.active = None;
        }
    }
    if absent {
        forget_partial_clear(state, profile_id);
        if let Err(error) = std::fs::remove_file(marker) {
            if error.kind() != std::io::ErrorKind::NotFound {
                return Err(format!(
                    "provider session data for '{profile_id}' was cleared, but its pending-clear marker ({}) could not be removed: {error}; run Clear session again",
                    marker.display()
                ));
            }
        }
        return match deleted {
            Ok(()) => Ok(()),
            Err(error) => Err(format!(
                "{error}; the profile directory was confirmed removed"
            )),
        };
    }
    let message = match deleted {
        Err(error) => error,
        Ok(()) => format!(
            "provider session data for '{profile_id}' still exists after clearing: {}",
            target.display()
        ),
    };
    state
        .clearing
        .lock()
        .unwrap()
        .incomplete
        .insert(profile_id.to_string());
    Err(format!(
        "{message}. The profile may be partially deleted; provider '{profile_id}' stays blocked until a clear succeeds."
    ))
}

/// Clear a provider's persistent webview profile on platforms where Neelima
/// owns the profile directory (Windows WebView2 and Linux WebKit data dir).
/// macOS uses WKWebsiteDataStore identifiers and cannot be cleared through the
/// filesystem safely with this API.
///
/// Closing the provider destroys the webview immediately, but the WebView2
/// browser process needs a moment to release files under `EBWebView`. A single
/// `remove_dir_all` right after `close()` therefore fails with "access denied"
/// or "file in use" (observed 8/8 on Windows). The delete runs on the blocking
/// pool with bounded retries for lock errors only, while a `clearing` slot
/// (guarded by `lifecycle`) keeps a mount or a second clear out of the
/// half-deleted profile. A failed attempt stays recorded — in memory and as a
/// `<profile>.clear-pending` marker beside the profile — so even a restart
/// cannot reopen a partially wiped session.
pub async fn clear_profile_session(
    app: &tauri::AppHandle,
    state: &WebviewState,
    profile_id: &str,
) -> Result<(), String> {
    if !valid_profile_id(profile_id) {
        return Err("invalid provider profile ID".into());
    }
    #[cfg(target_os = "macos")]
    {
        let _ = (app, state, profile_id);
        return Err("Clearing provider session data is not supported by this macOS build. Sign out on the provider website instead.".into());
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        // 1. Claim the clearing slot, validate the path and unmount, all under
        // the lifecycle lock. No deletion and no sleep happens in this block,
        // so the window thread is never asked to wait for filesystem work.
        // Lock order stays lifecycle -> clearing -> task_active.
        let (target, marker) = {
            let _lifecycle = state.lifecycle.lock().unwrap();
            ensure_no_active_clear(state)?;
            if *state.task_active.lock().unwrap() {
                return Err("cannot clear provider data while an agent task is active".into());
            }
            let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
            let app_data_canon = app_data.canonicalize().map_err(|e| e.to_string())?;
            let profiles = app_data.join("provider-profiles");
            let profiles_meta = match std::fs::symlink_metadata(&profiles) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    // Nothing was ever stored, so nothing can be half-deleted.
                    forget_partial_clear(state, profile_id);
                    return Ok(());
                }
                Err(e) => return Err(e.to_string()),
                Ok(meta) => meta,
            };
            let marker = clear_marker_path(&profiles, profile_id);
            if profiles_meta.file_type().is_symlink() || !profiles_meta.is_dir() {
                return Err("provider profile storage is not a safe directory".into());
            }
            let profiles_canon = profiles.canonicalize().map_err(|e| e.to_string())?;
            if !profiles_canon.starts_with(&app_data_canon) {
                return Err("provider profile storage escaped app data".into());
            }
            let target = profile_dir_path(&profiles, profile_id)?;
            match std::fs::symlink_metadata(&target) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    // Already gone: a confirmed clear, including any marker left
                    // behind by a wipe that was interrupted earlier.
                    if let Err(marker_error) = std::fs::remove_file(&marker) {
                        if marker_error.kind() != std::io::ErrorKind::NotFound {
                            return Err(format!(
                                "provider session data for '{profile_id}' is gone, but its pending-clear marker could not be removed: {marker_error}"
                            ));
                        }
                    }
                    forget_partial_clear(state, profile_id);
                    return Ok(());
                }
                Err(e) => return Err(e.to_string()),
                Ok(meta) if meta.file_type().is_symlink() || !meta.is_dir() => {
                    return Err("provider session path is not a regular directory".into())
                }
                Ok(_) => {}
            }
            let target_canon = target.canonicalize().map_err(|e| e.to_string())?;
            if !target_canon.starts_with(&profiles_canon) {
                return Err("provider session path escaped its storage directory".into());
            }
            let mounted_for_profile = state
                .mounted
                .lock()
                .unwrap()
                .as_ref()
                .is_some_and(|mounted| mounted.profile_id == profile_id);
            if mounted_for_profile {
                unmount_locked(app, state);
            }
            {
                let mut clearing = state.clearing.lock().unwrap();
                clearing.active = Some(profile_id.to_string());
                // A new attempt supersedes the previous verdict; settle_clear
                // re-derives it from the filesystem below.
                clearing.incomplete.remove(profile_id);
            }
            (target_canon, marker)
        };
        // 2. Delete on the blocking pool: retries sleep with no lifecycle guard
        // held, and a worker panic is reported as an error, never as success.
        let path = target.clone();
        let marker_path = marker.clone();
        let owner = profile_id.to_string();
        let join = tokio::task::spawn_blocking(move || {
            // Written before anything is removed and deleted only once the
            // directory is confirmed gone, so a wipe interrupted by a crash or
            // restart cannot be mistaken for a usable profile later.
            let _ = std::fs::write(&marker_path, owner.as_bytes());
            remove_profile_dir_with_retry(
                &path,
                CLEAR_RETRY,
                || std::fs::remove_dir_all(&path),
                std::thread::sleep,
            )
        })
        .await;
        let deleted = match join {
            Ok(result) => result,
            Err(join) => Err(format!("provider session clear worker failed: {join}")),
        };
        // 3. Resolve the outcome under the lifecycle lock. Success is reported
        // only when the directory is confirmed absent, and anything else keeps
        // the profile blocked from mounting until a later clear succeeds.
        let _lifecycle = state.lifecycle.lock().unwrap();
        settle_clear(state, profile_id, &target, &marker, deleted)
    }
}

/// P1a: a profile identity becomes a directory name, so the gate is an
/// allowlist: lowercase ASCII letters, digits, `-` and `_`, 1..=64 bytes.
///
/// Uppercase is refused because Windows folds `P1` and `p1` onto one directory
/// while the app treats them as two profiles. Every id the UI generates is
/// lowercase (`p` + eight base36 characters), and every id stored under the
/// profile store on this machine is lowercase, so nothing breaks.
///
/// Windows reserved device names (`con`, `nul`, `com1` …) pass a charset gate
/// but cannot name a directory; the list is shared with `workspace`.
fn valid_profile_id(profile_id: &str) -> bool {
    !profile_id.is_empty()
        && profile_id.len() <= 64
        && profile_id.bytes().all(|b| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_'
        })
        && !crate::workspace::is_windows_device_name(profile_id)
}

/// A7: when a task is active, PARK the webview (move it off-screen) instead of
/// hiding it — a hidden WebView2 page reports visibilityState "hidden", which
/// can throttle timers and defer rendering and has been observed to stretch
/// the page-side send path past Rust's budget. Parked at its real size, the
/// page stays fully live while never covering the UI. When no task runs, hide
/// as before and schedule the idle destroy sweep.
/// Hide the provider pane. It is a real browser view: it must never be left
/// partially on screen. Parking it at a negative offset used the pane's
/// *reported* rect, which is 0×0 until the provider screen has been laid out —
/// so during a chat task the webview was nudged a few hundred pixels left and
/// stayed visible over the UI. Hiding it outright removes that failure mode.
///
/// The page keeps working while hidden: mount() disables Chromium background
/// throttling for this webview and the runtime overrides document visibility,
/// and live bridge logs show ready/login pushes arriving from a hidden pane.
/// 3S-4b-2: stop accepting page pushes for the round that just ended. Used on
/// timeout and terminal cleanup so a late completion cannot answer a newer
/// request, and the page-side watch is told to stop. Never resends anything.
/// v1.5.0 / v1.6.0: forward a metadata-only runtime notice to the UI. The
/// payload carries NO page or prompt text — only the pause reason — so the
/// same redaction rules as watch_state apply.
pub fn on_runtime_notice(webview: &Webview, kind: &str, detail_kind: &str, detail: &str) {
    if let Some(app) = webview.app_handle_or_empty() {
        let _ = app.emit(
            "evt",
            json!({
                "kind": kind,
                "notice_kind": detail_kind,
                "notice_detail": detail,
                "provider": mounted_adapter_id(
                    &app.state::<Arc<WebviewState>>(),
                ),
            }),
        );
    }
}

/// v1.6.0: re-run the parked send after the user cleared a consent wall /
/// CAPTCHA or re-authenticated. Fire-and-forget: the runtime's own terminal
/// event contract reports the outcome.
pub fn resume_after_verification(app: &tauri::AppHandle, state: &WebviewState) {
    if let Some(wv) = app.get_webview(PROVIDER_LABEL) {
        let hub: State<'_, Arc<BridgeHub>> = app.state();
        let nonce = hub.current_nonce();
        let js = format!(
            "window.__LB__ && window.__LB__.call(\"resume_after_verification\", \"null\", null, {:?})",
            nonce
        );
        let _ = wv.eval(js);
    }
}

/// *reported* rect, which is 0×0 until the provider screen has been laid out —
/// so during a chat task the webview was nudged a few hundred pixels left and
/// stayed visible over the UI. Hiding it outright removes that failure mode.
///
/// The page keeps working while hidden: mount() disables Chromium background
/// throttling for this webview and the runtime overrides document visibility,
/// and live bridge logs show ready/login pushes arriving from a hidden pane.
/// 3S-4b-2: stop accepting page pushes for the round that just ended. Used on
/// timeout and terminal cleanup so a late completion cannot answer a newer
/// request, and the page-side watch is told to stop. Never resends anything.
pub fn abort_active_reply(app: &tauri::AppHandle, state: &WebviewState) {
    *state.active_request.lock().unwrap() = None;
    if let Some(wv) = app.get_webview(PROVIDER_LABEL) {
        let hub: State<'_, Arc<BridgeHub>> = app.state();
        let nonce = hub.current_nonce();
        let js = format!(
            "window.__LB__ && window.__LB__.call(\"cancel_response\", \"null\", null, {:?})",
            nonce
        );
        let _ = wv.eval(js);
    }
}

/// 3S-4b-2 post-audit: take ownership of the shared provider webview for one
/// authoring execution. The slot is single-flight, so a claim only ever follows
/// the previous request's cancel, expiry or finish; the displaced request
/// immediately loses the right to clean up shared state.
pub fn claim_webview(state: &WebviewState, request_id: &str) -> Option<String> {
    let previous = state.authoring_lease.claim(request_id);
    *state.task_active.lock().unwrap() = true;
    previous
}

/// 3S-4b-2 post-audit: release the webview only if `request_id` still owns it,
/// and do the whole shared cleanup inside the lease critical section. A stale
/// runner returning after a cancel or a newer request therefore cannot clear a
/// newer request's `task_active`, abort its reply watch or hide its pane.
/// Returns whether this request still owned the webview.
pub fn release_webview(app: &tauri::AppHandle, state: &WebviewState, request_id: &str) -> bool {
    state.authoring_lease.revoke_if(request_id, || {
        *state.task_active.lock().unwrap() = false;
        abort_active_reply(app, state);
        hide_if_any(app, state);
    })
}

pub fn hide_if_any(app: &tauri::AppHandle, state: &WebviewState) {
    if let Some(wv) = app.get_webview(PROVIDER_LABEL) {
        let _ = wv.hide();
        *state.parked.lock().unwrap() = false;
        state.hidden.store(true, Ordering::Release);
        if *state.task_active.lock().unwrap() {
            // An active task owns the page: never queue its idle destruction.
            // The task/probe completion path schedules the sweep afterwards.
            *state.hidden_since.lock().unwrap() = None;
            return;
        }
        *state.hidden_since.lock().unwrap() = Some(Instant::now());
        if let Some(session) = current_session_generation(state) {
            schedule_hidden_idle_cleanup(app, state, session);
        }
    }
}

/// Return a parked/hidden provider webview to its real pane position.
fn unpark(wv: &tauri::Webview, state: &WebviewState) {
    if *state.parked.lock().unwrap() {
        let rect = *state.rect.lock().unwrap();
        let _ = wv.set_position(Position::Physical(tauri::PhysicalPosition::new(
            rect.x, rect.y,
        )));
        *state.parked.lock().unwrap() = false;
    }
}

pub fn apply_rect(app: &tauri::AppHandle, state: &WebviewState, rect: Rect) {
    *state.rect.lock().unwrap() = rect;
    if let Some(wv) = app.get_webview(PROVIDER_LABEL) {
        let _ = wv.set_size(Size::Physical(tauri::PhysicalSize::new(
            rect.w.max(1) as u32,
            rect.h.max(1) as u32,
        )));
        if *state.parked.lock().unwrap() {
            // Keep the pane parked off-screen at its (possibly new) size.
            let _ = wv.set_position(Position::Physical(tauri::PhysicalPosition::new(
                -rect.w.max(1) - 200,
                rect.y,
            )));
        } else {
            let _ = wv.set_position(Position::Physical(tauri::PhysicalPosition::new(
                rect.x, rect.y,
            )));
        }
    }
}

pub fn set_visible(app: &tauri::AppHandle, state: &WebviewState, visible: bool) {
    if let Some(wv) = app.get_webview(PROVIDER_LABEL) {
        if visible {
            unpark(&wv, state);
            let _ = wv.show();
            state.hidden.store(false, Ordering::Release);
            *state.hidden_since.lock().unwrap() = None;
            // A visible pane must invalidate any pending hidden-idle timer.
            state.idle_timer_token.fetch_add(1, Ordering::AcqRel);
        } else {
            hide_if_any(app, state);
        }
    }
}

#[derive(Debug, PartialEq)]
enum IdleDecision {
    Skip,
    Destroy,
    Schedule(Duration),
}

/// Decide whether a hidden provider may be destroyed now, or when its idle
/// deadline expires. The session identity is checked before the deadline so an
/// old timer can never act on a replacement mount.
fn hidden_idle_decision(
    task_active: bool,
    hidden: bool,
    expected_session: Option<u64>,
    current_session: Option<u64>,
    hidden_since: Option<Instant>,
    now: Instant,
) -> IdleDecision {
    if task_active || !hidden {
        return IdleDecision::Skip;
    }
    if let Some(expected) = expected_session {
        if current_session != Some(expected) {
            return IdleDecision::Skip;
        }
    }
    match hidden_since {
        Some(t) => {
            let limit = Duration::from_millis(HIDDEN_IDLE_DESTROY_MS);
            let elapsed = now.saturating_duration_since(t);
            if elapsed >= limit {
                IdleDecision::Destroy
            } else {
                IdleDecision::Schedule(limit.saturating_sub(elapsed))
            }
        }
        None => IdleDecision::Schedule(Duration::from_millis(HIDDEN_IDLE_DESTROY_MS)),
    }
}

/// The session a finished probe must restore idle cleanup for. The probe's own
/// session wins even when the live mount has moved on, so the generation check
/// makes that schedule a no-op rather than acting on the replacement. When the
/// probe never reached a live provider, the provider that is mounted still
/// needs its clock back after the probe released `task_active`.
pub fn probe_cleanup_session(probe: Option<u64>, live: Option<u64>) -> Option<u64> {
    probe.or(live)
}

fn begin_idle_timer(state: &WebviewState) -> u64 {
    state.idle_timer_token.fetch_add(1, Ordering::AcqRel) + 1
}

fn idle_timer_is_current(state: &WebviewState, token: u64) -> bool {
    state.idle_timer_token.load(Ordering::Acquire) == token
}

/// Start (or immediately run) the hidden-provider idle sweep for one exact
/// session. Safe to call after a probe: a concurrent Close/replacement makes
/// the generation comparison fail, and a newer schedule invalidates this timer.
pub fn schedule_hidden_idle_cleanup(
    app: &tauri::AppHandle,
    state: &WebviewState,
    expected_session: u64,
) {
    let now = Instant::now();
    let decision = hidden_idle_decision(
        *state.task_active.lock().unwrap(),
        state.hidden.load(Ordering::Acquire),
        Some(expected_session),
        current_session_generation(state),
        *state.hidden_since.lock().unwrap(),
        now,
    );
    match decision {
        IdleDecision::Skip => {}
        IdleDecision::Destroy => {
            begin_idle_timer(state);
            destroy_if_idle_for_session(app, state, expected_session, false);
        }
        IdleDecision::Schedule(delay) => {
            // A mount made while a task/probe was active has no hidden clock.
            // Start it now, at the first moment cleanup is allowed to run.
            let mut hidden_since = state.hidden_since.lock().unwrap();
            if hidden_since.is_none() {
                *hidden_since = Some(now);
            }
            drop(hidden_since);
            let token = begin_idle_timer(state);
            let app = app.clone();
            let state = app.state::<Arc<WebviewState>>().inner().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(delay).await;
                if !idle_timer_is_current(&state, token) {
                    return;
                }
                destroy_if_idle_for_session(&app, &state, expected_session, false);
            });
        }
    }
}

/// Destroy the webview only when it is safe: never while an agent task runs,
/// and only past the idle window (or immediately when the user asked).
pub fn destroy_if_idle(app: &tauri::AppHandle, state: &WebviewState, force: bool) -> bool {
    let Some(session) = current_session_generation(state) else {
        return false;
    };
    destroy_if_idle_for_session(app, state, session, force)
}

/// Session-bound idle destruction. The generation check is what prevents a
/// delayed callback from destroying a replacement provider.
pub fn destroy_if_idle_for_session(
    app: &tauri::AppHandle,
    state: &WebviewState,
    expected_session: u64,
    force: bool,
) -> bool {
    // Holding the lifecycle lock across the generation check and unmount closes
    // the TOCTOU window: a replacement cannot mount between them.
    let _lifecycle = state.lifecycle.lock().unwrap();
    if current_session_generation(state) != Some(expected_session) {
        return false;
    }
    if *state.task_active.lock().unwrap() && !force {
        return false;
    }
    if !force {
        let hidden = *state.hidden_since.lock().unwrap();
        match hidden {
            Some(t) if t.elapsed() >= Duration::from_millis(HIDDEN_IDLE_DESTROY_MS) => {}
            _ => return false,
        }
    }
    unmount_locked(app, state);
    true
}

/// Provider navigation never leaves the app. Log metadata only — host, surface,
/// adapter and a reason. Paths, query strings, fragments, cookies and tokens are
/// never written.
fn log_navigation(action: &str, surface: &str, host: &str, adapter: &str, reason: &str) {
    let host = if host.is_empty() { "[none]" } else { host };
    let reason = if reason.is_empty() { "-" } else { reason };
    let _ = crate::app_log::write(
        "provider-nav",
        &format!("action={action} surface={surface} host={host} adapter={adapter} reason={reason}"),
    );
}

/// The app's own UI surface can never prove a provider session exists.
fn is_app_origin(url: &str) -> bool {
    let url = url.trim().to_ascii_lowercase();
    url.starts_with("http://tauri.localhost")
        || url.starts_with("https://tauri.localhost")
        || url.starts_with("tauri://localhost")
        || url.starts_with("app://localhost")
}

/// Map a page-reported login state onto the stored posture. `logged_in` needs
/// BOTH the provider's primary origin and a non-app URL; anything else is
/// reported honestly as unknown rather than assumed from a loaded page.
fn reported_login_state(
    state_s: &str,
    url: &str,
    reason: &str,
    primary_origin: bool,
) -> LoginState {
    match state_s {
        "logged_in" if primary_origin && !is_app_origin(url) => LoginState::LoggedIn {
            url: url.to_string(),
        },
        "logged_in" => LoginState::Unknown {
            reason: "sign-in cannot be established from this page; only the provider's own chat page can confirm a session".into(),
            url: url.to_string(),
        },
        "logged_out" => LoginState::LoggedOut { url: url.into() },
        "loading" => LoginState::Loading {
            reason: reason.into(),
            url: url.into(),
        },
        "challenge" => LoginState::Challenge {
            reason: reason.into(),
            url: url.into(),
        },
        _ => LoginState::Unknown {
            reason: reason.into(),
            url: url.into(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assistant_sequence_accepts_only_current_runtime_and_strictly_new_sequences() {
        assert!(accept_runtime_sequence("runtime-a", 0, "runtime-a", 1));
        assert!(!accept_runtime_sequence("runtime-a", 1, "runtime-a", 1));
        assert!(!accept_runtime_sequence("runtime-a", 3, "runtime-a", 2));
        assert!(!accept_runtime_sequence("runtime-b", 9, "runtime-a", 10));
        assert!(accept_runtime_sequence("runtime-b", 0, "runtime-b", 1));
    }

    /// The cross-round leak: a watch from send #1 completes after send #2 has
    /// started. Same page, higher sequence — only the request ID distinguishes
    /// them, and the stale push must be rejected.
    #[test]
    fn assistant_push_must_match_the_active_request_id() {
        assert!(accept_assistant_push(
            "runtime-a",
            2,
            "runtime-a",
            3,
            Some("task-1.aaaaaaaa"),
            "task-1.aaaaaaaa"
        ));
        assert!(!accept_assistant_push(
            "runtime-a",
            2,
            "runtime-a",
            9,
            Some("task-1.bbbbbbbb"),
            "task-1.aaaaaaaa"
        ));
        assert!(!accept_assistant_push(
            "runtime-a",
            2,
            "runtime-a",
            9,
            None,
            "task-1.aaaaaaaa"
        ));
        assert!(!accept_assistant_push(
            "runtime-a",
            2,
            "runtime-b",
            3,
            Some("task-1.aaaaaaaa"),
            "task-1.aaaaaaaa"
        ));
        assert!(!accept_assistant_push(
            "runtime-a",
            5,
            "runtime-a",
            5,
            Some("task-1.aaaaaaaa"),
            "task-1.aaaaaaaa"
        ));
    }

    /// The read-only backstop must never resurface the previous turn of a
    /// reused provider chat, never deliver a still-streaming reply, and never
    /// deliver an empty capture.
    #[test]
    fn backstop_only_accepts_a_new_finished_reply() {
        let old = json!({"has_reply": true, "stop_visible": false, "text": "OLD REPLY"});
        assert_eq!(backstop_candidate(Some(&old), "OLD REPLY"), None);

        let streaming = json!({"has_reply": true, "stop_visible": true, "text": "NEW"});
        assert_eq!(backstop_candidate(Some(&streaming), "OLD REPLY"), None);

        let empty = json!({"has_reply": false, "stop_visible": false, "text": ""});
        assert_eq!(backstop_candidate(Some(&empty), ""), None);

        let fresh = json!({"has_reply": true, "stop_visible": false, "text": "  NEW REPLY  "});
        assert_eq!(
            backstop_candidate(Some(&fresh), "OLD REPLY").as_deref(),
            Some("NEW REPLY")
        );
        assert_eq!(backstop_candidate(None, ""), None);
    }

    #[test]
    fn provider_chat_is_reused_for_followups_and_reset_for_a_new_conversation() {
        assert!(!should_start_provider_chat(
            true,
            Some("conversation-a"),
            "conversation-a"
        ));
        assert!(!should_start_provider_chat(
            false,
            Some("conversation-a"),
            "conversation-a"
        ));
        assert!(should_start_provider_chat(
            true,
            Some("conversation-a"),
            "conversation-b"
        ));
        assert!(should_start_provider_chat(true, None, "conversation-a"));
    }

    #[test]
    fn runtime_ids_are_bounded_and_safe_for_bridge_identity() {
        assert!(valid_runtime_id("session-123456"));
        assert!(!valid_runtime_id("short"));
        assert!(!valid_runtime_id("runtime id with spaces"));
        assert!(!valid_runtime_id(&"x".repeat(129)));
    }

    #[tokio::test]
    async fn missing_provider_response_returns_a_recoverable_timeout() {
        let state = WebviewState::default();
        state.response_baseline.store(4, Ordering::Release);
        *state.last_message.lock().unwrap() = (4, "stale answer".into());
        let result =
            wait_for_reply_state(&state, 4, Duration::from_millis(1), Arc::new(Notify::new()))
                .await;
        assert_eq!(
            result.unwrap_err(),
            "response timeout waiting for the assistant message"
        );
    }

    #[test]
    fn provider_profile_ids_reject_path_traversal() {
        assert!(valid_profile_id("p123safe"));
        assert!(!valid_profile_id("../outside"));
        assert!(!valid_profile_id("C:\\outside"));
        assert!(!valid_profile_id(""));
    }

    /// P1a: a validated identity resolves to exactly one directory directly
    /// under the profile store, and every escaping form is rejected there.
    #[test]
    fn profile_directory_rejects_escaping_identity() {
        let root = std::path::Path::new("C:/appdata/provider-profiles");
        let ok = profile_dir_path(root, "p123safe").unwrap();
        assert_eq!(ok.parent(), Some(root));
        assert!(ok.ends_with("p123safe"));
        for bad in [
            "",
            "..",
            "../outside",
            "..\\outside",
            "a/b",
            "a\\b",
            "C:\\outside",
            "a b",
            "a.b",
            "p1\u{0}",
        ] {
            assert!(
                profile_dir_path(root, bad).is_err(),
                "accepted an escaping identity: {bad:?}"
            );
        }
        let long = "a".repeat(65);
        assert!(profile_dir_path(root, &long).is_err(), "accepted a 65-byte identity");
    }

    /// P1a: the gate must not reject identities that already exist. These are
    /// the real shapes: the UI generates `p` + eight base36 characters, and
    /// these ids are present in this machine's settings and profile store.
    #[test]
    fn real_profile_id_shapes_still_validate() {
        let root = std::path::Path::new("C:/appdata/provider-profiles");
        for id in [
            "pem2961x9",
            "p0n5u8t6v",
            "pu8fxjooe",
            "pvqdio6z7",
            "p7te1ogv7",
            "p-chatgpt",
            "inspector",
            "fixture-ok",
            "b2ac-demo",
            "verde-demo",
            "ws-audit",
        ] {
            assert!(valid_profile_id(id), "real id rejected: {id}");
            assert!(
                profile_dir_path(root, id).is_ok(),
                "real id rejected as a path: {id}"
            );
        }
    }

    /// P1a: `P1` and `p1` name one directory on Windows but two profiles in the
    /// app, so uppercase is refused. The UI generates lowercase ids.
    #[test]
    fn uppercase_identity_is_rejected_for_case_collisions() {
        let root = std::path::Path::new("C:/appdata/provider-profiles");
        assert!(valid_profile_id("p1"));
        assert_eq!(
            profile_dir_path(root, "p1").unwrap().file_name().unwrap(),
            "p1"
        );
        for bad in ["P1", "Pem2961x9", "P-CHATGPT", "Inspector"] {
            assert!(!valid_profile_id(bad), "accepted an uppercase id: {bad}");
            assert!(
                profile_dir_path(root, bad).is_err(),
                "built a path from an uppercase id: {bad}"
            );
        }
    }

    /// P1a: reserved device names pass a charset gate but cannot name a
    /// directory on Windows. The list is the one `workspace` already uses.
    #[test]
    fn reserved_device_names_are_rejected() {
        let root = std::path::Path::new("C:/appdata/provider-profiles");
        for bad in [
            "con", "Con", "CON", "prn", "aux", "nul", "NUL", "com1", "Com9", "lpt1", "LPT9",
        ] {
            assert!(!valid_profile_id(bad), "accepted a device name: {bad}");
            assert!(
                profile_dir_path(root, bad).is_err(),
                "built a path from a device name: {bad}"
            );
        }
        // Only the exact name is reserved; a longer id that starts with one is
        // an ordinary directory.
        assert!(valid_profile_id("console"));
        assert!(valid_profile_id("null"));
        assert!(valid_profile_id("com10"));
    }

    fn p1a2_temp_root(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("neelima-p1a2-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// P1a: the canonical check accepts exactly one level under the store.
    #[test]
    fn canonical_profile_dir_must_be_a_direct_child_of_the_store() {
        let root = p1a2_temp_root("canon");
        let store = root.join("provider-profiles");
        let dir = profile_dir_path(&store, "p1").unwrap();
        std::fs::create_dir_all(&dir).unwrap();
        assert!(confine_profile_dir(&store, &dir).is_ok());

        let outside = root.join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        assert!(
            confine_profile_dir(&store, &outside).is_err(),
            "accepted a directory outside the store"
        );
        let nested = dir.join("deeper");
        std::fs::create_dir_all(&nested).unwrap();
        assert!(
            confine_profile_dir(&store, &nested).is_err(),
            "accepted a nested directory"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// P1a: a reparse point planted at the profile path still escapes a lexical
    /// check. On Windows this uses `mklink /J`, which needs no administrator
    /// rights; other platforms use a directory symlink.
    #[test]
    fn reparse_point_at_the_profile_path_is_rejected() {
        let root = p1a2_temp_root("reparse");
        let store = root.join("provider-profiles");
        let outside = root.join("outside");
        std::fs::create_dir_all(&store).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        let dir = profile_dir_path(&store, "p1").unwrap();

        #[cfg(windows)]
        {
            let status = std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .arg(&dir)
                .arg(&outside)
                .status()
                .expect("mklink could not be started");
            assert!(status.success(), "mklink /J failed");
        }
        #[cfg(not(windows))]
        {
            std::os::unix::fs::symlink(&outside, &dir).unwrap();
        }

        assert!(dir.exists());
        assert!(
            confine_profile_dir(&store, &dir).is_err(),
            "accepted a reparse point at the profile path"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// B1: only adapter + auth domains survive the navigation guard.
    #[test]
    fn nav_guard_domains() {
        let allowed = domain_allowed("claude.ai", "claude.ai", &[]);
        assert!(allowed);
        assert!(domain_allowed("sso.claude.ai", "claude.ai", &[]));
        assert!(!domain_allowed("evil.com", "claude.ai", &[]));
        assert!(domain_allowed(
            "accounts.google.com",
            "gemini.google.com",
            &["accounts.google.com".into(), "accounts.youtube.com".into()]
        ));
        assert!(domain_allowed(
            "login.microsoftonline.com",
            "chatgpt.com",
            &["auth0.com".into(), "login.microsoftonline.com".into()]
        ));
        assert!(!domain_allowed(
            "tracker.example",
            "",
            &["auth0.com".into()]
        ));
        let auth = vec!["accounts.google.com".to_string()];
        assert!(provider_url_allowed(
            &tauri::Url::parse("https://CHATGPT.COM/c/1").unwrap(),
            "https://chatgpt.com",
            "chatgpt.com",
            &auth,
            true
        ));
        assert!(provider_url_allowed(
            &tauri::Url::parse("https://accounts.google.com/").unwrap(),
            "https://chatgpt.com",
            "chatgpt.com",
            &auth,
            false
        ));
        assert!(!provider_url_allowed(
            &tauri::Url::parse("https://accounts.google.com/").unwrap(),
            "https://chatgpt.com",
            "chatgpt.com",
            &auth,
            true
        ));
        assert!(!provider_url_allowed(
            &tauri::Url::parse("mailto:user@example.com").unwrap(),
            "https://chatgpt.com",
            "chatgpt.com",
            &auth,
            false
        ));
        for raw in [
            "file:///C:/Windows/win.ini",
            "javascript:alert(1)",
            "custom://host/path",
        ] {
            let url = tauri::Url::parse(raw).unwrap();
            assert!(
                !provider_url_allowed(&url, "https://chatgpt.com", "chatgpt.com", &auth, false),
                "unexpectedly allowed {raw}"
            );
        }
        assert!(provider_url_allowed(
            &tauri::Url::parse("http://tauri.localhost/index.html").unwrap(),
            "app://localhost/demo",
            "",
            &[],
            true
        ));
        assert!(!provider_url_allowed(
            &tauri::Url::parse("https://evil.example/").unwrap(),
            "app://localhost/demo",
            "",
            &[],
            false
        ));
        assert!(!provider_url_allowed(
            &tauri::Url::parse("app://evil.example/demo").unwrap(),
            "app://localhost/demo",
            "",
            &[],
            false
        ));
    }

    #[test]
    fn app_and_auth_surfaces_cannot_report_a_logged_in_session() {
        assert!(matches!(
            reported_login_state("logged_in", "http://tauri.localhost", "", true),
            LoginState::Unknown { .. }
        ));
        assert!(matches!(
            reported_login_state("logged_in", "https://accounts.google.com", "", false),
            LoginState::Unknown { .. }
        ));
        assert!(matches!(
            reported_login_state("logged_in", "https://chatgpt.com", "", true),
            LoginState::LoggedIn { .. }
        ));
        assert!(matches!(
            reported_login_state("logged_out", "https://accounts.google.com", "", false),
            LoginState::LoggedOut { .. }
        ));
        assert!(matches!(
            reported_login_state("challenge", "https://accounts.google.com", "verify", false),
            LoginState::Challenge { .. }
        ));
        assert!(matches!(
            reported_login_state("unexpected", "https://chatgpt.com", "weird", true),
            LoginState::Unknown { .. }
        ));
    }

    #[test]
    fn logout_returns_the_provider_to_logged_out() {
        assert!(matches!(
            reported_login_state("logged_out", "https://chatgpt.com/", "", true),
            LoginState::LoggedOut { .. }
        ));
    }

    /// The Google sign-in flow for ChatGPT bounces through accounts.youtube.com
    /// to set the Google session, so that host is an auth domain for ChatGPT as
    /// it already is for Gemini and Claude. The window stays bounded: a host
    /// outside the adapter and its auth list is still refused.
    #[test]
    fn chatgpt_google_sign_in_may_cross_the_youtube_auth_hop() {
        let adapter: crate::adapters::Adapter =
            serde_json::from_str(include_str!("../assets/adapter-chatgpt.json")).unwrap();
        let primary = adapter.allowed_domain.clone();
        let check = |raw: &str| {
            provider_url_allowed(
                &tauri::Url::parse(raw).unwrap(),
                &adapter.url,
                &primary,
                &adapter.auth_domains,
                false,
            )
        };
        assert!(check("https://chatgpt.com/"));
        assert!(check("https://accounts.google.com/o/oauth2/v2/auth"));
        assert!(check("https://accounts.youtube.com/accounts/SetSID"));
        assert!(!check("https://evil.example/"));
        assert!(!check("https://youtube.com/"));
    }

    /// A future change must not reintroduce an external-browser fallback for
    /// provider navigation or popups. The literal is split so this test's own
    /// source text can never satisfy the search.
    #[test]
    fn provider_navigation_never_leaves_the_app() {
        let src = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/src/webprov.rs"))
            .unwrap();
        assert!(!src.contains(concat!("open_in_system", "_browser")));
        assert!(src.contains(".on_new_window("));
        assert!(src.contains("NewWindowResponse::Deny"));
        assert!(!src.contains(concat!("NewWindowResponse::", "Allow")));
    }

    /// A4: a bridge failure must never classify as logged out.
    #[test]
    fn unknown_is_not_loggedout() {
        let a = LoginState::Unknown {
            reason: "bridge timeout".into(),
            url: "https://x".into(),
        };
        assert_ne!(
            a,
            LoginState::LoggedOut {
                url: "https://x".into()
            }
        );
    }

    #[test]
    fn provider_failures_never_claim_a_prompt_was_sent() {
        assert!(ProviderError::NeedsLogin.message().contains("retry"));
        assert!(
            ProviderError::BridgeUnreachable("composer unavailable".into())
                .to_string()
                .contains("composer unavailable")
        );
        assert!(ProviderError::PageChanged("selector missing".into())
            .to_string()
            .contains("selector missing"));
    }

    #[test]
    fn stale_send_selector_is_classified_as_page_changed() {
        let state = WebviewState::default();
        let err = classify_send_result(
            &state,
            &json!({
                "error_type": "page_changed",
                "error": "input selector was not found"
            }),
        )
        .unwrap_err();
        assert!(matches!(err, ProviderError::PageChanged(_)));
        assert!(classify_send_result(&state, &json!({"sent": true})).is_ok());
        assert!(state.submission_unconfirmed.lock().unwrap().is_none());
    }

    /// The r8 regression: a clicked-but-unconfirmed submission is an UNKNOWN
    /// outcome — the send is accepted (the response watch stays armed in the
    /// page), the uncertainty is recorded, and nothing is resent.
    #[test]
    fn unconfirmed_submission_is_accepted_with_uncertainty_recorded() {
        let state = WebviewState::default();
        let result = classify_send_result(
            &state,
            &json!({
                "sent": true,
                "submission_confirmed": false,
                "error_type": "send_unconfirmed",
                "warning": "the provider did not confirm the prompt entered its conversation; awaiting a response without resending"
            }),
        );
        assert!(result.is_ok(), "unconfirmed must NOT abort the task");
        let note = state.submission_unconfirmed.lock().unwrap().clone();
        assert!(
            note.is_some(),
            "uncertainty is recorded for the honest wait message"
        );
        assert!(note.unwrap().contains("did not confirm"));
    }

    /// The page-side send chain now clamps every stage to the shared
    /// budget_ms deadline passed to it, which is SEND_CALL_TIMEOUT_MS minus a
    /// safety margin — so the chain resolves inside the RPC window and its
    /// late result can no longer be discarded. The old fixed worst case
    /// (waitForSendButton 3s + waitSubmission 8s ≈ 11s) predates the Phase 3N
    /// settle guards; under a lingering streaming control the unclamped chain
    /// could run ~50s.
    #[test]
    fn send_budget_exceeds_page_side_worst_case() {
        const {
            assert!(SEND_CALL_TIMEOUT_MS > 13_000);
            assert!(CALL_TIMEOUT_MS <= SEND_CALL_TIMEOUT_MS);
            assert!(UNCONFIRMED_REPLY_WAIT_MS >= 30_000);
        };
    }

    #[test]
    fn same_profile_mount_is_reused_but_profile_change_is_not() {
        let mounted = MountedProfile {
            profile_id: "p1".into(),
            adapter_id: "a1".into(),
            generation: 1,
        };
        assert!(mounted_profile_matches(Some(&mounted), "p1", "a1"));
        assert!(!mounted_profile_matches(Some(&mounted), "p2", "a1"));
        assert!(!mounted_profile_matches(Some(&mounted), "p1", "a2"));
        assert!(!mounted_profile_matches(None, "p1", "a1"));

        let state = WebviewState::default();
        assert_eq!(current_session_generation(&state), None);
        *state.mounted.lock().unwrap() = Some(mounted);
        assert_eq!(current_session_generation(&state), Some(1));
    }

    /// Step 1 contract: every request reports ordered transitions and exactly
    /// one terminal outcome, even if error paths race after it.
    #[test]
    fn lifecycle_reports_exactly_one_terminal_state_per_request() {
        let mut terminal = None;
        for state in [
            REQUEST_CREATED,
            REQUEST_SUBMITTING,
            REQUEST_SUBMITTED,
            REQUEST_STREAMING,
        ] {
            assert!(
                allow_request_state(&mut terminal, "r1", state),
                "{state} should be emitted"
            );
        }
        assert!(allow_request_state(&mut terminal, "r1", REQUEST_COMPLETED));
        for late in [
            REQUEST_STREAMING,
            REQUEST_COMPLETED,
            REQUEST_TIMED_OUT,
            REQUEST_CANCELLED,
        ] {
            assert!(
                !allow_request_state(&mut terminal, "r1", late),
                "{late} after the terminal state must be suppressed"
            );
        }
        // A different request ID begins a fresh lifecycle.
        assert!(allow_request_state(&mut terminal, "r2", REQUEST_CREATED));
        assert!(allow_request_state(&mut terminal, "r2", REQUEST_FAILED));
    }

    #[tokio::test]
    async fn a_page_reported_error_wakes_the_reply_waiter_immediately() {
        let st = WebviewState::default();
        *st.response_error.lock().unwrap() = Some((
            "r1".into(),
            "the provider stopped generating without a reply".into(),
        ));
        let err = wait_for_reply_state(&st, 0, Duration::from_secs(30), Arc::new(Notify::new()))
            .await
            .unwrap_err();
        assert!(err.contains("provider reported an error"), "got: {err}");
        assert!(err.contains("stopped generating"));
    }

    #[test]
    fn terminal_reply_wait_states_distinguish_cancel_from_timeout() {
        assert_eq!(reply_wait_state("stopped"), REQUEST_CANCELLED);
        assert_eq!(reply_wait_state("response timeout"), REQUEST_TIMED_OUT);
        assert!(is_terminal_request_state(REQUEST_CANCELLED));
        assert!(is_terminal_request_state(REQUEST_TIMED_OUT));
        assert!(!is_terminal_request_state(REQUEST_STREAMING));
        assert!(!is_terminal_request_state(REQUEST_SUBMISSION_UNCONFIRMED));
    }

    /// A provider switch during a running task is a BUSY state, not DOM drift:
    /// reporting it as "provider page changed (selectors may be stale)" sent
    /// users hunting for stale selectors while the reply sat on the page.
    #[test]
    fn a_locked_provider_window_is_reported_as_busy_not_page_drift() {
        let err = ProviderError::ProfileLocked(PROFILE_LOCKED.to_string());
        assert_eq!(error_category(&err), "busy");
        let msg = err.message();
        assert!(!msg.contains("selectors may be stale"), "got: {msg}");
        assert!(msg.contains("stop the running task"), "actionable: {msg}");
        assert!(msg.contains(PROFILE_LOCKED), "keeps the real cause: {msg}");
    }

    /// 3S-4b-5: an authoring mount that meets a pane from another profile must
    /// not blame an unrelated agent task, and must state that nothing was sent.
    #[test]
    fn authoring_profile_switch_refusal_points_at_the_open_pane() {
        let err = mount_failure(true, PROFILE_LOCKED.to_string());
        assert_eq!(error_category(&err), "busy");
        let msg = err.message();
        assert!(!msg.contains("agent task is active"), "got: {msg}");
        assert!(!msg.contains("selectors may be stale"), "got: {msg}");
        assert!(msg.contains("Nothing was sent"), "honest: {msg}");
        assert!(
            msg.contains("Close the provider window"),
            "actionable: {msg}"
        );
        assert!(msg.contains("Settings"), "names the control: {msg}");
    }

    /// The same mount failure for normal Chat keeps its original wording and
    /// the BUSY category, and unrelated mount errors remain page drift.
    #[test]
    fn normal_chat_keeps_its_profile_locked_wording() {
        let err = mount_failure(false, PROFILE_LOCKED.to_string());
        assert!(matches!(err, ProviderError::ProfileLocked(_)));
        assert_eq!(error_category(&err), "busy");
        assert!(err.message().contains("stop the running task"));

        let drift = mount_failure(true, "main window missing".into());
        assert!(matches!(drift, ProviderError::PageChanged(_)));
        assert_eq!(error_category(&drift), "page_changed");
    }

    #[test]
    fn failure_categories_never_carry_page_text() {
        for (err, category) in [
            (ProviderError::NeedsLogin, "login_required"),
            (
                ProviderError::BridgeUnreachable("secret page text".into()),
                "page_unavailable",
            ),
            (ProviderError::PageChanged("secret".into()), "page_changed"),
            (ProviderError::Timeout("secret".into()), "timeout"),
            (ProviderError::SendFailed("secret".into()), "send_failed"),
        ] {
            assert_eq!(error_category(&err), category);
        }
        let st = WebviewState::default();
        let busy = classify_send_result(
            &st,
            &json!({"error_type": "busy", "error": "a prompt is already being submitted"}),
        )
        .unwrap_err();
        assert_eq!(error_category(&busy), "send_failed");
    }

    /// A2: the page's ONLY allowed message types never include file ops.
    #[test]
    fn no_file_ops_in_bridge() {
        let s = crate::bridge::ALLOWED_TYPES.join(",");
        assert!(!s.contains("file_op"), "file_op must not exist anymore");
        assert!(!s.contains("read_file"));
        assert!(!s.contains("write_file"));
        assert!(!s.contains("list_dir"));
    }

    /// 3S-4b-2 post-audit: the submission-start decision is the last Rust-side
    /// step before the page submit RPC, so a refusal must leave that page call
    /// unevaluated (the counter stands in for `send_message`).
    #[test]
    fn a_refused_submission_start_never_reaches_the_page_submit() {
        let submits = std::sync::atomic::AtomicUsize::new(0);
        let guard: SubmitGuard = std::sync::Arc::new(|| Err("submission_refused: test".into()));
        if commit_submission(Some(&guard)).is_ok() {
            submits.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        }
        assert_eq!(
            submits.load(std::sync::atomic::Ordering::SeqCst),
            0,
            "a refused submission-start must not evaluate the page submit"
        );
        assert!(matches!(
            commit_submission(Some(&guard)),
            Err(ProviderError::NotAuthorized(ref reason)) if reason.contains("submission_refused")
        ));
    }

    #[test]
    fn an_accepted_submission_start_reaches_the_page_submit_once() {
        let submits = std::sync::atomic::AtomicUsize::new(0);
        let guard: SubmitGuard = std::sync::Arc::new(|| Ok(()));
        if commit_submission(Some(&guard)).is_ok() {
            submits.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        }
        assert_eq!(submits.load(std::sync::atomic::Ordering::SeqCst), 1);
    }

    #[test]
    fn normal_chat_keeps_submitting_without_a_guard() {
        assert!(commit_submission(None).is_ok());
    }

    /// 3S-4b-3: generic provider notifications must say whether a silent
    /// authoring run produced them, so the normal Chat surface can ignore them
    /// without hiding login or bridge information from the authoring dialog.
    #[test]
    fn authoring_notifications_are_attributable() {
        let silent = provider_notice("provider-login-required", "ChatGPT", "sign in", true);
        assert_eq!(silent["silent"], true);
        assert_eq!(silent["kind"], "provider-login-required");
        assert_eq!(silent["adapter"], "ChatGPT");

        let normal = provider_notice("provider-bridge-unreachable", "ChatGPT", "no page", false);
        assert_eq!(normal["silent"], false);

        let state = WebviewState::default();
        assert!(!authoring_page_active(&state));
        claim_webview(&state, "a");
        assert!(authoring_page_active(&state));
        state.authoring_lease.revoke_if("a", || {});
        assert!(!authoring_page_active(&state));
    }

    #[test]
    fn a_newer_request_displaces_the_previous_webview_owner() {
        let state = WebviewState::default();
        assert_eq!(claim_webview(&state, "a").as_deref(), None);
        assert_eq!(claim_webview(&state, "b").as_deref(), Some("a"));
        assert!(state.authoring_lease.is_owned_by("b"));
        assert!(*state.task_active.lock().unwrap());
    }

    /// A7: idle destroy never fires while a task is active.
    #[test]
    fn destroy_blocked_while_task_active() {
        let st = WebviewState::default();
        *st.task_active.lock().unwrap() = true;
        *st.hidden_since.lock().unwrap() = Some(Instant::now() - Duration::from_secs(60 * 30));
        assert!(!destroy_if_idle_sim(&st, false));
        *st.task_active.lock().unwrap() = false;
        assert!(destroy_if_idle_sim(&st, false));
    }

    fn destroy_if_idle_sim(state: &WebviewState, force: bool) -> bool {
        let task_active = *state.task_active.lock().unwrap();
        if task_active && !force {
            return false;
        }
        let hidden = *state.hidden_since.lock().unwrap();
        if !force {
            match hidden {
                Some(t) if t.elapsed() >= Duration::from_millis(HIDDEN_IDLE_DESTROY_MS) => {}
                _ => return false,
            }
        }
        true
    }

    fn idle_schedule() -> IdleDecision {
        IdleDecision::Schedule(Duration::from_millis(HIDDEN_IDLE_DESTROY_MS))
    }

    /// A probe can mount a hidden provider while `task_active` is set (which
    /// suppresses the hide-path timer). Completion must start the countdown.
    #[test]
    fn probe_mount_starts_hidden_idle_countdown_after_completion() {
        let now = Instant::now();
        assert_eq!(
            hidden_idle_decision(false, true, Some(7), Some(7), None, now),
            idle_schedule()
        );
    }

    /// At the ten-minute boundary the matching session is destroyed; a timer
    /// for a different mount is ignored.
    #[test]
    fn hidden_idle_boundary_destroys_only_the_matching_session() {
        let now = Instant::now();
        let old = now - Duration::from_millis(HIDDEN_IDLE_DESTROY_MS + 1);
        assert_eq!(
            hidden_idle_decision(false, true, Some(7), Some(7), Some(old), now),
            IdleDecision::Destroy
        );
        assert_eq!(
            hidden_idle_decision(false, true, Some(7), Some(8), Some(old), now),
            IdleDecision::Skip
        );
    }

    /// A visible provider never gets a hidden-destroy deadline.
    #[test]
    fn visible_provider_is_never_scheduled_for_hidden_destroy() {
        let now = Instant::now();
        assert_eq!(
            hidden_idle_decision(false, false, Some(7), Some(7), Some(now), now),
            IdleDecision::Skip
        );
    }

    /// Close or replacement during a probe changes the session. The post-probe
    /// callback must do nothing rather than recreate or destroy the replacement.
    #[test]
    fn closed_or_replaced_provider_ignores_post_probe_cleanup() {
        let now = Instant::now();
        assert_eq!(
            hidden_idle_decision(false, true, Some(7), None, None, now),
            IdleDecision::Skip
        );
        assert_eq!(
            hidden_idle_decision(false, true, Some(7), Some(9), None, now),
            IdleDecision::Skip
        );
    }

    /// A failed/cancelled probe still reaches the same cleanup decision: the
    /// session exists, is hidden, and has no timer yet, so it gets the full
    /// ten-minute window.
    #[test]
    fn failed_probe_still_gets_a_cleanup_plan() {
        let now = Instant::now();
        assert_eq!(
            hidden_idle_decision(false, true, Some(7), Some(7), None, now),
            idle_schedule()
        );
    }

    /// Another active task blocks the schedule. Once it ends, the same session
    /// can be scheduled, without counting the task's own runtime.
    #[test]
    fn active_task_blocks_idle_scheduling_until_it_ends() {
        let now = Instant::now();
        assert_eq!(
            hidden_idle_decision(true, true, Some(7), Some(7), None, now),
            IdleDecision::Skip
        );
        assert_eq!(
            hidden_idle_decision(false, true, Some(7), Some(7), None, now),
            idle_schedule()
        );
    }

    /// A probe that failed before reaching a provider still restores the clock
    /// of the provider that is actually mounted, while a probe that used a
    /// session keeps its own identity so a replacement is never acted on.
    #[test]
    fn failed_probe_restores_the_live_provider_session() {
        assert_eq!(probe_cleanup_session(None, Some(5)), Some(5));
        assert_eq!(probe_cleanup_session(Some(7), Some(9)), Some(7));
        assert_eq!(probe_cleanup_session(None, None), None);
    }

    /// A callback issued for an old generation cannot target a replacement.
    #[test]
    fn stale_idle_callback_cannot_target_replacement() {
        let now = Instant::now();
        let old = now - Duration::from_millis(HIDDEN_IDLE_DESTROY_MS + 1);
        assert_eq!(
            hidden_idle_decision(false, true, Some(4), Some(5), Some(old), now),
            IdleDecision::Skip
        );
    }

    /// Scheduling again invalidates the previous timer token, so only the most
    /// recent probe/hide can run the destruction callback.
    #[test]
    fn repeated_schedules_invalidate_older_timers() {
        let state = WebviewState::default();
        let first = begin_idle_timer(&state);
        assert!(idle_timer_is_current(&state, first));
        let second = begin_idle_timer(&state);
        assert!(!idle_timer_is_current(&state, first));
        assert!(idle_timer_is_current(&state, second));
    }

    #[test]
    fn existing_hidden_clock_is_preserved_not_restarted() {
        let now = Instant::now();
        let hidden_for = Duration::from_secs(9 * 60);
        assert_eq!(
            hidden_idle_decision(false, true, Some(7), Some(7), Some(now - hidden_for), now),
            IdleDecision::Schedule(Duration::from_secs(60))
        );
    }

    /// Only lock/release errors are worth retrying. A permanent failure must
    /// surface immediately instead of being retried for the whole budget.
    #[test]
    fn only_transient_profile_locks_are_retried() {
        for raw in [5, 16, 32, 145] {
            assert!(
                transient_profile_lock(&std::io::Error::from_raw_os_error(raw)),
                "os error {raw} is produced while WebView2 releases the profile"
            );
        }
        for raw in [1, 2, 13] {
            assert!(
                !transient_profile_lock(&std::io::Error::from_raw_os_error(raw)),
                "os error {raw} is not a lock-release error"
            );
        }
        assert!(!transient_profile_lock(&std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "not a lock"
        )));
    }

    const TEST_RETRY: ClearRetry = ClearRetry {
        deadline: Duration::from_secs(3600),
        max_attempts: 5,
        initial_delay: Duration::from_millis(1),
        max_delay: Duration::from_millis(1),
    };

    #[test]
    fn a_transient_lock_is_retried_until_it_succeeds() {
        let mut attempts = 0;
        let result = remove_profile_dir_with_retry(
            std::path::Path::new("profile"),
            TEST_RETRY,
            || {
                attempts += 1;
                if attempts < 3 {
                    Err(std::io::Error::from_raw_os_error(32))
                } else {
                    Ok(())
                }
            },
            |_| {},
        );
        assert_eq!(result, Ok(()));
        assert_eq!(attempts, 3);
    }

    #[test]
    fn the_retry_budget_ends_with_an_actionable_error() {
        let mut attempts = 0;
        let result = remove_profile_dir_with_retry(
            std::path::Path::new("C:/profiles/chatgpt"),
            TEST_RETRY,
            || {
                attempts += 1;
                Err(std::io::Error::from_raw_os_error(32))
            },
            |_| {},
        );
        assert_eq!(attempts, TEST_RETRY.max_attempts);
        let message = result.expect_err("a permanently locked profile must not report success");
        assert!(
            message.contains("could not clear provider session"),
            "{message}"
        );
        assert!(
            message.contains("attempts: 5"),
            "the error must report the real attempt count: {message}"
        );
        assert!(
            !message.contains("left in place"),
            "a failed remove_dir_all may already have deleted files, so the error must not promise the profile is intact: {message}"
        );
    }

    /// The attempt cap is a hard bound; the wall-clock deadline is checked after
    /// each failed attempt, so it can end a clear one attempt earlier (which is
    /// the reported 11-attempt run against the 6 s budget).
    #[test]
    fn the_attempt_cap_and_the_deadline_both_bound_a_clear() {
        let capped = ClearRetry {
            deadline: Duration::from_secs(3600),
            max_attempts: 12,
            initial_delay: Duration::from_millis(1),
            max_delay: Duration::from_millis(1),
        };
        let mut attempts = 0;
        let error = remove_profile_dir_with_retry(
            std::path::Path::new("profile"),
            capped,
            || {
                attempts += 1;
                Err(std::io::Error::from_raw_os_error(32))
            },
            |_| {},
        )
        .expect_err("a profile that never unlocks must fail");
        assert_eq!(attempts, 12, "the attempt cap must be a hard bound");
        assert!(error.contains("attempts: 12"), "{error}");

        let expired = ClearRetry {
            deadline: Duration::from_millis(0),
            max_attempts: 12,
            initial_delay: Duration::from_millis(1),
            max_delay: Duration::from_millis(1),
        };
        let mut attempts = 0;
        let error = remove_profile_dir_with_retry(
            std::path::Path::new("profile"),
            expired,
            || {
                attempts += 1;
                Err(std::io::Error::from_raw_os_error(32))
            },
            |_| {},
        )
        .expect_err("an expired budget must fail");
        assert_eq!(attempts, 1, "the deadline must stop attempts early");
        assert!(error.contains("attempts: 1"), "{error}");
    }

    #[test]
    fn a_permanent_error_is_not_retried() {
        let mut attempts = 0;
        let mut sleeps = 0;
        let result = remove_profile_dir_with_retry(
            std::path::Path::new("profile"),
            TEST_RETRY,
            || {
                attempts += 1;
                Err(std::io::Error::from_raw_os_error(1))
            },
            |_| sleeps += 1,
        );
        assert!(result.is_err());
        assert_eq!(attempts, 1);
        assert_eq!(sleeps, 0);
    }

    #[test]
    fn an_already_missing_profile_is_reported_as_clear() {
        let mut attempts = 0;
        let result = remove_profile_dir_with_retry(
            std::path::Path::new("profile"),
            TEST_RETRY,
            || {
                attempts += 1;
                Err(std::io::Error::new(std::io::ErrorKind::NotFound, "gone"))
            },
            |_| {},
        );
        assert_eq!(result, Ok(()));
        assert_eq!(attempts, 1);
    }

    fn temp_profile(name: &str) -> std::path::PathBuf {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "neelima-clear-{name}-{}-{stamp}",
            std::process::id()
        ))
    }

    /// The state a mount checks is shared, not a per-call flag: a mount running
    /// on another thread must be refused while a clear owns the profile, and the
    /// partial verdict must outlive the worker that produced it.
    #[test]
    fn clear_state_is_shared_between_threads_and_survives_the_worker() {
        use std::sync::mpsc;
        let state = Arc::new(WebviewState::default());
        let (claimed_tx, claimed_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        let worker_state = state.clone();
        let worker = std::thread::spawn(move || {
            worker_state.clearing.lock().unwrap().active = Some("chatgpt".into());
            claimed_tx.send(()).unwrap();
            release_rx.recv().unwrap();
            let mut clearing = worker_state.clearing.lock().unwrap();
            clearing.active = None;
            clearing.incomplete.insert("chatgpt".into());
        });
        claimed_rx.recv().unwrap();
        let refused = ensure_profile_ready(&state, "chatgpt")
            .expect_err("a mount must be refused while the profile is being deleted");
        assert!(refused.contains("being cleared"), "{refused}");
        assert!(
            ensure_profile_ready(&state, "demo").is_ok(),
            "an unrelated provider must not be blocked by another profile's clear"
        );
        release_tx.send(()).unwrap();
        worker.join().unwrap();
        let blocked = ensure_profile_ready(&state, "chatgpt")
            .expect_err("a partially deleted profile must stay blocked after the worker exits");
        assert!(blocked.contains("partially cleared"), "{blocked}");
        assert!(ensure_profile_ready(&state, "demo").is_ok());
    }

    #[test]
    fn an_active_clear_blocks_only_the_profile_it_owns() {
        let state = WebviewState::default();
        state.clearing.lock().unwrap().active = Some("demo".into());
        let refused =
            ensure_profile_ready(&state, "demo").expect_err("the clearing profile is busy");
        assert!(refused.contains("being cleared"), "{refused}");
        assert!(ensure_profile_ready(&state, "chatgpt").is_ok());
        let second = ensure_no_active_clear(&state).expect_err("clears are serialized");
        assert!(second.contains("demo"), "{second}");
    }

    /// A real Windows sharing violation: the first attempt fails and leaves the
    /// remaining profile data on disk, and the retry deletes the whole profile
    /// once the holder releases it.
    #[cfg(windows)]
    #[test]
    fn a_locked_profile_file_is_retried_after_release_and_data_survives_failure() {
        use std::os::windows::fs::OpenOptionsExt;
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("neelima-clear-{}-{stamp}", std::process::id()));
        let locked = dir.join("EBWebView").join("lockfile");
        std::fs::create_dir_all(locked.parent().unwrap()).unwrap();
        std::fs::write(&locked, b"held").unwrap();
        let handle = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .open(&locked)
            .unwrap();
        let first = std::fs::remove_dir_all(&dir)
            .expect_err("a file opened without sharing must block deletion");
        assert!(
            transient_profile_lock(&first),
            "expected a sharing violation, got {first:?}"
        );
        assert!(
            locked.exists(),
            "a failed attempt must leave the profile data in place"
        );
        drop(handle);
        remove_profile_dir_with_retry(&dir, TEST_RETRY, || std::fs::remove_dir_all(&dir), |_| {})
            .expect("the released profile must be deletable");
        assert!(!dir.exists());
        // Clearing an already-cleared profile is safe and reports success.
        remove_profile_dir_with_retry(&dir, TEST_RETRY, || std::fs::remove_dir_all(&dir), |_| {})
            .expect("a repeated clear must be harmless");
    }

    /// The failure this guards against: `remove_dir_all` deletes some files,
    /// then hits a lock. The profile must not be mountable afterwards, and a
    /// later clear that confirms the directory is gone must reopen it.
    #[test]
    fn a_partial_deletion_blocks_that_profile_until_a_clear_succeeds() {
        let dir = temp_profile("partial");
        std::fs::create_dir_all(dir.join("EBWebView")).unwrap();
        std::fs::write(dir.join("EBWebView").join("lockfile"), b"held").unwrap();
        std::fs::write(dir.join("EBWebView").join("updated"), b"partial").unwrap();
        let marker = dir.with_extension("clear-pending");
        // A real partial delete: one file goes, then the locked file stops it.
        let partial = (|| {
            std::fs::remove_file(dir.join("EBWebView").join("updated"))?;
            Err::<(), _>(std::io::Error::from_raw_os_error(32))
        })();
        assert!(partial.is_err());
        assert!(
            !dir.join("EBWebView").join("updated").exists(),
            "the fixture must really be partially deleted"
        );

        let state = WebviewState::default();
        state.clearing.lock().unwrap().active = Some("demo".into());
        let error = settle_clear(
            &state,
            "demo",
            &dir,
            &marker,
            Err("could not clear provider session: file in use".into()),
        )
        .expect_err("a partially deleted profile must not report success");
        assert!(error.contains("partially deleted"), "{error}");
        assert!(error.contains("stays blocked"), "{error}");
        assert!(
            state.clearing.lock().unwrap().active.is_none(),
            "a finished attempt must release the active slot even when it failed"
        );

        let refused = ensure_profile_ready(&state, "demo")
            .expect_err("a half-wiped profile must not be mountable");
        assert!(refused.contains("partially cleared"), "{refused}");
        assert!(
            ensure_profile_ready(&state, "chatgpt").is_ok(),
            "an unrelated provider must still mount"
        );

        // A repeated Clear Session after the directory is gone reopens it.
        std::fs::remove_dir_all(&dir).unwrap();
        settle_clear(&state, "demo", &dir, &marker, Ok(()))
            .expect("a confirmed clear must succeed");
        assert!(ensure_profile_ready(&state, "demo").is_ok());
        assert!(!dir.exists());
    }

    /// A worker can panic after the directory is already gone. The profile is
    /// then clear, so the failure must be reported without leaving a permanent
    /// block that only a restart could clear.
    #[test]
    fn a_worker_failure_on_an_already_gone_profile_does_not_leave_it_blocked() {
        let dir = temp_profile("worker-gone");
        let marker = dir.with_extension("clear-pending");
        let state = WebviewState::default();
        state
            .clearing
            .lock()
            .unwrap()
            .incomplete
            .insert("demo".into());
        let error = settle_clear(
            &state,
            "demo",
            &dir,
            &marker,
            Err("provider session clear worker failed: panicked".into()),
        )
        .expect_err("a worker failure must never be reported as success");
        assert!(error.contains("worker failed"), "{error}");
        assert!(
            error.contains("confirmed removed"),
            "the error must state what the filesystem proved: {error}"
        );
        assert!(
            ensure_profile_ready(&state, "demo").is_ok(),
            "a confirmed-absent profile must not stay blocked"
        );
    }

    /// A clear that claims success while the directory still exists is not a
    /// clear. The filesystem decides, not the worker's return value.
    #[test]
    fn a_clear_that_leaves_the_directory_is_never_reported_as_success() {
        let dir = temp_profile("still-there");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("EBWebView"), b"still here").unwrap();
        let marker = dir.with_extension("clear-pending");
        let state = WebviewState::default();
        let error = settle_clear(&state, "demo", &dir, &marker, Ok(()))
            .expect_err("a surviving directory must not be reported as cleared");
        assert!(error.contains("still exists after clearing"), "{error}");
        assert!(ensure_profile_ready(&state, "demo").is_err());
        std::fs::remove_dir_all(&dir).ok();
    }

    /// The marker is what protects a half-wiped profile across a crash or
    /// restart, so it is removed only once the directory is confirmed gone.
    #[test]
    fn a_confirmed_clear_removes_the_pending_marker() {
        let profiles = temp_profile("marker-clear");
        std::fs::create_dir_all(&profiles).unwrap();
        let marker = clear_marker_path(&profiles, "demo");
        std::fs::write(&marker, b"pending").unwrap();
        let state = WebviewState::default();
        {
            let mut clearing = state.clearing.lock().unwrap();
            clearing.active = Some("demo".into());
            clearing.incomplete.insert("demo".into());
        }

        settle_clear(&state, "demo", &profiles.join("demo"), &marker, Ok(()))
            .expect("an absent directory with a stale marker is a confirmed clear");
        assert!(!pending_clear_marker(&profiles, "demo"));
        assert!(
            ensure_profile_ready(&state, "demo").is_ok(),
            "a confirmed clear must release the profile"
        );
        assert!(state.clearing.lock().unwrap().active.is_none());
        std::fs::remove_dir_all(&profiles).ok();
    }

    /// 3S-4b-3: a silent authoring execution must not publish the page's reply
    /// text (`assistant-partial`) or a normal request-registry transition. Both
    /// pushes still update the state the authoring waiter reads, so the only
    /// safe change is to suppress the bus reporting while the authoring lease
    /// owns the page. Source-shape assertion: the guards need a live webview and
    /// app handle to exercise at runtime, and the placement is what matters.
    #[test]
    fn silent_authoring_page_pushes_stay_off_the_chat_bus() {
        let src = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/src/webprov.rs"))
            .unwrap();
        let partial = src
            .find("pub fn on_assistant_partial")
            .expect("partial handler");
        let partial_end = src[partial..]
            .find("/// Page-side generation failure")
            .map(|offset| partial + offset)
            .unwrap_or(src.len());
        let partial_body = &src[partial..partial_end];
        assert!(
            partial_body.contains("let quiet = authoring_page_active(&st);"),
            "the preview handler must know whether a silent authoring page owns the run"
        );
        assert!(
            partial_body.contains("if mark_streaming && !quiet {"),
            "the streaming registry transition must be skipped for authoring"
        );
        assert!(
            partial_body.contains("if !quiet {"),
            "the reply-text preview must not reach the Chat bus during authoring"
        );
        let login = src.find("pub fn on_login_state").expect("login handler");
        let login_end = src[login..]
            .find("pub fn on_assistant_partial")
            .map(|offset| login + offset)
            .unwrap_or(src.len());
        let login_body = &src[login..login_end];
        assert!(
            login_body.contains("if !authoring_page_active(&st) {"),
            "a page login push must not repaint Chat during authoring"
        );
        assert!(
            login_body.contains("st.login_changed.notify_waiters();"),
            "the authoring login wait still has to be woken"
        );

        let complete = src
            .find("pub fn on_assistant_message")
            .expect("complete handler");
        let complete_end = src[complete..]
            .find("fn valid_runtime_id")
            .map(|offset| complete + offset)
            .unwrap_or(src.len());
        let complete_body = &src[complete..complete_end];
        assert!(
            complete_body.contains("if !authoring_page_active(&st) {"),
            "the completion marker and registry transition must be authoring-gated"
        );
        assert!(complete_body.contains("\"assistant-stream-complete\""));
    }

    /// A marker left by an interrupted wipe blocks only its own profile.
    #[test]
    fn a_marker_from_an_interrupted_wipe_blocks_a_mount() {
        let profiles = temp_profile("markers");
        std::fs::create_dir_all(&profiles).unwrap();
        assert!(!pending_clear_marker(&profiles, "demo"));
        std::fs::write(clear_marker_path(&profiles, "demo"), b"pending").unwrap();
        assert!(pending_clear_marker(&profiles, "demo"));
        assert!(
            !pending_clear_marker(&profiles, "chatgpt"),
            "the marker must be per profile"
        );
        std::fs::remove_dir_all(&profiles).ok();
    }
}

#[cfg(test)]
mod aiq4_consent_gate_tests {
    use super::*;
    use crate::settings::BrowserAiPolicyAck;
    use std::collections::BTreeMap;

    fn settings() -> crate::settings::BrowserAiSettings {
        let mut s = crate::settings::BrowserAiSettings::default();
        s.automate_ui = true; // SendPrompt requires automation (documented pairing)
        s.policy_ack.insert(
            "chatgpt".into(),
            BrowserAiPolicyAck { version: crate::webprov::BROWSER_AI_POLICY_VERSION.into(), at: 1 },
        );
        s
    }

    // AIQ-4A/B: the gate refuses BEFORE the page is touched, and each
    // permission is independent — flipping one never widens another.
    #[test]
    fn consent_gate_enforces_each_permission_independently() {
        let s = settings();
        // Happy path: acknowledged, connected, prompts + automation on.
        assert_eq!(browser_ai_consent_gate(&s, "chatgpt", None, BrowserAiAction::SendPrompt), Ok(()));
        // Emergency stop overrides everything (AIQ-4C emergency stop).
        let mut stopped = s.clone();
        stopped.emergency_stop = true;
        assert!(browser_ai_consent_gate(&stopped, "chatgpt", None, BrowserAiAction::SendPrompt).is_err());
        // Missing/stale policy acknowledgement blocks sends.
        let mut unacked = s.clone();
        unacked.policy_ack.clear();
        assert!(browser_ai_consent_gate(&unacked, "chatgpt", None, BrowserAiAction::SendPrompt).is_err());
        let mut stale = s.clone();
        stale.policy_ack.get_mut("chatgpt").unwrap().version = "2020-01-01".into();
        assert!(browser_ai_consent_gate(&stale, "chatgpt", None, BrowserAiAction::SendPrompt).is_err());
        // connect_provider is independent.
        let mut disconnected = s.clone();
        disconnected.connect_provider = false;
        assert!(browser_ai_consent_gate(&disconnected, "chatgpt", None, BrowserAiAction::SendPrompt).is_err());
        // send_prompts is independent of connect.
        let mut quiet = s.clone();
        quiet.send_prompts = false;
        assert!(browser_ai_consent_gate(&quiet, "chatgpt", None, BrowserAiAction::SendPrompt).is_err());
        // automate_ui is required for SendPrompt (submitting IS automation).
        let mut no_automation = s.clone();
        no_automation.automate_ui = false;
        assert!(browser_ai_consent_gate(&no_automation, "chatgpt", None, BrowserAiAction::SendPrompt).is_err());
        // send_files gates images; it does NOT widen the prompt checks.
        let mut no_files = s.clone();
        no_files.send_files = false;
        assert!(browser_ai_consent_gate(&no_files, "chatgpt", None, BrowserAiAction::AttachImages).is_err());
        assert_eq!(browser_ai_consent_gate(&s, "chatgpt", None, BrowserAiAction::SendPrompt), Ok(()));
        // With files on, images pass too.
        let mut files = s.clone();
        files.send_files = true;
        assert_eq!(browser_ai_consent_gate(&files, "chatgpt", None, BrowserAiAction::AttachImages), Ok(()));
    }

    // AIQ-4B: subscription detection has no runtime path; the gate has no
    // action that could be smuggled through it. The default stays OFF.
    #[test]
    fn subscription_detection_defaults_off_and_has_no_action() {
        let s = crate::settings::BrowserAiSettings::default();
        assert!(!s.detect_subscription);
        assert!(!s.emergency_stop);
        assert!(!s.send_page_context);
        assert!(!s.send_files);
        assert!(!s.automate_ui);
    }

    // Acks are keyed by the bare profile id or the full provider id.
    #[test]
    fn ack_keys_accept_both_spellings() {
        let mut full_keyed = settings();
        let ack = full_keyed.policy_ack.remove("chatgpt").unwrap();
        full_keyed.policy_ack.insert("web:chatgpt".into(), ack);
        assert_eq!(
            browser_ai_consent_gate(&full_keyed, "web:chatgpt", None, BrowserAiAction::SendPrompt),
            Ok(())
        );
    }

    // A generated profile id ("p" + base36) must be accepted under its own
    // key, under the adapter id, or under the global "*" opt-in. The refusal
    // names the provider, never the raw profile id.
    #[test]
    fn profile_id_ack_keys_and_refusal_message() {
        let mut s = settings();
        let ack = s.policy_ack.remove("chatgpt").unwrap();
        s.policy_ack.insert("pem2961x9".into(), ack.clone());
        assert_eq!(
            browser_ai_consent_gate(&s, "pem2961x9", Some("chatgpt"), BrowserAiAction::SendPrompt),
            Ok(())
        );
        let mut adapter_keyed = settings();
        adapter_keyed.policy_ack.get_mut("chatgpt").unwrap().version =
            BROWSER_AI_POLICY_VERSION.into();
        assert_eq!(
            browser_ai_consent_gate(&adapter_keyed, "pem2961x9", Some("chatgpt"), BrowserAiAction::SendPrompt),
            Ok(())
        );
        let mut all = settings();
        all.policy_ack.clear();
        all.policy_ack.insert("*".into(), ack);
        assert_eq!(
            browser_ai_consent_gate(&all, "pem2961x9", Some("chatgpt"), BrowserAiAction::SendPrompt),
            Ok(())
        );
        // AttachImages runs the same acknowledgement check through the
        // recursive prompt check and must accept the adapter-keyed ack.
        let mut files = adapter_keyed.clone();
        files.send_files = true;
        assert_eq!(
            browser_ai_consent_gate(&files, "pem2961x9", Some("chatgpt"), BrowserAiAction::AttachImages),
            Ok(())
        );
        let mut stale = s.clone();
        stale.policy_ack.get_mut("pem2961x9").unwrap().version = "2020-01-01".into();
        let refusal = browser_ai_consent_gate(&stale, "pem2961x9", Some("chatgpt"), BrowserAiAction::SendPrompt)
            .expect_err("a stale acknowledgement must refuse");
        assert!(refusal.contains("ChatGPT"), "refusal names the provider: {refusal}");
        assert!(!refusal.contains("pem2961x9"), "refusal hides the raw profile id: {refusal}");
        assert!(refusal.contains(BROWSER_AI_POLICY_VERSION));
    }
}
