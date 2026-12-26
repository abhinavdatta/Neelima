//! Per-task transcript persistence: append-only JSONL on disk, never held fully
//! in memory. Task metadata lives in a small meta.json per task directory.

use std::collections::HashSet;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CallRecord {
    pub id: String,
    pub tool: String,
    #[serde(default)]
    pub args: Value2,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub output: String,
    /// Phase 3P CP6: the action-ledger id minted for this exact call, when a
    /// ledger is managed. Metadata only (no values); optional so transcripts
    /// written before CP6 keep deserializing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action_id: Option<String>,
    /// CP8: when the call began (Unix ms). Optional so pre-CP8 transcripts
    /// keep deserializing; absent is shown as unknown, never as zero time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_ms: Option<u64>,
    /// CP8: wall-clock execution duration, measured around the existing
    /// executor path. None for rejected/refused calls and legacy records.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    /// CP8: the child's real exit code for `run_command`, when one was
    /// observed. Timeout/cancel may report the terminated child's code; a
    /// spawn/wait failure has none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i32>,
}

// Wrapper so args can be any JSON value while staying Send-friendly for events.
#[derive(Debug, Clone)]
pub struct Value2(pub serde_json::Value);

impl<'de> Deserialize<'de> for Value2 {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(Value2(serde_json::Value::deserialize(d)?))
    }
}
impl Serialize for Value2 {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(s)
    }
}
impl Default for Value2 {
    fn default() -> Self {
        Value2(serde_json::Value::Null)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffInfo {
    pub path: String,
    pub old: String,
    pub new: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptEntry {
    pub id: u64,
    pub ts: u64,
    pub kind: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub calls: Vec<CallRecord>,
    #[serde(default)]
    pub diff: Option<DiffInfo>,
    #[serde(default)]
    pub injection_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskMeta {
    pub id: String,
    #[serde(default)]
    pub conversation_id: String,
    pub title: String,
    pub started_ms: u64,
    #[serde(default)]
    pub ended_ms: Option<u64>,
    pub workspace: String,
    /// Canonical workspace identity for safe continuation checks. Legacy task
    /// records omit this field and are intentionally not trusted by basename.
    #[serde(default)]
    pub workspace_identity: Option<String>,
    pub provider: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub iterations: u32,
    /// Last activity timestamp (ms). Set when a conversation continues in
    /// place; history listings sort by it so an old conversation that receives
    /// a new message bubbles back to the top. Absent on legacy/untouched rows.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_ms: Option<u64>,
    /// Data Controls provenance: set only on tasks reconstructed from a
    /// `.nelarchive` import. Absent on native tasks, so the UI can badge
    /// imported history and deletion can target it; `skip_serializing_if`
    /// keeps legacy meta.json files byte-compatible.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub import: Option<ImportInfo>,
}

/// Provenance of a task imported from a portable conversation archive.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportInfo {
    pub imported_at: u64,
    pub archive: String,
    pub original_id: String,
    pub original_conversation_id: String,
}

pub fn valid_task_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub struct HistoryStore {
    root: PathBuf,
    next_id: Mutex<u64>,
    transcript_lock: Mutex<()>,
    /// BUG-0008/BUG-0014: ids deleted during this process's lifetime. A
    /// tombstoned id cannot be recreated by transcript appends or lifecycle
    /// metadata writes (the resurrection paths); see `delete_task`.
    deleted: Mutex<HashSet<String>>,
}

/// A conversation opened as one history: its task records (oldest first) and
/// the merged transcript. Returned by `ui_history_open_conversation`.
#[derive(Debug, Clone, serde::Serialize)]
pub struct ConversationTranscript {
    pub tasks: Vec<TaskMeta>,
    pub entries: Vec<TranscriptEntry>,
}

impl HistoryStore {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let root = app_data_dir.join("tasks");
        let next_id = last_transcript_entry_id(&root);
        HistoryStore {
            root,
            next_id: Mutex::new(next_id),
            transcript_lock: Mutex::new(()),
            deleted: Mutex::new(HashSet::new()),
        }
    }

    pub fn task_dir(&self, id: &str) -> PathBuf {
        // Task IDs are UUIDs in simple 32-hex format. Invalid IDs resolve to a
        // deliberately impossible child; public operations validate and return errors.
        if !valid_task_id(id) {
            return self.root.join("__invalid_task_id__");
        }
        self.root.join(id)
    }

    pub fn contains_task(&self, id: &str) -> bool {
        valid_task_id(id) && self.task_dir(id).join("meta.json").is_file()
    }

    pub fn read_task_meta(&self, id: &str) -> Result<TaskMeta, String> {
        if !valid_task_id(id) {
            return Err("invalid task ID".into());
        }
        let bytes = std::fs::read(self.task_dir(id).join("meta.json")).map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                "task not found".to_string()
            } else {
                error.to_string()
            }
        })?;
        serde_json::from_slice(&bytes).map_err(|error| error.to_string())
    }

    pub fn create_task(
        &self,
        id: &str,
        title: &str,
        workspace: &str,
        provider: &str,
    ) -> Result<TaskMeta, String> {
        self.create_task_in_conversation(id, id, title, workspace, provider)
    }

    pub fn create_task_in_conversation(
        &self,
        id: &str,
        conversation_id: &str,
        title: &str,
        workspace: &str,
        provider: &str,
    ) -> Result<TaskMeta, String> {
        self.create_task_in_conversation_with_identity(
            id, conversation_id, title, workspace, provider, None,
        )
    }

    pub fn create_task_in_conversation_with_identity(
        &self,
        id: &str,
        conversation_id: &str,
        title: &str,
        workspace: &str,
        provider: &str,
        workspace_identity: Option<&str>,
    ) -> Result<TaskMeta, String> {
        if !valid_task_id(id) {
            return Err("invalid task ID".into());
        }
        if !valid_task_id(conversation_id) {
            return Err("invalid conversation ID".into());
        }
        let id = id.to_string();
        let dir = self.task_dir(&id);
        if dir.exists() {
            return Err("task ID already exists".into());
        }
        let meta = TaskMeta {
            id: id.clone(),
            conversation_id: conversation_id.to_string(),
            title: title.chars().take(80).collect(),
            started_ms: now_ms(),
            ended_ms: None,
            workspace: workspace.to_string(),
            workspace_identity: workspace_identity.map(str::to_string),
            provider: provider.to_string(),
            status: "running".into(),
            iterations: 0,
            updated_ms: None,
            import: None,
        };
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        std::fs::write(
            dir.join("meta.json"),
            serde_json::to_vec_pretty(&meta).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        Ok(meta)
    }

    /// Persist task metadata. BUG-0008/BUG-0014: this is the agent lifecycle
    /// finalization write (`finish`, `fail_if_running`), so it refuses to
    /// recreate metadata for a task deleted during this process's lifetime —
    /// otherwise a finalize racing a deletion would resurrect a zombie record.
    /// The transcript lock is held across the tombstone check and the write so
    /// the decision is atomic against `delete_task`.
    pub fn update_task(&self, meta: &TaskMeta) -> Result<(), String> {
        if !valid_task_id(&meta.id) {
            return Err("invalid task ID".into());
        }
        let _lock = self.transcript_lock.lock().unwrap();
        if self.deleted.lock().unwrap().contains(&meta.id) {
            return Err("task was deleted; refusing to recreate its metadata".into());
        }
        let dir = self.task_dir(&meta.id);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        std::fs::write(
            dir.join("meta.json"),
            serde_json::to_vec_pretty(meta).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())
    }

    /// Close an interrupted task without overwriting a terminal status written
    /// by the normal completion path.
    pub fn fail_if_running(&self, task_id: &str) -> Result<bool, String> {
        if !valid_task_id(task_id) {
            return Err("invalid task ID".into());
        }
        let path = self.task_dir(task_id).join("meta.json");
        let bytes = match std::fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
            Err(error) => return Err(error.to_string()),
        };
        let mut meta: TaskMeta = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        if meta.status != "running" {
            return Ok(false);
        }
        meta.status = "error".into();
        meta.ended_ms = Some(now_ms());
        self.update_task(&meta)?;
        Ok(true)
    }

    /// Mark tasks left in `running` after an unclean process exit as failed.
    /// This only changes their metadata; no provider request, tool call, or
    /// pending approval is resumed because its execution status is uncertain.
    pub fn recover_running_tasks(&self) -> Result<(usize, Vec<String>), String> {
        let entries = match std::fs::read_dir(&self.root) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok((0, Vec::new())),
            Err(error) => return Err(error.to_string()),
        };
        let mut recovered = 0usize;
        let mut warnings = Vec::new();
        for entry in entries {
            let entry = match entry {
                Ok(entry) => entry,
                Err(error) => { warnings.push(format!("could not inspect task directory entry: {error}")); continue; }
            };
            let is_dir = match entry.file_type() {
                Ok(kind) => kind.is_dir(),
                Err(error) => { warnings.push(format!("could not inspect task entry: {error}")); continue; }
            };
            if !is_dir {
                continue;
            }
            let id = entry.file_name().to_string_lossy().into_owned();
            if !valid_task_id(&id) {
                continue;
            }
            let meta = match self.read_task_meta(&id) {
                Ok(meta) => meta,
                Err(error) if error == "task not found" => continue,
                Err(error) => { warnings.push(format!("could not inspect task {id}: {error}")); continue; }
            };
            if meta.status == "running" {
                match self.fail_if_running(&id) {
                    Ok(true) => recovered += 1,
                    Ok(false) => {},
                    Err(error) => warnings.push(format!("could not mark task {id} interrupted: {error}")),
                }
            }
        }
        Ok((recovered, warnings))
    }

    pub fn append(&self, task_id: &str, entry: &TranscriptEntry) -> Result<(), String> {
        let _lock = self.transcript_lock.lock().unwrap();
        self.append_unlocked(task_id, entry)
    }

    /// Persist and report whether this entry was newly appended. The task ID
    /// plus entry ID form the idempotency key for provider/transcript events.
    pub fn append_once(&self, task_id: &str, entry: &TranscriptEntry) -> Result<bool, String> {
        if !valid_task_id(task_id) {
            return Err("invalid task ID".into());
        }
        let _lock = self.transcript_lock.lock().unwrap();
        let path = self.task_dir(task_id).join("transcript.jsonl");
        if let Ok(file) = std::fs::File::open(&path) {
            for line in BufReader::new(file).lines() {
                let line = line.map_err(|e| e.to_string())?;
                if let Ok(existing) = serde_json::from_str::<TranscriptEntry>(&line) {
                    if existing.id == entry.id {
                        return Ok(false);
                    }
                }
            }
        }
        self.append_unlocked(task_id, entry)?;
        Ok(true)
    }

    /// Append one transcript line. Caller MUST hold `transcript_lock` (both
    /// public entry points do), so the tombstone check below is atomic against
    /// `delete_task`, which tombstones and removes under the same lock.
    /// BUG-0008/BUG-0014: without this check a running agent's next append
    /// recreated the deleted task directory as a bare `transcript.jsonl`.
    fn append_unlocked(&self, task_id: &str, entry: &TranscriptEntry) -> Result<(), String> {
        if !valid_task_id(task_id) {
            return Err("invalid task ID".into());
        }
        if self.deleted.lock().unwrap().contains(task_id) {
            return Err("task was deleted; refusing to recreate its transcript".into());
        }
        let dir = self.task_dir(task_id);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let mut f = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("transcript.jsonl"))
            .map_err(|e| e.to_string())?;
        let mut line = serde_json::to_vec(entry).map_err(|e| e.to_string())?;
        line.push(b'\n');
        f.write_all(&line).map_err(|e| e.to_string())
    }

    /// List tasks, newest first, capped. "Newest" is the last ACTIVITY, not
    /// the creation time: a conversation continued in place must bubble back
    /// to the top of the history like a chat would.
    pub fn list_tasks(&self, cap: usize) -> Vec<TaskMeta> {
        let mut metas = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&self.root) {
            for entry in rd.flatten() {
                let meta_path = entry.path().join("meta.json");
                if let Ok(bytes) = std::fs::read(&meta_path) {
                    if let Ok(meta) = serde_json::from_slice::<TaskMeta>(&bytes) {
                        metas.push(meta);
                    }
                }
            }
        }
        metas.sort_by_key(|meta| {
            std::cmp::Reverse(
                meta.updated_ms
                    .max(meta.ended_ms)
                    .unwrap_or(meta.started_ms),
            )
        });
        metas.truncate(cap);
        metas
    }

    /// Chronological read of a whole conversation: every task record that
    /// shares the conversation id (legacy groups may hold several), ordered by
    /// start time, with their transcripts merged in order. Entries carry a
    /// globally monotonic id, so a (ts, id) sort is a stable chronological
    /// merge. This is the read path that lets one conversation open as one
    /// history even when older releases stored one task record per message.
    pub fn read_conversation(
        &self,
        conversation_id: &str,
        tail_per_task: usize,
    ) -> Result<ConversationTranscript, String> {
        if !valid_task_id(conversation_id) {
            return Err("invalid conversation ID".into());
        }
        let mut metas: Vec<TaskMeta> = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&self.root) {
            for entry in rd.flatten() {
                let meta_path = entry.path().join("meta.json");
                if let Ok(bytes) = std::fs::read(&meta_path) {
                    if let Ok(meta) = serde_json::from_slice::<TaskMeta>(&bytes) {
                        let in_group = meta.conversation_id == conversation_id
                            || (meta.conversation_id.is_empty() && meta.id == conversation_id);
                        if in_group {
                            metas.push(meta);
                        }
                    }
                }
            }
        }
        metas.sort_by_key(|meta| meta.started_ms);
        let mut entries = Vec::new();
        for meta in &metas {
            entries.extend(self.read_transcript(&meta.id, tail_per_task)?);
        }
        entries.sort_by_key(|e| (e.ts, e.id));
        Ok(ConversationTranscript { tasks: metas, entries })
    }

    /// Tasks whose persisted transcript mentions `needle` (case-insensitive),
    /// newest first, capped. Bounded: at most `scan` task records are read,
    /// and only the last `tail` entries of each. Used by the Checkpoints
    /// surface to link a checkpoint id back to the discussions that reference
    /// it — the transcript text is the only place that association exists.
    pub fn find_tasks_mentioning(
        &self,
        needle: &str,
        scan: usize,
        tail: usize,
    ) -> Vec<TaskMeta> {
        let needle = needle.trim().to_lowercase();
        if needle.is_empty() {
            return Vec::new();
        }
        let mut matches = Vec::new();
        for meta in self.list_tasks(scan) {
            let mentioned = self
                .read_transcript(&meta.id, tail)
                .map(|entries| {
                    entries
                        .iter()
                        .any(|e| e.text.to_lowercase().contains(&needle))
                })
                .unwrap_or(false);
            if mentioned {
                matches.push(meta);
                if matches.len() >= 40 {
                    break;
                }
            }
        }
        matches
    }

    pub fn read_transcript(
        &self,
        task_id: &str,
        tail: usize,
    ) -> Result<Vec<TranscriptEntry>, String> {
        if !valid_task_id(task_id) {
            return Err("invalid task ID".into());
        }
        let path = self.task_dir(task_id).join("transcript.jsonl");
        let data = match std::fs::read(path) {
            Ok(d) => d,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(e.to_string()),
        };
        let mut entries = Vec::new();
        for line in data.split(|b| *b == b'\n') {
            if line.is_empty() {
                continue;
            }
            if let Ok(e) = serde_json::from_slice::<TranscriptEntry>(line) {
                entries.push(e);
            }
        }
        if entries.len() > tail {
            entries.drain(..entries.len() - tail);
        }
        Ok(entries)
    }

    /// Remove a task directory (transcript + meta) entirely. Files on disk are
    /// deleted — there is no undo.
    ///
    /// BUG-0008/BUG-0014: the id is tombstoned under `transcript_lock` BEFORE
    /// the directory is removed. Every transcript append and metadata write
    /// takes the same lock, so no in-flight append can interleave with the
    /// removal, and any append/finalize that lands after the tombstone refuses
    /// instead of recreating the directory. A tombstone only needs to live for
    /// this process's lifetime: resurrection requires a still-running agent in
    /// this process, and every creation point (task start, archive import)
    /// mints a fresh UUID, so a deleted id is never legitimately re-created.
    /// A failed removal keeps the tombstone (the directory stays frozen rather
    /// than half-deleted); retrying the delete re-attempts the removal.
    pub fn delete_task(&self, id: &str) -> Result<(), String> {
        if !valid_task_id(id) {
            return Err("invalid task ID".into());
        }
        let dir = self.task_dir(id);
        if !dir.exists() {
            return Err("task not found".into());
        }
        let _lock = self.transcript_lock.lock().unwrap();
        self.deleted.lock().unwrap().insert(id.to_string());
        std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn next_entry_id(&self) -> u64 {
        let mut n = self.next_id.lock().unwrap();
        *n += 1;
        *n
    }

    /// Aggregate stats for the "N files changed +X -Y" card.
    pub fn summarize_changes(entries: &[TranscriptEntry]) -> (usize, usize, usize) {
        let mut files = std::collections::HashSet::new();
        let mut added = 0usize;
        let mut removed = 0usize;
        for e in entries {
            if let Some(d) = &e.diff {
                files.insert(d.path.clone());
                let diff = similar::TextDiff::from_lines(&d.old, &d.new);
                for change in diff.iter_all_changes() {
                    match change.tag() {
                        similar::ChangeTag::Insert => added += 1,
                        similar::ChangeTag::Delete => removed += 1,
                        _ => {}
                    }
                }
            }
        }
        (files.len(), added, removed)
    }
}

fn last_transcript_entry_id(root: &std::path::Path) -> u64 {
    let Ok(tasks) = std::fs::read_dir(root) else {
        return 0;
    };
    let mut max_id = 0;
    for task in tasks.flatten() {
        let name = task.file_name();
        if !valid_task_id(&name.to_string_lossy()) || !task.path().is_dir() {
            continue;
        }
        let file = match std::fs::File::open(task.path().join("transcript.jsonl")) {
            Ok(file) => file,
            Err(_) => continue,
        };
        for line in BufReader::new(file).lines().map_while(Result::ok) {
            if let Ok(entry) = serde_json::from_str::<TranscriptEntry>(&line) {
                max_id = max_id.max(entry.id);
            }
        }
    }
    max_id
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store(name: &str) -> (HistoryStore, PathBuf) {
        let root =
            std::env::temp_dir().join(format!("neelima-history-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        (HistoryStore::new(root.clone()), root)
    }

    #[test]
    fn history_rejects_invalid_ids_before_touching_paths() {
        let (history, root) = store("invalid-id");
        let non_hex = "g".repeat(32);
        for id in ["", "../escape", "..", "C:\\outside", "a/b", &non_hex] {
            assert!(!valid_task_id(id));
            assert!(history.read_transcript(id, 10).is_err());
            assert!(history.delete_task(id).is_err());
            let entry = TranscriptEntry {
                id: 1,
                ts: 0,
                kind: "test".into(),
                text: String::new(),
                calls: Vec::new(),
                diff: None,
                injection_warning: None,
            };
            assert!(history.append(id, &entry).is_err());
        }
        assert!(!root.join("__invalid_task_id__").exists());
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn task_id_is_shared_by_metadata_and_transcript_paths() {
        let (history, root) = store("shared-id");
        let id = "0123456789abcdef0123456789abcdef";
        let meta = history
            .create_task(id, "title", "workspace", "manual")
            .unwrap();
        assert_eq!(meta.id, id);
        let entry = TranscriptEntry {
            id: 1,
            ts: 0,
            kind: "test".into(),
            text: "same task".into(),
            calls: Vec::new(),
            diff: None,
            injection_warning: None,
        };
        history.append(id, &entry).unwrap();
        assert_eq!(history.read_transcript(id, 10).unwrap().len(), 1);
        assert!(history
            .create_task(id, "again", "workspace", "manual")
            .is_err());
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn continuation_tasks_keep_their_stable_conversation_id() {
        let (store, root) = store("conversation-id");
        let conversation = "11111111111111111111111111111111";
        let first = "22222222222222222222222222222222";
        let second = "33333333333333333333333333333333";
        let original = store
            .create_task_in_conversation(first, conversation, "first", "workspace", "web:chat")
            .unwrap();
        let continuation = store
            .create_task_in_conversation(
                second,
                &original.conversation_id,
                "follow up",
                "workspace",
                "web:chat",
            )
            .unwrap();
        assert_eq!(original.conversation_id, conversation);
        assert_eq!(continuation.conversation_id, conversation);
        assert_ne!(continuation.id, original.id);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn transcript_entry_is_persisted_at_most_once_by_entry_id() {
        let (history, root) = store("append-once");
        let task_id = "dddddddddddddddddddddddddddddddd";
        history
            .create_task(task_id, "title", "workspace", "manual")
            .unwrap();
        let entry = TranscriptEntry {
            id: 1,
            ts: 123,
            kind: "assistant".into(),
            text: "Captured provider response".into(),
            calls: Vec::new(),
            diff: None,
            injection_warning: None,
        };

        assert!(history.append_once(task_id, &entry).unwrap());
        assert!(!history.append_once(task_id, &entry).unwrap());
        let transcript = history.read_transcript(task_id, 10).unwrap();
        assert_eq!(transcript.len(), 1);
        assert_eq!(transcript[0].text, "Captured provider response");
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn interrupted_task_is_failed_once_and_terminal_status_is_preserved() {
        let (history, root) = store("fail-interrupted");
        let interrupted = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let mut meta = history
            .create_task(interrupted, "interrupted", "workspace", "manual")
            .unwrap();

        assert!(history.fail_if_running(interrupted).unwrap());
        assert!(!history.fail_if_running(interrupted).unwrap());
        let failed = history.list_tasks(10).remove(0);
        assert_eq!(failed.status, "error");
        assert!(failed.ended_ms.is_some());

        let completed = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
        meta.id = completed.into();
        meta.title = "completed".into();
        meta.status = "done".into();
        meta.ended_ms = Some(now_ms());
        history
            .create_task(completed, "completed", "workspace", "manual")
            .unwrap();
        history.update_task(&meta).unwrap();
        assert!(!history.fail_if_running(completed).unwrap());
        let tasks = history.list_tasks(10);
        assert_eq!(
            tasks.iter().find(|t| t.id == completed).unwrap().status,
            "done"
        );

        // A subsequent task can be recorded after the interrupted task closes.
        let next = "cccccccccccccccccccccccccccccccc";
        history
            .create_task(next, "retry", "workspace", "manual")
            .unwrap();
        assert_eq!(history.list_tasks(10).len(), 3);
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn startup_recovery_marks_only_running_tasks_and_never_replays_them() {
        let (history, root) = store("startup-recovery");
        let running = "11111111111111111111111111111111";
        let done = "22222222222222222222222222222222";
        history.create_task(running, "uncertain", "workspace", "manual").unwrap();
        let mut completed = history.create_task(done, "finished", "workspace", "manual").unwrap();
        completed.status = "done".into();
        completed.ended_ms = Some(now_ms());
        history.update_task(&completed).unwrap();

        let (recovered, warnings) = history.recover_running_tasks().unwrap();
        assert_eq!(recovered, 1);
        assert!(warnings.is_empty());
        assert_eq!(history.read_task_meta(running).unwrap().status, "error");
        assert!(history.read_task_meta(running).unwrap().ended_ms.is_some());
        assert_eq!(history.read_task_meta(done).unwrap().status, "done");
        let (recovered, warnings) = history.recover_running_tasks().unwrap();
        assert_eq!(recovered, 0);
        assert!(warnings.is_empty());
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn call_execution_metadata_roundtrips_and_legacy_rows_default_to_unknown() {
        let (history, root) = store("execution-metadata");
        let task_id = "88888888888888888888888888888888";
        history
            .create_task(task_id, "execution metadata", "workspace", "manual")
            .unwrap();
        let entry = TranscriptEntry {
            id: 7,
            ts: 100,
            kind: "tool_calls".into(),
            text: String::new(),
            calls: vec![CallRecord {
                id: "c1".into(),
                tool: "run_command".into(),
                args: Value2(serde_json::json!({"command": "cargo test"})),
                status: "ok".into(),
                output: "2 passed".into(),
                action_id: Some("act-123".into()),
                started_ms: Some(1_000),
                duration_ms: Some(42),
                exit_code: Some(0),
            }],
            diff: None,
            injection_warning: None,
        };
        history.append(task_id, &entry).unwrap();
        let calls = history
            .read_transcript(task_id, 10)
            .unwrap()
            .remove(0)
            .calls;
        assert_eq!(calls[0].started_ms, Some(1_000));
        assert_eq!(calls[0].duration_ms, Some(42));
        assert_eq!(calls[0].exit_code, Some(0));
        assert_eq!(calls[0].action_id.as_deref(), Some("act-123"));

        // A fresh store over the same root (the app-restart case) must read
        // the same metadata back; the transcript, not memory, is authoritative.
        let reopened = HistoryStore::new(root.clone());
        let reread = reopened
            .read_transcript(task_id, 10)
            .unwrap()
            .remove(0)
            .calls;
        assert_eq!(reread[0].exit_code, Some(0));
        assert_eq!(reread[0].duration_ms, Some(42));
        assert_eq!(reread[0].action_id.as_deref(), Some("act-123"));

        // A transcript written before CP8 has none of the new fields. It must
        // still load, with `None` meaning unknown (never a fabricated zero).
        let legacy_id = "99999999999999999999999999999999";
        history
            .create_task(legacy_id, "legacy", "workspace", "manual")
            .unwrap();
        let legacy = "{\"id\":8,\"ts\":0,\"kind\":\"tool_calls\",\"calls\":[{\"id\":\"old\",\"tool\":\"run_command\",\"status\":\"error\",\"output\":\"failed\"}]}\n";
        std::fs::write(history.task_dir(legacy_id).join("transcript.jsonl"), legacy).unwrap();
        let old = history
            .read_transcript(legacy_id, 10)
            .unwrap()
            .remove(0)
            .calls;
        assert_eq!(old[0].started_ms, None);
        assert_eq!(old[0].duration_ms, None);
        assert_eq!(old[0].exit_code, None);
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn next_entry_id_continues_after_store_restart() {
        let (history, root) = store("entry-id-restart");
        let task_id = "fedcba9876543210fedcba9876543210";
        history
            .create_task(task_id, "title", "workspace", "manual")
            .unwrap();
        let entry = TranscriptEntry {
            id: 41,
            ts: 0,
            kind: "test".into(),
            text: "persisted".into(),
            calls: Vec::new(),
            diff: None,
            injection_warning: None,
        };
        history.append(task_id, &entry).unwrap();
        drop(history);
        let reopened = HistoryStore::new(root.clone());
        assert_eq!(reopened.next_entry_id(), 42);
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn continued_conversation_bubbles_to_top_and_reads_as_one_history() {
        let (history, root) = store("conversation-read");
        let first = "11112222333344445555666677778888";
        let second = "99998888777766665555444433332222";
        // Conversation = first task's id; the continuation record shares it
        // (the legacy per-message layout this release replaces).
        history
            .create_task_in_conversation(first, first, "first message", "ws", "manual")
            .unwrap();
        history
            .append(
                first,
                &TranscriptEntry {
                    id: 1,
                    ts: 1_000,
                    kind: "user_prompt".into(),
                    text: "hello world".into(),
                    calls: Vec::new(),
                    diff: None,
                    injection_warning: None,
                },
            )
            .unwrap();
        history
            .create_task_in_conversation(second, first, "second message", "ws", "manual")
            .unwrap();
        history
            .append(
                second,
                &TranscriptEntry {
                    id: 2,
                    ts: 2_000,
                    kind: "user_prompt".into(),
                    text: "follow-up".into(),
                    calls: Vec::new(),
                    diff: None,
                    injection_warning: None,
                },
            )
            .unwrap();
        // Deterministic timestamps. This test originally relied on a 5 ms
        // sleep and a fresh now_ms() for its ordering, which flaked on hosts
        // with coarse clock granularity (reproduced identically at pre-fix
        // HEAD on the Linux verification sandbox: the activity bump landed on
        // the same/lower millisecond as the sibling's started_ms). Pin both
        // ordering inputs explicitly; every assertion's semantics are
        // unchanged. Batch 1 (2026-12-21), test-only repair.
        let mut second_meta = history.read_task_meta(second).unwrap();
        let first_started = history.read_task_meta(first).unwrap().started_ms;
        second_meta.started_ms = second_meta.started_ms.max(first_started) + 5_000;
        history.update_task(&second_meta).unwrap();

        // Listing without activity updates: the newer record leads.
        let listed = history.list_tasks(10);
        assert_eq!(listed[0].id, second);

        // Marking the first conversation as continued-in-place must bring it
        // back to the top by activity, not creation time. The activity stamp
        // is pinned past the sibling's sort key for determinism (see above).
        let mut continued = history.read_task_meta(first).unwrap();
        continued.updated_ms = Some(second_meta.started_ms + 5_000);
        history.update_task(&continued).unwrap();
        let listed = history.list_tasks(10);
        assert_eq!(listed[0].id, first);

        // The conversation read merges both records chronologically.
        let convo = history.read_conversation(first, 100).unwrap();
        assert_eq!(convo.tasks.len(), 2);
        assert_eq!(convo.tasks[0].id, first);
        assert_eq!(convo.tasks[1].id, second);
        let texts: Vec<&str> = convo.entries.iter().map(|e| e.text.as_str()).collect();
        assert_eq!(texts, vec!["hello world", "follow-up"]);
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn find_tasks_mentioning_matches_transcript_text_only() {
        let (history, root) = store("mentions");
        let hit = "abcd1234abcd1234abcd1234abcd1234";
        let miss = "ffff0000ffff0000ffff0000ffff0000";
        history
            .create_task(hit, "checkpoint discussion", "ws", "manual")
            .unwrap();
        history
            .append(
                hit,
                &TranscriptEntry {
                    id: 1,
                    ts: 1,
                    kind: "checkpoint".into(),
                    text: "checkpoint deadbeef (task baseline)".into(),
                    calls: Vec::new(),
                    diff: None,
                    injection_warning: None,
                },
            )
            .unwrap();
        history
            .create_task(miss, "unrelated", "ws", "manual")
            .unwrap();
        history
            .append(
                miss,
                &TranscriptEntry {
                    id: 2,
                    ts: 2,
                    kind: "user_prompt".into(),
                    text: "something else".into(),
                    calls: Vec::new(),
                    diff: None,
                    injection_warning: None,
                },
            )
            .unwrap();
        let matches = history.find_tasks_mentioning("deadbeef", 50, 100);
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].id, hit);
        assert!(history.find_tasks_mentioning("   ", 50, 100).is_empty());
        std::fs::remove_dir_all(root).ok();
    }

    // ---- BUG-0008 / BUG-0014 regression: deletion must be final ------------

    fn test_entry(id: u64, text: &str) -> TranscriptEntry {
        TranscriptEntry {
            id,
            ts: id,
            kind: "test".into(),
            text: text.to_string(),
            calls: Vec::new(),
            diff: None,
            injection_warning: None,
        }
    }

    /// The transcript-append resurrection path: a running agent's next append
    /// after a delete must be refused and must not recreate anything on disk.
    #[test]
    fn append_after_delete_is_refused_and_recreates_nothing() {
        let (history, root) = store("append-after-delete");
        let id = "0123456789abcdef0123456789abcdef";
        history.create_task(id, "doomed", "ws", "manual").unwrap();
        history.append(id, &test_entry(1, "before delete")).unwrap();
        history.delete_task(id).unwrap();

        let error = history.append(id, &test_entry(2, "late agent event")).unwrap_err();
        assert!(
            error.contains("deleted"),
            "append must refuse a deleted task, got: {error}"
        );
        assert!(
            !root.join(id).exists(),
            "append after delete must not recreate the task directory"
        );
        assert!(!root.join(id).join("transcript.jsonl").exists());
        std::fs::remove_dir_all(root).ok();
    }

    /// The lifecycle-finalization resurrection path: `finish`/`fail_if_running`
    /// rewrite meta.json via `update_task`, which must refuse a deleted task
    /// instead of recreating the metadata (and with it, a visible zombie row).
    #[test]
    fn finalize_write_after_delete_is_refused_and_recreates_nothing() {
        let (history, root) = store("finalize-after-delete");
        let id = "11111111222222223333333344444444";
        let meta = history.create_task(id, "doomed", "ws", "manual").unwrap();
        history.delete_task(id).unwrap();

        let mut terminal = meta;
        terminal.status = "done".into();
        terminal.ended_ms = Some(now_ms());
        let error = history.update_task(&terminal).unwrap_err();
        assert!(
            error.contains("deleted"),
            "finalize write must refuse a deleted task, got: {error}"
        );
        assert!(
            !root.join(id).exists(),
            "finalize after delete must not recreate the task directory"
        );
        assert!(!root.join(id).join("meta.json").exists());
        std::fs::remove_dir_all(root).ok();
    }

    /// The recovery path (`recover_running_tasks` at startup) reads meta first,
    /// so a deleted task yields "not found" and stays gone — it must never be
    /// re-materialized as an interrupted task.
    #[test]
    fn recovery_after_delete_reports_nothing_and_recreates_nothing() {
        let (history, root) = store("recovery-after-delete");
        let id = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa01";
        history.create_task(id, "doomed", "ws", "manual").unwrap();
        history.delete_task(id).unwrap();

        assert!(!history.contains_task(id));
        assert_eq!(history.read_task_meta(id).unwrap_err(), "task not found");
        assert_eq!(history.fail_if_running(id).unwrap(), false);
        assert!(!root.join(id).exists());
        std::fs::remove_dir_all(root).ok();
    }

    /// Deterministic race test (no sleeps, no timing assumptions): appends run
    /// on a worker while `delete_task` runs on the caller thread. Every
    /// interleaving must end with the directory gone: an append either
    /// completed before the tombstone (and is removed with the directory) or
    /// was refused by it. This is the transcript-append side of the
    /// delete-while-running race behind BUG-0008/BUG-0014.
    #[test]
    fn concurrent_appends_during_delete_never_resurrect_the_directory() {
        let (history, root) = store("delete-race");
        let id = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb02";
        history.create_task(id, "race", "ws", "manual").unwrap();
        let history = std::sync::Arc::new(history);
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));

        let worker = {
            let history = history.clone();
            let stop = stop.clone();
            let id = id.to_string();
            std::thread::spawn(move || {
                let mut appended = 0u32;
                for i in 1..=2000u64 {
                    if stop.load(std::sync::atomic::Ordering::Acquire) {
                        break;
                    }
                    match history.append(&id, &test_entry(i, "racing agent event")) {
                        Ok(()) => appended += 1,
                        Err(_) => break,
                    }
                }
                appended
            })
        };

        history.delete_task(id).unwrap();
        stop.store(true, std::sync::atomic::Ordering::Release);
        let _appended = worker.join().unwrap();
        // `appended` may legitimately be 0 (delete won the race before the
        // worker was first scheduled) or large (worker won repeatedly). The
        // invariant under test holds for EVERY interleaving: the directory is
        // gone and nothing was recreated.
        assert!(
            !root.join(id).exists(),
            "deleted task directory must never be recreated by racing appends"
        );
        assert!(history.read_transcript(id, 100).unwrap().is_empty());
        std::fs::remove_dir_all(root).ok();
    }

    /// Deletion is scoped to the deleted id only: a task created afterwards
    /// (fresh UUID, as task start and archive import do) behaves normally.
    #[test]
    fn fresh_tasks_are_unaffected_by_a_prior_delete() {
        let (history, root) = store("fresh-after-delete");
        let deleted_id = "cccccccccccccccccccccccccccccc03";
        let fresh_id = "dddddddddddddddddddddddddddddd04";
        history
            .create_task(deleted_id, "gone", "ws", "manual")
            .unwrap();
        history.delete_task(deleted_id).unwrap();

        history
            .create_task(fresh_id, "new conversation", "ws", "manual")
            .unwrap();
        history
            .append(fresh_id, &test_entry(1, "new task works"))
            .unwrap();
        let entries = history.read_transcript(fresh_id, 10).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].text, "new task works");
        assert!(history.contains_task(fresh_id));
        assert!(!history.contains_task(deleted_id));
        std::fs::remove_dir_all(root).ok();
    }
}
