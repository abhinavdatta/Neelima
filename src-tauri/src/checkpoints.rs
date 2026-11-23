//! Git-based checkpoints. Decision (measured, see README): use the git CLI via
//! std::process instead of gitoxide — zero binary-size cost (~2-4 MB saved),
//! snapshot/restore on small worktrees runs in well under a second, and git is
//! universally installed on dev machines. Snapshots live in a bare repo at
//! <workspace>/.neelima/checkpoints.git; the user's own .git is never touched.

use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};

use crate::procspawn::hidden_std;
use crate::workspace::Workspace;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Checkpoint {
    pub id: String,
    pub ts: u64,
    pub label: String,
    /// Workspace entries this snapshot did not capture (directory-collapsed,
    /// capped). Empty for checkpoints created before exclusions were reported.
    #[serde(default)]
    pub excluded: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestorePreview {
    pub checkpoint: String,
    pub checkpoint_files: usize,
    pub tracked_files_to_remove: usize,
    /// What the chosen snapshot does not contain, so the confirmation says so.
    #[serde(default)]
    pub excluded: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoreResult {
    pub checkpoint: String,
    pub backup_checkpoint: String,
    pub restored_files: usize,
    pub removed_files: usize,
}

fn git_dir(ws: &Workspace) -> std::path::PathBuf {
    ws.root().join(".neelima").join("checkpoints.git")
}

/// Managed section of `<git-dir>/info/exclude`. The fixed rules above it are
/// append-only for backwards compatibility; this section is rewritten on every
/// snapshot because it depends on the current manifests and `.checkpointignore`.
const MANAGED_BEGIN: &str = "# >>> neelima checkpoint excludes (managed by Neelima)";
const MANAGED_END: &str = "# <<< neelima checkpoint excludes";

/// Optional user file at the workspace root; Git-ignore syntax, applied after
/// the generated defaults so it can add excludes *and* re-include them.
pub const CHECKPOINT_IGNORE_FILE: &str = ".checkpointignore";

/// Manifests are only searched this deep. See docs/CHECKPOINT-EXCLUSIONS.md.
const MANIFEST_DEPTH: usize = 3;

/// Reported exclusions are capped so a wild workspace cannot bloat the result.
///
/// Entries are directory-collapsed, so a realistic project reports a handful;
/// the cap only bites on a workspace with many separate ignored paths. It was
/// 12, which on a 16-entry fixture hid `target/` and `secrets.json` behind
/// "+4 more" — the report is the mitigation for skipping files, so it must not
/// drop the entries a user is most likely to care about.
const MAX_REPORTED_EXCLUSIONS: usize = 40;

fn is_internal_path(path: &str) -> bool {
    path == ".neelima"
        || path.starts_with(".neelima/")
        || path == ".git"
        || path.starts_with(".git/")
}

fn is_sensitive_path(path: &str) -> bool {
    path.split('/').map(str::to_ascii_lowercase).any(|name| {
        let safe_env_template = matches!(
            name.as_str(),
            ".env.example" | ".env.sample" | ".env.template"
        );
        if name == ".env" || (name.starts_with(".env.") && !safe_env_template) {
            return true;
        }
        matches!(
            name.as_str(),
            "id_rsa"
                | "id_ed25519"
                | "id_ecdsa"
                | "id_dsa"
                | "credentials"
                | "credentials.json"
                | "secrets.json"
        ) || name.starts_with("service-account") && name.ends_with(".json")
            || [".pem", ".key", ".p12", ".pfx", ".p7b", ".p7c", ".keystore"]
                .iter()
                .any(|extension| name.ends_with(extension))
    })
}

/// Serializes checkpoint operations that share one Git index, and coordinates
/// them with agent tasks.
///
/// A cold snapshot can take minutes (measured: 105 s for 13 501 files, see
/// `.tmp/diag-sync/sync-measurements.json`), so the Git work runs on the async
/// runtime's blocking pool instead of the Tauri window thread. That removes the
/// implicit mutual exclusion synchronous commands had — every sync command used
/// to run on one thread — so this gate replaces it explicitly:
///
/// * `begin` marks the subsystem busy under one mutex, so two checkpoint
///   operations can never touch the same repository at once;
/// * the same critical section asks the caller whether an agent task is active,
///   which makes "no task during a checkpoint" and "no checkpoint during a
///   task" one atomic decision (`ui_task_start` reserves through here too);
/// * the lease owns the flag and clears it on drop — after a worker panic, a
///   join failure or a dropped command future — so a failed checkpoint cannot
///   leave checkpointing stuck.
///
/// Lock order is always `busy` → caller's task lock; no path takes them the
/// other way round.
#[derive(Default)]
pub struct CheckpointGate {
    busy: std::sync::Mutex<bool>,
}

/// Returned when another checkpoint operation already holds the gate.
pub const CHECKPOINT_BUSY: &str = "a checkpoint operation is already running";

/// Returned when a task cannot start because checkpoint work holds the gate.
pub const TASK_START_BLOCKED: &str =
    "a checkpoint operation is running — wait for it to finish before starting a task";

/// Proof that the checkpoint subsystem is reserved. Dropping it frees the gate.
pub struct GateLease {
    gate: std::sync::Arc<CheckpointGate>,
}

impl Drop for GateLease {
    fn drop(&mut self) {
        *self
            .gate
            .busy
            .lock()
            .unwrap_or_else(|poison| poison.into_inner()) = false;
    }
}

impl CheckpointGate {
    /// Reserve the subsystem. `task_conflict` runs under the gate lock so the
    /// busy flag and the caller's task state are read as one decision.
    pub fn begin<F>(self: &std::sync::Arc<Self>, task_conflict: F) -> Result<GateLease, String>
    where
        F: FnOnce() -> Option<String>,
    {
        let mut busy = self
            .busy
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        if *busy {
            return Err(CHECKPOINT_BUSY.into());
        }
        if let Some(message) = task_conflict() {
            return Err(message);
        }
        *busy = true;
        Ok(GateLease {
            gate: std::sync::Arc::clone(self),
        })
    }

    /// Reserve the subsystem for a task-start transition.
    ///
    /// The caller must hold this lease until the task has been published as
    /// active, and must not drop it earlier: the interval between "no task yet"
    /// and "the checkpoint side can see the task" is exactly the window in which
    /// a checkpoint could otherwise begin. Releasing the lease is safe once the
    /// task is visible, because [`task_conflict_message`] then refuses.
    pub fn begin_task_start(self: &std::sync::Arc<Self>) -> Result<GateLease, String> {
        self.begin(|| None)
            .map_err(|_| TASK_START_BLOCKED.to_string())
    }
}

/// The task-active probe every checkpoint command passes to `CheckpointGate::begin`.
///
/// One shared function so the worker callers and task start agree on what "a task
/// is active" means. It is only ever read inside the gate's critical section, so
/// the busy flag and the task state are one decision rather than two.
pub fn task_conflict_message<T>(
    active: &std::sync::Mutex<Option<T>>,
    message: &str,
) -> Option<String> {
    active
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .is_some()
        .then(|| message.to_string())
}

/// Run blocking checkpoint work on the runtime's blocking pool.
///
/// The lease moves into the worker, so the gate stays reserved until the Git
/// work really finishes even if the command future is dropped. A panicking
/// worker surfaces as an error (never as success) and releases the lease.
pub async fn run_off_thread<T, F>(
    gate: std::sync::Arc<CheckpointGate>,
    task_conflict: impl FnOnce() -> Option<String>,
    work: F,
) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    let lease = gate.begin(task_conflict)?;
    tokio::task::spawn_blocking(move || {
        let _lease = lease;
        work()
    })
    .await
    .map_err(|join| format!("checkpoint worker failed: {join}"))?
}

fn run_git(ws: &Workspace, args: &[&str]) -> Result<String, String> {
    let mut cmd = hidden_std("git");
    let out = cmd
        .arg(format!("--git-dir={}", git_dir(ws).display()))
        .arg(format!("--work-tree={}", ws.root().display()))
        .args(args)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .map_err(|e| format!("git not available: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "git {}: {}",
            args.first().unwrap_or(&""),
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// Read `.checkpointignore` (Git-ignore syntax, optional). A missing file is
/// fine; an unreadable one is an error, because silently dropping the user's
/// rules could capture exactly what they asked to exclude.
fn user_checkpoint_patterns(ws: &Workspace) -> Result<Vec<String>, String> {
    let path = ws.root().join(CHECKPOINT_IGNORE_FILE);
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(text
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.starts_with('#'))
            .map(str::to_string)
            .collect()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(format!(
            "could not read {CHECKPOINT_IGNORE_FILE}: {error}. Fix or remove it; nothing was snapshotted."
        )),
    }
}

/// `node_modules/` -> `node_modules`, `!/a/b/` -> `a/b` (comparison form only).
fn normalized_pattern(pattern: &str) -> String {
    pattern
        .trim()
        .trim_start_matches('!')
        .trim_start_matches('/')
        .trim_end_matches('/')
        .to_string()
}

/// Escape the characters that are special in a Git pattern.
fn escape_git_pattern(path: &str) -> String {
    let mut escaped = String::with_capacity(path.len());
    for ch in path.chars() {
        if matches!(ch, ' ' | '!' | '#' | '*' | '?' | '[' | '\\') {
            escaped.push('\\');
        }
        escaped.push(ch);
    }
    escaped
}

fn has_file(dir: &std::path::Path, name: &str) -> bool {
    std::fs::metadata(dir.join(name))
        .map(|meta| meta.is_file())
        .unwrap_or(false)
}

/// Directories whose contents are tool output, each gated on the manifest that
/// produces it (docs/CHECKPOINT-EXCLUSIONS.md rule 4). Nothing is excluded by
/// bare name, so a `vendor`, `dist` or `build` directory that holds real source
/// is still captured unless the user's own rules ignore it.
fn generated_defaults(ws: &Workspace) -> Vec<String> {
    let mut patterns = vec!["__pycache__/".to_string()];
    let mut queue: Vec<(PathBuf, usize)> = vec![(PathBuf::new(), 0)];
    while let Some((rel, depth)) = queue.pop() {
        let dir = ws.root().join(&rel);
        let prefix = if rel.as_os_str().is_empty() {
            String::new()
        } else {
            let relative = rel.to_string_lossy().replace('\\', "/");
            format!("{}/", escape_git_pattern(&relative))
        };
        if has_file(&dir, "package.json") {
            for name in [
                "node_modules/",
                ".next/",
                ".nuxt/",
                ".svelte-kit/",
                ".turbo/",
                ".parcel-cache/",
                ".vite/",
            ] {
                patterns.push(format!("{prefix}{name}"));
            }
        }
        if has_file(&dir, "Cargo.toml") {
            patterns.push(format!("{prefix}target/"));
        }
        if ["pyproject.toml", "setup.py", "requirements.txt", "Pipfile"]
            .iter()
            .any(|name| has_file(&dir, name))
        {
            for name in [
                ".venv/",
                "venv/",
                ".pytest_cache/",
                ".mypy_cache/",
                ".ruff_cache/",
                "*.egg-info/",
            ] {
                patterns.push(format!("{prefix}{name}"));
            }
        }
        if depth + 1 >= MANIFEST_DEPTH {
            continue;
        }
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let is_dir = entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
            if !is_dir {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            // Hidden trees, and the generated trees themselves, are never
            // searched for manifests.
            if name.starts_with('.') || name == "node_modules" || name == "target" {
                continue;
            }
            queue.push((rel.join(&name), depth + 1));
        }
    }
    patterns.sort();
    patterns.dedup();
    patterns
}

/// Effective managed patterns: generated defaults minus the ones the user
/// re-included, then the user's own excludes.
///
/// A user negation is a control signal, not a rule we emit: it can cancel a
/// default, never re-include a filename the secret rules excluded.
fn managed_excludes(ws: &Workspace, user: &[String]) -> Vec<String> {
    let re_included: Vec<String> = user
        .iter()
        .filter(|pattern| pattern.trim_start().starts_with('!'))
        .map(|pattern| normalized_pattern(pattern))
        .collect();
    let mut patterns: Vec<String> = generated_defaults(ws)
        .into_iter()
        .filter(|pattern| {
            let name = normalized_pattern(pattern);
            !re_included.iter().any(|keep| *keep == name)
        })
        .collect();
    for pattern in user {
        if !pattern.trim_start().starts_with('!') {
            patterns.push(pattern.clone());
        }
    }
    patterns
}

/// Rewrite the managed section, preserving every line Neelima does not own.
fn write_managed_excludes(exclude: &std::path::Path, patterns: &[String]) -> Result<(), String> {
    let existing = match std::fs::read_to_string(exclude) {
        Ok(contents) => contents,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(format!("could not read checkpoint exclude file: {error}")),
    };
    let mut kept = String::new();
    let mut inside = false;
    for line in existing.lines() {
        let trimmed = line.trim();
        if trimmed == MANAGED_BEGIN {
            inside = true;
            continue;
        }
        if trimmed == MANAGED_END {
            inside = false;
            continue;
        }
        if !inside {
            kept.push_str(line);
            kept.push('\n');
        }
    }
    let mut next = kept;
    next.push_str(MANAGED_BEGIN);
    next.push('\n');
    for pattern in patterns {
        next.push_str(pattern);
        next.push('\n');
    }
    next.push_str(MANAGED_END);
    next.push('\n');
    if next != existing {
        std::fs::write(exclude, next)
            .map_err(|e| format!("could not write checkpoint exclude file: {e}"))?;
    }
    Ok(())
}

/// Create the bare snapshot repo (idempotent) and exclude internal, secret and
/// generated paths from future snapshots.
pub fn ensure_repo(ws: &Workspace) -> Result<(), String> {
    let gd = git_dir(ws);
    if !gd.exists() {
        std::fs::create_dir_all(gd.parent().unwrap()).map_err(|e| e.to_string())?;
        let out = hidden_std("git")
            .args(["init", "--bare", "--quiet"])
            .arg(&gd)
            .output()
            .map_err(|e| format!("git not available ({e}); checkpoints disabled"))?;
        if !out.status.success() {
            return Err(format!(
                "git init failed: {}",
                String::from_utf8_lossy(&out.stderr)
            ));
        }
    }
    let exclude = gd.join("info").join("exclude");
    std::fs::create_dir_all(exclude.parent().unwrap()).map_err(|e| e.to_string())?;
    let mut exclude_contents = match std::fs::read_to_string(&exclude) {
        Ok(contents) => contents,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(format!("could not read checkpoint exclude file: {e}")),
    };
    const EXCLUDES: &[&str] = &[
        "/.neelima/",
        "/.env",
        "/.env.*",
        "!/.env.example",
        "!/.env.sample",
        "!/.env.template",
        "**/.env",
        "**/.env.*",
        "!**/.env.example",
        "!**/.env.sample",
        "!**/.env.template",
        "*.pem",
        "*.key",
        "*.p12",
        "*.pfx",
        "*.p7b",
        "*.p7c",
        "*.keystore",
        "id_rsa",
        "id_ed25519",
        "id_ecdsa",
        "id_dsa",
        "credentials",
        "credentials.json",
        "secrets.json",
        "service-account*.json",
    ];
    let mut updated = false;
    for pattern in EXCLUDES {
        if !exclude_contents.lines().any(|line| line.trim() == *pattern) {
            if !exclude_contents.is_empty() && !exclude_contents.ends_with('\n') {
                exclude_contents.push('\n');
            }
            exclude_contents.push_str(pattern);
            exclude_contents.push('\n');
            updated = true;
        }
    }
    if updated {
        std::fs::write(&exclude, exclude_contents).map_err(|e| e.to_string())?;
    }
    // Dynamic section: generated defaults (manifest-gated) plus .checkpointignore.
    let user = user_checkpoint_patterns(ws)?;
    write_managed_excludes(&exclude, &managed_excludes(ws, &user))?;
    let already_tracked = run_git(ws, &["ls-files", "--", ".neelima"])?;
    if !already_tracked.is_empty() {
        run_git(
            ws,
            &["rm", "-r", "--cached", "--ignore-unmatch", "--", ".neelima"],
        )?;
    }
    Ok(())
}

fn untrack_sensitive_files(ws: &Workspace) -> Result<(), String> {
    let tracked = run_git(ws, &["ls-files", "--cached"])?;
    for path in tracked.lines().filter(|path| is_sensitive_path(path)) {
        run_git(ws, &["rm", "--cached", "--ignore-unmatch", "--", path])?;
    }
    Ok(())
}

/// Workspace entries present on disk but not captured, as Git reports them
/// (directory-collapsed). Includes both the user's own ignores and Neelima's
/// defaults: "not captured" is the honest description regardless of reason.
fn uncaptured_entries(ws: &Workspace) -> Result<Vec<String>, String> {
    let listed = run_git(
        ws,
        &[
            "ls-files",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--directory",
            "--",
            ".",
        ],
    )?;
    let mut entries: Vec<String> = listed
        .lines()
        .map(|line| line.trim().replace('\\', "/"))
        .filter(|line| !line.is_empty() && !is_internal_path(line))
        .collect();
    entries.sort();
    entries.dedup();
    if entries.len() > MAX_REPORTED_EXCLUSIONS {
        let rest = entries.len() - MAX_REPORTED_EXCLUSIONS;
        entries.truncate(MAX_REPORTED_EXCLUSIONS);
        entries.push(format!("+{rest} more"));
    }
    Ok(entries)
}

fn excluded_from_message(body: &str) -> Vec<String> {
    body.lines()
        .filter_map(|line| line.trim().strip_prefix("neelima-excluded: "))
        .flat_map(|list| list.split(','))
        .map(|entry| entry.trim().to_string())
        .filter(|entry| !entry.is_empty())
        .collect()
}

pub fn snapshot(ws: &Workspace, label: &str) -> Result<Checkpoint, String> {
    ensure_repo(ws)?;
    run_git(ws, &["add", "-A", "--", "."])?;
    untrack_sensitive_files(ws)?;
    let excluded = uncaptured_entries(ws)?;
    // A label is user text; keep it on one line so the subject stays parseable.
    let label = label.replace(['\n', '\r'], " ");
    let mut msg = format!("neelima: {label}");
    if !excluded.is_empty() {
        // Recorded in the commit itself, so every snapshot explains what it
        // does not contain and the restore preview can state it later.
        msg.push_str("\n\nneelima-excluded: ");
        msg.push_str(&excluded.join(", "));
    }
    let committed = run_git(
        ws,
        &[
            "-c",
            "user.name=Neelima",
            "-c",
            "user.email=neelima@localhost",
            "commit",
            "-m",
            &msg,
            "--allow-empty",
        ],
    );
    match committed {
        Ok(_) => {}
        Err(e) if e.contains("nothing to commit") => {}
        Err(e) => return Err(e),
    }
    let id = run_git(ws, &["rev-parse", "--short", "HEAD"])?;
    Ok(Checkpoint {
        id,
        ts: crate::history::now_ms(),
        label,
        excluded,
    })
}

pub fn list(ws: &Workspace) -> Result<Vec<Checkpoint>, String> {
    if !git_dir(ws).exists() {
        return Ok(Vec::new());
    }
    let log = run_git(ws, &["log", "--format=%h|%ct|%s", "--all"])?;
    Ok(log
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| {
            let mut parts = l.splitn(3, '|');
            let id = parts.next().unwrap_or("").to_string();
            let ts = parts.next().unwrap_or("0").parse().unwrap_or(0);
            let label = parts
                .next()
                .unwrap_or("")
                .trim_start_matches("neelima: ")
                .to_string();
            Checkpoint {
                id,
                ts,
                label,
                // Listing stays one Git call; the per-snapshot report is read
                // by `restore_preview`, which is where it matters.
                excluded: Vec::new(),
            }
        })
        .collect())
}

fn checkpoint_files(ws: &Workspace, id: &str) -> Result<std::collections::HashSet<String>, String> {
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("checkpoint id must be a hexadecimal Git object id".into());
    }
    ensure_repo(ws)?;
    run_git(ws, &["cat-file", "-e", &format!("{id}^{{commit}}")])
        .map_err(|_| format!("checkpoint {id} not found"))?;
    Ok(run_git(ws, &["ls-tree", "-r", "--name-only", id])?
        .lines()
        .filter(|line| !line.is_empty())
        .map(|line| line.replace('\\', "/"))
        .filter(|path| !is_internal_path(path))
        .collect())
}

fn currently_tracked_files(ws: &Workspace) -> Result<std::collections::HashSet<String>, String> {
    Ok(run_git(ws, &["ls-files", "--cached"])?
        .lines()
        .filter(|line| !line.is_empty())
        .map(|line| line.replace('\\', "/"))
        .filter(|path| !is_internal_path(path))
        .collect())
}

fn tracked_path(ws: &Workspace, rel: &str) -> Result<PathBuf, String> {
    let relative = Path::new(rel);
    if relative.is_absolute()
        || relative.components().any(|part| {
            matches!(
                part,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        })
    {
        return Err(format!("checkpoint contains unsafe path {rel:?}"));
    }
    let path = ws.root().join(relative);
    match std::fs::symlink_metadata(&path) {
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(path),
        Err(e) => return Err(format!("could not inspect tracked path {rel:?}: {e}")),
    }
    let parent = path
        .parent()
        .ok_or_else(|| format!("checkpoint path has no parent: {rel:?}"))?;
    let canonical_parent =
        dunce::canonicalize(parent).map_err(|e| format!("invalid checkpoint path {rel:?}: {e}"))?;
    if !canonical_parent.starts_with(ws.root()) {
        return Err(format!("checkpoint path escapes workspace: {rel:?}"));
    }
    Ok(canonical_parent.join(
        path.file_name()
            .ok_or_else(|| format!("checkpoint path has no filename: {rel:?}"))?,
    ))
}

pub fn restore_preview(ws: &Workspace, id: &str) -> Result<RestorePreview, String> {
    let target = checkpoint_files(ws, id)?;
    let tracked = currently_tracked_files(ws)?;
    let tracked_files_to_remove = tracked.difference(&target).try_fold(0usize, |count, rel| {
        let path = tracked_path(ws, rel)?;
        Ok::<_, String>(count + usize::from(path.is_file() || path.is_symlink()))
    })?;
    let body = run_git(ws, &["log", "-1", "--format=%B", id])?;
    Ok(RestorePreview {
        checkpoint: id.to_string(),
        checkpoint_files: target.len(),
        tracked_files_to_remove,
        excluded: excluded_from_message(&body),
    })
}

/// Restore only removes paths tracked by the checkpoint index before restore.
/// New untracked files survive; a pre-restore snapshot protects all current data.
pub fn restore(ws: &Workspace, id: &str) -> Result<RestoreResult, String> {
    let target = checkpoint_files(ws, id)?;
    let previously_tracked = currently_tracked_files(ws)?;
    let backup_checkpoint = snapshot(ws, "pre-restore backup")?;
    run_git(ws, &["read-tree", id])?;
    run_git(
        ws,
        &["rm", "-r", "--cached", "--ignore-unmatch", "--", ".neelima"],
    )?;
    run_git(ws, &["checkout-index", "-a", "-f"])?;

    let mut removed_files = 0usize;
    for rel in previously_tracked.difference(&target) {
        let path = tracked_path(ws, rel)?;
        if path.is_file() || path.is_symlink() {
            std::fs::remove_file(&path)
                .map_err(|e| format!("could not remove tracked file {}: {e}", path.display()))?;
            removed_files += 1;
        }
    }
    Ok(RestoreResult {
        checkpoint: id.to_string(),
        backup_checkpoint: backup_checkpoint.id,
        restored_files: target.len(),
        removed_files,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_restore_roundtrip() {
        if hidden_std("git").arg("--version").output().is_err() {
            return; // git missing: checkpoints disabled by design
        }
        let dir = std::env::temp_dir().join(format!("neelima-ckpt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let ws = crate::workspace::Workspace::open(&dir).unwrap();
        std::fs::write(dir.join("a.txt"), "v1").unwrap();
        let cp = snapshot(&ws, "baseline").unwrap();
        assert!(currently_tracked_files(&ws)
            .unwrap()
            .iter()
            .all(|path| !is_internal_path(path)));
        std::fs::write(dir.join("a.txt"), "v2").unwrap();
        std::fs::write(dir.join("b.txt"), "new").unwrap();
        snapshot(&ws, "tracks b").unwrap();
        std::fs::write(dir.join("c.txt"), "untracked after snapshot").unwrap();
        let preview = restore_preview(&ws, &cp.id).unwrap();
        assert_eq!(preview.checkpoint_files, 1);
        assert_eq!(preview.tracked_files_to_remove, 1);
        let restored = restore(&ws, &cp.id).unwrap();
        assert_eq!(restored.restored_files, 1);
        assert_eq!(restored.removed_files, 1);
        assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "v1");
        assert!(!dir.join("b.txt").exists());
        assert_eq!(
            std::fs::read_to_string(dir.join("c.txt")).unwrap(),
            "untracked after snapshot"
        );
        assert!(list(&ws)
            .unwrap()
            .iter()
            .any(|checkpoint| checkpoint.label == "pre-restore backup"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn restore_rejects_non_hex_ids() {
        let dir = std::env::temp_dir().join(format!("neelima-ckpt-invalid-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let ws = crate::workspace::Workspace::open(&dir).unwrap();
        assert!(restore_preview(&ws, "../HEAD").is_err());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn snapshots_skip_common_secret_files_and_keep_templates() {
        if hidden_std("git").arg("--version").output().is_err() {
            return;
        }
        let dir = std::env::temp_dir().join(format!(
            "neelima-ckpt-secrets-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(dir.join("nested")).unwrap();
        let ws = crate::workspace::Workspace::open(&dir).unwrap();
        for name in [
            ".env",
            ".env.production",
            ".env.example",
            "id_ed25519",
            "nested/private.pem",
            "nested/credentials.json",
            "nested/main.rs",
        ] {
            let path = dir.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "sample").unwrap();
        }

        let checkpoint = snapshot(&ws, "secret filter");
        assert!(checkpoint.is_ok(), "{checkpoint:?}");
        let files = checkpoint_files(&ws, &checkpoint.unwrap().id).unwrap();
        assert!(files.contains(".env.example"));
        assert!(files.contains("nested/main.rs"));
        for secret in [
            ".env",
            ".env.production",
            "id_ed25519",
            "nested/private.pem",
            "nested/credentials.json",
        ] {
            assert!(!files.contains(secret), "snapshot included {secret}");
            assert!(dir.join(secret).exists(), "worktree secret was deleted");
        }

        run_git(&ws, &["add", "-f", "--", ".env.production"]).unwrap();
        run_git(
            &ws,
            &[
                "-c",
                "user.name=Neelima",
                "-c",
                "user.email=neelima@localhost",
                "commit",
                "-m",
                "legacy secret snapshot",
                "--allow-empty",
            ],
        )
        .unwrap();
        let legacy_id = run_git(&ws, &["rev-parse", "--short", "HEAD"]).unwrap();
        assert!(checkpoint_files(&ws, &legacy_id)
            .unwrap()
            .contains(".env.production"));
        let sanitized = snapshot(&ws, "remove tracked secret from future snapshots").unwrap();
        assert!(!checkpoint_files(&ws, &sanitized.id)
            .unwrap()
            .contains(".env.production"));
        std::fs::remove_dir_all(&dir).ok();
    }

    // ---- Checkpoint A: off-thread execution regressions -------------------
    //
    // The freeze being prevented lives in the native message loop, so the tests
    // below establish the two properties the window thread depends on: the Git
    // work really runs on a blocking worker (not the caller, not the executor),
    // and the gate keeps a second operation from touching the same repository.
    // The window-stays-responsive half is proven natively (.tmp/diag-sync and
    // the Checkpoint A acceptance run).

    fn temp_ws(tag: &str) -> (std::path::PathBuf, crate::workspace::Workspace) {
        let dir = std::env::temp_dir().join(format!(
            "neelima-ckpt-{tag}-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let ws = crate::workspace::Workspace::open(&dir).unwrap();
        (dir, ws)
    }

    fn runtime() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .unwrap()
    }

    /// Extract a top-level `fn` body by brace matching, so a structural
    /// assertion cannot be satisfied by an unrelated helper in the same file.
    fn body_of<'a>(source: &'a str, signature: &str) -> &'a str {
        let start = source
            .find(signature)
            .unwrap_or_else(|| panic!("missing {signature}"));
        let open = start + source[start..].find('{').expect("function body");
        let mut depth = 0usize;
        for (index, ch) in source[open..].char_indices() {
            match ch {
                '{' => depth += 1,
                '}' => {
                    depth -= 1;
                    if depth == 0 {
                        return &source[open..open + index + 1];
                    }
                }
                _ => {}
            }
        }
        panic!("unbalanced braces after {signature}");
    }

    #[test]
    fn gate_refuses_a_second_operation_and_frees_on_drop() {
        let gate = std::sync::Arc::new(CheckpointGate::default());
        let lease = gate.begin(|| None).unwrap();
        assert_eq!(gate.begin(|| None).err().unwrap(), CHECKPOINT_BUSY);
        drop(lease);
        assert!(gate.begin(|| None).is_ok(), "lease drop must free the gate");
    }

    #[test]
    fn task_conflict_refuses_the_reservation_without_leaving_it_busy() {
        let gate = std::sync::Arc::new(CheckpointGate::default());
        let err = gate
            .begin(|| Some("stop the active task before restoring a checkpoint".into()))
            .err()
            .unwrap();
        assert_eq!(err, "stop the active task before restoring a checkpoint");
        assert!(
            gate.begin(|| None).is_ok(),
            "a refused reservation must not leave the subsystem busy"
        );
    }

    #[test]
    fn off_thread_work_runs_on_a_worker_thread_not_the_caller() {
        let gate = std::sync::Arc::new(CheckpointGate::default());
        let caller = std::thread::current().id();
        let worker = runtime()
            .block_on(run_off_thread(
                std::sync::Arc::clone(&gate),
                || None,
                || Ok(std::thread::current().id()),
            ))
            .unwrap();
        assert_ne!(worker, caller, "work ran on the calling thread");
        assert!(gate.begin(|| None).is_ok());
    }

    #[test]
    fn off_thread_work_does_not_starve_the_async_executor() {
        let gate = std::sync::Arc::new(CheckpointGate::default());
        runtime().block_on(async {
            let worker = tokio::spawn({
                let gate = std::sync::Arc::clone(&gate);
                async move {
                    run_off_thread(
                        gate,
                        || None,
                        || {
                            std::thread::sleep(std::time::Duration::from_millis(400));
                            Ok(7u32)
                        },
                    )
                    .await
                }
            });
            // A blocking worker on the executor would delay these timers until
            // it returned; the loop asserts the opposite.
            let deadline = std::time::Instant::now() + std::time::Duration::from_millis(200);
            let mut ticks = 0u32;
            while std::time::Instant::now() < deadline {
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                ticks += 1;
                assert!(
                    !worker.is_finished(),
                    "worker finished before the responsiveness window elapsed"
                );
            }
            assert!(ticks >= 5, "async runtime was starved: {ticks} ticks");
            assert_eq!(worker.await.unwrap().unwrap(), 7);
        });
    }

    #[test]
    fn worker_panic_is_reported_as_failure_and_frees_the_gate() {
        let gate = std::sync::Arc::new(CheckpointGate::default());
        let err = runtime()
            .block_on(run_off_thread(
                std::sync::Arc::clone(&gate),
                || None,
                || -> Result<(), String> { panic!("git worker exploded") },
            ))
            .unwrap_err();
        assert!(err.starts_with("checkpoint worker failed:"), "{err}");
        assert!(
            gate.begin(|| None).is_ok(),
            "panic must not strand the gate"
        );
    }

    #[test]
    fn a_cancelled_command_future_keeps_the_gate_until_the_work_finishes() {
        let gate = std::sync::Arc::new(CheckpointGate::default());
        runtime().block_on(async {
            let mut fut = Box::pin(run_off_thread(
                std::sync::Arc::clone(&gate),
                || None,
                || {
                    std::thread::sleep(std::time::Duration::from_millis(300));
                    Ok(())
                },
            ));
            assert!(
                tokio::time::timeout(std::time::Duration::from_millis(50), &mut fut)
                    .await
                    .is_err()
            );
            // A cancelled command (window closed / frontend unmounted) must not
            // free the repository to a second writer mid-snapshot.
            drop(fut);
            assert!(
                gate.begin(|| None).is_err(),
                "gate was released while the worker still ran"
            );
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while gate.begin(|| None).is_err() {
                assert!(
                    std::time::Instant::now() < deadline,
                    "gate was never released"
                );
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
        });
    }

    // ---- checkpoint exclusions (docs/CHECKPOINT-EXCLUSIONS.md) -------------

    fn git_available() -> bool {
        hidden_std("git").arg("--version").output().is_ok()
    }

    fn write_file_under(root: &std::path::Path, rel: &str, contents: &str) {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    }

    #[test]
    fn the_users_gitignore_rules_apply_at_every_depth() {
        if !git_available() {
            return;
        }
        let (dir, ws) = temp_ws("gitignore");
        write_file_under(&dir, ".gitignore", "ignored.txt\nnode_modules\n");
        write_file_under(&dir, "sub/.gitignore", "*.log\n");
        write_file_under(&dir, "ignored.txt", "x\n");
        write_file_under(&dir, "sub/ignored.txt", "x\n");
        write_file_under(&dir, "sub/debug.log", "x\n");
        write_file_under(&dir, "keep.txt", "x\n");
        write_file_under(&dir, "node_modules/pkg/index.js", "x\n");

        let checkpoint = snapshot(&ws, "gitignore").unwrap();
        let files = checkpoint_files(&ws, &checkpoint.id).unwrap();
        // The snapshot repo uses the workspace as its work tree, so Git applies
        // the user's own rules — including nested ones — without Neelima copying
        // or reinterpreting them.
        assert!(files.contains("keep.txt"));
        assert!(files.contains("sub/.gitignore"));
        for skipped in ["ignored.txt", "sub/ignored.txt", "sub/debug.log"] {
            assert!(!files.contains(skipped), "captured {skipped}");
        }
        assert!(!files.iter().any(|path| path.starts_with("node_modules/")));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn generated_directories_need_their_manifest() {
        if !git_available() {
            return;
        }
        // No manifest: a directory that merely looks generated is captured.
        let (plain, plain_ws) = temp_ws("no-manifest");
        write_file_under(&plain, "node_modules/pkg/index.js", "x\n");
        let captured = snapshot(&plain_ws, "no manifest").unwrap();
        assert!(
            checkpoint_files(&plain_ws, &captured.id)
                .unwrap()
                .contains("node_modules/pkg/index.js"),
            "a node_modules directory without package.json must be captured"
        );
        std::fs::remove_dir_all(&plain).ok();

        // With the manifest: the tool output is skipped and reported.
        let (project, project_ws) = temp_ws("manifest");
        write_file_under(&project, "package.json", "{}\n");
        write_file_under(&project, "src/app.ts", "export const a = 1;\n");
        write_file_under(&project, "node_modules/pkg/index.js", "x\n");
        let skipped = snapshot(&project_ws, "manifest").unwrap();
        let files = checkpoint_files(&project_ws, &skipped.id).unwrap();
        assert!(files.contains("src/app.ts"));
        assert!(!files.iter().any(|path| path.starts_with("node_modules/")));
        assert!(
            skipped.excluded.contains(&"node_modules/".to_string()),
            "snapshot must report what it skipped: {:?}",
            skipped.excluded
        );
        std::fs::remove_dir_all(&project).ok();
    }

    #[test]
    fn the_exclusion_report_keeps_a_useful_prefix_and_counts_the_rest() {
        if hidden_std("git").arg("--version").output().is_err() {
            return;
        }
        let (dir, ws) = temp_ws("report-cap");
        write_file_under(&dir, ".gitignore", "*.tmp\n");
        for i in 0..(MAX_REPORTED_EXCLUSIONS + 5) {
            write_file_under(&dir, &format!("scratch/f{i:02}.tmp"), "x\n");
        }
        let checkpoint = snapshot(&ws, "cap").unwrap();
        assert_eq!(checkpoint.excluded.len(), MAX_REPORTED_EXCLUSIONS + 1);
        assert!(
            checkpoint.excluded.last().unwrap().starts_with('+'),
            "the tail must say how much was left out: {:?}",
            checkpoint.excluded.last()
        );
        // The important part: the cap is large enough that an ordinary project
        // (a dozen ignored paths) is reported in full.
        assert!(
            checkpoint.excluded.len() > 12,
            "a twelve-entry fixture must not be truncated"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn ambiguous_directories_are_never_excluded_by_name() {
        if !git_available() {
            return;
        }
        let (dir, ws) = temp_ws("ambiguous");
        write_file_under(&dir, "go.mod", "module example\n");
        write_file_under(&dir, "vendor/lib.go", "package lib\n");
        write_file_under(&dir, "dist/bundle.js", "console.log(1)\n");
        write_file_under(&dir, "build/make.sh", "#!/bin/sh\n");
        let checkpoint = snapshot(&ws, "ambiguous").unwrap();
        let files = checkpoint_files(&ws, &checkpoint.id).unwrap();
        for path in ["vendor/lib.go", "dist/bundle.js", "build/make.sh"] {
            assert!(
                files.contains(path),
                "{path} may be source and must be captured"
            );
        }
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn manifest_search_covers_two_levels_below_the_root() {
        if !git_available() {
            return;
        }
        let (dir, ws) = temp_ws("nested-manifests");
        write_file_under(&dir, "packages/app/package.json", "{}\n");
        write_file_under(&dir, "packages/app/node_modules/pkg/i.js", "x\n");
        write_file_under(&dir, "x/y/z/package.json", "{}\n");
        write_file_under(&dir, "x/y/z/node_modules/pkg/i.js", "x\n");
        write_file_under(
            &dir,
            "Cargo.toml",
            "[package]\nname = \"n\"\nversion = \"0.1.0\"\n",
        );
        write_file_under(&dir, "target/debug/out.bin", "x\n");

        let checkpoint = snapshot(&ws, "nested").unwrap();
        let files = checkpoint_files(&ws, &checkpoint.id).unwrap();
        assert!(!files
            .iter()
            .any(|path| path.starts_with("packages/app/node_modules/")));
        assert!(!files.iter().any(|path| path.starts_with("target/")));
        // Beyond the documented depth the tree is captured rather than risked.
        assert!(files.contains("x/y/z/node_modules/pkg/i.js"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn checkpointignore_adds_excludes_and_can_cancel_a_default() {
        if !git_available() {
            return;
        }
        let (dir, ws) = temp_ws("checkpointignore");
        write_file_under(&dir, "package.json", "{}\n");
        write_file_under(&dir, "a.txt", "x\n");
        write_file_under(&dir, "scratch/notes.tmp", "x\n");
        write_file_under(&dir, "node_modules/pkg/index.js", "x\n");
        write_file_under(&dir, ".checkpointignore", "*.tmp\n!node_modules\n");

        let checkpoint = snapshot(&ws, "checkpointignore").unwrap();
        let files = checkpoint_files(&ws, &checkpoint.id).unwrap();
        assert!(files.contains("a.txt"));
        assert!(!files.contains("scratch/notes.tmp"), "user exclude ignored");
        assert!(
            files.contains("node_modules/pkg/index.js"),
            "a negation must cancel the generated default"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn checkpointignore_cannot_unexclude_a_secret() {
        if !git_available() {
            return;
        }
        let (dir, ws) = temp_ws("secret-override");
        write_file_under(&dir, "a.txt", "x\n");
        write_file_under(&dir, ".env", "TOKEN=1\n");
        write_file_under(&dir, ".checkpointignore", "!.env\n");
        let checkpoint = snapshot(&ws, "secret").unwrap();
        let files = checkpoint_files(&ws, &checkpoint.id).unwrap();
        assert!(files.contains("a.txt"));
        assert!(
            !files.contains(".env"),
            "negations are control signals, not re-inclusion rules"
        );
        assert!(dir.join(".env").exists(), "the file itself is untouched");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_snapshot_reports_its_exclusions_and_the_preview_repeats_them() {
        if !git_available() {
            return;
        }
        let (dir, ws) = temp_ws("report");
        write_file_under(&dir, "package.json", "{}\n");
        write_file_under(&dir, "a.txt", "x\n");
        write_file_under(&dir, ".env", "TOKEN=1\n");
        write_file_under(&dir, "node_modules/pkg/index.js", "x\n");

        let checkpoint = snapshot(&ws, "report").unwrap();
        assert!(checkpoint.excluded.contains(&"node_modules/".to_string()));
        assert!(checkpoint.excluded.contains(&".env".to_string()));
        assert!(!checkpoint.excluded.contains(&"a.txt".to_string()));

        // The record lives in the commit, so the preview of an older snapshot
        // still states what it does not contain.
        let preview = restore_preview(&ws, &checkpoint.id).unwrap();
        assert_eq!(preview.excluded, checkpoint.excluded);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn restore_preserves_excluded_directories() {
        if !git_available() {
            return;
        }
        let (dir, ws) = temp_ws("restore-excluded");
        write_file_under(&dir, "package.json", "{}\n");
        write_file_under(&dir, "a.txt", "v1\n");
        write_file_under(&dir, "node_modules/pkg/index.js", "installed\n");
        let first = snapshot(&ws, "v1").unwrap();
        write_file_under(&dir, "a.txt", "v2\n");
        snapshot(&ws, "v2").unwrap();

        let restored = restore(&ws, &first.id).unwrap();
        // `package.json` and `a.txt` are captured; `node_modules/` is not.
        assert_eq!(restored.restored_files, 2);
        assert_eq!(restored.removed_files, 0);
        assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "v1\n");
        assert_eq!(
            std::fs::read_to_string(dir.join("node_modules/pkg/index.js")).unwrap(),
            "installed\n",
            "an excluded directory is not the checkpoint's to delete"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn the_managed_block_preserves_hand_added_lines_and_is_stable() {
        if !git_available() {
            return;
        }
        let (dir, ws) = temp_ws("managed-block");
        write_file_under(&dir, "package.json", "{}\n");
        write_file_under(&dir, "a.txt", "x\n");
        ensure_repo(&ws).unwrap();
        let exclude = git_dir(&ws).join("info").join("exclude");
        let mut contents = std::fs::read_to_string(&exclude).unwrap();
        contents.push_str("# hand written by the user\n/my-own-pattern\n");
        std::fs::write(&exclude, &contents).unwrap();

        ensure_repo(&ws).unwrap();
        let once = std::fs::read_to_string(&exclude).unwrap();
        assert!(once.contains("# hand written by the user"));
        assert!(once.contains("/my-own-pattern"));
        assert_eq!(once.matches(MANAGED_BEGIN).count(), 1);
        assert!(once.contains("node_modules/"));

        // A second pass must not duplicate or reshuffle the managed section.
        ensure_repo(&ws).unwrap();
        assert_eq!(std::fs::read_to_string(&exclude).unwrap(), once);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_unreadable_checkpointignore_fails_the_snapshot() {
        if !git_available() {
            return;
        }
        let (dir, ws) = temp_ws("bad-ignore");
        write_file_under(&dir, "a.txt", "x\n");
        // A directory where the file should be cannot be read as text.
        std::fs::create_dir_all(dir.join(CHECKPOINT_IGNORE_FILE)).unwrap();
        let error = snapshot(&ws, "bad").unwrap_err();
        assert!(
            error.contains(CHECKPOINT_IGNORE_FILE),
            "the failure must name the file: {error}"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    // ---- task start / checkpoint race -------------------------------------
    //
    // These two tests model the real command pair: task start reserves through
    // `begin_task_start`, publishes the task, then drops the lease; the
    // checkpoint side passes `task_conflict_message` to `begin`. Both orderings
    // are driven with channels (never sleeps), and the assertion in each case is
    // that no interleaving leaves the repository unprotected.

    const TASK_MSG: &str = "cannot create a manual checkpoint while a task is active";

    type ActiveSlot = std::sync::Arc<std::sync::Mutex<Option<u8>>>;

    #[test]
    fn a_task_start_reservation_blocks_checkpoints_until_the_task_is_published() {
        let gate = std::sync::Arc::new(CheckpointGate::default());
        let active: ActiveSlot = std::sync::Arc::new(std::sync::Mutex::new(None));
        let (reserved_tx, reserved_rx) = std::sync::mpsc::channel::<()>();
        let (publish_tx, publish_rx) = std::sync::mpsc::channel::<()>();

        let starter = {
            let gate = std::sync::Arc::clone(&gate);
            let active = std::sync::Arc::clone(&active);
            std::thread::spawn(move || {
                // Same order as `ui_task_start`: reserve, decide, publish, release.
                let lease = gate.begin_task_start().expect("reservation");
                reserved_tx.send(()).unwrap();
                publish_rx.recv().unwrap();
                *active.lock().unwrap() = Some(1);
                drop(lease);
            })
        };

        reserved_rx.recv().unwrap();
        // Mid-transition the checkpoint side is refused as busy, so it can never
        // start inside the gap between "no task yet" and "task published".
        assert_eq!(
            gate.begin(|| task_conflict_message(&active, TASK_MSG))
                .err()
                .unwrap(),
            CHECKPOINT_BUSY
        );
        publish_tx.send(()).unwrap();
        starter.join().unwrap();
        // After the handoff the refusal only changes reason — it never becomes
        // permission while the task is active.
        assert_eq!(
            gate.begin(|| task_conflict_message(&active, TASK_MSG))
                .err()
                .unwrap(),
            TASK_MSG
        );
    }

    #[test]
    fn a_running_checkpoint_blocks_task_start_until_the_work_finishes() {
        let gate = std::sync::Arc::new(CheckpointGate::default());
        let active: ActiveSlot = std::sync::Arc::new(std::sync::Mutex::new(None));
        let rt = runtime();
        let (started_tx, started_rx) = std::sync::mpsc::channel::<()>();
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();

        let worker = rt.spawn({
            let gate = std::sync::Arc::clone(&gate);
            async move {
                run_off_thread(
                    gate,
                    || None,
                    move || {
                        started_tx.send(()).unwrap();
                        release_rx.recv().unwrap();
                        Ok(())
                    },
                )
                .await
            }
        });

        started_rx.recv().unwrap();
        assert_eq!(gate.begin_task_start().err().unwrap(), TASK_START_BLOCKED);
        assert!(
            active.lock().unwrap().is_none(),
            "no task may be published while a checkpoint runs"
        );
        // The refused attempt must not disturb the reservation the worker owns.
        assert_eq!(gate.begin(|| None).err().unwrap(), CHECKPOINT_BUSY);
        release_tx.send(()).unwrap();
        rt.block_on(worker).unwrap().unwrap();
        assert!(
            gate.begin_task_start().is_ok(),
            "the gate must free once the checkpoint work finished"
        );
    }

    #[test]
    fn a_failed_task_start_releases_its_reservation() {
        let gate = std::sync::Arc::new(CheckpointGate::default());
        // Mirrors the command body: any early return after the reservation has
        // to drop the lease, or checkpointing would stay stuck forever.
        let attempt = |gate: &std::sync::Arc<CheckpointGate>, already_running: bool| {
            let lease = gate.begin_task_start()?;
            if already_running {
                return Err("a task is already running — stop it first".to_string());
            }
            Ok(lease)
        };
        assert_eq!(
            attempt(&gate, true).err().unwrap(),
            "a task is already running — stop it first"
        );
        assert!(
            gate.begin(|| None).is_ok(),
            "an early return must free the reservation"
        );
        drop(attempt(&gate, false).unwrap());
        assert!(gate.begin(|| None).is_ok());
    }

    #[test]
    fn real_checkpoint_work_runs_off_thread_with_the_gate_held() {
        if hidden_std("git").arg("--version").output().is_err() {
            return;
        }
        let (dir, ws) = temp_ws("offthread-git");
        std::fs::write(dir.join("a.txt"), "v1").unwrap();
        let gate = std::sync::Arc::new(CheckpointGate::default());
        let rt = runtime();

        // A reservation held elsewhere refuses the call instead of parking a
        // second writer (or a window-thread caller) behind the same repository.
        let held = gate.begin(|| None).unwrap();
        let refused = rt.block_on(run_off_thread(std::sync::Arc::clone(&gate), || None, {
            let ws = ws.clone();
            move || snapshot(&ws, "refused")
        }));
        assert_eq!(refused.unwrap_err(), CHECKPOINT_BUSY);
        drop(held);

        let caller = std::thread::current().id();
        let observed = rt
            .block_on(run_off_thread(std::sync::Arc::clone(&gate), || None, {
                let ws = ws.clone();
                let gate = std::sync::Arc::clone(&gate);
                move || {
                    let busy = *gate.busy.lock().unwrap();
                    let checkpoint = snapshot(&ws, "off-thread")?;
                    Ok((checkpoint, std::thread::current().id(), busy))
                }
            }))
            .unwrap();

        let (checkpoint, worker, busy_during_work) = observed;
        assert!(busy_during_work, "gate was not reserved while Git ran");
        assert_ne!(worker, caller, "snapshot ran on the calling thread");
        assert!(gate.begin(|| None).is_ok(), "gate was not released");
        assert!(list(&ws)
            .unwrap()
            .iter()
            .any(|item| item.id == checkpoint.id));
        assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "v1");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn checkpoint_commands_are_async_and_delegate_git_work_to_a_worker() {
        let ui = include_str!("ui.rs");
        for signature in [
            "pub async fn ui_checkpoint_create(",
            "pub async fn ui_checkpoint_restore(",
        ] {
            let body = body_of(ui, signature);
            assert!(
                body.contains("run_off_thread("),
                "{signature} bypasses the blocking worker"
            );
        }
        // The read-only and preview paths stay synchronous, so they must fail
        // fast on the gate rather than wait behind a snapshot on the window
        // thread.
        assert!(body_of(ui, "pub fn ui_checkpoint_list(").contains("gate.begin("));
        assert!(body_of(ui, "pub fn ui_checkpoint_restore_preview(").contains("gate.begin("));
        // Both commands that publish an active task reserve through the shared
        // helper, and each publishes only while that reservation is alive: the
        // binding must be a named local held to the end of the body, never
        // dropped early. `ui_task_continue` is the second activation site; a
        // checkpoint can only overlap a task through one of these two.
        let activations = ui.matches("*active_guard = Some(shared.clone())").count();
        assert_eq!(
            activations, 2,
            "a new task-activation site needs this audit"
        );
        for signature in ["pub fn ui_task_start(", "pub fn ui_task_continue("] {
            let body = body_of(ui, signature);
            assert!(
                body.contains("begin_task_start()"),
                "{signature} publishes a task without reserving the checkpoint gate"
            );
            assert!(body.contains("_checkpoint_reservation"));
            assert!(!body.contains("drop(_checkpoint_reservation)"));
            assert!(!body.contains("let _ = gate.begin_task_start"));
            assert!(
                body.find("*active_guard = Some(shared.clone())").unwrap()
                    > body.find("begin_task_start()").unwrap(),
                "{signature} must publish the task after taking the reservation"
            );
        }
        // Every place that publishes a task is one of the two audited bodies.
        assert_eq!(ui.matches("crate::agent::run(input)").count(), 2);
        // Every checkpoint command reads task activity through the same probe.
        assert_eq!(ui.matches("task_conflict_message(").count(), 3);
        // Exactly one producer each for snapshot and restore, both behind the
        // worker; the destructive pair must not be reachable from a sync path.
        assert_eq!(ui.matches("checkpoints::snapshot(").count(), 1);
        assert_eq!(ui.matches("checkpoints::restore(").count(), 1);
        assert_eq!(ui.matches("run_off_thread(").count(), 2);
        let lib = include_str!("lib.rs");
        for command in [
            "ui::ui_checkpoint_list",
            "ui::ui_checkpoint_create",
            "ui::ui_checkpoint_restore_preview",
            "ui::ui_checkpoint_restore",
        ] {
            assert!(lib.contains(command), "{command} is no longer registered");
        }
        assert!(
            lib.contains("checkpoints::CheckpointGate::default()"),
            "the checkpoint gate is no longer managed as app state"
        );
    }
}
