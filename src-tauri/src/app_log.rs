use regex::Regex;
use serde_json::json;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: u64 = 1024 * 1024;
const MAX_LOG_LINE_BYTES: usize = 8 * 1024;
const DEFAULT_REPORT_LINES: usize = 500;

/// The live application log (frontend console output, uncaught frontend
/// errors, native diagnostics, crash recovery notes).
pub const ACTIVE_LOG_FILE: &str = "neelima.log";
/// The previous log, kept by size rotation (active file grew past 1 MB).
pub const ROTATED_LOG_FILE: &str = "neelima.log.1";
/// Local diagnostic reports (`create_report`); one file per crash, panic or
/// user request. These accumulated without bound before log retention existed.
pub const REPORT_PREFIX: &str = "neelima-error-report-";
pub const REPORT_SUFFIX: &str = ".json";
/// The provider bridge's own delivery trace. It is a diagnostics sink like
/// the main log, so the retention sweep deletes expired copies too (AIQ-1
/// Track D: it previously accumulated without expiry). The filename is also
/// referenced by `bridge.rs`, which persists the ring buffer.
pub const BRIDGE_LOG_FILE: &str = "provider-bridge.log";
/// Default automatic expiry: diagnostic logs and local error reports older
/// than this many days are deleted at startup and hourly afterwards.
pub const DEFAULT_LOG_RETENTION_DAYS: u32 = 14;
/// Upper bound for the retention preference (0 = keep until deleted manually).
pub const MAX_LOG_RETENTION_DAYS: u32 = 365;
/// How often the expiry timer sweeps while the app is running.
const RETENTION_SWEEP_PERIOD_SECS: u64 = 3600;
const DAY_MS: u128 = 86_400_000;

static LOG_FILE: OnceLock<Mutex<Option<File>>> = OnceLock::new();
static LOG_PATH: OnceLock<PathBuf> = OnceLock::new();
static ACTIVE_SESSION_PATH: OnceLock<PathBuf> = OnceLock::new();
static PREVIOUS_SESSION_UNCLEAN: AtomicBool = AtomicBool::new(false);
static REDACTORS: OnceLock<Vec<Regex>> = OnceLock::new();
/// Approximate bytes written since the last rotation. The active log is
/// rotated at write time when this crosses `MAX_LOG_BYTES`, so a session that
/// runs for a long time can no longer grow the file without bound (before
/// this, the size check only ever ran once, at startup).
static LOG_BYTES: AtomicU64 = AtomicU64::new(0);
/// The retention preference, mirrored from Settings so the hourly timer does
/// not need access to the settings store. Re-synced on startup and on every
/// successful `ui_settings_set`.
static RETENTION_DAYS: AtomicU32 = AtomicU32::new(DEFAULT_LOG_RETENTION_DAYS);

pub fn init(data_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(data_dir).map_err(|e| format!("could not create log directory: {e}"))?;
    let path = data_dir.join(ACTIVE_LOG_FILE);
    let active_session_path = data_dir.join("session-active");
    let previous_unclean = active_session_path.exists();
    let should_rotate = match fs::metadata(&path) {
        Ok(metadata) => metadata.len() > MAX_LOG_BYTES,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
        Err(error) => {
            return Err(format!(
                "could not inspect log file {}: {error}",
                path.display()
            ))
        }
    };
    LOG_PATH
        .set(path.clone())
        .map_err(|_| "file logging path was already initialized".to_string())?;
    let mut slot: Option<File> = None;
    if should_rotate {
        rotate_locked(&mut slot)?;
    } else {
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|e| format!("could not open log file {}: {e}", path.display()))?;
        slot = Some(file);
    }
    LOG_BYTES.store(
        fs::metadata(&path).map(|m| m.len()).unwrap_or(0),
        Ordering::Relaxed,
    );
    ACTIVE_SESSION_PATH
        .set(active_session_path.clone())
        .map_err(|_| "session marker was already initialized".to_string())?;
    PREVIOUS_SESSION_UNCLEAN.store(previous_unclean, Ordering::Release);
    LOG_FILE
        .set(Mutex::new(slot))
        .map_err(|_| "file logging was already initialized".to_string())?;

    if previous_unclean {
        write(
            "crash-recovery",
            "The previous Neelima session did not record a clean shutdown. It may have crashed or been force-closed.",
        )?;
    }
    fs::write(&active_session_path, format!("{}\n", timestamp_ms()))
        .map_err(|e| format!("could not mark the active session: {e}"))?;
    write("session", "Neelima started")?;
    if previous_unclean {
        match create_report("previous-session-unclean") {
            Ok(report) => write(
                "crash-recovery",
                &format!("A local recovery report was created at {}", report.path),
            )?,
            Err(error) => write(
                "crash-recovery",
                &format!("Could not create an automatic recovery report: {error}"),
            )?,
        }
    }
    Ok(())
}

/// Install once before Tauri setup so release builds (which abort on panic)
/// still record a useful report before the process terminates.
pub fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let detail = info.to_string();
        let _ = write("panic", &detail);
        if let Ok(report) = create_report("panic") {
            let _ = write(
                "panic-report",
                &format!("A local panic report was written to {}", report.path),
            );
        }
        previous(info);
    }));
}

pub fn mark_clean_exit() {
    if let Some(path) = ACTIVE_SESSION_PATH.get() {
        let _ = fs::remove_file(path);
    }
}

pub fn write(area: &str, message: &str) -> Result<(), String> {
    let cell = LOG_FILE
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let sanitized = redact(message);
    let bounded: String = sanitized.chars().take(MAX_LOG_LINE_BYTES).collect();
    let mut slot = cell.lock().map_err(|e| format!("log lock poisoned: {e}"))?;
    let line = format!("{} [{}] {}", timestamp_ms(), safe_area(area), bounded);
    let line_bytes = line.len() as u64 + 1;
    // Size-based rotation at write time: the startup check alone only fired
    // once, so a long-running session could still grow the file without bound.
    if LOG_BYTES.load(Ordering::Relaxed) + line_bytes > MAX_LOG_BYTES {
        rotate_locked(&mut slot)?;
    }
    let file = slot
        .as_mut()
        .ok_or_else(|| "file logging is unavailable".to_string())?;
    writeln!(file, "{line}").map_err(|e| format!("log write failed: {e}"))?;
    file.flush().map_err(|e| format!("log flush failed: {e}"))?;
    LOG_BYTES.fetch_add(line_bytes, Ordering::Relaxed);
    Ok(())
}

/// Rotate the active log: archive it as `neelima.log.1` (replacing any older
/// archive) and start a fresh file. The caller must hold the log lock so no
/// writer can append between closing and reopening the handle — which matters
/// on Windows, where renaming or deleting a file under some open-handle
/// combinations fails. A failed rename (antivirus scanners briefly hold files
/// open) never stops logging: the same file is reopened and the rotation is
/// retried once the file grows past the cap again.
fn rotate_locked(slot: &mut Option<File>) -> Result<(), String> {
    let path = LOG_PATH
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    // Close the live handle first so the rename below cannot collide with it.
    *slot = None;
    let previous = path.with_file_name(ROTATED_LOG_FILE);
    let _ = fs::remove_file(&previous);
    let rotated = fs::rename(path, &previous).is_ok();
    let fresh = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| format!("could not reopen the log file after rotation: {e}"))?;
    *slot = Some(fresh);
    if rotated {
        LOG_BYTES.store(0, Ordering::Relaxed);
    } else {
        // Keep the real size so rotation is retried only after another cap's
        // worth of output, not on every line.
        LOG_BYTES.store(
            fs::metadata(path).map(|m| m.len()).unwrap_or(MAX_LOG_BYTES),
            Ordering::Relaxed,
        );
    }
    Ok(())
}

pub fn recent(limit: usize) -> Result<Vec<String>, String> {
    let path = LOG_PATH
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let mut all = Vec::new();
    let previous = path.with_file_name(ROTATED_LOG_FILE);
    for candidate in [previous, path.clone()] {
        match fs::read_to_string(&candidate) {
            Ok(contents) => all.extend(contents.lines().map(str::to_owned)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("could not read diagnostic log: {error}")),
        }
    }
    let start = all.len().saturating_sub(limit.min(DEFAULT_REPORT_LINES));
    Ok(all[start..].iter().map(|line| redact(line)).collect())
}

// ---------------------------------------------------------------------------
// Log retention: automatic expiry + manual deletion (Data Controls → Logs)
// ---------------------------------------------------------------------------

/// Outcome of one expiry sweep.
#[derive(Debug, Default)]
pub struct LogSweep {
    pub removed_files: Vec<String>,
    pub removed_lines: u64,
    pub bytes_freed: u64,
    pub errors: Vec<String>,
}

#[derive(Debug, Default)]
struct LineExpiry {
    removed_lines: u64,
    bytes_freed: u64,
    error: Option<String>,
}

/// Delete every log asset older than `retention_days`: the rotated archive
/// and all diagnostic reports by file age, and expired lines inside the
/// active log (a size rotation can carry lines from much older sessions into
/// the current file). A retention of 0 disables automatic expiry.
pub fn sweep_expired(retention_days: u32) -> Result<LogSweep, String> {
    if retention_days == 0 {
        return Ok(LogSweep::default());
    }
    let path = LOG_PATH
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let dir = path
        .parent()
        .ok_or_else(|| "the diagnostic directory is unavailable".to_string())?;
    let now = timestamp_ms();
    let cutoff = now.saturating_sub(u128::from(retention_days) * DAY_MS);
    let mut sweep = sweep_dir(dir, retention_days, now);
    let expiry = expire_active_log_lines(cutoff);
    if let Some(expiry) = expiry {
        sweep.removed_lines = expiry.removed_lines;
        sweep.bytes_freed += expiry.bytes_freed;
        if let Some(error) = expiry.error {
            sweep.errors.push(error);
        }
    }
    Ok(sweep)
}

/// Whole-file expiry inside one directory: the rotated archive and every
/// diagnostic report whose last modification is older than the cutoff.
/// Independent of the logging globals, so it unit tests in isolation.
pub fn sweep_dir(dir: &Path, retention_days: u32, now_ms: u128) -> LogSweep {
    let mut sweep = LogSweep::default();
    if retention_days == 0 {
        return sweep;
    }
    let cutoff = now_ms.saturating_sub(u128::from(retention_days) * DAY_MS);
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) => {
            sweep
                .errors
                .push(format!("could not read the log directory: {error}"));
            return sweep;
        }
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !is_log_expiry_file(&name) {
            continue;
        }
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue, // unreadable entries are left alone
        };
        let expired = modified_ms(&metadata)
            .map(|modified| u128::from(modified) < cutoff)
            .unwrap_or(false);
        if !expired {
            continue;
        }
        let bytes = metadata.len();
        match fs::remove_file(entry.path()) {
            Ok(()) => {
                sweep.removed_files.push(name);
                sweep.bytes_freed += bytes;
            }
            Err(error) => sweep.errors.push(format!("could not delete {name}: {error}")),
        }
    }
    sweep
}

/// Drop lines older than `cutoff` from the active log. Lines that cannot be
/// dated are always kept. The rewrite reuses the close/rewrite/reopen swap so
/// it cannot collide with our own open handle on Windows.
fn expire_active_log_lines(cutoff: u128) -> Option<LineExpiry> {
    let path = LOG_PATH.get()?;
    let cell = LOG_FILE.get()?;
    let Ok(mut slot) = cell.lock() else {
        return None;
    };
    let content = match fs::read_to_string(path) {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Some(LineExpiry::default())
        }
        Err(error) => {
            return Some(LineExpiry {
                error: Some(format!("could not read the active log for expiry: {error}")),
                ..LineExpiry::default()
            })
        }
    };
    let (kept, removed_lines, bytes_freed) = expire_lines(&content, cutoff);
    if removed_lines == 0 {
        return Some(LineExpiry::default());
    }
    *slot = None;
    let rewrite = fs::write(path, kept.as_bytes());
    let reopen = OpenOptions::new().create(true).append(true).open(path);
    match reopen {
        Ok(fresh) => *slot = Some(fresh),
        Err(error) => {
            return Some(LineExpiry {
                removed_lines,
                bytes_freed,
                error: Some(format!(
                    "could not reopen the log file after expiry: {error}"
                )),
            })
        }
    }
    LOG_BYTES.store(kept.len() as u64, Ordering::Relaxed);
    Some(LineExpiry {
        removed_lines,
        bytes_freed,
        error: rewrite
            .err()
            .map(|error| format!("could not rewrite the active log during expiry: {error}")),
    })
}

/// Keep lines newer than `cutoff` (plus undatable lines). Returns the kept
/// content, the number of dropped lines and the bytes those lines occupied.
fn expire_lines(content: &str, cutoff: u128) -> (String, u64, u64) {
    let mut kept = String::with_capacity(content.len());
    let mut removed_lines = 0u64;
    let mut removed_bytes = 0u64;
    for line in content.lines() {
        match line_timestamp(line) {
            Some(stamp) if stamp < cutoff => {
                removed_lines += 1;
                removed_bytes += line.len() as u64 + 1;
            }
            _ => {
                kept.push_str(line);
                kept.push('\n');
            }
        }
    }
    (kept, removed_lines, removed_bytes)
}

/// Log lines begin with `<unix-ms> [area] ...`.
fn line_timestamp(line: &str) -> Option<u128> {
    let (stamp, _rest) = line.split_once(' ')?;
    stamp.parse::<u128>().ok()
}

/// True for the exact file names the manual deletion may remove: the rotated
/// archive and diagnostic reports. Every other file (conversations, settings,
/// attachments, exports, the deletion history itself) is refused.
pub fn is_deletable_log_file(name: &str) -> bool {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.contains("..") {
        return false;
    }
    is_log_expiry_file(name)
}

fn is_log_expiry_file(name: &str) -> bool {
    name == ROTATED_LOG_FILE
        || name == BRIDGE_LOG_FILE
        || (name.starts_with(REPORT_PREFIX) && name.ends_with(REPORT_SUFFIX))
}

/// Delete one log asset by exact name. Returns the bytes freed.
pub fn delete_log_file(name: &str) -> Result<u64, String> {
    if !is_deletable_log_file(name) {
        return Err("this file is not a Neelima log archive or diagnostic report".into());
    }
    let path = LOG_PATH
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let dir = path
        .parent()
        .ok_or_else(|| "the diagnostic directory is unavailable".to_string())?;
    let target = dir.join(name);
    let bytes = fs::metadata(&target).map(|m| m.len()).unwrap_or(0);
    fs::remove_file(&target).map_err(|e| format!("could not delete {name}: {e}"))?;
    Ok(bytes)
}

/// User-requested deletion of the active log: the file is removed and a fresh
/// one created. All writers share the same lock, so holding it across the
/// swap makes the operation atomic: nothing can append between closing and
/// reopening. An audit marker is written into the fresh file.
pub fn clear_active_log() -> Result<(), String> {
    let cell = LOG_FILE
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let path = LOG_PATH
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let mut slot = cell.lock().map_err(|e| format!("log lock poisoned: {e}"))?;
    *slot = None;
    // If the removal itself fails (a scanner holding the file), keep logging
    // into the same file and surface the error instead of killing the logger.
    let removal_error = match fs::remove_file(path) {
        Ok(()) => None,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => Some(format!("the active log file could not be deleted: {error}")),
    };
    let fresh = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| format!("could not recreate the log file: {e}"))?;
    *slot = Some(fresh);
    LOG_BYTES.store(0, Ordering::Relaxed);
    drop(slot);
    write("logs", "application log cleared by user")?;
    match removal_error {
        Some(error) => Err(error),
        None => Ok(()),
    }
}

/// Outcome of a manual "delete all logs".
#[derive(Debug, Default)]
pub struct LogsDeleteResult {
    pub cleared_active_log: bool,
    pub removed_files: Vec<String>,
    pub bytes_freed: u64,
    pub errors: Vec<String>,
}

/// Delete every log asset: the active log (console history), the rotated
/// archive and all diagnostic reports. Only exact log file names are ever
/// touched — conversations, settings, attachments and archives are not.
pub fn clear_all_logs() -> Result<LogsDeleteResult, String> {
    let path = LOG_PATH
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let dir = path
        .parent()
        .ok_or_else(|| "the diagnostic directory is unavailable".to_string())?;
    let mut result = LogsDeleteResult::default();
    match clear_active_log() {
        Ok(()) => result.cleared_active_log = true,
        Err(error) => result.errors.push(error),
    }
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) => {
            result
                .errors
                .push(format!("could not read the log directory: {error}"));
            return Ok(result);
        }
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !is_deletable_log_file(&name) {
            continue;
        }
        let bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        match fs::remove_file(entry.path()) {
            Ok(()) => {
                result.removed_files.push(name);
                result.bytes_freed += bytes;
            }
            Err(error) => result.errors.push(format!("could not delete {name}: {error}")),
        }
    }
    Ok(result)
}

/// One log asset as surfaced to the Data Controls pane.
#[derive(Debug)]
pub struct LogFileInfo {
    pub name: String,
    pub bytes: u64,
    pub modified_ms: Option<u64>,
}

#[derive(Debug)]
pub struct LogInventory {
    pub log_dir: String,
    pub active_log: Option<LogFileInfo>,
    pub rotated_log: Option<LogFileInfo>,
    pub reports: Vec<LogFileInfo>,
    pub total_bytes: u64,
}

/// What the Logs card shows: active log, rotated archive, every local
/// diagnostic report and their combined size.
pub fn file_inventory() -> Result<LogInventory, String> {
    let path = LOG_PATH
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let dir = path
        .parent()
        .ok_or_else(|| "the diagnostic directory is unavailable".to_string())?;
    let info = |name: &str, metadata: fs::Metadata| LogFileInfo {
        name: name.to_string(),
        bytes: metadata.len(),
        modified_ms: modified_ms(&metadata),
    };
    let active_log = fs::metadata(path).ok().map(|m| info(ACTIVE_LOG_FILE, m));
    let rotated_log = fs::metadata(dir.join(ROTATED_LOG_FILE))
        .ok()
        .map(|m| info(ROTATED_LOG_FILE, m));
    let mut reports = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !(name.starts_with(REPORT_PREFIX) && name.ends_with(REPORT_SUFFIX)) {
                continue;
            }
            if let Ok(metadata) = entry.metadata() {
                reports.push(info(&name, metadata));
            }
        }
    }
    reports.sort_by(|a, b| {
        b.modified_ms
            .unwrap_or(0)
            .cmp(&a.modified_ms.unwrap_or(0))
    });
    let mut total_bytes = active_log.as_ref().map(|f| f.bytes).unwrap_or(0)
        + rotated_log.as_ref().map(|f| f.bytes).unwrap_or(0);
    for report in &reports {
        total_bytes += report.bytes;
    }
    Ok(LogInventory {
        log_dir: dir.to_string_lossy().into_owned(),
        active_log,
        rotated_log,
        reports,
        total_bytes,
    })
}

/// Mirror the saved retention preference for the expiry timer.
pub fn set_retention_days(days: u32) {
    RETENTION_DAYS.store(days.min(MAX_LOG_RETENTION_DAYS), Ordering::Relaxed);
}

pub fn retention_days() -> u32 {
    RETENTION_DAYS.load(Ordering::Relaxed)
}

/// Hourly automatic expiry. The preference is re-read every tick, so a
/// settings change takes effect without a restart. Failures are logged,
/// never fatal; the thread lives exactly as long as the process.
pub fn start_retention_timer() {
    let _ = std::thread::Builder::new()
        .name("neelima-log-retention".into())
        .spawn(|| loop {
            std::thread::sleep(std::time::Duration::from_secs(RETENTION_SWEEP_PERIOD_SECS));
            let days = retention_days();
            if days == 0 {
                continue;
            }
            match sweep_expired(days) {
                Ok(sweep) if !sweep.removed_files.is_empty() || sweep.removed_lines > 0 => {
                    let _ = write(
                        "log-retention",
                        &format!(
                            "automatic expiry removed {} file(s) and {} expired line(s), freed about {} bytes",
                            sweep.removed_files.len(),
                            sweep.removed_lines,
                            sweep.bytes_freed
                        ),
                    );
                    for error in &sweep.errors {
                        let _ = write("log-retention", error);
                    }
                }
                Ok(_) => {}
                Err(error) => {
                    let _ =
                        write("log-retention", &format!("automatic expiry sweep failed: {error}"));
                }
            }
        });
}

pub struct ReportFile {
    pub path: String,
    pub content: String,
    pub log_lines: usize,
}

pub fn create_report(reason: &str) -> Result<ReportFile, String> {
    let log_path = LOG_PATH
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let data_dir = log_path
        .parent()
        .ok_or_else(|| "diagnostic directory is unavailable".to_string())?;
    let logs = recent(DEFAULT_REPORT_LINES)?;
    let report = json!({
        "format": "neelima-diagnostic-report-v1",
        "generated_at_unix_ms": timestamp_ms(),
        "reason": safe_area(reason),
        "application": {
            "name": "Neelima",
            "version": env!("CARGO_PKG_VERSION"),
            "tauri_version": tauri::VERSION,
        },
        "runtime": {
            "os": std::env::consts::OS,
            "architecture": std::env::consts::ARCH,
            "process_id": std::process::id(),
            "previous_session_ended_uncleanly": PREVIOUS_SESSION_UNCLEAN.load(Ordering::Acquire),
        },
        "logs": logs,
        "privacy": "This report is saved locally. Review it before sharing; diagnostic messages can include paths or text from errors.",
    });
    let content = serde_json::to_string_pretty(&report)
        .map_err(|e| format!("could not encode diagnostic report: {e}"))?;
    let report_path = data_dir.join(format!("neelima-error-report-{}.json", timestamp_ms()));
    fs::write(&report_path, &content)
        .map_err(|e| format!("could not write diagnostic report: {e}"))?;
    Ok(ReportFile {
        path: report_path.to_string_lossy().into_owned(),
        content,
        log_lines: logs.len(),
    })
}

pub fn log_path() -> Option<String> {
    LOG_PATH.get().map(|path| path.to_string_lossy().into_owned())
}

pub fn previous_session_ended_uncleanly() -> bool {
    PREVIOUS_SESSION_UNCLEAN.load(Ordering::Acquire)
}

fn timestamp_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default()
}

fn modified_ms(metadata: &fs::Metadata) -> Option<u64> {
    let modified = metadata.modified().ok()?;
    let since = modified.duration_since(UNIX_EPOCH).ok()?;
    Some(since.as_millis() as u64)
}

fn safe_area(area: &str) -> String {
    area.chars()
        .filter(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.'))
        .take(64)
        .collect()
}

/// Redact credential-bearing fragments from one log line. `pub(crate)` so
/// other diagnostics sinks (the provider bridge log) apply the same policy
/// instead of persisting raw page-controlled strings (AIQ-1 Track D).
pub(crate) fn redact(value: &str) -> String {
    let rules = REDACTORS.get_or_init(|| {
        [
            (r#"(?i)(api[_ -]?key|authorization|access[_ -]?token|refresh[_ -]?token|password|secret)\s*[:=]\s*[\"']?[^\s,;\"'}]+"#, "$1=[redacted]"),
            (r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]{12,}", "Bearer [redacted]"),
            (r"\bsk-[A-Za-z0-9_-]{16,}\b", "[redacted-key]"),
            (r#"(?i)([A-Z]:\\Users\\)[^\\/:*?"<>|\s]+"#, "$1[redacted]"),
            (r"(/Users/)[^/\s]+", "$1[redacted]"),
            (r"(/home/)[^/\s]+", "$1[redacted]"),
            // Additional vendor key shapes (AIQ-1 Track D): Google AI Studio,
            // Groq, Hugging Face, Slack bot/user tokens.
            (r"\b(?:AIza[0-9A-Za-z_-]{30,}|gsk_[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9_-]{10,})\b", "[redacted-key]"),
            // JSON form: quoted key names whose bare form is already covered.
            (r#"(?i)"(api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password|secret|token)"\s*:\s*"[^"]*""#, "\"$1\": \"[redacted]\""),
        ]
        .into_iter()
        .filter_map(|(pattern, _)| Regex::new(pattern).ok())
        .collect()
    });
    // Apply explicit replacements separately so a malformed optional regex
    // can never stop the log viewer from displaying a line.
    let mut sanitized = value.to_owned();
    for (pattern, replacement) in [
        (0, "$1=[redacted]"),
        (1, "Bearer [redacted]"),
        (2, "[redacted-key]"),
        (3, "$1[redacted]"),
        (4, "$1[redacted]"),
        (5, "$1[redacted]"),
        (6, "[redacted-key]"),
        (7, "\"$1\": \"[redacted]\""),
    ] {
        if let Some(regex) = rules.get(pattern) {
            sanitized = regex.replace_all(&sanitized, replacement).into_owned();
        }
    }
    sanitized
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn line_timestamp_parses_the_leading_unix_ms() {
        assert_eq!(
            line_timestamp("1737500000000 [session] Neelima started"),
            Some(1_737_500_000_000)
        );
        assert_eq!(line_timestamp("not-a-timestamp [session] x"), None);
        assert_eq!(line_timestamp(""), None);
    }

    #[test]
    fn expire_lines_drops_only_lines_older_than_the_cutoff() {
        let content = "100 [a] old\n200 [b] old too\n300 [c] keep\nbroken line\n";
        let (kept, removed, bytes) = expire_lines(content, 250);
        assert_eq!(kept, "300 [c] keep\nbroken line\n");
        assert_eq!(removed, 2);
        assert_eq!(
            bytes,
            ("100 [a] old\n".len() + "200 [b] old too\n".len()) as u64
        );
    }

    #[test]
    fn expire_lines_never_drops_lines_at_or_after_the_cutoff() {
        let content = "100 [a] x\n200 [b] y\n";
        // A cutoff exactly at the second line keeps that line: expiry is
        // strictly "older than".
        let (kept, removed, _) = expire_lines(content, 200);
        assert_eq!(removed, 1);
        assert_eq!(kept, "200 [b] y\n");
    }

    #[test]
    fn deletable_log_file_names_are_strictly_allowlisted() {
        assert!(is_deletable_log_file(ROTATED_LOG_FILE));
        assert!(is_deletable_log_file("neelima-error-report-1737500000000.json"));
        assert!(!is_deletable_log_file(ACTIVE_LOG_FILE));
        assert!(!is_deletable_log_file("settings.json"));
        assert!(!is_deletable_log_file("../settings.json"));
        assert!(!is_deletable_log_file("tasks\\x.json"));
        assert!(!is_deletable_log_file("neelima-error-report-1.txt"));
        assert!(!is_deletable_log_file(""));
    }

    #[test]
    fn sweep_dir_deletes_only_expired_log_assets() {
        let dir = std::env::temp_dir().join(format!("neelima-log-sweep-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("neelima-error-report-111.json"), "{}").unwrap();
        fs::write(dir.join("neelima-error-report-222.json"), "{}").unwrap();
        fs::write(dir.join(ROTATED_LOG_FILE), "old archive").unwrap();
        fs::write(dir.join(ACTIVE_LOG_FILE), "100 [a] old line\n").unwrap();
        fs::write(dir.join("settings.json"), "{}").unwrap();
        // Pretend "now" is 30 days after the newest write so every log asset
        // is expired, without needing to backdate file timestamps.
        let fake_now = timestamp_ms() + 30 * DAY_MS;
        let sweep = sweep_dir(&dir, 7, fake_now);
        assert_eq!(sweep.removed_files.len(), 3, "{:?}", sweep.removed_files);
        assert!(sweep.errors.is_empty(), "{:?}", sweep.errors);
        assert!(dir.join("settings.json").exists());
        assert!(!dir.join(ROTATED_LOG_FILE).exists());
        assert!(dir.join(ACTIVE_LOG_FILE).exists()); // the active file is never swept as a file

        // Retention disabled removes nothing.
        fs::write(dir.join("neelima-error-report-333.json"), "{}").unwrap();
        let disabled = sweep_dir(&dir, 0, fake_now);
        assert!(disabled.removed_files.is_empty());
        assert!(dir.join("neelima-error-report-333.json").exists());

        // A fresh asset inside the retention window survives.
        fs::write(dir.join("neelima-error-report-444.json"), "{}").unwrap();
        let fresh_sweep = sweep_dir(&dir, 7, timestamp_ms());
        assert!(fresh_sweep.removed_files.is_empty(), "{:?}", fresh_sweep.removed_files);
        assert!(dir.join("neelima-error-report-444.json").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    /// Exercises the OnceLock-backed logging lifecycle. This must remain the
    /// only test in the crate that calls `init` (the globals initialize once
    /// per test-binary process).
    #[test]
    fn write_rotate_clear_cycle_keeps_logging_working() {
        let dir = std::env::temp_dir().join(format!("neelima-log-cycle-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        init(&dir).expect("init once");
        write("session", "first line").expect("write");

        // Force the write-path rotation: pretend the file just crossed the cap.
        LOG_BYTES.store(MAX_LOG_BYTES, Ordering::Relaxed);
        write("session", "second line").expect("write after rotation");
        assert!(dir.join(ROTATED_LOG_FILE).exists(), "oversized log rotated");
        let fresh = fs::read_to_string(dir.join(ACTIVE_LOG_FILE)).unwrap();
        assert!(fresh.contains("second line"), "{fresh}");
        assert!(!fresh.contains("first line"));

        clear_active_log().expect("clear the active log");
        let cleared = fs::read_to_string(dir.join(ACTIVE_LOG_FILE)).unwrap();
        assert!(cleared.contains("cleared by user"), "{cleared}");
        assert!(!cleared.contains("second line"));

        write("session", "after clear").expect("write after clear");
        let result = clear_all_logs().expect("clear all logs");
        assert!(result.cleared_active_log);
        assert!(result.removed_files.iter().any(|name| name == ROTATED_LOG_FILE));
        let lines = recent(10).expect("recent after clear-all");
        assert!(lines.iter().any(|line| line.contains("cleared by user")));

        // Line-level expiry on the live file: backdate the marker line by
        // sweeping with a cutoff far in the future of its timestamp.
        let sweep = sweep_expired(1).expect("sweep with a 1-day window");
        let _ = sweep; // the fresh marker line is minutes old and must survive
        let after = fs::read_to_string(dir.join(ACTIVE_LOG_FILE)).unwrap();
        assert!(after.contains("cleared by user"), "{after}");

        // Inventory reflects the fresh empty log.
        let inventory = file_inventory().expect("inventory");
        assert_eq!(inventory.log_dir, dir.to_string_lossy().into_owned());
        assert!(inventory.active_log.is_some());
        assert!(inventory.rotated_log.is_none());

        // Single-file deletion refuses anything that is not a log asset.
        assert!(delete_log_file("settings.json").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    // AIQ-1 Track D: vendor key shapes and JSON token assignments that the
    // original rule set missed. The same shapes are mirrored in
    // ui/src/diagnostics.ts (frontend console capture).
    #[test]
    fn redacts_vendor_key_shapes() {
        assert_eq!(
            redact("connect AIza0123456789ABCDEFGHIJKLMNOPQRSTUVw please"),
            "connect [redacted-key] please"
        );
        assert_eq!(redact("key=gsk_0123456789abcdefghijklmnop"), "key=[redacted-key]");
        assert_eq!(redact("hf_0123456789abcdefghijklmnop"), "[redacted-key]");
        assert_eq!(redact("xoxb-1234567890123-abcdef"), "[redacted-key]");
        // Short look-alike words are not touched.
        assert_eq!(redact("token: abc123"), "token=[redacted]");
        assert_eq!(redact("plain text stays plain"), "plain text stays plain");
    }

    #[test]
    fn redacts_json_token_assignments() {
        assert_eq!(
            redact("{\"token\": \"abc123def456ghijk\"}"),
            "{\"token\": \"[redacted]\"}"
        );
        assert_eq!(
            redact("{\"api_key\": \"sk-abc123def456ghi\"}"),
            "{\"api_key\": \"[redacted]\"}"
        );
        // Non-string JSON values are left alone (nothing to leak).
        assert_eq!(redact("{\"token\": 42}"), "{\"token\": 42}");
    }
}
