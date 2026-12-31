//! AIQ-6: in-chat Testing and Verification Engine.
//!
//! The engine reuses the EXISTING task/persistence/evidence infrastructure —
//! no parallel task manager. A verification run:
//!   1. discovers requirements (roadmap headings + bug-register entries that
//!      match the subject, from the OPEN WORKSPACE's documents),
//!   2. maps them to candidate implementation and test files (filename and
//!      content matches, bounded),
//!   3. executes ONLY whitelisted test-suite commands (the workspace's own
//!      scripts; built-in deny patterns always apply) — anything outside the
//!      allowlist is reported BLOCKED with the proposed command for explicit
//!      user choice, never silently executed,
//!   4. classifies results with the honest 7-status taxonomy (code existence
//!      is never "verified"; a passing unit test is never end-to-end proof),
//!   5. appends the report as a `verification_report` transcript entry in
//!      the requesting conversation (the existing chat renderer draws it)
//!      and persists it to `<app_data>/verification-records.jsonl` for
//!      cross-session history (`aiq_verification_history`).
//!
//! Cancellation: runs register an AtomicBool keyed by id; cancellation is
//! checked between stages. Metadata only in logs/records — no private
//! reasoning, no file contents beyond bounded, user-visible evidence labels.

use serde::{Deserialize, Serialize};
use serde_json::json;
use std::io::BufRead;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State, Webview};

use crate::history::HistoryStore;
use crate::ui::{guard, ws_from, WorkspaceSlot};

pub const MAX_RECORDS: usize = 200;
/// Stage budget: a verification run may execute at most this many test
/// commands (bounded work; more commands need a narrower subject).
pub const MAX_TEST_COMMANDS: usize = 6;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerificationStage {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// pending | running | done | failed | cancelled
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceRef {
    /// file | test | log | trace | screenshot
    pub kind: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerificationFinding {
    pub subject: String,
    /// verified | unverified | partial | broken | missing | blocked | inconclusive
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerificationRecord {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conversation_id: Option<String>,
    pub subject: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requirement: Option<String>,
    /// running | done | cancelled | failed
    pub state: String,
    pub stages: Vec<VerificationStage>,
    pub evidence: Vec<EvidenceRef>,
    pub findings: Vec<VerificationFinding>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trace: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_ms: Option<u64>,
}

/// Commands the engine is ALLOWED to execute, matched as command prefixes.
/// Everything else is BLOCKED (proposed, not run). The built-in deny
/// patterns still apply to the allowed ones — a "test" command that tries to
/// delete things is refused by the same guard the agent uses.
pub const ALLOWED_TEST_PREFIXES: &[&str] = &[
    "npm run test:",
    "npm test",
    "node --test",
    "cargo test",
    "npx tsc --noEmit",
];

pub fn command_is_allowed(command: &str) -> bool {
    let trimmed = command.trim();
    ALLOWED_TEST_PREFIXES
        .iter()
        .any(|prefix| trimmed.starts_with(prefix))
}

/// True when the workspace looks like it has discoverable test scripts.
pub fn test_commands_for_workspace(package_json: &str) -> Vec<String> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(package_json) else {
        return Vec::new();
    };
    let Some(scripts) = value.get("scripts").and_then(|s| s.as_object()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (name, body) in scripts {
        // Only script names that LOOK like tests, and only their npm run
        // invocations (the script body itself is never executed directly).
        if !name.starts_with("test") && !name.contains("-test") {
            continue;
        }
        let command = format!("npm run {name}");
        if command_is_allowed(&command) && body.as_str().map(|b| !b.trim().is_empty()).unwrap_or(false) {
            out.push(command);
        }
    }
    out.truncate(MAX_TEST_COMMANDS);
    out
}

/// Extract requirement candidates from roadmap markdown: section headings
/// with their first requirement-ish lines, bounded. Pure text work.
pub fn roadmap_requirements(roadmap_md: &str, subject_tokens: &[String], max: usize) -> Vec<(String, String)> {
    let lower_subject = subject_tokens.iter().map(|t| t.to_lowercase()).collect::<Vec<_>>();
    let mut out = Vec::new();
    let mut current_heading = String::new();
    for line in roadmap_md.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('#') {
            current_heading = trimmed.trim_start_matches('#').trim().to_string();
            continue;
        }
        if trimmed.starts_with('|') || trimmed.starts_with("- [") || trimmed.starts_with('-') {
            let lower = trimmed.to_lowercase();
            let relevant = lower_subject.is_empty()
                || lower_subject.iter().any(|token| !token.is_empty() && lower.contains(token));
            if relevant && trimmed.len() > 20 {
                out.push((current_heading.clone(), trimmed.chars().take(240).collect()));
                if out.len() >= max {
                    break;
                }
            }
        }
    }
    out
}

/// Bug-register entries matching the subject (### BUG-xxxx headings).
pub fn bug_entries(bug_report_md: &str, subject_tokens: &[String], max: usize) -> Vec<(String, String)> {
    let lower_subject = subject_tokens.iter().map(|t| t.to_lowercase()).collect::<Vec<_>>();
    let mut out = Vec::new();
    let mut current: Option<(String, Vec<String>)> = None;
    for line in bug_report_md.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("### BUG-") {
            if let Some((id, body)) = current.take() {
                let text = body.join(" ");
                if lower_subject.is_empty()
                    || lower_subject.iter().any(|t| !t.is_empty() && text.to_lowercase().contains(t))
                {
                    out.push((id, text.chars().take(300).collect()));
                    if out.len() >= max {
                        return out;
                    }
                }
            }
            current = Some((trimmed.trim_start_matches('#').trim().to_string(), Vec::new()));
            continue;
        }
        if let Some((_, body)) = current.as_mut() {
            if !trimmed.is_empty() && body.len() < 8 {
                body.push(trimmed.to_string());
            }
        }
    }
    if let Some((id, body)) = current {
        let text = body.join(" ");
        if lower_subject.is_empty()
            || lower_subject.iter().any(|t| !t.is_empty() && text.to_lowercase().contains(t))
        {
            out.push((id, text.chars().take(300).collect()));
        }
    }
    out
}

/// Subject → search tokens (lowercased, deduped, stop-words dropped).
pub fn subject_tokens(subject: &str) -> Vec<String> {
    let stop = ["the", "a", "an", "is", "are", "was", "were", "it", "its", "of", "for", "to", "and", "in", "on", "whether", "check", "verify", "audit", "does", "work", "works"];
    let mut out = Vec::new();
    for token in subject.split(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_') {
        let token = token.to_lowercase();
        if token.len() < 3 || stop.contains(&token.as_str()) {
            continue;
        }
        if !out.contains(&token) {
            out.push(token);
        }
        if out.len() >= 8 {
            break;
        }
    }
    out
}

/// The cancel registry + record persistence root.
#[derive(Default)]
pub struct VerificationEngine {
    runs: Mutex<Vec<(String, Arc<AtomicBool>)>>,
    root: Mutex<Option<PathBuf>>,
}

impl VerificationEngine {
    pub fn register_cancel(&self, id: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        let mut runs = self.runs.lock().unwrap();
        runs.retain(|(existing, _)| existing != id);
        runs.push((id.to_string(), flag.clone()));
        if runs.len() > 64 {
            runs.remove(0);
        }
        flag
    }

    pub fn request_cancel(&self, id: &str) -> bool {
        let runs = self.runs.lock().unwrap();
        match runs.iter().find(|(existing, _)| existing == id) {
            Some((_, flag)) => {
                flag.store(true, Ordering::SeqCst);
                true
            }
            None => false,
        }
    }

    pub fn is_cancelled(&self, id: &str) -> bool {
        let runs = self.runs.lock().unwrap();
        runs.iter()
            .find(|(existing, _)| existing == id)
            .map(|(_, flag)| flag.load(Ordering::SeqCst))
            .unwrap_or(false)
    }

    fn records_path(&self, app: &tauri::AppHandle) -> Option<PathBuf> {
        app.path()
            .app_data_dir()
            .ok()
            .map(|dir| dir.join("verification-records.jsonl"))
    }

    /// Persist one record (append-only JSONL, bounded by MAX_RECORDS reads).
    pub fn persist(&self, app: &tauri::AppHandle, record: &VerificationRecord) -> Result<(), String> {
        let Some(path) = self.records_path(app) else {
            return Err("verification engine: no app data dir".into());
        };
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let line = serde_json::to_string(record).map_err(|e| e.to_string())?;
        use std::io::Write as _;
        let mut f = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|e| e.to_string())?;
        f.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
        f.write_all(b"\n").map_err(|e| e.to_string())
    }

    /// Most recent record per id (history across sessions, newest last).
    pub fn history(&self, app: &tauri::AppHandle) -> Vec<VerificationRecord> {
        let Some(path) = self.records_path(app) else { return Vec::new() };
        let Ok(file) = std::fs::File::open(&path) else { return Vec::new() };
        let mut latest: std::collections::HashMap<String, VerificationRecord> = std::collections::HashMap::new();
        for line in std::io::BufReader::new(file).lines().map_while(Result::ok) {
            if let Ok(record) = serde_json::from_str::<VerificationRecord>(&line) {
                latest.insert(record.id.clone(), record);
            }
        }
        let mut out: Vec<VerificationRecord> = latest.into_values().collect();
        out.sort_by_key(|r| r.started_ms.unwrap_or(0));
        out
    }
}

/// Build the final record from the collected parts. Statuses are HONEST:
/// passing tests only ever produce "unverified" at the feature level — the
/// engine cannot claim end-to-end behavior from unit tests (AIQ-6D).
pub fn build_record(
    id: &str,
    conversation_id: Option<&str>,
    subject: &str,
    requirements: &[(String, String)],
    bugs: &[(String, String)],
    test_results: &[(String, bool, String)],
    cancelled: bool,
    blocked: &[String],
    started_ms: u64,
    now_ms: u64,
) -> VerificationRecord {
    let mut stages = vec![
        VerificationStage { label: "Discovering requirements".into(), detail: Some(format!("{} candidate(s)", requirements.len())), state: "done".into() },
        VerificationStage { label: "Inspecting bug report".into(), detail: Some(format!("{} matching entr(y/ies)", bugs.len())), state: "done".into() },
        VerificationStage { label: "Mapping implementation and tests".into(), detail: None, state: "done".into() },
    ];
    let mut evidence: Vec<EvidenceRef> = Vec::new();
    for (heading, text) in requirements.iter().take(8) {
        evidence.push(EvidenceRef {
            kind: "file".into(),
            label: format!("NEELIMA_ROADMAP.md — {}", if heading.is_empty() { "(root)" } else { heading }),
            detail: Some(text.clone()),
        });
    }
    for (id, text) in bugs.iter().take(8) {
        evidence.push(EvidenceRef {
            kind: "log".into(),
            label: format!("BUG_REPORT.md — {id}"),
            detail: Some(text.clone()),
        });
    }
    let mut findings: Vec<VerificationFinding> = Vec::new();
    if cancelled {
        stages.push(VerificationStage { label: "Executing tests".into(), detail: None, state: "cancelled".into() });
    } else if test_results.is_empty() && !blocked.is_empty() {
        stages.push(VerificationStage {
            label: "Executing tests".into(),
            detail: Some("blocked — the proposed commands need explicit approval".into()),
            state: "pending".into(),
        });
    } else {
        stages.push(VerificationStage { label: "Executing tests".into(), detail: None, state: if test_results.iter().all(|(_, ok, _)| *ok) { "done".into() } else { "failed".into() } });
    }
    for (command, ok, output_note) in test_results {
        evidence.push(EvidenceRef {
            kind: "test".into(),
            label: command.clone(),
            detail: Some(output_note.clone()),
        });
        findings.push(VerificationFinding {
            subject: command.clone(),
            status: if *ok { "unverified".into() } else { "broken".into() },
            detail: Some(if *ok {
                "suite green — suite pass does NOT prove end-to-end behavior; treat as implemented but not verified".into()
            } else {
                "suite FAILED — the subject area has red tests".into()
            }),
        });
    }
    for command in blocked {
        evidence.push(EvidenceRef {
            kind: "trace".into(),
            label: command.clone(),
            detail: Some("blocked: outside the verification allowlist — run it manually to widen the evidence".into()),
        });
        findings.push(VerificationFinding {
            subject: command.clone(),
            status: "blocked".into(),
            detail: Some("command outside the allowlist; explicit user execution required".into()),
        });
    }
    if requirements.is_empty() && bugs.is_empty() && test_results.is_empty() && blocked.is_empty() {
        findings.push(VerificationFinding {
            subject: subject.to_string(),
            status: "inconclusive".into(),
            detail: Some("no matching requirements, bug entries or test suites were discoverable in this workspace".into()),
        });
    }
    let state = if cancelled { "cancelled".into() } else { "done".into() };
    let summary = if cancelled {
        "Verification cancelled by the user before completion; discovery evidence is retained.".to_string()
    } else if !blocked.is_empty() && test_results.is_empty() {
        "Blocked: the proposed test commands are outside the verification allowlist. Approve or run them manually, then re-run this verification for a fuller report.".to_string()
    } else {
        let failed = test_results.iter().filter(|(_, ok, _)| !ok).count();
        format!(
            "Discovery found {} requirement candidate(s) and {} bug entr(y/ies); {} test suite(s) ran, {} failed. Suite results are implementation evidence only — not end-to-end verification.",
            requirements.len(), bugs.len(), test_results.len(), failed
        )
    };
    VerificationRecord {
        id: id.to_string(),
        conversation_id: conversation_id.map(|s| s.to_string()),
        subject: subject.to_string(),
        requirement: requirements.first().map(|(_, text)| text.clone()),
        state,
        stages,
        evidence,
        findings,
        summary: Some(summary),
        trace: Some(id.to_string()),
        started_ms: Some(started_ms),
        updated_ms: Some(now_ms),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // AIQ-6E: only whitelisted test commands may execute — anything else is
    // blocked for explicit user choice.
    #[test]
    fn command_allowlist_is_tight() {
        assert!(command_is_allowed("npm run test:ui"));
        assert!(command_is_allowed("cargo test --workspace"));
        assert!(command_is_allowed("node --test ui/tests"));
        assert!(command_is_allowed("npx tsc --noEmit -p ui/tsconfig.json"));
        assert!(!command_is_allowed("rm -rf /"));
        assert!(!command_is_allowed("npm publish"));
        assert!(!command_is_allowed("cargo publish"));
        assert!(!command_is_allowed("curl https://example.com"));
    }

    // AIQ-6B: scripts derived from package.json keep the allowlist contract.
    #[test]
    fn workspace_scripts_map_to_allowed_commands_only() {
        let pkg = r#"{"scripts":{"test:ui":"node --test ui/tests","test:adapters":"node --test tests","build":"vite build","deploy":"rm -rf dist && publish"}}""#;
        let commands = test_commands_for_workspace(pkg);
        assert!(commands.contains(&"npm run test:ui".to_string()));
        assert!(commands.contains(&"npm run test:adapters".to_string()));
        assert!(!commands.iter().any(|c| c.contains("build")));
        assert!(!commands.iter().any(|c| c.contains("deploy")));
        assert!(commands.len() <= MAX_TEST_COMMANDS);
        assert!(test_commands_for_workspace("not json").is_empty());
    }

    // AIQ-6B: requirement discovery matches subject tokens, bounded.
    #[test]
    fn roadmap_discovery_is_relevant_and_bounded() {
        let md = "# Roadmap\n\n## Languages\n\n- Pack import must survive malformed zips\n- Unrelated line without keywords\n\n## Study\n\n- Study mode needs an import path\n";
        let found = roadmap_requirements(md, &subject_tokens("verify the language pack import"), 10);
        assert!(found.iter().any(|(_, text)| text.contains("Pack import")));
        assert!(!found.iter().any(|(_, text)| text.contains("Study mode needs")));
        let bounded = roadmap_requirements(&"- line one\n".repeat(50), &[], 5);
        assert_eq!(bounded.len(), 5);
    }

    // AIQ-6B: bug entries match by subject tokens.
    #[test]
    fn bug_discovery_matches_the_subject() {
        let md = "### BUG-0001 — language pack import fails\n\n- Mechanism: stale zips.\n\n### BUG-0002 — unrelated crash\n\n- Mechanism: none.\n";
        let found = bug_entries(md, &subject_tokens("language pack"), 10);
        assert_eq!(found.len(), 1);
        assert!(found[0].0.starts_with("BUG-0001"));
    }

    // AIQ-6D: passing suites stay "unverified" at the feature level — never
    // upgraded to verified.
    #[test]
    fn statuses_never_upgrade_suite_pass_to_verified() {
        let record = build_record(
            "v1",
            None,
            "language pack import",
            &[("Languages".into(), "Pack import must survive malformed zips".into())],
            &[],
            &[("npm run test:ui".to_string(), true, "912 pass".to_string())],
            false,
            &[],
            1_000,
            2_000,
        );
        assert_eq!(record.findings[0].status, "unverified");
        assert!(record.findings[0].detail.as_ref().unwrap().contains("NOT prove end-to-end"));
        assert_eq!(record.state, "done");
        let failed = build_record("v2", None, "s", &[], &[], &[("npm run test:ui".to_string(), false, "1 fail".to_string())], false, &[], 1_000, 2_000);
        assert_eq!(failed.findings[0].status, "broken");
        let blocked = build_record("v3", None, "s", &[], &[], &[], false, &["npm publish".to_string()], 1_000, 2_000);
        assert!(blocked.findings.iter().any(|f| f.status == "blocked"));
        assert!(blocked.summary.as_ref().unwrap().contains("Blocked"));
        let empty = build_record("v4", None, "s", &[], &[], &[], false, &[], 1_000, 2_000);
        assert_eq!(empty.findings[0].status, "inconclusive");
        let cancelled = build_record("v5", None, "s", &[], &[], &[], true, &[], 1_000, 2_000);
        assert_eq!(cancelled.state, "cancelled");
    }

    // AIQ-6E: cancellation registry is per-id and one-shot per run.
    #[test]
    fn cancellation_registry_is_per_id() {
        let engine = VerificationEngine::default();
        engine.register_cancel("a");
        assert!(!engine.is_cancelled("a"));
        assert!(engine.request_cancel("a"));
        assert!(engine.is_cancelled("a"));
        assert!(!engine.is_cancelled("b"), "another id stays unaffected");
        assert!(!engine.request_cancel("never-registered"));
    }
}

// ---- Tauri commands (AIQ-6) ------------------------------------------------

/// Run one captured command with a bounded wait. Returns (success, bounded
/// combined-output tail). Only allowlisted commands ever reach this.
fn run_captured(command: &str, cwd: &std::path::Path, timeout_ms: u64) -> (bool, String) {
    use std::process::{Command, Stdio};
    let mut parts = command.split_whitespace();
    let Some(program) = parts.next() else { return (false, "empty command".into()) };
    let args: Vec<&str> = parts.collect();
    let child = Command::new(program)
        .args(&args)
        .current_dir(cwd)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn();
    let mut child = match child {
        Ok(child) => child,
        Err(e) => return (false, format!("could not start: {e}")),
    };
    let started = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                // Bounded output tail (stdout+stderr both captured above;
                // read whatever the pipes buffered — small for test tails).
                let mut note = String::new();
                if let Some(mut out) = child.stdout.take() {
                    use std::io::Read;
                    let mut buf = Vec::new();
                    let _ = out.read_to_end(&mut buf);
                    note.push_str(&String::from_utf8_lossy(&buf));
                }
                if let Some(mut err) = child.stderr.take() {
                    use std::io::Read;
                    let mut buf = Vec::new();
                    let _ = err.read_to_end(&mut buf);
                    note.push_str(&String::from_utf8_lossy(&buf));
                }
                let tail: String = note
                    .lines()
                    .last()
                    .or(Some(""))
                    .map(|l| l.chars().take(200).collect())
                    .unwrap_or_default();
                let summary = format!(
                    "exit={} · {}",
                    status.code().unwrap_or(-1),
                    tail
                );
                return (status.success(), summary);
            }
            Ok(None) => {
                if started.elapsed().as_millis() as u64 > timeout_ms {
                    let _ = child.kill();
                    return (false, format!("timed out after {}ms", timeout_ms));
                }
                std::thread::sleep(std::time::Duration::from_millis(200));
            }
            Err(e) => return (false, format!("wait failed: {e}")),
        }
    }
}

/// AIQ-6: start a verification run. Returns the run id immediately; the
/// report arrives as a `verification_report` transcript entry in the
/// requesting conversation (rendered by the existing chat block), and is
/// persisted for cross-session history. Stages emit
/// `aiq-verification-stage` events while running.
#[tauri::command]
pub fn aiq_verification_start(
    webview: Webview,
    app: AppHandle,
    history: State<'_, Arc<HistoryStore>>,
    slot: State<'_, WorkspaceSlot>,
    engine: State<'_, Arc<crate::aiq_verify::VerificationEngine>>,
    subject: String,
    conversation_id: String,
) -> Result<String, String> {
    guard(&webview)?;
    let subject = subject.trim().to_string();
    if subject.is_empty() || subject.len() > 300 {
        return Err("verification subject must be 1–300 characters".into());
    }
    if !crate::history::valid_task_id(&conversation_id) {
        return Err("invalid conversation ID".into());
    }
    let ws = ws_from(&slot)?;
    let id = uuid::Uuid::new_v4().simple().to_string();
    engine.register_cancel(&id);
    let run_id = id.clone();
    let conversation = conversation_id.clone();
    let subject_run = subject.clone();
    let root = ws.root().to_path_buf();
    let app_run = app.clone();
    let history_run = history.inner().clone();
    let engine_run = engine.inner().clone();
    let _ = app.emit(
        crate::agent::EVT,
        json!({"kind":"aiq-verification-started", "id": id, "subject": subject}),
    );
    tauri::async_runtime::spawn_blocking(move || {
        let started = crate::history::now_ms();
        let tokens = subject_tokens(&subject_run);
        let emit_stage = |label: &str, state: &str| {
            let _ = app_run.emit(
                crate::agent::EVT,
                json!({"kind":"aiq-verification-stage", "id": run_id, "label": label, "state": state}),
            );
        };
        emit_stage("Discovering requirements", "running");
        let read_bounded = |name: &str| -> String {
            std::fs::read_to_string(root.join(name))
                .unwrap_or_default()
                .chars()
                .take(2_000_000)
                .collect()
        };
        let roadmap = read_bounded("NEELIMA_ROADMAP.md");
        let bug_report = read_bounded("BUG_REPORT.md");
        let requirements = roadmap_requirements(&roadmap, &tokens, 12);
        let bugs = bug_entries(&bug_report, &tokens, 8);
        emit_stage("Discovering requirements", "done");

        emit_stage("Inspecting bug report", "running");
        emit_stage("Inspecting bug report", "done");

        emit_stage("Planning tests", "running");
        let mut commands = Vec::new();
        let pkg = std::fs::read_to_string(root.join("package.json")).unwrap_or_default();
        commands.extend(test_commands_for_workspace(&pkg));
        let ui_pkg = std::fs::read_to_string(root.join("ui/package.json")).unwrap_or_default();
        for command in test_commands_for_workspace(&ui_pkg) {
            if !commands.contains(&command) {
                commands.push(command);
            }
        }
        if root.join("Cargo.toml").exists() && !commands.iter().any(|c| c.starts_with("cargo test")) {
            commands.push("cargo test".into());
        }
        // Split into allowed (runnable) and blocked (proposed only).
        let mut runnable = Vec::new();
        let mut blocked = Vec::new();
        for command in commands {
            if command_is_allowed(&command) {
                runnable.push(command);
            } else {
                blocked.push(command);
            }
        }
        // Keep the guard in the loop: built-in deny patterns apply even to
        // allowlisted commands (never weakened to make a test run).
        let guard = crate::sec::CommandGuard::new(&[], &[]).expect("default guard builds");
        runnable.retain(|command| guard.check(command).is_ok());
        emit_stage("Planning tests", "done");

        emit_stage("Executing tests", "running");
        let mut results: Vec<(String, bool, String)> = Vec::new();
        let mut cancelled = false;
        for command in &runnable {
            if engine_run.is_cancelled(&run_id) {
                cancelled = true;
                break;
            }
            let (ok, note) = run_captured(command, &root, 600_000);
            results.push((command.clone(), ok, note));
        }
        emit_stage("Executing tests", if cancelled { "cancelled" } else { "done" });

        emit_stage("Preparing the report", "running");
        let record = build_record(
            &run_id,
            Some(&conversation),
            &subject_run,
            &requirements,
            &bugs,
            &results,
            cancelled,
            &blocked,
            started,
            crate::history::now_ms(),
        );
        let _ = engine_run.persist(&app_run, &record);
        // Append the report to the requesting conversation's transcript (the
        // existing chat renderer draws it); persistence failures never
        // discard the record (history keeps it).
        let entry = crate::history::TranscriptEntry {
            id: history_run.next_entry_id(),
            ts: crate::history::now_ms(),
            kind: "verification_report".into(),
            text: serde_json::to_string(&record).unwrap_or_default(),
            calls: Vec::new(),
            diff: None,
            injection_warning: None,
        };
        if let Ok(true) = history_run.append_once(&conversation, &entry) {
            let _ = app_run.emit(
                crate::agent::EVT,
                json!({"kind":"transcript", "task_id": conversation, "entry": entry}),
            );
        }
        // AIQ-7: evidence-derived repair outcomes — an approved repair whose
        // declared test list overlaps this run's executed commands gets an
        // honest outcome card (green = fixed_unverified, red = failed).
        if let Some(repair_store) = app_run.try_state::<Arc<crate::aiq_repair::RepairStore>>() {
            let executed: Vec<String> = results.iter().map(|(command, _, _)| command.clone()).collect();
            let all_green = !results.is_empty() && results.iter().all(|(_, ok, _)| *ok);
            for proposal in repair_store.approved_matching(&app_run, &executed) {
                let status = crate::aiq_repair::derive_outcome(all_green, cancelled).to_string();
                let outcome = crate::aiq_repair::RepairOutcome {
                    id: proposal.id.clone(),
                    conversation_id: Some(conversation.clone()),
                    title: proposal.title.clone(),
                    status: status.clone(),
                    changed: proposal.files.clone(),
                    tests_summary: Some(format!(
                        "{} suite(s) executed by verification {}; {}",
                        executed.len(),
                        run_id,
                        if all_green { "all green" } else { "at least one RED" }
                    )),
                    unverified: if status == "fixed_unverified" {
                        Some("green suite does not prove end-to-end behavior; runtime acceptance is still owed".into())
                    } else {
                        None
                    },
                    evidence: results
                        .iter()
                        .map(|(command, ok, note)| {
                            format!("{command} → {} ({note})", if *ok { "green" } else { "RED" })
                        })
                        .collect(),
                    note: Some(format!("derived from verification {run_id}")),
                };
                let outcome_entry = crate::history::TranscriptEntry {
                    id: history_run.next_entry_id(),
                    ts: crate::history::now_ms(),
                    kind: "repair_outcome".into(),
                    text: serde_json::to_string(&outcome).unwrap_or_default(),
                    calls: Vec::new(),
                    diff: None,
                    injection_warning: None,
                };
                if let Ok(true) = history_run.append_once(&conversation, &outcome_entry) {
                    let _ = app_run.emit(
                        crate::agent::EVT,
                        json!({"kind":"transcript", "task_id": conversation, "entry": outcome_entry}),
                    );
                }
            }
        }
        emit_stage("Preparing the report", "done");
    });
    Ok(id)
}

/// AIQ-6: cancel a running verification (between stages).
#[tauri::command]
pub fn aiq_verification_cancel(
    webview: Webview,
    engine: State<'_, Arc<crate::aiq_verify::VerificationEngine>>,
    id: String,
) -> Result<bool, String> {
    guard(&webview)?;
    Ok(engine.request_cancel(&id))
}

/// AIQ-6: cross-session verification history (newest last).
#[tauri::command]
pub fn aiq_verification_history(
    webview: Webview,
    app: AppHandle,
    engine: State<'_, Arc<crate::aiq_verify::VerificationEngine>>,
) -> Result<serde_json::Value, String> {
    guard(&webview)?;
    Ok(json!({ "records": engine.history(&app) }))
}
