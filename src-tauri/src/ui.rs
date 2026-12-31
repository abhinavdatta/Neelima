//! All UI-facing commands. EVERY command label-checks its caller: only the
//! "ui" webview may invoke these. (The provider webview's capability grants
//! exactly one command — lb_bridge — and the app ACL manifest denies it
//! everything else anyway. This guard is the second wall.)

use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex, OnceLock, Weak};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, Position, Size, State, Webview};

use crate::adapters::{Adapter, AdaptersState};
use crate::agent::{ActiveAgent, AgentCommand, AgentInput, AgentShared, CallDecision};
use crate::bridge::BridgeHub;
use crate::history::{HistoryStore, TaskMeta, TranscriptEntry};
use crate::providers::{
    list_models, LocalKind, LocalProvider, LocalTarget, ManualProvider, Provider,
};
use crate::settings::{ApiProviderCfg, Settings, SettingsStore};
use crate::skill_author::{self, AuthoringPhase};
use crate::startup::{StartupLifecycle, StartupPhase, StartupSnapshot};
use crate::terminal::TermState;
use crate::webprov::{self, InspectorSession, WebviewState};
use crate::workspace::Workspace;

pub(crate) fn guard(webview: &Webview) -> Result<(), String> {
    if webview.label() == "ui" {
        Ok(())
    } else {
        Err(format!(
            "command not allowed from webview '{}'",
            webview.label()
        ))
    }
}

fn api_key_store(app: &AppHandle) -> Result<crate::api_providers::ApiKeyStore, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(crate::api_providers::ApiKeyStore::new(&dir))
}

/// Redacted API-provider views (never the key). A credential-store failure is
/// reported separately so one unreadable file does not hide the provider list.
fn api_provider_views(app: &AppHandle, settings: &Settings) -> (Vec<Value>, Option<String>) {
    let mut storage_error = None;
    let store = match api_key_store(app) {
        Ok(store) => Some(store),
        Err(e) => {
            storage_error = Some(e);
            None
        }
    };
    let views = settings
        .providers
        .api
        .iter()
        .map(|cfg| {
            let identity = crate::api_providers::endpoint_identity(cfg);
            let has_key = match &store {
                Some(store) => match store.has(&cfg.id, &identity) {
                    Ok(value) => value,
                    Err(e) => {
                        if storage_error.is_none() {
                            storage_error = Some(e);
                        }
                        false
                    }
                },
                None => false,
            };
            crate::api_providers::redacted(cfg, has_key)
        })
        .collect();
    (views, storage_error)
}

pub(crate) fn ws_from(state: &WorkspaceSlot) -> Result<Workspace, String> {
    state
        .0
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "no workspace open — pick a folder first".into())
}

#[derive(Default)]
pub struct WorkspaceSlot(pub std::sync::Mutex<Option<Workspace>>);

/// AIQ-1 Track C: in-memory replay guard for task-start request IDs. The UI
/// generates a fresh 32-hex id per send, so a repeat of the same id is a
/// retried command invocation, not a new message — starting a second task
/// for it would duplicate work. Recording happens only AFTER the history
/// record is created, so a start that failed before that point can still be
/// retried with the same id.
#[derive(Default)]
pub struct RequestDedupe(std::sync::Mutex<std::collections::HashMap<String, String>>);

impl RequestDedupe {
    /// The task id that already consumed `request_id`, if any.
    pub fn consumed_by(&self, request_id: &str) -> Option<String> {
        self.0.lock().unwrap().get(request_id).cloned()
    }
    /// Record request_id -> task_id. Bounded: past 512 entries one arbitrary
    /// entry is dropped so a long session cannot grow the map forever.
    pub fn record(&self, request_id: &str, task_id: &str) {
        let mut map = self.0.lock().unwrap();
        if map.len() >= 512 {
            if let Some(key) = map.keys().next().cloned() {
                map.remove(&key);
            }
        }
        map.insert(request_id.to_string(), task_id.to_string());
    }
}

#[tauri::command]
pub fn ui_pick_workspace(app: AppHandle, webview: Webview) -> Result<Option<String>, String> {
    guard(&webview)?;
    // TEST-BUILD ONLY: the lib unit-test binary links this whole crate, and
    // the dialog plugin's rfd chain imports `TaskDialogIndirect` from
    // comctl32 v6. Cargo does not apply manifest workarounds to lib
    // UNIT-test targets (only integration tests), so the loader would bind
    // the ancient comctl32 and abort with STATUS_ENTRYPOINT_NOT_FOUND
    // (0xc0000139) before main runs — while BINS cannot take a second
    // manifest either (tauri-build's resource.lib already embeds one,
    // CVT1100). Dialogs never execute inside unit tests, so compile the
    // dialog chain out of test builds; production builds are unchanged.
    #[cfg(test)]
    {
        let _ = &app;
        Err("workspace picking is unavailable in test builds".into())
    }
    #[cfg(not(test))]
    {
        use tauri_plugin_dialog::DialogExt;
        let (tx, rx) = std::sync::mpsc::channel();
        app.dialog().file().pick_folder(move |path| {
            let _ = tx.send(path.map(|p| p.to_string()));
        });
        match rx.recv_timeout(std::time::Duration::from_secs(120)) {
            Ok(Some(p)) => Ok(Some(p)),
            Ok(None) => Ok(None),
            Err(_) => Ok(None),
        }
    }
}

#[tauri::command]
pub fn ui_workspace_add(
    webview: Webview,
    active: State<'_, ActiveAgent>,
    slot: State<'_, WorkspaceSlot>,
    settings: State<'_, SettingsStore>,
    path: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let ws = Workspace::open(std::path::Path::new(&path)).map_err(|e| e.to_string())?;
    let name = ws.display_name();
    let display = ws.root().to_string_lossy().into_owned();
    let active_guard = active.0.lock().unwrap();
    if active_guard.is_some() {
        return Err("workspace cannot be changed while a task is active".into());
    }
    let mut slot_guard = slot.0.lock().unwrap();
    let id = settings
        .get()
        .workspaces
        .into_iter()
        .find(|workspace| workspace.path == display)
        .map(|workspace| workspace.id)
        .unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string());
    settings.patch(|s| {
        if !s.workspaces.iter().any(|w| w.path == display) {
            s.workspaces.push(crate::settings::WorkspaceEntry {
                id: id.clone(),
                name: name.clone(),
                path: display.clone(),
            });
        }
        s.active_workspace_id = Some(id.clone());
    })?;
    *slot_guard = Some(ws);
    Ok(json!({"name": name, "path": display}))
}

#[tauri::command]
pub fn ui_workspace_list(
    webview: Webview,
    settings: State<'_, SettingsStore>,
) -> Result<Value, String> {
    guard(&webview)?;
    let s = settings.get();
    Ok(json!({"workspaces": s.workspaces, "active": s.active_workspace_id}))
}

#[tauri::command]
pub fn ui_workspace_use(
    webview: Webview,
    active: State<'_, ActiveAgent>,
    slot: State<'_, WorkspaceSlot>,
    settings: State<'_, SettingsStore>,
    term: State<'_, TermState>,
    id: String,
) -> Result<(), String> {
    guard(&webview)?;
    let active_guard = active.0.lock().unwrap();
    if active_guard.is_some() {
        return Err("workspace cannot be changed while a task is active".into());
    }
    let mut slot_guard = slot.0.lock().unwrap();
    let s = settings.get();
    let entry = s
        .workspaces
        .iter()
        .find(|w| w.id == id)
        .ok_or("workspace not found")?;
    let ws = Workspace::open(std::path::Path::new(&entry.path)).map_err(|e| e.to_string())?;
    // A PTY is bound to the workspace root it was spawned in. Never leave a
    // shell silently attached to the previous project after a switch. Only
    // kill when the root actually changes (re-selecting the active project
    // must not terminate a running terminal).
    let changed = slot_guard
        .as_ref()
        .map(|old| old.root() != ws.root())
        .unwrap_or(false);
    if changed {
        term.kill_all();
    }
    persist_active_workspace(&settings, &id)?;
    *slot_guard = Some(ws);
    Ok(())
}

/// Persist the active workspace only when it actually changes (3R-2). Startup
/// used to call `ui_workspace_use` unconditionally, so every launch rewrote
/// settings.json with the same value — identical bytes, new mtime, and a
/// pointless write on read-only or slow profiles.
fn persist_active_workspace(settings: &SettingsStore, id: &str) -> Result<(), String> {
    if settings.get().active_workspace_id.as_deref() == Some(id) {
        return Ok(());
    }
    settings
        .patch(|st| st.active_workspace_id = Some(id.to_string()))
        .map(|_| ())
}

/// Boot-time opening of the saved active workspace: never persists, and
/// re-opening the root that is already open leaves any live terminal alone.
fn boot_open_active(
    slot: &WorkspaceSlot,
    settings: &SettingsStore,
    term: &TermState,
    id: &str,
) -> Result<String, String> {
    let s = settings.get();
    let entry = s
        .workspaces
        .iter()
        .find(|w| w.id == id)
        .ok_or("workspace not found")?;
    let path = entry.path.clone();
    let ws = Workspace::open(std::path::Path::new(&path)).map_err(|e| e.to_string())?;
    let mut slot_guard = slot.0.lock().unwrap();
    // Same rule as `ui_workspace_use`: a PTY belongs to the root it was
    // spawned in, so a different root means the old sessions must go. This
    // only happens when the saved workspace changed outside the running app.
    let changed = slot_guard
        .as_ref()
        .map(|old| old.root() != ws.root())
        .unwrap_or(false);
    if changed {
        term.kill_all();
    }
    *slot_guard = Some(ws);
    Ok(path)
}

/// Everything the shell needs before its first meaningful render, in one call.
#[derive(serde::Serialize)]
pub struct BootState {
    pub settings: Settings,
    pub workspaces: Vec<crate::settings::WorkspaceEntry>,
    /// The workspace that is actually open, or null when nothing is saved or the
    /// saved folder could not be opened (see `warnings`).
    pub active: Option<String>,
    pub active_workspace_path: Option<String>,
    pub adapters: Vec<Adapter>,
    pub providers: Value,
    pub tasks: Value,
    /// Non-fatal startup problems the shell must surface, not swallow.
    pub warnings: Vec<String>,
}

/// 3R-2: one startup read. Replaces the settingsGet → workspaceList →
/// workspaceUse → (adapters|providers|history) chain, which meant four round
/// trips, a settings write on every launch, and a shell that could render with
/// half its state. Opening the workspace is local-only here: no settings write,
/// no provider start, no network.
#[tauri::command]
pub fn ui_boot(
    app: AppHandle,
    webview: Webview,
    settings: State<'_, SettingsStore>,
    slot: State<'_, WorkspaceSlot>,
    term: State<'_, TermState>,
    adapters: State<'_, AdaptersState>,
    history: State<'_, Arc<HistoryStore>>,
    startup: State<'_, StartupLifecycle>,
) -> Result<BootState, String> {
    guard(&webview)?;
    if startup.update(StartupPhase::Booting, "Loading application state", None) {
        let _ = app.emit_to("splash", "startup-status", startup.snapshot());
    }
    let s = settings.get();
    let adapter_list = adapters.list.lock().unwrap().clone();
    let mut warnings = Vec::new();
    // 3S-2 recovery: restore a single valid local backup left by an interrupted
    // save before the shell lists the library. Idempotent; ambiguous state is
    // reported and left untouched.
    match app_skill_root(&app).and_then(|root| crate::skills::recover_local_library(&root)) {
        Ok(notes) => {
            for note in notes {
                let _ = crate::app_log::write("skills", &note);
                warnings.push(note);
            }
        }
        Err(error) => warnings.push(format!("Local skill recovery could not run: {error}")),
    }
    let mut active = None;
    let mut active_workspace_path = None;
    if let Some(id) = s.active_workspace_id.clone() {
        match boot_open_active(&slot, &settings, &term, &id) {
            Ok(path) => {
                active = Some(id);
                active_workspace_path = Some(path);
            }
            // Same wording the shell used for this case before 3R-2.
            Err(e) => warnings.push(format!("Saved project folder is unavailable: {e}")),
        }
    }
    let (api_views, api_storage_error) = api_provider_views(&app, &s);
    if let Some(error) = api_storage_error {
        warnings.push(format!("API credentials could not be read: {error}"));
    }
    let providers = json!({
        "web": s.providers.web,
        "ollama": s.providers.ollama,
        "lmstudio": s.providers.lmstudio,
        "api": api_views,
        "api_default": s.providers.api_default,
        "adapters": adapter_list,
    });
    Ok(BootState {
        settings: s.clone(),
        workspaces: s.workspaces.clone(),
        active,
        active_workspace_path,
        adapters: adapter_list,
        providers,
        tasks: json!(history.list_tasks(100)),
        warnings,
    })
}

/// Snapshot the current startup stage for the dedicated splash surface. The
/// command is available only to the splash webview through its narrow ACL.
#[tauri::command]
pub fn ui_startup_status(
    webview: Webview,
    startup: State<'_, StartupLifecycle>,
) -> Result<StartupSnapshot, String> {
    if webview.label() != "splash" {
        return Err(format!(
            "startup status not allowed from webview '{}'",
            webview.label()
        ));
    }
    Ok(startup.snapshot())
}

/// Reveal the main native window after the shell has committed either its
/// usable state or its existing BootFailure recovery surface.
#[tauri::command]
pub fn ui_startup_handoff(
    app: AppHandle,
    webview: Webview,
    startup: State<'_, StartupLifecycle>,
    success: bool,
) -> Result<(), String> {
    guard(&webview)?;
    if !startup.reserve_handoff(success) {
        return if startup.snapshot().handoff_complete {
            Ok(())
        } else {
            Err("startup handoff is not valid in the current phase".into())
        };
    }
    let main = app.get_window("main").ok_or_else(|| {
        startup.release_handoff();
        "main window is unavailable".to_string()
    })?;
    if let Err(error) = main.show() {
        startup.release_handoff();
        return Err(format!("could not reveal the main window: {error}"));
    }
    let _ = main.set_focus();
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.close();
    }
    Ok(())
}

#[tauri::command]
pub fn ui_workspace_remove(
    webview: Webview,
    active: State<'_, ActiveAgent>,
    slot: State<'_, WorkspaceSlot>,
    settings: State<'_, SettingsStore>,
    term: State<'_, TermState>,
    id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let active_guard = active.0.lock().unwrap();
    if active_guard.is_some() {
        return Err("workspace cannot be changed while a task is active".into());
    }
    let mut slot_guard = slot.0.lock().unwrap();
    let s = settings.get();
    let entry = s
        .workspaces
        .iter()
        .find(|w| w.id == id)
        .ok_or("workspace not found")?;
    settings.patch(|st| {
        st.workspaces.retain(|w| w.id != id);
        if st.active_workspace_id.as_deref() == Some(id.as_str()) {
            st.active_workspace_id = None;
        }
    })?;
    // If this workspace is open in the slot, close it first (tools require a
    // workspace, so a stale open slot would keep accepting AI calls).
    // Lock once and compare canonical paths to avoid stale aliases.
    let matches = slot_guard
        .as_ref()
        .map(|ws| ws.root() == std::path::Path::new(&entry.path))
        .unwrap_or(false);
    if matches {
        // Removing the active project must not leave its shell running with a
        // working directory that the UI can no longer display or switch away
        // from.
        term.kill_all();
        *slot_guard = None;
    }
    Ok(json!({"removed": id, "path": entry.path}))
}

#[tauri::command]
pub fn ui_workspace_rename(
    webview: Webview,
    settings: State<'_, SettingsStore>,
    id: String,
    name: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let clean = name.trim();
    if clean.is_empty() || clean.len() > 80 || clean.contains('\\') || clean.contains('/') {
        return Err("display name must be 1..=80 chars with no path separators".into());
    }
    settings.patch(|st| {
        if let Some(w) = st.workspaces.iter_mut().find(|w| w.id == id) {
            w.name = clean.to_string();
        }
    })?;
    let saved = settings.get();
    if saved.workspaces.iter().any(|w| w.id == id) {
        Ok(json!({"id": id, "name": clean}))
    } else {
        Err("workspace not found".into())
    }
}

#[tauri::command]
pub fn ui_workspace_open_in_explorer(
    webview: Webview,
    slot: State<'_, WorkspaceSlot>,
    settings: State<'_, SettingsStore>,
    id: Option<String>,
) -> Result<(), String> {
    guard(&webview)?;
    let path = match id {
        Some(id) => settings
            .get()
            .workspaces
            .iter()
            .find(|w| w.id == id)
            .ok_or("workspace not found")?
            .path
            .clone(),
        None => ws_from(&slot)?.root().to_string_lossy().into_owned(),
    };
    #[cfg(windows)]
    {
        crate::procspawn::hidden_std("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        crate::procspawn::hidden_std("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        crate::procspawn::hidden_std("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Upper bound on entries returned for one directory. The native explorer loads
/// children lazily, so a capped folder stays responsive; the cap is now applied
/// AFTER sorting (see `list_workspace_dir`) and reported to the UI.
const TREE_ENTRY_LIMIT: usize = 400;

/// List one workspace directory for the native explorer.
///
/// Previously this stopped reading after 400 entries in OS `read_dir` order and
/// only THEN sorted, so which entries disappeared from a large folder was
/// arbitrary. Sorting first makes the visible page deterministic (directories
/// first, then names). Per-entry read errors are counted instead of silently
/// dropped, and `truncated`/`limit`/`unreadable` let the UI state the truth
/// instead of implying the folder is complete.
fn list_workspace_dir(dir: &std::path::Path, rel_path: &str) -> Result<Value, String> {
    let mut listing: Vec<(String, bool, String)> = Vec::new();
    let mut unreadable = 0usize;
    for entry in
        std::fs::read_dir(dir).map_err(|error| format!("Could not read directory: {error}"))?
    {
        let entry = match entry {
            Ok(entry) => entry,
            Err(_) => {
                unreadable += 1;
                continue;
            }
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let child = if rel_path.is_empty() || rel_path == "." {
            name.clone()
        } else {
            format!("{}/{}", rel_path.trim_end_matches('/'), name)
        };
        if crate::sec::policy::is_sensitive_target(&child, &entry.path()) {
            continue;
        }
        // Fail closed for unknown types: only a confirmed directory is
        // expandable; anything else opens through the file-preview path.
        let is_dir = entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
        listing.push((name, is_dir, child));
    }
    listing.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    let truncated = listing.len() > TREE_ENTRY_LIMIT;
    listing.truncate(TREE_ENTRY_LIMIT);
    let entries: Vec<Value> = listing
        .into_iter()
        .map(|(name, dir, path)| json!({"name": name, "dir": dir, "path": path}))
        .collect();
    Ok(json!({
        "path": rel_path,
        "entries": entries,
        "truncated": truncated,
        "limit": TREE_ENTRY_LIMIT,
        "unreadable": unreadable,
    }))
}

#[tauri::command]
pub fn ui_tree(
    webview: Webview,
    slot: State<'_, WorkspaceSlot>,
    path: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let ws = ws_from(&slot)?;
    let dir = if path.is_empty() {
        ws.root().to_path_buf()
    } else {
        ws.resolve(&path).map_err(|e| e.to_string())?
    };
    if crate::sec::policy::is_sensitive_target(&path, &dir) {
        return Err("The file tree cannot enumerate a sensitive credential directory.".into());
    }
    list_workspace_dir(&dir, &path)
}

const FILE_PREVIEW_CAP_BYTES: usize = 30 * 1024;
const FILE_PREVIEW_LINE_LIMIT: usize = 300;
/// Manual edits from the native editor are text-only and bounded; larger
/// rewrites belong to the agent's chunked `write_file` tool.
const FILE_EDIT_MAX_BYTES: usize = 1024 * 1024;

/// Extensions the native viewer may read as text AND the editor may write.
/// One list keeps reading and writing in lock-step: anything the editor can
/// open it can save, and nothing else.
fn is_text_source_extension(extension: &str) -> bool {
    matches!(
        extension,
        "txt"
            | "md"
            | "markdown"
            | "json"
            | "toml"
            | "yaml"
            | "yml"
            | "xml"
            | "csv"
            | "log"
            | "rs"
            | "ts"
            | "tsx"
            | "js"
            | "jsx"
            | "html"
            | "css"
            | "scss"
            | "sh"
            | "py"
            | "go"
            | "java"
            | "c"
            | "h"
            | "cpp"
            | "sql"
            | "ps1"
            | "bat"
            | "ini"
            | "conf"
            | "vue"
            | "svelte"
            | "mdx"
            | "graphql"
            | "proto"
            | "lock"
            | "rb"
            | "php"
            | "cs"
            | "kt"
            | "kts"
            | "swift"
            | "lua"
            | "pl"
            | "r"
            | "tex"
            | "rst"
            | "properties"
            | "gradle"
            | "tf"
            | "tfvars"
            | "hcl"
            | "dart"
            | "scala"
            | "clj"
            | "ex"
            | "exs"
            | "erl"
            | "hs"
            | "sol"
            | "zig"
            | "asm"
            | "s"
            | "cfg"
            | "config"
            | "jsonc"
            | "json5"
            | "webmanifest"
            | "svg"
            | "mjs"
            | "cjs"
            | "mts"
            | "cts"
            | "htm"
    )
}

/// A rename changes only the final component. Separators, traversal, Windows
/// device syntax and control characters are rejected here; the destination is
/// then resolved through the same workspace confinement before any rename.
fn validate_new_file_name(new_name: &str) -> Result<String, String> {
    let name = new_name.trim();
    if name.is_empty() {
        return Err("Enter a file name.".into());
    }
    if name.chars().count() > 255 {
        return Err("The file name must be at most 255 characters.".into());
    }
    if name == "." || name == ".." {
        return Err("That is not a file name.".into());
    }
    if name
        .chars()
        .any(|c| c.is_control() || matches!(c, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*'))
    {
        return Err("The file name contains a character that is not allowed.".into());
    }
    if name.ends_with('.') || name.ends_with(' ') {
        return Err("A file name cannot end with a dot or a space.".into());
    }
    Ok(name.to_string())
}

fn rename_workspace_file(ws: &Workspace, rel_path: &str, new_name: &str) -> Result<Value, String> {
    let from = ws
        .resolve(rel_path)
        .map_err(|_| "Path is outside the selected workspace or invalid".to_string())?;
    let metadata = from
        .symlink_metadata()
        .map_err(|error| format!("Could not inspect file: {error}"))?;
    if metadata.file_type().is_symlink() {
        return Err("Renaming a symlink is not supported; select a regular file.".into());
    }
    if !metadata.is_file() {
        return Err("Only files can be renamed here.".into());
    }
    let display_from = ws.display(&from);
    // Both the typed alias and the resolved file: `from` is canonical here, so
    // a symlink that survived the confinement check cannot be used to rename
    // credential material under an ordinary-looking name.
    if crate::sec::policy::is_sensitive_target(&display_from, &from) {
        return Err("Sensitive credential files cannot be renamed from the file workspace.".into());
    }
    let name = validate_new_file_name(new_name)?;
    let parent = from
        .parent()
        .ok_or_else(|| "The file has no parent directory.".to_string())?;
    let target = parent.join(&name);
    let display_to = ws.display(&target);
    if crate::sec::policy::is_sensitive_rel(&display_to) {
        return Err("That name is reserved for sensitive credential files.".into());
    }
    // Re-resolve the destination so a symlinked/junction parent is checked by
    // the same confinement rule as every other file operation.
    let target = ws
        .resolve(&display_to)
        .map_err(|_| "The new name escapes the selected workspace.".to_string())?;
    if crate::sec::policy::is_sensitive_target(&display_to, &target) {
        return Err("That name is reserved for sensitive credential files.".into());
    }
    match target.symlink_metadata() {
        Ok(_) => return Err(format!("A file named {name} already exists here.")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(format!("Could not inspect the destination: {error}")),
    }
    std::fs::rename(&from, &target).map_err(|error| format!("Could not rename the file: {error}"))?;
    Ok(json!({
        "from": display_from,
        "path": ws.display(&target),
        "name": name,
    }))
}

#[tauri::command]
pub fn ui_file_rename(
    webview: Webview,
    slot: State<'_, WorkspaceSlot>,
    path: String,
    new_name: String,
) -> Result<Value, String> {
    guard(&webview)?;
    rename_workspace_file(&ws_from(&slot)?, &path, &new_name)
}

fn read_workspace_file_preview(
    ws: &Workspace,
    rel_path: &str,
    offset: usize,
) -> Result<Value, String> {
    let path = ws
        .resolve(rel_path)
        .map_err(|_| "Path is outside the selected workspace or invalid".to_string())?;
    let metadata =
        std::fs::metadata(&path).map_err(|error| format!("Could not inspect file: {error}"))?;
    if !metadata.is_file() {
        return Err("Select a file, not a directory or special file".into());
    }
    let extension = path
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("")
        .to_ascii_lowercase();
    // SEC-002: the preview is a renderer-facing read, so it applies the same
    // credential policy as the agent tools, and it runs BEFORE the type gate:
    // an alias resolving to `.env` has no extension, and naming the real
    // refusal is more useful than "unsupported type". Without this, a
    // compromised renderer could read `.env`-class files through the file
    // explorer and put them in an ordinary prompt, where no context consent
    // applies.
    if crate::sec::policy::is_sensitive_target(rel_path, &path) {
        return Err(format!(
            "Preview refuses credential material ({}); sensitive files are never shown to the UI or sent to a provider",
            ws.display(&path)
        ));
    }
    if !is_text_source_extension(extension.as_str()) {
        return Err(format!(
            "Preview supports text/source files; .{extension} is not a supported text type. Use Attach files for PDF/DOCX extraction."
        ));
    }
    // Binary sniff (first 8 KB), same rule and message the tool reader uses.
    if let Ok(mut file) = std::fs::File::open(&path) {
        let mut head = [0u8; 8192];
        let read = file.read(&mut head).unwrap_or(0);
        if head[..read].contains(&0) {
            return Err(format!(
                "read_file: '{}' looks binary (NUL bytes); refusing to dump",
                ws.display(&path)
            ));
        }
    }
    // Bounded, offset-aware page reader: the preview used to pay the tool
    // reader's from-the-start, one-byte-at-a-time scan on every page (12.4 s at
    // offset 1,000,000 on a 64 MB file — .tmp/diag-sync). See crate::preview.
    let page = crate::preview::read_page(
        &path,
        offset,
        FILE_PREVIEW_LINE_LIMIT,
        FILE_PREVIEW_CAP_BYTES,
    )
    .map_err(|error| format!("Could not read file: {error}"))?;
    Ok(json!({
        "path": ws.display(&path),
        "content": page.content,
        "offset": offset,
        "line_limit": FILE_PREVIEW_LINE_LIMIT,
        "size_bytes": metadata.len(),
        "has_more": page.has_more,
        "lines_read": page.lines_read,
        "start_line": offset + 1,
    }))
}

#[tauri::command]
pub fn ui_file_preview(
    webview: Webview,
    slot: State<'_, WorkspaceSlot>,
    path: String,
    offset: Option<usize>,
) -> Result<Value, String> {
    guard(&webview)?;
    read_workspace_file_preview(&ws_from(&slot)?, &path, offset.unwrap_or(0))
}

/// Exact on-disk text for the native editor.
///
/// The paged preview is lossy on purpose (it trims the trailing newline and
/// caps the page), so it must never be round-tripped back to disk. The editor
/// starts from this exact text, which makes "no changes" mean no changes and
/// keeps line endings intact on save.
fn read_workspace_file_text(ws: &Workspace, rel_path: &str) -> Result<Value, String> {
    let path = ws
        .resolve(rel_path)
        .map_err(|_| "Path is outside the selected workspace or invalid".to_string())?;
    let metadata =
        std::fs::metadata(&path).map_err(|error| format!("Could not inspect file: {error}"))?;
    if !metadata.is_file() {
        return Err("Select a file, not a directory or special file".into());
    }
    let extension = path
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("")
        .to_ascii_lowercase();
    // SEC-002: exact text is the read the editor saves back, so it is gated by
    // the same policy as the preview, ahead of the type gate. The editor is not
    // a bypass for reading credential material into the renderer.
    if crate::sec::policy::is_sensitive_target(rel_path, &path) {
        return Err(format!(
            "The editor refuses credential material ({}); sensitive files cannot be opened for editing",
            ws.display(&path)
        ));
    }
    if !is_text_source_extension(extension.as_str()) {
        return Err(format!(
            "The editor supports text/source files; .{extension} is not a supported text type."
        ));
    }
    if metadata.len() as usize > FILE_EDIT_MAX_BYTES {
        return Err(format!(
            "This file is larger than the {} KB editing limit. Read it in pages, or ask the agent to change it.",
            FILE_EDIT_MAX_BYTES / 1024
        ));
    }
    let bytes = std::fs::read(&path).map_err(|error| format!("Could not read file: {error}"))?;
    if bytes.iter().take(8 * 1024).any(|byte| *byte == 0) {
        return Err("This file is binary on disk; the editor only writes text.".into());
    }
    let content = String::from_utf8_lossy(&bytes).into_owned();
    Ok(json!({
        "path": ws.display(&path),
        "content": content,
        "bytes": metadata.len(),
    }))
}

#[tauri::command]
pub fn ui_file_text(
    webview: Webview,
    slot: State<'_, WorkspaceSlot>,
    path: String,
) -> Result<Value, String> {
    guard(&webview)?;
    read_workspace_file_text(&ws_from(&slot)?, &path)
}

/// Save an edit made in the native code view.
///
/// This is deliberately NOT a second filesystem permission system: the path
/// goes through the same `Workspace::resolve` confinement the agent tools use,
/// the same text-type allowlist as the viewer, and the UI shows the diff before
/// calling it. Only existing, text, complete files can be written here; new
/// files and large rewrites stay with the agent's approval-gated tools.
///
/// Checkpoint 4 (Phase 3P) — save integrity:
///   * optimistic concurrency: `expected_original` must byte-match the on-disk
///     file AT SAVE TIME. The frontend passes the exact baseline its reviewed
///     diff was computed against; if the file changed externally in the
///     meantime the save is refused and a `CONFLICT::` error is returned.
///   * the authoritative check and the replacement happen inside this single
///     backend operation: the baseline is rechecked immediately before the
///     atomic rename, as close to the replacement as std::fs permits (see the
///     TOCTOU note below).
///   * durability: the temp sibling is fully written and fsynced
///     (`File::sync_all`) BEFORE the rename, so a failed write cannot leave a
///     half-written destination; the original file is preserved on failure.
///     This is FILE-CONTENT synchronization only: it does not guarantee that
///     the directory entry (the rename) survives a sudden power loss — see the
///     durability note below.
///   * verification: after a successful replacement the file is read back and
///     the exact bytes are compared with the intended content; success is only
///     returned when that verification passes.
///   * temp-file safety: every operation creates its OWN temp sibling with a
///     per-operation unique name and `create_new` (exclusive create), so two
///     concurrent saves can never write into or delete each other's temp file,
///     and cleanup only ever removes the temp path this call created.
///
/// Baseline is mandatory (CP4 closeout): `expected_original` is not optional.
/// Every caller must supply the exact baseline its reviewed diff was computed
/// against — a baseline-free replacement would be an external-modification
/// bypass, so there is none.
///
/// Durability note (CP4 closeout, precise):
///   * ATOMIC REPLACEMENT: the destination is swapped as one rename; readers
///     see either the old file or the new file, never a partial file.
///   * FILE-CONTENT SYNCHRONIZATION: `sync_all()` on the temp file flushes its
///     data (and metadata) to the device before the swap, so the new bytes are
///     on stable storage before the old name stops pointing at the old file.
///   * DIRECTORY-ENTRY DURABILITY: NOT established. Making the rename itself
///     power-loss durable requires fsyncing the DIRECTORY, which std::fs cannot
///     do portably on Windows (no directory handle sync). After a sudden power
///     loss the rename may therefore be lost (the old file returns intact) even
///     though the new file's contents were synced. Neelima does not claim
///     guaranteed power-loss durability of the name swap.
///
/// TOCTOU note: without exclusive file locking (which would make Neelima hold
/// locks its workspace may share with agents/other editors), a file can change
/// between the last baseline recheck and the rename syscall. On Windows
/// `std::fs::rename` maps to `MoveFileExW(MOVEFILE_REPLACE_EXISTING)`, which
/// atomically replaces the destination, so no partial destination is possible;
/// the residual race window is only the instant between the pre-rename recheck
/// and that syscall. That race is NOT eliminated; it is bounded and documented.
/// The read-back verification after the rename is the honesty check for the
/// caller, not a lock.
const SAVE_CONFLICT_PREFIX: &str = "CONFLICT::";

/// Per-destination-path serialization for Neelima's OWN saves (CP4 final
/// concurrency verification).
///
/// The baseline recheck and the atomic replacement are separate syscalls: two
/// saves of the same file could both observe the same baseline and then both
/// replace the destination, so a save based on stale contents would succeed
/// silently. One mutex per CANONICAL destination path is held for the whole
/// read-baseline → replace → verify sequence, so a second save of the same file
/// waits and then sees the winner's bytes as its baseline (and conflicts).
///
/// This does NOT lock the file against external processes (no exclusive file
/// locking is taken), so the documented compare-to-rename race with outside
/// writers is unchanged.
///
/// The registry stores WEAK references, so it tracks LIVE saves instead of every
/// file ever saved. An entry is upgraded while it is alive; expired entries are
/// dropped on the next insertion while the registry mutex is held. The invariant
/// that prevents split locks: a save takes its `Arc` from this map BEFORE any
/// baseline work and keeps it until the function returns, so while any save is
/// in flight its `Weak` always upgrades to the same mutex. Expired entries can
/// only be removed when no operation holds that path's `Arc`.
static SAVE_PATH_LOCKS: OnceLock<Mutex<HashMap<PathBuf, Weak<Mutex<()>>>>> = OnceLock::new();

/// Keyed by the canonical destination identity, so different spellings or
/// symlinked paths to the same file serialize together. `Workspace::resolve`
/// still runs first: this can never expand what the workspace may write.
///
/// The registry guard is always released before the caller waits on the
/// per-path mutex; no lock is held across the actual save.
fn save_path_lock(path: &std::path::Path) -> Arc<Mutex<()>> {
    // AIQ-1 Track B: use dunce like Workspace::open so both spellings of the
    // same file map to the SAME lock identity — a std canonicalize would add
    // a \\?\ verbatim prefix the workspace identity never carries.
    let identity = dunce::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let registry = SAVE_PATH_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut entries = registry
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(live) = entries.get(&identity).and_then(Weak::upgrade) {
        // Same mutex as every other in-flight save of this path.
        return live;
    }
    // No live lock for this path. Reclaim every expired entry while still
    // holding the registry mutex; entries with a live `Arc` are kept, so a
    // concurrent save can never be moved onto a different mutex.
    entries.retain(|_, weak| weak.strong_count() > 0);
    let lock = Arc::new(Mutex::new(()));
    entries.insert(identity, Arc::downgrade(&lock));
    lock
}

#[cfg(test)]
fn save_lock_entry_is_live(path: &std::path::Path) -> Option<bool> {
    // Test twin of save_path_lock above — keep the dunce identity in sync.
    let identity = dunce::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let registry = SAVE_PATH_LOCKS.get()?;
    let entries = registry
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    entries.get(&identity).map(|weak| weak.strong_count() > 0)
}

// Test-only deterministic fault injection for the temp-write path (CP4
// closeout). Thread-local so parallel tests cannot influence each other; it is
// compiled out of production builds entirely.
//   0 = off
//   1 = fail BEFORE the temp file is created
//   2 = fail AFTER the temp file exists with partial bytes, so the cleanup path
//       has a real artifact to remove
#[cfg(test)]
thread_local! {
    static INJECT_TEMP_WRITE_FAILURE: std::cell::Cell<u8> = const { std::cell::Cell::new(0) };
}

fn write_workspace_file(
    ws: &Workspace,
    rel_path: &str,
    content: &str,
    expected_original: &str,
) -> Result<Value, String> {
    let path = ws
        .resolve(rel_path)
        .map_err(|_| "Path is outside the selected workspace or invalid".to_string())?;
    let metadata =
        std::fs::metadata(&path).map_err(|error| format!("Could not inspect file: {error}"))?;
    if !metadata.is_file() {
        return Err("Select a file, not a directory or special file".into());
    }
    let extension = path
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("")
        .to_ascii_lowercase();
    // SEC-002: the save path reads the on-disk baseline to build its diff, so
    // it is a read gate as well as a write gate, checked before the type gate.
    if crate::sec::policy::is_sensitive_target(rel_path, &path) {
        return Err(format!(
            "Saving refuses credential material ({}); sensitive files cannot be edited from the UI",
            ws.display(&path)
        ));
    }
    if !is_text_source_extension(extension.as_str()) {
        return Err(format!(
            "The editor saves text/source files only; .{extension} is not a supported text type."
        ));
    }
    if content.len() > FILE_EDIT_MAX_BYTES {
        return Err(format!(
            "Edits are limited to {} KB per save; split the change.",
            FILE_EDIT_MAX_BYTES / 1024
        ));
    }
    // Serialize Neelima's own saves of this destination for the whole
    // read-baseline → replace → verify sequence. A concurrent save of the same
    // file blocks here and, once this one completes, re-reads the WINNER's
    // bytes, so its stale baseline is refused instead of silently replacing
    // the first success. External writers are not serialized (see the
    // compare-to-rename note above). The guard is released on every return path.
    let destination_lock = save_path_lock(&path);
    let _save_guard = destination_lock
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let original = std::fs::read(&path).map_err(|error| format!("Could not read file: {error}"))?;
    // Refuse to rewrite a file that is binary on disk even if the name looks
    // like text: the editor would replace real bytes with its lossy view.
    if original.iter().take(8 * 1024).any(|byte| *byte == 0) {
        return Err("This file is binary on disk; the editor only writes text.".into());
    }
    if original == content.as_bytes() {
        return Err("No changes to save".into());
    }
    // Write to a sibling temp file, flush it to disk, and rename — a failed
    // write cannot leave a half-written source file behind. The pre-save
    // baseline recheck below happens against the file that is on disk RIGHT
    // NOW, immediately before the replacement.
    //
    // The temp name is UNIQUE PER OPERATION and created with `create_new`, so
    // two saves of the same file can never collide with (overwrite) or delete
    // each other's temp file; every cleanup below removes only `temp`.
    let file_name = path
        .file_name()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("edit");
    let temp = path.with_file_name(format!(
        ".{file_name}.{}.neelima-tmp",
        uuid::Uuid::new_v4().simple()
    ));
    let temp_write = || -> std::io::Result<()> {
        #[cfg(test)]
        if INJECT_TEMP_WRITE_FAILURE.with(|flag| flag.get()) == 1 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "injected temp-create failure (test)",
            ));
        }
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(content.as_bytes())?;
        // A mid-write fault: the temp file exists with partial content and must
        // be removed by the caller without ever touching the destination.
        #[cfg(test)]
        if INJECT_TEMP_WRITE_FAILURE.with(|flag| flag.get()) == 2 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::Other,
                "injected temp-write failure (test)",
            ));
        }
        // Durability: the temp file must hold the COMPLETE content before it
        // is allowed to replace the original. (File-content sync; see the
        // directory-entry durability note on this function.)
        file.sync_all()?;
        Ok(())
    };
    if let Err(error) = temp_write() {
        std::fs::remove_file(&temp).ok();
        return Err(format!("Could not write file: {error}"));
    }
    // The authoritative external-modification check: re-read the destination
    // AFTER the temp write and immediately BEFORE the rename. Compare with the
    // exact reviewed baseline (mandatory). A separate frontend check followed
    // by an unchecked write would be a TOCTOU toy; this check is in the
    // backend, one syscall away from the atomic replacement.
    let baseline: &[u8] = expected_original.as_bytes();
    let unchanged = std::fs::read(&path)
        .map(|current| current == baseline)
        .unwrap_or(false);
    if !unchanged {
        std::fs::remove_file(&temp).ok();
        return Err(format!(
            "{SAVE_CONFLICT_PREFIX}{} changed on disk since it was opened, so applying the review would silently overwrite external changes. Reload the file and review again against the latest contents.",
            ws.display(&path)
        ));
    }
    // Windows: std::fs::rename = MoveFileExW with MOVEFILE_REPLACE_EXISTING —
    // an atomic same-volume replacement. It fails (no replacement) when the
    // destination has the read-only attribute or is locked, so the original is
    // preserved in those failure cases. Unix: rename(2) atomically replaces.
    if let Err(error) = std::fs::rename(&temp, &path) {
        std::fs::remove_file(&temp).ok();
        return Err(format!("Could not replace file: {error}"));
    }
    // Read-back verification: success is reported only when the bytes now on
    // disk are exactly the intended content. On a mismatch (rename succeeded
    // but the replacement is not what we wrote — storage fault territory) the
    // previous contents are restored atomically from memory and the caller
    // receives an honest failure.
    let written_back =
        std::fs::read(&path).map_err(|error| format!("Could not verify the saved file: {error}"));
    let verification_failed = match &written_back {
        Ok(bytes) => bytes.as_slice() != content.as_bytes(),
        Err(_) => true,
    };
    if verification_failed {
        let restore = || -> std::io::Result<()> {
            let mut file = std::fs::File::create(&temp)?;
            file.write_all(original.as_slice())?;
            file.sync_all()?;
            std::fs::rename(&temp, &path)?;
            Ok(())
        };
        let restored = restore().is_ok();
        std::fs::remove_file(&temp).ok();
        let detail = match written_back {
            Ok(_) => "saved bytes differ from the reviewed content".to_string(),
            Err(error) => error,
        };
        return Err(format!(
            "The save did not verify against the disk ({detail}); {} — do not trust the file until re-opened.",
            if restored {
                "the previous contents were restored"
            } else {
                "the previous contents could NOT be restored"
            }
        ));
    }
    Ok(json!({
        "path": ws.display(&path),
        "bytes": content.len(),
        "lines": content.lines().count(),
    }))
}

#[tauri::command]
pub fn ui_file_save(
    webview: Webview,
    slot: State<'_, WorkspaceSlot>,
    path: String,
    content: String,
    // CP4 closeout: MANDATORY. This is the exact baseline the reviewed diff
    // was computed against. There is no baseline-free path: every existing-file
    // edit must prove it was reviewed against the current on-disk contents.
    expected_original: String,
) -> Result<Value, String> {
    guard(&webview)?;
    write_workspace_file(&ws_from(&slot)?, &path, &content, &expected_original)
}

#[tauri::command]
pub fn ui_settings_get(
    webview: Webview,
    settings: State<'_, SettingsStore>,
) -> Result<Settings, String> {
    guard(&webview)?;
    Ok(settings.get())
}

#[tauri::command]
pub fn ui_settings_set(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    next: Settings,
) -> Result<Settings, String> {
    guard(&webview)?;
    let previous = settings.get();
    let saved = match settings.set(next) {
        Ok(saved) => saved,
        Err(error) => {
            // BUG-0039 follow-up: a rejected save used to surface only in the
            // UI dialog while neelima.log stayed silent, so bug reports had
            // nothing to attach. Record every settings rejection here.
            let _ = crate::app_log::write(
                "settings",
                &format!("save rejected: {error}"),
            );
            return Err(error);
        }
    };
    if let Err(register_error) = crate::register_hotkey(&app, &saved.hotkey) {
        let settings_restore = settings.set(previous.clone()).err();
        let hotkey_restore = crate::register_hotkey(&app, &previous.hotkey).err();
        let mut error = format!("could not register emergency-stop hotkey: {register_error}");
        if let Some(restore_error) = settings_restore {
            error.push_str(&format!(
                "; could not restore previous settings: {restore_error}"
            ));
        }
        if let Some(restore_error) = hotkey_restore {
            error.push_str(&format!(
                "; could not restore previous hotkey: {restore_error}"
            ));
        }
        let _ = crate::app_log::write("settings", &format!("save rolled back: {error}"));
        return Err(error);
    }
    // Keep the log-expiry timer in step with the saved preference so the
    // change takes effect immediately (the timer also re-reads this value on
    // every hourly tick, but only after a successful save).
    crate::app_log::set_retention_days(saved.log_retention_days);
    Ok(saved)
}

// ---------------------------------------------------------------------------
// LOC-3 — translation engine commands
// ---------------------------------------------------------------------------

use crate::translation::{Backend, ManualTarget, TranslationSettings};

/// Resolve the configured local translation target: (runtime, base URL,
/// model). The explicit `translation.local_model` wins; otherwise the
/// provider's first configured model is used.
fn translation_local_target(
    settings: &Settings,
    ts: &TranslationSettings,
) -> Option<(String, String, String)> {
    let runtime = ts
        .local_provider
        .clone()
        .unwrap_or_else(|| "ollama".to_string());
    let cfg = match runtime.as_str() {
        "ollama" => settings.providers.ollama.as_ref()?,
        "lmstudio" => settings.providers.lmstudio.as_ref()?,
        _ => return None,
    };
    let model = ts
        .local_model
        .clone()
        .or_else(|| cfg.models.values().next().map(|m| m.slug.clone()))?;
    Some((runtime, cfg.url.clone(), model))
}

/// Resolve the configured cloud translation target: (provider config,
/// stored API key, model). The key is read here and never logged or echoed.
fn translation_cloud_target(
    app: &AppHandle,
    settings: &Settings,
    ts: &TranslationSettings,
) -> Result<Option<(ApiProviderCfg, String, String)>, String> {
    let Some(id) = ts.cloud_provider_id.clone() else {
        return Ok(None);
    };
    let Some(cfg) = settings
        .providers
        .api
        .iter()
        .find(|c| c.id == id)
        .cloned()
    else {
        return Ok(None);
    };
    let store = api_key_store(app)?;
    let identity = crate::api_providers::endpoint_identity(&cfg);
    let Some(key) = store.get(&id, &identity)? else {
        return Ok(None);
    };
    let model = ts
        .cloud_model
        .clone()
        .or_else(|| cfg.models.values().next().map(|m| m.slug.clone()))
        .ok_or("the selected cloud provider has no models configured")?;
    Ok(Some((cfg, key, model)))
}

/// LOC-3: translate one text through the configured routing. Content never
/// reaches the log; only counts, locale and backend names do. Cloud routing
/// without consent is refused by the engine (see translation.rs).
#[tauri::command]
pub async fn ui_translate(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    service: State<'_, crate::translation::TranslationService>,
    request_id: String,
    text: String,
    target_locale: String,
) -> Result<crate::translation::TranslationOutcome, String> {
    guard(&webview)?;
    if request_id.is_empty() || request_id.len() > 128 {
        return Err("invalid request id".into());
    }
    if text.len() > 64 * 1024 {
        return Err("translation text is limited to 64 KiB".into());
    }
    let snapshot = settings.get();
    let ts = snapshot.translation.clone();

    let local_target = translation_local_target(&snapshot, &ts);
    let local_ready = local_target.is_some();
    let cloud_target = translation_cloud_target(&app, &snapshot, &ts)?;
    let cloud_ready = cloud_target.is_some();

    // Manual routing resolves the concrete backend here; the engine enforces
    // the consent rule for manual cloud backends.
    let manual_backend = if ts.routing == crate::translation::TranslationRoutingMode::Manual {
        let raw = ts
            .manual_provider
            .as_deref()
            .ok_or("manual routing selected but no provider is set")?;
        let target = crate::translation::parse_manual_provider(raw)?;
        Some(match target {
            ManualTarget::LocalOllama => Backend::Local("ollama".to_string()),
            ManualTarget::LocalLmStudio => Backend::Local("lmstudio".to_string()),
            ManualTarget::Api(id) => {
                let configured = cloud_target
                    .as_ref()
                    .map(|(cfg, _, _)| cfg.id == id)
                    .unwrap_or(false);
                if !configured {
                    return Err(format!(
                        "manual provider 'api:{id}' is not configured or has no stored key"
                    ));
                }
                Backend::Cloud { provider_id: id }
            }
        })
    } else {
        None
    };

    // Part of the cache key: a configuration change invalidates results.
    let context = format!(
        "local={}:{}|cloud={}:{}|manual={}",
        ts.local_provider.as_deref().unwrap_or("-"),
        ts.local_model.as_deref().unwrap_or("-"),
        ts.cloud_provider_id.as_deref().unwrap_or("-"),
        ts.cloud_model.as_deref().unwrap_or("-"),
        ts.manual_provider.as_deref().unwrap_or("-"),
    );

    let system = crate::translation::translation_system_prompt(&target_locale);
    let client = reqwest::Client::new();
    let local_for_caller = local_target.clone();
    let cloud_for_caller = cloud_target.clone();

    service.register_job(&request_id);
    let caller = move |backend: Backend, segment: String| {
        let client = client.clone();
        let local = local_for_caller.clone();
        let cloud = cloud_for_caller.clone();
        let system = system.clone();
        async move {
            match backend {
                Backend::Local(runtime) => {
                    let (rt, base, model) = local
                        .as_ref()
                        .ok_or("no local translation provider is configured")?;
                    if *rt != runtime {
                        return Err("local runtime changed mid-request".into());
                    }
                    crate::translation::translate_via_local(
                        &client, &runtime, base, model, &system, &segment,
                    )
                    .await
                }
                Backend::Cloud { provider_id } => {
                    let (cfg, key, model) = cloud
                        .as_ref()
                        .ok_or("no cloud translation provider is configured")?;
                    if cfg.id != provider_id {
                        return Err("cloud provider changed mid-request".into());
                    }
                    let base = crate::api_providers::effective_base_url(cfg)?;
                    crate::translation::translate_via_cloud(
                        &client, &base, key, model, &system, &segment,
                    )
                    .await
                }
            }
        }
    };
    let result = {
        let req = crate::translation::TranslateRequest {
            request_id: &request_id,
            text: &text,
            target_locale: &target_locale,
            settings: &ts,
            context: &context,
            local_ready,
            cloud_ready,
            manual_backend,
        };
        service.translate(req, caller).await
    };
    service.finish_job(&request_id);
    match &result {
        Ok(outcome) => {
            let backend = if outcome.backend.is_empty() {
                "none"
            } else {
                &outcome.backend
            };
            let _ = crate::app_log::write(
                "translation",
                &format!(
                    "request {request_id}: {} chars -> {} via {backend} (cached {}, fallback {}, protected_only {})",
                    text.chars().count(),
                    target_locale,
                    outcome.cached,
                    outcome.fallback_used,
                    outcome.protected_only
                ),
            );
        }
        Err(err) => {
            let _ = crate::app_log::write(
                "translation",
                &format!("request {request_id}: failed ({err})"),
            );
        }
    }
    result
}

/// Cancel a running translation request. Returns false when the request is
/// unknown or already finished.
#[tauri::command]
pub fn ui_translate_cancel(
    webview: Webview,
    service: State<'_, crate::translation::TranslationService>,
    request_id: String,
) -> Result<bool, String> {
    guard(&webview)?;
    Ok(service.cancel(&request_id))
}

/// Drop every cached translation; returns how many entries were removed.
#[tauri::command]
pub fn ui_translation_cache_clear(
    webview: Webview,
    service: State<'_, crate::translation::TranslationService>,
) -> Result<usize, String> {
    guard(&webview)?;
    Ok(service.cache_clear())
}

/// Availability snapshot for the Settings → Translation section. Reports
/// configuration only (no network probe); the key is reported as a boolean,
/// never as a value. Reachability is checked at translate time and reported
/// through errors.
#[tauri::command]
pub fn ui_translation_probe(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
) -> Result<serde_json::Value, String> {
    guard(&webview)?;
    let snapshot = settings.get();
    let ts = snapshot.translation.clone();
    let local = translation_local_target(&snapshot, &ts).map(
        |(runtime, base, model)| {
            serde_json::json!({"runtime": runtime, "url": base, "model": model})
        },
    );
    let cloud = match translation_cloud_target(&app, &snapshot, &ts) {
        Ok(Some((cfg, _key, model))) => serde_json::json!({
            "provider_id": cfg.id,
            "model": model,
            "has_key": true
        }),
        Ok(None) => serde_json::Value::Null,
        Err(err) => serde_json::json!({"error": err}),
    };
    Ok(serde_json::json!({
        "routing": ts.routing.as_str(),
        "consent": ts.cloud_consent,
        "local": local,
        "cloud": cloud,
    }))
}

/// Persist the user's deliberate mode preference. This affects presentation
/// only; it neither authorizes nor changes any coding command/session.
#[tauri::command]
pub fn ui_mode_set_last(
    webview: Webview,
    settings: State<'_, SettingsStore>,
    mode: String,
) -> Result<crate::settings::AppMode, String> {
    guard(&webview)?;
    let mode = crate::settings::AppMode::parse(&mode)
        .ok_or_else(|| "unknown mode; expected coding or study".to_string())?;
    settings.set_last_mode(mode)?;
    Ok(mode)
}

/// Set the runtime-only mode authority used by backend authorization checks.
/// This is deliberately separate from `ui_mode_set_last`: the persisted
/// preference never seeds or changes this state, and this command never writes
/// settings.
#[tauri::command]
pub fn ui_mode_session_set(
    webview: Webview,
    app: AppHandle,
    session: State<'_, crate::session_mode::SessionModeState>,
    authoring: State<'_, Arc<skill_author::AuthoringSlot>>,
    mode: String,
) -> Result<crate::session_mode::SessionMode, String> {
    guard(&webview)?;
    let next = crate::session_mode::SessionMode::parse(&mode)
        .ok_or_else(|| "unknown session mode; expected none, coding or study".to_string())?;
    // The transition and the consent invalidation share the session-mode lock
    // with `ui_skill_author_start`'s check-and-reserve, so a web consent can
    // never be installed after this transition observed an empty slot.
    let (applied, invalidated) =
        skill_author::apply_session_mode(authoring.inner(), session.inner(), next);
    if let Some(request_id) = invalidated {
        skill_author::emit(
            &app,
            &request_id,
            "invalidated",
            json!({ "reason": "mode_changed" }),
        );
    }
    Ok(applied)
}

#[tauri::command]
pub fn ui_adapters_list(
    webview: Webview,
    adapters: State<'_, AdaptersState>,
) -> Result<Vec<Adapter>, String> {
    guard(&webview)?;
    Ok(adapters.list.lock().unwrap().clone())
}

#[tauri::command]
pub fn ui_adapters_open_folder(app: AppHandle, webview: Webview) -> Result<(), String> {
    guard(&webview)?;
    let dir =
        crate::adapters::adapters_dir(&app.path().app_config_dir().map_err(|e| e.to_string())?);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        crate::procspawn::hidden_std("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("could not open Explorer: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        crate::procspawn::hidden_std("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("could not open Finder: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        crate::procspawn::hidden_std("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("could not open file manager: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn ui_adapter_start_inspector(
    webview: Webview,
    app: AppHandle,
    state: State<'_, Arc<WebviewState>>,
    name: String,
    url: String,
) -> Result<(), String> {
    guard(&webview)?;
    let adapter = Adapter {
        id: "inspector-draft".into(),
        name: name.clone(),
        url: url.clone(),
        ..Adapter::default()
    };
    *state.inspector.lock().unwrap() = Some(InspectorSession {
        req_id: String::new(),
        kind: String::new(),
        selectors: Vec::new(),
        name,
        url,
    });
    let profile = "inspector";
    webprov::mount(&app, profile, &adapter, &state).await?;
    webprov::set_visible(&app, &state, true);
    Ok(())
}

#[tauri::command]
pub async fn ui_adapter_capture(
    webview: Webview,
    hub: State<'_, Arc<BridgeHub>>,
    state: State<'_, Arc<WebviewState>>,
    kind: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let app = webview.app_handle().clone();
    let wv = app
        .get_webview(webprov::PROVIDER_LABEL)
        .ok_or("inspector webview not open")?;
    let (req_id, _nonce, rx) = hub.begin();
    {
        let mut ins = state.inspector.lock().unwrap();
        if let Some(i) = ins.as_mut() {
            i.req_id = req_id.clone();
            i.kind = kind.clone();
        }
    }
    let js = format!(
        "window.__LB__ && window.__LB__.call('inspector_start', {:?}, {:?})",
        kind, req_id
    );
    wv.eval(js).map_err(|e| e.to_string())?;
    let v = crate::bridge::BridgeHub::wait(rx, 120_000).await?;
    let selector = v["value"]["selector"].as_str().unwrap_or("").to_string();
    if let Some(i) = state.inspector.lock().unwrap().as_mut() {
        i.selectors.push((kind.clone(), selector.clone()));
    }
    Ok(json!({"kind": kind, "selector": selector}))
}

/// Finishing the inspector unmounts the provider webview, which takes
/// `WebviewState::lifecycle` and tears down the WebView2 child. It is `async`
/// so Tauri runs it on the async runtime: a synchronous command executes on the
/// window thread, and `webprov::mount` holds that same lock while it waits for
/// the window thread to service `add_child`. A close racing a mount then
/// deadlocks the message loop and freezes the entire window.
#[tauri::command]
pub async fn ui_adapter_finish_inspector(
    webview: Webview,
    app: AppHandle,
    state: State<'_, Arc<WebviewState>>,
    adapters: State<'_, AdaptersState>,
) -> Result<Adapter, String> {
    guard(&webview)?;
    if *state.task_active.lock().unwrap() {
        return Err("cannot replace the provider webview while an agent task is active".into());
    }
    let ins = state
        .inspector
        .lock()
        .unwrap()
        .take()
        .ok_or("no inspector session")?;
    let ins_url = ins.url.clone();
    let selector = |kind: &str| -> String {
        ins.selectors
            .iter()
            .find(|(k, _)| k == kind)
            .map(|(_, v)| v.clone())
            .unwrap_or_default()
    };
    let adapter = Adapter {
        id: format!("user-{}", uuid::Uuid::new_v4().simple()),
        name: ins.name,
        url: ins_url.clone(),
        selectors: crate::adapters::Selectors {
            input: selector("input"),
            send_button: selector("send"),
            stop_button: None,
            messages: selector("assistant")
                .rsplit(' ')
                .next()
                .unwrap_or("main")
                .to_string(),
            new_chat: None,
            logged_in: None,
            logged_out: None,
            user_message: None,
        },
        input: crate::adapters::InputSpec::default(),
        quiet_ms: 2000,
        response_timeout_ms: 300_000,
        built_in: false,
        allowed_domain: crate::webprov::host_of(&ins_url),
        auth_domains: Vec::new(),
        login_url_patterns: Vec::new(),
    };
    let dir =
        crate::adapters::adapters_dir(&app.path().app_config_dir().map_err(|e| e.to_string())?);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{}.json", adapter.id));
    std::fs::write(
        &path,
        serde_json::to_vec_pretty(&adapter).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    // Hot reload happens via the watcher; also refresh immediately.
    if let Ok(list) = crate::adapters::load_all(&dir) {
        *adapters.list.lock().unwrap() = list;
    }
    webprov::unmount_if_any(&app, &state);
    Ok(adapter)
}

/// v1.6.0: re-run the parked provider send after the user cleared a consent
/// wall / CAPTCHA or re-authenticated an expired session. Fire-and-forget —
/// the runtime's own event contract reports the outcome.
#[tauri::command]
pub fn ui_provider_resume_verification(
    webview: Webview,
    app: AppHandle,
    state: State<'_, Arc<WebviewState>>,
) -> Result<(), String> {
    guard(&webview)?;
    webprov::resume_after_verification(&app, &state);
    Ok(())
}

#[tauri::command]
pub async fn ui_providers_login(
    webview: Webview,
    app: AppHandle,
    state: State<'_, Arc<WebviewState>>,
    adapters: State<'_, AdaptersState>,
    settings: State<'_, SettingsStore>,
    profile_id: String,
) -> Result<(), String> {
    guard(&webview)?;
    let profiles = settings.get().providers.web;
    let profile = profiles
        .iter()
        .find(|p| p.id == profile_id)
        .ok_or("profile not found")?;
    let adapter = adapters
        .list
        .lock()
        .unwrap()
        .iter()
        .find(|a| a.id == profile.adapter_id)
        .cloned()
        .ok_or("adapter missing for profile")?;
    webprov::mount(&app, &profile_id, &adapter, &state).await?;
    // The user explicitly opened provider sign-in, so reveal the isolated
    // authentication view. Agent sends only mount/use it while hidden.
    webprov::set_visible(&app, &state, true);
    Ok(())
}

/// `async` for the reason documented on `ui_adapter_finish_inspector`: this
/// command takes `lifecycle`, which `mount` holds across window-thread work.
#[tauri::command]
pub async fn ui_providers_close(
    webview: Webview,
    app: AppHandle,
    state: State<'_, Arc<WebviewState>>,
) -> Result<(), String> {
    guard(&webview)?;
    if *state.task_active.lock().unwrap() || state.probe_active.load(Ordering::Acquire) {
        return Err(
            "cannot close the provider webview while a task or READY check is active".into(),
        );
    }
    webprov::unmount_if_any(&app, &state);
    Ok(())
}

/// `async` for the same reason as `ui_providers_close`; it also deletes the
/// profile directory, which must never run on the window thread.
#[tauri::command]
pub async fn ui_provider_clear_session(
    webview: Webview,
    app: AppHandle,
    state: State<'_, Arc<WebviewState>>,
    settings: State<'_, SettingsStore>,
    profile_id: String,
) -> Result<(), String> {
    guard(&webview)?;
    if !settings
        .get()
        .providers
        .web
        .iter()
        .any(|profile| profile.id == profile_id)
    {
        return Err("provider profile not found".into());
    }
    webprov::clear_profile_session(&app, &state, &profile_id).await
}

/// Step 2 (I): metadata-only snapshot of recent request lifecycles across ALL
/// providers (browser web chats, local runtimes, manual relay): request ID,
/// provider, task/conversation identity, state, timing and coarse error
/// category. There is no field in here that can hold prompt or reply text.
#[tauri::command]
pub fn ui_request_log(
    webview: Webview,
    registry: State<'_, Arc<crate::request::RequestRegistry>>,
) -> Result<Value, String> {
    guard(&webview)?;
    Ok(Value::Array(registry.snapshot()))
}

/// A11: diagnostics for the "can't reach the page" flow in ProviderPane.
#[tauri::command]
pub async fn ui_provider_diagnose(
    webview: Webview,
    app: AppHandle,
    hub: State<'_, Arc<BridgeHub>>,
    state: State<'_, Arc<WebviewState>>,
    adapters: State<'_, AdaptersState>,
    settings: State<'_, SettingsStore>,
) -> Result<Value, String> {
    guard(&webview)?;
    let mounted = {
        let m = state.mounted.lock().unwrap();
        m.as_ref()
            .map(|p| (p.profile_id.clone(), p.adapter_id.clone()))
    };
    if mounted.is_none() {
        return Ok(json!({"mounted": false}));
    }
    let (profile_id, adapter_id) = mounted.unwrap();
    let adapter = adapters
        .list
        .lock()
        .unwrap()
        .iter()
        .find(|a| a.id == adapter_id)
        .cloned();

    // Don't turn a page-load race into two long, silent RPC timeouts. A real
    // connection test requires the injected runtime to have announced ready.
    if !state.page_ready.load(std::sync::atomic::Ordering::Acquire) {
        return Ok(json!({
            "mounted": true,
            "connected": false,
            "status": "loading",
            "message": "The provider page has not finished loading yet. Keep the sign-in window open and test again in a moment.",
            "login_state": "loading",
            "reason": "provider runtime has not reported ready",
            "input_found": false,
            "send_button_found": false,
            "messages_found": false,
        }));
    }

    // Ping the page: a bridge ping alone does NOT mean chat is usable.
    *state.last_bridge_error.lock().unwrap() = None;
    let started = std::time::Instant::now();
    let (req_id, nonce, rx) = hub.begin();
    let ping = {
        let wv = app.get_webview(webprov::PROVIDER_LABEL);
        match wv {
            Some(wv) => {
                let js = format!(
                    "window.__LB__ && window.__LB__.call('ping', null, {:?}, {:?})",
                    req_id, nonce
                );
                match wv.eval(js) {
                    Ok(()) => match crate::bridge::BridgeHub::wait(rx, 8_000).await {
                        Ok(reply)
                            if reply["ok"] == true
                                && reply["value"]
                                    .as_str()
                                    .is_some_and(|value| value.starts_with("pong:")) =>
                        {
                            Some(started.elapsed().as_millis() as u64)
                        }
                        Ok(reply) => {
                            let error = reply["error"]
                                .as_str()
                                .unwrap_or("provider bridge returned an invalid ping response")
                                .to_string();
                            *state.last_bridge_error.lock().unwrap() = Some(error);
                            None
                        }
                        Err(e) => {
                            hub.cancel(&req_id);
                            *state.last_bridge_error.lock().unwrap() = Some(format!("ping: {e}"));
                            None
                        }
                    },
                    Err(e) => {
                        hub.cancel(&req_id);
                        *state.last_bridge_error.lock().unwrap() = Some(format!("ping eval: {e}"));
                        None
                    }
                }
            }
            None => {
                hub.cancel(&req_id);
                None
            }
        }
    };

    if ping.is_none() {
        let reason = state
            .last_bridge_error
            .lock()
            .unwrap()
            .clone()
            .unwrap_or_else(|| "provider page did not answer the bridge ping".into());
        return Ok(json!({
            "mounted": true,
            "connected": false,
            "status": "unreachable",
            "message": format!("Neelima cannot reach the provider page: {reason}. Reopen the sign-in window and try again."),
            "login_state": "unknown",
            "reason": reason,
            "ping_ms": null,
            "input_found": null,
            "send_button_found": null,
            "messages_found": null,
        }));
    }

    // Deep info from the page (selectors state).
    let (req_id2, nonce2, rx2) = hub.begin();
    let mut input_found = None;
    let mut send_found = None;
    let mut messages_found = None;
    let mut page_login = None;
    let mut page_reason = None;
    let mut page_info_error = None;
    let mut page_info_vis: Option<String> = None;
    let mut page_info_watch: Option<Value> = None;
    let mut page_info_turns: Option<Value> = None;
    let mut page_info_last_len: Option<u64> = None;
    let mut page_info_ms_since_send: Option<u64> = None;
    let mut page_info_layout: Option<String> = None;
    let mut page_info_dom: Option<Value> = None;
    let mut matched_markers: Vec<String> = Vec::new();
    if let Some(wv) = app.get_webview(webprov::PROVIDER_LABEL) {
        let js = format!(
            "window.__LB__ && window.__LB__.call('page_info', null, {:?}, {:?})",
            req_id2, nonce2
        );
        if let Err(e) = wv.eval(js) {
            hub.cancel(&req_id2);
            page_info_error = Some(format!("page_info eval: {e}"));
        } else {
            match crate::bridge::BridgeHub::wait(rx2, 8_000).await {
                Ok(v) if v["ok"] == true => {
                    input_found = v["value"]["input_found"].as_bool();
                    send_found = v["value"]["send_button_found"].as_bool();
                    messages_found = v["value"]["messages_found"].as_bool();
                    page_login = v["value"]["login"]["state"].as_str().map(str::to_owned);
                    page_reason = v["value"]["login"]["reason"].as_str().map(str::to_owned);
                    page_info_vis = v["value"]["visibility_state"].as_str().map(str::to_owned);
                    page_info_watch = Some(v["value"]["watch"].clone());
                    page_info_turns = Some(v["value"]["turns"].clone());
                    page_info_last_len = v["value"]["last_assistant_len"].as_u64();
                    page_info_ms_since_send = v["value"]["ms_since_send"].as_u64();
                    page_info_layout = v["value"]["reply_layout"].as_str().map(str::to_owned);
                    page_info_dom = Some(v["value"]["reply_dom"].clone());
                    matched_markers = v["value"]["markers"]
                        .as_object()
                        .map(|m| {
                            m.iter()
                                .filter(|(_, v)| {
                                    v.as_bool() == Some(true) || v.as_u64().unwrap_or(0) > 0
                                })
                                .map(|(k, _)| k.clone())
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default();
                }
                Ok(v) => {
                    hub.cancel(&req_id2);
                    page_info_error = Some(
                        v["error"]
                            .as_str()
                            .unwrap_or("provider bridge returned an invalid page-info response")
                            .to_string(),
                    );
                }
                Err(e) => {
                    hub.cancel(&req_id2);
                    page_info_error = Some(format!("page_info: {e}"));
                }
            }
        }
    } else {
        hub.cancel(&req_id2);
        page_info_error = Some("provider webview disappeared during the test".into());
    }
    let (login, url, reason): (String, String, String) = match &*state.login.lock().unwrap() {
        crate::webprov::LoginState::LoggedIn { url } => {
            ("logged_in".into(), url.clone(), String::new())
        }
        crate::webprov::LoginState::LoggedOut { url } => {
            ("logged_out".into(), url.clone(), String::new())
        }
        crate::webprov::LoginState::Unknown { reason, url } => {
            ("unknown".into(), url.clone(), reason.clone())
        }
        crate::webprov::LoginState::Loading { reason, url } => {
            ("loading".into(), url.clone(), reason.clone())
        }
        crate::webprov::LoginState::Challenge { reason, url } => {
            ("challenge".into(), url.clone(), reason.clone())
        }
    };
    // Prefer page_info's fresh posture; the pushed state can lag during SPA
    // transitions. A ping plus a visible editable composer is the connection
    // criterion. We intentionally don't require a Send button on an empty chat.
    let effective_login = page_login.as_deref().unwrap_or(&login);
    let (status, message, connected): (&str, String, bool) = if let Some(error) =
        page_info_error.as_deref()
    {
        ("unreachable", format!("Neelima reached the provider bridge but could not inspect chat readiness: {error}. Reopen the sign-in window and try again."), false)
    } else if input_found == Some(true) && effective_login == "logged_in" {
        (
            "ready",
            "Connection works. Neelima reached the provider chat and found its message composer."
                .into(),
            true,
        )
    } else if effective_login == "logged_out" {
        ("sign_in_required", "The provider page is reachable, but you need to sign in there before Neelima can use chat.".into(), false)
    } else if effective_login == "challenge" {
        ("verification_required", "The provider requires verification. Complete it in the sign-in window, then test again.".into(), false)
    } else if input_found == Some(false) {
        ("composer_missing", "The provider page is reachable, but its chat composer was not found. Refresh the sign-in window; if this persists, the website adapter may need an update. No prompt was sent.".into(), false)
    } else if input_found == Some(true) {
        // Composer exists but authentication could not be confirmed either way.
        // Surface the page's own reason (e.g. "no authenticated account marker
        // was detected") so the user knows the session is unverified, not ready.
        (
            "unknown",
            format!(
                "The provider page shows a message composer, but Neelima could not confirm a signed-in session. {}. If chat does not work, reopen the sign-in window, complete sign-in there, then test again.",
                page_reason.as_deref().unwrap_or("the page did not report why")
            ),
            false,
        )
    } else {
        ("unknown", "The provider page answered, but Neelima could not confirm a usable signed-in chat. Reopen the sign-in window and test again.".into(), false)
    };
    let report = json!({
        "mounted": true,
        "connected": connected,
        "status": status,
        "message": message,
        "profile": profile_id,
        "adapter": adapter_id,
        "adapter_name": adapter.as_ref().map(|a| a.name.clone()).unwrap_or_default(),
        "url": url,
        "auth_domains": adapter.as_ref().map(|a| a.auth_domains.clone()).unwrap_or_default(),
        "login_url_patterns": adapter.as_ref().map(|a| a.login_url_patterns.clone()).unwrap_or_default(),
        "ping_ms": ping,
        "login_state": effective_login,
        "reason": page_info_error.or(page_reason).unwrap_or(reason),
        "input_found": input_found,
        "send_button_found": send_found,
        "messages_found": messages_found,
        "visibility_state": page_info_vis,
        "watch": page_info_watch,
        "turns": page_info_turns,
        "last_assistant_len": page_info_last_len,
        "ms_since_send": page_info_ms_since_send,
        "reply_layout": page_info_layout,
        "reply_dom": page_info_dom,
        "matched_markers": matched_markers,
        "last_bridge_error": *state.last_bridge_error.lock().unwrap(),
        "bridge_log_path": hub.log_path().map(|p| p.display().to_string()),
        "bridge_log_write_error": hub.log_write_error(),
        "bridge_log": hub.events().iter().rev().take(30).rev().cloned().collect::<Vec<_>>(),
        "settings_sample": {
            "adapter_domains": adapter.as_ref().map(|a| a.allowed_domain.clone()).unwrap_or_default(),
            "profile": settings.get().providers.web.iter().find(|p| p.id == profile_id).map(|p| p.name.clone()).unwrap_or_default(),
        },
    });
    log_provider_diagnostic(&report);
    Ok(report)
}

/// Persist sanitized connection diagnostics to the app log (item 6): metadata
/// only — counts, states, timings. Never page text, prompts, or tool args.
pub fn log_provider_diagnostic(report: &Value) {
    let summary = format!(
        "status={} login={} input={} send={} vis={} layout={} watch_target={:?} watch_callbacks={} users={} assistants={} ms_since_send={:?}",
        report["status"].as_str().unwrap_or("?"),
        report["login_state"].as_str().unwrap_or("?"),
        report["input_found"].as_bool().unwrap_or(false),
        report["send_button_found"].as_bool().unwrap_or(false),
        report["visibility_state"].as_str().unwrap_or("?"),
        report["reply_layout"].as_str().unwrap_or("?"),
        report["watch"]["attached_target"].as_str(),
        report["watch"]["callbacks"].as_u64().unwrap_or(0),
        report["turns"]["users"].as_u64().unwrap_or(0),
        report["turns"]["assistants"].as_u64().unwrap_or(0),
        report["ms_since_send"].as_u64(),
    );
    let _ = crate::app_log::write("provider-diagnose", &summary);
}

/// "Capture current reply" (item 7): one-shot read of the provider page's
/// current reply candidate; delivers it into the reply pipeline if present.
#[tauri::command]
pub async fn ui_capture_reply(
    webview: Webview,
    app: AppHandle,
    hub: State<'_, Arc<BridgeHub>>,
    state: State<'_, Arc<WebviewState>>,
) -> Result<Value, String> {
    guard(&webview)?;
    if !state.page_ready.load(std::sync::atomic::Ordering::Acquire) {
        return Ok(json!({"delivered": false, "reason": "provider page is not ready"}));
    }
    let baseline = state
        .response_baseline
        .load(std::sync::atomic::Ordering::Acquire);
    match crate::webprov::capture_reply_detail(&app, &hub, 8_000).await {
        Ok(Some(detail)) => {
            let text = detail["text"].as_str().unwrap_or("").trim().to_string();
            if detail["has_reply"].as_bool() != Some(true) || text.is_empty() {
                // Persist the structural outline (tags/attribute names/lengths
                // only) so an unrecognised live layout can be fixed from the
                // log instead of another round of selector guessing.
                let outline = serde_json::to_string(&detail["dom"]).unwrap_or_default();
                let _ = crate::app_log::write(
                    "capture-miss",
                    &format!("{} | dom={}", capture_reason(&detail), outline),
                );
                return Ok(json!({
                    "delivered": false,
                    "reason": capture_reason(&detail),
                    "dom": detail["dom"].clone()
                }));
            }
            {
                let mut last = state.last_message.lock().unwrap();
                let seq = last.0.max(baseline) + 1;
                *last = (seq, text.clone());
            }
            state.message_notify.notify_one();
            let _ = app.emit(
                "evt",
                json!({"kind": "assistant-captured", "at_ms": 0, "len": text.len()}),
            );
            Ok(json!({"delivered": true, "len": text.len()}))
        }
        Ok(None) => Ok(json!(
            {"delivered": false, "reason": "the provider page did not answer the capture request — open the provider window and check that the conversation is still open"}
        )),
        Err(e) => Ok(json!({"delivered": false, "reason": e})),
    }
}

/// Why the last capture produced no reply. METADATA ONLY (layout family, turn
/// counts, streaming state) — never page text — so a live "the answer is right
/// there" failure is diagnosable instead of a bare "no reply yet".
fn capture_reason(detail: &Value) -> String {
    let layout = detail["layout"].as_str().unwrap_or("unknown");
    let assistants = detail["assistant_count"].as_u64().unwrap_or(0);
    let users = detail["user_count"].as_u64().unwrap_or(0);
    let streaming = detail["stop_visible"].as_bool() == Some(true);
    let hint = if layout == "none" {
        "; the provider page layout was not recognised at all — this is a markup change, not a missing reply"
    } else if assistants == 0 {
        "; no assistant turn was found in the page DOM"
    } else if streaming {
        "; the provider is still generating"
    } else {
        "; the assistant turn was found but carried no text"
    };
    // Compact structural evidence (tag/attribute NAMES only, never page text):
    // this is what makes the next report actionable instead of another guess.
    let shape = dom_shape(detail);
    format!(
        "no complete reply is visible on the provider page yet (layout: {layout}, assistant turns: {assistants}, user turns: {users}){hint}{shape}"
    )
}

/// ` — newest block: div.markdown.prose (len 0); ancestors: main > div.flex`
fn dom_shape(detail: &Value) -> String {
    let block = detail["dom"]["blocks"]
        .as_array()
        .and_then(|b| b.last())
        .cloned()
        .unwrap_or(Value::Null);
    if block.is_null() {
        return String::new();
    }
    let tag = block["tag"].as_str().unwrap_or("?");
    let len = block["text_len"].as_u64().unwrap_or(0);
    let mut label = tag.to_string();
    if let Some(attrs) = block["attrs"].as_array() {
        for attr in attrs {
            let attr = attr.as_str().unwrap_or("");
            // Keep only the class hint: identifiers can carry account or chat
            // names, so data-* values stay in the log, not the chat card.
            if let Some(classes) = attr.strip_prefix("class=") {
                label.push('.');
                label.push_str(classes);
                break;
            }
        }
    }
    let chain = detail["dom"]["chain"]
        .as_array()
        .map(|levels| {
            levels
                .iter()
                .take(4)
                .map(|l| l["tag"].as_str().unwrap_or("?"))
                .collect::<Vec<_>>()
                .join(" > ")
        })
        .unwrap_or_default();
    if chain.is_empty() {
        format!(" — newest block: {label} (len {len})")
    } else {
        format!(" — newest block: {label} (len {len}); ancestors: {chain}")
    }
}

/// Clears the probe ownership flags even when the probe returns early or fails.
/// Session cleanup is restored explicitly after the probe body, while
/// `probe_active` still keeps task starts and Close out.
struct ProbeActiveGuard<'a>(&'a WebviewState);

impl Drop for ProbeActiveGuard<'_> {
    fn drop(&mut self) {
        // This guard is created only after the probe has exclusive ownership,
        // so clearing the shared task flag here is safe on every early return.
        *self.0.task_active.lock().unwrap() = false;
        self.0.probe_active.store(false, Ordering::Release);
    }
}

/// The harmless prompt used by the one-click READY check (Phase I).
pub const PROVIDER_READY_PROMPT: &str =
    "For this connectivity check, reply with exactly READY. Do not use tools.";

/// One-click connectivity check for a browser provider: sends the harmless
/// READY prompt through the REAL send/watch pipeline and returns the captured
/// reply, so live verification is evidence from the app instead of a guess.
/// It does not start an agent task, touch the workspace, or resend on failure.
#[tauri::command]
pub async fn ui_provider_probe(
    webview: Webview,
    app: AppHandle,
    provider_id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    // Resolve managed state here instead of taking nine command arguments.
    let active: State<'_, ActiveAgent> = app.state();
    let settings: State<'_, SettingsStore> = app.state();
    let adapters: State<'_, AdaptersState> = app.state();
    let state: State<'_, Arc<WebviewState>> = app.state();
    let hub: State<'_, Arc<BridgeHub>> = app.state();
    let relay: State<'_, Arc<crate::providers::RelaySlot>> = app.state();
    // Take the same active-task lock the task-start commands use. Checking the
    // probe flag while holding it means a task cannot slip in between the two.
    {
        let active_guard = active.0.lock().unwrap();
        if active_guard.is_some() {
            return Err("a task is running — stop it before running the READY check".into());
        }
        if state
            .probe_active
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return Err("a READY check is already running".into());
        }
    }
    let _probe_guard = ProbeActiveGuard(state.inner());
    // Claim the provider lifecycle before any fallible setup. Close and task
    // start both consult this flag, so neither can slip into the probe window.
    *state.task_active.lock().unwrap() = true;
    // Everything fallible stays inside this block so the cleanup below runs on
    // every outcome: early rejection, build failure, send failure and success.
    let mut probe_session = None;
    let result: Result<Value, String> = async {
        if !provider_id.starts_with("web:") {
            return Err("the READY check is available for browser providers only".into());
        }
        let settings = settings.get();
        let mut provider = build_provider(
            &app,
            &settings,
            &adapters,
            state.inner(),
            hub.inner(),
            relay.inner(),
            &provider_id,
            "coding",
        )?;
        let Provider::Web(w) = &mut provider else {
            return Err("the READY check is available for browser providers only".into());
        };
        // Bound the probe: a silent page must not hold the check for the full
        // provider deadline (default 7 minutes).
        w.adapter.response_timeout_ms = w.adapter.response_timeout_ms.min(90_000);
        // The provider webview is kept alive by the task flag claimed above.
        let started = std::time::Instant::now();
        // Phase B: this path owns a `WebProvider` directly, so it reviews the
        // fixed probe text itself. `Reviewed` cannot be built any other way.
        let reviewed = crate::outbound::authorize(
            crate::outbound::SendKind::Control,
            PROVIDER_READY_PROMPT,
        )
        .map_err(|e| format!("outbound policy: {e}"))?;
        let sent = w
            .send(
                "neelima-ready-check",
                "neelima-ready-check",
                &reviewed.text,
                false,
            )
            .await
            .map_err(|e| e.message());
        // Capture the session even when the send failed after mounting.
        probe_session = w.session;
        let outcome = match sent {
            Ok(()) => w.wait_reply(Arc::new(tokio::sync::Notify::new())).await,
            Err(error) => Err(error),
        };
        match outcome {
            Ok(reply) => {
                let request_id = w.state.active_request.lock().unwrap().clone();
                Ok(json!({
                    "ok": true,
                    "ready": reply.trim().eq_ignore_ascii_case("READY"),
                    "reply": reply,
                    "elapsed_ms": started.elapsed().as_millis() as u64,
                    "request_id": request_id,
                }))
            }
            Err(e) => Err(e),
        }
    }
    .await;
    // Restore the hidden-provider idle sweep while the probe still owns the
    // window, so neither a task start nor Close can slip in between. A probe
    // that mounted a hidden provider suppressed the hide-path timer; one that
    // failed before mounting must not strand a provider that was already
    // mounted. Using the probe's own session when it had one keeps late
    // cleanup harmless: the generation check skips a Close or replacement.
    *state.task_active.lock().unwrap() = false;
    if let Some(session) = webprov::probe_cleanup_session(
        probe_session,
        webprov::current_session_generation(state.inner()),
    ) {
        webprov::schedule_hidden_idle_cleanup(&app, state.inner().as_ref(), session);
    }
    result
}

#[tauri::command]
pub fn ui_providers_list(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    adapters: State<'_, AdaptersState>,
) -> Result<Value, String> {
    guard(&webview)?;
    let s = settings.get();
    let list = adapters.list.lock().unwrap().clone();
    let (api_views, storage_error) = api_provider_views(&app, &s);
    Ok(json!({
        "web": s.providers.web,
        "ollama": s.providers.ollama,
        "lmstudio": s.providers.lmstudio,
        "api": api_views,
        "api_default": s.providers.api_default,
        "api_storage_error": storage_error,
        "adapters": list,
    }))
}

/// Hosted API providers. The list is redacted (`has_key`, never the key); the
/// catalog is static and the default is the id the composer should preselect.
#[tauri::command]
pub fn ui_api_providers_list(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
) -> Result<Value, String> {
    guard(&webview)?;
    let s = settings.get();
    let (providers, storage_error) = api_provider_views(&app, &s);
    Ok(json!({
        "providers": providers,
        "catalog": crate::api_providers::CATALOG,
        "default": s.providers.api_default,
        "storage_error": storage_error,
    }))
}

/// Add or update a hosted API provider. A non-empty `api_key` is encrypted with
/// Windows DPAPI and never returned; changing the kind/host clears the old key
/// unless a new one is supplied, so a credential can never follow an endpoint
/// it was not issued for.
#[tauri::command]
pub fn ui_api_provider_save(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    mut config: ApiProviderCfg,
    api_key: Option<String>,
) -> Result<Value, String> {
    guard(&webview)?;
    if config.id.trim().is_empty() {
        config.id = format!("a{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
    }
    let config = crate::api_providers::validate_config(config)?;
    let identity = crate::api_providers::endpoint_identity(&config);
    let current = settings.get();
    let existing = current
        .providers
        .api
        .iter()
        .find(|p| p.id == config.id)
        .cloned();
    if existing.is_none() && current.providers.api.len() >= crate::api_providers::MAX_API_PROVIDERS
    {
        return Err(format!(
            "at most {} API providers can be configured",
            crate::api_providers::MAX_API_PROVIDERS
        ));
    }
    let endpoint_changed = existing
        .as_ref()
        .map(|old| {
            crate::api_providers::endpoint_identity(old)
                != crate::api_providers::endpoint_identity(&config)
        })
        .unwrap_or(false);
    let store = api_key_store(&app)?;
    let mut key_set = false;
    if let Some(key) = api_key.as_deref() {
        if !key.trim().is_empty() {
            let key = crate::api_providers::validate_api_key(key)?;
            store.set(&config.id, &key, &identity)?;
            key_set = true;
        }
    }
    let mut key_cleared = false;
    if endpoint_changed && !key_set {
        store.remove(&config.id)?;
        key_cleared = true;
    }
    let replaced = existing.is_some();
    settings.patch(|st| {
        if replaced {
            if let Some(slot) = st.providers.api.iter_mut().find(|p| p.id == config.id) {
                *slot = config.clone();
            }
        } else {
            st.providers.api.push(config.clone());
        }
    })?;
    let has_key = store.has(&config.id, &identity).unwrap_or(false);
    Ok(json!({
        "provider": crate::api_providers::redacted(&config, has_key),
        "key_set": key_set,
        "key_cleared": key_cleared,
    }))
}

#[tauri::command]
pub async fn ui_api_provider_validate(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let cfg = settings
        .get()
        .providers
        .api
        .into_iter()
        .find(|p| p.id == id)
        .ok_or("API provider not found")?;
    let identity = crate::api_providers::endpoint_identity(&cfg);
    let key = api_key_store(&app)?
        .get(&id, &identity)?
        .ok_or("no API key is saved for this provider")?;
    let probe = crate::api_providers::probe_models(&cfg, &key).await;
    serde_json::to_value(probe).map_err(|e| e.to_string())
}

/// Test a key against a provider that has not been saved yet.
///
/// The key is used for this single probe and never written to the credential
/// store: "Test connection" must not leave a credential behind for an endpoint
/// the user then abandons. The config is validated with the same rules `save`
/// applies, so a UI that tests successfully does not get a save failure next.
#[tauri::command]
pub async fn ui_api_provider_test(
    webview: Webview,
    mut config: ApiProviderCfg,
    api_key: String,
) -> Result<Value, String> {
    guard(&webview)?;
    if config.id.trim().is_empty() {
        config.id = format!("t{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
    }
    if config.name.trim().is_empty() {
        config.name = "Connection test".into();
    }
    let config = crate::api_providers::validate_config(config)?;
    let key = crate::api_providers::validate_api_key(&api_key)?;
    let probe = crate::api_providers::probe_models(&config, &key).await;
    serde_json::to_value(probe).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ui_api_provider_models(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    id: String,
) -> Result<Vec<String>, String> {
    guard(&webview)?;
    let cfg = settings
        .get()
        .providers
        .api
        .into_iter()
        .find(|p| p.id == id)
        .ok_or("API provider not found")?;
    let identity = crate::api_providers::endpoint_identity(&cfg);
    let key = api_key_store(&app)?
        .get(&id, &identity)?
        .ok_or("no API key is saved for this provider")?;
    let probe = crate::api_providers::probe_models(&cfg, &key).await;
    if probe.status != "connected" {
        return Err(probe.message);
    }
    Ok(probe.models)
}

#[tauri::command]
pub fn ui_api_provider_set_default(
    webview: Webview,
    settings: State<'_, SettingsStore>,
    id: Option<String>,
) -> Result<Value, String> {
    guard(&webview)?;
    if let Some(id) = id.as_deref() {
        if !settings.get().providers.api.iter().any(|p| p.id == id) {
            return Err("API provider not found".into());
        }
    }
    settings.patch(|st| st.providers.api_default = id.clone())?;
    Ok(json!({"default": id}))
}

#[tauri::command]
pub fn ui_api_provider_remove(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    if !settings.get().providers.api.iter().any(|p| p.id == id) {
        return Err("API provider not found".into());
    }
    settings.patch(|st| {
        st.providers.api.retain(|p| p.id != id);
        if st.providers.api_default.as_deref() == Some(id.as_str()) {
            st.providers.api_default = None;
        }
    })?;
    let key_removed = api_key_store(&app)?.remove(&id).is_ok();
    Ok(json!({"removed": id, "key_removed": key_removed}))
}

fn model_catalogue_store(app: &AppHandle) -> Result<crate::api_providers::ModelCatalogueStore, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(crate::api_providers::ModelCatalogueStore::new(&dir))
}

/// Static provider options plus the on-disk discovered-model cache. The picker
/// uses this to show what can be configured and which models were last seen,
/// with freshness stamps so a stale cache is never mistaken for current.
#[tauri::command]
pub fn ui_catalogue(
    webview: Webview,
    app: AppHandle,
) -> Result<Value, String> {
    guard(&webview)?;
    let cached = model_catalogue_store(&app)?.load()?;
    Ok(json!({
        "providers": crate::api_providers::CATALOG,
        "cached": cached,
    }))
}

/// Probe a saved API provider and merge the discovered models into the on-disk
/// catalogue, stamping them with the current time and clearing staleness.
/// The saved key is read from the credential store and never returned.
#[tauri::command]
pub async fn ui_refresh_providers(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let cfg = settings
        .get()
        .providers
        .api
        .into_iter()
        .find(|p| p.id == id)
        .ok_or("API provider not found")?;
    let identity = crate::api_providers::endpoint_identity(&cfg);
    let key = api_key_store(&app)?
        .get(&id, &identity)?
        .ok_or("no API key is saved for this provider")?;
    let probe = crate::api_providers::probe_models(&cfg, &key).await;
    if probe.status != "connected" {
        return Ok(json!({
            "status": probe.status,
            "message": probe.message,
            "models": [],
            "provider_id": id,
        }));
    }
    let mut catalogue = model_catalogue_store(&app)?.load()?;
    catalogue.entries.retain(|e| e.provider_id != id);
    let now = crate::api_providers::now_secs();
    for slug in &probe.models {
        catalogue.entries.push(crate::api_providers::ModelRecord {
            provider_id: id.clone(),
            slug: slug.clone(),
            name: slug.clone(),
            synced_at: now,
            stale: false,
        });
    }
    model_catalogue_store(&app)?.mark_synced(&id, &mut catalogue)?;
    Ok(json!({
        "status": "connected",
        "message": probe.message,
        "models": probe.models,
        "provider_id": id,
    }))
}

/// Health check for one specific model: re-probe the provider and confirm the
/// slug is listed. Nothing is persisted and no key is returned to the UI.
#[tauri::command]
pub async fn ui_probe_model(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    id: String,
    slug: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let cfg = settings
        .get()
        .providers
        .api
        .into_iter()
        .find(|p| p.id == id)
        .ok_or("API provider not found")?;
    let identity = crate::api_providers::endpoint_identity(&cfg);
    let key = api_key_store(&app)?
        .get(&id, &identity)?
        .ok_or("no API key is saved for this provider")?;
    let probe = crate::api_providers::probe_models(&cfg, &key).await;
    let known = probe.models.iter().any(|m| m == &slug);
    Ok(json!({
        "ok": probe.status == "connected" && known,
        "message": if known {
            format!("model {slug} is available")
        } else if probe.status != "connected" {
            probe.message
        } else {
            format!("model {slug} is not listed by the provider")
        },
        "model": slug,
        "provider_id": id,
    }))
}

#[tauri::command]
pub async fn ui_models_local(
    webview: Webview,
    settings: State<'_, SettingsStore>,
    kind: String,
) -> Result<Vec<String>, String> {
    guard(&webview)?;
    let s = settings.get();
    match kind.as_str() {
        "ollama" => {
            let url = s
                .providers
                .ollama
                .as_ref()
                .map(|o| o.url.clone())
                .unwrap_or_else(|| "http://localhost:11434".into());
            list_models(LocalKind::Ollama, &url).await
        }
        "lmstudio" => {
            let url = s
                .providers
                .lmstudio
                .as_ref()
                .map(|o| o.url.clone())
                .unwrap_or_else(|| "http://localhost:1234".into());
            list_models(LocalKind::LmStudio, &url).await
        }
        _ => Err("unknown local provider".into()),
    }
}

/// Step 3 preview: run the exact selection the send path would run, so the list
/// the user inspects and vetoes is the list that is attached to the prompt.
/// Returns metadata only (paths, line ranges, sizes) — never file contents.
///
/// SEC-002 Phase C: this command mints nothing. It used to issue the consent
/// token, which meant a compromised renderer could call it and authorize an
/// exfiltration with no human involved. Authorization now requires
/// `ui_context_confirm`, whose token comes from a native dialog.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn ui_context_preview(
    webview: Webview,
    slot: State<'_, WorkspaceSlot>,
    settings: State<'_, SettingsStore>,
    history: State<'_, Arc<HistoryStore>>,
    consent: State<'_, Arc<crate::context::ConsentStore>>,
    prompt: String,
    provider_id: String,
    exclude: Vec<String>,
    exclude_editor: Vec<String>,
    task_id: Option<String>,
    enabled: Option<bool>,
) -> Result<Value, String> {
    guard(&webview)?;
    let settings = settings.get();
    let ws = ws_from(&slot)?;
    let kind = context_kind_for(&settings, &provider_id)?;
    let (continuation, task_binding, prior_prompts) =
        continuation_state(&history, &ws, task_id.as_deref())?;
    let prompt: String = prompt.chars().take(20_000).collect();
    let query = crate::context::query_for(&prompt, &prior_prompts);
    let context_enabled = enabled.unwrap_or(settings.context.enabled);
    let sel = crate::context::select_for(
        &ws,
        &query,
        &settings,
        kind,
        &crate::context::Options::sanitized_with_editor(
            context_enabled,
            exclude,
            exclude_editor,
        ),
    );
    // The preview says whether a confirmation is needed; it never authorizes
    // one. `confirmation_required` is what the composer used to read off
    // `consent_token`, which it can no longer obtain here.
    let external = provider_is_external(&provider_id);
    let preview_id = if external && !sel.files.is_empty() && sel.traversal_errors == 0 && sel.skipped.unreadable == 0 {
        Some(consent.store_preview(
            &provider_id,
            &ws.identity(),
            task_binding.as_deref(),
            continuation,
            &sel,
        )?)
    } else {
        None
    };
    Ok(json!({
        "enabled": context_enabled,
        "external": external,
        "confirmation_required": external && !sel.files.is_empty(),
        "consent_token": null,
        "preview_id": preview_id,
        "budget_bytes": sel.budget_bytes,
        "bytes": sel.bytes,
        "considered": sel.considered,
        "truncated": sel.truncated,
        "scan_capped": sel.scan_capped,
        "traversal_errors": sel.traversal_errors,
        "omitted": sel.omitted,
        "excluded_by_user": sel.excluded_by_user,
        "excluded_editor": sel.excluded_editor,
        "skipped": sel.skipped,
        "files": sel.files,
    }))
}

/// C1-8: an abandoned confirmation (task cancelled while the native dialog is
/// awaiting an answer) must not leave a live pending entry that blocks a later
/// request for the full TTL. The drop path denies only this pending id, so it
/// cannot destroy a newer confirmation.
struct PendingConsentGuard<'a> {
    store: &'a crate::context::ConsentStore,
    id: String,
    armed: bool,
}

impl<'a> PendingConsentGuard<'a> {
    fn new(store: &'a crate::context::ConsentStore, id: String) -> Self {
        Self {
            store,
            id,
            armed: true,
        }
    }

    fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for PendingConsentGuard<'_> {
    fn drop(&mut self) {
        if self.armed {
            self.store.deny(&self.id);
        }
    }
}

/// SEC-002 Phase C (F-01) — the only way project context can be authorized
/// for an external provider.
///
/// The renderer supplies only a random preview key. Rust consumes the exact
/// selection previously returned for that key, shows it in the OS dialog, and
/// mints a token only if the human answers affirmatively. A token exists only if
/// the human answered affirmatively; there is no argument a renderer can pass to
/// claim approval, and no other command mints one.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn ui_context_confirm(
    app: AppHandle,
    webview: Webview,
    slot: State<'_, WorkspaceSlot>,
    settings: State<'_, SettingsStore>,
    history: State<'_, Arc<HistoryStore>>,
    consent: State<'_, Arc<crate::context::ConsentStore>>,
    preview_id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let settings = settings.get();
    let ws = ws_from(&slot)?;
    let identity = ws.identity();
    let preview = consent.consume_preview(&preview_id, &identity)
        .ok_or("the project-context preview expired or belongs to another workspace; review the files again")?;
    let provider_id = preview.provider;
    context_kind_for(&settings, &provider_id)?;
    if !provider_is_external(&provider_id) {
        // Local providers never receive external context; ask for nothing so a
        // renderer cannot collect approvals it has no use for.
        return Err("local providers do not require project-context confirmation".into());
    }
    let (continuation, task_binding, _) =
        continuation_state(&history, &ws, preview.task.as_deref())?;
    if task_binding.as_deref() != preview.task.as_deref() || continuation != preview.continuation {
        return Err("the task changed after the project-context preview; review the files again".into());
    }
    let sel = preview.selection;
    if sel.traversal_errors > 0 || sel.skipped.unreadable > 0 {
        return Err("the workspace could not be inspected completely; no project context was authorized".into());
    }
    if sel.files.is_empty() {
        // Nothing would leave the machine, so there is nothing to approve.
        return Ok(json!({
            "approved": true,
            "confirmation_required": false,
            "consent_token": null,
            "files": 0,
            "bytes": 0,
        }));
    }
    // C1-1: validate the provider label before raising a pending confirmation;
    // a name that cannot be represented safely fails closed with no dialog.
    let provider_label = provider_display_name(&settings, &provider_id)?;
    // Refuses when another confirmation is already open, so concurrent calls
    // cannot stack dialogs or split one approval between two tasks.
    let request_id = consent.begin(
        &provider_id,
        ws.root(),
        task_binding.as_deref(),
        sel.digest(),
        sel.files.len(),
    )?;
    let mut pending = PendingConsentGuard::new(consent.inner(), request_id.clone());
    let report = crate::confirm::Report::new(
        &provider_label,
        &provider_id,
        &ws.root().to_string_lossy(),
        &sel,
        continuation,
    );
    // F-C1: parent the dialog to the window this command was invoked from —
    // `guard` already restricted the caller to the main UI webview, so this is
    // always Neelima's own window and never a renderer-supplied identifier.
    let window = webview.window();
    // C1-8: bound the wait. The blocking dialog task may outlive the timeout,
    // but it only returns a bool; it cannot call `approve` or mint a token.
    let handle = app.clone();
    let answer = crate::confirm::wait_for_native(async move {
        tauri::async_runtime::spawn_blocking(move || crate::confirm::show(&handle, &window, &report))
            .await
            .map_err(|_| "the native confirmation failed; nothing was sent".to_string())?
    })
    .await;
    match answer {
        Ok(true) => {}
        Ok(false) => {
            consent.deny(&request_id);
            return Err("project context was not confirmed; nothing was sent".into());
        }
        Err(message) => {
            consent.deny(&request_id);
            return Err(message);
        }
    }
    let token = consent
        .approve(&request_id)
        .ok_or("the confirmation expired before it could be used; review the files again")?;
    pending.disarm();
    Ok(json!({
        "approved": true,
        "confirmation_required": true,
        "consent_token": token,
        "files": sel.files.len(),
        "bytes": sel.bytes,
    }))
}

/// C1-2: resolve continuation state from Rust-owned task state. The renderer
/// supplies only a lookup key: the task must exist, belong to the active
/// workspace, and contain at least one user prompt. The returned task id is
/// bound into the consent token, so an approval cannot be spent on another
/// task, or on a new task instead of the continuation it was shown for.
fn continuation_state(
    history: &HistoryStore,
    ws: &Workspace,
    task_id: Option<&str>,
) -> Result<(bool, Option<String>, Vec<String>), String> {
    match task_id {
        Some(id) => {
            let meta = history.read_task_meta(id)?;
            let workspace_identity = ws.identity();
            if meta.workspace_identity.as_deref() != Some(workspace_identity.as_str()) {
                return Err("this task has no matching canonical workspace identity; select its original workspace before continuing".into());
            }
            let transcript = history.read_transcript(id, 100)?;
            if transcript.iter().all(|e| e.kind != "user_prompt") {
                return Err("task has no prompt to continue".into());
            }
            let prompts = transcript
                .iter()
                .filter(|e| e.kind == "user_prompt")
                .map(|e| e.text.clone())
                .collect();
            Ok((true, Some(id.to_string()), prompts))
        }
        None => Ok((false, None, Vec::new())),
    }
}

/// Resolve a display label for the native dialog without trusting a raw
/// renderer-configurable name. Known providers get Rust-owned labels; custom
/// names are sanitized and fail closed if they cannot be represented safely.
fn provider_display_name(settings: &Settings, provider_id: &str) -> Result<String, String> {
    if let Some(id) = provider_id.strip_prefix("web:") {
        if let Some(profile) = settings.providers.web.iter().find(|p| p.id == id) {
            let known = match profile.adapter_id.as_str() {
                "chatgpt" => Some("ChatGPT"),
                "claude" => Some("Claude"),
                "gemini" => Some("Gemini"),
                "demo" => Some("Demo provider"),
                _ => None,
            };
            return Ok(known.unwrap_or("Custom web provider").to_string());
        }
    }
    if let Some(id) = provider_id.strip_prefix("api:") {
        if let Some(provider) = settings.providers.api.iter().find(|p| p.id == id) {
            let known = match provider.kind.as_str() {
                "openai" => Some("OpenAI"),
                "anthropic" => Some("Anthropic"),
                "google" => Some("Google"),
                "deepseek" => Some("DeepSeek"),
                "nvidia" => Some("NVIDIA"),
                "openrouter" => Some("OpenRouter"),
                _ => None,
            };
            return Ok(known.unwrap_or("Custom API provider").to_string());
        }
    }
    match provider_id {
        "manual" => Ok("the manual relay".into()),
        _ => Ok("External provider".into()),
    }
}

fn provider_is_external(provider_id: &str) -> bool {
    provider_id.starts_with("web:")
        || provider_id.starts_with("api:")
        || provider_id == "manual"
}

/// SEC-002: resolve the exact excerpts a task will send, after the provider is
/// built and before anything is published. External providers additionally
/// require the single-use token minted only by `ui_context_confirm` after the
/// native dialog; the token is bound to the provider, workspace, task mode and
/// selection digest, so stale, switched or repurposed confirmations fail closed.
fn prepare_context(
    ws: &Workspace,
    settings: &Settings,
    provider_id: &str,
    prompt: &str,
    prior_prompts: &[String],
    options: &crate::context::Options,
    task: Option<&str>,
    consent: &crate::context::ConsentStore,
) -> Result<Option<crate::context::Selection>, String> {
    if !options.enabled {
        return Ok(None);
    }
    let kind = context_kind_for(settings, provider_id)?;
    // Match `ui_context_preview` exactly: it clamps the prompt to 20k chars
    // before selecting, so the digest a user confirmed is the digest sent.
    let prompt: String = prompt.chars().take(20_000).collect();
    let query = crate::context::query_for(&prompt, prior_prompts);
    let selection = crate::context::select_for(ws, &query, settings, kind, options);
    if selection.traversal_errors > 0 || selection.skipped.unreadable > 0 {
        return Err("the workspace could not be inspected completely; automatic project context was not sent".into());
    }
    if provider_is_external(provider_id) && !selection.files.is_empty() {
        let token = options.consent_token.as_deref().ok_or(
            "project context needs explicit confirmation before it is sent to an external provider",
        )?;
        if !consent.consume(token, provider_id, ws.root(), task, selection.digest()) {
            return Err(
                "project context changed since it was reviewed, or the confirmation expired; review the files and send again"
                    .into(),
            );
        }
    }
    Ok(Some(selection))
}

fn context_kind_for(
    settings: &Settings,
    provider_id: &str,
) -> Result<crate::context::Kind, String> {
    if let Some(profile_id) = provider_id.strip_prefix("web:") {
        return if settings.providers.web.iter().any(|p| p.id == profile_id) {
            Ok(crate::context::Kind::Web)
        } else {
            Err("profile not found".into())
        };
    }
    if let Some(api_id) = provider_id.strip_prefix("api:") {
        return if settings.providers.api.iter().any(|p| p.id == api_id) {
            Ok(crate::context::Kind::Web)
        } else {
            Err("API provider not found".into())
        };
    }
    match provider_id {
        "ollama" | "lmstudio" => Ok(crate::context::Kind::Local),
        "manual" => Ok(crate::context::Kind::Manual),
        other => Err(format!("unknown provider '{other}'")),
    }
}

/// 3S-3: the single skill-selection authority for new tasks and continuations.
/// Root containment plus `skills::task_context` (8-skill limit, location
/// prefix, safe ID, existence, enabled, bounded budget) run before either
/// command publishes an active task, so a rejected selection starts nothing
/// and cannot leave partial task state behind.
fn skill_context_for(
    app: &AppHandle,
    workspace_root: &std::path::Path,
    skill_ids: &[String],
    skill_budget: usize,
) -> Result<String, String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let app_skills = config_dir.join("skills");
    let workspace_skills = workspace_root.join(".neelima").join("skills");
    crate::skills::validate_root_under(&config_dir, &app_skills)?;
    crate::skills::validate_root_under(workspace_root, &workspace_skills)?;
    crate::skills::task_context(
        &app_skills,
        Some(&workspace_skills),
        skill_ids,
        skill_budget,
    )
}

/// Tauri commands must take their State/params as individual arguments, so
/// >7 args is normal here; the clippy gate exempts command entry points.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn ui_task_start(
    webview: Webview,
    app: AppHandle,
    gate: State<'_, Arc<crate::checkpoints::CheckpointGate>>,
    slot: State<'_, WorkspaceSlot>,
    settings: State<'_, SettingsStore>,
    adapters: State<'_, AdaptersState>,
    history: State<'_, Arc<HistoryStore>>,
    webview_state: State<'_, Arc<WebviewState>>,
    hub: State<'_, Arc<BridgeHub>>,
    relay: State<'_, Arc<crate::providers::RelaySlot>>,
    active: State<'_, ActiveAgent>,
    authoring: State<'_, Arc<skill_author::AuthoringSlot>>,
    consent: State<'_, Arc<crate::context::ConsentStore>>,
    prompt: String,
    provider_id: String,
    skill_ids: Vec<String>,
    skill_budget: usize,
    request_id: String,
    context: Option<crate::context::Options>,
    // Localization Phase 4: explicit per-message reply-language override
    // (BCP-47 tag). Empty or invalid tags normalize to None.
    language_override: Option<String>,
) -> Result<String, String> {
    guard(&webview)?;
    if request_id.len() != 32 || !request_id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("invalid task start request ID".into());
    }
    // A stranded authoring consent must never block work beyond its window:
    // reap lazily before the atomic task/authoring check below.
    reap_expired_consent(&app, authoring.inner());
    // Checkpoint Git work now runs on a worker, so the old implicit "sync
    // commands share one thread" ordering no longer keeps a task from starting
    // mid-snapshot (or mid-restore). The reservation below is held until this
    // function returns — deliberately past `*active_guard = Some(...)` and the
    // worker spawn — so there is no instant where neither the gate nor the task
    // state protects the window between them: while the lease lives a
    // checkpoint is refused as busy, and once it drops the checkpoint side sees
    // the published task and refuses for that reason. The binding must stay a
    // named local; `let _ =` would drop the lease immediately. Lock order stays
    // gate -> agent, the same as the checkpoint commands.
    let _checkpoint_reservation = gate.begin_task_start()?;
    let mut active_guard = active.0.lock().unwrap();
    // 3S-4a: task start is serialized against authoring while holding the same
    // active-task lock the authoring start command takes. This makes "task or
    // authoring, never both" an atomic decision rather than two independent
    // preflight checks.
    skill_author::check_task_start(active_guard.is_some(), &authoring)?;
    // AIQ-1 Track C: a repeated request_id is a replayed command, never a new
    // message. Reject before any side effect and point at the consuming task.
    let dedupe = app.state::<Arc<RequestDedupe>>();
    if let Some(existing) = dedupe.consumed_by(&request_id) {
        return Err(format!(
            "duplicate task start request ID — this send was already handled by task {existing}; start new work with a new message"
        ));
    }
    if webview_state.probe_active.load(Ordering::Acquire) {
        return Err(
            "a READY check is running — wait for it to finish before starting a task".into(),
        );
    }
    // Step 3: the composer may disable context or veto individual files. The
    // list can only remove files; the backend still decides what is read.
    let context_options = context
        .map(|c| {
            let token = c.consent_token.clone();
            crate::context::Options::sanitized_with_editor(
                c.enabled,
                c.exclude,
                c.exclude_editor,
            )
            .with_consent_token(token)
        })
        .unwrap_or_default();
    let ws = ws_from(&slot)?;
    let skill_context = skill_context_for(&app, ws.root(), &skill_ids, skill_budget)?;
    let settings_snapshot = settings.get();
    let provider = build_provider(
        &app,
        &settings_snapshot,
        &adapters,
        webview_state.inner(),
        hub.inner(),
        relay.inner(),
        &provider_id,
        "coding",
    )?;
    // AIQ-4: page/project context is a SEPARATE consent from prompt sending.
    // When the target is a browser provider, excerpts may leave the machine
    // only with the explicit send-page-context permission (and the prompt
    // send itself is gated again inside webprov at the actual choke point).
    if provider_id.starts_with("web:")
        && context_options.enabled
        && !settings_snapshot.browser_ai.send_page_context
    {
        return Err("page/project context sending to browser providers is off — enable 'send page context' in Settings → Safety & Data, or disable project context for this send".into());
    }
    let context_selection = prepare_context(
        &ws,
        &settings_snapshot,
        &provider_id,
        &prompt,
        &[],
        &context_options,
        None,
        consent.inner(),
    )?;
    if context_options.enabled {
        let count = context_selection.as_ref().map(|s| s.files.len()).unwrap_or(0);
        let _ = crate::app_log::write(
            "context-consent",
            &format!(
                "provider={} external={} files={}",
                provider_id,
                provider_is_external(&provider_id),
                count
            ),
        );
    }

    let task_id = uuid::Uuid::new_v4().simple().to_string();
    let response_task_id = task_id.clone();
    let conversation_id = task_id.clone();
    // Create the task record NOW, synchronously, before spawning the agent:
    // the sidebar refresh that follows this invoke reads real data, and a
    // later failure can never leave the UI waiting for a record that arrives
    // late. The agent run below re-reads it (create-or-load).
    let ws_name = ws.display_name();
    if let Err(e) = history.create_task_in_conversation_with_identity(
        &task_id,
        &conversation_id,
        prompt.lines().next().unwrap_or("task"),
        &ws_name,
        &provider.describe(),
        Some(&ws.identity()),
    ) {
        return Err(format!("history error: {e}"));
    }
    // AIQ-1 Track C: consume the request_id only after the task record
    // exists, so a start that failed earlier can still be retried.
    dedupe.record(&request_id, &task_id);
    let (cmd_tx, cmd_rx) = tokio::sync::mpsc::unbounded_channel();
    let shared = Arc::new(AgentShared {
        cmd_tx,
        cmd_rx: std::sync::Mutex::new(Some(cmd_rx)),
        state: std::sync::Mutex::new(crate::agent::AgentState::Idle),
        task_id: std::sync::Mutex::new(Some(task_id.clone())),
    });
    *active_guard = Some(shared.clone());

    let input = AgentInput {
        app: app.clone(),
        task_id,
        conversation_id,
        prompt,
        skill_context,
        context: context_options,
        context_selection,
        provider,
        ws,
        settings: settings_snapshot,
        history: history.inner().clone(),
        webview_state: webview_state.inner().clone(),
        shared,
        prior_entries: Vec::new(),
        language_override: language_override
            .as_deref()
            .map(str::trim)
            .filter(|tag| !tag.is_empty() && crate::settings::is_valid_locale_tag(tag))
            .map(str::to_string),
    };
    let _ = app.emit(
        crate::agent::EVT,
        json!({"kind":"task-started", "task_id":response_task_id, "request_id":request_id}),
    );
    tauri::async_runtime::spawn(crate::agent::run(input));
    drop(active_guard);
    Ok(response_task_id)
}

/// 3S-4a: authoring has its own provider constructor. It has no web branch and
/// no bridge/webview access, so even a caller that bypasses the UI cannot turn
/// authoring into a web-provider request.
fn build_authoring_provider(
    app: &AppHandle,
    settings: &Settings,
    relay: &Arc<crate::providers::RelaySlot>,
    provider_id: &str,
) -> Result<Provider, String> {
    skill_author::provider_allowed(provider_id)?;
    match provider_id {
        "ollama" => {
            let cfg = settings
                .providers
                .ollama
                .clone()
                .ok_or("Ollama not configured — open Settings")?;
            Ok(Provider::Local(LocalProvider::new_authoring(
                LocalKind::Ollama,
                cfg,
                "coding",
            )))
        }
        "lmstudio" => {
            let cfg = settings
                .providers
                .lmstudio
                .clone()
                .ok_or("LM Studio not configured — open Settings")?;
            Ok(Provider::Local(LocalProvider::new_authoring(
                LocalKind::LmStudio,
                cfg,
                "coding",
            )))
        }
        "manual" => Ok(Provider::Manual(ManualProvider::new_authoring(
            app.clone(),
            relay.clone(),
        ))),
        other => Err(format!(
            "provider '{other}' is not available for AI skill authoring"
        )),
    }
}

/// `mode` selects the per-mode model (`coding`, `study`, …). When a provider
/// has no model for that mode but has models for another mode, the first
/// configured model is used so already-saved providers keep working.
fn build_provider(
    app: &AppHandle,
    settings: &Settings,
    adapters: &State<'_, AdaptersState>,
    webview_state: &Arc<WebviewState>,
    hub: &Arc<BridgeHub>,
    relay: &Arc<crate::providers::RelaySlot>,
    provider_id: &str,
    mode: &str,
) -> Result<Provider, String> {
    if let Some(profile_id) = provider_id.strip_prefix("web:") {
        let profile = settings
            .providers
            .web
            .iter()
            .find(|p| p.id == profile_id)
            .ok_or("profile not found")?;
        let mut adapter = adapters
            .list
            .lock()
            .unwrap()
            .iter()
            .find(|a| a.id == profile.adapter_id)
            .cloned()
            .ok_or("adapter missing")?;
        if let Some(url) = profile.url.as_deref() {
            crate::adapters::validate_profile_url(url, &adapter.allowed_domain)?;
            adapter.url = url.to_string();
        }
        return Ok(Provider::Web(Box::new(crate::webprov::WebProvider {
            app: app.clone(),
            profile_id: profile_id.to_string(),
            adapter,
            hub: hub.clone(),
            state: webview_state.clone(),
            session: None,
            silent: false,
            submit_guard: None,
        })));
    }
    if let Some(api_id) = provider_id.strip_prefix("api:") {
        let cfg = settings
            .providers
            .api
            .iter()
            .find(|p| p.id == api_id)
            .cloned()
            .ok_or("API provider not found")?;
        if cfg.models.is_empty() {
            return Err(
                "no model selected for this API provider — choose one in Settings → Providers → API providers"
                    .into(),
            );
        }
        let identity = crate::api_providers::endpoint_identity(&cfg);
        let key = api_key_store(app)?.get(api_id, &identity)?.ok_or(
            "no API key is saved for this provider — add one in Settings → Providers → API providers",
        )?;
        return Ok(Provider::Api(Box::new(
            crate::api_providers::ApiProvider::new(LocalTarget::App(app.clone()), cfg, key, mode)?,
        )));
    }
    match provider_id {
        "ollama" => {
            let cfg = settings
                .providers
                .ollama
                .clone()
                .ok_or("Ollama not configured — open Settings")?;
            Ok(Provider::Local(LocalProvider::new(
                app.clone(),
                LocalKind::Ollama,
                cfg,
                mode,
            )))
        }
        "lmstudio" => {
            let cfg = settings
                .providers
                .lmstudio
                .clone()
                .ok_or("LM Studio not configured — open Settings")?;
            Ok(Provider::Local(LocalProvider::new(
                app.clone(),
                LocalKind::LmStudio,
                cfg,
                mode,
            )))
        }
        "manual" => Ok(Provider::Manual(ManualProvider::new(
            app.clone(),
            relay.clone(),
        ))),
        other => Err(format!("unknown provider '{other}'")),
    }
}

#[derive(serde::Deserialize)]
pub struct StudyAskDocument {
    title: String,
    text: String,
}

/// One screenshot attached to a Study question. The renderer sends the
/// annotated image as a PNG data URL plus its source/crop/annotation label.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyAskScreenshot {
    data_url: String,
    label: String,
}

#[derive(serde::Deserialize)]
pub struct StudyAskTurn {
    role: String,
    content: String,
}

const STUDY_PROMPT_MAX_CHARS: usize = 120_000;
const STUDY_DOCUMENT_MAX_CHARS: usize = 60_000;
const STUDY_TURN_MAX_CHARS: usize = 4_000;
const STUDY_HISTORY_TURNS: usize = 20;

fn study_clamp(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_string()
    } else {
        text.chars().take(max).collect()
    }
}

/// Study's claim on the shared provider window while one browser answer runs.
/// `task_active` stops a profile switch, Close and the hidden idle sweep for
/// the duration of the question. Dropping the guard restores the flag and the
/// idle sweep for the exact provider session this question used. A newer
/// owner's `active_task` value is left alone.
struct StudyWebClaim<'a> {
    app: &'a tauri::AppHandle,
    state: &'a crate::webprov::WebviewState,
    task_id: String,
    session: Option<u64>,
}

impl Drop for StudyWebClaim<'_> {
    fn drop(&mut self) {
        let still_ours = self
            .state
            .active_task
            .lock()
            .map(|active| active.as_deref() == Some(self.task_id.as_str()))
            .unwrap_or(true);
        if !still_ours {
            return;
        }
        *self.state.task_active.lock().unwrap() = false;
        if let Some(session) = crate::webprov::probe_cleanup_session(
            self.session,
            crate::webprov::current_session_generation(self.state),
        ) {
            crate::webprov::destroy_if_idle_for_session(self.app, self.state, session, false);
            crate::webprov::schedule_hidden_idle_cleanup(self.app, self.state, session);
        }
    }
}

/// One Study Mode question. Rust builds the prompt from Study-only inputs —
/// the question, the student's earlier turns and at most one study document —
/// and sends it through the shared provider runtime. There is no workspace,
/// task, tool, skill, approval or checkpoint in this path, and the runtime
/// mode must be Study. A configured browser chat (ChatGPT, Claude, Gemini…)
/// answers through the same adapter runtime Coding uses, with its pane kept
/// hidden while the question runs. The manual relay is still refused: it has
/// no Study surface to paste a reply into.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn ui_study_ask(
    webview: Webview,
    app: AppHandle,
    session: State<'_, crate::session_mode::SessionModeState>,
    active: State<'_, ActiveAgent>,
    settings: State<'_, SettingsStore>,
    adapters: State<'_, AdaptersState>,
    webview_state: State<'_, Arc<WebviewState>>,
    hub: State<'_, Arc<BridgeHub>>,
    relay: State<'_, Arc<crate::providers::RelaySlot>>,
    study_request: State<'_, crate::study_request::StudyRequestSlot>,
    provider_id: String,
    conversation_id: String,
    question: String,
    document: Option<StudyAskDocument>,
    history: Vec<StudyAskTurn>,
    screenshots: Option<Vec<StudyAskScreenshot>>,
) -> Result<String, String> {
    guard(&webview)?;
    if session.get() != crate::session_mode::SessionMode::Study {
        return Err("Study answers are only available in Study Mode.".into());
    }
    if provider_id.is_empty() {
        return Err("Choose a provider first.".into());
    }
    if provider_id == "manual" {
        return Err(
            "The manual relay is not available in Study Mode. Choose a browser chat, an API provider or a local model."
                .into(),
        );
    }
    let question = question.trim();
    if question.is_empty() {
        return Err("Type a question first.".into());
    }
    if question.chars().count() > 8_000 {
        return Err("This question is longer than 8,000 characters. Shorten it and try again.".into());
    }
    // Screenshots: at most 4 images per question, each at most 8 MB decoded.
    // The images are parsed here and travel only with this request; nothing is
    // written to disk and the whole PDF is never attached automatically.
    const STUDY_SCREENSHOT_MAX: usize = 4;
    const STUDY_SCREENSHOT_MAX_BYTES: usize = 8 * 1024 * 1024;
    let screenshots = screenshots.unwrap_or_default();
    if screenshots.len() > STUDY_SCREENSHOT_MAX {
        return Err(format!(
            "Attach at most {STUDY_SCREENSHOT_MAX} screenshots to one question."
        ));
    }
    let mut images: Vec<crate::providers::ScreenshotImage> = Vec::with_capacity(screenshots.len());
    let mut screenshot_labels: Vec<String> = Vec::with_capacity(screenshots.len());
    for shot in &screenshots {
        let image = crate::providers::parse_image_data_url(&shot.data_url)?;
        use base64::Engine as _;
        let decoded_len = base64::engine::general_purpose::STANDARD
            .decode(image.data.as_bytes())
            .map_err(|_| "A screenshot image is not valid base64.".to_string())?
            .len();
        if decoded_len > STUDY_SCREENSHOT_MAX_BYTES {
            return Err(
                "A screenshot image is larger than 8 MB. Crop it or capture a smaller region."
                    .into(),
            );
        }
        images.push(image);
        screenshot_labels.push(study_clamp(shot.label.trim(), 500));
    }
    let settings_snapshot = settings.get();
    let mut provider = build_provider(
        &app,
        &settings_snapshot,
        &adapters,
        webview_state.inner(),
        hub.inner(),
        relay.inner(),
        &provider_id,
        "study",
    )?;
    let mut prompt = String::from(
        "You are Neelima's Study tutor. Explain clearly and accurately for a student. When study material is supplied, ground the answer in it and say plainly when that material does not cover the question. Never invent citations, page numbers or sources. Do not present outside facts as textbook content.",
    );
    // AI Language Instruction Layer (localization Phase 1): detect the
    // student's language from the question itself and add the response-
    // language block right after the app-owned tutor instruction — never
    // over the user's question or the study material.
    prompt.push_str(&crate::ai_language::task_language_block(
        settings_snapshot.ai_language.response_mode,
        &settings_snapshot.language,
        &settings_snapshot.ai_language.preferred_response_language,
        &question,
    ));
    if let Some(doc) = document.as_ref() {
        prompt.push_str(&format!(
            "\n\n--- Study material: {} ---\n{}\n--- End of study material ---",
            study_clamp(doc.title.trim(), 160),
            study_clamp(&doc.text, STUDY_DOCUMENT_MAX_CHARS)
        ));
    }
    if !screenshot_labels.is_empty() {
        let mut section = format!(
            "\n\n--- Attached screenshots ({}) ---\nThe images are attached to this message in order. Use them as the student's visual material. Never claim to see a whole document from a screenshot; if the answer needs content outside the images, say so.",
            screenshot_labels.len()
        );
        for (index, label) in screenshot_labels.iter().enumerate() {
            section.push_str(&format!("\nScreenshot {}: {}", index + 1, label));
        }
        prompt.push_str(&section);
    }
    let recent: Vec<&StudyAskTurn> = history.iter().rev().take(STUDY_HISTORY_TURNS).collect();
    if !recent.is_empty() {
        prompt.push_str("\n\n--- Earlier conversation ---");
        for turn in recent.into_iter().rev() {
            let who = if turn.role == "assistant" { "Tutor" } else { "Student" };
            prompt.push_str(&format!(
                "\n{}: {}",
                who,
                study_clamp(turn.content.trim(), STUDY_TURN_MAX_CHARS)
            ));
        }
        prompt.push_str("\n--- End of earlier conversation ---");
    }
    prompt.push_str("\n\nSTUDENT QUESTION:\n");
    prompt.push_str(question);
    let prompt = study_clamp(&prompt, STUDY_PROMPT_MAX_CHARS);

    let task_id = format!(
        "study-{}",
        &uuid::Uuid::new_v4().simple().to_string()[..16]
    );
    let safe_conversation: String = conversation_id
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect();
    let conversation = if safe_conversation.is_empty() {
        task_id.clone()
    } else {
        format!("study-{safe_conversation}")
    };
    let provider_label = match provider_id.strip_prefix("web:") {
        Some(profile_id) => settings_snapshot
            .providers
            .web
            .iter()
            .find(|profile| profile.id == profile_id)
            .map(|profile| profile.name.clone())
            .unwrap_or_else(|| "browser chat".to_string()),
        None => provider_id.clone(),
    };
    // A browser answer drives the shared provider window, so Study claims it
    // for the length of this question. A running Coding task keeps priority:
    // two prompts are never interleaved in the same provider page.
    let mut web_claim: Option<StudyWebClaim> = None;
    if provider_id.starts_with("web:") {
        {
            let active_guard = active.0.lock().unwrap();
            if active_guard.is_some() {
                return Err(
                    "A Coding task is using the browser provider window. Stop it or wait for it to end, then try again."
                        .into(),
                );
            }
        }
        if webview_state.probe_active.load(Ordering::Acquire) {
            return Err(
                "A provider READY check is running. Try the Study question again in a moment."
                    .into(),
            );
        }
        {
            let mut busy = webview_state.task_active.lock().unwrap();
            if *busy {
                return Err(
                    "The browser provider window is busy with another request. Try the Study question again in a moment."
                        .into(),
                );
            }
            *busy = true;
        }
        // The page keeps working while hidden; the question must never leave
        // the provider window covering the Study screen.
        crate::webprov::hide_if_any(&app, webview_state.inner().as_ref());
        web_claim = Some(StudyWebClaim {
            app: &app,
            state: webview_state.inner().as_ref(),
            task_id: task_id.clone(),
            session: None,
        });
    }
    let (request_id, cancel) = study_request.begin();
    let sent = provider
        .send_with_images(
            &task_id,
            &conversation,
            &prompt,
            true,
            crate::outbound::SendKind::UserFollowUp,
            &images,
        )
        .await;
    // Capture the provider session this send used, so cleanup targets it and
    // not a later replacement.
    if let (Some(claim), Provider::Web(w)) = (web_claim.as_mut(), &provider) {
        claim.session = w.session;
    }
    let result = match sent {
        Ok(()) => provider.wait_reply(cancel).await,
        Err(error) => Err(format!("{provider_label} request failed: {error}")),
    };
    drop(web_claim);
    study_request.finish(request_id);
    result
}

/// Stop waiting for the current Study answer. This path is separate from the
/// Coding agent stop command and is refused outside Study Mode.
#[tauri::command]
pub fn ui_study_stop(
    webview: Webview,
    session: State<'_, crate::session_mode::SessionModeState>,
    study_request: State<'_, crate::study_request::StudyRequestSlot>,
) -> Result<(), String> {
    guard(&webview)?;
    if session.get() != crate::session_mode::SessionMode::Study {
        return Err("Study answers are only available in Study Mode.".into());
    }
    study_request.stop();
    Ok(())
}

#[tauri::command]
pub fn ui_task_stop(webview: Webview, active: State<'_, ActiveAgent>) -> Result<(), String> {
    guard(&webview)?;
    if let Some(shared) = active.get() {
        let _ = shared.cmd_tx.send(AgentCommand::Stop);
    }
    // E4: do NOT kill the user's interactive terminal sessions here — this is
    // the per-task Stop button. The emergency hotkey (lib::emergency_stop)
    // still kills everything, by design.
    Ok(())
}

/// Same argument-shape rationale as ui_task_start.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn ui_task_continue(
    webview: Webview,
    app: AppHandle,
    gate: State<'_, Arc<crate::checkpoints::CheckpointGate>>,
    slot: State<'_, WorkspaceSlot>,
    settings: State<'_, SettingsStore>,
    adapters: State<'_, AdaptersState>,
    history: State<'_, Arc<HistoryStore>>,
    webview_state: State<'_, Arc<WebviewState>>,
    hub: State<'_, Arc<BridgeHub>>,
    relay: State<'_, Arc<crate::providers::RelaySlot>>,
    active: State<'_, ActiveAgent>,
    authoring: State<'_, Arc<skill_author::AuthoringSlot>>,
    consent: State<'_, Arc<crate::context::ConsentStore>>,
    task_id: String,
    provider_id: String,
    prompt: String,
    request_id: String,
    context: Option<crate::context::Options>,
    skill_ids: Vec<String>,
    skill_budget: usize,
    // Localization Phase 4: explicit per-message reply-language override.
    language_override: Option<String>,
) -> Result<String, String> {
    guard(&webview)?;
    if request_id.len() != 32 || !request_id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("invalid task start request ID".into());
    }
    // Same stale-consent cleanup as `ui_task_start`.
    reap_expired_consent(&app, authoring.inner());
    // This is the second command that publishes an active task, so it takes the
    // same reservation as `ui_task_start` and must hold it to the end of the
    // body. Without it a Continue click could start a task while a checkpoint
    // snapshot or restore is running on the background worker — a window that
    // only exists because checkpoint Git work no longer runs on this thread.
    let _checkpoint_reservation = gate.begin_task_start()?;
    let mut active_guard = active.0.lock().unwrap();
    skill_author::check_task_start(active_guard.is_some(), &authoring)?;
    if webview_state.probe_active.load(Ordering::Acquire) {
        return Err(
            "a READY check is running — wait for it to finish before starting a task".into(),
        );
    }
    if prompt.trim().is_empty() {
        return Err("enter a message to continue this task".into());
    }
    let prior = history.read_transcript(&task_id, 100)?;
    if prior.iter().all(|e| e.kind != "user_prompt") {
        return Err("task has no prompt to continue".into());
    }
    let ws = ws_from(&slot)?;
    let source_task = history.read_task_meta(&task_id)?;
    let conversation_id = if source_task.conversation_id.is_empty() {
        source_task.id.clone()
    } else {
        source_task.conversation_id.clone()
    };
    let workspace_identity = ws.identity();
    if source_task.workspace_identity.as_deref() != Some(workspace_identity.as_str()) {
        return Err("this task has no matching canonical workspace identity; select its original workspace before continuing".into());
    }
    // 3S-3: continuation carries the same explicit skill selection as a new
    // task. Resolved only after the source task and its workspace are proven,
    // and before `*active_guard` publishes anything.
    let skill_context = skill_context_for(&app, ws.root(), &skill_ids, skill_budget)?;
    let settings_snapshot = settings.get();
    let provider = build_provider(
        &app,
        &settings_snapshot,
        &adapters,
        webview_state.inner(),
        hub.inner(),
        relay.inner(),
        &provider_id,
        "coding",
    )?;
    let context_options = context
        .map(|c| {
            let token = c.consent_token.clone();
            crate::context::Options::sanitized_with_editor(
                c.enabled,
                c.exclude,
                c.exclude_editor,
            )
            .with_consent_token(token)
        })
        .unwrap_or_default();
    let prior_prompts: Vec<String> = prior
        .iter()
        .filter(|e| e.kind == "user_prompt")
        .map(|e| e.text.clone())
        .collect();
    let context_selection = prepare_context(
        &ws,
        &settings_snapshot,
        &provider_id,
        &prompt,
        &prior_prompts,
        &context_options,
        Some(&task_id),
        consent.inner(),
    )?;
    if context_options.enabled {
        let count = context_selection.as_ref().map(|s| s.files.len()).unwrap_or(0);
        let _ = crate::app_log::write(
            "context-consent",
            &format!(
                "provider={} external={} files={} continuation=true",
                provider_id,
                provider_is_external(&provider_id),
                count
            ),
        );
    }
    // Activity bump BEFORE spawning: the sidebar refresh that follows this
    // invoke sorts by last activity, so the continued conversation bubbles to
    // the top immediately. The agent run re-opens the record afterwards.
    let mut continued = source_task.clone();
    continued.status = "running".into();
    continued.ended_ms = None;
    continued.updated_ms = Some(crate::history::now_ms());
    continued.provider = provider.describe();
    let _ = history.update_task(&continued);
    // Continue IN PLACE: the conversation's existing record is reused, so one
    // conversation stays one history row no matter how many messages are
    // sent into it. No per-message task record is minted anymore.
    let response_task_id = task_id.clone();
    let (cmd_tx, cmd_rx) = tokio::sync::mpsc::unbounded_channel();
    let shared = Arc::new(AgentShared {
        cmd_tx,
        cmd_rx: std::sync::Mutex::new(Some(cmd_rx)),
        state: std::sync::Mutex::new(crate::agent::AgentState::Idle),
        task_id: std::sync::Mutex::new(Some(response_task_id.clone())),
    });
    *active_guard = Some(shared.clone());
    let input = AgentInput {
        app: app.clone(),
        task_id: response_task_id.clone(),
        conversation_id,
        prompt,
        skill_context,
        context: context_options,
        context_selection,
        provider,
        ws,
        settings: settings_snapshot,
        history: history.inner().clone(),
        webview_state: webview_state.inner().clone(),
        shared,
        prior_entries: prior,
        language_override: language_override
            .as_deref()
            .map(str::trim)
            .filter(|tag| !tag.is_empty() && crate::settings::is_valid_locale_tag(tag))
            .map(str::to_string),
    };
    let _ = app.emit(
        crate::agent::EVT,
        json!({"kind":"task-started", "task_id":response_task_id, "request_id":request_id}),
    );
    tauri::async_runtime::spawn(crate::agent::run(input));
    drop(active_guard);
    Ok(response_task_id)
}

#[tauri::command]
pub fn ui_approve(
    webview: Webview,
    active: State<'_, ActiveAgent>,
    decisions: Vec<CallDecision>,
) -> Result<(), String> {
    guard(&webview)?;
    let shared = active.get().ok_or("no running task")?;
    let _ = shared.cmd_tx.send(AgentCommand::Approve(decisions));
    Ok(())
}

#[tauri::command]
pub fn ui_relay_reply(
    webview: Webview,
    relay: State<'_, Arc<crate::providers::RelaySlot>>,
    text: String,
) -> Result<(), String> {
    guard(&webview)?;
    if !relay.deliver(text) {
        return Err("no manual relay is waiting for a reply right now".into());
    }
    Ok(())
}

#[tauri::command]
pub fn ui_webview_mode(
    webview: Webview,
    app: AppHandle,
    state: State<'_, Arc<WebviewState>>,
    mode: String,
) -> Result<(), String> {
    guard(&webview)?;
    match mode.as_str() {
        "provider" => webprov::set_visible(&app, &state, true),
        "chat" => {
            // A7: HIDE the webview, never destroy it — the page must not
            // reload when the user flips between Chat and Provider. It is
            // destroyed later only by explicit Close, profile change, or the
            // >10 min idle sweep (never while an agent task runs).
            webprov::hide_if_any(&app, &state);
        }
        other => return Err(format!("unknown mode {other}")),
    }
    Ok(())
}

#[tauri::command]
pub fn ui_webview_rect(
    webview: Webview,
    app: AppHandle,
    state: State<'_, Arc<WebviewState>>,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
) -> Result<(), String> {
    guard(&webview)?;
    webprov::apply_rect(&app, &state, webprov::Rect { x, y, w, h });
    Ok(())
}

/// Re-fit the UI webview to the actual window (physical pixels). The webview
/// must track window resizes exactly: a stale, larger webview makes viewport
/// units (vw/vh) oversized, which pushed centered modals past the visible
/// window edge. Invoked from the Rust resize handler AND from the frontend's
/// own window-resize listener as an independent safety path.
#[tauri::command]
pub fn ui_sync_viewport(app: AppHandle) -> Result<(), String> {
    let Some(window) = app.get_window("main") else {
        return Err("main window missing".into());
    };
    let size = window.inner_size().map_err(|e| e.to_string())?;
    if let Some(wv) = app.get_webview("ui") {
        let _ = wv.set_size(Size::Physical(tauri::PhysicalSize::new(
            size.width.max(1),
            size.height.max(1),
        )));
        let _ = wv.set_position(Position::Physical(tauri::PhysicalPosition::new(0, 0)));
    }
    Ok(())
}

#[tauri::command]
pub fn ui_terminal_create(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    slot: State<'_, WorkspaceSlot>,
) -> Result<u32, String> {
    guard(&webview)?;
    // Hold the slot lock across spawn+registration. A workspace switch either
    // happens entirely before this terminal starts (new cwd) or entirely after
    // it is registered (the switch then kills it); it can never register a
    // session whose cwd belongs to a workspace the UI has already left.
    let slot_guard = slot.0.lock().unwrap();
    let ws = slot_guard
        .as_ref()
        .ok_or("open a workspace before starting the terminal")?;
    let cwd = ws.root().to_path_buf();
    crate::terminal::create(app, settings.get().shell, Some(cwd))
}

#[tauri::command]
pub fn ui_terminal_write(
    webview: Webview,
    term: State<'_, TermState>,
    id: u32,
    data: String,
) -> Result<(), String> {
    guard(&webview)?;
    crate::terminal::write(&term, id, &data)
}

#[tauri::command]
pub fn ui_terminal_resize(
    webview: Webview,
    term: State<'_, TermState>,
    id: u32,
    rows: u16,
    cols: u16,
) -> Result<(), String> {
    guard(&webview)?;
    crate::terminal::resize(&term, id, rows, cols)
}

#[tauri::command]
pub fn ui_terminal_kill(
    webview: Webview,
    term: State<'_, TermState>,
    id: u32,
) -> Result<(), String> {
    guard(&webview)?;
    crate::terminal::kill(&term, id)
}

#[cfg(not(mobile))]
#[tauri::command]
pub fn ui_task_manager_snapshot(
    webview: Webview,
    manager: State<'_, crate::task_manager::TaskManagerState>,
    term: State<'_, TermState>,
    provider: State<'_, Arc<WebviewState>>,
    active: State<'_, ActiveAgent>,
) -> Result<crate::task_manager::TaskManagerSnapshot, String> {
    guard(&webview)?;
    let active_agent_tasks = usize::from(active.0.lock().map_err(|_| "task state is unavailable")?.is_some());
    Ok(manager.snapshot(&term, provider.inner(), active_agent_tasks))
}

#[tauri::command]
pub fn ui_diagnostics_log(
    webview: Webview,
    level: String,
    source: String,
    message: String,
) -> Result<(), String> {
    guard(&webview)?;
    let level = match level.as_str() {
        "debug" | "info" | "log" | "warn" | "error" => level,
        _ => "log".into(),
    };
    let source: String = source
        .chars()
        .filter(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.'))
        .take(48)
        .collect();
    let message: String = message.chars().take(8 * 1024).collect();
    // A crashing render used to push the same window.error into the log dozens
    // of times a second, which read as random junk in the console. Collapse
    // identical bursts: keep the first line, swallow identical repeats inside
    // a 2s window, re-write every 25th repeat, summarize the burst when a
    // different message arrives.
    static DIAG_DEDUPE: std::sync::Mutex<crate::diag_dedupe::DiagDedupe> =
        std::sync::Mutex::new(crate::diag_dedupe::DiagDedupe::new());
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0);
    let key = format!("{level}\u{1}{source}\u{1}{message}");
    let mut dedupe = match DIAG_DEDUPE.lock() {
        Ok(lock) => lock,
        Err(poisoned) => poisoned.into_inner(),
    };
    match dedupe.record(&key, now_ms) {
        crate::diag_dedupe::DiagAction::Suppress => return Ok(()),
        crate::diag_dedupe::DiagAction::WriteWithBurst(times) => {
            let _ = crate::app_log::write(
                "frontend-console",
                &format!("previous message repeated {times} time(s)"),
            );
        }
        crate::diag_dedupe::DiagAction::Write => {}
    }
    drop(dedupe);
    crate::app_log::write(
        "frontend-console",
        &format!("[{level}] [{}] {message}", if source.is_empty() { "ui" } else { &source }),
    )
}

#[tauri::command]
pub fn ui_diagnostics_read(webview: Webview) -> Result<Value, String> {
    guard(&webview)?;
    let logs = crate::app_log::recent(500)?;
    Ok(json!({
        "log_path": crate::app_log::log_path(),
        "logs": logs,
        "previous_session_ended_uncleanly": crate::app_log::previous_session_ended_uncleanly(),
    }))
}

#[tauri::command]
pub fn ui_diagnostics_report(webview: Webview) -> Result<Value, String> {
    guard(&webview)?;
    let report = crate::app_log::create_report("user-requested")?;
    Ok(json!({
        "path": report.path,
        "content": report.content,
        "log_lines": report.log_lines,
    }))
}

/// AIQ-2: measured delivery timelines for recent browser-AI rounds, plus
/// p50/p95/max per delivery path. Metadata only — no prompt or reply text
/// ever leaves the ring. The page-clock segment (extraction/completion/push)
/// and the Rust-clock segment (receipt → transcript emit) are reported
/// separately because no cross-domain total is computed.
#[tauri::command]
pub fn ui_delivery_timelines(webview: Webview, app: AppHandle) -> Result<Value, String> {
    guard(&webview)?;
    let store = app.state::<Arc<crate::delivery::DeliveryTimelineStore>>();
    let snapshot = store.snapshot();
    let push = crate::delivery::stats_for(&snapshot, "push");
    let backstop = crate::delivery::stats_for(&snapshot, "backstop");
    let rejected = snapshot.iter().filter(|r| r.via == "rejected").count();
    Ok(json!({
        "timelines": snapshot,
        "stats": {
            "push": push,
            "backstop": backstop,
            "rejected_rounds": rejected,
        },
        "goal_ms": 1500,
    }))
}

/// AIQ-3A: capabilities for one (provider, model). Unknown when no evidence
/// exists — the registry never fabricates.
#[tauri::command]
pub fn aiq_capability_get(
    webview: Webview,
    app: AppHandle,
    provider_id: String,
    model: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let store = app.state::<Arc<crate::capability_registry::RegistryStore>>();
    let cap = store.get(&app, &provider_id, &model);
    Ok(serde_json::to_value(&cap).map_err(|e| e.to_string())?)
}

/// AIQ-3A: record USER-DECLARED capabilities (provenance forced; values are
/// validated; the file stays bounded).
#[tauri::command]
pub fn aiq_capability_set(
    webview: Webview,
    app: AppHandle,
    provider_id: String,
    model: String,
    patch: crate::capability_registry::CapabilityPatch,
) -> Result<Value, String> {
    guard(&webview)?;
    let store = app.state::<Arc<crate::capability_registry::RegistryStore>>();
    let updated = store.set_user_declared(&app, &provider_id, &model, &patch, crate::history::now_ms())?;
    Ok(serde_json::to_value(&updated).map_err(|e| e.to_string())?)
}

/// AIQ-3A: the whole registry plus a staleness flag per record.
#[tauri::command]
pub fn aiq_capability_list(webview: Webview, app: AppHandle) -> Result<Value, String> {
    guard(&webview)?;
    let store = app.state::<Arc<crate::capability_registry::RegistryStore>>();
    let now = crate::history::now_ms();
    let list: Vec<Value> = store
        .list(&app, now)
        .into_iter()
        .map(|cap| {
            let stale = cap.may_be_stale(now);
            let mut value = serde_json::to_value(&cap).map_err(|e| e.to_string())?;
            if let Some(obj) = value.as_object_mut() {
                obj.insert("may_be_stale".into(), json!(stale));
            }
            Ok(value)
        })
        .collect::<Result<Vec<_>, String>>()?;
    Ok(json!({ "records": list, "stale_after_days": crate::capability_registry::STALE_AFTER_DAYS }))
}

/// AIQ-3A: record model EXISTENCE learned from a provider's own model listing
/// (provider-reported provenance; availability only — no capability invented).
#[tauri::command]
pub fn aiq_capability_note_models(
    webview: Webview,
    app: AppHandle,
    provider_id: String,
    models: Vec<String>,
) -> Result<Value, String> {
    guard(&webview)?;
    let store = app.state::<Arc<crate::capability_registry::RegistryStore>>();
    let noted = store.note_discovered_models(&app, &provider_id, &models, crate::history::now_ms())?;
    Ok(json!({ "noted": noted }))
}

/// AIQ-3B: measurable context plan for a (provider, model) round. Capacity
/// comes only from the registry (provenance attached); history size comes
/// from the conversation's transcripts; token numbers are ESTIMATES.
#[tauri::command]
pub fn aiq_context_plan(
    webview: Webview,
    app: AppHandle,
    history: State<'_, Arc<HistoryStore>>,
    provider_id: String,
    model: String,
    conversation_id: Option<String>,
    system_chars: Option<usize>,
    thinking_level: Option<String>,
) -> Result<Value, String> {
    guard(&webview)?;
    let store = app.state::<Arc<crate::capability_registry::RegistryStore>>();
    let capabilities = store.get(&app, &provider_id, &model);
    let (conversation_chars, history_entries) = conversation_id
        .as_deref()
        .map(|id| history.conversation_stats(id))
        .unwrap_or((0, 0));
    let plan = crate::context_manager::build_plan(
        &provider_id,
        &model,
        conversation_id.as_deref(),
        Some(&capabilities),
        conversation_chars,
        history_entries,
        system_chars.unwrap_or(0),
        thinking_level.as_deref(),
        crate::history::now_ms(),
    );
    Ok(serde_json::to_value(&plan).map_err(|e| e.to_string())?)
}

/// AIQ-3B: inspect the deterministic extractive summary for a conversation
/// (what would be sent if the plan said "needs summary"). The original text
/// always stays in History; this is a preview, not a mutation.
#[tauri::command]
pub fn aiq_context_summary_preview(
    webview: Webview,
    history: State<'_, Arc<HistoryStore>>,
    conversation_id: String,
    keep_recent: Option<usize>,
) -> Result<Value, String> {
    guard(&webview)?;
    if !crate::history::valid_task_id(&conversation_id) {
        return Err("invalid conversation ID".into());
    }
    let keep = keep_recent.unwrap_or(6).clamp(1, 50);
    let entries: Vec<crate::context_manager::SummarizableEntry> = history
        .conversation_entries(&conversation_id)
        .into_iter()
        .map(|(kind, text)| crate::context_manager::SummarizableEntry { kind, text })
        .collect();
    let summary = crate::context_manager::summarize_conversation(&entries, keep);
    Ok(json!({
        "conversation_id": conversation_id,
        "entries_seen": entries.len(),
        "keep_recent": keep,
        "summary": summary,
        "estimate_tokens": crate::context_manager::estimate_tokens(summary.chars().count()),
        "source": "local-extractive-estimate",
    }))
}

/// Open the Neelima GitHub issue tracker for a critical error the user hit.
///
/// The frontend supplies only a short title and the raw error text; the URL is
/// assembled HERE so a compromised or buggy caller can never make Neelima open
/// an arbitrary address. The host and repository path are fixed constants and
/// the user-chosen strings travel only as percent-encoded query parameters.
/// The report body carries no log content by default — the user copies the log
/// separately (Privacy → review before sharing), so nothing is sent anywhere
/// without two explicit user actions.
#[tauri::command]
pub fn ui_issue_reporter_open(
    webview: Webview,
    app: AppHandle,
    title: String,
    detail: String,
) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;

    guard(&webview)?;

    const ISSUE_TRACKER: &str = "https://github.com/abhinavdatta/Neelima/issues";
    // GitHub rejects very long GET bodies; keep the prefill comfortable but bounded.
    const MAX_TITLE: usize = 120;
    const MAX_DETAIL: usize = 1800;

    let clean_title = printable_oneline(&title).chars().take(MAX_TITLE).collect::<String>();
    let clean_detail = printable_multiline(&detail).chars().take(MAX_DETAIL).collect::<String>();

    let mut body = String::with_capacity(clean_detail.len() + 512);
    body.push_str("## What went wrong\n\n");
    body.push_str(&clean_detail);
    body.push_str("\n\n## Environment\n\n");
    body.push_str(&format!("- Neelima: v{}\n", env!("CARGO_PKG_VERSION")));
    body.push_str(&format!("- OS: {} ({})\n", std::env::consts::OS, std::env::consts::ARCH));
    body.push_str(&format!(
        "- Reported at: {} (local time, unix ms {})\n",
        local_timestamp(),
        timestamp_unix_ms()
    ));
    body.push_str("\n## Steps to reproduce\n\n1. \n\n## Notes\n\n(Paste the copied error log below if it helps — remove anything you do not want to share first.)\n");

    let url = format!(
        "{}/new?title={}&body={}",
        ISSUE_TRACKER,
        percent_encode(&clean_title),
        percent_encode(&body)
    );
    // Defense in depth: the format! above could only produce this host, but a
    // re-check keeps the guarantee true even if this code is refactored later.
    if !url.starts_with(ISSUE_TRACKER) {
        return Err("refusing to open an unexpected issue-tracker address".into());
    }
    app.opener()
        .open_url(url.clone(), None::<&str>)
        .map_err(|error| format!("could not open the browser: {error}"))?;
    Ok(url)
}

fn printable_oneline(value: &str) -> String {
    let collapsed: String = value
        .chars()
        .map(|character| if character.is_control() { ' ' } else { character })
        .collect();
    collapsed.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn printable_multiline(value: &str) -> String {
    value
        .chars()
        .filter(|character| !character.is_control() || *character == '\n')
        .collect()
}

/// Percent-encode a query component: everything outside the RFC 3986
/// unreserved set is escaped, including '&' and '=' so the prefill cannot
/// inject extra parameters.
fn percent_encode(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(*byte as char);
            }
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}

fn timestamp_unix_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default()
}

/// A local wall-clock timestamp without pulling in a date library: the log
/// format uses unix milliseconds elsewhere, so the ISO date here is derived
/// from the same clock with a plain civil-from-days conversion.
fn local_timestamp() -> String {
    let millis = timestamp_unix_ms();
    let secs = (millis / 1000) as i64;
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // Civil-from-days (Howard Hinnant's algorithm) for a UTC date; the label
    // says UTC rather than pretending a timezone the app cannot know.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02} UTC",
        y,
        m,
        d,
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

#[tauri::command]
pub fn ui_checkpoint_list(
    webview: Webview,
    gate: State<'_, Arc<crate::checkpoints::CheckpointGate>>,
    slot: State<'_, WorkspaceSlot>,
) -> Result<Vec<crate::checkpoints::Checkpoint>, String> {
    guard(&webview)?;
    // This reads the same Git repository a worker snapshot may be writing, so
    // it takes the gate. It fails fast rather than waiting on the window
    // thread: the alternative is a freeze behind a long snapshot.
    let _lease = gate.begin(|| None)?;
    let ws = ws_from(&slot)?;
    crate::checkpoints::list(&ws)
}

#[tauri::command]
pub async fn ui_checkpoint_create(
    webview: Webview,
    gate: State<'_, Arc<crate::checkpoints::CheckpointGate>>,
    agent: State<'_, crate::agent::ActiveAgent>,
    slot: State<'_, WorkspaceSlot>,
    label: String,
) -> Result<crate::checkpoints::Checkpoint, String> {
    guard(&webview)?;
    let ws = ws_from(&slot)?;
    // The Git work runs on the blocking pool. A cold snapshot of a large
    // workspace takes minutes; running it on the window thread froze the whole
    // window for that time (.tmp/diag-sync: 107.8 s, 1474/1476 pings hung).
    crate::checkpoints::run_off_thread(
        Arc::clone(&gate),
        || {
            crate::checkpoints::task_conflict_message(
                &agent.0,
                "cannot create a manual checkpoint while a task is active",
            )
        },
        move || crate::checkpoints::snapshot(&ws, &label),
    )
    .await
}

#[tauri::command]
pub fn ui_checkpoint_restore_preview(
    webview: Webview,
    gate: State<'_, Arc<crate::checkpoints::CheckpointGate>>,
    slot: State<'_, WorkspaceSlot>,
    agent: State<'_, crate::agent::ActiveAgent>,
    id: String,
) -> Result<crate::checkpoints::RestorePreview, String> {
    guard(&webview)?;
    let _lease = gate.begin(|| {
        crate::checkpoints::task_conflict_message(
            &agent.0,
            "stop the active task before restoring a checkpoint",
        )
    })?;
    let ws = ws_from(&slot)?;
    crate::checkpoints::restore_preview(&ws, &id)
}

#[tauri::command]
pub async fn ui_checkpoint_restore(
    webview: Webview,
    gate: State<'_, Arc<crate::checkpoints::CheckpointGate>>,
    slot: State<'_, WorkspaceSlot>,
    agent: State<'_, crate::agent::ActiveAgent>,
    id: String,
) -> Result<crate::checkpoints::RestoreResult, String> {
    guard(&webview)?;
    let ws = ws_from(&slot)?;
    // Restore is destructive and also snapshots a pre-restore backup, so it is
    // the longest checkpoint path. It runs on the blocking pool for the same
    // reason as create: the window must stay responsive throughout.
    crate::checkpoints::run_off_thread(
        Arc::clone(&gate),
        || {
            crate::checkpoints::task_conflict_message(
                &agent.0,
                "stop the active task before restoring a checkpoint",
            )
        },
        move || crate::checkpoints::restore(&ws, &id),
    )
    .await
}

#[tauri::command]
pub fn ui_history_tasks(
    webview: Webview,
    history: State<'_, Arc<HistoryStore>>,
) -> Result<Value, String> {
    guard(&webview)?;
    Ok(json!(history.list_tasks(100)))
}

#[tauri::command]
pub fn ui_history_open(
    webview: Webview,
    history: State<'_, Arc<HistoryStore>>,
    task_id: String,
) -> Result<Vec<TranscriptEntry>, String> {
    guard(&webview)?;
    history.read_transcript(&task_id, 400)
}

/// Open a whole conversation as one history: every task record that shares
/// the conversation id (legacy conversations may hold several) plus their
/// merged transcript in chronological order. This is the read path that
/// keeps one conversation looking like one conversation in the UI.
#[tauri::command]
pub fn ui_history_open_conversation(
    webview: Webview,
    history: State<'_, Arc<HistoryStore>>,
    conversation_id: String,
) -> Result<crate::history::ConversationTranscript, String> {
    guard(&webview)?;
    history.read_conversation(&conversation_id, 400)
}

/// Transcript-level search: tasks whose persisted entries mention the query
/// (case-insensitive), newest first. Title/workspace search stays in
/// `ui_search_tasks`; this powers association views such as the Checkpoints
/// page linking a checkpoint id back to the discussions that mention it.
#[tauri::command]
pub fn ui_history_search_transcripts(
    webview: Webview,
    history: State<'_, Arc<HistoryStore>>,
    q: String,
) -> Result<Value, String> {
    guard(&webview)?;
    Ok(json!(history.find_tasks_mentioning(&q, 200, 400)))
}

#[tauri::command]
pub fn ui_search_tasks(
    webview: Webview,
    history: State<'_, Arc<HistoryStore>>,
    q: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let ql = q.to_lowercase();
    let matches: Vec<_> = history
        .list_tasks(500)
        .into_iter()
        .filter(|m| {
            m.title.to_lowercase().contains(&ql) || m.workspace.to_lowercase().contains(&ql)
        })
        .collect();
    Ok(json!(matches))
}

#[tauri::command]
pub fn ui_task_rename(
    webview: Webview,
    history: State<'_, Arc<HistoryStore>>,
    id: String,
    title: String,
) -> Result<Value, String> {
    guard(&webview)?;
    if !crate::history::valid_task_id(&id) {
        return Err("invalid task ID".into());
    }
    let clean = title.trim();
    if clean.is_empty() || clean.len() > 80 {
        return Err("title must be 1..=80 chars".into());
    }
    let dir = history.task_dir(&id);
    if !dir.exists() {
        return Err("task not found".into());
    }
    let meta_path = dir.join("meta.json");
    let bytes = std::fs::read(&meta_path).map_err(|e| e.to_string())?;
    let mut meta: TaskMeta =
        serde_json::from_slice(&bytes).map_err(|e| format!("failed to read task meta: {e}"))?;
    meta.title = clean.to_string();
    history.update_task(&meta).map_err(|e| e.to_string())?;
    Ok(json!({"id": id, "title": clean}))
}

#[tauri::command]
pub fn ui_task_delete(
    webview: Webview,
    history: State<'_, Arc<HistoryStore>>,
    active: State<'_, ActiveAgent>,
    id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    // BUG-0008: deleting the record a running agent is appending to would let
    // the next append recreate the directory and the finalize rewrite its
    // metadata — a zombie conversation. Refuse; the user can stop the task
    // first, then delete.
    if let Some(message) = crate::agent::deletion_blocked(
        &active,
        &[id.as_str()],
        "stop the active task before deleting this conversation",
    ) {
        return Err(message);
    }
    history.delete_task(&id)?;
    Ok(json!({"removed": id}))
}

#[tauri::command]
pub fn ui_diff_get(
    webview: Webview,
    history: State<'_, Arc<HistoryStore>>,
    task_id: String,
    entry_id: u64,
) -> Result<Value, String> {
    guard(&webview)?;
    let entries = history.read_transcript(&task_id, 1000)?;
    let entry = entries
        .iter()
        .find(|e| e.id == entry_id)
        .ok_or("entry not found")?;
    if let Some(d) = &entry.diff {
        return Ok(json!({"path": d.path, "old": d.old, "new": d.new}));
    }
    Err("entry has no diff".into())
}

fn skill_root(
    app: &AppHandle,
    slot: &WorkspaceSlot,
    location: &str,
) -> Result<std::path::PathBuf, String> {
    match location {
        "app" => {
            let base = app.path().app_config_dir().map_err(|e| e.to_string())?;
            let root = base.join("skills");
            crate::skills::validate_root_under(&base, &root)?;
            Ok(root)
        }
        "workspace" => {
            let base = ws_from(slot)?.root().to_path_buf();
            let root = base.join(".neelima").join("skills");
            crate::skills::validate_root_under(&base, &root)?;
            Ok(root)
        }
        _ => Err("skill location must be app or workspace".into()),
    }
}

/// Local authoring is app-library-only. No caller-supplied location or path
/// reaches the filesystem: the root is resolved here, and relative file names
/// are validated by `skills`.
fn app_skill_root(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let root = base.join("skills");
    crate::skills::validate_root_under(&base, &root)?;
    Ok(root)
}

#[tauri::command]
pub fn ui_skills_list(
    webview: Webview,
    app: AppHandle,
    slot: State<'_, WorkspaceSlot>,
) -> Result<Vec<crate::skills::InstalledSkill>, String> {
    guard(&webview)?;
    let mut skills = crate::skills::installed(&skill_root(&app, &slot, "app")?, "app")?;
    if slot.0.lock().unwrap().is_some() {
        skills.extend(crate::skills::installed(
            &skill_root(&app, &slot, "workspace")?,
            "workspace",
        )?);
    }
    Ok(skills)
}

#[tauri::command]
pub async fn ui_skill_preview(
    webview: Webview,
    app: AppHandle,
    slot: State<'_, WorkspaceSlot>,
    repo_url: String,
    branch: String,
    path: String,
    location: String,
) -> Result<crate::skills::SkillPreview, String> {
    guard(&webview)?;
    let root = skill_root(&app, &slot, &location)?;
    crate::skills::preview(&repo_url, &branch, &path, &root).await
}

#[tauri::command]
pub async fn ui_skill_install(
    webview: Webview,
    app: AppHandle,
    slot: State<'_, WorkspaceSlot>,
    preview: crate::skills::SkillPreview,
    location: String,
    replace_existing: bool,
) -> Result<crate::skills::InstalledSkill, String> {
    guard(&webview)?;
    let root = skill_root(&app, &slot, &location)?;
    let mut result = crate::skills::install(&preview, &root, replace_existing).await?;
    result.location = location;
    Ok(result)
}

#[tauri::command]
pub fn ui_skill_set_enabled(
    webview: Webview,
    app: AppHandle,
    slot: State<'_, WorkspaceSlot>,
    location: String,
    id: String,
    enabled: bool,
) -> Result<(), String> {
    guard(&webview)?;
    crate::skills::set_enabled(&skill_root(&app, &slot, &location)?, &id, enabled)
}

#[tauri::command]
pub fn ui_skill_uninstall(
    webview: Webview,
    app: AppHandle,
    slot: State<'_, WorkspaceSlot>,
    location: String,
    id: String,
) -> Result<(), String> {
    guard(&webview)?;
    crate::skills::uninstall(&skill_root(&app, &slot, &location)?, &id)
}

#[tauri::command]
pub fn ui_skill_reveal(
    webview: Webview,
    app: AppHandle,
    slot: State<'_, WorkspaceSlot>,
    location: String,
    id: String,
) -> Result<(), String> {
    guard(&webview)?;
    crate::skills::safe_skill_id(&id)?;
    let dir = skill_root(&app, &slot, &location)?.join(&id);
    if !dir.join(".neelima-skill.json").is_file() {
        return Err("installed skill not found".into());
    }
    #[cfg(windows)]
    {
        crate::procspawn::hidden_std("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        crate::procspawn::hidden_std("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        crate::procspawn::hidden_std("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn ui_skill_update_preview(
    webview: Webview,
    app: AppHandle,
    slot: State<'_, WorkspaceSlot>,
    location: String,
    id: String,
) -> Result<crate::skills::SkillPreview, String> {
    guard(&webview)?;
    crate::skills::safe_skill_id(&id)?;
    let root = skill_root(&app, &slot, &location)?;
    let list = crate::skills::installed(&root, &location)?;
    let skill = list
        .into_iter()
        .find(|s| s.id == id)
        .ok_or("installed skill not found")?;
    crate::skills::ensure_updatable(&skill)?;
    crate::skills::preview(
        &format!("https://github.com/{}", skill.source_repo),
        &skill.branch,
        &skill.source_path,
        &root,
    )
    .await
}

/// Detach an app-library GitHub skill into local ownership. The library root
/// is resolved here; the frontend supplies only a skill id and cannot name a
/// filesystem root, so workspace skills are structurally out of reach. Rust
/// re-reads the installed manifest and re-checks its origin, so this command
/// never trusts a client claim about ownership.
#[tauri::command]
pub fn ui_skill_detach(webview: Webview, app: AppHandle, id: String) -> Result<(), String> {
    guard(&webview)?;
    crate::skills::detach_to_local(&app_skill_root(&app)?, &id)
}

#[tauri::command]
pub fn ui_skill_read(
    webview: Webview,
    app: AppHandle,
    slot: State<'_, WorkspaceSlot>,
    location: String,
    id: String,
) -> Result<String, String> {
    guard(&webview)?;
    crate::skills::read_skill(&skill_root(&app, &slot, &location)?, &id)
}

#[tauri::command]
pub fn ui_skill_local_create(
    webview: Webview,
    app: AppHandle,
    files: std::collections::BTreeMap<String, String>,
) -> Result<crate::skills::InstalledSkill, String> {
    guard(&webview)?;
    crate::skills::create_local(&app_skill_root(&app)?, &files)
}

/// Drop a pending web consent whose 300 s window elapsed. Expiry is a no-op
/// when a local/manual exchange is running, and performs no transmission.
fn reap_expired_consent(app: &AppHandle, authoring: &skill_author::AuthoringSlot) {
    if let Some(request_id) = authoring.expire_if_due(tokio::time::Instant::now()) {
        skill_author::emit(app, &request_id, "expired", json!({}));
    }
}

/// Start one isolated authoring exchange. The caller supplies only a
/// description and an allowed provider id; Rust issues the request ID. No
/// mode, workspace, output path, tool flag or save destination is accepted.
/// Web providers stop at an isolated consent slot: no provider is built and no
/// webview or network capability is reachable from that branch.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn ui_skill_author_start(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    adapters: State<'_, AdaptersState>,
    session: State<'_, crate::session_mode::SessionModeState>,
    active: State<'_, ActiveAgent>,
    relay: State<'_, Arc<crate::providers::RelaySlot>>,
    webview_state: State<'_, Arc<WebviewState>>,
    authoring: State<'_, Arc<skill_author::AuthoringSlot>>,
    description: String,
    provider_id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    reap_expired_consent(&app, authoring.inner());
    skill_author::validate_description(&description)?;

    let is_web = provider_id.starts_with("web:");
    let web_consent = if is_web {
        skill_author::require_coding_mode(session.get())?;
        let settings_snapshot = settings.get();
        let adapters_snapshot = adapters.list.lock().unwrap().clone();
        Some(skill_author::prepare_web_consent(
            &settings_snapshot,
            &adapters_snapshot,
            &provider_id,
            &description,
        )?)
    } else {
        // Local/manual authoring stays available in every mode (decision 2A).
        skill_author::provider_allowed(&provider_id)?;
        None
    };

    // Lock order is active -> authoring, matching task start; the web branch
    // nests the session-mode lock between them (active -> mode -> slot).
    // Holding the active-task guard across begin() makes the task/authoring
    // exclusion atomic in both directions.
    let active_guard = active.0.lock().unwrap();
    skill_author::check_authoring_start(active_guard.is_some())?;
    let request_id = skill_author::new_request_id();
    let cancel = if let Some(consent) = web_consent.as_ref() {
        // The Coding check and the slot insertion hold the session-mode lock,
        // so `ui_mode_session_set` cannot land between them and leave a pending
        // consent under a stale mode. Lock order stays active -> mode -> slot.
        skill_author::reserve_web_consent(
            authoring.inner(),
            session.inner(),
            &request_id,
            consent.clone(),
            tokio::time::Instant::now(),
        )?;
        None
    } else {
        Some(authoring.begin(&request_id)?)
    };
    drop(active_guard);

    if let Some(consent) = web_consent {
        // One server-side timer, guarded by the server-issued ID. A newer
        // consent has a different ID, so this timer can only clear its own.
        let deadline = tokio::time::Instant::now() + skill_author::CONSENT_TTL;
        let slot = authoring.inner().clone();
        let timer_app = app.clone();
        let timer_id = request_id.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep_until(deadline).await;
            if slot.expire_at(&timer_id, tokio::time::Instant::now()) {
                skill_author::emit(&timer_app, &timer_id, "expired", json!({}));
            }
        });
        let provider = json!({
            "profile_id": consent.profile_id,
            "name": consent.provider_name,
            "url": consent.effective_url,
            "adapter": consent.adapter_name,
        });
        return Ok(json!({
            "request_id": request_id,
            "status": "awaiting_consent",
            "provider": provider,
            "prompt": consent.prompt,
            "new_chat": consent.has_new_chat,
            "requires_acknowledgement": !consent.has_new_chat,
            "consent_expires_in_ms": skill_author::CONSENT_TTL.as_millis() as u64,
        }));
    }

    let cancel = cancel.expect("local/manual start reserves a cancellation signal");
    let settings_snapshot = settings.get();
    let provider =
        match build_authoring_provider(&app, &settings_snapshot, relay.inner(), &provider_id) {
            Ok(provider) => provider,
            Err(error) => {
                authoring.finish(&request_id);
                return Err(error);
            }
        };

    let slot = authoring.inner().clone();
    let state = webview_state.inner().clone();
    let run_app = app.clone();
    let run_request_id = request_id.clone();
    let run_provider_id = provider_id.clone();
    tauri::async_runtime::spawn(async move {
        skill_author::run(
            run_app,
            provider,
            run_provider_id,
            description,
            run_request_id,
            cancel,
            slot,
            state,
        )
        .await;
    });

    Ok(json!({ "request_id": request_id, "status": "started" }))
}

/// Record the one-shot current-conversation acknowledgement for exactly one
/// pending consent. This never transmits anything and is never persisted.
#[tauri::command]
pub fn ui_skill_author_acknowledge(
    webview: Webview,
    app: AppHandle,
    authoring: State<'_, Arc<skill_author::AuthoringSlot>>,
    request_id: String,
) -> Result<(), String> {
    guard(&webview)?;
    reap_expired_consent(&app, authoring.inner());
    authoring.acknowledge(&request_id)
}

/// Validate and consume a prepared web consent, then start the web authoring
/// run (3S-4b-2). Coding mode, the provider configuration, the acknowledgement
/// and the 300 s deadline are checked and the consent is consumed as one
/// ordered decision under the session-mode lock, and the exact adapter that was
/// validated is captured inside that same decision. On approval the request
/// moves to `Preparing`, the silent provider is constructed from the approved
/// snapshot, execution is spawned and `status: "started"` is returned. The
/// consent itself is one-shot: a second confirm is refused.
#[tauri::command]
pub fn ui_skill_author_confirm(
    webview: Webview,
    app: AppHandle,
    settings: State<'_, SettingsStore>,
    adapters: State<'_, AdaptersState>,
    session: State<'_, crate::session_mode::SessionModeState>,
    hub: State<'_, Arc<BridgeHub>>,
    webview_state: State<'_, Arc<WebviewState>>,
    authoring: State<'_, Arc<skill_author::AuthoringSlot>>,
    request_id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    reap_expired_consent(&app, authoring.inner());

    // Mode, configuration, deadline and consent consumption are one ordered
    // decision. The mode lock is taken first, then the settings and adapter
    // locks stay held for the whole critical section, so the configuration
    // validated is the configuration in force at consumption. Lock order:
    // mode -> settings -> adapters -> authoring-slot. No path acquires the
    // settings lock while holding the mode lock, so the order has no reverse
    // edge.
    let now = tokio::time::Instant::now();
    let (authorized, approved_adapter) = session.inner().locked(|mode| {
        settings.with_locked(|current_settings| {
            let adapters_guard = adapters.list.lock().unwrap();
            let outcome = skill_author::authorize_web_consent_locked(
                authoring.inner(),
                *mode,
                &request_id,
                now,
                current_settings,
                &adapters_guard,
            );
            // Capture the exact adapter that was validated, still inside the
            // critical section, so execution cannot be pointed at a different
            // adapter that appears after authorization.
            let adapter = match &outcome {
                Ok(skill_author::ConsentAuthorization::Approved(consent)) => adapters_guard
                    .iter()
                    .find(|adapter| adapter.id == consent.snapshot.adapter_id)
                    .cloned(),
                _ => None,
            };
            (outcome, adapter)
        })
    });

    let consent = match authorized {
        Ok(skill_author::ConsentAuthorization::Approved(consent)) => consent,
        Ok(skill_author::ConsentAuthorization::Expired(expired_id)) => {
            skill_author::emit(&app, &expired_id, "expired", json!({}));
            return Err(
                "consent_expired: the 300 s consent window elapsed before confirmation".into(),
            );
        }
        Ok(skill_author::ConsentAuthorization::Invalidated {
            request_id: invalidated,
            reason,
            error,
        }) => {
            skill_author::emit(
                &app,
                &invalidated,
                "invalidated",
                json!({ "reason": reason }),
            );
            return Err(error);
        }
        Err(error) => return Err(error),
    };
    let Some(mut adapter) = approved_adapter else {
        authoring.inner().finish(&request_id);
        return Err(
            "provider_configuration_changed: the authorized adapter is no longer available".into(),
        );
    };
    // The user consented to the profile's effective URL, which may override the
    // adapter default. The provider must mount exactly that URL; it was already
    // checked against the adapter's allowed domain during validation.
    adapter.url = consent.snapshot.effective_url.clone();
    let Some(cancel) = authoring.inner().cancel_signal(&request_id) else {
        authoring.inner().finish(&request_id);
        return Err("authoring_cancelled: the request ended before execution started".into());
    };

    let snapshot = consent.snapshot.clone();
    skill_author::emit(
        &app,
        &request_id,
        "authorized",
        json!({ "provider": snapshot.provider_name, "profile_id": snapshot.profile_id }),
    );

    // 3S-4b-2: execution starts only after the atomic authorization above. The
    // provider is built from the approved snapshot and the validated adapter;
    // it is silent (no normal request-registry or task-ledger entry).
    let provider = crate::webprov::WebProvider::new_authoring(
        app.clone(),
        snapshot.profile_id.clone(),
        adapter,
        hub.inner().clone(),
        webview_state.inner().clone(),
    );
    let run_app = app.clone();
    let run_slot = authoring.inner().clone();
    let run_state = webview_state.inner().clone();
    let run_request_id = request_id.clone();
    tauri::async_runtime::spawn(async move {
        skill_author::run_web(
            run_app,
            provider,
            consent,
            run_request_id,
            cancel,
            run_slot,
            run_state,
        )
        .await;
    });

    Ok(json!({
        "request_id": request_id,
        "status": "started",
        "provider": {
            "profile_id": snapshot.profile_id,
            "name": snapshot.provider_name,
            "url": snapshot.effective_url,
            "adapter": snapshot.adapter_name,
        },
        "prompt": snapshot.prompt,
    }))
}

#[tauri::command]
pub fn ui_skill_author_cancel(
    webview: Webview,
    app: AppHandle,
    webview_state: State<'_, Arc<WebviewState>>,
    authoring: State<'_, Arc<skill_author::AuthoringSlot>>,
    request_id: String,
) -> Result<(), String> {
    guard(&webview)?;
    reap_expired_consent(&app, authoring.inner());
    // Cancellation is deliberately idempotent: dialog teardown must never fail
    // and a cancel can never transmit. A pending consent is simply released.
    if let Some(cancelled) = authoring.cancel(&request_id) {
        cancelled.cancel.notify_waiters();
        // Revoke the webview lease now. A runner still blocked in a page RPC
        // then fails its submission-start guard and cannot clean up (or send
        // through) a newer request's provider window.
        webprov::release_webview(&app, webview_state.inner(), &request_id);
        skill_author::emit(
            &app,
            &request_id,
            "cancelled",
            json!({ "committed": cancelled.committed }),
        );
    }
    Ok(())
}

#[tauri::command]
pub fn ui_skill_author_reply(
    webview: Webview,
    app: AppHandle,
    relay: State<'_, Arc<crate::providers::RelaySlot>>,
    authoring: State<'_, Arc<skill_author::AuthoringSlot>>,
    request_id: String,
    text: String,
) -> Result<(), String> {
    guard(&webview)?;
    reap_expired_consent(&app, authoring.inner());
    if !matches!(
        authoring.phase(&request_id),
        Some(AuthoringPhase::AwaitingReply)
    ) {
        return Err("no authoring request is waiting for a reply".into());
    }
    if text.len() > skill_author::MAX_REPLY_BYTES {
        return Err(format!(
            "authoring reply is too large ({} bytes; maximum {})",
            text.len(),
            skill_author::MAX_REPLY_BYTES
        ));
    }
    if !relay.deliver(text) {
        return Err("no manual authoring relay is active".into());
    }
    Ok(())
}

#[tauri::command]
pub fn ui_skill_local_save(
    webview: Webview,
    app: AppHandle,
    id: String,
    files: std::collections::BTreeMap<String, String>,
    expected_updated_at: u64,
) -> Result<crate::skills::InstalledSkill, String> {
    guard(&webview)?;
    crate::skills::save_local(&app_skill_root(&app)?, &id, &files, expected_updated_at)
}

#[tauri::command]
pub fn ui_skill_local_files(
    webview: Webview,
    app: AppHandle,
    id: String,
) -> Result<Vec<crate::skills::SkillFile>, String> {
    guard(&webview)?;
    crate::skills::local_files(&app_skill_root(&app)?, &id)
}

#[tauri::command]
pub fn ui_skill_file_read(
    webview: Webview,
    app: AppHandle,
    id: String,
    path: String,
) -> Result<String, String> {
    guard(&webview)?;
    crate::skills::read_local_file(&app_skill_root(&app)?, &id, &path)
}

#[tauri::command]
/// Sound effects: list the user's app-data folder. Every entry is a plain
/// audio file name; the folder is created on first use.
pub fn ui_sound_effects_list(app: AppHandle, webview: Webview) -> Result<crate::sound::SoundList, String> {
    guard(&webview)?;
    crate::sound::list_sound_files(&app)
}

/// One sound file as base64. The webview decodes it with the Web Audio API, so
/// the bytes never become a URL the page could fetch.
#[tauri::command]
pub fn ui_sound_effect_data(app: AppHandle, webview: Webview, file: String) -> Result<String, String> {
    guard(&webview)?;
    crate::sound::read_sound_file(&app, &file)
}

#[tauri::command]
pub fn ui_sound_effects_open_folder(app: AppHandle, webview: Webview) -> Result<(), String> {
    guard(&webview)?;
    crate::sound::open_sound_folder(&app)
}

#[tauri::command]
pub fn ui_open_github(webview: Webview, url: String) -> Result<(), String> {
    guard(&webview)?;
    let parsed = validate_github_url(&url)?;
    #[cfg(windows)]
    {
        crate::procspawn::hidden_std("rundll32")
            .arg("url.dll,FileProtocolHandler")
            .arg(parsed.as_str())
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        crate::procspawn::hidden_std("open")
            .arg(parsed.as_str())
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        crate::procspawn::hidden_std("xdg-open")
            .arg(parsed.as_str())
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn validate_github_url(url: &str) -> Result<tauri::Url, String> {
    let parsed = tauri::Url::parse(url).map_err(|_| "invalid GitHub URL")?;
    if parsed.scheme() != "https"
        || parsed.host_str() != Some("github.com")
        || !matches!(parsed.port(), None | Some(443))
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("only HTTPS github.com links on the default port can be opened".into());
    }
    Ok(parsed)
}

#[tauri::command]
pub fn ui_app_info(webview: Webview, settings: State<'_, SettingsStore>) -> Result<Value, String> {
    guard(&webview)?;
    Ok(json!({
        "name": "Neelima",
        "version": env!("CARGO_PKG_VERSION"),
        "tauri": tauri::VERSION,
        "settings_path": settings.path().to_string_lossy(),
        "os": std::env::consts::OS,
    }))
}

#[tauri::command]
pub fn ui_wallpaper_color(webview: Webview) -> Result<Option<String>, String> {
    guard(&webview)?;
    Ok(crate::wallpaper_color::color())
}

#[cfg(test)]
mod file_preview_tests {
    use super::{
        read_workspace_file_preview, read_workspace_file_text, rename_workspace_file,
        validate_new_file_name, write_workspace_file, FILE_EDIT_MAX_BYTES,
    };
    use crate::workspace::Workspace;
    use serde_json::Value;
    use std::fs;

    fn workspace(name: &str) -> Workspace {
        let path =
            std::env::temp_dir().join(format!("neelima-preview-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        Workspace::open(&path).unwrap()
    }

    #[test]
    fn preview_returns_only_relative_path_and_bounded_text() {
        let ws = workspace("bounded");
        let file = ws.root().join("notes.txt");
        fs::write(
            &file,
            (0..700)
                .map(|line| format!("line {line:03}\n"))
                .collect::<String>(),
        )
        .unwrap();
        let preview = read_workspace_file_preview(&ws, "notes.txt", 0).unwrap();
        assert_eq!(preview["path"], "notes.txt");
        assert!(!preview["path"]
            .as_str()
            .unwrap()
            .contains(&ws.root().to_string_lossy().to_string()));
        assert!(preview["content"].as_str().unwrap().len() <= 32 * 1024);
        assert!(preview["content"].as_str().unwrap().contains("line 000"));
        assert_eq!(preview["has_more"], true);
        fs::remove_dir_all(ws.root()).ok();
    }

    #[test]
    fn preview_reads_requested_line_window_and_rejects_unsupported_or_escaping_paths() {
        let ws = workspace("window");
        fs::write(ws.root().join("notes.md"), "zero\none\ntwo\n").unwrap();
        let page = read_workspace_file_preview(&ws, "notes.md", 1).unwrap();
        assert!(page["content"].as_str().unwrap().contains("one"));
        assert!(!page["content"].as_str().unwrap().contains("zero"));
        assert!(read_workspace_file_preview(&ws, "../outside.txt", 0).is_err());
        fs::write(ws.root().join("archive.pdf"), b"%PDF-1.7\0binary").unwrap();
        let error = read_workspace_file_preview(&ws, "archive.pdf", 0).unwrap_err();
        assert!(error.contains("Attach files"));
        fs::remove_dir_all(ws.root()).ok();
    }

    #[test]
    fn preview_refuses_binary_text_extension_and_directories() {
        let ws = workspace("binary");
        fs::write(ws.root().join("bad.txt"), b"not text\0secret").unwrap();
        assert!(read_workspace_file_preview(&ws, "bad.txt", 0).is_err());
        fs::create_dir_all(ws.root().join("folder")).unwrap();
        let error = read_workspace_file_preview(&ws, "folder", 0).unwrap_err();
        assert!(error.contains("Select a file"));
        fs::remove_dir_all(ws.root()).ok();
    }

    /// SEC-002 F-02: every renderer-facing read goes through the credential
    /// policy. `secrets.json` sorts under an allowlisted text extension, so the
    /// type gate alone used to hand its bytes to JavaScript.
    #[test]
    fn renderer_reads_refuse_credential_material() {
        let ws = workspace("sensitive-renderer");
        fs::write(ws.root().join("secrets.json"), "{\"token\":\"secret\"}\n").unwrap();
        fs::write(ws.root().join("notes.txt"), "ordinary\n").unwrap();

        for error in [
            read_workspace_file_preview(&ws, "secrets.json", 0).unwrap_err(),
            read_workspace_file_text(&ws, "secrets.json").unwrap_err(),
            write_workspace_file(&ws, "secrets.json", "x", "{\"token\":\"secret\"}\n").unwrap_err(),
        ] {
            assert!(error.contains("credential"), "{error}");
        }
        assert_eq!(
            fs::read_to_string(ws.root().join("secrets.json")).unwrap(),
            "{\"token\":\"secret\"}\n",
            "the refusal must happen before a write"
        );
        // Ordinary text keeps working: the fix must not break the editor.
        assert!(read_workspace_file_text(&ws, "notes.txt").is_ok());
        fs::remove_dir_all(ws.root()).ok();
    }

    /// The typed alias is not the file: a link named `plain.txt` that resolves
    /// to `.env` is refused by the resolved-path half of the rule.
    #[test]
    fn renderer_reads_refuse_a_symlink_alias_of_a_secret() {
        let ws = workspace("sensitive-alias");
        fs::write(ws.root().join(".env"), "TOKEN=abcdefghijklmnop\n").unwrap();
        if link_file(&ws.root().join(".env"), &ws.root().join("plain.txt")).is_err() {
            eprintln!("skipped: this environment cannot create symlinks");
            fs::remove_dir_all(ws.root()).ok();
            return;
        }
        let error = read_workspace_file_text(&ws, "plain.txt").unwrap_err();
        assert!(error.contains("credential"), "{error}");
        fs::remove_dir_all(ws.root()).ok();
    }

    #[cfg(windows)]
    fn link_file(target: &std::path::Path, at: &std::path::Path) -> std::io::Result<()> {
        std::os::windows::fs::symlink_file(target, at)
    }

    #[cfg(not(windows))]
    fn link_file(target: &std::path::Path, at: &std::path::Path) -> std::io::Result<()> {
        std::os::unix::fs::symlink(target, at)
    }

    #[test]
    fn exact_page_boundary_reports_more_only_when_a_next_line_exists() {
        let ws = workspace("boundary");
        let exactly = (0..300)
            .map(|line| format!("line {line}\n"))
            .collect::<String>();
        fs::write(ws.root().join("exact.txt"), &exactly).unwrap();
        fs::write(ws.root().join("more.txt"), format!("{exactly}extra\n")).unwrap();
        assert_eq!(
            read_workspace_file_preview(&ws, "exact.txt", 0).unwrap()["has_more"],
            false
        );
        assert_eq!(
            read_workspace_file_preview(&ws, "more.txt", 0).unwrap()["has_more"],
            true
        );
        assert_eq!(
            read_workspace_file_preview(&ws, "more.txt", 300).unwrap()["has_more"],
            false
        );
        fs::remove_dir_all(ws.root()).ok();
    }

    /// Phase 3M live defect: the reader's AI-facing "[N lines read from line X]"
    /// trailer was rendered inside the user-facing preview body.
    #[test]
    fn preview_body_excludes_the_reader_trailer() {
        let ws = workspace("trailer");
        fs::write(ws.root().join("note.md"), "one\ntwo\n").unwrap();
        fs::write(ws.root().join("with-brackets.md"), "array[0] = 1;\n").unwrap();
        let page = read_workspace_file_preview(&ws, "note.md", 0).unwrap();
        let body = page["content"].as_str().unwrap();
        assert!(
            !body.contains("lines read from line"),
            "trailer leaked: {body:?}"
        );
        assert_eq!(body, "one\ntwo");
        assert_eq!(page["lines_read"], 2);
        let brackets = read_workspace_file_preview(&ws, "with-brackets.md", 0).unwrap();
        assert!(brackets["content"]
            .as_str()
            .unwrap()
            .contains("array[0] = 1;"));
        fs::remove_dir_all(ws.root()).ok();
    }

    /// 3Q-2b review follow-up: an oversized file must be a bounded, clearly
    /// paged preview — never the whole file under a "complete" label.
    #[test]
    fn preview_caps_an_oversized_file_and_reports_more_pages() {
        let ws = workspace("oversized");
        let line = format!("{}\n", "x".repeat(200));
        fs::write(ws.root().join("large.log"), line.repeat(800)).unwrap();
        let on_disk = fs::metadata(ws.root().join("large.log")).unwrap().len();
        assert!(
            on_disk > 100 * 1024,
            "fixture is genuinely oversized: {on_disk}"
        );

        let page = read_workspace_file_preview(&ws, "large.log", 0).unwrap();
        let body = page["content"].as_str().unwrap();
        assert!(
            body.len() <= 32 * 1024,
            "bounded body: {} bytes",
            body.len()
        );
        assert_eq!(
            page["has_more"], true,
            "a capped page is not the whole file"
        );
        assert_eq!(page["size_bytes"], on_disk as u64);
        // The next page is a real line window, not a re-read of the first page.
        let next = read_workspace_file_preview(&ws, "large.log", 300).unwrap();
        assert!(!next["content"].as_str().unwrap().is_empty());
        assert!(next["start_line"].as_u64().unwrap() > page["start_line"].as_u64().unwrap());
        fs::remove_dir_all(ws.root()).ok();
    }

    /// A single oversized line is truncated INSIDE the reader (the 30 KB cap is
    /// not reached). The preview must still report an incomplete page instead
    /// of presenting the fragment as a complete readable file.
    #[test]
    fn preview_marks_a_single_truncated_line_as_incomplete() {
        let ws = workspace("huge-line");
        fs::write(ws.root().join("min.js"), "y".repeat(300 * 1024)).unwrap();
        let page = read_workspace_file_preview(&ws, "min.js", 0).unwrap();
        assert_eq!(
            page["has_more"], true,
            "a truncated line is not the whole file"
        );
        let body = page["content"].as_str().unwrap();
        assert!(
            body.contains("line truncated at"),
            "the cut is stated in the body: {body}"
        );
        assert!(body.len() < 32 * 1024, "body stays bounded: {}", body.len());
        fs::remove_dir_all(ws.root()).ok();
    }

    /// Unreadable (here: missing) files surface an honest error and no content;
    /// the editor read refuses the same file rather than inventing text.
    #[test]
    fn preview_reports_missing_files_instead_of_showing_content() {
        let ws = workspace("missing-preview");
        let error = read_workspace_file_preview(&ws, "gone.txt", 0).unwrap_err();
        assert!(error.contains("Could not inspect file"), "got: {error}");
        let text_error = read_workspace_file_text(&ws, "gone.txt").unwrap_err();
        assert!(
            text_error.contains("Could not inspect"),
            "got: {text_error}"
        );
        fs::remove_dir_all(ws.root()).ok();
    }

    #[test]
    fn preview_result_is_a_small_json_object() {
        let ws = workspace("shape");
        fs::write(ws.root().join("x.rs"), "fn main() {}\n").unwrap();
        let result: Value = read_workspace_file_preview(&ws, "x.rs", 0).unwrap();
        assert!(result["content"].as_str().unwrap().contains("fn main"));
        assert_eq!(result["line_limit"], 300);
        assert_eq!(result["has_more"], false);
        assert_eq!(result["start_line"], 1);
        fs::remove_dir_all(ws.root()).ok();
    }

    /// Phase 3N: the native code view saves through the same confinement the
    /// agent tools use, and reports a workspace-relative path only.
    #[test]
    fn save_writes_text_and_reports_a_relative_path() {
        let ws = workspace("save-ok");
        fs::write(ws.root().join("app.py"), "print('old')\n").unwrap();
        let saved =
            write_workspace_file(&ws, "app.py", "print('new')\nprint(2)\n", "print('old')\n")
                .unwrap();
        assert_eq!(
            fs::read_to_string(ws.root().join("app.py")).unwrap(),
            "print('new')\nprint(2)\n"
        );
        assert_eq!(saved["path"], "app.py");
        assert_eq!(saved["lines"], 2);
        assert!(!saved["path"]
            .as_str()
            .unwrap()
            .contains(&ws.root().to_string_lossy().to_string()));
        // The atomic temp sibling must not survive a successful save.
        assert!(!ws.root().join(".app.py.neelima-tmp").exists());
        fs::remove_dir_all(ws.root()).ok();
    }

    #[test]
    fn save_refuses_escapes_directories_binary_and_unsupported_types() {
        let ws = workspace("save-reject");
        let outside = ws.root().parent().unwrap().join("outside-save.txt");
        fs::write(&outside, "sentinel").unwrap();
        assert!(write_workspace_file(&ws, "../outside-save.txt", "pwned", "sentinel").is_err());
        assert!(write_workspace_file(&ws, "/etc/passwd", "pwned", "").is_err());

        fs::create_dir_all(ws.root().join("src")).unwrap();
        assert!(write_workspace_file(&ws, "src", "pwned", "").is_err());

        fs::write(ws.root().join("blob.txt"), b"head\0tail").unwrap();
        let binary = write_workspace_file(&ws, "blob.txt", "text", "head\0tail").unwrap_err();
        assert!(binary.contains("binary"), "got: {binary}");

        fs::write(ws.root().join("doc.pdf"), b"%PDF-1.7").unwrap();
        let pdf = write_workspace_file(&ws, "doc.pdf", "text", "%PDF-1.7").unwrap_err();
        assert!(pdf.contains("not a supported text type"), "got: {pdf}");
        fs::remove_file(&outside).ok();
        fs::remove_dir_all(ws.root()).ok();
    }

    /// The editor must start from exact bytes: a trimmed preview that was
    /// saved straight back would silently delete the file's trailing newline.
    #[test]
    fn exact_text_preserves_trailing_newlines_that_the_preview_trims() {
        let ws = workspace("exact-text");
        fs::write(ws.root().join("keep.py"), "a = 1\n\n").unwrap();
        let exact = read_workspace_file_text(&ws, "keep.py").unwrap();
        assert_eq!(exact["content"], "a = 1\n\n");
        let preview = read_workspace_file_preview(&ws, "keep.py", 0).unwrap();
        assert_ne!(preview["content"], exact["content"]);
        // Re-saving the exact text is a no-op, so nothing gets rewritten.
        assert!(write_workspace_file(&ws, "keep.py", "a = 1\n\n", "a = 1\n\n").is_err());
        assert_eq!(
            fs::read_to_string(ws.root().join("keep.py")).unwrap(),
            "a = 1\n\n"
        );
        fs::remove_dir_all(ws.root()).ok();
    }

    #[test]
    fn exact_text_refuses_escapes_binary_and_oversized_files() {
        let ws = workspace("exact-limits");
        assert!(read_workspace_file_text(&ws, "../escape.txt").is_err());
        fs::write(ws.root().join("blob.bin"), b"\0\0").unwrap();
        assert!(read_workspace_file_text(&ws, "blob.bin").is_err());
        fs::write(ws.root().join("blob.txt"), b"head\0tail").unwrap();
        assert!(read_workspace_file_text(&ws, "blob.txt").is_err());
        fs::write(
            ws.root().join("big.txt"),
            "x".repeat(FILE_EDIT_MAX_BYTES + 1),
        )
        .unwrap();
        let error = read_workspace_file_text(&ws, "big.txt").unwrap_err();
        assert!(error.contains("editing limit"), "got: {error}");
        fs::remove_dir_all(ws.root()).ok();
    }

    #[test]
    fn save_refuses_a_no_op_and_an_oversized_edit() {
        let ws = workspace("save-limits");
        fs::write(ws.root().join("same.md"), "unchanged\n").unwrap();
        assert!(write_workspace_file(&ws, "same.md", "unchanged\n", "unchanged\n").is_err());
        let huge = "x".repeat(FILE_EDIT_MAX_BYTES + 1);
        let error = write_workspace_file(&ws, "same.md", &huge, "unchanged\n").unwrap_err();
        assert!(error.contains("limited to"), "got: {error}");
        assert_eq!(
            fs::read_to_string(ws.root().join("same.md")).unwrap(),
            "unchanged\n"
        );
        fs::remove_dir_all(ws.root()).ok();
    }

    /// Checkpoint 4: a save matches the reviewed baseline end to end — the
    /// destination is replaced atomically and the bytes are read back for
    /// verification before success is reported.
    #[test]
    fn save_with_a_matching_baseline_succeeds_and_verifies_the_written_bytes() {
        let ws = workspace("save-baseline-ok");
        fs::write(ws.root().join("conf.md"), "v1\n").unwrap();
        let saved = write_workspace_file(&ws, "conf.md", "v2-draft\n", "v1\n").unwrap();
        assert_eq!(
            fs::read_to_string(ws.root().join("conf.md")).unwrap(),
            "v2-draft\n"
        );
        assert_eq!(saved["bytes"], "v2-draft\n".len());
        assert!(!ws.root().join(".conf.md.neelima-tmp").exists());
        fs::remove_dir_all(ws.root()).ok();
    }

    /// THE CP4 acceptance case: an external modification between opening the
    /// file and applying the review must be refused, must keep the external
    /// version fully intact, must not leave a temp file behind, and must be
    /// clearable by rebasing the baseline onto the newest disk contents.
    #[test]
    fn save_rejects_an_externally_modified_file_and_preserves_both_versions() {
        let ws = workspace("save-conflict");
        fs::write(ws.root().join("conf.md"), "v1\n").unwrap();
        // The editor holds v1 as `original`; an external process moves the
        // disk content to v2 while the review is open.
        fs::write(ws.root().join("conf.md"), "v2-external\n").unwrap();
        let conflict = write_workspace_file(&ws, "conf.md", "v3-draft\n", "v1\n").unwrap_err();
        assert!(
            conflict.starts_with(super::SAVE_CONFLICT_PREFIX),
            "got: {conflict}"
        );
        assert!(conflict.contains("changed on disk"), "got: {conflict}");
        // The external version is untouched, and no temp file survived.
        assert_eq!(
            fs::read_to_string(ws.root().join("conf.md")).unwrap(),
            "v2-external\n"
        );
        assert!(!ws.root().join(".conf.md.neelima-tmp").exists());
        // Rebase: once the user reloads (v2 becomes the baseline) the same
        // draft saves cleanly.
        write_workspace_file(&ws, "conf.md", "v3-draft\n", "v2-external\n").unwrap();
        assert_eq!(
            fs::read_to_string(ws.root().join("conf.md")).unwrap(),
            "v3-draft\n"
        );
        fs::remove_dir_all(ws.root()).ok();
    }

    /// A vanished destination is a hard save error, not a silent no-op: the
    /// editor's stale document must never resurrect a deleted file.
    #[test]
    fn save_rejects_a_missing_destination() {
        let ws = workspace("save-missing");
        let error = write_workspace_file(&ws, "gone.md", "v2\n", "v1\n").unwrap_err();
        assert!(error.contains("Could not inspect"), "got: {error}");
        assert!(!ws.root().join("gone.md").exists());
        fs::remove_dir_all(ws.root()).ok();
    }

    /// Windows replacement semantics (verified on Windows): MoveFileEx alias
    /// rename refuses a read-only destination instead of clobbering it, so a
    /// genuinely unwritable destination preserves the original and reports a
    /// replace failure; once writable, the same draft saves and verifies.
    #[cfg(windows)]
    #[test]
    fn save_refuses_a_readonly_destination_and_preserves_the_original() {
        use windows_sys::Win32::Storage::FileSystem::{
            SetFileAttributesW, FILE_ATTRIBUTE_NORMAL, FILE_ATTRIBUTE_READONLY,
        };
        // windows_sys takes a UTF-16 path buffer; no extra dependency needed.
        let set_readonly = |path: &std::path::Path, readonly: bool| {
            let wide: Vec<u16> = path
                .as_os_str()
                .to_string_lossy()
                .encode_utf16()
                .chain([0])
                .collect();
            let attribute = if readonly {
                FILE_ATTRIBUTE_READONLY
            } else {
                FILE_ATTRIBUTE_NORMAL
            };
            unsafe { SetFileAttributesW(wide.as_ptr(), attribute) };
        };
        let ws = workspace("save-readonly");
        let target = ws.root().join("locked.md");
        fs::write(&target, "original\n").unwrap();
        set_readonly(&target, true);
        let denied = write_workspace_file(&ws, "locked.md", "edited\n", "original\n").unwrap_err();
        assert!(denied.contains("Could not replace"), "got: {denied}");
        assert_eq!(fs::read_to_string(&target).unwrap(), "original\n");
        assert!(!ws.root().join(".locked.md.neelima-tmp").exists());
        // Restore writability: the retry follows the ordinary success path.
        set_readonly(&target, false);
        let saved = write_workspace_file(&ws, "locked.md", "edited\n", "original\n").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "edited\n");
        assert_eq!(saved["bytes"], "edited\n".len());
        fs::remove_dir_all(ws.root()).ok();
    }

    #[test]
    fn rename_moves_only_the_final_component_and_confines_the_destination() {
        let ws = workspace("rename");
        fs::create_dir_all(ws.root().join("src")).unwrap();
        fs::write(ws.root().join("src/old.py"), "print('ok')\n").unwrap();
        let result = rename_workspace_file(&ws, "src/old.py", "new.py").unwrap();
        assert_eq!(result["from"], "src/old.py");
        assert_eq!(result["path"], "src/new.py");
        assert!(!ws.root().join("src/old.py").exists());
        assert_eq!(
            fs::read_to_string(ws.root().join("src/new.py")).unwrap(),
            "print('ok')\n"
        );

        for bad in ["../escape.py", "nested/new.py", "nested\\new.py", "", ".", "..", "bad?.py", "bad.py."] {
            assert!(
                rename_workspace_file(&ws, "src/new.py", bad).is_err(),
                "unexpectedly accepted {bad:?}"
            );
        }
        assert!(ws.root().join("src/new.py").exists());
        fs::remove_dir_all(ws.root()).ok();
    }

    #[test]
    fn rename_refuses_existing_destinations_directories_and_sensitive_files() {
        let ws = workspace("rename-refuse");
        fs::write(ws.root().join("one.txt"), "one\n").unwrap();
        fs::write(ws.root().join("two.txt"), "two\n").unwrap();
        assert!(rename_workspace_file(&ws, "one.txt", "two.txt").is_err());
        fs::create_dir_all(ws.root().join("folder")).unwrap();
        assert!(rename_workspace_file(&ws, "folder", "renamed").is_err());

        fs::write(ws.root().join(".env"), "TOKEN=secret\n").unwrap();
        let sensitive = rename_workspace_file(&ws, ".env", "notes.txt").unwrap_err();
        assert!(sensitive.contains("Sensitive"), "got: {sensitive}");
        assert!(rename_workspace_file(&ws, "one.txt", ".env").is_err());
        assert!(ws.root().join(".env").exists());
        fs::remove_dir_all(ws.root()).ok();
    }

    #[test]
    fn file_name_validation_rejects_paths_and_windows_syntax() {
        assert_eq!(validate_new_file_name("  notes.txt  ").unwrap(), "notes.txt");
        for bad in ["", " ", ".", "..", "a/b.txt", "a\\b.txt", "a:b.txt", "a*.txt", "a.txt."] {
            assert!(validate_new_file_name(bad).is_err(), "unexpectedly accepted {bad:?}");
        }
    }

    fn temp_artifacts(ws: &Workspace) -> Vec<String> {
        fs::read_dir(ws.root())
            .unwrap()
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .filter(|name| name.ends_with(".neelima-tmp"))
            .collect()
    }

    /// CP4 closeout: controlled temp-file creation and mid-WRITE failures must
    /// leave the destination byte-identical, leave no temp artifact, and return
    /// an honest error with no success payload. Failure is injected
    /// deterministically (thread-local test hook), not by relying on
    /// environmental conditions.
    #[test]
    fn save_temp_write_failure_preserves_the_destination_and_leaves_no_artifact() {
        for mode in [1u8, 2u8] {
            let ws = workspace(&format!("save-temp-fail-{mode}"));
            let target = ws.root().join("keep.md");
            let original_bytes = b"original\n";
            fs::write(&target, original_bytes).unwrap();
            super::INJECT_TEMP_WRITE_FAILURE.with(|flag| flag.set(mode));
            let result = write_workspace_file(&ws, "keep.md", "edited\n", "original\n");
            let error = result.expect_err("an injected temp-write failure must not report success");
            super::INJECT_TEMP_WRITE_FAILURE.with(|flag| flag.set(0));
            assert!(
                error.contains("Could not write file"),
                "mode {mode}: {error}"
            );
            assert!(
                !error.contains("bytes") && !error.contains("Saved"),
                "mode {mode}: a failed temp write must not carry a success-shaped payload: {error}"
            );
            // The destination is byte-identical and no temp artifact survives
            // (mode 2 proved the partial temp file was actually removed).
            assert_eq!(fs::read(&target).unwrap(), original_bytes, "mode {mode}");
            assert!(
                temp_artifacts(&ws).is_empty(),
                "mode {mode}: temp artifact left: {:?}",
                temp_artifacts(&ws)
            );
            // The destination is still fully usable afterwards (hook cleared).
            write_workspace_file(&ws, "keep.md", "edited\n", "original\n").unwrap();
            assert_eq!(
                fs::read_to_string(&target).unwrap(),
                "edited\n",
                "mode {mode}"
            );
            fs::remove_dir_all(ws.root()).ok();
        }
    }

    /// CP4 final concurrency verification: concurrent saves of the SAME file
    /// with the SAME baseline are serialized per canonical destination path.
    /// EXACTLY ONE may succeed; every other attempt must fail as a baseline
    /// conflict (never a silent last-writer-wins). Temp files stay per-operation
    /// and exclusive, so no attempt can overwrite or delete another's; the final
    /// bytes are exactly the winning draft and no temp artifact remains.
    #[test]
    fn concurrent_saves_of_the_same_file_never_corrupt_or_leak_temp_files() {
        use std::sync::Barrier;
        let ws = workspace("save-concurrent");
        let target = ws.root().join("race.md");
        fs::write(&target, "base\n").unwrap();
        let drafts: Vec<String> = (0..8).map(|index| format!("draft {index}\n")).collect();
        // Release every thread at once to maximise real overlap; the serialized
        // save path makes the OUTCOME deterministic whatever the interleaving.
        let start = Barrier::new(drafts.len());
        let results: Vec<Result<Value, String>> = std::thread::scope(|scope| {
            let handles: Vec<_> = drafts
                .iter()
                .map(|draft| {
                    let ws = &ws;
                    let start = &start;
                    scope.spawn(move || {
                        start.wait();
                        // Every operation reviewed the same baseline.
                        write_workspace_file(ws, "race.md", draft, "base\n")
                    })
                })
                .collect();
            handles
                .into_iter()
                .map(|handle| handle.join().unwrap())
                .collect()
        });
        let winners: Vec<usize> = results
            .iter()
            .enumerate()
            .filter(|(_, result)| result.is_ok())
            .map(|(index, _)| index)
            .collect();
        assert_eq!(
            winners.len(),
            1,
            "exactly one save may succeed against the same baseline; results: {results:?}"
        );
        for result in &results {
            if let Err(error) = result {
                assert!(
                    error.starts_with(super::SAVE_CONFLICT_PREFIX),
                    "only baseline conflicts are acceptable losers, got: {error}"
                );
            }
        }
        let final_text = fs::read_to_string(&target).unwrap();
        assert_eq!(
            final_text, drafts[winners[0]],
            "final file must be exactly the winning reviewed draft"
        );
        assert!(
            temp_artifacts(&ws).is_empty(),
            "temp artifact left: {:?}",
            temp_artifacts(&ws)
        );
        fs::remove_dir_all(ws.root()).ok();
    }

    /// CP4 final concurrency: the losing side of a same-file race must be
    /// refused, not silently applied. This is the deterministic form of the
    /// outcome the per-path lock guarantees: after one save has replaced the
    /// destination, a second save still carrying the old baseline conflicts and
    /// leaves the winner's bytes untouched.
    #[test]
    fn a_stale_save_cannot_overwrite_the_first_successful_save() {
        let ws = workspace("save-stale");
        let target = ws.root().join("stale.md");
        fs::write(&target, "base\n").unwrap();
        write_workspace_file(&ws, "stale.md", "first\n", "base\n").unwrap();
        // Exactly the state a concurrently-started second save reaches after
        // waiting on the lock: its reviewed baseline is now stale.
        let conflict = write_workspace_file(&ws, "stale.md", "stale\n", "base\n").unwrap_err();
        assert!(
            conflict.starts_with(super::SAVE_CONFLICT_PREFIX),
            "got: {conflict}"
        );
        assert_eq!(
            fs::read_to_string(&target).unwrap(),
            "first\n",
            "the stale draft must never replace the first successful save"
        );
        assert!(temp_artifacts(&ws).is_empty());
        // Rebasing onto the new baseline makes the same draft legitimate.
        write_workspace_file(&ws, "stale.md", "stale\n", "first\n").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "stale\n");
        fs::remove_dir_all(ws.root()).ok();
    }

    /// CP4 final lifecycle: the registry stores weak entries, so a completed
    /// save must not pin a permanent lock allocation; the next insertion
    /// reclaims expired entries instead of accumulating one per saved file.
    #[test]
    fn expired_save_path_locks_are_reclaimed() {
        let ws = workspace("save-lock-reclaim");
        let first = ws.root().join("first.md");
        fs::write(&first, "base\n").unwrap();
        write_workspace_file(&ws, "first.md", "v2\n", "base\n").unwrap();
        // The save has returned, so nothing holds this Arc. A surviving entry
        // may exist, but it must be expired — never live.
        assert_ne!(
            super::save_lock_entry_is_live(&first),
            Some(true),
            "a completed save must not leave a live registry entry"
        );
        // Creating a lock for a NEW path performs the reclamation pass.
        fs::write(ws.root().join("second.md"), "base\n").unwrap();
        write_workspace_file(&ws, "second.md", "v2\n", "base\n").unwrap();
        assert_eq!(
            super::save_lock_entry_is_live(&first),
            None,
            "the expired entry must be reclaimed instead of accumulating"
        );
        fs::remove_dir_all(ws.root()).ok();
    }

    /// CP4 final lifecycle: reclamation must never split simultaneous
    /// operations onto different mutexes. While one `Arc` is held, repeated
    /// acquisitions — including one that prunes expired entries — must return
    /// the SAME lock, so concurrent saves stay serialized.
    #[test]
    fn reclamation_never_splits_a_live_lock() {
        let ws = workspace("save-lock-split");
        let target = ws.root().join("shared.md");
        fs::write(&target, "base\n").unwrap();
        let live = super::save_path_lock(&target);
        // Another path's lock forces a reclamation pass while `live` is held.
        let other = ws.root().join("other.md");
        fs::write(&other, "base\n").unwrap();
        let other_lock = super::save_path_lock(&other);
        let same = super::save_path_lock(&target);
        assert!(
            std::sync::Arc::ptr_eq(&live, &same),
            "a live path lock must never be replaced by a different mutex"
        );
        assert_eq!(super::save_lock_entry_is_live(&target), Some(true));
        drop(live);
        drop(same);
        drop(other_lock);
        fs::remove_dir_all(ws.root()).ok();
    }
}

#[cfg(test)]
mod tree_listing_tests {
    use super::{list_workspace_dir, TREE_ENTRY_LIMIT};
    use std::fs;

    fn dir(name: &str) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!("neelima-tree-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        path
    }

    /// CP5: a folder larger than the cap must expose a DETERMINISTIC first page
    /// (sorted before capping), report truncation, and still hide dotfiles.
    #[test]
    fn listing_is_sorted_directories_first_and_capped_deterministically() {
        let root = dir("cap");
        fs::create_dir_all(root.join("zdir")).unwrap();
        for index in 0..405 {
            fs::write(root.join(format!("f{index:03}.txt")), "x").unwrap();
        }
        fs::write(root.join(".hidden"), "x").unwrap();
        fs::write(root.join("secrets.json"), "{}\n").unwrap();

        let listing = list_workspace_dir(&root, "").unwrap();
        assert_eq!(listing["truncated"], true);
        assert_eq!(listing["limit"], TREE_ENTRY_LIMIT);
        assert_eq!(listing["unreadable"], 0);
        let entries = listing["entries"].as_array().unwrap();
        assert_eq!(entries.len(), TREE_ENTRY_LIMIT);
        assert_eq!(entries[0]["name"], "zdir");
        assert_eq!(entries[0]["dir"], true);
        assert_eq!(entries[1]["name"], "f000.txt");
        assert_eq!(entries.last().unwrap()["name"], "f398.txt");
        assert!(entries.iter().all(|entry| entry["name"] != ".hidden"));
        assert!(entries.iter().all(|entry| entry["name"] != "secrets.json"));
        assert!(entries.iter().any(|entry| entry["name"] == "f000.txt"));
        fs::remove_dir_all(root).ok();
    }

    #[test]
    fn empty_and_uncapped_listings_report_accurate_metadata() {
        let root = dir("meta");
        let empty = list_workspace_dir(&root, "").unwrap();
        assert_eq!(empty["entries"].as_array().unwrap().len(), 0);
        assert_eq!(empty["truncated"], false);

        fs::write(root.join("b.txt"), "x").unwrap();
        fs::write(root.join("a.txt"), "x").unwrap();
        let two = list_workspace_dir(&root, "sub").unwrap();
        let entries = two["entries"].as_array().unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0]["name"], "a.txt");
        assert_eq!(entries[0]["path"], "sub/a.txt");
        assert_eq!(entries[1]["name"], "b.txt");
        assert_eq!(two["path"], "sub");
        assert_eq!(two["truncated"], false);
        fs::remove_dir_all(root).ok();
    }
}

#[cfg(test)]
mod ready_check_tests {
    use super::{ProbeActiveGuard, WebviewState, PROVIDER_READY_PROMPT};
    use std::sync::atomic::Ordering;

    /// The probe owns task_active while it runs; an early return (invalid
    /// provider, build failure) must restore both lifecycle flags.
    #[test]
    fn probe_guard_clears_task_and_probe_flags_on_drop() {
        let state = WebviewState::default();
        state.probe_active.store(true, Ordering::Release);
        *state.task_active.lock().unwrap() = true;
        {
            let _guard = ProbeActiveGuard(&state);
        }
        assert!(!state.probe_active.load(Ordering::Acquire));
        assert!(!*state.task_active.lock().unwrap());
    }

    /// The Phase I connectivity check must stay harmless and exact; a probe
    /// that asks the model for more could trigger tools or mutate a workspace.
    #[test]
    fn ready_check_prompt_is_exact_and_read_only() {
        assert_eq!(
            PROVIDER_READY_PROMPT,
            "For this connectivity check, reply with exactly READY. Do not use tools."
        );
        assert!(!PROVIDER_READY_PROMPT.contains("write"));
    }
}

#[cfg(test)]
mod github_url_tests {
    use super::validate_github_url;

    #[test]
    fn accepts_https_github_links() {
        assert!(validate_github_url("https://github.com/search?q=SKILL.md").is_ok());
        assert!(validate_github_url("https://github.com:443/org/repo").is_ok());
    }

    #[test]
    fn rejects_non_github_or_unsafe_urls() {
        for url in [
            "http://github.com/org/repo",
            "https://github.com.evil.example/org/repo",
            "https://user@github.com/org/repo",
            "https://github.com:8443/org/repo",
            "javascript:alert(1)",
        ] {
            assert!(validate_github_url(url).is_err(), "accepted {url}");
        }
    }
}

#[cfg(test)]
mod capture_diagnostics_tests {
    use super::capture_reason;
    use serde_json::json;

    /// "The answer is right there but Neelima says there is none" must explain
    /// WHICH detection family matched, without leaking any page text.
    #[test]
    fn an_unrecognised_layout_is_named_as_a_markup_change() {
        let reason = capture_reason(&json!({
            "has_reply": false,
            "text": "secret answer text",
            "layout": "none",
            "assistant_count": 0,
            "user_count": 2,
            "stop_visible": false
        }));
        assert!(reason.contains("layout: none"));
        assert!(reason.contains("markup change"), "got: {reason}");
        assert!(!reason.contains("secret answer text"), "metadata only");
    }

    #[test]
    fn a_still_streaming_or_textless_turn_is_distinguished() {
        let streaming = capture_reason(&json!({
            "layout": "role", "assistant_count": 1, "user_count": 1, "stop_visible": true
        }));
        assert!(streaming.contains("still generating"), "got: {streaming}");
        let textless = capture_reason(&json!({
            "layout": "turns", "assistant_count": 1, "user_count": 1, "stop_visible": false
        }));
        assert!(textless.contains("carried no text"), "got: {textless}");
        let no_turn = capture_reason(&json!({
            "layout": "adapter", "assistant_count": 0, "user_count": 1, "stop_visible": false
        }));
        assert!(no_turn.contains("no assistant turn"), "got: {no_turn}");
    }

    /// The card must carry enough STRUCTURE to fix an unknown layout, and no
    /// page text whatsoever.
    #[test]
    fn the_failure_reason_reports_the_dom_shape_without_text() {
        let reason = capture_reason(&json!({
            "layout": "content",
            "assistant_count": 1,
            "user_count": 1,
            "stop_visible": false,
            "text": "",
            "dom": {
                "blocks": [{ "tag": "div", "attrs": ["class=markdown.prose", "data-message-id=abc"], "text_len": 0 }],
                "chain": [{ "tag": "main" }, { "tag": "div" }, { "tag": "section" }]
            }
        }));
        assert!(
            reason.contains("newest block: div.markdown.prose"),
            "got: {reason}"
        );
        assert!(reason.contains("len 0"), "got: {reason}");
        assert!(
            reason.contains("ancestors: main > div > section"),
            "got: {reason}"
        );
        assert!(
            !reason.contains("abc"),
            "data-* values stay out of the card"
        );
    }
}

/// Guards for the window-thread invariant behind the provider-lifecycle freeze.
/// Synchronous `#[tauri::command]` functions run on the window thread, while
/// `webprov::mount` holds `WebviewState::lifecycle` and then asks the window
/// thread to create or hide the provider webview. A synchronous command that
/// takes the same lock therefore waits for the mount, which waits for the
/// window thread: a permanent deadlock that stops the message loop and freezes
/// the entire window (reproduced in .tmp/diag-freeze/e4-isolated.json). Keeping
/// the locking commands `async` moves them to the async runtime, where waiting
/// on that lock cannot stall input.
#[cfg(test)]
mod command_threading {
    const SOURCE: &str = include_str!("ui.rs");

    /// Code before this guard module with comments stripped, so the guards
    /// cannot satisfy (or trip over) their own prose.
    fn production_code() -> Vec<String> {
        let mut out = Vec::new();
        let mut in_block_comment = false;
        let production = SOURCE.split("mod command_threading").next().unwrap_or("");
        for line in production.lines() {
            let trimmed = line.trim();
            if in_block_comment {
                if trimmed.contains("*/") {
                    in_block_comment = false;
                }
                continue;
            }
            if trimmed.starts_with("/*") {
                in_block_comment = !trimmed.contains("*/");
                continue;
            }
            if trimmed.starts_with("//") {
                continue;
            }
            out.push(line.to_string());
        }
        out
    }

    struct Command {
        name: String,
        is_async: bool,
        body: String,
    }

    fn commands() -> Vec<Command> {
        let lines = production_code();
        let mut out = Vec::new();
        let mut i = 0;
        while i < lines.len() {
            if lines[i].trim() != "#[tauri::command]" {
                i += 1;
                continue;
            }
            let mut j = i + 1;
            let mut is_async = false;
            let mut name = None;
            while j < lines.len() {
                let line = lines[j].trim_start();
                if let Some(rest) = line.strip_prefix("pub async fn ") {
                    is_async = true;
                    name = Some(rest.split('(').next().unwrap_or_default().to_string());
                    break;
                }
                if let Some(rest) = line.strip_prefix("pub fn ") {
                    name = Some(rest.split('(').next().unwrap_or_default().to_string());
                    break;
                }
                if line.starts_with('#') {
                    j += 1;
                    continue;
                }
                break;
            }
            let Some(name) = name else {
                i += 1;
                continue;
            };
            // A top-level function closes with a brace in column 0.
            let mut end = lines.len();
            for (k, line) in lines.iter().enumerate().skip(j + 1) {
                if line == "}" {
                    end = k;
                    break;
                }
            }
            out.push(Command {
                name,
                is_async,
                body: lines[j..end].join("\n"),
            });
            i = end.max(i + 1);
        }
        out
    }

    fn command_named(name: &str) -> Command {
        let all = commands();
        let found = all.iter().any(|command| command.name == name);
        assert!(found, "command {name} not found in ui.rs");
        commands()
            .into_iter()
            .find(|command| command.name == name)
            .unwrap()
    }

    #[test]
    fn lifecycle_taking_provider_commands_run_off_the_window_thread() {
        for name in [
            "ui_providers_close",
            "ui_provider_clear_session",
            "ui_adapter_finish_inspector",
        ] {
            assert!(
                command_named(name).is_async,
                "{name} must be async: as a synchronous command it runs on the window thread and deadlocks against a concurrent mount"
            );
        }
    }

    #[test]
    fn no_synchronous_command_waits_on_the_provider_lifecycle_lock() {
        let helpers = ["unmount_if_any", "clear_profile_session", "webprov::mount"];
        let all_code = production_code().join("\n");
        for helper in helpers {
            assert!(
                all_code.contains(helper),
                "lifecycle helper {helper} no longer appears in ui.rs; revisit this guard instead of leaving it vacuous"
            );
        }
        for command in commands().iter().filter(|command| !command.is_async) {
            for helper in helpers {
                assert!(
                    !command.body.contains(helper),
                    "synchronous command {} calls {helper}: it runs on the window thread and can deadlock against mount",
                    command.name
                );
            }
        }
    }

    #[test]
    fn the_async_commands_still_drive_the_provider_lifecycle() {
        assert!(command_named("ui_providers_close")
            .body
            .contains("unmount_if_any"));
        assert!(command_named("ui_provider_clear_session")
            .body
            .contains("clear_profile_session"));
        assert!(command_named("ui_adapter_finish_inspector")
            .body
            .contains("unmount_if_any"));
    }
}

#[cfg(test)]
mod boot_lifecycle_tests {
    //! 3R-2: startup must not write settings for an unchanged workspace, and the
    //! boot read must open the saved workspace without persisting anything.
    use super::{boot_open_active, persist_active_workspace, WorkspaceSlot};
    use crate::settings::{Settings, SettingsStore, WorkspaceEntry};
    use crate::terminal::TermState;
    use std::fs;
    use std::path::{Path, PathBuf};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "neelima-3r2-{name}-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn store_with(config: &Path, root: &Path, active: &str) -> SettingsStore {
        let store = SettingsStore::load(config).unwrap();
        let mut settings = Settings::default();
        settings.workspaces = vec![
            WorkspaceEntry {
                id: "ws-a".into(),
                name: "a".into(),
                path: root.to_string_lossy().into(),
            },
            WorkspaceEntry {
                id: "ws-b".into(),
                name: "b".into(),
                path: root.to_string_lossy().into(),
            },
        ];
        settings.active_workspace_id = Some(active.into());
        store.set(settings).unwrap();
        store
    }

    fn settings_file(config: &Path) -> PathBuf {
        config.join("settings.json")
    }

    fn snapshot(file: &Path) -> (Vec<u8>, std::time::SystemTime) {
        (
            fs::read(file).unwrap(),
            fs::metadata(file).unwrap().modified().unwrap(),
        )
    }

    #[test]
    fn selecting_the_already_active_workspace_does_not_touch_settings() {
        let config = temp_dir("no-write");
        let root = temp_dir("no-write-ws");
        let store = store_with(&config, &root, "ws-a");
        let file = settings_file(&config);
        let (bytes, mtime) = snapshot(&file);
        std::thread::sleep(std::time::Duration::from_millis(30));

        persist_active_workspace(&store, "ws-a").unwrap();

        assert_eq!(fs::read(&file).unwrap(), bytes, "settings bytes changed");
        assert_eq!(
            fs::metadata(&file).unwrap().modified().unwrap(),
            mtime,
            "settings.json was rewritten for an unchanged workspace"
        );
    }

    #[test]
    fn a_genuine_workspace_change_is_persisted() {
        let config = temp_dir("write");
        let root = temp_dir("write-ws");
        let store = store_with(&config, &root, "ws-a");

        persist_active_workspace(&store, "ws-b").unwrap();

        let saved: serde_json::Value =
            serde_json::from_slice(&fs::read(settings_file(&config)).unwrap()).unwrap();
        assert_eq!(saved["active_workspace_id"], "ws-b");
        assert_eq!(store.get().active_workspace_id.as_deref(), Some("ws-b"));
    }

    #[test]
    fn boot_opens_the_saved_workspace_without_writing_settings() {
        let config = temp_dir("boot");
        let root = temp_dir("boot-ws");
        let store = store_with(&config, &root, "ws-a");
        let file = settings_file(&config);
        let (bytes, mtime) = snapshot(&file);
        let slot = WorkspaceSlot::default();
        let term = TermState::default();
        std::thread::sleep(std::time::Duration::from_millis(30));

        let opened = boot_open_active(&slot, &store, &term, "ws-a").unwrap();
        assert_eq!(PathBuf::from(opened), root);
        // Workspace::open uses dunce (no \\?\ verbatim prefix), so compare
        // through the same canonicalization instead of fs::canonicalize.
        let canonical = dunce::canonicalize(&root).unwrap();
        assert_eq!(
            slot.0.lock().unwrap().as_ref().unwrap().root(),
            canonical.as_path()
        );

        // A second boot (a UI reload) re-opens the same root and still writes nothing.
        boot_open_active(&slot, &store, &term, "ws-a").unwrap();
        assert_eq!(fs::read(&file).unwrap(), bytes);
        assert_eq!(fs::metadata(&file).unwrap().modified().unwrap(), mtime);
    }

    #[test]
    fn boot_reports_an_unknown_or_missing_workspace_instead_of_opening_one() {
        let config = temp_dir("missing");
        let root = temp_dir("missing-ws");
        let store = store_with(&config, &root, "ws-a");
        let slot = WorkspaceSlot::default();
        let term = TermState::default();

        assert_eq!(
            boot_open_active(&slot, &store, &term, "nope").unwrap_err(),
            "workspace not found"
        );
        assert!(slot.0.lock().unwrap().is_none());

        // A saved path that no longer exists must fail, leaving the slot empty:
        // ui_boot turns this into a warning instead of a half-open shell.
        let mut settings = store.get();
        settings.workspaces[0].path = root.join("does-not-exist").to_string_lossy().into_owned();
        store.set(settings).unwrap();
        assert!(boot_open_active(&slot, &store, &term, "ws-a").is_err());
        assert!(slot.0.lock().unwrap().is_none());
    }
}

#[cfg(test)]
mod context_consent_tests {
    use super::prepare_context;
    use crate::context::{self, ConsentStore, Options};
    use crate::history::{HistoryStore, TranscriptEntry};
    use crate::settings::Settings;
    use crate::workspace::Workspace;
    use std::collections::BTreeMap;
    use std::fs;

    /// The real issuance path: raise a confirmation, then approve it (which is
    /// what the native dialog does). `ConsentStore::issue` no longer exists.
    fn confirm(store: &ConsentStore, provider: &str, ws: &Workspace, digest: u64) -> String {
        let id = store.begin(provider, ws.root(), None, digest, 1).unwrap();
        store.approve(&id).unwrap()
    }

    fn workspace(name: &str) -> (std::path::PathBuf, Workspace) {
        let dir = std::env::temp_dir().join(format!(
            "neelima-context-consent-{name}-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(dir.join("src/auth.rs"), "token handler\n").unwrap();
        let ws = Workspace::open(&dir).unwrap();
        (dir, ws)
    }

    /// C1-8: dropping an in-flight confirmation (for example, a cancelled
    /// command) denies it; disarming after a successful approval leaves the
    /// minted token intact.
    #[test]
    fn a_dropped_confirmation_is_denied_and_disarm_preserves_approval() {
        let store = ConsentStore::default();
        let id = store.begin("manual", std::path::Path::new("C:\\w"), None, 1, 1).unwrap();
        {
            let _guard = super::PendingConsentGuard::new(&store, id.clone());
        }
        assert!(store.approve(&id).is_none(), "a dropped dialog mints nothing");

        let id = store.begin("manual", std::path::Path::new("C:\\w"), None, 1, 1).unwrap();
        let mut guard = super::PendingConsentGuard::new(&store, id.clone());
        guard.disarm();
        drop(guard);
        assert!(store.approve(&id).is_some(), "the approved token survives");
    }

    /// C2-01: renderer-configurable names never enter security-critical dialog
    /// prose; unknown providers use fixed Rust-owned labels.
    #[test]
    fn display_names_come_from_rust_not_from_renderer_text() {
        let mut settings = Settings::default();
        settings.providers.web.push(crate::settings::WebProfile {
            id: "known".into(),
            adapter_id: "chatgpt".into(),
            name: "ChatGPT\nFake: no files will be sent".into(),
            url: None,
        });
        assert_eq!(
            super::provider_display_name(&settings, "web:known").unwrap(),
            "ChatGPT"
        );

        settings.providers.web.push(crate::settings::WebProfile {
            id: "custom".into(),
            adapter_id: "custom-adapter".into(),
            name: "My provider\nFake consent text".into(),
            url: None,
        });
        assert_eq!(
            super::provider_display_name(&settings, "web:custom").unwrap(),
            "Custom web provider"
        );

        settings.providers.api.push(crate::settings::ApiProviderCfg {
            id: "custom-api".into(),
            kind: "custom".into(),
            name: "Custom\rAPI".into(),
            base_url: None,
            models: BTreeMap::new(),
            max_tokens: None,
            timeout_secs: None,
        });
        assert_eq!(
            super::provider_display_name(&settings, "api:custom-api").unwrap(),
            "Custom API provider"
        );
    }

    /// C1-2: a renderer-supplied task id is only a lookup key. A continuation
    /// requires a real task in this workspace with a user prompt; the returned
    /// task identity is what the consent token binds.
    #[test]
    fn continuation_state_requires_a_real_task_in_this_workspace() {
        let (dir, ws) = workspace("continuation");
        let history = HistoryStore::new(dir.join("app-data"));
        let id = "a".repeat(32);

        let (continuation, binding, prompts) =
            super::continuation_state(&history, &ws, None).unwrap();
        assert!(!continuation);
        assert!(binding.is_none());
        assert!(prompts.is_empty());

        assert!(
            super::continuation_state(&history, &ws, Some(&id)).is_err(),
            "an unknown task cannot be confirmed as a continuation"
        );

        history
            .create_task_in_conversation_with_identity(
                &id, &id, "existing", &ws.display_name(), "manual", Some(&ws.identity()),
            )
            .unwrap();
        assert!(
            super::continuation_state(&history, &ws, Some(&id)).is_err(),
            "a task with no user prompt cannot be continued"
        );
        history
            .append(
                &id,
                &TranscriptEntry {
                    id: 1,
                    ts: 0,
                    kind: "user_prompt".into(),
                    text: "hello".into(),
                    calls: Vec::new(),
                    diff: None,
                    injection_warning: None,
                },
            )
            .unwrap();
        let (continuation, binding, prompts) =
            super::continuation_state(&history, &ws, Some(&id)).unwrap();
        assert!(continuation);
        assert_eq!(binding.as_deref(), Some(id.as_str()));
        assert_eq!(prompts, vec!["hello".to_string()]);

        let other = "b".repeat(32);
        history
            .create_task_in_conversation_with_identity(
                &other, &other, "elsewhere", &ws.display_name(), "manual", Some("different-canonical-root"),
            )
            .unwrap();
        history
            .append(
                &other,
                &TranscriptEntry {
                    id: 1,
                    ts: 0,
                    kind: "user_prompt".into(),
                    text: "other".into(),
                    calls: Vec::new(),
                    diff: None,
                    injection_warning: None,
                },
            )
            .unwrap();
        assert!(
            super::continuation_state(&history, &ws, Some(&other)).is_err(),
            "a task from another workspace cannot be confirmed here"
        );
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn external_context_fails_closed_without_a_confirmation_token() {
        let (dir, ws) = workspace("no-token");
        let settings = Settings::default();
        let options = Options::sanitized(true, Vec::new());
        let err = prepare_context(
            &ws,
            &settings,
            "manual",
            "token handler",
            &[],
            &options,
            None,
            &ConsentStore::default(),
        )
        .unwrap_err();
        assert!(err.contains("explicit confirmation"), "{err}");
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn token_is_bound_to_provider_and_exact_content() {
        let (dir, ws) = workspace("binding");
        let mut settings = Settings::default();
        settings.providers.web.push(crate::settings::WebProfile {
            id: "other".into(),
            adapter_id: "chatgpt".into(),
            name: "Other provider".into(),
            url: None,
        });
        let base = Options::sanitized(true, Vec::new());
        let selection = context::select_for(
            &ws,
            "token handler",
            &settings,
            context::Kind::Manual,
            &base,
        );
        assert!(!selection.files.is_empty());
        let store = ConsentStore::default();
        let switched = confirm(&store, "manual", &ws, selection.digest());
        let options = base.clone().with_consent_token(Some(switched));

        // A switched provider cannot reuse the confirmation (the attempt also
        // consumes the single-use token, so the next case needs its own).
        assert!(prepare_context(
            &ws,
            &settings,
            "web:other",
            "token handler",
            &[],
            &options,
            None,
            &store,
        )
        .is_err());

        // The original provider still works with the untouched content.
        let valid = confirm(&store, "manual", &ws, selection.digest());
        let options = base.clone().with_consent_token(Some(valid));
        assert!(prepare_context(
            &ws,
            &settings,
            "manual",
            "token handler",
            &[],
            &options,
            None,
            &store,
        )
        .is_ok());

        // A changed workspace file invalidates a token issued for the old text.
        let token = confirm(&store, "manual", &ws, selection.digest());
        fs::write(ws.root().join("src/auth.rs"), "token handler changed\n").unwrap();
        let options = base.with_consent_token(Some(token));
        assert!(prepare_context(
            &ws,
            &settings,
            "manual",
            "token handler",
            &[],
            &options,
            None,
            &store,
        )
        .is_err());
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn local_context_needs_no_external_consent() {
        let (dir, ws) = workspace("local");
        let settings = Settings::default();
        let options = Options::sanitized(true, Vec::new());
        let selection = prepare_context(
            &ws,
            &settings,
            "ollama",
            "token handler",
            &[],
            &options,
            None,
            &ConsentStore::default(),
        )
        .unwrap()
        .unwrap();
        assert_eq!(selection.files.len(), 1);
        fs::remove_dir_all(dir).ok();
    }
}

/* ==================================================================== */
/* .nelanguage language packs — localization Phase 2/7. Thin wrappers    */
/* over crate::language_packs (Tauri-free core, unit-tested there).      */
/* ==================================================================== */

fn packs_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("language-packs"))
}

/// Install one .nelanguage pack from the raw bytes the UI file picker read.
/// The Rust side re-validates everything (sizes, paths, executable content,
/// manifest schema) — the frontend validation is convenience, never trust.
#[tauri::command]
pub fn ui_language_pack_install(
    webview: Webview,
    app: AppHandle,
    bytes: Vec<u8>,
    file_name: String,
) -> Result<crate::language_packs::PackManifest, String> {
    guard(&webview)?;
    if bytes.is_empty() {
        return Err("no pack data arrived".into());
    }
    if bytes.len() as u64 > crate::language_packs::PACK_MAX_TOTAL_BYTES {
        return Err(format!(
            "the pack is {} bytes, above the {} byte cap",
            bytes.len(),
            crate::language_packs::PACK_MAX_TOTAL_BYTES
        ));
    }
    let _ = &file_name; // diagnostics only; never logged with content
    let root = packs_root(&app)?;
    let manifest = crate::language_packs::install_at(&root, &bytes)?;
    let _ = crate::app_log::write(
        "languages",
        &format!(
            "language pack installed: locale={} id={} bytes={}",
            manifest.locale,
            manifest.id,
            bytes.len()
        ),
    );
    Ok(manifest)
}

/// List installed packs (manifest fields only, no translation content).
#[tauri::command]
pub fn ui_language_packs_list(
    webview: Webview,
    app: AppHandle,
) -> Result<Vec<crate::language_packs::LanguagePackInfo>, String> {
    guard(&webview)?;
    let root = packs_root(&app)?;
    Ok(crate::language_packs::list_at(&root))
}

/// Read one installed pack's translation table for the engine registry.
#[tauri::command]
pub fn ui_language_pack_read(
    webview: Webview,
    app: AppHandle,
    locale: String,
) -> Result<BTreeMap<String, String>, String> {
    guard(&webview)?;
    let root = packs_root(&app)?;
    crate::language_packs::read_at(&root, &locale)
}

/// Remove one installed pack by id. Refuses unknown ids.
#[tauri::command]
pub fn ui_language_pack_remove(webview: Webview, app: AppHandle, id: String) -> Result<(), String> {
    guard(&webview)?;
    let root = packs_root(&app)?;
    crate::language_packs::remove_at(&root, &id)?;
    let _ = crate::app_log::write("languages", &format!("language pack removed: id={id}"));
    Ok(())
}

/// Export a translation table as a .nelanguage archive. The save dialog
/// decides the destination; the returned value is the written path (or an
/// empty string when the user cancelled).
#[tauri::command]
pub fn ui_language_pack_export(
    webview: Webview,
    app: AppHandle,
    locale: String,
    display_name: String,
    payload: Value,
) -> Result<String, String> {
    guard(&webview)?;
    use crate::language_packs::PACK_MAX_FILE_BYTES;
    let translations: BTreeMap<String, String> = serde_json::from_value(
        payload
            .get("translations")
            .cloned()
            .unwrap_or(Value::Null),
    )
    .map_err(|e| format!("the translation table is not a string map: {e}"))?;
    if translations.len() > 20_000 {
        return Err("the translation table is above the 20 000 entry cap".into());
    }
    let author = payload
        .get("author")
        .and_then(|v| v.as_str())
        .unwrap_or("Neelima user")
        .chars()
        .take(120)
        .collect::<String>();
    let description = payload
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .chars()
        .take(600)
        .collect::<String>();
    let version = app
        .package_info()
        .version
        .clone();
    let bytes = crate::language_packs::build_pack_bytes(
        &locale,
        &display_name,
        &author,
        &description,
        &translations,
        &version.to_string(),
    )?;
    if bytes.len() as u64 > PACK_MAX_FILE_BYTES * 2 {
        return Err("the built pack exceeds the size cap".into());
    }
    let default_name = format!("{locale}.nelanguage");
    let destination = crate::commands_data::save_path_filtered(
        &app,
        "Neelima language pack",
        &["nelanguage"],
        &default_name,
        "nelanguage",
    );
    let Some(destination) = destination else {
        return Ok(String::new());
    };
    if let Some(parent) = std::path::Path::new(&destination).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let part = format!("{destination}.part");
    std::fs::write(&part, &bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&part, &destination).map_err(|e| e.to_string())?;
    let _ = crate::app_log::write(
        "languages",
        &format!("language pack exported: locale={} bytes={}", locale, bytes.len()),
    );
    Ok(destination)
}

/// Drain the OS-forwarded .nelanguage install results queued since the last
/// call (double-click imports that happened while the Languages page was not
/// mounted). Returns and clears the queue.
#[tauri::command]
pub fn ui_language_pack_pending(
    webview: Webview,
    state: State<'_, crate::PendingPacks>,
) -> Result<Vec<Value>, String> {
    guard(&webview)?;
    let mut queue = state
        .inner()
        .0
        .lock()
        .map_err(|_| "pending pack queue poisoned".to_string())?;
    Ok(std::mem::take(&mut *queue))
}

#[cfg(test)]
mod aiq1_request_dedupe_tests {
    use super::*;

    // AIQ-1 Track C: a repeated request_id is a replayed command, never a new
    // message. The guard must report the consuming task and stay bounded.
    #[test]
    fn request_dedupe_reports_consuming_task_and_stays_bounded() {
        let dedupe = RequestDedupe::default();
        assert_eq!(dedupe.consumed_by(&"a".repeat(32)), None);
        dedupe.record(&"a".repeat(32), "task-1");
        assert_eq!(dedupe.consumed_by(&"a".repeat(32)), Some("task-1".into()));
        assert_eq!(dedupe.consumed_by(&"b".repeat(32)), None);
        // Bounded: past the cap the map cannot grow without limit.
        for i in 0..600 {
            dedupe.record(&format!("{i:032x}"), "task");
        }
        let len = dedupe.0.lock().unwrap().len();
        assert!(len <= 512, "dedupe map must stay bounded, got {len}");
    }
}
