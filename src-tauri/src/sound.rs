//! User sound effects for chat events.
//!
//! The folder lives in the app data dir (`sound-effects/`). The webview can
//! only list it and read individual files from it: no path is accepted from
//! the frontend, only a file name that resolves to a direct child of that
//! folder. Audio is returned as base64 so the UI can decode it with the Web
//! Audio API — no asset protocol, no CSP change, no new network access.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

pub const SOUND_DIR_NAME: &str = "sound-effects";
/// One sound file may not exceed this size. A chime is a few kilobytes; the
/// cap keeps a stray large file out of the IPC channel.
const MAX_SOUND_BYTES: u64 = 5 * 1024 * 1024;
/// Extensions the WebView2 audio decoder accepts. Case-insensitive.
const ALLOWED_EXTENSIONS: [&str; 7] = ["wav", "mp3", "ogg", "m4a", "flac", "aac", "opus"];

#[derive(Debug, Clone, serde::Serialize)]
pub struct SoundFile {
    pub file: String,
    pub name: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct SoundList {
    pub dir: String,
    pub files: Vec<SoundFile>,
}

fn sound_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join(SOUND_DIR_NAME);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    Ok(dir)
}

fn extension_of(name: &str) -> Option<String> {
    Path::new(name)
        .extension()
        .map(|ext| ext.to_string_lossy().to_ascii_lowercase())
}

/// A file name accepted from the webview must be a single, plain name: no
/// separators, no drive or stream colon, no dot-only entry, no device name and
/// a supported audio extension. Same rule the settings validator applies.
pub fn is_sound_file_name(name: &str) -> bool {
    if name.is_empty() || name.len() > 128 {
        return false;
    }
    if matches!(name, "." | "..") {
        return false;
    }
    if name.chars().any(|c| c.is_control() || matches!(c, '/' | '\\' | ':')) {
        return false;
    }
    if name.starts_with('.') || name.ends_with('.') || name.ends_with(' ') {
        return false;
    }
    if crate::workspace::is_windows_device_name(name) {
        return false;
    }
    match extension_of(name) {
        Some(ext) => ALLOWED_EXTENSIONS.contains(&ext.as_str()),
        None => false,
    }
}

/// Resolve `name` to a real file inside `dir`. Every accepted name must be a
/// direct child after canonicalization, so a junction or symlink that leaves
/// the folder is refused even if its name looks plain.
fn resolve_sound_file(dir: &Path, name: &str) -> Result<PathBuf, String> {
    if !is_sound_file_name(name) {
        return Err(
            "That is not a usable sound file name. Use a .wav, .mp3, .ogg, .m4a, .flac, .aac or .opus file from the sound-effects folder."
                .into(),
        );
    }
    let candidate = dir.join(name);
    let dir_canon = dir.canonicalize().map_err(|e| e.to_string())?;
    let file_canon = candidate
        .canonicalize()
        .map_err(|_| format!("No sound file named \"{name}\" is in the sound-effects folder."))?;
    if file_canon.parent() != Some(dir_canon.as_path()) {
        return Err("The sound file resolves outside the sound-effects folder.".into());
    }
    let meta = std::fs::metadata(&file_canon).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("That sound entry is not a file.".into());
    }
    if meta.len() > MAX_SOUND_BYTES {
        return Err(format!(
            "That sound file is larger than {} MB.",
            MAX_SOUND_BYTES / (1024 * 1024)
        ));
    }
    Ok(file_canon)
}

fn display_name(file: &str) -> String {
    let stem = Path::new(file)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| file.to_string());
    let cleaned = stem.replace(['_', '-'], " ");
    let cleaned = cleaned.trim().to_string();
    if cleaned.is_empty() {
        file.to_string()
    } else {
        cleaned
    }
}

pub(crate) fn list_sound_files(app: &AppHandle) -> Result<SoundList, String> {
    let dir = sound_dir(app)?;
    let entries = std::fs::read_dir(&dir)
        .map_err(|e| format!("could not read {}: {e}", dir.display()))?;
    let mut files = Vec::new();
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_string();
        if !is_sound_file_name(&file_name) {
            continue;
        }
        let path = entry.path();
        match std::fs::metadata(&path) {
            Ok(meta) if meta.is_file() && meta.len() <= MAX_SOUND_BYTES => {
                files.push(SoundFile {
                    name: display_name(&file_name),
                    file: file_name,
                    bytes: meta.len(),
                });
            }
            _ => {}
        }
    }
    files.sort_by_key(|item| item.name.to_ascii_lowercase());
    Ok(SoundList {
        dir: dir.to_string_lossy().to_string(),
        files,
    })
}

/// Base64 audio for one folder entry. The frontend decodes it locally; the
/// bytes never become a URL the page could fetch, and nothing is written.
pub(crate) fn read_sound_file(app: &AppHandle, file: &str) -> Result<String, String> {
    let dir = sound_dir(app)?;
    let path = resolve_sound_file(&dir, file)?;
    let bytes = std::fs::read(&path).map_err(|e| format!("could not read the sound file: {e}"))?;
    Ok(base64_encode(&bytes))
}

pub(crate) fn open_sound_folder(app: &AppHandle) -> Result<(), String> {
    let dir = sound_dir(app)?;
    #[cfg(windows)]
    {
        crate::procspawn::hidden_std("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("could not open Explorer: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        crate::procspawn::hidden_std("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("could not open Finder: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        crate::procspawn::hidden_std("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("could not open the file manager: {e}"))?;
    }
    Ok(())
}

/// Minimal, dependency-free base64 encoder (standard alphabet, padded).
pub fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_known_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
        assert_eq!(base64_encode(&[0, 255, 128]), "AP+A");
    }

    #[test]
    fn sound_names_are_plain_audio_files_only() {
        for good in ["chime.wav", "Ding.MP3", "soft bell.ogg", "pop_2.m4a", "a.flac"] {
            assert!(is_sound_file_name(good), "{good} should be accepted");
        }
        for bad in [
            "",
            "..",
            ".",
            "../chime.wav",
            "sub/chime.wav",
            "sub\\chime.wav",
            "C:chime.wav",
            "chime.wav:stream",
            "chime.exe",
            "chime",
            ".hidden.wav",
            "chime.wav.",
            "CON.wav",
            "  ",
        ] {
            assert!(!is_sound_file_name(bad), "{bad} must be refused");
        }
    }

    #[test]
    fn display_name_is_human_readable() {
        assert_eq!(display_name("task_complete-chime.wav"), "task complete chime");
        assert_eq!(display_name("Ding.MP3"), "Ding");
    }

    #[test]
    fn resolve_refuses_escaping_and_missing_files() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let outside_file = outside.path().join("escape.wav");
        std::fs::write(&outside_file, b"RIFF").unwrap();

        // A plain name that does not exist is refused with a clear message.
        let missing = resolve_sound_file(dir.path(), "missing.wav").unwrap_err();
        assert!(missing.contains("sound-effects folder"), "{missing}");

        // A path that leaves the folder is refused before any file is read.
        assert!(resolve_sound_file(dir.path(), "../escape.wav").is_err());
        assert!(resolve_sound_file(dir.path(), &outside_file.to_string_lossy()).is_err());

        // A real direct child is accepted.
        let inside = dir.path().join("chime.wav");
        std::fs::write(&inside, b"RIFF").unwrap();
        let resolved = resolve_sound_file(dir.path(), "chime.wav").unwrap();
        assert_eq!(resolved.parent(), Some(dir.path().canonicalize().unwrap().as_path()));
    }
}
