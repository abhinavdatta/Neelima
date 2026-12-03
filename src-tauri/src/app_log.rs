use regex::Regex;
use serde_json::json;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: u64 = 1024 * 1024;
const MAX_LOG_LINE_BYTES: usize = 8 * 1024;
const DEFAULT_REPORT_LINES: usize = 500;

static LOG_FILE: OnceLock<Mutex<File>> = OnceLock::new();
static LOG_PATH: OnceLock<PathBuf> = OnceLock::new();
static ACTIVE_SESSION_PATH: OnceLock<PathBuf> = OnceLock::new();
static PREVIOUS_SESSION_UNCLEAN: AtomicBool = AtomicBool::new(false);
static REDACTORS: OnceLock<Vec<Regex>> = OnceLock::new();

pub fn init(data_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(data_dir).map_err(|e| format!("could not create log directory: {e}"))?;
    let path = data_dir.join("neelima.log");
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
    if should_rotate {
        let previous = data_dir.join("neelima.log.1");
        if previous.exists() {
            fs::remove_file(&previous)
                .map_err(|e| format!("could not rotate previous log: {e}"))?;
        }
        fs::rename(&path, &previous).map_err(|e| format!("could not rotate log file: {e}"))?;
    }
    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("could not open log file {}: {e}", path.display()))?;
    LOG_PATH
        .set(path)
        .map_err(|_| "file logging path was already initialized".to_string())?;
    ACTIVE_SESSION_PATH
        .set(active_session_path.clone())
        .map_err(|_| "session marker was already initialized".to_string())?;
    PREVIOUS_SESSION_UNCLEAN.store(previous_unclean, Ordering::Release);
    LOG_FILE
        .set(Mutex::new(file))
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
    let file = LOG_FILE
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let sanitized = redact(message);
    let bounded: String = sanitized.chars().take(MAX_LOG_LINE_BYTES).collect();
    let mut file = file.lock().map_err(|e| format!("log lock poisoned: {e}"))?;
    writeln!(file, "{} [{}] {}", timestamp_ms(), safe_area(area), bounded)
        .map_err(|e| format!("log write failed: {e}"))?;
    file.flush().map_err(|e| format!("log flush failed: {e}"))?;
    Ok(())
}

pub fn recent(limit: usize) -> Result<Vec<String>, String> {
    let path = LOG_PATH
        .get()
        .ok_or_else(|| "file logging has not been initialized".to_string())?;
    let mut all = Vec::new();
    let previous = path.with_file_name("neelima.log.1");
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

fn safe_area(area: &str) -> String {
    area.chars()
        .filter(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.'))
        .take(64)
        .collect()
}

fn redact(value: &str) -> String {
    let rules = REDACTORS.get_or_init(|| {
        [
            (r#"(?i)(api[_ -]?key|authorization|access[_ -]?token|refresh[_ -]?token|password|secret)\s*[:=]\s*[\"']?[^\s,;\"'}]+"#, "$1=[redacted]"),
            (r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]{12,}", "Bearer [redacted]"),
            (r"\bsk-[A-Za-z0-9_-]{16,}\b", "[redacted-key]"),
            (r#"(?i)([A-Z]:\\Users\\)[^\\/:*?"<>|\s]+"#, "$1[redacted]"),
            (r"(/Users/)[^/\s]+", "$1[redacted]"),
            (r"(/home/)[^/\s]+", "$1[redacted]"),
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
    ] {
        if let Some(regex) = rules.get(pattern) {
            sanitized = regex.replace_all(&sanitized, replacement).into_owned();
        }
    }
    sanitized
}
