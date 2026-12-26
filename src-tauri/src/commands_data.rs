//! Data Controls + cloud command glue. Every command is `ui`-webview gated
//! (`guard`) and must be registered in BOTH `lib.rs` `generate_handler` and
//! `permissions/app.toml` (`tests/acl_coverage.rs` enforces this).
//!
//! All the actual rules live in `datacontrols.rs` / `cloud.rs`; this file is
//! plumbing: dialogs, paths, store persistence, provider dispatch.

use std::path::PathBuf;
use std::sync::Arc;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State, Webview};

use crate::cloud::{self, CloudToken, ProviderId};
use crate::datacontrols::{
    self, ArchivePreview, ArchivedAttachment, AttachmentRecord, CloudExportIndexEntry,
    ConversationDeleteResult, DeletionRecord, ExportResult,
};
use crate::agent::ActiveAgent;
use crate::history::HistoryStore;
use crate::ui::guard;

// ---------------------------------------------------------------------------
// Shared paths
// ---------------------------------------------------------------------------

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| e.to_string())
}

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map_err(|e| e.to_string())
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map_err(|e| e.to_string())
}

pub fn exports_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = data_dir(app)?.join("exports");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn app_version(app: &AppHandle) -> String {
    app.package_info().version.to_string()
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Open a URL in the system browser. Only the URL this process constructed
/// (provider authorize / verification pages) is ever passed here.
fn open_in_browser(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        crate::procspawn::hidden_std("rundll32")
            .arg("url.dll,FileProtocolHandler")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        crate::procspawn::hidden_std("open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        crate::procspawn::hidden_std("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn validate_oauth_client_id(value: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if !(8..=200).contains(&trimmed.len()) {
        return Err("the client ID must be 8–200 characters".into());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err("the client ID may only contain letters, digits, '-', '_' and '.'".into());
    }
    Ok(trimmed.to_string())
}

#[derive(Debug, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ImportSource {
    Path { path: String },
    Url { url: String },
}

async fn resolve_source(
    app: &AppHandle,
    source: &ImportSource,
) -> Result<PathBuf, String> {
    match source {
        ImportSource::Path { path } => Ok(PathBuf::from(path)),
        ImportSource::Url { url } => {
            // Resolve a share link into a local file first. The download
            // itself is SSRF-guarded inside `cloud`.
            let detected = cloud::detect_share_link(url)?;
            let download_dir = cache_dir(app)?.join("datacontrols-imports");
            std::fs::create_dir_all(&download_dir).map_err(|e| e.to_string())?;
            let destination =
                download_dir.join(format!("import-{}.nelarchive", uuid::Uuid::new_v4().simple()));
            let (_name, _bytes) = match &detected {
                cloud::DetectedLink::Supported { provider, .. } => match provider {
                    ProviderId::GoogleDrive => {
                        cloud::download_public_link(&detected, &destination).await?
                    }
                    ProviderId::Dropbox => {
                        cloud::download_share_url(url, *provider, &destination).await?
                    }
                    ProviderId::OneDrive => {
                        cloud::download_share_url(url, *provider, &destination).await?
                    }
                },
                cloud::DetectedLink::Limited { provider, reason } => {
                    return Err(format!(
                        "{} cannot be imported automatically: {}",
                        provider, reason
                    ));
                }
                cloud::DetectedLink::Unsupported => {
                    return Err(
                        "this link is not a recognized Google Drive, Dropbox or OneDrive share link"
                            .into(),
                    );
                }
            };
            Ok(destination)
        }
    }
}

// ---------------------------------------------------------------------------
// Data Controls: overview / dialogs
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn ui_data_overview(
    webview: Webview,
    app: AppHandle,
    history: State<'_, Arc<HistoryStore>>,
) -> Result<Value, String> {
    guard(&webview)?;
    let metas = history.list_tasks(100_000);
    let groups = datacontrols::group_conversations(&metas);
    let mut messages = 0u64;
    for meta in &metas {
        if let Ok(entries) = history.read_transcript(&meta.id, usize::MAX) {
            messages += entries.len() as u64;
        }
    }
    let archives = datacontrols::list_archives(&exports_dir(&app)?);
    let imports = metas.iter().filter(|m| m.import.is_some()).count();
    Ok(json!({
        "tasks": metas.len(),
        "conversations": groups.len(),
        "messages": messages,
        "imported_tasks": imports,
        "archives": archives.len(),
        "exports_dir": exports_dir(&app)?.display().to_string(),
    }))
}

/// Shared save-dialog helper: picks a destination path and guarantees the
/// archive extension. Localization Phase 7 generalizes it (pack exports use
/// the same dialog with a different filter); the .nelarchive command keeps
/// its behaviour byte-for-byte.
pub(crate) fn save_path_filtered(
    app: &AppHandle,
    description: &str,
    extensions: &[&str],
    default_name: &str,
    forced_extension: &str,
) -> Option<String> {
    #[cfg(test)]
    {
        let _ = (app, description, extensions, default_name);
        return None;
    }
    #[cfg(not(test))]
    {
        use tauri_plugin_dialog::DialogExt;
        let forced_extension = forced_extension.to_string();
        let (tx, rx) = std::sync::mpsc::channel();
        app.dialog()
            .file()
            .add_filter(description, extensions)
            .set_file_name(default_name)
            .save_file(move |path| {
                let _ = tx.send(path.as_ref().and_then(|p| p.as_path()).map(|p| {
                    let mut text = p.to_string_lossy().into_owned();
                    let suffix = format!(".{forced_extension}");
                    if !text.ends_with(&suffix) {
                        text.push_str(&suffix);
                    }
                    text
                }));
            });
        match rx.recv_timeout(std::time::Duration::from_secs(120)) {
            Ok(path) => path,
            Err(_) => None,
        }
    }
}

#[tauri::command]
pub fn ui_data_pick_save_path(
    webview: Webview,
    app: AppHandle,
    default_name: String,
) -> Result<Option<String>, String> {
    guard(&webview)?;
    Ok(save_path_filtered(&app, "Neelima conversation archive", &["nelarchive"], &default_name, "nelarchive"))
}

#[tauri::command]
pub fn ui_data_pick_open_path(webview: Webview, app: AppHandle) -> Result<Option<String>, String> {
    guard(&webview)?;
    #[cfg(test)]
    {
        let _ = &app;
        return Ok(None);
    }
    #[cfg(not(test))]
    {
        use tauri_plugin_dialog::DialogExt;
        let (tx, rx) = std::sync::mpsc::channel();
        app.dialog()
            .file()
            .add_filter("Neelima conversation archive", &["nelarchive", "zip"])
            .pick_file(move |path| {
                let _ = tx.send(path.as_ref().and_then(|p| p.as_path()).map(|p| p.to_string_lossy().into_owned()));
            });
        match rx.recv_timeout(std::time::Duration::from_secs(120)) {
            Ok(path) => Ok(path),
            Err(_) => Ok(None),
        }
    }
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn ui_data_export(
    webview: Webview,
    app: AppHandle,
    history: State<'_, Arc<HistoryStore>>,
    conversation_ids: Vec<String>,
    all_conversations: bool,
    study_json: Option<String>,
    destination: Option<String>,
) -> Result<ExportResult, String> {
    guard(&webview)?;
    let metas = history.list_tasks(100_000);
    let groups = datacontrols::group_conversations(&metas);

    let selected: Vec<String> = if all_conversations {
        groups.keys().cloned().collect()
    } else {
        if conversation_ids.is_empty() {
            return Err("no conversations were selected".into());
        }
        for id in &conversation_ids {
            if !groups.contains_key(id) {
                return Err(format!("conversation '{id}' does not exist"));
            }
        }
        conversation_ids.clone()
    };

    const MAX_STUDY_JSON: usize = 8 * 1024 * 1024;
    let study = study_json.filter(|s| s.len() <= MAX_STUDY_JSON);

    let mut conversations = Vec::new();
    for id in &selected {
        let tasks = match groups.get(id) {
            Some(tasks) => tasks.clone(),
            None => continue,
        };
        let mut entries = Vec::new();
        for meta in &tasks {
            let transcript =
                history.read_transcript(&meta.id, usize::MAX).map_err(|e| {
                    format!("could not read the transcript of task '{}': {e}", meta.id)
                })?;
            entries.push(transcript);
        }
        conversations.push(datacontrols::ConversationData {
            conversation_id: id.clone(),
            tasks,
            entries,
        });
    }

    let study_summary = study.as_ref().and_then(|payload| {
        let value = serde_json::from_slice::<serde_json::Value>(payload.as_bytes()).ok()?;
        let conversations = value.get("conversations")?.as_array()?;
        Some(datacontrols::StudySummary {
            conversations: conversations.len() as u32,
            messages: conversations
                .iter()
                .filter_map(|c| c.get("messages").and_then(|m| m.as_array()))
                .map(|m| m.len() as u32)
                .sum(),
        })
    });

    let created = now_ms();
    // Persisted attachments of the selected conversations ride in the export
    // (v1.2.0): bytes come from the live attachment store, keyed by task id.
    let data_dir = data_dir(&app)?;
    let attachment_index = datacontrols::load_attachment_index(&data_dir);
    let selected_tasks: Vec<String> = selected
        .iter()
        .filter_map(|id| groups.get(id))
        .flatten()
        .map(|meta| meta.id.clone())
        .collect();
    let store_root = data_dir.join(datacontrols::ATTACHMENT_STORE_DIR);
    let mut attachments = Vec::new();
    for record in &attachment_index {
        if !selected_tasks.contains(&record.task_id) {
            continue;
        }
        let Ok(resolved) = store_root.join(&record.file).canonicalize() else {
            continue;
        };
        let Ok(store_canon) = store_root.canonicalize() else {
            break;
        };
        if !resolved.starts_with(&store_canon) {
            continue;
        }
        let Ok(bytes) = std::fs::read(&resolved) else {
            continue;
        };
        let extension = record.file.rsplit('.').next().unwrap_or("bin").to_string();
        let Ok(store_file) = datacontrols::attachment_store_file(&record.task_id, &sha256_hex(&bytes), &extension)
        else {
            continue;
        };
        attachments.push(ArchivedAttachment {
            store_file,
            original_task_id: record.task_id.clone(),
            name: record.name.clone(),
            mime: record.mime.clone(),
            bytes,
        });
    }
    let members = datacontrols::build_archive_members(
        &conversations,
        study.as_deref(),
        study_summary,
        &app_version(&app),
        created,
        &attachments,
    )?;
    let destination = match destination {
        Some(path) => {
            let mut path = PathBuf::from(path);
            if path.extension().and_then(|e| e.to_str()) != Some("nelarchive") {
                path.set_extension("nelarchive");
            }
            path
        }
        None => exports_dir(&app)?.join(datacontrols::default_export_name(created)),
    };
    datacontrols::write_archive_members(&members, &destination)?;
    let bytes = std::fs::metadata(&destination).map(|m| m.len()).unwrap_or(0);
    let sha256 = datacontrols::file_sha256(&destination)?;
    Ok(ExportResult {
        path: destination.display().to_string(),
        bytes,
        sha256,
        conversations: conversations.len() as u32,
        tasks: selected
            .iter()
            .filter_map(|id| groups.get(id))
            .map(|tasks| tasks.len() as u32)
            .sum(),
        messages: members
            .iter()
            .find(|(name, _)| name == datacontrols::MANIFEST_NAME)
            .and_then(|(_, bytes)| serde_json::from_slice::<datacontrols::ArchiveManifest>(bytes).ok())
            .map(|manifest| manifest.counts.messages)
            .unwrap_or(0),
        study_included: study.is_some(),
    })
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn ui_data_import_preview(
    webview: Webview,
    app: AppHandle,
    history: State<'_, Arc<HistoryStore>>,
    source: ImportSource,
) -> Result<ArchivePreview, String> {
    guard(&webview)?;
    let path = resolve_source(&app, &source).await?;
    let validated = datacontrols::validate_archive(&path)?;
    let present: std::collections::HashSet<String> = history
        .list_tasks(100_000)
        .iter()
        .map(|m| m.id.clone())
        .collect();
    Ok(datacontrols::build_preview(&validated, &|id| present.contains(id)))
}

#[tauri::command]
pub async fn ui_data_import_commit(
    webview: Webview,
    app: AppHandle,
    history: State<'_, Arc<HistoryStore>>,
    path: String,
    conversation_ids: Vec<String>,
) -> Result<Value, String> {
    guard(&webview)?;
    let archive_path = PathBuf::from(&path);
    let validated = datacontrols::validate_archive(&archive_path)?;
    let file_name = archive_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let mut new_task_id = || uuid::Uuid::new_v4().simple().to_string();
    let mut new_conversation_id = || uuid::Uuid::new_v4().simple().to_string();
    let plan = datacontrols::plan_import(
        &validated,
        &conversation_ids,
        &mut new_task_id,
        &mut new_conversation_id,
        &mut || history.next_entry_id(),
        &file_name,
        now_ms(),
    )?;

    let mut persisted: Vec<(String, u32)> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    let mut completed = 0usize;
    for task in &plan.tasks {
        let result = (|| -> Result<(), String> {
            history.create_task_in_conversation_with_identity(
                &task.id,
                &task.conversation_id,
                &task.meta.title,
                &task.meta.workspace,
                &task.meta.provider,
                task.meta.workspace_identity.as_deref(),
            )?;
            for entry in &task.entries {
                history.append(&task.id, entry)?;
            }
            // Rewrite meta with the imported (terminal) status + provenance.
            let meta_path = history.task_dir(&task.id).join("meta.json");
            std::fs::write(
                &meta_path,
                serde_json::to_vec_pretty(&task.meta).map_err(|e| e.to_string())?,
            )
            .map_err(|e| e.to_string())?;
            Ok(())
        })();
        match result {
            Ok(()) => {
                completed += 1;
                persisted.push((task.id.clone(), task.entries.len() as u32));
            }
            Err(error) => errors.push(format!("task {}: {error}", task.id)),
        }
    }

    let study = plan.summary.study.clone();
    // Restore persisted attachments (v1.2.0) into the live store, re-keyed
    // to the fresh task ids by the planner.
    let mut attachments_restored = 0usize;
    if !plan.summary.attachments.is_empty() {
        let data_dir = data_dir(&app)?;
        let mut index = datacontrols::load_attachment_index(&data_dir);
        let store_root = data_dir.join(datacontrols::ATTACHMENT_STORE_DIR);
        std::fs::create_dir_all(&store_root).map_err(|e| e.to_string())?;
        for planned in &plan.summary.attachments {
            let Some(bytes) = validated.attachments.get(&planned.archive_member) else {
                errors.push(format!(
                    "attachment '{}' is missing from the archive",
                    planned.archive_member
                ));
                continue;
            };
            let extension = planned
                .archive_member
                .rsplit('.')
                .next()
                .unwrap_or("bin")
                .to_string();
            let store_file =
                match datacontrols::attachment_store_file(&planned.new_task_id, &sha256_hex(bytes), &extension)
                {
                    Ok(file) => file,
                    Err(error) => {
                        errors.push(format!("attachment '{}': {error}", planned.name));
                        continue;
                    }
                };
            let target = store_root.join(&store_file);
            if let Some(parent) = target.parent() {
                if std::fs::create_dir_all(parent).is_err() {
                    errors.push(format!("attachment '{}': could not create its folder", planned.name));
                    continue;
                }
            }
            if std::fs::write(&target, bytes).is_err() {
                errors.push(format!("attachment '{}': could not be written", planned.name));
                continue;
            }
            if !index.iter().any(|record| record.task_id == planned.new_task_id && record.file == store_file) {
                index.push(AttachmentRecord {
                    task_id: planned.new_task_id.clone(),
                    file: store_file,
                    name: planned.name.clone(),
                    mime: planned.mime.clone(),
                    bytes: bytes.len() as u64,
                    ts_ms: now_ms(),
                });
            }
            attachments_restored += 1;
        }
        let _ = datacontrols::save_attachment_index(&data_dir, &index);
    }
    Ok(json!({
        "conversations": plan.summary.conversations,
        "tasks_planned": plan.summary.tasks,
        "tasks_completed": completed,
        "messages": plan.summary.messages,
        "imported_task_ids": persisted.iter().map(|(id, _)| id).collect::<Vec<_>>(),
        "skipped": plan.summary.skipped,
        "attachments_restored": attachments_restored,
        "errors": errors,
        "study": study,
    }))
}

// ---------------------------------------------------------------------------
// Archives (local export management)
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn ui_data_archives_list(webview: Webview, app: AppHandle) -> Result<Vec<Value>, String> {
    guard(&webview)?;
    let dir = exports_dir(&app)?;
    let infos = datacontrols::list_archives(&dir);
    Ok(infos
        .iter()
        .map(|info| {
            json!({
                "file": info.file,
                "bytes": info.bytes,
                "modified_ms": info.modified_ms,
                "conversations": info.conversations,
                "tasks": info.tasks,
                "messages": info.messages,
                "created_at_ms": info.created_at_ms,
                "app_version": info.app_version,
                "sha256": info.sha256,
                "error": info.error,
                "path": dir.join(&info.file).display().to_string(),
            })
        })
        .collect())
}

#[tauri::command]
pub fn ui_data_archive_delete(webview: Webview, app: AppHandle, file: String) -> Result<(), String> {
    guard(&webview)?;
    let dir = exports_dir(&app)?;
    datacontrols::delete_archive(&dir, &file)
}

#[tauri::command]
pub fn ui_data_archive_reveal(webview: Webview, app: AppHandle, file: String) -> Result<(), String> {
    guard(&webview)?;
    let dir = exports_dir(&app)?;
    let path = dir.join(&file);
    if !path.is_file() {
        return Err("archive not found".into());
    }
    if path.canonicalize().map(|c| c.parent().map(|p| p.to_path_buf())).ok().flatten()
        != dir.canonicalize().ok()
    {
        return Err("archive must live in the Neelima exports folder".into());
    }
    #[cfg(windows)]
    {
        crate::procspawn::hidden_std("explorer")
            .arg(format!("/select,{}", path.display()))
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        crate::procspawn::hidden_std("open")
            .arg("-R")
            .arg(path.display().to_string())
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        crate::procspawn::hidden_std("xdg-open")
            .arg(dir.display().to_string())
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Deletion
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn ui_data_delete_conversations(
    webview: Webview,
    app: AppHandle,
    history: State<'_, Arc<HistoryStore>>,
    active: State<'_, ActiveAgent>,
    conversation_ids: Vec<String>,
    scope: Option<String>,
) -> Result<Value, String> {
    guard(&webview)?;
    let scope = scope.unwrap_or_else(|| datacontrols::DELETION_SCOPE_LOCAL.to_string());
    let cloud_scoped = scope == datacontrols::DELETION_SCOPE_CLOUD
        || scope == datacontrols::DELETION_SCOPE_EVERYWHERE;
    if !datacontrols::valid_deletion_scope(&scope) || (!cloud_scoped && scope != datacontrols::DELETION_SCOPE_LOCAL) {
        return Err("delete scope must be local, cloud or everywhere".into());
    }
    if conversation_ids.is_empty() {
        return Err("no conversations were selected".into());
    }
    let data_dir = data_dir(&app)?;
    let metas = history.list_tasks(100_000);
    let mut result = datacontrols::plan_conversation_delete(&metas, &conversation_ids)?;

    // BUG-0014: any scope that touches local history must refuse while the
    // running agent is one of the planned targets — its next transcript append
    // would recreate the deleted directory as an orphan (a bare
    // transcript.jsonl invisible to listings). Cloud-only scope deletes remote
    // copies and never touches local state, so it stays allowed.
    if scope != datacontrols::DELETION_SCOPE_CLOUD {
        let targets: Vec<&str> = result.removed_tasks.iter().map(String::as_str).collect();
        if let Some(message) = crate::agent::deletion_blocked(
            &active,
            &targets,
            "stop the active task before deleting these conversations",
        ) {
            return Err(message);
        }
    }

    // Cloud copies: the export index maps archives -> conversations, so the
    // "cloud" and "everywhere" scopes can find every provider copy. Results
    // are reported per archive, matching the partial-failure contract.
    let mut cloud_attempted = 0u32;
    let mut cloud_deleted = 0u32;
    let mut cloud_failed = 0u32;
    let mut cloud_errors: Vec<String> = Vec::new();
    let mut cloud_removed: Vec<(String, Vec<String>)> = Vec::new();
    if cloud_scoped {
        let index = datacontrols::load_cloud_export_index(&data_dir);
        let entries = datacontrols::index_entries_for_conversations(&index, &conversation_ids);
        for entry in &entries {
            let Some(provider) = ProviderId::parse(&entry.provider) else {
                cloud_errors.push(format!("{}: unknown provider", entry.name));
                continue;
            };
            cloud_attempted += 1;
            match cloud_delete_helper(&app, provider, &entry.file_id).await {
                Ok(()) => {
                    cloud_deleted += 1;
                    match cloud_removed.iter_mut().find(|(p, _)| p == &entry.provider) {
                        Some((_, ids)) => ids.push(entry.file_id.clone()),
                        None => cloud_removed.push((entry.provider.clone(), vec![entry.file_id.clone()])),
                    }
                }
                Err(error) => {
                    cloud_failed += 1;
                    cloud_errors.push(format!("{}: {error}", entry.name));
                }
            }
        }
        if !cloud_removed.is_empty() {
            let mut index = datacontrols::load_cloud_export_index(&data_dir);
            let mut removed_any = false;
            for (provider, file_ids) in &cloud_removed {
                if datacontrols::remove_index_entries(&mut index, provider, file_ids) > 0 {
                    removed_any = true;
                }
            }
            if removed_any {
                let _ = datacontrols::save_cloud_export_index(&data_dir, &index);
            }
        }
    }

    let mut removed_tasks = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    if scope != datacontrols::DELETION_SCOPE_CLOUD {
        for id in &result.removed_tasks {
            if let Err(error) = history.delete_task(id) {
                errors.push(format!("task {id}: {error}"));
            }
        }
        // Only the tasks that were actually removed remain in the list.
        removed_tasks = result
            .removed_tasks
            .iter()
            .filter(|id| !errors.iter().any(|e| e.starts_with(&format!("task {id}:"))))
            .cloned()
            .collect();
    }

    let record = DeletionRecord {
        ts_ms: now_ms(),
        scope: scope.clone(),
        provider: None,
        targets: conversation_ids.clone(),
        removed: removed_tasks.len() as u32 + cloud_deleted,
        failed: errors.len() as u32 + cloud_failed,
        errors: errors.iter().chain(cloud_errors.iter()).cloned().collect(),
    }
    .capped();
    // The history is evidence, not a gate: a failing record append must not
    // undo or hide a completed deletion.
    let history_error = datacontrols::append_deletion_record(&data_dir, &record).err();

    Ok(json!({
        "removed_tasks": removed_tasks,
        "missing": result.missing,
        "errors": errors,
        "scope": scope,
        "cloud": {
            "attempted": cloud_attempted,
            "deleted": cloud_deleted,
            "failed": cloud_failed,
            "errors": cloud_errors,
        },
        "history_recorded": history_error.is_none(),
    }))
}

#[tauri::command]
pub fn ui_data_wipe_conversations(
    webview: Webview,
    app: AppHandle,
    history: State<'_, Arc<HistoryStore>>,
    active: State<'_, ActiveAgent>,
    confirm: String,
) -> Result<Value, String> {
    guard(&webview)?;
    if confirm != datacontrols::WIPE_CONFIRM_PHRASE {
        return Err("type DELETE ALL exactly to wipe every conversation".into());
    }
    // BUG-0014: the wipe targets every task record, so any running agent makes
    // the whole operation unsafe — its appends and finalize would recreate the
    // wiped records. Refuse up front, before anything is removed.
    if active.active_task_id().is_some() {
        return Err("stop the active task before wiping conversations".into());
    }
    let metas = history.list_tasks(100_000);
    let plan = datacontrols::plan_wipe(&metas);
    let mut removed = Vec::new();
    let mut errors = Vec::new();
    for id in &plan {
        match history.delete_task(id) {
            Ok(()) => removed.push(id.clone()),
            Err(error) => errors.push(format!("task {id}: {error}")),
        }
    }
    let record = DeletionRecord {
        ts_ms: now_ms(),
        scope: datacontrols::DELETION_SCOPE_WIPE.to_string(),
        provider: None,
        targets: plan.clone(),
        removed: removed.len() as u32,
        failed: errors.len() as u32,
        errors: errors.clone(),
    }
    .capped();
    if let Ok(data_dir) = data_dir(&app) {
        let _ = datacontrols::append_deletion_record(&data_dir, &record);
    }
    Ok(json!({"removed": removed, "errors": errors}))
}

#[tauri::command]
pub fn ui_data_deletion_history(
    webview: Webview,
    app: AppHandle,
) -> Result<Vec<DeletionRecord>, String> {
    guard(&webview)?;
    Ok(datacontrols::read_deletion_history(&data_dir(&app)?))
}

// ---------------------------------------------------------------------------
// Diagnostic logs: inventory + manual deletion (Data Controls → Logs)
// The automatic expiry itself lives in app_log (startup sweep + hourly
// timer); these commands only surface it and handle the explicit delete.
// ---------------------------------------------------------------------------

/// Everything the Logs card shows: which diagnostic log files exist, how big
/// they are, and the current automatic-expiry preference.
#[tauri::command]
pub fn ui_data_logs_info(
    webview: Webview,
    settings: State<'_, crate::settings::SettingsStore>,
) -> Result<Value, String> {
    guard(&webview)?;
    let inventory = crate::app_log::file_inventory()?;
    Ok(json!({
        "retention_days": settings.get().log_retention_days,
        "log_dir": inventory.log_dir,
        "active_log": inventory.active_log.map(|f| json!({
            "name": f.name,
            "bytes": f.bytes,
            "modified_ms": f.modified_ms,
        })),
        "rotated_log": inventory.rotated_log.map(|f| json!({
            "name": f.name,
            "bytes": f.bytes,
            "modified_ms": f.modified_ms,
        })),
        "reports": inventory.reports.iter().map(|f| json!({
            "name": f.name,
            "bytes": f.bytes,
            "modified_ms": f.modified_ms,
        })).collect::<Vec<Value>>(),
        "report_count": inventory.reports.len(),
        "total_bytes": inventory.total_bytes,
    }))
}

/// Manual log deletion. `file: Some(name)` deletes exactly one rotated log
/// archive or diagnostic report (the name is strictly allowlisted); `None`
/// deletes every log asset — the active log (frontend console history), the
/// rotated archive and all diagnostic reports. Conversation data, settings,
/// attachments and export archives are never touched. Every deletion is
/// recorded in the append-only deletion history.
#[tauri::command]
pub fn ui_data_logs_delete(
    webview: Webview,
    app: AppHandle,
    file: Option<String>,
) -> Result<Value, String> {
    guard(&webview)?;
    let dir = data_dir(&app)?;
    let mut removed_files: Vec<String> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    let mut bytes_freed = 0u64;
    let cleared_active_log;
    match file.as_deref().map(str::trim).filter(|name| !name.is_empty()) {
        Some(name) => {
            cleared_active_log = false;
            match crate::app_log::delete_log_file(name) {
                Ok(bytes) => {
                    bytes_freed += bytes;
                    removed_files.push(name.to_string());
                }
                Err(error) => errors.push(error),
            }
        }
        None => {
            match crate::app_log::clear_all_logs() {
                Ok(result) => {
                    cleared_active_log = result.cleared_active_log;
                    removed_files = result.removed_files;
                    bytes_freed = result.bytes_freed;
                    errors = result.errors;
                }
                Err(error) => {
                    cleared_active_log = false;
                    errors.push(error);
                }
            }
        }
    }
    let record = DeletionRecord {
        ts_ms: now_ms(),
        scope: datacontrols::DELETION_SCOPE_LOGS.to_string(),
        provider: None,
        targets: removed_files.clone(),
        removed: removed_files.len() as u32,
        failed: errors.len() as u32,
        errors: errors.clone(),
    }
    .capped();
    let history_recorded = datacontrols::append_deletion_record(&dir, &record).is_ok();
    let _ = crate::app_log::write(
        "data-controls",
        &format!(
            "log deletion: {} file(s) removed, active log cleared: {}",
            removed_files.len(),
            cleared_active_log
        ),
    );
    Ok(json!({
        "cleared_active_log": cleared_active_log,
        "removed_files": removed_files,
        "errors": errors,
        "bytes_freed": bytes_freed,
        "history_recorded": history_recorded,
    }))
}

#[tauri::command]
pub fn ui_data_cloud_exports_index(
    webview: Webview,
    app: AppHandle,
) -> Result<Vec<CloudExportIndexEntry>, String> {
    guard(&webview)?;
    Ok(datacontrols::load_cloud_export_index(&data_dir(&app)?))
}

#[tauri::command]
pub fn ui_attachment_index(
    webview: Webview,
    app: AppHandle,
) -> Result<Vec<AttachmentRecord>, String> {
    guard(&webview)?;
    Ok(datacontrols::load_attachment_index(&data_dir(&app)?))
}

/// Persist one conversation attachment (the original bytes) so it survives
/// the session and travels inside future exports. The composer already caps
/// sizes; the store re-validates them and rejects escapes.
#[tauri::command]
pub fn ui_attachment_store(
    webview: Webview,
    app: AppHandle,
    task_id: String,
    name: String,
    mime: String,
    bytes_base64: String,
) -> Result<Value, String> {
    guard(&webview)?;
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(bytes_base64.trim())
        .map_err(|_| "attachment payload is not valid base64".to_string())?;
    let data_dir = data_dir(&app)?;
    let mut index = datacontrols::load_attachment_index(&data_dir);
    let existing: u64 = index
        .iter()
        .filter(|record| record.task_id == task_id)
        .map(|record| record.bytes)
        .sum();
    datacontrols::validate_attachment_store(bytes.len() as u64, existing)?;
    let digest_hex = sha256_hex(&bytes);
    let extension = name
        .rsplit('.')
        .next()
        .filter(|ext| !ext.is_empty() && *ext != name)
        .unwrap_or("bin");
    let store_file = datacontrols::attachment_store_file(&task_id, &digest_hex, extension)?;
    let store_root = data_dir.join(datacontrols::ATTACHMENT_STORE_DIR);
    std::fs::create_dir_all(&store_root).map_err(|e| e.to_string())?;
    let store_canon = store_root.canonicalize().map_err(|e| e.to_string())?;
    let target = store_root.join(&store_file);
    let parent_canon = target
        .parent()
        .ok_or("invalid attachment path")?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if !parent_canon.starts_with(&store_canon) {
        return Err("attachment path escapes the store".into());
    }
    let deduplicated = std::fs::read(&target).is_ok();
    if !deduplicated {
        std::fs::write(&target, &bytes).map_err(|e| e.to_string())?;
    }
    if !index.iter().any(|record| record.task_id == task_id && record.file == store_file) {
        index.push(AttachmentRecord {
            task_id: task_id.clone(),
            file: store_file.clone(),
            name: name.clone(),
            mime: mime.clone(),
            bytes: bytes.len() as u64,
            ts_ms: now_ms(),
        });
        datacontrols::save_attachment_index(&data_dir, &index)?;
    }
    Ok(json!({ "file": store_file, "bytes": bytes.len(), "deduplicated": deduplicated }))
}

fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

// ---------------------------------------------------------------------------
// Cloud connections
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn ui_cloud_connections(webview: Webview, app: AppHandle) -> Result<Vec<Value>, String> {
    guard(&webview)?;
    let dir = config_dir(&app)?;
    Ok(cloud::connection_views(&dir)
        .iter()
        .map(|view| {
            json!({
                "provider": view.provider,
                "name": view.name,
                "connected": view.connected,
                "account": view.account,
                "client_id": view.client_id,
                "expires_at_ms": view.expires_at_ms,
            })
        })
        .collect())
}

#[tauri::command]
pub async fn ui_cloud_connect(
    webview: Webview,
    app: AppHandle,
    provider: String,
    client_id: String,
    client_secret: Option<String>,
) -> Result<Value, String> {
    guard(&webview)?;
    let provider = ProviderId::parse(&provider).ok_or("unknown cloud provider")?;
    let client_id = validate_oauth_client_id(&client_id)?;
    let config = config_dir(&app)?;
    if provider == ProviderId::OneDrive {
        return Err("OneDrive connects through the device-code flow: use ui_cloud_connect_onedrive".into());
    }
    let (listener, port) = cloud::bind_loopback().await?;
    let (verifier, challenge) = cloud::pkce_pair();
    let state = cloud::new_oauth_state();
    let authorize = cloud::build_authorize_url(provider, &client_id, port, &challenge, &state)?;
    open_in_browser(&authorize)?;
    let (code, returned_state) =
        cloud::read_oauth_redirect(listener, 300).await?;
    if returned_state != state {
        return Err("the sign-in callback did not match this request (state mismatch); nothing was connected".into());
    }
    let secret_ref = client_secret.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let grant =
        cloud::exchange_code_for_tokens(provider, &client_id, secret_ref, &code, &verifier, port)
            .await?;
    let token = CloudToken {
        provider: provider.as_str().to_string(),
        client_id: client_id.clone(),
        access: grant.access_token.clone(),
        refresh: grant.refresh_token.clone(),
        expires_at_ms: now_ms() + grant.expires_in.saturating_mul(1000),
        account: match provider {
            ProviderId::GoogleDrive => cloud::gdrive::account_email(&grant.access_token).await.unwrap_or_default(),
            ProviderId::Dropbox => cloud::dropbox::account_email(&grant.access_token).await.unwrap_or_default(),
            ProviderId::OneDrive => String::new(),
        },
        scopes: provider.scopes().to_string(),
    };
    if token.refresh.is_empty() && provider == ProviderId::GoogleDrive {
        return Err("Google Drive did not grant a refresh token; make sure 'access_type=offline' consent was accepted and try again".into());
    }
    cloud::store_token(&config, token.clone()).map_err(|e| e.to_string())?;
    Ok(json!({
        "connected": true,
        "provider": provider.as_str(),
        "account": token.account,
    }))
}

#[tauri::command]
pub async fn ui_cloud_connect_onedrive_start(
    webview: Webview,
    client_id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let client_id = validate_oauth_client_id(&client_id)?;
    let body = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("client_id", &client_id)
        .append_pair("scope", ProviderId::OneDrive.scopes())
        .finish();
    let (status, response) = cloud::provider_post(
        ProviderId::OneDrive.authorize_url(),
        &[("Content-Type", "application/x-www-form-urlencoded".to_string())],
        body.into_bytes(),
        60,
    )
    .await?;
    if status != 200 {
        return Err(format!("Microsoft refused the device-code request (HTTP {status})"));
    }
    let start = cloud::parse_device_code_start(&response)?;
    Ok(json!({
        "device_code": start.device_code,
        "user_code": start.user_code,
        "verification_uri": start.verification_uri,
        "expires_in": start.expires_in,
        "interval": start.interval,
        "message": start.message,
        "client_id": client_id,
    }))
}

#[tauri::command]
pub async fn ui_cloud_connect_onedrive_finish(
    webview: Webview,
    app: AppHandle,
    client_id: String,
    device_code: String,
    interval_secs: u64,
    timeout_secs: u64,
) -> Result<Value, String> {
    guard(&webview)?;
    let client_id = validate_oauth_client_id(&client_id)?;
    if device_code.is_empty() || device_code.len() > 512 || !device_code.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.') {
        return Err("invalid device code".into());
    }
    let interval = interval_secs.clamp(3, 30);
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(timeout_secs.clamp(30, 900));
    let config = config_dir(&app)?;
    loop {
        if std::time::Instant::now() > deadline {
            return Err("the device sign-in timed out; start again".into());
        }
        tokio::time::sleep(std::time::Duration::from_secs(interval)).await;
        let body = url::form_urlencoded::Serializer::new(String::new())
            .append_pair("grant_type", "urn:ietf:params:oauth:grant-type:device_code")
            .append_pair("device_code", &device_code)
            .append_pair("client_id", &client_id)
            .finish();
        let (status, response) = cloud::provider_post(
            ProviderId::OneDrive.token_url(),
            &[("Content-Type", "application/x-www-form-urlencoded".to_string())],
            body.into_bytes(),
            60,
        )
        .await?;
        let grant = cloud::parse_token_grant(&response)?;
        if !grant.access_token.is_empty() {
            let token = CloudToken {
                provider: ProviderId::OneDrive.as_str().to_string(),
                client_id: client_id.clone(),
                access: grant.access_token.clone(),
                refresh: grant.refresh_token.clone(),
                expires_at_ms: now_ms() + grant.expires_in.saturating_mul(1000),
                account: cloud::onedrive::account_email(&grant.access_token).await.unwrap_or_default(),
                scopes: ProviderId::OneDrive.scopes().to_string(),
            };
            cloud::store_token(&config, token.clone()).map_err(|e| e.to_string())?;
            return Ok(json!({"connected": true, "provider": "onedrive", "account": token.account}));
        }
        // authorization_pending → keep polling; anything else is fatal.
        if status != 400
            || (grant.error != "authorization_pending" && grant.error != "slow_down")
        {
            return Err(format!(
                "OneDrive sign-in failed: {}{}",
                grant.error,
                if grant.error_description.is_empty() {
                    String::new()
                } else {
                    format!(" — {}", grant.error_description)
                }
            ));
        }
        let _ = status;
    }
}

#[tauri::command]
pub fn ui_cloud_disconnect(webview: Webview, app: AppHandle, provider: String) -> Result<Value, String> {
    guard(&webview)?;
    let provider = ProviderId::parse(&provider).ok_or("unknown cloud provider")?;
    let removed = cloud::drop_token(&config_dir(&app)?, provider)?;
    Ok(json!({"disconnected": removed, "provider": provider.as_str()}))
}

// ---------------------------------------------------------------------------
// Cloud operations: list / upload / download / share / revoke / delete
// ---------------------------------------------------------------------------

fn cloud_token(
    app: &AppHandle,
    provider: ProviderId,
) -> impl std::future::Future<Output = Result<CloudToken, String>> {
    let config = config_dir(app);
    async move {
        cloud::ensure_fresh_token(&config?, provider).await
    }
}

#[tauri::command]
pub async fn ui_cloud_list_exports(
    webview: Webview,
    app: AppHandle,
    provider: String,
) -> Result<Vec<Value>, String> {
    guard(&webview)?;
    let provider = ProviderId::parse(&provider).ok_or("unknown cloud provider")?;
    let token = cloud_token(&app, provider).await?;
    let files = match provider {
        ProviderId::GoogleDrive => cloud::gdrive::list(&token.access).await?,
        ProviderId::Dropbox => cloud::dropbox::list(&token.access).await?,
        ProviderId::OneDrive => cloud::onedrive::list(&token.access).await?,
    };
    Ok(files
        .iter()
        .map(|file| {
            json!({
                "id": file.get("id").cloned().unwrap_or(Value::Null),
                "name": file.get("name").cloned().unwrap_or(Value::Null),
                "size": file
                    .get("size")
                    .cloned()
                    .unwrap_or(Value::Null),
                "created": file
                    .get("createdTime")
                    .or_else(|| file.get("createdDateTime"))
                    .or_else(|| file.get("client_modified"))
                    .cloned()
                    .unwrap_or(Value::Null),
                "shared": file
                    .get("shared")
                    .cloned()
                    .unwrap_or(Value::Bool(false)),
                "link": file
                    .get("webViewLink")
                    .or_else(|| file.get("webUrl"))
                    .cloned()
                    .unwrap_or(Value::Null),
                "path": file.get("path_display").cloned().unwrap_or(Value::Null),
            })
        })
        .collect())
}

#[tauri::command]
pub async fn ui_cloud_upload_export(
    webview: Webview,
    app: AppHandle,
    provider: String,
    file: String,
    with_share: bool,
) -> Result<Value, String> {
    guard(&webview)?;
    let provider = ProviderId::parse(&provider).ok_or("unknown cloud provider")?;
    let dir = exports_dir(&app)?;
    let path = dir
        .join(&file)
        .canonicalize()
        .map_err(|_| "archive not found".to_string())?;
    if path.extension().and_then(|e| e.to_str()) != Some("nelarchive") {
        return Err("only Neelima archives can be uploaded".into());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > cloud::MAX_DOWNLOAD_BYTES {
        return Err("the archive is above the upload size cap".into());
    }
    let token = cloud_token(&app, provider).await?;
    let name = file.clone();
    let uploaded = match provider {
        ProviderId::GoogleDrive => cloud::gdrive::upload(&token.access, &name, &bytes).await?,
        ProviderId::Dropbox => cloud::dropbox::upload(&token.access, &name, &bytes).await?,
        ProviderId::OneDrive => cloud::onedrive::upload(&token.access, &name, &bytes).await?,
    };
    let file_id = uploaded
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .or_else(|| {
            uploaded
                .get("path_display")
                .and_then(|v| v.as_str())
                .map(str::to_string)
        })
        .ok_or("the provider did not return a file identifier")?;
    let mut link: Option<String> = uploaded
        .get("webViewLink")
        .or_else(|| uploaded.get("webUrl"))
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let mut shared = false;
    if with_share {
        let created_link = match provider {
            ProviderId::GoogleDrive => {
                cloud::gdrive::share(&token.access, &file_id).await.ok()
            }
            ProviderId::Dropbox => cloud::dropbox::share(&token.access, &uploaded
                .get("path_display")
                .and_then(|v| v.as_str())
                .unwrap_or(&name))
                .await
                .ok(),
            ProviderId::OneDrive => {
                cloud::onedrive::share(&token.access, &file_id).await.ok()
            }
        };
        if let Some(created) = created_link {
            if !created.is_empty() {
                link = Some(created);
                shared = true;
            }
        }
    }
    // Index the upload (v1.2.0): which archive on which provider carries
    // which conversations — this is what makes delete-everywhere possible.
    // A completed upload is never failed because its index write failed.
    let conversation_ids = datacontrols::read_archive_conversation_ids(&path).unwrap_or_default();
    let index_dir = data_dir(&app)?;
    let mut index = datacontrols::load_cloud_export_index(&index_dir);
    index.retain(|entry| !(entry.provider == provider.as_str() && entry.file_id == file_id));
    index.push(CloudExportIndexEntry {
        provider: provider.as_str().to_string(),
        file_id: file_id.clone(),
        name: name.clone(),
        conversation_ids,
        shared,
        uploaded_at_ms: now_ms(),
    });
    let _ = datacontrols::save_cloud_export_index(&index_dir, &index);
    Ok(json!({
        "file_id": file_id,
        "name": name,
        "bytes": bytes.len(),
        "shared": shared,
        "link": link,
        "storage": provider.as_str(),
    }))
}

#[tauri::command]
pub async fn ui_cloud_download_export(
    webview: Webview,
    app: AppHandle,
    provider: String,
    file_id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let provider = ProviderId::parse(&provider).ok_or("unknown cloud provider")?;
    let dir = exports_dir(&app)?;
    let token = cloud_token(&app, provider).await?;
    let destination = dir.join(format!(
        "download-{}.nelarchive",
        uuid::Uuid::new_v4().simple()
    ));
    let bytes = match provider {
        ProviderId::GoogleDrive => cloud::gdrive::download(&token.access, &file_id, &destination).await?,
        ProviderId::Dropbox => cloud::dropbox::download(&token.access, &file_id, &destination).await?,
        ProviderId::OneDrive => cloud::onedrive::download(&token.access, &file_id, &destination).await?,
    };
    Ok(json!({
        "path": destination.display().to_string(),
        "bytes": bytes,
        "provider": provider.as_str(),
    }))
}

#[tauri::command]
pub async fn ui_cloud_delete_export(
    webview: Webview,
    app: AppHandle,
    provider: String,
    file_id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let provider = ProviderId::parse(&provider).ok_or("unknown cloud provider")?;
    let deleted = cloud_delete_helper(&app, provider, &file_id).await;
    let data_dir = data_dir(&app)?;
    let removed_index = match &deleted {
        Ok(()) => {
            let mut index = datacontrols::load_cloud_export_index(&data_dir);
            let removed = datacontrols::remove_index_entries(&mut index, provider.as_str(), &[file_id.clone()]);
            if removed > 0 {
                let _ = datacontrols::save_cloud_export_index(&data_dir, &index);
            }
            removed
        }
        Err(_) => 0,
    };
    let record = DeletionRecord {
        ts_ms: now_ms(),
        scope: datacontrols::DELETION_SCOPE_CLOUD_FILE.to_string(),
        provider: Some(provider.as_str().to_string()),
        targets: vec![file_id.clone()],
        removed: if deleted.is_ok() { 1 } else { 0 },
        failed: if deleted.is_ok() { 0 } else { 1 },
        errors: deleted.as_ref().err().cloned().into_iter().collect(),
    }
    .capped();
    let _ = datacontrols::append_deletion_record(&data_dir, &record);
    let _ = removed_index;
    match deleted {
        Ok(()) => Ok(json!({"deleted": true, "provider_confirmed": true})),
        Err(error) => Ok(json!({"deleted": false, "provider_confirmed": false, "error": error})),
    }
}

/// Provider-confirmed cloud archive deletion used by the cloud management
/// surface AND the delete-everywhere scope. Returns Err with the provider's
/// own error text on failure.
async fn cloud_delete_helper(app: &AppHandle, provider: ProviderId, file_id: &str) -> Result<(), String> {
    let token = cloud_token(app, provider).await?;
    match provider {
        ProviderId::GoogleDrive => cloud::gdrive::delete(&token.access, file_id).await,
        ProviderId::Dropbox => cloud::dropbox::delete(&token.access, file_id).await,
        ProviderId::OneDrive => cloud::onedrive::delete(&token.access, file_id).await,
    }
}

#[tauri::command]
pub async fn ui_cloud_revoke_share(
    webview: Webview,
    app: AppHandle,
    provider: String,
    file_id: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let provider = ProviderId::parse(&provider).ok_or("unknown cloud provider")?;
    let token = cloud_token(&app, provider).await?;
    let result = match provider {
        ProviderId::GoogleDrive => cloud::gdrive::revoke_share(&token.access, &file_id).await,
        ProviderId::Dropbox => {
            cloud::dropbox::revoke_share(&token.access, &file_id).await.map(|_| 1)
        }
        ProviderId::OneDrive => cloud::onedrive::revoke_share(&token.access, &file_id).await,
    };
    match result {
        Ok(count) => Ok(json!({"revoked": true, "permissions_removed": count})),
        Err(error) => Ok(json!({"revoked": false, "error": error})),
    }
}

#[tauri::command]
pub async fn ui_cloud_import_from_url(
    webview: Webview,
    app: AppHandle,
    url: String,
) -> Result<Value, String> {
    guard(&webview)?;
    let detected = cloud::detect_share_link(&url)?;
    let provider_name = match &detected {
        cloud::DetectedLink::Supported { provider, .. } => provider.display_name().to_string(),
        cloud::DetectedLink::Limited { provider, .. } => provider.clone(),
        cloud::DetectedLink::Unsupported => "unknown".to_string(),
    };
    let path = resolve_source(&app, &ImportSource::Url { url: url.clone() }).await?;
    let bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    Ok(json!({
        "ok": true,
        "path": path.display().to_string(),
        "provider": provider_name,
        "bytes": bytes,
    }))
}

// ---------------------------------------------------------------------------
// Link preview metadata (on-demand, user-triggered)
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn ui_link_preview(webview: Webview, url: String) -> Result<cloud::LinkMetadata, String> {
    guard(&webview)?;
    cloud::fetch_link_metadata(&url).await
}

// ---------------------------------------------------------------------------
// Provider verification pages (device-code flow)
// ---------------------------------------------------------------------------

/// Open the OneDrive device-code verification page in the system browser.
/// Only the fixed allowlist of provider sign-in hosts is accepted — this
/// command can never be used to open arbitrary content.
#[tauri::command]
pub fn ui_open_provider_page(webview: Webview, url: String) -> Result<(), String> {
    guard(&webview)?;
    const ALLOWED_HOSTS: &[&str] = &[
        "microsoft.com",
        "login.microsoftonline.com",
        "login.live.com",
        "accounts.google.com",
        "www.dropbox.com",
    ];
    let parsed = url::Url::parse(&url).map_err(|_| "invalid verification URL".to_string())?;
    if parsed.scheme() != "https" {
        return Err("verification pages must use HTTPS".into());
    }
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let allowed = ALLOWED_HOSTS
        .iter()
        .any(|known| host == *known || host.ends_with(&format!(".{known}")));
    if !allowed {
        return Err("this is not a recognized provider verification page".into());
    }
    open_in_browser(parsed.as_str())
}
