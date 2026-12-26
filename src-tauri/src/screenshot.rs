//! Screenshot save command for Neelima Study Mode.
//!
//! Provides one UI command:
//!   - `ui_screenshot_save` — decode a base64 PNG or JPEG data URL from the
//!     renderer, verify the image signature and write it to a dated file under
//!     the app's screenshot cache dir.
//!
//! Clipboard copy is handled in the Preact frontend via `navigator.clipboard`
//! (Tauri 2 exposes clipboard through JavaScript, not Rust).
//!
//! Capture, region selection, annotations, crop/resize and preview live in
//! `ui/src/components/ScreenshotCapture.tsx` and `ui/src/screenshot/`.

use base64::Engine as _;
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;

use chrono::Utc;
use tauri::{AppHandle, Emitter, Manager, Webview};

use crate::ui::guard;

const SCREENSHOT_SUBDIR: &str = "screenshots";
/// Upper bound for one saved screenshot (decoded bytes).
const MAX_SCREENSHOT_BYTES: usize = 48 * 1024 * 1024;

fn screenshot_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join(SCREENSHOT_SUBDIR);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

struct SaveImage {
    bytes: Vec<u8>,
    ext: &'static str,
}

/// Decode a PNG or JPEG data URL and verify the image signature matches the
/// declared type. Plain base64 without a prefix is rejected.
fn decode_image(data_url: &str) -> Result<SaveImage, String> {
    let (payload, declared): (&str, &'static str) =
        if let Some(rest) = data_url.strip_prefix("data:image/png;base64,") {
            (rest, "png")
        } else if let Some(rest) = data_url.strip_prefix("data:image/jpeg;base64,") {
            (rest, "jpg")
        } else {
            return Err("screenshots must be a PNG or JPEG data URL".into());
        };
    // Base64 never contains whitespace; reject oversized payloads before
    // allocating the decoded image.
    if payload.len() > MAX_SCREENSHOT_BYTES * 2 {
        return Err("screenshot is too large to save (limit 48 MB)".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload.as_bytes())
        .map_err(|e| format!("invalid base64 image: {e}"))?;
    if bytes.len() > MAX_SCREENSHOT_BYTES {
        return Err("screenshot is too large to save (limit 48 MB)".into());
    }
    let ext = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "jpg"
    } else {
        return Err("screenshot data is not a PNG or JPEG image".into());
    };
    if ext != declared {
        return Err("screenshot data does not match its declared image type".into());
    }
    Ok(SaveImage { bytes, ext })
}

fn sanitize_stem(raw: &str) -> Option<String> {
    let mapped: String = raw
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = mapped.trim_matches(|c| c == '-' || c == '.' || c == '_');
    if trimmed.is_empty() {
        return None;
    }
    let stem: String = trimmed.chars().take(80).collect();
    let lower = stem.to_ascii_lowercase();
    let reserved = matches!(
        lower.as_str(),
        "con" | "prn" | "aux" | "nul"
    ) || (lower.len() == 4
        && (lower.starts_with("com") || lower.starts_with("lpt"))
        && lower.as_bytes()[3].is_ascii_digit());
    if reserved {
        Some(format!("shot-{stem}"))
    } else {
        Some(stem)
    }
}

/// Build a safe file name. A user-supplied name is sanitised (ASCII letters,
/// digits, `-`, `_`, `.`) and its old image extension is replaced with the
/// verified one. Without a usable name a dated `neelima-screenshot-*` name is
/// used.
fn save_name(filename: Option<String>, ext: &str) -> String {
    let stem = filename.as_deref().and_then(|raw| {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return None;
        }
        let lower = trimmed.to_ascii_lowercase();
        for suffix in [".png", ".jpg", ".jpeg"] {
            if lower.ends_with(suffix) {
                return sanitize_stem(&trimmed[..trimmed.len() - suffix.len()]);
            }
        }
        sanitize_stem(trimmed)
    });
    match stem {
        Some(stem) => format!("{stem}.{ext}"),
        None => format!(
            "{}.{ext}",
            Utc::now().format("neelima-screenshot-%Y%m%d-%H%M%S%.3f")
        ),
    }
}

#[tauri::command]
pub fn ui_screenshot_save(
    app: AppHandle,
    webview: Webview,
    data_url: String,
    filename: Option<String>,
) -> Result<Value, String> {
    guard(&webview)?;

    let image = decode_image(&data_url)?;

    let dir = screenshot_dir(&app)?;
    let name = save_name(filename, image.ext);
    let mut path = dir.join(&name);
    if path.exists() {
        let stem = name
            .rsplit_once('.')
            .map(|(stem, _)| stem.to_string())
            .unwrap_or_else(|| name.clone());
        for n in 2..=9999 {
            path = dir.join(format!("{stem}-{n}.{}", image.ext));
            if !path.exists() {
                break;
            }
        }
    }
    fs::write(&path, &image.bytes).map_err(|e| format!("failed to write screenshot: {e}"))?;

    app.emit("ui-screenshot-saved", json!({ "path": path.to_string_lossy() }))
        .ok();

    Ok(json!({ "ok": true, "path": path.to_string_lossy() }))
}
