//! Data Controls: the portable Neelima conversation archive (`.nelarchive`).
//!
//! Pure format + planning logic (no Tauri types) so every rule below is unit
//! tested in isolation; the Tauri command glue lives in `commands_data.rs`.
//!
//! Format v1 layout (ZIP):
//! - `manifest.json`      — format id, version, counts, per-file SHA-256 map.
//! - `manifest.sha256`    — hex SHA-256 of `manifest.json` (manifest integrity).
//! - `conversations/<conversation_id>.json` — one file per conversation.
//! - `study.json`         — optional Study Mode payload (UI-supplied JSON).
//! - `attachments/`       — persisted conversation attachments (v1.2.0):
//!   `attachments/<task_id>/<sha256>.<ext>`; present only when the export
//!   carries stored attachment files. Older readers tolerate the members
//!   as unknown-but-checksummed data (forward migration).
//!
//! Security rules enforced here:
//! - archives are validated before anything touches the task store;
//! - member names are never used as filesystem paths (zip-slip impossible:
//!   only the three known file kinds are read, by exact name);
//! - decompressed size is capped per member and in total (zip-bomb guard);
//! - conversation/task ids must be 32-hex, matching `history::valid_task_id`;
//! - imports are always re-keyed: fresh task/conversation ids and fresh
//!   transcript entry ids, so two imports can never collide or overwrite;
//! - exports never contain settings, credentials or provider tokens because
//!   the writer only ever reads `tasks/` metadata + transcripts (+ optional
//!   Study chat payload handed over by the UI).

use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::history::{TaskMeta, TranscriptEntry, valid_task_id};

pub const ARCHIVE_FORMAT: &str = "neelima-conversation-archive";
/// Current archive format version. Readers accept exactly this version and
/// reject newer ones with a clear message; future versions must document a
/// migration rule in the roadmap before bumping.
pub const ARCHIVE_VERSION: u32 = 1;
/// Hard cap on the archive file itself.
pub const MAX_ARCHIVE_BYTES: u64 = 1_073_741_824; // 1 GiB
/// Hard cap on total decompressed content (zip-bomb guard).
pub const MAX_TOTAL_UNCOMPRESSED: u64 = 4 * 1_073_741_824; // 4 GiB
/// Hard cap per decompressed member.
pub const MAX_MEMBER_BYTES: u64 = 512 * 1_048_576; // 512 MiB
pub const MANIFEST_NAME: &str = "manifest.json";
pub const MANIFEST_SHA_NAME: &str = "manifest.sha256";
pub const STUDY_NAME: &str = "study.json";
pub const CONVERSATION_DIR: &str = "conversations";
/// Explicit confirmation token required by the "delete everything" path.
pub const WIPE_CONFIRM_PHRASE: &str = "DELETE ALL";

// ---------------------------------------------------------------------------
// Archive data model
// ---------------------------------------------------------------------------

/// One conversation file inside the archive.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchivedConversation {
    pub conversation_id: String,
    pub title: String,
    /// All tasks of the conversation, ordered oldest first.
    pub tasks: Vec<TaskMeta>,
    /// Transcript entries keyed by the ORIGINAL task id.
    pub entries: BTreeMap<String, Vec<TranscriptEntry>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ArchiveCounts {
    #[serde(default)]
    pub conversations: u32,
    #[serde(default)]
    pub tasks: u32,
    #[serde(default)]
    pub messages: u32,
    #[serde(default)]
    pub attachments: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConversationSummary {
    pub id: String,
    pub title: String,
    pub tasks: u32,
    pub messages: u32,
    pub started_ms: u64,
    pub ended_ms: Option<u64>,
    pub provider: String,
    pub workspace: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct StudySummary {
    #[serde(default)]
    pub conversations: u32,
    #[serde(default)]
    pub messages: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchiveManifest {
    pub format: String,
    pub version: u32,
    pub app_version: String,
    pub generator: String,
    pub created_at_ms: u64,
    pub counts: ArchiveCounts,
    pub conversations: Vec<ConversationSummary>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub study: Option<StudySummary>,
    /// Original names/mimes of persisted attachments (v1.2.0). Optional so
    /// older manifests stay valid; the reader falls back to the member name.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachment_files: Vec<ArchivedAttachmentInfo>,
    /// member path -> "sha256:<hex>" for every data member.
    pub checksums: BTreeMap<String, String>,
}

/// Original user-facing metadata of one archived attachment.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchivedAttachmentInfo {
    /// Archive member ("attachments/<task>/<sha>.<ext>").
    pub member: String,
    /// Name as the user attached it.
    pub name: String,
    pub mime: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExportResult {
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
    pub conversations: u32,
    pub tasks: u32,
    pub messages: u32,
    pub study_included: bool,
}

/// Input for [`build_archive_members`]: everything known about one live
/// conversation (already grouped and fully read).
#[derive(Debug, Clone)]
pub struct ConversationData {
    pub conversation_id: String,
    pub tasks: Vec<TaskMeta>,
    /// Parallel to `tasks`: full transcript of each task.
    pub entries: Vec<Vec<TranscriptEntry>>,
}

// ---------------------------------------------------------------------------
// Grouping / summarizing
// ---------------------------------------------------------------------------

/// Group task metadata by conversation. A task with an empty `conversation_id`
/// (legacy rows) forms its own conversation keyed by the task id, matching the
/// runtime rule that `conversation_id` defaults to the first task's id.
pub fn group_conversations(metas: &[TaskMeta]) -> BTreeMap<String, Vec<TaskMeta>> {
    let mut groups: BTreeMap<String, Vec<TaskMeta>> = BTreeMap::new();
    for meta in metas {
        let key = if meta.conversation_id.is_empty() {
            meta.id.clone()
        } else {
            meta.conversation_id.clone()
        };
        groups.entry(key).or_default().push(meta.clone());
    }
    for group in groups.values_mut() {
        group.sort_by_key(|m| (m.started_ms, m.id.clone()));
    }
    groups
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut hex = String::with_capacity(64);
    for byte in digest {
        hex.push_str(&format!("{byte:02x}"));
    }
    hex
}

fn conversation_title(tasks: &[TaskMeta]) -> String {
    tasks
        .first()
        .map(|m| m.title.clone())
        .unwrap_or_else(|| "Untitled conversation".into())
}

fn summarize(conversation_id: &str, tasks: &[TaskMeta], messages: u32) -> ConversationSummary {
    let started = tasks.iter().map(|m| m.started_ms).min().unwrap_or(0);
    let ended = tasks.iter().filter_map(|m| m.ended_ms).max();
    ConversationSummary {
        id: conversation_id.to_string(),
        title: conversation_title(tasks),
        tasks: tasks.len() as u32,
        messages,
        started_ms: started,
        ended_ms: ended,
        provider: tasks
            .first()
            .map(|m| m.provider.clone())
            .unwrap_or_default(),
        workspace: tasks
            .first()
            .map(|m| m.workspace.clone())
            .unwrap_or_default(),
    }
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/// Build every archive member (data files + manifest) from fully-read
/// conversation data. Returned as `(member name, bytes)` in write order.
pub fn build_archive_members(
    conversations: &[ConversationData],
    study_json: Option<&str>,
    study_summary: Option<StudySummary>,
    app_version: &str,
    created_at_ms: u64,
    attachments: &[ArchivedAttachment],
) -> Result<Vec<(String, Vec<u8>)>, String> {
    let mut members: Vec<(String, Vec<u8>)> = Vec::new();
    let mut summaries: Vec<ConversationSummary> = Vec::new();
    let mut counts = ArchiveCounts::default();

    let mut sorted: Vec<&ConversationData> = conversations.iter().collect();
    sorted.sort_by_key(|c| {
        (
            c.tasks.iter().map(|m| m.started_ms).min().unwrap_or(0),
            c.conversation_id.clone(),
        )
    });

    for conversation in sorted {
        let id = conversation.conversation_id.clone();
        if !valid_task_id(&id) {
            return Err(format!("conversation '{id}' has an invalid ID"));
        }
        let mut messages = 0u32;
        let mut entries: BTreeMap<String, Vec<TranscriptEntry>> = BTreeMap::new();
        if conversation.tasks.len() != conversation.entries.len() {
            return Err(format!(
                "conversation '{id}' has mismatched task/entry slices"
            ));
        }
        for (meta, transcript) in conversation.tasks.iter().zip(conversation.entries.iter()) {
            if !valid_task_id(&meta.id) {
                return Err(format!("task '{}' has an invalid ID", meta.id));
            }
            messages += transcript.len() as u32;
            entries.insert(meta.id.clone(), transcript.clone());
        }
        let archived = ArchivedConversation {
            conversation_id: id.clone(),
            title: conversation_title(&conversation.tasks),
            tasks: conversation.tasks.clone(),
            entries,
        };
        let bytes = serde_json::to_vec_pretty(&archived).map_err(|e| e.to_string())?;
        let member = format!("{CONVERSATION_DIR}/{id}.json");
        counts.conversations += 1;
        counts.tasks += conversation.tasks.len() as u32;
        counts.messages += messages;
        summaries.push(summarize(&id, &conversation.tasks, messages));
        members.push((member, bytes));
    }

    if let Some(study) = study_json {
        let bytes = study.as_bytes().to_vec();
        // Study payloads are a separate category: the conversation message
        // counter stays conversation-only (study has its own summary).
        members.push((STUDY_NAME.to_string(), bytes));
    }

    // Persisted attachments (v1.2.0) ride as `attachments/<task>/<file>`
    // members. Every attachment already carries a valid store file name and
    // task id (enforced at store time); a malformed entry aborts the export
    // rather than shipping an unverifiable member.
    let mut attachment_infos: Vec<ArchivedAttachmentInfo> = Vec::new();
    for attachment in attachments {
        let member = format!("{ATTACHMENT_ARCHIVE_DIR}/{}", attachment.store_file);
        if attachment_member_parts(&member).is_none() {
            return Err(format!("attachment '{}' has an invalid archive name", attachment.store_file));
        }
        counts.attachments += 1;
        attachment_infos.push(ArchivedAttachmentInfo {
            member: member.clone(),
            name: attachment.name.clone(),
            mime: attachment.mime.clone(),
        });
        members.push((member, attachment.bytes.clone()));
    }

    let mut checksums = BTreeMap::new();
    for (name, bytes) in &members {
        checksums.insert(name.clone(), format!("sha256:{}", sha256_hex(bytes)));
    }
    let manifest = ArchiveManifest {
        format: ARCHIVE_FORMAT.to_string(),
        version: ARCHIVE_VERSION,
        app_version: app_version.to_string(),
        generator: "Neelima".to_string(),
        created_at_ms,
        counts: counts.clone(),
        conversations: summaries,
        study: study_summary,
        attachment_files: attachment_infos,
        checksums,
    };
    let manifest_bytes =
        serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
    let manifest_sha = format!("{}\n", sha256_hex(&manifest_bytes));
    members.push((MANIFEST_NAME.to_string(), manifest_bytes));
    members.push((MANIFEST_SHA_NAME.to_string(), manifest_sha.into_bytes()));
    Ok(members)
}

/// Cheap message estimate for the Study payload: sum of `messages` array
/// lengths across `conversations`, when the JSON has the expected shape.
fn study_count_estimate(bytes: &[u8]) -> Option<u32> {
    let value: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let conversations = value.get("conversations")?.as_array()?;
    let mut messages = 0u32;
    for conversation in conversations {
        messages += conversation
            .get("messages")
            .and_then(|m| m.as_array())
            .map(|m| m.len() as u32)
            .unwrap_or(0);
    }
    Some(messages)
}

/// Write archive members to `destination` (atomically via a `.part` file).
/// Member order matters: data first, manifest last (the manifest is the
/// smallest, human-readable entry point for external tools).
pub fn write_archive_members(
    members: &[(String, Vec<u8>)],
    destination: &Path,
) -> Result<(), String> {
    if let Some(parent) = destination.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let part = destination.with_extension("nelarchive.part");
    let file = std::fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .unix_permissions(0o600);
    for (name, bytes) in members {
        zip.start_file(name.as_str(), options.clone())
            .map_err(|e| e.to_string())?;
        zip.write_all(bytes).map_err(|e| e.to_string())?;
    }
    zip.finish().map_err(|e| e.to_string())?;
    std::fs::rename(&part, destination).map_err(|e| e.to_string())?;
    Ok(())
}

/// Whole-file SHA-256 of the produced archive.
pub fn file_sha256(path: &Path) -> Result<String, String> {
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 65536];
    loop {
        let read = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

/// Suggested default file name for a new export.
pub fn default_export_name(created_at_ms: u64) -> String {
    // Pure-UTC formatting without a chrono dependency on the logic layer.
    let secs = created_at_ms / 1000;
    let days = secs / 86_400;
    let rem = secs % 86_400;
    let (hour, minute, second) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    // civil-from-days (Howard Hinnant's algorithm), compact and exact.
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!(
        "neelima-export-{y:04}{m:02}{d:02}-{hour:02}{minute:02}{second:02}.nelarchive"
    )
}

// ---------------------------------------------------------------------------
// Validation / reading
// ---------------------------------------------------------------------------

#[derive(Debug)]
pub struct ValidatedArchive {
    pub path: PathBuf,
    pub manifest: ArchiveManifest,
    /// conversation id -> parsed conversation
    pub conversations: BTreeMap<String, ArchivedConversation>,
    pub study: Option<serde_json::Value>,
    /// archive member (`attachments/<orig_task>/<file>`) -> raw bytes.
    /// Populated only for members whose task id and file name validate.
    pub attachments: BTreeMap<String, Vec<u8>>,
    pub total_uncompressed: u64,
    /// Non-fatal findings (e.g. manifest-listed conversations whose file is
    /// missing). Fatal problems are returned as errors instead.
    pub warnings: Vec<String>,
}

fn read_member_capped<R: Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    name: &str,
    budget: &mut u64,
) -> Result<Vec<u8>, String> {
    let mut file = archive
        .by_name(name)
        .map_err(|_| format!("archive member '{name}' is missing"))?;
    let declared = file.size();
    if declared > MAX_MEMBER_BYTES {
        return Err(format!(
            "archive member '{name}' declares {declared} bytes, above the {MAX_MEMBER_BYTES} cap"
        ));
    }
    if declared > *budget {
        return Err("archive decompresses beyond the total size cap (possible zip bomb)".into());
    }
    let mut buffer = Vec::with_capacity(declared.min(16 * 1024 * 1024) as usize);
    let mut remaining = MAX_MEMBER_BYTES;
    let mut chunk = [0u8; 65536];
    loop {
        let read = file
            .read(&mut chunk)
            .map_err(|e| format!("archive member '{name}' could not be read: {e}"))?;
        if read == 0 {
            break;
        }
        remaining = remaining.saturating_sub(read as u64);
        if remaining == 0 && buffer.len() as u64 >= MAX_MEMBER_BYTES {
            return Err(format!("archive member '{name}' exceeds the per-member cap"));
        }
        buffer.extend_from_slice(&chunk[..read]);
        *budget = budget.saturating_sub(read as u64);
    }
    if buffer.len() as u64 > MAX_MEMBER_BYTES {
        return Err(format!("archive member '{name}' exceeds the per-member cap"));
    }
    Ok(buffer)
}

fn is_conversation_member(name: &str) -> Option<String> {
    let rest = name.strip_prefix("conversations/")?;
    let id = rest.strip_suffix(".json")?;
    if id.is_empty() || rest.contains('/') || id.contains('\\') {
        return None;
    }
    Some(id.to_string())
}

/// Fully validate an archive on disk. This performs integrity verification and
/// structural checks only; nothing is written to the task store.
pub fn validate_archive(path: &Path) -> Result<ValidatedArchive, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("cannot read archive: {e}"))?;
    if !meta.is_file() {
        return Err("archive is not a regular file".into());
    }
    if meta.len() > MAX_ARCHIVE_BYTES {
        return Err(format!(
            "archive is {} bytes, above the {} cap",
            meta.len(),
            MAX_ARCHIVE_BYTES
        ));
    }
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("not a readable ZIP archive: {e}"))?;
    let mut budget = MAX_TOTAL_UNCOMPRESSED;
    let mut study_parsed: Option<serde_json::Value> = None;

    let manifest_sha_bytes = read_member_capped(&mut archive, MANIFEST_SHA_NAME, &mut budget)?;
    let manifest_sha = String::from_utf8(manifest_sha_bytes)
        .map_err(|_| "manifest.sha256 is not valid text".to_string())?
        .trim()
        .to_string();
    let manifest_bytes = read_member_capped(&mut archive, MANIFEST_NAME, &mut budget)?;
    let actual_sha = sha256_hex(&manifest_bytes);
    if !manifest_sha.eq_ignore_ascii_case(&actual_sha) {
        return Err(
            "the archive manifest failed its integrity check (manifest.sha256 mismatch)".into(),
        );
    }
    let manifest: ArchiveManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| format!("manifest.json is not a valid Neelima archive manifest: {e}"))?;
    if manifest.format != ARCHIVE_FORMAT {
        return Err(format!(
            "this is not a Neelima conversation archive (format '{}')",
            manifest.format
        ));
    }
    if manifest.version > ARCHIVE_VERSION {
        return Err(format!(
            "archive version {} is newer than this app supports ({}); update Neelima and try again",
            manifest.version, ARCHIVE_VERSION
        ));
    }
    if manifest.version < ARCHIVE_VERSION {
        return Err(format!(
            "archive version {} is not supported; archives below version {ARCHIVE_VERSION} cannot be migrated by this build",
            manifest.version
        ));
    }

    // Every checksummed member must exist, match, and parse where applicable.
    let mut conversations: BTreeMap<String, ArchivedConversation> = BTreeMap::new();
    let mut attachments: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut total_uncompressed = manifest_bytes.len() as u64;
    for (member, expected) in &manifest.checksums {
        let expected_hex = expected
            .strip_prefix("sha256:")
            .ok_or_else(|| format!("checksum for '{member}' is not a sha256 value"))?;
        let bytes = read_member_capped(&mut archive, member, &mut budget)?;
        total_uncompressed += bytes.len() as u64;
        let actual = sha256_hex(&bytes);
        if !actual.eq_ignore_ascii_case(expected_hex) {
            return Err(format!("member '{member}' failed its integrity check"));
        }
        if let Some(id) = is_conversation_member(member) {
            if !valid_task_id(&id) {
                return Err(format!("conversation file '{member}' has an invalid id"));
            }
            let parsed: ArchivedConversation = serde_json::from_slice(&bytes)
                .map_err(|e| format!("conversation '{id}' is corrupt: {e}"))?;
            if parsed.conversation_id != id {
                return Err(format!(
                    "conversation file '{member}' declares a different conversation id"
                ));
            }
            for task in &parsed.tasks {
                if !valid_task_id(&task.id) {
                    return Err(format!("conversation '{id}' contains an invalid task id"));
                }
                if task.conversation_id != id && !task.conversation_id.is_empty() {
                    return Err(format!(
                        "conversation '{id}' contains task '{}' from another conversation",
                        task.id
                    ));
                }
            }
            for key in parsed.entries.keys() {
                if !valid_task_id(key) || !parsed.tasks.iter().any(|t| &t.id == key) {
                    return Err(format!(
                        "conversation '{id}' has transcript entries for unknown task '{key}'"
                    ));
                }
            }
            conversations.insert(id, parsed);
        } else if let Some((_task_id, _file_name)) = attachment_member_parts(member) {
            // Persisted attachments (v1.2.0): bytes ride along verbatim after
            // checksum verification; the import planner re-keys them to the
            // fresh task ids. Malformed names are tolerated as unknown
            // members (never loaded), matching the forward-migration rule.
            attachments.insert(member.to_string(), bytes);
        } else if member == STUDY_NAME {
            let parsed: serde_json::Value = serde_json::from_slice(&bytes)
                .map_err(|e| format!("study.json is corrupt: {e}"))?;
            // Study payloads are never executed; only shape-checked here.
            if parsed.get("conversations").and_then(|c| c.as_array()).is_none() {
                return Err("study.json is missing its conversations array".into());
            }
            study_parsed = Some(parsed);
        }
        // Unknown-but-checksummed members are tolerated (forward migration),
        // they are just never loaded.
    }

    // Manifest-listed conversations must all have files.
    let mut warnings: Vec<String> = Vec::new();
    for summary in &manifest.conversations {
        if !conversations.contains_key(&summary.id) {
            warnings.push(format!(
                "conversation '{}' is listed in the manifest but its file is missing",
                summary.id
            ));
        }
    }

    let study = study_parsed;

    Ok(ValidatedArchive {
        path: path.to_path_buf(),
        manifest,
        conversations,
        study,
        attachments,
        total_uncompressed,
        warnings,
    })
}

// ---------------------------------------------------------------------------
// Import planning (pure: persistence stays in the command layer)
// ---------------------------------------------------------------------------

/// Read ONLY the manifest of an archive on disk (with its integrity check)
/// and return the conversation ids it carries. Used to index cloud uploads
/// without validating the whole archive twice (validate_archive runs at
/// import time; this is the cheap upload-time lookup).
pub fn read_archive_conversation_ids(path: &Path) -> Result<Vec<String>, String> {
    let file = std::fs::File::open(path).map_err(|e| format!("cannot read archive: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("not a readable ZIP archive: {e}"))?;
    let mut budget = MAX_TOTAL_UNCOMPRESSED;
    let manifest_sha_bytes = read_member_capped(&mut archive, MANIFEST_SHA_NAME, &mut budget)?;
    let manifest_sha = String::from_utf8(manifest_sha_bytes)
        .map_err(|_| "manifest.sha256 is not valid text".to_string())?
        .trim()
        .to_string();
    let manifest_bytes = read_member_capped(&mut archive, MANIFEST_NAME, &mut budget)?;
    let actual_sha = sha256_hex(&manifest_bytes);
    if !manifest_sha.eq_ignore_ascii_case(&actual_sha) {
        return Err("the archive manifest failed its integrity check".into());
    }
    let manifest: ArchiveManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| format!("manifest.json is not a valid archive manifest: {e}"))?;
    Ok(manifest.conversations.iter().map(|s| s.id.clone()).collect())
}

/// A fully re-keyed task ready to be persisted by the command layer.
#[derive(Debug, Clone)]
pub struct PlannedTask {
    pub id: String,
    pub conversation_id: String,
    pub meta: TaskMeta,
    pub entries: Vec<TranscriptEntry>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlannedConversation {
    pub original_id: String,
    pub new_conversation_id: String,
    pub tasks: u32,
    pub messages: u32,
    /// (original task id, new task id)
    pub task_map: Vec<(String, String)>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImportPlanSummary {
    pub conversations: Vec<PlannedConversation>,
    pub tasks: u32,
    pub messages: u32,
    /// Study payload to hand back to the UI (applied to its own store).
    pub study: Option<serde_json::Value>,
    pub skipped: Vec<String>,
    /// Persisted attachments to restore into the live store.
    pub attachments: Vec<PlannedAttachment>,
}

/// Everything the command layer needs to persist an import.
#[derive(Debug)]
pub struct ImportPlan {
    pub summary: ImportPlanSummary,
    pub tasks: Vec<PlannedTask>,
}

/// Plan (but do not persist) the import of the selected conversations.
///
/// `new_task_id`/`new_conversation_id` mint fresh 32-hex ids and
/// `next_entry_id` mints fresh transcript entry ids — the core never invents
/// ids itself, so collision behavior stays owned by the caller.
#[allow(clippy::too_many_arguments)]
pub fn plan_import(
    archive: &ValidatedArchive,
    selected_ids: &[String],
    new_task_id: &mut dyn FnMut() -> String,
    new_conversation_id: &mut dyn FnMut() -> String,
    next_entry_id: &mut dyn FnMut() -> u64,
    archive_file_name: &str,
    now_ms: u64,
) -> Result<ImportPlan, String> {
    if selected_ids.is_empty() {
        return Err("no conversations were selected for import".into());
    }
    let mut plan = ImportPlan {
        summary: ImportPlanSummary {
            conversations: Vec::new(),
            tasks: 0,
            messages: 0,
            study: archive.study.clone(),
            skipped: Vec::new(),
            attachments: Vec::new(),
        },
        tasks: Vec::new(),
    };
    for original_id in selected_ids {
        let conversation = match archive.conversations.get(original_id) {
            Some(c) => c,
            None => {
                plan.summary.skipped.push(format!(
                    "conversation '{original_id}' is not in this archive"
                ));
                continue;
            }
        };
        let new_conversation = new_conversation_id();
        if !valid_task_id(&new_conversation) {
            return Err("the minted conversation ID is invalid".into());
        }
        let mut planned = PlannedConversation {
            original_id: original_id.clone(),
            new_conversation_id: new_conversation.clone(),
            tasks: 0,
            messages: 0,
            task_map: Vec::new(),
        };
        for original_task in &conversation.tasks {
            let id = new_task_id();
            if !valid_task_id(&id) {
                return Err("the minted task ID is invalid".into());
            }
            let mut meta = original_task.clone();
            meta.id = id.clone();
            meta.conversation_id = new_conversation.clone();
            // Imported history is finished history: a "running" status can
            // never survive import (startup recovery would rewrite it).
            if meta.status == "running" {
                meta.status = "done".into();
                if meta.ended_ms.is_none() {
                    meta.ended_ms = Some(original_task.started_ms);
                }
            }
            meta.import = Some(crate::history::ImportInfo {
                imported_at: now_ms,
                archive: archive_file_name.to_string(),
                original_id: original_task.id.clone(),
                original_conversation_id: conversation.conversation_id.clone(),
            });
            let mut entries = conversation
                .entries
                .get(&original_task.id)
                .cloned()
                .unwrap_or_default();
            // Transcript entry ids are global and monotonic in the live
            // store: re-mint in original order so ordering and the dedupe
            // key stay meaningful.
            for entry in &mut entries {
                entry.id = next_entry_id();
            }
            planned.messages += entries.len() as u32;
            planned.task_map.push((original_task.id.clone(), id.clone()));
            planned.tasks += 1;
            plan.summary.tasks += 1;
            plan.summary.messages += entries.len() as u32;
            plan.tasks.push(PlannedTask {
                id: id.clone(),
                conversation_id: new_conversation.clone(),
                meta,
                entries,
            });
        }
        // Attachments of this conversation: archive members are keyed by the
        // ORIGINAL task id; re-key them to the fresh task ids so a restored
        // attachment always belongs to the restored conversation. Original
        // names/mimes come from the manifest when present, falling back to
        // the member file name.
        for (member, bytes) in &archive.attachments {
            let Some((original_task_id, file_name)) = attachment_member_parts(member) else {
                continue;
            };
            let Some((_, new_task_id)) = planned
                .task_map
                .iter()
                .find(|(orig, _)| orig == &original_task_id)
            else {
                continue;
            };
            let listed = archive
                .manifest
                .attachment_files
                .iter()
                .find(|info| &info.member == member);
            let (name, mime) = match listed {
                Some(info) => (info.name.clone(), info.mime.clone()),
                None => {
                    let name = file_name
                        .split_once('.')
                        .map(|(stem, _ext)| stem.to_string())
                        .unwrap_or_else(|| file_name.clone());
                    (name, bytes_mime_hint(&file_name))
                }
            };
            plan.summary.attachments.push(PlannedAttachment {
                archive_member: member.clone(),
                original_task_id: original_task_id.clone(),
                new_task_id: new_task_id.clone(),
                name,
                mime,
                bytes_len: bytes.len() as u64,
            });
        }
        plan.summary.conversations.push(planned);
    }
    Ok(plan)
}

// ---------------------------------------------------------------------------
// Preview / archive management / deletion (still pure)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct PreviewConversation {
    pub id: String,
    pub title: String,
    pub tasks: u32,
    pub messages: u32,
    pub started_ms: u64,
    pub ended_ms: Option<u64>,
    pub provider: String,
    pub workspace: String,
    /// How many of this conversation's tasks already exist locally under the
    /// same id (a duplicate-import signal, never a blocker).
    pub already_present_tasks: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct ArchivePreview {
    pub path: String,
    pub file_name: String,
    pub bytes: u64,
    pub integrity: String,
    pub format: String,
    pub version: u32,
    pub app_version: String,
    pub created_at_ms: u64,
    pub counts: ArchiveCounts,
    pub conversations: Vec<PreviewConversation>,
    pub study: Option<StudySummary>,
    pub study_payload: Option<serde_json::Value>,
    pub warnings: Vec<String>,
    pub errors: Vec<String>,
}

/// Build the UI preview payload for a validated archive.
/// `present_ids` = the set of task ids that already exist in the live store.
pub fn build_preview(
    archive: &ValidatedArchive,
    present_ids: &dyn Fn(&str) -> bool,
) -> ArchivePreview {
    let mut conversations = Vec::new();
    for summary in &archive.manifest.conversations {
        let conversation = archive.conversations.get(&summary.id);
        let messages = conversation
            .map(|c| c.entries.values().map(|v| v.len()).sum::<usize>())
            .unwrap_or(summary.messages as usize) as u32;
        let already = conversation
            .map(|c| c.tasks.iter().filter(|t| present_ids(&t.id)).count() as u32)
            .unwrap_or(0);
        conversations.push(PreviewConversation {
            id: summary.id.clone(),
            title: summary.title.clone(),
            tasks: summary.tasks,
            messages,
            started_ms: summary.started_ms,
            ended_ms: summary.ended_ms,
            provider: summary.provider.clone(),
            workspace: summary.workspace.clone(),
            already_present_tasks: already,
        });
    }
    let bytes = std::fs::metadata(&archive.path).map(|m| m.len()).unwrap_or(0);
    ArchivePreview {
        path: archive.path.display().to_string(),
        file_name: archive
            .path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        bytes,
        integrity: "ok".into(),
        format: archive.manifest.format.clone(),
        version: archive.manifest.version,
        app_version: archive.manifest.app_version.clone(),
        created_at_ms: archive.manifest.created_at_ms,
        counts: archive.manifest.counts.clone(),
        conversations,
        study: archive.manifest.study.clone(),
        study_payload: archive.study.clone(),
        warnings: archive.warnings.clone(),
        errors: Vec::new(),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ArchiveInfo {
    pub file: String,
    pub bytes: u64,
    pub modified_ms: u64,
    pub conversations: u32,
    pub tasks: u32,
    pub messages: u32,
    pub created_at_ms: Option<u64>,
    pub app_version: Option<String>,
    pub sha256: Option<String>,
    pub error: Option<String>,
}

/// List every `.nelarchive` in `exports_dir`, newest first. Corrupt archives
/// are listed with their error instead of being hidden.
pub fn list_archives(exports_dir: &Path) -> Vec<ArchiveInfo> {
    let mut infos = Vec::new();
    let Ok(entries) = std::fs::read_dir(exports_dir) else {
        return infos;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("nelarchive") {
            continue;
        }
        let file = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        let modified_ms = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        match validate_archive(&path) {
            Ok(archive) => infos.push(ArchiveInfo {
                file,
                bytes,
                modified_ms,
                conversations: archive.manifest.counts.conversations,
                tasks: archive.manifest.counts.tasks,
                messages: archive.manifest.counts.messages,
                created_at_ms: Some(archive.manifest.created_at_ms),
                app_version: Some(archive.manifest.app_version.clone()),
                sha256: file_sha256(&path).ok(),
                error: None,
            }),
            Err(error) => infos.push(ArchiveInfo {
                file,
                bytes,
                modified_ms,
                conversations: 0,
                tasks: 0,
                messages: 0,
                created_at_ms: None,
                app_version: None,
                sha256: None,
                error: Some(error),
            }),
        }
    }
    infos.sort_by_key(|info| std::cmp::Reverse(info.modified_ms));
    infos
}

/// Delete a local archive. Only a plain file name directly inside
/// `exports_dir` is accepted — any path component is rejected.
pub fn delete_archive(exports_dir: &Path, file_name: &str) -> Result<(), String> {
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains("..")
        || file_name.starts_with('.')
    {
        return Err("invalid archive file name".into());
    }
    if Path::new(file_name).file_name().and_then(|n| n.to_str()) != Some(file_name) {
        return Err("invalid archive file name".into());
    }
    let path = exports_dir.join(file_name);
    let canonical = path
        .canonicalize()
        .map_err(|_| "archive not found".to_string())?;
    std::fs::create_dir_all(exports_dir).map_err(|e| e.to_string())?;
    let exports_canonical = exports_dir
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if canonical.parent() != Some(exports_canonical.as_path()) {
        return Err("archive must live in the Neelima exports folder".into());
    }
    std::fs::remove_file(&canonical).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct ConversationDeleteResult {
    pub removed_tasks: Vec<String>,
    pub missing: Vec<String>,
    pub errors: Vec<String>,
}

/// Conversation-scoped deletion: every task sharing one of the conversation
/// ids is removed (the live "conversation" is the group of tasks). Missing
/// conversation ids are reported, not fatal.
pub fn plan_conversation_delete(
    metas: &[TaskMeta],
    conversation_ids: &[String],
) -> Result<ConversationDeleteResult, String> {
    if conversation_ids.is_empty() {
        return Err("no conversations were selected".into());
    }
    let mut result = ConversationDeleteResult::default();
    let mut targets: Vec<String> = Vec::new();
    for id in conversation_ids {
        if !valid_task_id(id) {
            return Err("invalid conversation ID".into());
        }
        let owned: Vec<String> = metas
            .iter()
            .filter(|m| {
                let key = if m.conversation_id.is_empty() {
                    m.id.clone()
                } else {
                    m.conversation_id.clone()
                };
                &key == id
            })
            .map(|m| m.id.clone())
            .collect();
        if owned.is_empty() {
            result.missing.push(id.clone());
        }
        targets.extend(owned);
    }
    targets.sort();
    targets.dedup();
    result.removed_tasks = targets;
    Ok(result)
}

/// Tasks to remove for the explicit wipe-everything path.
pub fn plan_wipe(metas: &[TaskMeta]) -> Vec<String> {
    metas.iter().map(|m| m.id.clone()).collect()
}

// ---------------------------------------------------------------------------
// v1.2.0 — deletion history, cloud export index, attachment persistence
//
// Three owner-facing completeness gaps of the Data Controls initiative:
//   1. a deletion history (every destructive operation is recorded);
//   2. a cloud export index (which archive on which provider holds which
//      conversations) enabling local-only / cloud-only / delete-everywhere
//      scopes;
//   3. persisted conversation attachments that survive the session and
//      travel inside `.nelarchive` archives (`attachments/` members, the
//      slot the v1 format reserved).
// All logic here is pure or filesystem-local so it unit tests in isolation;
// command glue lives in `commands_data.rs`.
// ---------------------------------------------------------------------------

pub const DELETIONS_FILE: &str = "deletions.jsonl";
pub const CLOUD_EXPORT_INDEX_FILE: &str = "cloud-exports-index.json";
pub const ATTACHMENTS_INDEX_FILE: &str = "attachments-index.json";
/// Live attachment store root (relative to the app data dir). Files live at
/// `<store>/<task_id>/<sha256>.<ext>`; the layout keeps per-task cleanup
/// trivial and mirrors the transcript directory conventions.
pub const ATTACHMENT_STORE_DIR: &str = "attachments";
/// Mirrors the composer caps (`ui/src/attachments.ts`): one file ≤ 15 MB,
/// one send ≤ 30 MB total.
pub const MAX_ATTACHMENT_FILE_BYTES: u64 = 15 * 1048576;
pub const MAX_ATTACHMENT_TOTAL_BYTES: u64 = 30 * 1048576;
/// Archive member prefix for persisted attachments.
pub const ATTACHMENT_ARCHIVE_DIR: &str = "attachments";
pub const DELETION_SCOPE_LOCAL: &str = "local";
pub const DELETION_SCOPE_CLOUD: &str = "cloud";
pub const DELETION_SCOPE_EVERYWHERE: &str = "everywhere";
pub const DELETION_SCOPE_WIPE: &str = "wipe";
pub const DELETION_SCOPE_ARCHIVE: &str = "archive";
pub const DELETION_SCOPE_CLOUD_FILE: &str = "cloud-file";
/// Diagnostic logs and local error reports (Settings → Data controls → Logs).
/// Targets are the exact file names removed; conversations are never touched.
pub const DELETION_SCOPE_LOGS: &str = "logs";
pub const MAX_DELETION_RECORDS_READ: usize = 500;
pub const MAX_DELETION_TARGETS_RECORDED: usize = 200;
pub const MAX_DELETION_ERRORS_RECORDED: usize = 20;
pub const MAX_CLOUD_EXPORT_INDEX_ENTRIES: usize = 500;

/// One recorded destructive operation. Records are append-only; the history
/// is read newest-first and never rewritten.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeletionRecord {
    pub ts_ms: u64,
    /// One of the `DELETION_SCOPE_*` constants.
    pub scope: String,
    /// Cloud provider name for cloud-scoped records.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    /// Conversation ids, task ids, archive names or cloud file ids — capped.
    #[serde(default)]
    pub targets: Vec<String>,
    #[serde(default)]
    pub removed: u32,
    #[serde(default)]
    pub failed: u32,
    /// Always serialized (BUG-0041): `skip_serializing_if` used to drop this
    /// key for successful records, and the frontend read `.length` on the
    /// missing field, crashing every render of the deletion-history table
    /// with "Cannot read properties of undefined".
    #[serde(default)]
    pub errors: Vec<String>,
}

impl DeletionRecord {
    /// Cap targets/errors so one pathological wipe cannot write a huge line.
    pub fn capped(mut self) -> Self {
        self.targets.truncate(MAX_DELETION_TARGETS_RECORDED);
        self.errors.truncate(MAX_DELETION_ERRORS_RECORDED);
        self
    }
}

pub fn valid_deletion_scope(scope: &str) -> bool {
    matches!(
        scope,
        DELETION_SCOPE_LOCAL
            | DELETION_SCOPE_CLOUD
            | DELETION_SCOPE_EVERYWHERE
            | DELETION_SCOPE_WIPE
            | DELETION_SCOPE_ARCHIVE
            | DELETION_SCOPE_CLOUD_FILE
            | DELETION_SCOPE_LOGS
    )
}

pub fn append_deletion_record(data_dir: &Path, record: &DeletionRecord) -> Result<(), String> {
    if !valid_deletion_scope(&record.scope) {
        return Err(format!("unknown deletion scope '{}'", record.scope));
    }
    std::fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let path = data_dir.join(DELETIONS_FILE);
    let mut line = serde_json::to_string(record).map_err(|e| e.to_string())?;
    line.push('\n');
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    file.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
    Ok(())
}

/// Newest-first deletion history; corrupt lines are skipped (a torn final
/// line after a crash must not hide the rest of the history).
pub fn read_deletion_history(data_dir: &Path) -> Vec<DeletionRecord> {
    let Ok(content) = std::fs::read_to_string(data_dir.join(DELETIONS_FILE)) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for line in content.lines().rev() {
        if out.len() >= MAX_DELETION_RECORDS_READ {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(record) = serde_json::from_str::<DeletionRecord>(trimmed) {
            out.push(record);
        }
    }
    out
}

/// One uploaded archive on one cloud provider, with the conversations it
/// carries. The index is what makes "delete everywhere" able to find the
/// cloud copies of a conversation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudExportIndexEntry {
    pub provider: String,
    pub file_id: String,
    pub name: String,
    #[serde(default)]
    pub conversation_ids: Vec<String>,
    #[serde(default)]
    pub shared: bool,
    pub uploaded_at_ms: u64,
}

pub type CloudExportIndex = Vec<CloudExportIndexEntry>;

pub fn load_cloud_export_index(data_dir: &Path) -> CloudExportIndex {
    let Ok(content) = std::fs::read_to_string(data_dir.join(CLOUD_EXPORT_INDEX_FILE)) else {
        return Vec::new();
    };
    match serde_json::from_str::<CloudExportIndex>(&content) {
        Ok(index) => index,
        Err(_) => Vec::new(), // a corrupt index behaves as empty; uploads re-add entries
    }
}

pub fn save_cloud_export_index(data_dir: &Path, index: &CloudExportIndex) -> Result<(), String> {
    if index.len() > MAX_CLOUD_EXPORT_INDEX_ENTRIES {
        return Err(format!(
            "cloud export index would exceed {MAX_CLOUD_EXPORT_INDEX_ENTRIES} entries"
        ));
    }
    std::fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let path = data_dir.join(CLOUD_EXPORT_INDEX_FILE);
    let part = data_dir.join(format!("{CLOUD_EXPORT_INDEX_FILE}.part"));
    let bytes = serde_json::to_vec_pretty(index).map_err(|e| e.to_string())?;
    std::fs::write(&part, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&part, &path).map_err(|e| e.to_string())?;
    Ok(())
}

/// Every index entry that carries ANY of the given conversation ids.
pub fn index_entries_for_conversations<'a>(
    index: &'a CloudExportIndex,
    conversation_ids: &[String],
) -> Vec<&'a CloudExportIndexEntry> {
    if conversation_ids.is_empty() {
        return Vec::new();
    }
    index
        .iter()
        .filter(|entry| {
            entry
                .conversation_ids
                .iter()
                .any(|id| conversation_ids.contains(id))
        })
        .collect()
}

/// Remove entries by provider+file id; returns how many were removed.
pub fn remove_index_entries(
    index: &mut CloudExportIndex,
    provider: &str,
    file_ids: &[String],
) -> usize {
    let before = index.len();
    index.retain(|entry| {
        !(entry.provider == provider && file_ids.iter().any(|id| id == &entry.file_id))
    });
    before - index.len()
}

/// One persisted conversation attachment. The transcript stores the extracted
/// text; the original bytes live here so they survive the session and travel
/// in archives (the v1 format's reserved `attachments/` slot).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttachmentRecord {
    pub task_id: String,
    /// Store-relative path: `<task_id>/<sha256>.<ext>`.
    pub file: String,
    pub name: String,
    pub mime: String,
    pub bytes: u64,
    pub ts_ms: u64,
}

pub fn load_attachment_index(data_dir: &Path) -> Vec<AttachmentRecord> {
    let Ok(content) = std::fs::read_to_string(data_dir.join(ATTACHMENTS_INDEX_FILE)) else {
        return Vec::new();
    };
    match serde_json::from_str::<Vec<AttachmentRecord>>(&content) {
        Ok(index) => index,
        Err(_) => Vec::new(),
    }
}

pub fn save_attachment_index(data_dir: &Path, index: &[AttachmentRecord]) -> Result<(), String> {
    std::fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let path = data_dir.join(ATTACHMENTS_INDEX_FILE);
    let part = data_dir.join(format!("{ATTACHMENTS_INDEX_FILE}.part"));
    let bytes = serde_json::to_vec_pretty(index).map_err(|e| e.to_string())?;
    std::fs::write(&part, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&part, &path).map_err(|e| e.to_string())?;
    Ok(())
}

/// Store-relative file name for a new attachment. Refuses anything that could
/// escape the store: the extension is validated (alnum), the task id must be
/// a valid 32-hex task id and the digest must be hex.
pub fn attachment_store_file(
    task_id: &str,
    digest_hex: &str,
    extension: &str,
) -> Result<String, String> {
    if !valid_task_id(task_id) {
        return Err("invalid task id for an attachment".into());
    }
    if digest_hex.is_empty() || !digest_hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("invalid attachment digest".into());
    }
    let ext = extension.trim_start_matches('.').to_ascii_lowercase();
    if ext.is_empty() || !ext.chars().all(|c| c.is_ascii_alphanumeric()) || ext.len() > 8 {
        return Err("invalid attachment extension".into());
    }
    let digest_hex = digest_hex.to_ascii_lowercase();
    Ok(format!("{task_id}/{digest_hex}.{ext}"))
}

/// Validate an attachment write against the store caps. `existing_task_bytes`
/// is the sum of bytes already stored for this task's current send batch.
pub fn validate_attachment_store(bytes_len: u64, existing_task_bytes: u64) -> Result<(), String> {
    if bytes_len == 0 {
        return Err("an attachment cannot be empty".into());
    }
    if bytes_len > MAX_ATTACHMENT_FILE_BYTES {
        return Err(format!(
            "attachment is {bytes_len} bytes, above the {MAX_ATTACHMENT_FILE_BYTES} cap"
        ));
    }
    if existing_task_bytes + bytes_len > MAX_ATTACHMENT_TOTAL_BYTES {
        return Err("attachments of one send may not exceed 30 MB in total".into());
    }
    Ok(())
}

/// An attachment file bundled into an archive (writer input).
#[derive(Debug, Clone)]
pub struct ArchivedAttachment {
    /// Store-relative path of the live file (`<orig_task>/<sha>.<ext>`).
    pub store_file: String,
    /// Original task id the attachment belongs to (archive naming key).
    pub original_task_id: String,
    /// Base name as the user attached it (metadata only).
    pub name: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

/// A planned attachment restore (import output).
#[derive(Debug, Clone, Serialize)]
pub struct PlannedAttachment {
    /// Archive member the bytes come from (for evidence).
    pub archive_member: String,
    pub original_task_id: String,
    pub new_task_id: String,
    pub name: String,
    pub mime: String,
    pub bytes_len: u64,
}

fn attachment_member_parts(member: &str) -> Option<(String, String)> {
    let rest = member.strip_prefix(&format!("{ATTACHMENT_ARCHIVE_DIR}/"))?;
    if rest.ends_with('/') || rest.starts_with('/') || rest.contains('\\') {
        return None;
    }
    let (task_id, file_name) = rest.split_once('/')?;
    if !valid_task_id(task_id) {
        return None;
    }
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.starts_with('.')
    {
        return None;
    }
    Some((task_id.to_string(), file_name.to_string()))
}

/// Conservative mime hint for a restored attachment, derived from the file
/// name (the archive stores no mime metadata). Unknown extensions stay
/// generic; the bytes are never executed either way.
fn bytes_mime_hint(file_name: &str) -> String {
    let ext = file_name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "txt" | "md" | "markdown" | "log" => "text/plain",
        "csv" => "text/csv",
        "json" => "application/json",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        _ => "application/octet-stream",
    };
    mime.to_string()
}


// ---------------------------------------------------------------------------
// Tests (run in isolation via scripts/test-datacontrols.mjs harness)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn meta(id: &str, conversation_id: &str, title: &str, started_ms: u64) -> TaskMeta {
        TaskMeta {
            id: id.to_string(),
            conversation_id: conversation_id.to_string(),
            title: title.to_string(),
            started_ms,
            ended_ms: Some(started_ms + 1_000),
            workspace: "/tmp/ws".into(),
            workspace_identity: Some("identity-1".into()),
            provider: "api:test".into(),
            status: "done".into(),
            iterations: 2,
            updated_ms: None,
            import: None,
            verified_writes: None,
        }
    }

    fn entry(id: u64, ts: u64, kind: &str, text: &str) -> TranscriptEntry {
        TranscriptEntry {
            id,
            ts,
            kind: kind.into(),
            text: text.into(),
            calls: Vec::new(),
            diff: None,
            injection_warning: None,
        }
    }

    fn sample_conversations() -> Vec<ConversationData> {
        let task_a = meta("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "cccccccccccccccccccccccccccccccc", "Conv A", 1_000);
        let task_b = meta("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "cccccccccccccccccccccccccccccccc", "Conv A (cont)", 2_000);
        let task_c = meta("dddddddddddddddddddddddddddddddd", "dddddddddddddddddddddddddddddddd", "Conv B", 3_000);
        vec![
            ConversationData {
                conversation_id: "cccccccccccccccccccccccccccccccc".into(),
                tasks: vec![task_a, task_b],
                entries: vec![
                    vec![entry(1, 1_000, "user_prompt", "hello"), entry(2, 1_100, "assistant", "# Reply\n\n**bold**")],
                    vec![entry(3, 2_000, "user_prompt", "continue"), entry(4, 2_100, "assistant", "```svg\n<svg></svg>\n```")],
                ],
            },
            ConversationData {
                conversation_id: "dddddddddddddddddddddddddddddddd".into(),
                tasks: vec![task_c],
                entries: vec![vec![entry(5, 3_000, "user_prompt", "second conversation")]],
            },
        ]
    }

    fn tmpdir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("neelima-dc-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_sample_archive(dir: &Path) -> PathBuf {
        let members = build_archive_members(
            &sample_conversations(),
            Some(r#"{"schemaVersion":1,"conversations":[{"id":"s1","messages":[{"id":"m1"}]}]}"#),
            Some(StudySummary { conversations: 1, messages: 1 }),
            "1.0.0",
            5_000,
            &[],
        )
        .unwrap();
        let destination = dir.join(default_export_name(5_000));
        write_archive_members(&members, &destination).unwrap();
        destination
    }

    #[test]
    fn export_import_roundtrip_preserves_content_and_remints_ids() {
        let dir = tmpdir("roundtrip");
        let archive_path = write_sample_archive(&dir);
        let validated = validate_archive(&archive_path).unwrap();

        assert_eq!(validated.manifest.counts.conversations, 2);
        assert_eq!(validated.manifest.counts.tasks, 3);
        assert_eq!(validated.manifest.counts.messages, 5);
        assert!(validated.warnings.is_empty());
        assert!(validated.study.is_some());

        let preview = build_preview(&validated, &|_| false);
        assert_eq!(preview.conversations.len(), 2);
        assert_eq!(preview.integrity, "ok");
        let conv_a = preview
            .conversations
            .iter()
            .find(|c| c.id == "cccccccccccccccccccccccccccccccc")
            .unwrap();
        assert_eq!(conv_a.tasks, 2);
        assert_eq!(conv_a.messages, 4);

        let counter = std::cell::RefCell::new(100u64);
        let mut plan = plan_import(
            &validated,
            &["cccccccccccccccccccccccccccccccc".to_string()],
            &mut || "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee".to_string(),
            &mut || "ffffffffffffffffffffffffffffffff".to_string(),
            &mut || {
                counter.replace_with(|c| {
                    *c += 1;
                    *c
                })
            },
            "export.nelarchive",
            9_000,
        )
        .unwrap();
        // Stable plan ordering: one planned conversation, two planned tasks.
        assert_eq!(plan.summary.conversations.len(), 1);
        assert_eq!(plan.tasks.len(), 2);
        assert_eq!(plan.summary.tasks, 2);
        assert_eq!(plan.summary.messages, 4);
        for task in &plan.tasks {
            assert_ne!(task.id, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
            assert_ne!(task.id, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
            assert_eq!(task.conversation_id, "ffffffffffffffffffffffffffffffff");
            assert!(task.meta.import.is_some());
            let info = task.meta.import.as_ref().unwrap();
            assert_eq!(info.original_conversation_id, "cccccccccccccccccccccccccccccccc");
            assert_eq!(info.archive, "export.nelarchive");
            assert_eq!(info.imported_at, 9_000);
        }
        let first = &plan.tasks[0];
        assert_eq!(first.entries[0].kind, "user_prompt");
        assert_eq!(first.entries[0].text, "hello");
        assert_eq!(first.entries[0].ts, 1_000);
        assert_eq!(first.entries[0].id, 101);
        assert_eq!(plan.tasks[1].entries[0].id, 103);
        // Study payload handed through untouched.
        let study = plan.summary.study.clone().unwrap();
        assert_eq!(study["conversations"][0]["id"], "s1");
    }

    #[test]
    fn import_rewrites_running_status_to_done() {
        let dir = tmpdir("running");
        let mut conversations = sample_conversations();
        conversations[0].tasks[0].status = "running".into();
        conversations[0].tasks[0].ended_ms = None;
        let members = build_archive_members(&conversations, None, None, "1.0.0", 5_000, &[]).unwrap();
        let path = dir.join("running.nelarchive");
        write_archive_members(&members, &path).unwrap();
        let validated = validate_archive(&path).unwrap();
        let plan = plan_import(
            &validated,
            &["cccccccccccccccccccccccccccccccc".to_string()],
            &mut || "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee".to_string(),
            &mut || "ffffffffffffffffffffffffffffffff".to_string(),
            &mut || 1,
            "running.nelarchive",
            9_000,
        )
        .unwrap();
        assert_eq!(plan.tasks[0].meta.status, "done");
        assert_eq!(plan.tasks[0].meta.ended_ms, Some(1_000));
    }

    #[test]
    fn tampered_member_fails_integrity() {
        let dir = tmpdir("tamper");
        let archive_path = write_sample_archive(&dir);
        // Rewrite the archive with one flipped byte inside a conversation file.
        let members = build_archive_members(
            &sample_conversations(),
            None,
            None,
            "1.0.0",
            5_000,
            &[],
        )
        .unwrap();
        let corrupted = dir.join("corrupted.nelarchive");
        {
            let file = std::fs::File::create(&corrupted).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);
            for (name, bytes) in &members {
                let payload: Vec<u8> = if name.ends_with(".json") && name.starts_with("conversations/") {
                    let mut clone = bytes.clone();
                    let last = clone.len() - 1;
                    clone[last] ^= 0x01;
                    clone
                } else {
                    bytes.clone()
                };
                zip.start_file(name.as_str(), options.clone()).unwrap();
                zip.write_all(&payload).unwrap();
            }
            zip.finish().unwrap();
        }
        let error = validate_archive(&corrupted).unwrap_err();
        assert!(error.contains("integrity"), "unexpected error: {error}");
        // The clean archive still validates.
        validate_archive(&archive_path).unwrap();
    }

    #[test]
    fn unsupported_version_is_rejected_with_clear_error() {
        let dir = tmpdir("version");
        let mut members = build_archive_members(
            &sample_conversations(),
            None,
            None,
            "1.0.0",
            5_000,
            &[],
        )
        .unwrap();
        // Bump the manifest version.
        let manifest_index = members
            .iter()
            .position(|(name, _)| name == MANIFEST_NAME)
            .unwrap();
        let manifest_bytes = &members[manifest_index].1;
        let mut manifest: ArchiveManifest = serde_json::from_slice(manifest_bytes).unwrap();
        manifest.version = 99;
        members[manifest_index].1 = serde_json::to_vec_pretty(&manifest).unwrap();
        // Re-stamp the manifest sha (only the version check must fail first).
        let manifest_sha = sha256_hex(&members[manifest_index].1);
        let sha_index = members
            .iter()
            .position(|(name, _)| name == MANIFEST_SHA_NAME)
            .unwrap();
        members[sha_index].1 = format!("{manifest_sha}\n").into_bytes();

        let path = dir.join("future.nelarchive");
        write_archive_members(&members, &path).unwrap();
        let error = validate_archive(&path).unwrap_err();
        assert!(error.contains("newer than this app supports"), "unexpected: {error}");
    }

    #[test]
    fn non_neelima_zip_is_rejected() {
        let dir = tmpdir("foreign");
        let path = dir.join("foreign.nelarchive");
        let file = std::fs::File::create(&path).unwrap();
        let mut zip = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default();
        zip.start_file("hello.txt", options).unwrap();
        zip.write_all(b"not an archive").unwrap();
        zip.finish().unwrap();
        let error = validate_archive(&path).unwrap_err();
        assert!(error.contains("not a Neelima conversation archive") || error.contains("missing"), "unexpected: {error}");
    }

    #[test]
    fn conversation_delete_groups_sibling_tasks() {
        let metas = vec![
            meta("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "cccccccccccccccccccccccccccccccc", "A", 1),
            meta("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "cccccccccccccccccccccccccccccccc", "A cont", 2),
            meta("dddddddddddddddddddddddddddddddd", "dddddddddddddddddddddddddddddddd", "B", 3),
            // Legacy task with empty conversation id groups by its own id.
            meta("eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", "", "legacy", 4),
        ];
        let result = plan_conversation_delete(
            &metas,
            &["cccccccccccccccccccccccccccccccc".to_string()],
        )
        .unwrap();
        assert_eq!(result.removed_tasks.len(), 2);
        assert!(result.removed_tasks.contains(&"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".to_string()));
        assert!(result.removed_tasks.contains(&"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb".to_string()));
        assert!(result.missing.is_empty());

        let missing = plan_conversation_delete(
            &metas,
            &["00000000000000000000000000000000".to_string()],
        )
        .unwrap();
        assert_eq!(missing.removed_tasks.len(), 0);
        assert_eq!(missing.missing.len(), 1);

        // Legacy-empty conversation id must still delete exactly its task.
        let legacy = plan_conversation_delete(
            &metas,
            &["eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee".to_string()],
        )
        .unwrap();
        assert_eq!(legacy.removed_tasks, vec!["eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee".to_string()]);

        assert!(plan_conversation_delete(&metas, &["bad-id".to_string()]).is_err());
        assert!(plan_conversation_delete(&metas, &[]).is_err());
    }

    #[test]
    fn archive_delete_refuses_path_traversal() {
        let dir = tmpdir("traversal");
        std::fs::create_dir_all(&dir).unwrap();
        for name in [
            "../escape.nelarchive",
            "sub/dir/file.nelarchive",
            "..\\windows.nelarchive",
            ".hidden.nelarchive",
            "",
        ] {
            assert!(delete_archive(&dir, name).is_err(), "accepted {name:?}");
        }
        // A real file inside exports_dir deletes fine.
        let real = dir.join("real.nelarchive");
        std::fs::write(&real, b"payload").unwrap();
        delete_archive(&dir, "real.nelarchive").unwrap();
        assert!(!real.exists());
    }

    #[test]
    fn list_archives_reports_corrupt_files_instead_of_hiding() {
        let dir = tmpdir("list");
        write_sample_archive(&dir);
        std::fs::write(dir.join("broken.nelarchive"), b"garbage").unwrap();
        std::fs::write(dir.join("ignored.txt"), b"not an archive").unwrap();
        let infos = list_archives(&dir);
        assert_eq!(infos.len(), 2);
        let good = infos.iter().find(|i| i.error.is_none()).unwrap();
        assert_eq!(good.conversations, 2);
        let bad = infos.iter().find(|i| i.error.is_some()).unwrap();
        assert_eq!(bad.file, "broken.nelarchive");
    }

    #[test]
    fn group_conversations_handles_legacy_empty_ids() {
        let metas = vec![
            meta("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "", "solo", 1),
            meta("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "cccccccccccccccccccccccccccccccc", "g1", 2),
        ];
        let groups = group_conversations(&metas);
        assert_eq!(groups.len(), 2);
        assert!(groups.contains_key("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
        assert!(groups.contains_key("cccccccccccccccccccccccccccccccc"));
    }

    #[test]
    fn export_rejects_invalid_conversation_ids() {
        let mut conversations = sample_conversations();
        conversations[0].conversation_id = "../escape".into();
        assert!(build_archive_members(&conversations, None, None, "1.0.0", 5_000, &[]).is_err());
    }

    #[test]
    fn default_export_name_is_utc_and_stable() {
        // 2026-12-20T00:00:00Z = 1797724800000 ms.
        let name = default_export_name(1_797_724_800_000);
        assert_eq!(name, "neelima-export-20261220-000000.nelarchive");
        let name2 = default_export_name(1_797_724_800_000 + 3_661_000);
        assert_eq!(name2, "neelima-export-20261220-010101.nelarchive");
    }

    #[test]
    fn duplicate_import_plans_fresh_ids_twice() {
        let dir = tmpdir("duplicate");
        let archive_path = write_sample_archive(&dir);
        let validated = validate_archive(&archive_path).unwrap();
        let mut counter = 0u64;
        let mut seq = 0u64;
        let plan1 = plan_import(
            &validated,
            &["dddddddddddddddddddddddddddddddd".to_string()],
            &mut || {
                counter += 1;
                format!("{counter:032x}")
            },
            &mut || "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa01".to_string(),
            &mut || {
                seq += 1;
                seq
            },
            "x.nelarchive",
            1,
        )
        .unwrap();
        let plan2 = plan_import(
            &validated,
            &["dddddddddddddddddddddddddddddddd".to_string()],
            &mut || {
                counter += 1;
                format!("{counter:032x}")
            },
            &mut || "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa02".to_string(),
            &mut || {
                seq += 1;
                seq
            },
            "x.nelarchive",
            1,
        )
        .unwrap();
        assert_ne!(
            plan1.summary.conversations[0].new_conversation_id,
            plan2.summary.conversations[0].new_conversation_id
        );
        assert_ne!(plan1.tasks[0].id, plan2.tasks[0].id);
        // Entry ids stay unique across both imports.
        let ids: Vec<u64> = plan1
            .tasks
            .iter()
            .chain(plan2.tasks.iter())
            .flat_map(|t| t.entries.iter().map(|e| e.id))
            .collect();
        let unique: std::collections::HashSet<u64> = ids.iter().copied().collect();
        assert_eq!(unique.len(), ids.len());
    }

    #[test]
    fn preview_marks_tasks_already_present_locally() {
        let dir = tmpdir("present");
        let archive_path = write_sample_archive(&dir);
        let validated = validate_archive(&archive_path).unwrap();
        let preview = build_preview(&validated, &|id| {
            id == "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        });
        let conv_a = preview
            .conversations
            .iter()
            .find(|c| c.id == "cccccccccccccccccccccccccccccccc")
            .unwrap();
        assert_eq!(conv_a.already_present_tasks, 1);
        let conv_b = preview
            .conversations
            .iter()
            .find(|c| c.id == "dddddddddddddddddddddddddddddddd")
            .unwrap();
        assert_eq!(conv_b.already_present_tasks, 0);
    }

    #[test]
    fn missing_conversation_file_produces_warning_not_panic() {
        let dir = tmpdir("missing");
        let mut members = build_archive_members(
            &sample_conversations(),
            None,
            None,
            "1.0.0",
            5_000,
            &[],
        )
        .unwrap();
        // Drop the second conversation file and its checksum, keep the manifest
        // conversation list (which still references it).
        members.retain(|(name, _)| name != "conversations/dddddddddddddddddddddddddddddddd.json");
        let manifest_index = members
            .iter()
            .position(|(name, _)| name == MANIFEST_NAME)
            .unwrap();
        let mut manifest: ArchiveManifest =
            serde_json::from_slice(&members[manifest_index].1).unwrap();
        manifest.checksums.remove("conversations/dddddddddddddddddddddddddddddddd.json");
        members[manifest_index].1 = serde_json::to_vec_pretty(&manifest).unwrap();
        let sha = sha256_hex(&members[manifest_index].1);
        let sha_index = members
            .iter()
            .position(|(name, _)| name == MANIFEST_SHA_NAME)
            .unwrap();
        members[sha_index].1 = format!("{sha}\n").into_bytes();
        let path = dir.join("missing.nelarchive");
        write_archive_members(&members, &path).unwrap();
        let validated = validate_archive(&path).unwrap();
        assert_eq!(validated.warnings.len(), 1);
        assert!(validated.warnings[0].contains("file is missing"));
        let preview = build_preview(&validated, &|_| false);
        assert_eq!(preview.warnings.len(), 1);
    }

    #[test]
    fn wipe_plan_collects_every_task() {
        let metas = vec![
            meta("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "cccccccccccccccccccccccccccccccc", "A", 1),
            meta("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "cccccccccccccccccccccccccccccccc", "A cont", 2),
        ];
        let plan = plan_wipe(&metas);
        assert_eq!(plan.len(), 2);
    }

    #[test]
    fn deletion_history_round_trips_newest_first_and_skips_corrupt_lines() {
        let dir = tmpdir("deletions");
        let record = |ts: u64, scope: &str| DeletionRecord {
            ts_ms: ts,
            scope: scope.to_string(),
            provider: None,
            targets: vec!["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".to_string()],
            removed: 1,
            failed: 0,
            errors: Vec::new(),
        };
        append_deletion_record(&dir, &record(1, DELETION_SCOPE_LOCAL)).unwrap();
        append_deletion_record(&dir, &record(2, DELETION_SCOPE_EVERYWHERE)).unwrap();
        // A torn final line (crash mid-write) must not hide the history.
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(dir.join(DELETIONS_FILE))
            .unwrap();
        std::io::Write::write_all(&mut file, b"{\"ts_ms\":3,\"scope\"").unwrap();
        drop(file);
        let history = read_deletion_history(&dir);
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].ts_ms, 2, "newest first");
        assert_eq!(history[0].scope, DELETION_SCOPE_EVERYWHERE);
        assert_eq!(history[1].scope, DELETION_SCOPE_LOCAL);
        assert!(append_deletion_record(&dir, &record(4, "not-a-scope")).is_err());
    }

    #[test]
    fn cloud_export_index_supports_lookup_and_removal() {
        let dir = tmpdir("cloud-index");
        let mut index: CloudExportIndex = vec![
            CloudExportIndexEntry {
                provider: "gdrive".into(),
                file_id: "file-1".into(),
                name: "a.nelarchive".into(),
                conversation_ids: vec!["cccccccccccccccccccccccccccccccc".to_string()],
                shared: true,
                uploaded_at_ms: 1,
            },
            CloudExportIndexEntry {
                provider: "dropbox".into(),
                file_id: "file-2".into(),
                name: "b.nelarchive".into(),
                conversation_ids: vec!["dddddddddddddddddddddddddddddddd".to_string()],
                shared: false,
                uploaded_at_ms: 2,
            },
        ];
        save_cloud_export_index(&dir, &index).unwrap();
        let loaded = load_cloud_export_index(&dir);
        assert_eq!(loaded.len(), 2);
        let hits = index_entries_for_conversations(&loaded, &["cccccccccccccccccccccccccccccccc".to_string()]);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].file_id, "file-1");
        assert!(index_entries_for_conversations(&loaded, &[]).is_empty());
        let removed = remove_index_entries(&mut index, "gdrive", &["file-1".to_string()]);
        assert_eq!(removed, 1);
        assert_eq!(remove_index_entries(&mut index, "gdrive", &["file-1".to_string()]), 0);
        save_cloud_export_index(&dir, &index).unwrap();
        assert_eq!(load_cloud_export_index(&dir).len(), 1);
        // A corrupt index behaves as empty instead of failing every command.
        std::fs::write(dir.join(CLOUD_EXPORT_INDEX_FILE), b"{not json").unwrap();
        assert!(load_cloud_export_index(&dir).is_empty());
    }

    #[test]
    fn attachment_store_names_and_caps_validate() {
        let task = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        assert_eq!(
            attachment_store_file(task, "DEADBEEF00", ".PNG").unwrap(),
            format!("{task}/deadbeef00.png")
        );
        assert!(attachment_store_file("short", "deadbeef", "png").is_err());
        assert!(attachment_store_file(task, "", "png").is_err());
        assert!(attachment_store_file(task, "not hex!", "png").is_err());
        assert!(attachment_store_file(task, "deadbeef", "../etc").is_err());
        assert!(attachment_store_file(task, "deadbeef", "p/ng").is_err());
        assert!(validate_attachment_store(0, 0).is_err());
        assert!(validate_attachment_store(MAX_ATTACHMENT_FILE_BYTES + 1, 0).is_err());
        assert!(validate_attachment_store(100, MAX_ATTACHMENT_TOTAL_BYTES).is_err());
        assert!(validate_attachment_store(100, 0).is_ok());
    }

    #[test]
    fn attachments_travel_through_the_archive_and_rekey_on_import() {
        let dir = tmpdir("attachments");
        let task = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let attachments = vec![ArchivedAttachment {
            store_file: format!("{task}/cafe1234.png"),
            original_task_id: task.to_string(),
            name: "diagram.png".into(),
            mime: "image/png".into(),
            bytes: vec![1, 2, 3, 4],
        }];
        let members = build_archive_members(
            &sample_conversations(),
            None,
            None,
            "1.0.0",
            5_000,
            &attachments,
        )
        .unwrap();
        let member_name = format!("{ATTACHMENT_ARCHIVE_DIR}/{task}/cafe1234.png");
        assert!(members.iter().any(|(name, _)| name == &member_name));
        let manifest_index = members
            .iter()
            .position(|(name, _)| name == MANIFEST_NAME)
            .unwrap();
        let manifest: ArchiveManifest =
            serde_json::from_slice(&members[manifest_index].1).unwrap();
        assert_eq!(manifest.counts.attachments, 1);
        assert!(manifest.checksums.contains_key(&member_name));

        let path = dir.join("with-attachments.nelarchive");
        write_archive_members(&members, &path).unwrap();
        let validated = validate_archive(&path).unwrap();
        assert_eq!(validated.attachments.len(), 1);

        let mut counter = 0u64;
        let mut archive_counter = 9_000u64;
        let plan = plan_import(
            &validated,
            &["cccccccccccccccccccccccccccccccc".to_string()],
            &mut || {
                counter += 1;
                format!("{:032x}", counter)
            },
            &mut || {
                archive_counter += 1;
                format!("{:032x}", archive_counter)
            },
            &mut || 1,
            "sample.nelarchive",
            7_000,
        )
        .unwrap();
        assert_eq!(plan.summary.attachments.len(), 1, "attachment re-keys to the fresh task id");
        let restored = &plan.summary.attachments[0];
        assert_eq!(restored.original_task_id, task);
        assert_ne!(restored.new_task_id, task);
        assert_eq!(restored.archive_member, member_name);
        assert_eq!(restored.mime, "image/png");
        assert_eq!(restored.bytes_len, 4);
        // An attachment whose task id fails validation is never loaded.
        let bogus = vec![ArchivedAttachment {
            store_file: "zzzz/evil.png".into(),
            original_task_id: "zzzz".into(),
            name: "evil.png".into(),
            mime: "image/png".into(),
            bytes: vec![9],
        }];
        assert!(
            attachment_member_parts(&format!("{ATTACHMENT_ARCHIVE_DIR}/{}", bogus[0].store_file))
                .is_none()
        );
    }
}
