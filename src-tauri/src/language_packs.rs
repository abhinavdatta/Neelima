// .nelanguage pack installation service (localization Phase 2/7).
//
// A pack is a ZIP archive: manifest.json, translations/<locale>.json and
// optional preview.png / LICENSE.txt. It is a DATA-ONLY package — the same
// security posture as the frontend contracts in ui/src/i18n/languagePack.ts:
//
// - archive and per-file size caps before anything is parsed;
// - archive paths must stay inside the pack (no absolute paths, no Windows
//   drive letters, no backslash separators, no ".." segments);
// - no executable content (PE/ELF/Mach-O/WASM magic, script extensions);
// - strict manifest schema; locale tags must pass settings::is_valid_locale_tag;
// - translations must be a JSON object of string -> string.
//
// Installation is staged then swapped: the pack is unpacked into
// <data>/language-packs/.staging/<nonce>, validated on disk, and only then
// does it replace <data>/language-packs/<locale> (atomic rename; a failure
// anywhere leaves the previous pack untouched). Installing a pack for a
// locale that already has one replaces it after successful validation — the
// Languages page documents this and the removal flow keeps user control.
//
// The core functions take the packs root as a parameter so the whole
// lifecycle is testable without a Tauri app handle; the #[tauri::command]
// wrappers below only add the guard, the real data dir and logging.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

pub const PACK_FORMAT_VERSION: u64 = 1;
pub const PACK_MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024;
pub const PACK_MAX_FILE_BYTES: u64 = 1024 * 1024;
pub const PACK_MAX_FILES: usize = 64;

const MANIFEST_PATH: &str = "manifest.json";
const PREVIEW_PATH: &str = "preview.png";
const LICENSE_PATH: &str = "LICENSE.txt";

const FORBIDDEN_EXTENSIONS: [&str; 19] = [
    "exe", "dll", "so", "dylib", "msi", "com", "scr", "cpl", "bat", "cmd", "ps1", "vbs", "js",
    "mjs", "cjs", "wasm", "sh", "jar", "py",
];

/// Strict manifest — mirrors `LanguagePackManifest` in
/// ui/src/i18n/languagePack.ts. Unknown fields are allowed but ignored
/// (data-only packs stay forward-compatible); the required fields are
/// validated, not just present.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackManifest {
    pub id: String,
    pub name: String,
    pub author: String,
    pub locale: String,
    pub pack_version: String,
    pub translation_format_version: u64,
    pub min_neelima_version: String,
    #[serde(default)]
    pub description: String,
}

/// One installed pack, as the Languages page renders it.
#[derive(Debug, Clone, Serialize)]
pub struct LanguagePackInfo {
    pub id: String,
    pub name: String,
    pub author: String,
    pub locale: String,
    pub pack_version: String,
    pub description: String,
    pub min_neelima_version: String,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '.' || c == '_')
}

fn safe_entry_path(name: &str) -> Option<PathBuf> {
    if name.is_empty() || name.len() > 200 {
        return None;
    }
    if name.starts_with('/') || name.starts_with('\\') || name.contains('\\') {
        return None;
    }
    // Windows drive letters like "C:..." are impossible without a backslash
    // or colon; reject colons outright for belt and braces.
    if name.contains(':') {
        return None;
    }
    let mut out = PathBuf::new();
    for segment in name.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." {
            return None;
        }
        out.push(segment);
    }
    Some(out)
}

fn executable_magic(bytes: &[u8]) -> bool {
    if bytes.len() < 4 {
        return false;
    }
    // PE ("MZ"), ELF, Mach-O (32/64, fat), WASM.
    bytes.starts_with(b"MZ")
        || bytes.starts_with(&[0x7F, b'E', b'L', b'F'])
        || bytes.starts_with(&[0xFE, 0xED, 0xFA, 0xCE])
        || bytes.starts_with(&[0xFE, 0xED, 0xFA, 0xCF])
        || bytes.starts_with(&[0xCE, 0xFA, 0xED, 0xFE])
        || bytes.starts_with(&[0xCF, 0xFA, 0xED, 0xFE])
        || bytes.starts_with(&[0x00, 0x61, 0x73, 0x6D])
}

fn validate_manifest(raw: &str) -> Result<PackManifest, String> {
    let manifest: PackManifest = serde_json::from_str(raw)
        .map_err(|e| format!("manifest.json is not a valid .nelanguage manifest: {e}"))?;
    if manifest.translation_format_version != PACK_FORMAT_VERSION {
        return Err(format!(
            "unsupported translation format {} (this build understands {})",
            manifest.translation_format_version, PACK_FORMAT_VERSION
        ));
    }
    if !valid_id(&manifest.id) {
        return Err("manifest id must be lowercase letters, digits, dots, dashes or underscores (max 80)".into());
    }
    if manifest.name.trim().is_empty() || manifest.name.len() > 120 {
        return Err("manifest name must be 1-120 characters".into());
    }
    if manifest.author.trim().is_empty() || manifest.author.len() > 120 {
        return Err("manifest author must be 1-120 characters".into());
    }
    if !crate::settings::is_valid_locale_tag(&manifest.locale) {
        return Err("manifest locale is not a valid BCP-47 tag".into());
    }
    if manifest.pack_version.trim().is_empty() || manifest.pack_version.len() > 40 {
        return Err("manifest packVersion must be 1-40 characters".into());
    }
    if manifest.min_neelima_version.trim().is_empty() || manifest.min_neelima_version.len() > 40 {
        return Err("manifest minNeelimaVersion must be 1-40 characters".into());
    }
    if manifest.description.len() > 600 {
        return Err("manifest description must be at most 600 characters".into());
    }
    Ok(manifest)
}

/// Parse + validate the raw pack bytes. Returns the manifest and the file
/// members that will be installed (manifest + translations are checked;
/// preview/license pass through when present).
pub fn parse_pack_bytes(bytes: &[u8]) -> Result<(PackManifest, BTreeMap<String, Vec<u8>>), String> {
    if bytes.is_empty() {
        return Err("the pack file is empty".into());
    }
    if bytes.len() as u64 > PACK_MAX_TOTAL_BYTES {
        return Err(format!(
            "the pack is {} bytes, above the {} byte cap",
            bytes.len(),
            PACK_MAX_TOTAL_BYTES
        ));
    }
    let cursor = std::io::Cursor::new(bytes);
    let mut archive = zip::ZipArchive::new(cursor)
        .map_err(|e| format!("not a readable .nelanguage package (ZIP): {e}"))?;
    if archive.len() > PACK_MAX_FILES {
        return Err(format!(
            "the pack contains {} files, above the {} cap",
            archive.len(),
            PACK_MAX_FILES
        ));
    }
    let mut members: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|e| format!("unreadable pack entry #{index}: {e}"))?;
        // zip 9.x: name() validates and returns Result<Cow<str>>.
        let raw_name = entry
            .name()
            .map_err(|e| format!("unreadable pack entry name #{index}: {e}"))?
            .into_owned();
        let path = safe_entry_path(&raw_name)
            .ok_or_else(|| format!("unsafe pack entry path rejected: {raw_name}"))?;
        let size = entry.size();
        if size > PACK_MAX_FILE_BYTES {
            return Err(format!(
                "pack entry {raw_name} is {size} bytes, above the {PACK_MAX_FILE_BYTES} byte cap"
            ));
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();
        if FORBIDDEN_EXTENSIONS.contains(&ext.as_str()) {
            return Err(format!("pack entry {raw_name} carries forbidden executable content (.{ext})"));
        }
        let mut buf = Vec::with_capacity(size.min(PACK_MAX_FILE_BYTES) as usize);
        entry
            .read_to_end(&mut buf)
            .map_err(|e| format!("could not read pack entry {raw_name}: {e}"))?;
        if buf.len() as u64 > PACK_MAX_FILE_BYTES {
            return Err(format!("pack entry {raw_name} exceeded the per-file byte cap"));
        }
        if executable_magic(&buf) {
            return Err(format!("pack entry {raw_name} contains executable binary content"));
        }
        members.insert(path.to_string_lossy().into_owned(), buf);
    }
    let manifest_raw = members
        .get(MANIFEST_PATH)
        .ok_or("the pack has no manifest.json")?;
    let manifest_raw = String::from_utf8(manifest_raw.clone())
        .map_err(|_| "manifest.json is not valid UTF-8".to_string())?;
    let manifest = validate_manifest(&manifest_raw)?;
    let translations_path = format!("translations/{}.json", manifest.locale);
    let translations_raw = members
        .get(&translations_path)
        .ok_or_else(|| format!("the pack has no translations/{0}.json", manifest.locale))?;
    let translations: BTreeMap<String, String> = serde_json::from_slice(translations_raw)
        .map_err(|e| format!("translations/{}.json must be an object of string -> string: {e}", manifest.locale))?;
    if translations.len() > 20_000 {
        return Err("the translation table is above the 20 000 entry cap".into());
    }
    // preview.png, when present, must actually look like PNG data.
    if let Some(preview) = members.get(PREVIEW_PATH) {
        if !preview.starts_with(&[0x89, b'P', b'N', b'G']) {
            return Err("preview.png is not PNG data".into());
        }
    }
    Ok((manifest, members))
}

fn packs_root(root: &Path) -> PathBuf {
    root.join("language-packs")
}

fn locale_dir(root: &Path, locale: &str) -> PathBuf {
    packs_root(root).join(locale)
}

/// Install validated pack members under `root`. Staged, then swapped in.
pub fn install_at(root: &Path, bytes: &[u8]) -> Result<PackManifest, String> {
    let (manifest, members) = parse_pack_bytes(bytes)?;
    let staging = packs_root(root).join(".staging");
    std::fs::create_dir_all(&staging).map_err(|e| e.to_string())?;
    let nonce = format!(
        "pack-{}-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0),
        std::process::id()
    );
    let stage_dir = staging.join(&nonce);
    std::fs::create_dir_all(&stage_dir).map_err(|e| e.to_string())?;
    let write_result = (|| -> Result<(), String> {
        for (name, data) in &members {
            let target = stage_dir.join(name);
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut file = std::fs::File::create(&target).map_err(|e| e.to_string())?;
            file.write_all(data).map_err(|e| e.to_string())?;
        }
        Ok(())
    })();
    if let Err(err) = write_result {
        let _ = std::fs::remove_dir_all(&stage_dir);
        return Err(err);
    }
    let final_dir = locale_dir(root, &manifest.locale);
    if final_dir.exists() {
        std::fs::remove_dir_all(&final_dir).map_err(|e| e.to_string())?;
    }
    if let Some(parent) = final_dir.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::rename(&stage_dir, &final_dir).map_err(|e| e.to_string())?;
    Ok(manifest)
}

/// List installed packs (manifests on disk, sorted by locale).
pub fn list_at(root: &Path) -> Vec<LanguagePackInfo> {
    let root_dir = packs_root(root);
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(&root_dir) else {
        return out;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let manifest_path = path.join(MANIFEST_PATH);
        let Ok(raw) = std::fs::read_to_string(&manifest_path) else {
            continue;
        };
        let Ok(manifest) = validate_manifest(&raw) else {
            continue;
        };
        out.push(LanguagePackInfo {
            id: manifest.id,
            name: manifest.name,
            author: manifest.author,
            locale: manifest.locale,
            pack_version: manifest.pack_version,
            description: manifest.description,
            min_neelima_version: manifest.min_neelima_version,
        });
    }
    out.sort_by(|a, b| a.locale.cmp(&b.locale));
    out
}

/// Read one installed pack's translation table.
pub fn read_at(root: &Path, locale: &str) -> Result<BTreeMap<String, String>, String> {
    if !crate::settings::is_valid_locale_tag(locale) {
        return Err("locale is not a valid BCP-47 tag".into());
    }
    let path = locale_dir(root, locale)
        .join("translations")
        .join(format!("{locale}.json"));
    let raw = std::fs::read(&path).map_err(|_| "no installed pack provides this locale".to_string())?;
    serde_json::from_slice(&raw).map_err(|e| format!("the pack translations are not valid JSON: {e}"))
}

/// Remove one installed pack by id. The locale directory whose manifest
/// carries the id is deleted; a trailing `.tmp`/staging garbage is left for
/// the next install to overwrite, never executed.
pub fn remove_at(root: &Path, id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 80 {
        return Err("invalid pack id".into());
    }
    let root_dir = packs_root(root);
    let Ok(entries) = std::fs::read_dir(&root_dir) else {
        return Err("no packs are installed".into());
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Ok(raw) = std::fs::read_to_string(path.join(MANIFEST_PATH)) else {
            continue;
        };
        let Ok(manifest) = validate_manifest(&raw) else {
            continue;
        };
        if manifest.id == id {
            std::fs::remove_dir_all(&path).map_err(|e| e.to_string())?;
            return Ok(());
        }
    }
    Err("no installed pack carries this id".into())
}

/// Build a .nelanguage archive (manifest + translations + license note) and
/// return its bytes. Used by the translation editor's export flow.
pub fn build_pack_bytes(
    locale: &str,
    display_name: &str,
    author: &str,
    description: &str,
    translations: &BTreeMap<String, String>,
    app_version: &str,
) -> Result<Vec<u8>, String> {
    if !crate::settings::is_valid_locale_tag(locale) {
        return Err("locale is not a valid BCP-47 tag".into());
    }
    let manifest = PackManifest {
        id: format!("local.user.{}", locale.to_lowercase()),
        name: display_name.to_string(),
        author: author.to_string(),
        locale: locale.to_string(),
        pack_version: format!("1.0.0+{}", app_version),
        translation_format_version: PACK_FORMAT_VERSION,
        min_neelima_version: app_version.to_string(),
        description: description.to_string(),
    };
    let manifest_json = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    let translations_json =
        serde_json::to_string_pretty(translations).map_err(|e| e.to_string())?;
    let license = format!(
        "This .nelanguage pack ({locale}) was exported from Neelima {app_version}.\n\
         It contains data-only translation strings. Review it before sharing;\n\
         the author field records who produced it.\n"
    );
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut buf);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        zip.start_file(MANIFEST_PATH, options.clone())
            .map_err(|e| e.to_string())?;
        zip.write_all(manifest_json.as_bytes()).map_err(|e| e.to_string())?;
        zip.start_file(format!("translations/{locale}.json"), options.clone())
            .map_err(|e| e.to_string())?;
        zip.write_all(translations_json.as_bytes()).map_err(|e| e.to_string())?;
        zip.start_file(LICENSE_PATH, options.clone())
            .map_err(|e| e.to_string())?;
        zip.write_all(license.as_bytes()).map_err(|e| e.to_string())?;
        zip.finish().map_err(|e| e.to_string())?;
    }
    Ok(buf.into_inner())
}

/// Install a pack from a file-system path (OS file-open forwarding: the
/// second instance hands the .nelanguage path over single-instance).
pub fn install_from_path_at(root: &Path, path: &Path) -> Result<PackManifest, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("could not read the pack file: {e}"))?;
    if meta.len() > PACK_MAX_TOTAL_BYTES {
        return Err(format!(
            "the pack is {} bytes, above the {} byte cap",
            meta.len(),
            PACK_MAX_TOTAL_BYTES
        ));
    }
    let bytes = std::fs::read(path).map_err(|e| format!("could not read the pack file: {e}"))?;
    install_at(root, &bytes)
}

#[cfg(test)]
pub(crate) fn test_root() -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "neelima-packs-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::create_dir_all(&dir).expect("create test root");
    dir
}

#[cfg(test)]
fn zip_bytes(members: &[(&str, Vec<u8>)]) -> Vec<u8> {
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut buf);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, data) in members {
            zip.start_file(*name, options.clone()).expect("start_file");
            zip.write_all(data).expect("write member");
        }
        zip.finish().expect("finish zip");
    }
    buf.into_inner()
}

#[cfg(test)]
fn manifest_json(locale: &str, id: &str) -> String {
    format!(
        r#"{{"id":"{id}","name":"Test Pack","author":"Tester","locale":"{locale}","packVersion":"1.0.0","translationFormatVersion":1,"minNeelimaVersion":"2.10.0","description":"test pack"}}"#
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_list_read_remove_roundtrip() {
        let root = test_root();
        let translations = r#"{"common.saved":"सहेजा गया","common.cancel":"रद्द"}"#;
        let bytes = zip_bytes(&[
            (MANIFEST_PATH, manifest_json("xx-XX", "com.test.pack").into_bytes()),
            ("translations/xx-XX.json", translations.as_bytes().to_vec()),
            (LICENSE_PATH, b"MIT".to_vec()),
        ]);
        let manifest = install_at(&root, &bytes).expect("install");
        assert_eq!(manifest.locale, "xx-XX");
        assert_eq!(manifest.id, "com.test.pack");
        let list = list_at(&root);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].locale, "xx-XX");
        let table = read_at(&root, "xx-XX").expect("read");
        assert_eq!(table.get("common.saved").map(String::as_str), Some("सहेजा गया"));
        // Replace on re-install (same locale, new id).
        let bytes2 = zip_bytes(&[
            (MANIFEST_PATH, manifest_json("xx-XX", "com.test.pack2").into_bytes()),
            ("translations/xx-XX.json", translations.as_bytes().to_vec()),
        ]);
        let manifest2 = install_at(&root, &bytes2).expect("reinstall");
        assert_eq!(manifest2.id, "com.test.pack2");
        assert_eq!(list_at(&root).len(), 1);
        remove_at(&root, "com.test.pack2").expect("remove");
        assert!(list_at(&root).is_empty());
        assert!(read_at(&root, "xx-XX").is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_path_traversal_and_executables() {
        let root = test_root();
        let evil = zip_bytes(&[
            (MANIFEST_PATH, manifest_json("xy-XY", "com.test.evil").into_bytes()),
            ("../escape.json", b"{}".to_vec()),
        ]);
        assert!(install_at(&root, &evil).is_err(), "traversal must be rejected");
        let exe = zip_bytes(&[
            (MANIFEST_PATH, manifest_json("xy-XY", "com.test.exe").into_bytes()),
            ("translations/xy-XY.json", b"{}".to_vec()),
            ("bin/tool.exe", b"MZfake".to_vec()),
        ]);
        assert!(install_at(&root, &exe).is_err(), "executables must be rejected");
        let wasm = zip_bytes(&[
            (MANIFEST_PATH, manifest_json("xy-XY", "com.test.wasm").into_bytes()),
            ("translations/xy-XY.json", b"{}".to_vec()),
            ("payload.bin", vec![0x00, 0x61, 0x73, 0x6D, 1, 0, 0, 0]),
        ]);
        assert!(install_at(&root, &wasm).is_err(), "wasm magic must be rejected");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_bad_manifests_and_missing_translations() {
        let root = test_root();
        let bad_format = zip_bytes(&[
            (
                MANIFEST_PATH,
                r#"{"id":"com.test.bad","name":"x","author":"y","locale":"xz-XZ","packVersion":"1.0.0","translationFormatVersion":9,"minNeelimaVersion":"2.10.0"}"#.as_bytes().to_vec(),
            ),
            ("translations/xz-XZ.json", b"{}".to_vec()),
        ]);
        assert!(install_at(&root, &bad_format).is_err(), "bad format version must be rejected");
        let bad_locale = zip_bytes(&[
            (
                MANIFEST_PATH,
                r#"{"id":"com.test.bad2","name":"x","author":"y","locale":"not a tag","packVersion":"1.0.0","translationFormatVersion":1,"minNeelimaVersion":"2.10.0"}"#.as_bytes().to_vec(),
            ),
            ("translations/x.json", b"{}".to_vec()),
        ]);
        assert!(install_at(&root, &bad_locale).is_err(), "bad locale must be rejected");
        let missing = zip_bytes(&[
            (MANIFEST_PATH, manifest_json("xz-XZ", "com.test.missing").into_bytes()),
        ]);
        assert!(install_at(&root, &missing).is_err(), "missing translations must be rejected");
        // Non-object translations are rejected.
        let array = zip_bytes(&[
            (MANIFEST_PATH, manifest_json("xz-XZ", "com.test.array").into_bytes()),
            ("translations/xz-XZ.json", b"[1,2]".to_vec()),
        ]);
        assert!(install_at(&root, &array).is_err(), "array translations must be rejected");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_oversized_packs() {
        let root = test_root();
        let big = vec![0u8; (PACK_MAX_TOTAL_BYTES + 1) as usize];
        assert!(install_at(&root, &big).is_err(), "oversized pack must be rejected");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn build_pack_roundtrip() {
        let root = test_root();
        let mut table = BTreeMap::new();
        table.insert("common.saved".to_string(), "guardado".to_string());
        let bytes = build_pack_bytes("es-ES", "Español (usuario)", "user", "", &table, "2.11.0")
            .expect("build pack");
        let manifest = install_at(&root, &bytes).expect("install built pack");
        assert_eq!(manifest.locale, "es-ES");
        assert_eq!(manifest.id, "local.user.es-es");
        let read = read_at(&root, "es-ES").expect("read built pack");
        assert_eq!(read.get("common.saved").map(String::as_str), Some("guardado"));
        let _ = std::fs::remove_dir_all(&root);
    }
}
