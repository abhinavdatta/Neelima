//! Settings-handoff verification: does Full Access selected in the settings
//! reach the running Tauri app's managed `SettingsStore`?
//!
//! Mirrors the source `ui_task_start` reads (src-tauri/src/ui.rs:1883-1891):
//!   `let settings_snapshot = settings.get();`  →  `settings: settings_snapshot`
//!
//! This test builds a headless Tauri app with the same managed
//! `SettingsStore` that production manages in `src-tauri/src/lib.rs:run()`, and
//! asserts `settings.get().permission_mode` is `FullAccess` when the UI saves
//! FullAccess via `ui_settings_set` → `settings.set()`.
//!
//! LIMITATION: This verifies the settings handoff source, not the full
//! UI-to-agent runtime path. `ui_task_start` itself is not invoked because its
//! command guard requires the "ui" webview, so we cannot prove the value lands
//! in `AgentInput` at runtime here. That gap remains for final acceptance.
//!
//! No production source is modified. Verification only.

use std::sync::{Arc, Mutex, OnceLock};

use neelima_lib::settings::{PermissionMode, SettingsStore};
use neelima_lib::ui::WorkspaceSlot;
use neelima_lib::webprov::WebviewState;
use neelima_lib::workspace::Workspace;
use neelima_lib::request::RequestRegistry;
use neelima_lib::action::ActionLedger;
use neelima_lib::checkpoints::CheckpointGate;
use neelima_lib::providers::RelaySlot;
use neelima_lib::history::HistoryStore;
use tauri::Manager;

static RUNTIME_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn temp_dir(tag: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("neelima-ui-smoke-{tag}-{}", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn settings_full_access() -> SettingsStore {
    let dir = temp_dir("settings");
    let settings = SettingsStore::load(&dir).expect("settings load");
    // This is exactly what `ui_settings_set` does when the UI saves FullAccess.
    settings
        .patch(|s| s.permission_mode = PermissionMode::FullAccess)
        .expect("mode set to FullAccess");
    assert_eq!(settings.get().permission_mode, PermissionMode::FullAccess);
    settings
}

fn build_headless_app(settings: SettingsStore, ws_dir: &std::path::Path) -> tauri::AppHandle {
    let app = tauri::Builder::default()
        .any_thread()
        .build(tauri::generate_context!())
        .expect("headless Wry app builds");
    let handle = app.handle().clone();

    // Same state production `run()` manages in its setup hook.
    handle.manage(Arc::new(CheckpointGate::default()));
    handle.manage(Arc::new(ActionLedger::default()));
    handle.manage(Arc::new(RequestRegistry::default()));
    handle.manage(Arc::new(RelaySlot::default()));
    handle.manage(Arc::new(WebviewState::default()));
    handle.manage(settings);
    handle.manage(WorkspaceSlot(Mutex::new(Some(
        Workspace::open(ws_dir).expect("workspace opens"),
    ))));
    let hist_dir = temp_dir("history");
    handle.manage(Arc::new(HistoryStore::new(hist_dir)));

    handle
}

#[test]
fn full_access_is_the_settings_snapshot_ui_task_start_reads() {
    // Isolate the Wry event loop like agent_loop_e2e.rs does.
    let _guard = RUNTIME_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();

    let ws_dir = temp_dir("workspace");

    let settings = settings_full_access();

    // This is the exact value `ui_task_start` reads at ui.rs:1883 and assigns
    // to `AgentInput.settings` at ui.rs:1891. Read it from the managed store
    // at runtime — the same store `ui_settings_set` writes to.
    let handle = build_headless_app(settings, &ws_dir);
    let runtime_mode = handle.state::<SettingsStore>().get().permission_mode;

    assert_eq!(
        runtime_mode,
        PermissionMode::FullAccess,
        "the SettingsStore that ui_task_start snapshots into AgentInput.settings must be FullAccess"
    );

    drop(handle);
}
