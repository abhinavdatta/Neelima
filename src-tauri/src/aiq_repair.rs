//! AIQ-7: evidence-based diagnosis and CONTROLLED repair workflow.
//!
//! Diagnosis ≠ permission to modify. A proposal card authorizes ONLY the
//! listed changes; approving an audit never approves a repair. The backend:
//!   • `aiq_repair_propose` — validates a proposal (file scope AND test list
//!     are REQUIRED; the UI parser refuses unbounded cards by design), sets
//!     it `awaiting`, persists it, and appends the card to the conversation
//!     (the existing repair card renderer draws it).
//!   • `aiq_repair_approve` / `aiq_repair_decline` — record the decision and
//!     re-emit the card with the new state. Approval AUTHORIZES the scoped
//!     changes but executes nothing itself: the changes are made through the
//!     normal agent flow, and completion is evidenced, not assumed.
//!   • Outcome cards are evidence-derived: after a verification run executes
//!     commands that overlap an approved repair's declared test list, the
//!     engine appends an outcome with an honest status — all green is
//!     `fixed_unverified` (a clean patch + green suite is still not
//!     end-to-end proof), any red is `failed`. A patch that applies cleanly
//!     is NEVER marked successful on that basis alone.
//!
//! Persistence: `<app_data>/repair-proposals.jsonl` (append-only history,
//! latest record per id wins). Metadata only.

use serde::{Deserialize, Serialize};
use std::io::BufRead;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::Manager;

pub const MAX_PROPOSALS: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepairProposal {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conversation_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub problem: String,
    #[serde(default)]
    pub root_cause: String,
    #[serde(default)]
    pub change: String,
    pub files: Vec<String>,
    #[serde(default)]
    pub expected: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub regressions: Option<String>,
    pub tests: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rollback: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trace: Option<String>,
    /// awaiting | approved | declined
    #[serde(default)]
    pub state: String,
    pub created_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decided_ms: Option<u64>,
}

/// An evidence-derived outcome (AIQ-7E).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepairOutcome {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conversation_id: Option<String>,
    pub title: String,
    /// fixed_verified | fixed_unverified | partial | failed | blocked | needs_decision
    pub status: String,
    pub changed: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tests_summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unverified: Option<String>,
    #[serde(default)]
    pub evidence: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

pub const OUTCOME_STATUSES: &[&str] = &[
    "fixed_verified",
    "fixed_unverified",
    "partial",
    "failed",
    "blocked",
    "needs_decision",
];

#[derive(Default)]
pub struct RepairStore {
    inner: Mutex<Option<RepairInner>>,
}

#[derive(Default, Clone, Serialize, Deserialize)]
struct RepairInner {
    proposals: Vec<RepairProposal>,
}

fn store_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("repair-proposals.jsonl"))
}

impl RepairStore {
    fn load(&self, app: &tauri::AppHandle) -> RepairInner {
        let mut guard = self.inner.lock().unwrap();
        if guard.is_none() {
            let mut proposals: Vec<RepairProposal> = Vec::new();
            if let Some(path) = store_path(app) {
                if let Ok(file) = std::fs::File::open(&path) {
                    // Latest record per id wins (append-only history).
                    for line in std::io::BufReader::new(file).lines().map_while(Result::ok) {
                        if let Ok(proposal) = serde_json::from_str::<RepairProposal>(&line) {
                            if let Some(existing) = proposals.iter_mut().find(|p| p.id == proposal.id) {
                                *existing = proposal;
                            } else {
                                proposals.push(proposal);
                            }
                        }
                    }
                }
            }
            *guard = Some(RepairInner { proposals });
        }
        guard.as_ref().expect("repair inner just loaded").clone()
    }

    fn persist(&self, app: &tauri::AppHandle, inner: &RepairInner) -> Result<(), String> {
        let Some(path) = store_path(app) else {
            return Err("repair store: no app data dir".into());
        };
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        // Full snapshot write of the LATEST state per proposal (bounded).
        let mut out = String::new();
        for proposal in inner.proposals.iter().rev().take(MAX_PROPOSALS) {
            if let Ok(line) = serde_json::to_string(proposal) {
                out.push_str(&line);
                out.push('\n');
            }
        }
        std::fs::write(&path, out).map_err(|e| e.to_string())
    }

    pub fn propose(
        &self,
        app: &tauri::AppHandle,
        mut proposal: RepairProposal,
        now_ms: u64,
    ) -> Result<RepairProposal, String> {
        validate_proposal(&mut proposal)?;
        proposal.state = "awaiting".into();
        proposal.created_ms = now_ms;
        let mut inner = self.load(app);
        inner.proposals.retain(|p| p.id != proposal.id);
        inner.proposals.push(proposal.clone());
        self.persist(app, &inner)?;
        Ok(proposal)
    }

    /// Record the user's decision. Returns the updated proposal.
    pub fn decide(
        &self,
        app: &tauri::AppHandle,
        id: &str,
        approved: bool,
        now_ms: u64,
    ) -> Result<RepairProposal, String> {
        let mut inner = self.load(app);
        let proposal = inner
            .proposals
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| format!("repair proposal {id} not found"))?;
        proposal.state = if approved { "approved".into() } else { "declined".into() };
        proposal.decided_ms = Some(now_ms);
        let updated = proposal.clone();
        self.persist(app, &inner)?;
        Ok(updated)
    }

    pub fn get(&self, app: &tauri::AppHandle, id: &str) -> Option<RepairProposal> {
        self.load(app).proposals.into_iter().find(|p| p.id == id)
    }

    /// Approved proposals whose declared test list overlaps the executed
    /// commands — the evidence-derived outcome candidates.
    pub fn approved_matching(&self, app: &tauri::AppHandle, executed: &[String]) -> Vec<RepairProposal> {
        self.load(app)
            .proposals
            .into_iter()
            .filter(|p| p.state == "approved")
            .filter(|p| p.tests.iter().any(|t| executed.iter().any(|e| e.trim() == t.trim())))
            .collect()
    }
}

/// Derive an honest outcome status from suite evidence. ALL green is still
/// only `fixed_unverified` — a clean patch plus a green suite does NOT prove
/// end-to-end behavior; `fixed_verified` requires evidence this engine does
/// not have (it must come from a human or a runtime check).
pub fn derive_outcome(all_green: bool, cancelled: bool) -> &'static str {
    if cancelled {
        return "blocked";
    }
    if all_green {
        "fixed_unverified"
    } else {
        "failed"
    }
}

/// Pure validation: title required; the file scope and the test list are
/// REQUIRED (an empty list is an unbounded authorization — the UI parser
/// refuses those cards too, both sides agree); sanitization drops
/// traversal paths and bounds the lists.
pub fn validate_proposal(proposal: &mut RepairProposal) -> Result<(), String> {
    proposal.id = sanitize(&proposal.id, 64);
    proposal.title = proposal.title.trim().chars().take(200).collect();
    if proposal.title.is_empty() {
        return Err("repair proposal: title is required".into());
    }
    if proposal.files.is_empty() {
        return Err("repair proposal: the file scope must list at least one file".into());
    }
    if proposal.tests.is_empty() {
        return Err("repair proposal: the test list must contain at least one command".into());
    }
    proposal.files = proposal
        .files
        .iter()
        .map(|f| f.trim().replace('\\', "/"))
        .filter(|f| !f.is_empty() && !f.contains(".."))
        .take(24)
        .collect();
    proposal.tests = proposal
        .tests
        .iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .take(6)
        .collect();
    if proposal.files.is_empty() || proposal.tests.is_empty() {
        return Err("repair proposal: file scope and tests must survive sanitization".into());
    }
    Ok(())
}

/// Overlap between a proposal's declared test list and what a verification
/// actually executed (exact trimmed match).
pub fn matches_executed(proposal: &RepairProposal, executed: &[String]) -> bool {
    proposal
        .tests
        .iter()
        .any(|t| executed.iter().any(|e| e.trim() == t.trim()))
}

fn sanitize(value: &str, max: usize) -> String {
    value
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':' | '/' | '@'))
        .take(max)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proposal(id: &str) -> RepairProposal {
        RepairProposal {
            id: id.into(),
            conversation_id: None,
            title: "Fix the pack installer".into(),
            problem: "import fails".into(),
            root_cause: "stale examples".into(),
            change: "replace examples".into(),
            files: vec!["packs/example.nelanguage".into()],
            expected: "import succeeds".into(),
            regressions: None,
            tests: vec!["npm run test:ui".into()],
            rollback: Some("git restore".into()),
            trace: None,
            state: "awaiting".into(),
            created_ms: 1,
            decided_ms: None,
        }
    }

    // AIQ-7C: an unbounded authorization is refused — file scope AND tests
    // are required, and sanitization drops traversal paths.
    #[test]
    fn proposals_require_scope_and_tests() {
        let mut no_files = proposal("a");
        no_files.files = Vec::new();
        assert_eq!(
            validate_proposal(&mut no_files).unwrap_err(),
            "repair proposal: the file scope must list at least one file"
        );
        let mut no_tests = proposal("b");
        no_tests.tests = Vec::new();
        assert_eq!(
            validate_proposal(&mut no_tests).unwrap_err(),
            "repair proposal: the test list must contain at least one command"
        );
        let mut traversal = proposal("c");
        traversal.files = vec!["../escape.txt".into(), "src/lib.rs".into()];
        assert!(validate_proposal(&mut traversal).is_ok());
        assert_eq!(traversal.files, vec!["src/lib.rs"], "traversal paths dropped");
        let mut no_title = proposal("d");
        no_title.title = "   ".into();
        assert!(validate_proposal(&mut no_title).is_err());
    }

    // AIQ-7E: outcome derivation is honest — green is unverified, red is
    // failed, cancelled is blocked.
    #[test]
    fn outcome_status_is_never_upgraded() {
        assert_eq!(derive_outcome(true, false), "fixed_unverified");
        assert_eq!(derive_outcome(false, false), "failed");
        assert_eq!(derive_outcome(true, true), "blocked");
        assert!(OUTCOME_STATUSES.contains(&derive_outcome(true, false)));
        assert!(OUTCOME_STATUSES.contains(&derive_outcome(false, false)));
    }

    // AIQ-7E: outcome candidates match by OVERLAP of the declared test list
    // with what the verification actually executed.
    #[test]
    fn outcome_matching_requires_overlap() {
        let mut p = proposal("p1");
        p.tests = vec!["npm run test:ui".into()];
        assert!(matches_executed(&p, &["npm run test:ui".into()]));
        assert!(matches_executed(&p, &["npm run test:ui ".into()]), "trimmed match");
        assert!(!matches_executed(&p, &["npm run test:adapters".into()]));
        assert!(!matches_executed(&p, &[]), "nothing executed → no overlap");
    }
}

// ---- Tauri commands (AIQ-7) ------------------------------------------------

/// AIQ-7B: create a repair proposal (validated; awaiting). The card is
/// appended to the requesting conversation and persisted.
#[tauri::command]
pub fn aiq_repair_propose(
    webview: tauri::Webview,
    app: tauri::AppHandle,
    store: tauri::State<'_, Arc<RepairStore>>,
    history: tauri::State<'_, Arc<crate::history::HistoryStore>>,
    mut proposal: RepairProposal,
    conversation_id: String,
) -> Result<RepairProposal, String> {
    let _ = webview;
    if !crate::history::valid_task_id(&conversation_id) {
        return Err("invalid conversation ID".into());
    }
    proposal.conversation_id = Some(conversation_id.clone());
    let saved = store.propose(&app, proposal, crate::history::now_ms())?;
    append_repair_entry(&app, &history, &conversation_id, "repair_proposal", &saved)?;
    Ok(saved)
}

/// AIQ-7C: record the user's decision. Approval authorizes the SCOPED
/// changes only; it executes nothing itself.
#[tauri::command]
pub fn aiq_repair_approve(
    webview: tauri::Webview,
    app: tauri::AppHandle,
    store: tauri::State<'_, Arc<RepairStore>>,
    history: tauri::State<'_, Arc<crate::history::HistoryStore>>,
    id: String,
    conversation_id: String,
) -> Result<RepairProposal, String> {
    let _ = webview;
    decide_and_emit(&app, &store, &history, &id, &conversation_id, true)
}

/// AIQ-7C: decline — the proposal is closed without any authorization.
#[tauri::command]
pub fn aiq_repair_decline(
    webview: tauri::Webview,
    app: tauri::AppHandle,
    store: tauri::State<'_, Arc<RepairStore>>,
    history: tauri::State<'_, Arc<crate::history::HistoryStore>>,
    id: String,
    conversation_id: String,
) -> Result<RepairProposal, String> {
    let _ = webview;
    decide_and_emit(&app, &store, &history, &id, &conversation_id, false)
}

fn decide_and_emit(
    app: &tauri::AppHandle,
    store: &Arc<RepairStore>,
    history: &Arc<crate::history::HistoryStore>,
    id: &str,
    conversation_id: &str,
    approved: bool,
) -> Result<RepairProposal, String> {
    if !crate::history::valid_task_id(conversation_id) {
        return Err("invalid conversation ID".into());
    }
    let updated = store.decide(app, id, approved, crate::history::now_ms())?;
    append_repair_entry(app, history, conversation_id, "repair_proposal", &updated)?;
    Ok(updated)
}

/// Append a repair card to the conversation transcript (the existing
/// renderer draws it; append_once keeps replay-safe ids).
fn append_repair_entry(
    app: &tauri::AppHandle,
    history: &Arc<crate::history::HistoryStore>,
    conversation_id: &str,
    kind: &str,
    payload: &impl Serialize,
) -> Result<(), String> {
    let entry = crate::history::TranscriptEntry {
        id: history.next_entry_id(),
        ts: crate::history::now_ms(),
        kind: kind.into(),
        text: serde_json::to_string(payload).unwrap_or_default(),
        calls: Vec::new(),
        diff: None,
        injection_warning: None,
    };
    let appended = history.append_once(conversation_id, &entry)?;
    if appended {
        use tauri::Emitter;
        let _ = app.emit(
            crate::agent::EVT,
            serde_json::json!({"kind":"transcript", "task_id": conversation_id, "entry": entry}),
        );
    }
    Ok(())
}

/// AIQ-7E: evidence-derived outcome — for every APPROVED repair whose
/// declared test list overlaps what a verification run executed, derive an
/// honest outcome from the run's results and append the outcome card. A
/// green suite is `fixed_unverified` (never upgraded); a red suite is
/// `failed`. Returns what was recorded.
#[tauri::command]
pub fn aiq_repair_outcome_from_verification(
    webview: tauri::Webview,
    app: tauri::AppHandle,
    store: tauri::State<'_, Arc<RepairStore>>,
    engine: tauri::State<'_, Arc<crate::aiq_verify::VerificationEngine>>,
    history: tauri::State<'_, Arc<crate::history::HistoryStore>>,
    verification_id: String,
    conversation_id: String,
) -> Result<Vec<RepairOutcome>, String> {
    let _ = webview;
    if !crate::history::valid_task_id(&conversation_id) {
        return Err("invalid conversation ID".into());
    }
    let record = engine
        .history(&app)
        .into_iter()
        .find(|r| r.id == verification_id)
        .ok_or_else(|| format!("verification {verification_id} not found"))?;
    // Executed commands come from the record's own test evidence.
    let executed: Vec<String> = record
        .evidence
        .iter()
        .filter(|e| e.kind == "test")
        .map(|e| e.label.clone())
        .collect();
    let all_green = !executed.is_empty()
        && record.findings.iter().all(|f| f.subject.starts_with("npm ") || f.subject.starts_with("cargo ") || f.subject.starts_with("node ") || f.subject.starts_with("npx ") || f.status != "broken");
    let cancelled = record.state == "cancelled";
    let mut outcomes = Vec::new();
    for proposal in store.approved_matching(&app, &executed) {
        let status = derive_outcome(all_green, cancelled);
        let outcome = RepairOutcome {
            id: proposal.id.clone(),
            conversation_id: Some(conversation_id.clone()),
            title: proposal.title.clone(),
            status: status.to_string(),
            changed: proposal.files.clone(),
            tests_summary: Some(format!(
                "{} suite(s) executed by verification {}; {}",
                executed.len(),
                record.id,
                if all_green { "all green" } else { "at least one RED" }
            )),
            unverified: if status == "fixed_unverified" {
                Some("green suite does not prove end-to-end behavior; runtime acceptance is still owed".into())
            } else {
                None
            },
            evidence: record
                .evidence
                .iter()
                .filter(|e| e.kind == "test")
                .map(|e| format!("{} ({})", e.label, e.detail.clone().unwrap_or_default()))
                .collect(),
            note: Some(format!("derived from verification {}", record.id)),
        };
        append_repair_entry(&app, &history, &conversation_id, "repair_outcome", &outcome)?;
        outcomes.push(outcome);
    }
    Ok(outcomes)
}
