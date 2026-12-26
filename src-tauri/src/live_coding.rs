//! v1.3.0 — API Live Coding Workspace: direct streaming from a hosted API
//! model into the coding workspace, without the agent tool loop.
//!
//! The workspace contract (roadmap v1.3.0):
//! - live code streaming from supported API-based models → this module's
//!   `live-code` events (`chunk` / `done` / `error` / `cancelled`);
//! - multi-file editing and change previews, diff review and explicit
//!   approval before applying → the RENDERER parses fenced code blocks,
//!   stages files, renders diffs against the workspace and applies them only
//!   through `ui_file_save` with its mandatory `expected_original` baseline;
//! - cancellation, recovery and error handling → `ui_live_code_stop` and the
//!   terminal-once event contract below.
//!
//! Security: this is a second content-egress path (like the agent), so the
//! prompt passes through the same outbound review (`crate::outbound`) before
//! anything is transmitted; credentials stay in the DPAPI key store and are
//! never emitted to the renderer.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use futures_util::StreamExt;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State, Webview, Wry};

use crate::api_providers::{
    api_stream_delta, auth_request, bounded, build_chat_request, describe_http_error,
    effective_base_url, safe_client, ApiKind, ApiKeyStore, LineDecoder,
};
use crate::settings::SettingsStore;
use crate::ui::guard;

pub const LIVE_CODE_EVENT: &str = "live-code";
/// Hard reply cap, mirroring the agent's API provider cap.
pub const MAX_REPLY_BYTES: usize = 1_000_000;
/// Keep at most this many concurrent live-code streams.
pub const MAX_ACTIVE_STREAMS: usize = 4;
/// The prompt cap mirrors the live workspace input bounds.
pub const MAX_PROMPT_CHARS: usize = 100_000;

fn cancels() -> &'static Mutex<HashMap<String, Arc<tokio::sync::Notify>>> {
    static CANCELS: OnceLock<Mutex<HashMap<String, Arc<tokio::sync::Notify>>>> = OnceLock::new();
    CANCELS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn emit(app: &AppHandle<Wry>, payload: Value) {
    let _ = app.emit(LIVE_CODE_EVENT, payload);
}

/// Start a live-code stream. The renderer receives `live-code` events:
/// `{"request_id","kind":"chunk","delta"}` while streaming,
/// `{"request_id","kind":"done","text"}` on completion,
/// `{"kind":"error","message"}` on failure and `{"kind":"cancelled"}` after a
/// stop. Every stream emits exactly one terminal event.
#[tauri::command]
pub async fn ui_live_code_start(
    webview: Webview,
    app: AppHandle<Wry>,
    settings: State<'_, SettingsStore>,
    request_id: String,
    provider_id: String,
    model: String,
    prompt: String,
) -> Result<(), String> {
    guard(&webview)?;
    if request_id.is_empty() || request_id.len() > 128 {
        return Err("the live-code request id is missing or oversized".into());
    }
    if prompt.is_empty() {
        return Err("the live-code prompt is empty".into());
    }
    if prompt.chars().count() > MAX_PROMPT_CHARS {
        return Err(format!("the live-code prompt is above the {MAX_PROMPT_CHARS}-character cap"));
    }
    {
        let mut registry = cancels().lock().unwrap();
        if registry.contains_key(&request_id) {
            return Err("a stream with this request id is already running".into());
        }
        if registry.len() >= MAX_ACTIVE_STREAMS {
            return Err(format!(
                "too many live-code streams are running (max {MAX_ACTIVE_STREAMS}); stop one first"
            ));
        }
        registry.insert(request_id.clone(), Arc::new(tokio::sync::Notify::new()));
    }

    let s = settings.get();
    let cfg = s
        .providers
        .api
        .iter()
        .find(|cfg| cfg.id == provider_id)
        .cloned()
        .ok_or("unknown API provider id — pick one in Settings → Providers → API providers")?;
    let identity = crate::api_providers::endpoint_identity(&cfg);
    let key = {
        let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
        let store = ApiKeyStore::new(&dir);
        store
            .get(&cfg.id, &identity)?
            .ok_or("no API key stored for this provider — add one in Settings → Providers → API providers")?
    };
    let kind = ApiKind::parse(&cfg.kind)?;
    let model = if model.trim().is_empty() {
        // Fall back to the provider's coding model, then to any configured
        // model — the workspace always streams with SOME selected model.
        cfg.models
            .get("coding")
            .map(|m| m.slug.clone())
            .or_else(|| cfg.models.values().next().map(|m| m.slug.clone()))
            .unwrap_or_default()
    } else {
        model.trim().to_string()
    };
    if model.is_empty() {
        return Err("no model selected — choose one in Settings → Providers → API providers".into());
    }

    // SEC-002 Phase B: the same outbound review the agent path applies, before
    // anything leaves the machine.
    crate::outbound::authorize_conversation(&[prompt.as_str()])?;

    let cancel = cancels().lock().unwrap().get(&request_id).cloned();
    let cancel = cancel.ok_or("the live-code stream vanished before it started")?;

    let messages = vec![json!({"role": "user", "content": prompt})];
    let (path, body) = build_chat_request(kind, &model, &messages, cfg.max_tokens);
    let app_handle = app.clone();
    let request_id_stream = request_id.clone();
    let timeout_secs = cfg.timeout_secs.unwrap_or(600);

    let result = async move {
        let (client, base) = safe_client(&effective_base_url(&cfg)?, timeout_secs).await?;
        let url = format!("{base}{path}");
        let request = auth_request(client.post(&url).json(&body), kind, &key);
        let response = request
            .send()
            .await
            .map_err(|e| format!("cannot reach provider: {}", bounded(&e.to_string())))?;
        if !response.status().is_success() {
            let code = response.status().as_u16();
            let bytes = response.bytes().await.unwrap_or_default();
            return Err(describe_http_error(code, &bytes));
        }
        let mut stream = response.bytes_stream();
        let mut decoder = LineDecoder::default();
        let mut reply = String::new();
        loop {
            let chunk = tokio::select! {
                biased;
                _ = cancel.notified() => return Err("__cancelled__".to_string()),
                item = stream.next() => match item {
                    Some(result) => result
                        .map_err(|e| format!("provider stream: {}", bounded(&e.to_string())))?,
                    None => break,
                },
            };
            for line in decoder.push(&chunk)? {
                if let Some(text) = api_stream_delta(kind, &line)? {
                    if reply.len() + text.len() > MAX_REPLY_BYTES {
                        return Err(format!("the API reply exceeded the {MAX_REPLY_BYTES}-byte limit"));
                    }
                    reply.push_str(&text);
                    emit(&app_handle, json!({
                        "kind": "chunk",
                        "request_id": request_id_stream,
                        "delta": text,
                    }));
                }
            }
        }
        if let Some(line) = decoder.finish()? {
            if let Some(text) = api_stream_delta(kind, &line)? {
                reply.push_str(&text);
                emit(&app_handle, json!({
                    "kind": "chunk",
                    "request_id": request_id_stream,
                    "delta": text,
                }));
            }
        }
        Ok(reply)
    };

    let request_id_final = request_id.clone();
    let app_final = app.clone();
    tokio::spawn(async move {
        let outcome: Result<String, String> = result.await;
        cancels().lock().unwrap().remove(&request_id_final);
        match outcome {
            Ok(reply) => {
                emit(&app_final, json!({ "kind": "done", "request_id": request_id_final, "text": reply }));
            }
            Err(message) if message == "__cancelled__" => {
                emit(&app_final, json!({ "kind": "cancelled", "request_id": request_id_final }));
            }
            Err(message) => {
                emit(&app_final, json!({ "kind": "error", "request_id": request_id_final, "message": message }));
            }
        }
    });
    Ok(())
}

/// Request cancellation of a live-code stream. Returns whether a stream was
/// still running (false means it already finished — cancellation is not an
/// error).
#[tauri::command]
pub fn ui_live_code_stop(webview: Webview, request_id: String) -> Result<bool, String> {
    guard(&webview)?;
    let notify = cancels().lock().unwrap().remove(&request_id);
    if let Some(notify) = notify {
        notify.notify_waiters();
        Ok(true)
    } else {
        Ok(false)
    }
}
