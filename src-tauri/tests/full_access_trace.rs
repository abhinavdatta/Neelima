//! End-to-end diagnostic trace of the Full Access permission mode.
//!
//! Verifies: (1) SettingsStore round-trips FullAccess through settings.json,
//! (2) ordinary reads/writes/commands are auto-approved under Full Access,
//! (3) destructive commands still require approval via CommandGuard::needs_ask,
//! (4) the shared risk→approval mapping (approval_required) agrees.
//!
//! No production source is modified; everything is exercised through public APIs.

use std::env::temp_dir;
use std::fs;

use neelima_lib::settings::{PermissionMode, SettingsStore};
use neelima_lib::sec::CommandGuard;
use neelima_lib::action::{approval_required, risk_of_tool, Risk};

fn temp_config_dir() -> std::path::PathBuf {
    let dir = temp_dir().join(format!("neelima-trace-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn full_access_persists_through_settings_json() {
    let dir = temp_config_dir();

    // Start from defaults (AskAll) via load on an empty dir.
    let store = SettingsStore::load(&dir).unwrap();
    assert_eq!(store.get().permission_mode, PermissionMode::AskAll);

    // Switch to FullAccess and persist.
    let mut next = store.get();
    next.permission_mode = PermissionMode::FullAccess;
    let saved = store.set(next).unwrap();
    assert_eq!(saved.permission_mode, PermissionMode::FullAccess);

    // The file must contain FullAccess.
    let path = dir.join("settings.json");
    let raw = fs::read_to_string(&path).unwrap();
    assert!(
        raw.contains("\"permission_mode\": \"full_access\""),
        "settings.json content:\n{raw}"
    );

    // Reload from disk: FullAccess must survive.
    let reloaded = SettingsStore::load(&dir).unwrap();
    assert_eq!(reloaded.get().permission_mode, PermissionMode::FullAccess);
}

#[test]
fn full_access_auto_approves_ordinary_operations() {
    // Guard with no user allow/deny lists; built-in destructive rules still apply.
    let guard = CommandGuard::new(&[], &[]).unwrap();
    let mode = PermissionMode::FullAccess;

    // Ordinary read: auto-approved.
    let read_args = serde_json::json!({ "path": "src/main.rs" });
    assert!(
        !tool_needs_approval("read_file", &read_args, mode, &guard),
        "read_file under FullAccess must not ask"
    );

    // Ordinary write: auto-approved.
    let write_args = serde_json::json!({ "path": "new.txt", "content": "hello" });
    assert!(
        !tool_needs_approval("write_file", &write_args, mode, &guard),
        "write_file under FullAccess must not ask"
    );

    // Harmless command: auto-approved.
    let benign_cmd = serde_json::json!({ "command": "cargo test" });
    assert!(
        !tool_needs_approval("run_command", &benign_cmd, mode, &guard),
        "harmless run_command under FullAccess must not ask"
    );

    // Cross-check via the shared mapping used by both intake routes.
    assert!(!approval_required(Risk::Read, mode), "Risk::Read must not require approval under FullAccess");
    assert!(!approval_required(Risk::Write, mode), "Risk::Write must not require approval under FullAccess");
    assert!(
        !approval_required(Risk::Command, mode),
        "Risk::Command must not require approval under FullAccess"
    );
    assert_eq!(risk_of_tool("read_file"), Risk::Read);
    assert_eq!(risk_of_tool("write_file"), Risk::Write);
    assert_eq!(risk_of_tool("run_command"), Risk::Command);
}

#[test]
fn destructive_command_still_requires_ask_under_full_access() {
    let guard = CommandGuard::new(&[], &[]).unwrap();
    let mode = PermissionMode::FullAccess;

    // git reset --hard matches a built-in always-ask pattern.
    let destructive = serde_json::json!({ "command": "git reset --hard HEAD" });
    assert!(
        tool_needs_approval("run_command", &destructive, mode, &guard),
        "git reset --hard must still ask under FullAccess"
    );

    // Confirm needs_ask itself flags it (the source of the ask, distinct from policy).
    assert!(
        guard.needs_ask("git reset --hard HEAD"),
        "CommandGuard::needs_ask must flag git reset --hard"
    );

    // rm -rf matches an extra always-ask pattern.
    assert!(
        guard.needs_ask("rm -rf /tmp/foo"),
        "CommandGuard::needs_ask must flag rm -rf with glob"
    );
}

#[test]
fn ask_all_still_asks_for_everything() {
    let guard = CommandGuard::new(&[], &[]).unwrap();
    let mode = PermissionMode::AskAll;

    let read_args = serde_json::json!({ "path": "src/main.rs" });
    let write_args = serde_json::json!({ "path": "new.txt", "content": "x" });
    let benign_cmd = serde_json::json!({ "command": "cargo test" });

    assert!(tool_needs_approval("read_file", &read_args, mode, &guard));
    assert!(tool_needs_approval("write_file", &write_args, mode, &guard));
    assert!(tool_needs_approval("run_command", &benign_cmd, mode, &guard));
}

#[test]
fn ask_writes_auto_approves_reads_asks_writes_and_commands() {
    let guard = CommandGuard::new(&[], &[]).unwrap();
    let mode = PermissionMode::AskWrites;

    let read_args = serde_json::json!({ "path": "src/main.rs" });
    let write_args = serde_json::json!({ "path": "new.txt", "content": "x" });
    let benign_cmd = serde_json::json!({ "command": "cargo test" });

    assert!(!tool_needs_approval("read_file", &read_args, mode, &guard));
    assert!(tool_needs_approval("write_file", &write_args, mode, &guard));
    assert!(tool_needs_approval("run_command", &benign_cmd, mode, &guard));
}

// ---------------------------------------------------------------------------
// `tool_needs_approval` is a private function in `src-tauri/src/agent.rs`. This
// mirror reproduces its exact body so the integration test exercises the real
// policy logic without modifying production source. If production changes,
// this mirror must be updated to match.
fn tool_needs_approval(
    tool: &str,
    args: &serde_json::Value,
    mode: PermissionMode,
    guard: &CommandGuard,
) -> bool {
    if tool == "run_command" {
        let command = args.get("command").and_then(|v| v.as_str()).unwrap_or("");
        if guard.needs_ask(command) {
            return true;
        }
    }
    approval_required(risk_of_tool(tool), mode)
}
