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
/// Marker file in the sound-effects folder that records which app version
/// last copied the bundled sounds in. Starting with "." keeps it invisible
/// to the settings picker (is_sound_file_name rejects dotfiles). When the
/// marker already names the running version the seed is skipped entirely,
/// so a file the user deleted stays deleted.
const BUNDLED_MARKER: &str = ".bundled-sounds-version";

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

/// Resolve the folder that holds the bundled WAVs that ship with the app.
/// In an installed build they live under the resource directory; in a dev
/// build the resource copy may not exist, so the manifest path is the
/// fallback. Returns None when neither location carries any .wav file.
fn resolve_bundled_sounds_dir(app: &AppHandle) -> Option<PathBuf> {
    let resource = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("resources").join("sounds"));
    if let Some(dir) = &resource {
        if dir.is_dir() && std::fs::read_dir(dir).map(|mut e| e.any(|f| f.is_ok())).unwrap_or(false) {
            return Some(dir.clone());
        }
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("sounds");
    if manifest.is_dir() {
        return Some(manifest);
    }
    resource.filter(|dir| dir.is_dir())
}

/// Copy every bundled sound the user folder is still missing, then stamp the
/// marker with the running version. A marker naming the running version
/// short-circuits the whole seed, so sounds the user deleted stay deleted.
/// Returns the number of files copied.
fn seed_bundled_into(bundled_dir: &Path, user_dir: &Path, version: &str) -> Result<usize, String> {
    let marker = user_dir.join(BUNDLED_MARKER);
    if let Ok(saved) = std::fs::read_to_string(&marker) {
        if saved.trim() == version {
            return Ok(0);
        }
    }
    let entries = std::fs::read_dir(bundled_dir)
        .map_err(|e| format!("could not read the bundled sounds: {e}"))?;
    let mut copied = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.to_ascii_lowercase().ends_with(".wav") {
            continue;
        }
        let target = user_dir.join(&name);
        if target.exists() {
            continue;
        }
        if let Err(error) = std::fs::copy(entry.path(), &target) {
            return Err(format!("could not copy bundled sound \"{name}\": {error}"));
        }
        copied += 1;
    }
    // The marker is written only after every copy succeeded, so a partial run
    // retries on the next start. Files already copied stay: only missing
    // files are copied.
    std::fs::write(&marker, version).map_err(|e| format!("could not write the sound seed marker: {e}"))?;
    Ok(copied)
}

/// First-start seeding of the bundled sound effects into the user folder.
/// Never fatal: a failure is logged and Settings still works (the user can
/// rescan or add files manually at any time).
pub(crate) fn seed_bundled_sounds(app: &AppHandle) {
    let result = (|| -> Result<usize, String> {
        let bundled = resolve_bundled_sounds_dir(app).ok_or("no bundled sounds folder found")?;
        let user_dir = sound_dir(app)?;
        seed_bundled_into(&bundled, &user_dir, env!("CARGO_PKG_VERSION"))
    })();
    match result {
        Ok(0) => {}
        Ok(count) => {
            let _ = crate::app_log::write(
                "sound-seed",
                &format!("copied {count} bundled sound effect(s) into the sound-effects folder"),
            );
        }
        Err(error) => {
            let _ = crate::app_log::write("sound-seed", &error);
        }
    }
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
    fn seeding_copies_missing_files_and_stamps_the_marker() {
        let bundled = tempfile::tempdir().unwrap();
        let user = tempfile::tempdir().unwrap();
        std::fs::write(bundled.path().join("Bright chime.wav"), b"RIFF").unwrap();
        std::fs::write(bundled.path().join("Doorbell.wav"), b"RIFF").unwrap();
        std::fs::write(bundled.path().join("README.md"), b"docs").unwrap(); // non-audio: ignored

        let copied = seed_bundled_into(bundled.path(), user.path(), "2.8.0").unwrap();
        assert_eq!(copied, 2);
        assert!(user.path().join("Bright chime.wav").is_file());
        assert!(user.path().join("Doorbell.wav").is_file());
        assert!(!user.path().join("README.md").exists());
        assert_eq!(
            std::fs::read_to_string(user.path().join(BUNDLED_MARKER)).unwrap().trim(),
            "2.8.0"
        );

        // The marker short-circuits the next seed: deletions survive a restart.
        std::fs::remove_file(user.path().join("Bright chime.wav")).unwrap();
        let again = seed_bundled_into(bundled.path(), user.path(), "2.8.0").unwrap();
        assert_eq!(again, 0);
        assert!(!user.path().join("Bright chime.wav").exists());

        // A newer app version seeds again: it restores any bundled file that
        // went missing (deliberate deletes only survive while the version is
        // unchanged) and never overwrites what is already there.
        std::fs::write(bundled.path().join("Glass ping.wav"), b"RIFF").unwrap();
        let upgraded = seed_bundled_into(bundled.path(), user.path(), "2.9.0").unwrap();
        assert_eq!(upgraded, 2, "Bright chime (deleted) and Glass ping (new) are copied");
        assert!(user.path().join("Bright chime.wav").is_file());
        assert!(user.path().join("Glass ping.wav").is_file());
        assert!(user.path().join("Doorbell.wav").is_file()); // never overwritten
    }

    #[test]
    fn seeding_reports_a_missing_bundled_folder() {
        let user = tempfile::tempdir().unwrap();
        let error = seed_bundled_into(user.path().join("absent").as_path(), user.path(), "2.8.0")
            .unwrap_err();
        assert!(error.contains("bundled sounds"), "{error}");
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
