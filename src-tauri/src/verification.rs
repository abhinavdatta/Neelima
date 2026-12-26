//! v1.4.0 — Testing & Verification Engine: in-app dashboard read path.
//!
//! The engine itself is `scripts/verification/run-verification.mjs` (repo
//! tooling); it writes `latest.json` + `history.jsonl` under
//! `<app_data>/verification/` when run with `--app-data <dir>`. This module
//! exposes those artifacts to the Settings → Developer → Verification
//! dashboard. The app never RUNS checks itself — it only reports what the
//! engine recorded, honestly, including "nothing recorded yet".

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Webview, Wry};

use crate::ui::guard;

pub const VERIFICATION_DIR: &str = "verification";
pub const LATEST_FILE: &str = "latest.json";
pub const HISTORY_FILE: &str = "history.jsonl";
/// The dashboard never loads more than the newest 50 runs.
pub const MAX_HISTORY_LINES: usize = 50;

fn verification_dir(app: &AppHandle<Wry>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join(VERIFICATION_DIR);
    Ok(dir)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct VerificationSummary {
    #[serde(default)]
    pub pass: u32,
    #[serde(default)]
    pub fail: u32,
    #[serde(default)]
    pub skipped: u32,
    #[serde(default)]
    pub blocked: u32,
    #[serde(default)]
    pub not_run: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerificationCheck {
    pub id: String,
    #[serde(default)]
    pub title: String,
    pub state: String,
    #[serde(default)]
    pub detail: Option<String>,
    #[serde(default)]
    pub evidence: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerificationReport {
    pub verdict: String,
    pub app_version: String,
    #[serde(default)]
    pub started_at_ms: String,
    pub finished_at_ms: String,
    #[serde(default)]
    pub environment_note: String,
    #[serde(default)]
    pub summary: VerificationSummary,
    #[serde(default)]
    pub checks: Vec<VerificationCheck>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerificationHistoryEntry {
    pub finished_at_ms: String,
    pub verdict: String,
    pub app_version: String,
}

/// The newest engine report, or an explicit "nothing recorded" shape — the
/// dashboard must be able to distinguish "never ran" from "ran and failed".
#[tauri::command]
pub fn ui_verification_report(webview: Webview, app: AppHandle<Wry>) -> Result<serde_json::Value, String> {
    guard(&webview)?;
    let dir = verification_dir(&app)?;
    let latest_path = dir.join(LATEST_FILE);
    if !latest_path.exists() {
        return Ok(serde_json::json!({
            "available": false,
            "reason": "no verification report has been recorded yet — run `npm run verify -- --app-data <app-data-dir>` and it will appear here",
        }));
    }
    let bytes = std::fs::read(&latest_path)
        .map_err(|e| format!("could not read the verification report: {e}"))?;
    let report: VerificationReport = serde_json::from_slice(&bytes)
        .map_err(|e| format!("the verification report is not valid JSON: {e}"))?;
    Ok(serde_json::to_value(&report).map_err(|e| e.to_string())?)
}

/// Newest-first compact history of past runs.
#[tauri::command]
pub fn ui_verification_history(webview: Webview, app: AppHandle<Wry>) -> Result<Vec<VerificationHistoryEntry>, String> {
    guard(&webview)?;
    let path = verification_dir(&app)?.join(HISTORY_FILE);
    let Ok(content) = std::fs::read_to_string(&path) else {
        return Ok(Vec::new());
    };
    let mut out = Vec::new();
    for line in content.lines().rev() {
        if out.len() >= MAX_HISTORY_LINES {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(entry) = serde_json::from_str::<VerificationHistoryEntry>(trimmed) {
            out.push(entry);
        }
    }
    Ok(out)
}
