//! Hosted API providers (OpenAI, Anthropic, Google Gemini, DeepSeek, NVIDIA,
//! OpenRouter and a user-supplied OpenAI-compatible endpoint).
//!
//! Security boundaries enforced here, not in the UI:
//! - API keys live in `api-credentials.json` as DPAPI-protected blobs, never in
//!   `settings.json`, never in a command response and never in a log line.
//! - Known providers use their fixed catalog host; a caller cannot redirect an
//!   OpenAI key to an arbitrary endpoint by supplying `base_url`.
//! - Custom endpoints must be HTTPS, must not carry userinfo, and every DNS
//!   answer is checked and pinned for the request, so a private/loopback
//!   address is refused and a rebinding second answer cannot swap the
//!   destination. Redirects are disabled.
//! - Requests reuse the same lifecycle registry and streaming events as local
//!   providers, so the agent, approval and transcript paths are unchanged.

use std::collections::BTreeMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot, Notify};
use tauri::Manager;

use crate::providers::{LocalTarget, ScreenshotImage};
use crate::settings::{ApiProviderCfg, ModelRef};

/// Hard cap on configured API providers. Keeps settings, the provider menu and
/// the secrets file bounded.
pub const MAX_API_PROVIDERS: usize = 20;
const MAX_KEY_BYTES: usize = 1024;
const MAX_MODELS: usize = 500;
const MAX_ERROR_BODY: usize = 2048;
/// Hard cap for a non-streaming provider body (model lists and error bodies).
const MAX_HTTP_BODY: usize = 2 * 1024 * 1024;
/// A single SSE line may not exceed this; a provider that never sends a
/// newline must not be able to grow the decoder without bound.
const MAX_SSE_LINE: usize = 256 * 1024;
/// Hard cap for one assistant reply. A runaway stream is ended and reported
/// instead of being accumulated into the agent transcript.
/// Hard cap for one assistant reply. A runaway stream is ended and reported
/// instead of being accumulated into the agent transcript.
const MAX_REPLY_BYTES: usize = 4 * 1024 * 1024;

/// One model discovered for a provider, cached on disk with a last-sync
/// stamp and a staleness marker so the picker never shows a stale list
/// without an explicit refresh.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelRecord {
    pub provider_id: String,
    pub slug: String,
    pub name: String,
    pub synced_at: u64,
    pub stale: bool,
}

/// On-disk model catalogue cache, one file in the app config dir.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ModelCatalogue {
    pub entries: Vec<ModelRecord>,
}

impl ModelCatalogue {
    pub fn entry(&self, provider_id: &str, slug: &str) -> Option<&ModelRecord> {
        self.entries
            .iter()
            .find(|e| e.provider_id == provider_id && e.slug == slug)
    }

    pub fn for_provider(&self, provider_id: &str) -> Vec<&ModelRecord> {
        self.entries
            .iter()
            .filter(|e| e.provider_id == provider_id)
            .collect()
    }

    pub fn is_stale(&self, max_age_secs: u64) -> bool {
        let now = now_secs();
        self.entries.iter().any(|e| {
            e.stale || now.saturating_sub(e.synced_at) > max_age_secs
        })
    }
}

/// Seconds since the UNIX epoch, used for last-sync stamps on catalogue
/// entries so the picker can show freshness and staleness without a network
/// round trip.
pub fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// On-disk cache of discovered models, one file in the app config dir.
/// Entries carry a `synced_at` stamp and a `stale` marker so the picker never
/// presents a stale list as current without an explicit refresh.
pub struct ModelCatalogueStore {
    path: PathBuf,
}

impl ModelCatalogueStore {
    pub fn new(config_dir: &Path) -> Self {
        Self {
            path: config_dir.join("model-catalogue.json"),
        }
    }

    pub fn load(&self) -> Result<ModelCatalogue, String> {
        match std::fs::read(&self.path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|e| format!("the model catalogue could not be read ({e})")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ModelCatalogue::default()),
            Err(e) => Err(format!("the model catalogue could not be read ({e})")),
        }
    }

    pub fn save(&self, catalogue: &ModelCatalogue) -> Result<(), String> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let bytes = serde_json::to_vec(catalogue).map_err(|e| e.to_string())?;
        let tmp = self
            .path
            .with_extension(format!("json.{}.tmp", uuid::Uuid::new_v4().simple()));
        use std::io::Write as _;
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        let mut handle = match options.open(&tmp) {
            Ok(handle) => handle,
            Err(e) => return Err(format!("could not create the model catalogue: {e}")),
        };
        if let Err(e) = handle.write_all(&bytes).and_then(|_| handle.sync_all()) {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("could not write the model catalogue: {e}"));
        }
        drop(handle);
        if let Err(e) = std::fs::rename(&tmp, &self.path) {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("could not replace the model catalogue: {e}"));
        }
        Ok(())
    }

    /// Stamp every entry for `provider_id` with the current time and clear its
    /// staleness marker, then persist.
    pub fn mark_synced(
        &self,
        provider_id: &str,
        catalogue: &mut ModelCatalogue,
    ) -> Result<(), String> {
        let now = now_secs();
        for entry in catalogue.entries.iter_mut() {
            if entry.provider_id == provider_id {
                entry.synced_at = now;
                entry.stale = false;
            }
        }
        self.save(catalogue)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApiKind {
    OpenAi,
    Anthropic,
    Google,
    DeepSeek,
    Nvidia,
    OpenRouter,
    Custom,
}

impl ApiKind {
    pub fn parse(value: &str) -> Result<Self, String> {
        match value.trim() {
            "openai" => Ok(Self::OpenAi),
            "anthropic" => Ok(Self::Anthropic),
            "google" => Ok(Self::Google),
            "deepseek" => Ok(Self::DeepSeek),
            "nvidia" | "nvidia-nim" => Ok(Self::Nvidia),
            "openrouter" | "open-router" => Ok(Self::OpenRouter),
            "custom" => Ok(Self::Custom),
            other => Err(format!(
                "unknown API provider kind '{other}' — expected openai, anthropic, google, deepseek, nvidia, openrouter or custom"
            )),
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::OpenAi => "openai",
            Self::Anthropic => "anthropic",
            Self::Google => "google",
            Self::DeepSeek => "deepseek",
            Self::Nvidia => "nvidia",
            Self::OpenRouter => "openrouter",
            Self::Custom => "custom",
        }
    }

    /// Catalog host for a known provider. `None` means the user must supply a
    /// base URL. This is deliberately not user-overridable: it prevents a
    /// stored key from being sent to a different host.
    fn catalog_base(&self) -> Option<&'static str> {
        match self {
            Self::OpenAi => Some("https://api.openai.com/v1"),
            Self::Anthropic => Some("https://api.anthropic.com/v1"),
            Self::Google => Some("https://generativelanguage.googleapis.com/v1beta"),
            Self::DeepSeek => Some("https://api.deepseek.com/v1"),
            Self::Nvidia => Some("https://integrate.api.nvidia.com/v1"),
            Self::OpenRouter => Some("https://openrouter.ai/api/v1"),
            Self::Custom => None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct CatalogEntry {
    pub slug: &'static str,
    pub name: &'static str,
    pub kind: &'static str,
    pub base_url: &'static str,
    pub key_hint: &'static str,
}

pub const CATALOG: &[CatalogEntry] = &[
    CatalogEntry {
        slug: "openai",
        name: "OpenAI API",
        kind: "openai",
        base_url: "https://api.openai.com/v1",
        key_hint: "OpenAI API key (starts with sk-)",
    },
    CatalogEntry {
        slug: "anthropic",
        name: "Anthropic API",
        kind: "anthropic",
        base_url: "https://api.anthropic.com/v1",
        key_hint: "Anthropic API key (starts with sk-ant-)",
    },
    CatalogEntry {
        slug: "google",
        name: "Google Gemini API",
        kind: "google",
        base_url: "https://generativelanguage.googleapis.com/v1beta",
        key_hint: "Google AI Studio API key",
    },
    CatalogEntry {
        slug: "deepseek",
        name: "DeepSeek API",
        kind: "deepseek",
        base_url: "https://api.deepseek.com/v1",
        key_hint: "DeepSeek API key",
    },
    CatalogEntry {
        slug: "nvidia",
        name: "NVIDIA API",
        kind: "nvidia",
        base_url: "https://integrate.api.nvidia.com/v1",
        key_hint: "NVIDIA API key (starts with nvapi-)",
    },
    CatalogEntry {
        slug: "openrouter",
        name: "OpenRouter",
        kind: "openrouter",
        base_url: "https://openrouter.ai/api/v1",
        key_hint: "OpenRouter API key (starts with sk-or-v1-)",
    },
    CatalogEntry {
        slug: "custom",
        name: "Custom OpenAI-compatible",
        kind: "custom",
        base_url: "",
        key_hint: "API key for your endpoint",
    },
];

/// Canonical endpoint for a config. Known providers always resolve to their
/// catalog URL, whatever `base_url` a hand-edited settings file contains.
pub fn effective_base_url(cfg: &ApiProviderCfg) -> Result<String, String> {
    let kind = ApiKind::parse(&cfg.kind)?;
    match kind.catalog_base() {
        Some(base) => Ok(base.to_string()),
        None => {
            let raw = cfg
                .base_url
                .as_deref()
                .ok_or("a custom API endpoint needs a base URL")?;
            validate_custom_base_url(raw)
        }
    }
}

/// Identity of an endpoint. Used to notice that a saved key must not follow a
/// provider whose kind or host changed.
pub fn endpoint_identity(cfg: &ApiProviderCfg) -> String {
    let base = effective_base_url(cfg).unwrap_or_default();
    format!("{}|{base}", cfg.kind)
}

/// Static checks for a custom endpoint. Kept separate from DNS resolution so
/// the risky host rules are unit-testable without a network.
pub fn validate_custom_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("a custom API endpoint needs a base URL".into());
    }
    let parsed = tauri::Url::parse(trimmed)
        .map_err(|_| "the custom endpoint is not a valid URL".to_string())?;
    // `scripts/mock-api-server.mjs` runs over plain HTTP on the loopback port so
    // "Test connection" can be exercised without a certificate. That is a
    // debug-build affordance only: a release build accepts HTTPS and nothing
    // else, and even a debug build accepts loopback addresses only.
    let dev_loopback = dev_loopback_endpoint(&parsed);
    if parsed.scheme() != "https" && !dev_loopback {
        return Err("the custom endpoint must use HTTPS".into());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("the custom endpoint must not contain a username or password".into());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("the custom endpoint must not contain a query string or fragment".into());
    }
    if parsed.port() == Some(0) {
        return Err("the custom endpoint port must not be zero".into());
    }
    let host = parsed.host_str().ok_or("the custom endpoint has no host")?;
    if host.len() > 253 || host.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("the custom endpoint host is invalid".into());
    }
    let lower = host.trim_end_matches('.').to_ascii_lowercase();
    if !dev_loopback {
        if lower == "localhost"
            || lower.ends_with(".localhost")
            || lower.ends_with(".local")
            || lower.ends_with(".internal")
        {
            return Err("the custom endpoint must be a public HTTPS host, not a local name".into());
        }
    }
    // `Url` renders IPv6 hosts with brackets; strip them before parsing.
    let bare = lower.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = bare.parse::<IpAddr>() {
        if !ip_is_public(ip) && !(dev_loopback && ip.is_loopback()) {
            return Err(
                "the custom endpoint must not point at a private, loopback or link-local address"
                    .into(),
            );
        }
    }
    // Normalize only the trailing slash; the path is meaningful ("/v1").
    Ok(trimmed.trim_end_matches('/').to_string())
}

/// True for the bundled mock API only: a debug build, plain HTTP, and a
/// loopback host. Every other shape stays subject to the HTTPS/public-host
/// rules above.
pub fn dev_loopback_endpoint(parsed: &tauri::Url) -> bool {
    if !cfg!(debug_assertions) || parsed.scheme() != "http" {
        return false;
    }
    parsed
        .host_str()
        .map(|host| {
            let bare = host.trim_start_matches('[').trim_end_matches(']');
            bare.eq_ignore_ascii_case("localhost")
                || bare
                    .parse::<IpAddr>()
                    .map(|ip| ip.is_loopback())
                    .unwrap_or(false)
        })
        .unwrap_or(false)
}

pub(crate) fn ip_is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => ipv4_is_public(v4),
        IpAddr::V6(v6) => ipv6_is_public(v6),
    }
}

fn ipv4_is_public(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_unspecified()
        || ip.is_multicast()
        || o[0] == 0
        // Carrier-grade NAT 100.64.0.0/10.
        || (o[0] == 100 && (64..=127).contains(&o[1]))
        // IETF protocol assignments / documentation ranges.
        || (o[0] == 192 && o[1] == 0 && o[2] == 0)
        // TEST-NET-1 documentation range.
        || (o[0] == 192 && o[1] == 0 && o[2] == 2)
        || (o[0] == 198 && (o[1] == 18 || o[1] == 19))
        || (o[0] == 198 && o[1] == 51 && o[2] == 100)
        || (o[0] == 203 && o[1] == 0 && o[2] == 113)
        || o[0] >= 240)
}

fn ipv6_is_public(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return ipv4_is_public(v4);
    }
    let s = ip.segments();
    !(ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        || (s[0] & 0xfe00) == 0xfc00 // unique local fc00::/7
        || (s[0] & 0xffc0) == 0xfe80 // link-local fe80::/10
        || (s[0] == 0x2001 && s[1] == 0x0db8)) // documentation
}

pub fn validate_api_key(key: &str) -> Result<String, String> {
    let trimmed = key.trim();
    if trimmed.len() < 8 {
        return Err("the API key looks too short".into());
    }
    if trimmed.len() > MAX_KEY_BYTES {
        return Err(format!("the API key must be at most {MAX_KEY_BYTES} bytes"));
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("the API key must not contain whitespace or control characters".into());
    }
    Ok(trimmed.to_string())
}

pub fn is_safe_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    (8..=48).contains(&bytes.len())
        && bytes
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || *b == b'-' || *b == b'_')
}

/// Validate and normalize a provider config before it is persisted or used.
pub fn validate_config(mut cfg: ApiProviderCfg) -> Result<ApiProviderCfg, String> {
    if !is_safe_id(&cfg.id) {
        return Err("the provider ID is invalid".into());
    }
    let kind = ApiKind::parse(&cfg.kind)?;
    cfg.kind = kind.as_str().to_string();

    let name = cfg.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 60 {
        return Err("the provider name must be 1–60 characters".into());
    }
    if name.chars().any(char::is_control) {
        return Err("the provider name must not contain control characters".into());
    }
    cfg.name = name;

    let base = effective_base_url(&cfg)?;
    cfg.base_url = Some(base);

    let mut models = BTreeMap::new();
    for (mode, mref) in std::mem::take(&mut cfg.models) {
        let mode = mode.trim();
        if mode.is_empty() || mode.chars().count() > 32 {
            return Err("the mode name is invalid".into());
        }
        let slug = mref.slug.trim();
        if slug.is_empty() {
            continue; // no selection for this mode
        }
        if slug.chars().count() > 160
            || slug.contains("..")
            || slug.chars().any(|c| {
                c.is_control()
                    || c.is_whitespace()
                    || !(c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | '/' | ':'))
            })
        {
            return Err("the model name is invalid".into());
        }
        let thinking = if let Some(t) = &mref.thinking {
            let t = t.trim();
            if t.is_empty() || t.chars().count() > 64 || t.chars().any(char::is_control) {
                return Err(format!("mode {mode}: the thinking profile is invalid").into());
            }
            Some(t.to_string())
        } else {
            None
        };
        models.insert(mode.to_string(), ModelRef { slug: slug.to_string(), thinking });
    }
    cfg.models = models;
    if let Some(tokens) = cfg.max_tokens {
        if !(256..=65_536).contains(&tokens) {
            return Err("max output tokens must be 256–65536".into());
        }
    }
    if let Some(secs) = cfg.timeout_secs {
        if !(30..=1_800).contains(&secs) {
            return Err("the reply timeout must be 30–1800 seconds".into());
        }
    }
    Ok(cfg)
}

/// Redacted view safe to return to the UI. It never contains the key.
pub fn redacted(cfg: &ApiProviderCfg, has_key: bool) -> Value {
    json!({
        "id": cfg.id,
        "kind": cfg.kind,
        "name": cfg.name,
        "base_url": cfg.base_url,
        "model": cfg.models.values().next().map(|m| m.slug.as_str()),
        "max_tokens": cfg.max_tokens,
        "timeout_secs": cfg.timeout_secs,
        "has_key": has_key,
    })
}

// ---------------------------------------------------------------------------
// Encrypted key storage (Windows DPAPI)
// ---------------------------------------------------------------------------

static KEY_STORE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Default, Serialize, Deserialize)]
struct KeyFile {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    keys: BTreeMap<String, String>,
    /// Endpoint identity the key was saved for. A hand-edited settings file
    /// (or a provider whose kind/endpoint changed) must not be able to make a
    /// stored key follow a different host.
    #[serde(default)]
    identities: BTreeMap<String, String>,
}

/// `api-credentials.json` in the app config dir. Each value is a hex-encoded
/// DPAPI blob encrypted for the current Windows user.
pub struct ApiKeyStore {
    path: PathBuf,
}

impl ApiKeyStore {
    pub fn new(config_dir: &Path) -> Self {
        Self {
            path: config_dir.join("api-credentials.json"),
        }
    }

    fn read_file(&self) -> Result<KeyFile, String> {
        if let Ok(meta) = std::fs::metadata(&self.path) {
            if meta.len() > 1024 * 1024 {
                return Err(format!(
                    "the API-credential file is unexpectedly large ({}). Remove it and re-enter the affected API keys.",
                    self.path.display()
                ));
            }
        }
        let bytes = match std::fs::read(&self.path) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(KeyFile::default()),
            Err(e) => {
                return Err(format!(
                    "the API-credential file could not be read ({}): {e}",
                    self.path.display()
                ))
            }
        };
        serde_json::from_slice(&bytes).map_err(|_| {
            format!(
                "the API-credential file is unreadable ({}). Remove it and re-enter the affected API keys.",
                self.path.display()
            )
        })
    }

    fn write_file(&self, file: &KeyFile) -> Result<(), String> {
        use std::io::Write as _;

        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let bytes = serde_json::to_vec(file).map_err(|e| e.to_string())?;
        // A fresh, unpredictable temp name created with `create_new` prevents a
        // pre-existing symlink/hardlink at a predictable temp path from being
        // followed during the write.
        let tmp = self
            .path
            .with_extension(format!("json.{}.tmp", uuid::Uuid::new_v4().simple()));
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        let mut handle = match options.open(&tmp) {
            Ok(handle) => handle,
            Err(e) => return Err(format!("could not create the credential file: {e}")),
        };
        if let Err(e) = handle.write_all(&bytes).and_then(|_| handle.sync_all()) {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("could not write the credential file: {e}"));
        }
        drop(handle);
        if let Err(e) = std::fs::rename(&tmp, &self.path) {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("could not replace the credential file: {e}"));
        }
        Ok(())
    }

    /// True only when a key exists AND was saved for this exact endpoint.
    pub fn has(&self, id: &str, identity: &str) -> Result<bool, String> {
        let _guard = KEY_STORE_LOCK
            .lock()
            .map_err(|_| "key store lock poisoned")?;
        let file = self.read_file()?;
        Ok(file.keys.contains_key(id)
            && file.identities.get(id).map(|saved| saved == identity) == Some(true))
    }

    pub fn get(&self, id: &str, identity: &str) -> Result<Option<String>, String> {
        let _guard = KEY_STORE_LOCK
            .lock()
            .map_err(|_| "key store lock poisoned")?;
        let file = self.read_file()?;
        let Some(encoded) = file.keys.get(id) else {
            return Ok(None);
        };
        match file.identities.get(id) {
            Some(saved) if saved == identity => {}
            Some(_) => {
                return Err(
                    "the saved API key was issued for a different endpoint; re-enter it in Settings → Providers → API providers"
                        .into(),
                )
            }
            None => {
                return Err(
                    "the saved API key has no endpoint binding; re-enter it in Settings → Providers → API providers"
                        .into(),
                )
            }
        }
        let blob = from_hex(encoded)?;
        let plain = unprotect(&blob)?;
        String::from_utf8(plain)
            .map(Some)
            .map_err(|_| "the saved API key is not valid UTF-8".into())
    }

    pub fn set(&self, id: &str, key: &str, identity: &str) -> Result<(), String> {
        let _guard = KEY_STORE_LOCK
            .lock()
            .map_err(|_| "key store lock poisoned")?;
        let mut file = self.read_file()?;
        let blob = protect(key.as_bytes())?;
        file.version = 2;
        file.keys.insert(id.to_string(), to_hex(&blob));
        file.identities.insert(id.to_string(), identity.to_string());
        self.write_file(&file)
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        let _guard = KEY_STORE_LOCK
            .lock()
            .map_err(|_| "key store lock poisoned")?;
        let mut file = self.read_file()?;
        let had_key = file.keys.remove(id).is_some();
        let had_identity = file.identities.remove(id).is_some();
        if had_key || had_identity {
            self.write_file(&file)?;
        }
        Ok(())
    }
}

fn to_hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(DIGITS[(byte >> 4) as usize] as char);
        out.push(DIGITS[(byte & 0x0f) as usize] as char);
    }
    out
}

fn from_hex(text: &str) -> Result<Vec<u8>, String> {
    if text.len() % 2 != 0 || text.len() > 64 * 1024 {
        return Err("the saved API-credential blob is malformed".into());
    }
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for pair in bytes.chunks(2) {
        let hi = (pair[0] as char)
            .to_digit(16)
            .ok_or("the saved API-credential blob is malformed")?;
        let lo = (pair[1] as char)
            .to_digit(16)
            .ok_or("the saved API-credential blob is malformed")?;
        out.push(((hi << 4) | lo) as u8);
    }
    Ok(out)
}

#[cfg(windows)]
pub(crate) fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: plain.len() as u32,
        pbData: plain.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptProtectData(
            &input,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(format!(
            "Windows could not encrypt the API key: {}",
            std::io::Error::last_os_error()
        ));
    }
    let bytes =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        LocalFree(output.pbData as _);
    }
    Ok(bytes)
}

#[cfg(windows)]
pub(crate) fn unprotect(blob: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: blob.len() as u32,
        pbData: blob.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(format!(
            "Windows could not decrypt the saved API key: {}",
            std::io::Error::last_os_error()
        ));
    }
    let bytes =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        LocalFree(output.pbData as _);
    }
    Ok(bytes)
}

#[cfg(not(windows))]
pub(crate) fn protect(_plain: &[u8]) -> Result<Vec<u8>, String> {
    Err("secure API-key storage is implemented with Windows DPAPI in this build".into())
}

#[cfg(not(windows))]
pub(crate) fn unprotect(_blob: &[u8]) -> Result<Vec<u8>, String> {
    Err("secure API-key storage is implemented with Windows DPAPI in this build".into())
}

// ---------------------------------------------------------------------------
// HTTP: endpoint pinning, model discovery, error classification
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct ApiProbe {
    pub status: String,
    pub message: String,
    pub models: Vec<String>,
    pub http_status: Option<u16>,
}

impl ApiProbe {
    fn failure(status: &str, message: impl Into<String>, http_status: Option<u16>) -> Self {
        Self {
            status: status.to_string(),
            message: message.into(),
            models: Vec::new(),
            http_status,
        }
    }
}

/// Build an HTTPS client for `base`, rejecting private/loopback DNS answers and
/// pinning the resolved address for this client. A per-request client keeps the
/// pinning scoped to one call instead of trusting a DNS lookup made earlier.
pub(crate) async fn safe_client(base: &str, timeout_secs: u64) -> Result<(reqwest::Client, String), String> {
    let parsed = tauri::Url::parse(base).map_err(|_| "the API endpoint is not a valid URL")?;
    // The bundled mock API is the one exception to HTTPS-only, and only in a
    // debug build on a loopback host; see `dev_loopback_endpoint`.
    let dev_loopback = dev_loopback_endpoint(&parsed);
    if parsed.scheme() != "https" && !dev_loopback {
        return Err("API endpoints must use HTTPS".into());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("API endpoints must not contain a username or password".into());
    }
    let host = parsed
        .host_str()
        .ok_or("the API endpoint has no host")?
        .to_string();
    let dns_host = host.trim_start_matches('[').trim_end_matches(']');
    let port = parsed
        .port_or_known_default()
        .unwrap_or(if dev_loopback { 80 } else { 443 });
    let addrs: Vec<SocketAddr> = tokio::net::lookup_host((dns_host, port))
        .await
        .map_err(|_| format!("could not resolve the API host '{host}'"))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("the API host '{host}' did not resolve"));
    }
    if let Some(bad) = addrs
        .iter()
        .find(|addr| !ip_is_public(addr.ip()) && !(dev_loopback && addr.ip().is_loopback()))
    {
        return Err(format!(
            "the API host '{host}' resolves to a non-public address ({}), so Neelima refused the request",
            bad.ip()
        ));
    }
    let client = reqwest::Client::builder()
        .https_only(!dev_loopback)
        .redirect(reqwest::redirect::Policy::none())
        // A system/environment proxy would bypass the DNS pin above and send
        // the request (and the provider key) somewhere else. API traffic goes
        // directly to the pinned address.
        .no_proxy()
        .timeout(Duration::from_secs(timeout_secs.clamp(30, 1_800)))
        .resolve(dns_host, addrs[0])
        .build()
        .map_err(|e| format!("could not prepare the HTTPS client: {e}"))?;
    Ok((client, base.trim_end_matches('/').to_string()))
}

pub(crate) fn auth_request(
    request: reqwest::RequestBuilder,
    kind: ApiKind,
    key: &str,
) -> reqwest::RequestBuilder {
    match kind {
        ApiKind::OpenAi
        | ApiKind::DeepSeek
        | ApiKind::Nvidia
        | ApiKind::OpenRouter
        | ApiKind::Custom => request.bearer_auth(key),
        ApiKind::Anthropic => request
            .header("x-api-key", key)
            .header("anthropic-version", "2023-06-01"),
        ApiKind::Google => request.header("x-goog-api-key", key),
    }
}

pub(crate) fn describe_http_error(code: u16, body: &[u8]) -> String {
    let snippet = String::from_utf8_lossy(&body[..body.len().min(MAX_ERROR_BODY)]);
    let lower = snippet.to_ascii_lowercase();
    let reason = if code == 401 || code == 403 {
        "the provider rejected the API key (check it in Settings → Providers → API providers)"
    } else if code == 402 || lower.contains("insufficient_quota") || lower.contains("billing") {
        "the provider reports a billing or quota problem"
    } else if code == 429 {
        "the provider is rate limiting or the quota is exhausted"
    } else if code == 404 {
        "the model or endpoint was not found"
    } else if code >= 500 {
        "the provider had a server error"
    } else {
        "the provider returned an error"
    };
    format!("API request failed ({code}): {reason}")
}

fn probe_from_http(code: u16, body: &[u8]) -> ApiProbe {
    let lower =
        String::from_utf8_lossy(&body[..body.len().min(MAX_ERROR_BODY)]).to_ascii_lowercase();
    let (status, message) = if code == 401 {
        ("invalid_key", "The provider rejected this API key.")
    } else if code == 403 {
        (
            "forbidden",
            "The provider refused access for this key, region or plan.",
        )
    } else if code == 402 {
        (
            "billing_required",
            "The provider reports that billing or credit is required.",
        )
    } else if code == 429 {
        // OpenAI reports exhausted credit as HTTP 429 with
        // `insufficient_quota`; keep that distinct from a transient rate limit.
        if lower.contains("quota") {
            (
                "quota_exhausted",
                "The provider reports that the quota is exhausted.",
            )
        } else {
            (
                "rate_limited",
                "The provider is rate limiting requests. Try again later.",
            )
        }
    } else if lower.contains("insufficient_quota") {
        (
            "quota_exhausted",
            "The provider reports that the quota is exhausted.",
        )
    } else if code >= 500 {
        (
            "provider_error",
            "The provider had a server error. Try again later.",
        )
    } else {
        (
            "provider_error",
            "The provider returned an unexpected response.",
        )
    };
    ApiProbe::failure(status, message, Some(code))
}

/// Validate credentials and list the models the provider exposes.
pub async fn probe_models(cfg: &ApiProviderCfg, key: &str) -> ApiProbe {
    let kind = match ApiKind::parse(&cfg.kind) {
        Ok(kind) => kind,
        Err(e) => return ApiProbe::failure("config", e, None),
    };
    let base = match effective_base_url(cfg) {
        Ok(base) => base,
        Err(e) => return ApiProbe::failure("config", e, None),
    };
    let (client, base) = match safe_client(&base, 60).await {
        Ok(values) => values,
        Err(e) => return ApiProbe::failure("network_error", e, None),
    };
    let request = auth_request(client.get(format!("{base}/models")), kind, key);
    let response = match request.send().await {
        Ok(response) => response,
        Err(e) => {
            return ApiProbe::failure(
                "network_error",
                format!("Could not reach the provider: {}", bounded(&e.to_string())),
                None,
            )
        }
    };
    let code = response.status().as_u16();
    let body = match read_bounded(response, MAX_HTTP_BODY).await {
        Ok(body) => body,
        Err(e) => {
            return ApiProbe::failure(
                "network_error",
                format!("The provider response could not be read: {e}"),
                Some(code),
            )
        }
    };
    if !(200..300).contains(&code) {
        return probe_from_http(code, &body);
    }
    match parse_models(kind, &body) {
        Ok(models) => ApiProbe {
            status: "connected".into(),
            message: if models.is_empty() {
                "Connected, but the provider listed no models.".into()
            } else {
                format!("Connected — {} model(s) available.", models.len())
            },
            models,
            http_status: Some(code),
        },
        Err(e) => ApiProbe::failure("provider_error", e, Some(code)),
    }
}

fn parse_models(kind: ApiKind, body: &[u8]) -> Result<Vec<String>, String> {
    let value: Value = serde_json::from_slice(body)
        .map_err(|_| "the provider returned a non-JSON model list".to_string())?;
    let mut models: Vec<String> = match kind {
        ApiKind::OpenAi
        | ApiKind::DeepSeek
        | ApiKind::Nvidia
        | ApiKind::OpenRouter
        | ApiKind::Custom
        | ApiKind::Anthropic => value["data"]
            .as_array()
            .map(|items| {
                items
                    .iter()
                    .filter_map(|item| item["id"].as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default(),
        ApiKind::Google => value["models"]
            .as_array()
            .map(|items| {
                items
                    .iter()
                    .filter(|item| {
                        item["supportedGenerationMethods"]
                            .as_array()
                            .map(|methods| {
                                methods
                                    .iter()
                                    .any(|m| m.as_str() == Some("generateContent"))
                            })
                            .unwrap_or(true)
                    })
                    .filter_map(|item| item["name"].as_str())
                    .map(|name| name.trim_start_matches("models/").to_string())
                    .collect()
            })
            .unwrap_or_default(),
    };
    models.retain(|m| !m.is_empty() && !m.chars().any(char::is_control));
    models.sort();
    models.dedup();
    models.truncate(MAX_MODELS);
    Ok(models)
}

pub(crate) fn bounded(message: &str) -> String {
    message.chars().take(300).collect()
}

/// Read a non-streaming body with a hard byte cap. `Response::bytes()` reads
/// whatever the peer sends; a hostile or broken endpoint could otherwise make
/// Neelima allocate an unbounded buffer before parsing it.
async fn read_bounded(response: reqwest::Response, limit: usize) -> Result<Vec<u8>, String> {
    if let Some(length) = response.content_length() {
        if length > limit as u64 {
            return Err(format!(
                "the provider response exceeded the {limit}-byte limit"
            ));
        }
    }
    let mut stream = response.bytes_stream();
    let mut body = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("provider response: {}", bounded(&e.to_string())))?;
        if body.len() + chunk.len() > limit {
            return Err(format!(
                "the provider response exceeded the {limit}-byte limit"
            ));
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

// ---------------------------------------------------------------------------
// Chat client
// ---------------------------------------------------------------------------

/// Same shape as `LocalProvider`: queue a user turn, then stream the reply in
/// `wait_reply` and report the shared request lifecycle.
#[derive(Clone)]
pub struct ApiProvider {
    target: LocalTarget,
    cfg: ApiProviderCfg,
    /// Mode whose model is used for requests (`coding`, `study`, …).
    mode: String,
    key: String,
    base: String,
    messages: Arc<Mutex<Vec<Value>>>,
    current_request: Arc<Mutex<Option<String>>>,
}

impl ApiProvider {
    pub fn new(
        target: LocalTarget,
        cfg: ApiProviderCfg,
        key: String,
        mode: impl Into<String>,
    ) -> Result<Self, String> {
        let cfg = validate_config(cfg)?;
        let base = effective_base_url(&cfg)?;
        let mode = mode.into();
        if !cfg.models.contains_key(&mode) && cfg.models.is_empty() {
            return Err(
                "no model selected for this API provider — choose one in Settings → Providers → API providers"
                    .into(),
            );
        }
        Ok(Self {
            target,
            cfg,
            mode,
            key,
            base,
            messages: Arc::new(Mutex::new(Vec::new())),
            current_request: Arc::new(Mutex::new(None)),
        })
    }

    pub fn provider_id(&self) -> String {
        format!("api:{}", self.cfg.id)
    }

    fn model_slug(&self) -> String {
        self.cfg
            .models
            .get(&self.mode)
            .map(|m| m.slug.clone())
            .or_else(|| self.cfg.models.values().next().map(|m| m.slug.clone()))
            .unwrap_or_default()
    }

    pub fn describe(&self) -> String {
        format!(
            "api:{} {} [{}] mode={}",
            self.cfg.kind,
            self.cfg.base_url.as_deref().unwrap_or("(no endpoint)"),
            self.model_slug(),
            self.mode
        )
    }

    fn emit_state(&self, request_id: &str, next: &str, category: Option<&str>) {
        let registry = self.target.registry();
        if let Some(record) = registry.transition(request_id, next, category) {
            self.target
                .emit(crate::request::request_event_payload(&record, category));
        }
    }

    fn begin_request(&self, request_id: &str, task_id: &str) {
        let registry = self.target.registry();
        if registry.begin(request_id, &self.provider_id(), Some(task_id), None) {
            if let Some(record) = registry.snapshot_record(request_id) {
                self.target
                    .emit(crate::request::request_event_payload(&record, None));
            }
        }
    }

    /// Keep the preamble and a bounded recent window.
    fn prune_messages(&self) {
        const MAX_CHARS: usize = 96_000;
        let mut msgs = self.messages.lock().unwrap();
        if msgs.is_empty() {
            return;
        }
        let mut total: usize = msgs
            .iter()
            .map(|m| m["content"].as_str().map(str::len).unwrap_or(0))
            .sum();
        let mut idx = 1;
        while idx < msgs.len() && total > MAX_CHARS {
            total -= msgs[idx]["content"].as_str().map(str::len).unwrap_or(0);
            idx += 1;
        }
        if idx > 1 {
            msgs.drain(1..idx);
            msgs.insert(
                1,
                json!({
                    "role": "system",
                    "content": "[older context pruned to stay within the API provider window]"
                }),
            );
        }
    }

    pub async fn send(
        &mut self,
        task_id: &str,
        text: &crate::outbound::Reviewed,
    ) -> Result<(), String> {
        self.send_with_images(task_id, text, &[]).await
    }

    /// Queue one user message, optionally with screenshot images. Images stay
    /// attached to this message; `build_chat_request` serialises them in each
    /// provider family's multimodal format.
    pub async fn send_with_images(
        &mut self,
        task_id: &str,
        text: &crate::outbound::Reviewed,
        images: &[ScreenshotImage],
    ) -> Result<(), String> {
        let text = text.as_str();
        let request_id = format!(
            "{task_id}.{}",
            &uuid::Uuid::new_v4().simple().to_string()[..8]
        );
        *self.current_request.lock().unwrap() = Some(request_id.clone());
        self.begin_request(&request_id, task_id);
        let mut message = json!({"role": "user", "content": text});
        if !images.is_empty() {
            message["images"] = json!(images);
        }
        self.messages.lock().unwrap().push(message);
        self.prune_messages();
        Ok(())
    }

    pub async fn wait_reply(&mut self, cancel: Arc<Notify>) -> Result<String, String> {
        let request_id = self
            .current_request
            .lock()
            .unwrap()
            .clone()
            .ok_or("no request in flight — nothing was sent")?;
        let model = self.model_slug();
        if model.is_empty() {
            self.emit_state(&request_id, crate::request::REQUEST_FAILED, Some("config"));
            return Err(
                format!("no model selected for mode \"{}\" — choose one in Settings → Providers → API providers", self.mode)
            );
        }
        let kind = ApiKind::parse(&self.cfg.kind)?;
        let (client, base) =
            match safe_client(&self.base, self.cfg.timeout_secs.unwrap_or(600)).await {
                Ok(values) => values,
                Err(e) => {
                    self.emit_state(
                        &request_id,
                        crate::request::REQUEST_FAILED,
                        Some("network_error"),
                    );
                    return Err(e);
                }
            };
        // Phase B2: aggregate review over the whole conversation, right before
        // serialisation. A split credential is visible only here.
        {
            let msgs = self.messages.lock().unwrap();
            let contents: Vec<&str> = msgs
                .iter()
                .map(|m| m["content"].as_str().unwrap_or_default())
                .collect();
            if let Err(e) = crate::outbound::authorize_conversation(&contents) {
                self.emit_state(
                    &request_id,
                    crate::request::REQUEST_FAILED,
                    Some("outbound_policy"),
                );
                return Err(e);
            }
        }
        let (path, body) = build_chat_request(
            kind,
            &model,
            &self.messages.lock().unwrap(),
            self.cfg.max_tokens,
        );
        let url = format!("{base}{path}");
        let key = self.key.clone();
        self.emit_state(&request_id, crate::request::REQUEST_SUBMITTING, None);

        let (tx, mut rx) = mpsc::channel::<String>(64);
        let (ack_tx, mut ack_rx) = oneshot::channel::<()>();
        let handle = tokio::spawn(async move {
            let request = auth_request(client.post(&url).json(&body), kind, &key);
            let response = request
                .send()
                .await
                .map_err(|e| format!("cannot reach provider: {}", bounded(&e.to_string())))?;
            if !response.status().is_success() {
                let code = response.status().as_u16();
                let bytes = response.bytes().await.unwrap_or_default();
                return Err(describe_http_error(code, &bytes));
            }
            let _ = ack_tx.send(());
            let mut stream = response.bytes_stream();
            let mut decoder = LineDecoder::default();
            while let Some(chunk) = stream.next().await {
                let chunk =
                    chunk.map_err(|e| format!("provider stream: {}", bounded(&e.to_string())))?;
                for line in decoder.push(&chunk)? {
                    if let Some(text) = api_stream_delta(kind, &line)? {
                        tx.send(text)
                            .await
                            .map_err(|_| "API response receiver closed".to_string())?;
                    }
                }
            }
            if let Some(line) = decoder.finish()? {
                if let Some(text) = api_stream_delta(kind, &line)? {
                    tx.send(text)
                        .await
                        .map_err(|_| "API response receiver closed".to_string())?;
                }
            }
            Ok::<(), String>(())
        });

        let timeout = tokio::time::sleep(Duration::from_secs(self.cfg.timeout_secs.unwrap_or(600)));
        tokio::pin!(timeout);
        let registry = self.target.registry();
        let provider_id = self.provider_id();
        let emit_chunk = |text: String| {
            if registry.is_streaming_allowed(&request_id) {
                self.target.emit(json!({
                    "kind": "assistant-stream",
                    "text": text,
                    "request_id": request_id,
                    "provider": provider_id,
                }));
            }
        };

        let mut reply = String::new();
        let mut submitted = false;
        let mut streaming = false;
        let mut ack_done = false;
        let mut pending_emit = String::new();
        let mut last_emit = std::time::Instant::now();
        loop {
            tokio::select! {
                biased;
                ack = &mut ack_rx, if !ack_done => {
                    ack_done = true;
                    if ack.is_ok() {
                        submitted = true;
                        self.emit_state(&request_id, crate::request::REQUEST_SUBMITTED, None);
                    }
                }
                item = rx.recv() => {
                    match item {
                        Some(chunk) => {
                            if !submitted {
                                submitted = true;
                                self.emit_state(&request_id, crate::request::REQUEST_SUBMITTED, None);
                            }
                            if !streaming {
                                streaming = true;
                                self.emit_state(&request_id, crate::request::REQUEST_STREAMING, None);
                            }
                            if reply.len() + chunk.len() > MAX_REPLY_BYTES {
                                handle.abort();
                                self.emit_state(
                                    &request_id,
                                    crate::request::REQUEST_FAILED,
                                    Some("provider_error"),
                                );
                                return Err(format!(
                                    "the API reply exceeded the {MAX_REPLY_BYTES}-byte limit"
                                ));
                            }
                            reply.push_str(&chunk);
                            pending_emit.push_str(&chunk);
                            if last_emit.elapsed() > Duration::from_millis(120) {
                                emit_chunk(std::mem::take(&mut pending_emit));
                                last_emit = std::time::Instant::now();
                            }
                        }
                        None => break,
                    }
                }
                _ = cancel.notified() => {
                    handle.abort();
                    self.emit_state(&request_id, crate::request::REQUEST_CANCEL_REQUESTED, None);
                    self.emit_state(&request_id, crate::request::REQUEST_CANCELLED, None);
                    return Err("stopped".into());
                }
                _ = &mut timeout => {
                    handle.abort();
                    self.emit_state(&request_id, crate::request::REQUEST_TIMED_OUT, Some("timeout"));
                    return Err("API reply timed out".into());
                }
            }
        }
        if !pending_emit.is_empty() {
            emit_chunk(std::mem::take(&mut pending_emit));
        }
        match handle.await {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                self.emit_state(
                    &request_id,
                    crate::request::REQUEST_FAILED,
                    Some(api_error_category(&e)),
                );
                return Err(e);
            }
            Err(e) => {
                self.emit_state(
                    &request_id,
                    crate::request::REQUEST_FAILED,
                    Some("provider_error"),
                );
                return Err(format!("API stream task: {e}"));
            }
        }
        if reply.trim().is_empty() {
            self.emit_state(
                &request_id,
                crate::request::REQUEST_FAILED,
                Some("provider_error"),
            );
            return Err("the API provider returned an empty reply".into());
        }
        self.messages
            .lock()
            .unwrap()
            .push(json!({"role": "assistant", "content": reply.clone()}));
        self.emit_state(&request_id, crate::request::REQUEST_COMPLETED, None);
        // AIQ-5: record the round's usage. This build's stream parser does
        // not extract provider usage objects, so the honest source here is
        // the local chars/4 ESTIMATE (labelled estimated, never reported);
        // counts only — no prompt or reply text is stored.
        if let Some(app) = self.target.app_handle() {
            let prompt_chars: usize = self
                .messages
                .lock()
                .unwrap()
                .iter()
                .filter_map(|m| m["content"].as_str())
                .map(|content| content.chars().count())
                .sum();
            let store = app.state::<Arc<crate::usage::UsageStore>>();
            let _ = store.record(
                app,
                crate::usage::UsageEvent {
                    request_id: request_id.clone(),
                    provider: self.provider_id(),
                    model: self.model_slug(),
                    ts: crate::history::now_ms(),
                    tokens_in: Some(crate::usage::estimate_tokens(prompt_chars)),
                    tokens_out: Some(crate::usage::estimate_tokens(reply.chars().count())),
                    cached: None,
                    reasoning: None,
                    cost: None,
                    source: "estimated".into(),
                    retry_of: None,
                    pricing_version: None,
                    via: None,
                },
            );
        }
        Ok(reply)
    }
}

/// Coarse, non-sensitive category. Mirrors the vocabulary the UI already
/// explains; no key or response body is included.
fn api_error_category(error: &str) -> &'static str {
    if error.starts_with("API request failed (401)") {
        "invalid_key"
    } else if error.starts_with("API request failed (402)") {
        "billing_required"
    } else if error.starts_with("API request failed (403)") {
        "forbidden"
    } else if error.starts_with("API request failed (429)") {
        "rate_limited"
    } else if error.starts_with("API request failed (404)") {
        "model_not_found"
    } else if error.starts_with("cannot reach provider") {
        "network_error"
    } else {
        "provider_error"
    }
}

pub(crate) struct LineDecoder {
    pending: Vec<u8>,
}

impl Default for LineDecoder {
    fn default() -> Self {
        Self {
            pending: Vec::new(),
        }
    }
}

impl LineDecoder {
    pub(crate) fn push(&mut self, chunk: &[u8]) -> Result<Vec<Vec<u8>>, String> {
        let mut lines = Vec::new();
        for byte in chunk {
            if *byte == b'\n' {
                lines.push(std::mem::take(&mut self.pending));
                continue;
            }
            self.pending.push(*byte);
            if self.pending.len() > MAX_SSE_LINE {
                return Err(format!(
                    "the provider stream line exceeded the {MAX_SSE_LINE}-byte limit"
                ));
            }
        }
        Ok(lines)
    }

    pub(crate) fn finish(&mut self) -> Result<Option<Vec<u8>>, String> {
        if self.pending.is_empty() {
            Ok(None)
        } else if self.pending.len() > MAX_SSE_LINE {
            Err(format!(
                "the provider stream line exceeded the {MAX_SSE_LINE}-byte limit"
            ))
        } else {
            Ok(Some(std::mem::take(&mut self.pending)))
        }
    }
}

fn message_images(message: &Value) -> Vec<ScreenshotImage> {
    message
        .get("images")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|value| serde_json::from_value(value.clone()).ok())
                .collect()
        })
        .unwrap_or_default()
}

/// OpenAI-compatible message list. Text-only messages stay plain strings;
/// messages with images become content parts (`text` + `image_url` data URLs).
fn openai_style_messages(messages: &[Value]) -> Vec<Value> {
    messages
        .iter()
        .map(|message| {
            let role = message["role"].as_str().unwrap_or("user");
            let text = message["content"].as_str().unwrap_or_default();
            let images = message_images(message);
            if images.is_empty() {
                return json!({"role": role, "content": text});
            }
            let mut parts = vec![json!({"type": "text", "text": text})];
            for image in images {
                parts.push(json!({
                    "type": "image_url",
                    "image_url": {"url": format!("data:{};base64,{}", image.mime, image.data)}
                }));
            }
            json!({"role": role, "content": parts})
        })
        .collect()
}

pub(crate) fn build_chat_request(
    kind: ApiKind,
    model: &str,
    messages: &[Value],
    max_tokens: Option<u32>,
) -> (String, Value) {
    match kind {
        ApiKind::OpenAi
        | ApiKind::DeepSeek
        | ApiKind::Nvidia
        | ApiKind::OpenRouter
        | ApiKind::Custom => {
            let mut body = json!({
                "model": model,
                "messages": openai_style_messages(messages),
                "stream": true,
            });
            if let Some(tokens) = max_tokens {
                body["max_tokens"] = json!(tokens);
            }
            ("/chat/completions".to_string(), body)
        }
        ApiKind::Anthropic => {
            let mut system = String::new();
            let mut chat: Vec<Value> = Vec::new();
            for message in messages {
                let role = message["role"].as_str().unwrap_or("user");
                let content = message["content"].as_str().unwrap_or_default();
                match role {
                    "system" => {
                        if !system.is_empty() {
                            system.push_str("\n\n");
                        }
                        system.push_str(content);
                    }
                    "assistant" => chat.push(json!({"role": "assistant", "content": content})),
                    _ => {
                        let images = message_images(message);
                        if images.is_empty() {
                            chat.push(json!({"role": "user", "content": content}));
                        } else {
                            let mut blocks: Vec<Value> = Vec::new();
                            if !content.is_empty() {
                                blocks.push(json!({"type": "text", "text": content}));
                            }
                            for image in images {
                                blocks.push(json!({
                                    "type": "image",
                                    "source": {
                                        "type": "base64",
                                        "media_type": image.mime,
                                        "data": image.data
                                    }
                                }));
                            }
                            chat.push(json!({"role": "user", "content": blocks}));
                        }
                    }
                }
            }
            if chat.is_empty() {
                chat.push(json!({"role": "user", "content": ""}));
            }
            let mut body = json!({
                "model": model,
                "max_tokens": max_tokens.unwrap_or(8192),
                "stream": true,
                "messages": chat,
            });
            if !system.is_empty() {
                body["system"] = json!(system);
            }
            ("/messages".to_string(), body)
        }
        ApiKind::Google => {
            let mut system = String::new();
            let mut contents: Vec<Value> = Vec::new();
            for message in messages {
                let role = message["role"].as_str().unwrap_or("user");
                let text = message["content"].as_str().unwrap_or_default();
                if role == "system" {
                    if !system.is_empty() {
                        system.push_str("\n\n");
                    }
                    system.push_str(text);
                    continue;
                }
                let mapped = if role == "assistant" { "model" } else { "user" };
                let images = message_images(message);
                let mut parts: Vec<Value> = Vec::new();
                if !text.is_empty() || images.is_empty() {
                    parts.push(json!({"text": text}));
                }
                for image in images {
                    parts.push(json!({
                        "inline_data": {"mime_type": image.mime, "data": image.data}
                    }));
                }
                // Gemini expects alternating turns; merge same-role neighbours.
                if let Some(last) = contents.last_mut() {
                    if last["role"].as_str() == Some(mapped) {
                        if let Some(existing) = last["parts"].as_array_mut() {
                            existing.extend(parts);
                            continue;
                        }
                    }
                }
                contents.push(json!({"role": mapped, "parts": parts}));
            }
            let mut body = json!({"contents": contents});
            if !system.is_empty() {
                body["systemInstruction"] = json!({"parts": [{"text": system}]});
            }
            if let Some(tokens) = max_tokens {
                body["generationConfig"] = json!({"maxOutputTokens": tokens});
            }
            let model = model.trim_start_matches("models/");
            (
                format!("/models/{model}:streamGenerateContent?alt=sse"),
                body,
            )
        }
    }
}

/// One SSE line → assistant text (if this line carries any). Non-data lines are
/// ignored. Provider-side error events become Err with a bounded message.
pub(crate) fn api_stream_delta(kind: ApiKind, line: &[u8]) -> Result<Option<String>, String> {
    let line = line.strip_suffix(b"\r").unwrap_or(line);
    let text = match std::str::from_utf8(line) {
        Ok(text) => text.trim_start(),
        Err(_) => return Ok(None),
    };
    let Some(data) = text.strip_prefix("data:") else {
        return Ok(None);
    };
    let data = data.trim();
    if data.is_empty() || data == "[DONE]" {
        return Ok(None);
    }
    let value: Value = serde_json::from_str(data)
        .map_err(|_| "the provider sent an unreadable stream event".to_string())?;
    if let Some(message) = value["error"]["message"].as_str() {
        return Err(format!("API provider error: {}", bounded(message)));
    }
    if value["type"] == "error" {
        let message = value["error"]["message"]
            .as_str()
            .unwrap_or("the provider reported an error");
        return Err(format!("API provider error: {}", bounded(message)));
    }
    if let Some(reason) = value["promptFeedback"]["blockReason"].as_str() {
        return Err(format!(
            "the provider blocked the request: {}",
            bounded(reason)
        ));
    }
    let chunk = match kind {
        ApiKind::OpenAi
        | ApiKind::DeepSeek
        | ApiKind::Nvidia
        | ApiKind::OpenRouter
        | ApiKind::Custom => value["choices"][0]["delta"]["content"]
            .as_str()
            .or_else(|| value["choices"][0]["text"].as_str())
            .map(str::to_string),
        ApiKind::Anthropic => {
            if value["type"] == "content_block_delta" {
                value["delta"]["text"].as_str().map(str::to_string)
            } else {
                None
            }
        }
        ApiKind::Google => {
            let candidate = &value["candidates"][0];
            let mut out = String::new();
            if let Some(parts) = candidate["content"]["parts"].as_array() {
                for part in parts {
                    if part["thought"].as_bool() == Some(true) {
                        continue;
                    }
                    if let Some(text) = part["text"].as_str() {
                        out.push_str(text);
                    }
                }
            }
            if out.is_empty() {
                None
            } else {
                Some(out)
            }
        }
    };
    Ok(chunk)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(kind: &str, base: Option<&str>) -> ApiProviderCfg {
        ApiProviderCfg {
            id: "a0123456789ab".into(),
            kind: kind.into(),
            name: "Test provider".into(),
            base_url: base.map(str::to_string),
            models: BTreeMap::from([("coding".into(), ModelRef { slug: "test-model".into(), thinking: None })]),
            max_tokens: None,
            timeout_secs: None,
        }
    }

    #[test]
    fn known_providers_ignore_a_supplied_base_url() {
        for (kind, expected) in [
            ("openai", "https://api.openai.com/v1"),
            ("anthropic", "https://api.anthropic.com/v1"),
            ("google", "https://generativelanguage.googleapis.com/v1beta"),
            ("deepseek", "https://api.deepseek.com/v1"),
            ("nvidia", "https://integrate.api.nvidia.com/v1"),
            ("openrouter", "https://openrouter.ai/api/v1"),
        ] {
            let value = validate_config(cfg(kind, Some("https://attacker.example/v1"))).unwrap();
            assert_eq!(effective_base_url(&value).unwrap(), expected);
            assert_eq!(value.base_url.as_deref(), Some(expected));
        }
    }

    #[test]
    fn nvidia_and_openrouter_are_first_class_kinds() {
        assert_eq!(ApiKind::parse("nvidia").unwrap().as_str(), "nvidia");
        assert_eq!(ApiKind::parse("nvidia-nim").unwrap().as_str(), "nvidia");
        assert_eq!(ApiKind::parse("openrouter").unwrap().as_str(), "openrouter");
        assert_eq!(
            ApiKind::parse("open-router").unwrap().as_str(),
            "openrouter"
        );
        let slugs: Vec<&str> = CATALOG.iter().map(|entry| entry.slug).collect();
        assert!(slugs.contains(&"nvidia"));
        assert!(slugs.contains(&"openrouter"));
    }

    #[test]
    fn custom_endpoint_requires_https_public_host() {
        for bad in [
            "",
            "http://example.com/v1",
            "https://localhost/v1",
            "https://api.localhost/v1",
            "https://printer.local/v1",
            "https://127.0.0.1/v1",
            "https://10.1.2.3/v1",
            "https://192.168.0.5/v1",
            "https://169.254.169.254/latest",
            "https://[::1]/v1",
            "https://user:pass@example.com/v1",
            "https://example.com/v1#fragment",
            "https://example.com:0/v1",
        ] {
            assert!(
                validate_custom_base_url(bad).is_err(),
                "unexpectedly accepted {bad}"
            );
        }
        assert_eq!(
            validate_custom_base_url("https://api.example.com/v1/").unwrap(),
            "https://api.example.com/v1"
        );
    }

    #[test]
    fn api_keys_are_trimmed_and_reject_control_characters() {
        assert_eq!(
            validate_api_key("  sk-test-12345678  ").unwrap(),
            "sk-test-12345678"
        );
        for bad in ["short", "sk-test key-123456", "sk-test-1234\n5678", ""] {
            assert!(
                validate_api_key(bad).is_err(),
                "unexpectedly accepted {bad:?}"
            );
        }
    }

    #[test]
    fn config_validation_normalizes_fields() {
        let mut value = cfg("custom", Some("https://api.example.com/v1/"));
        value.id = "a0123456789ab".into();
        value.name = "  My API  ".into();
        value.models = BTreeMap::from([("coding".into(), ModelRef { slug: "  gpt-test  ".into(), thinking: None })]);
        let value = validate_config(value).unwrap();
        assert_eq!(value.name, "My API");
        assert_eq!(value.models.get("coding").map(|m| m.slug.as_str()), Some("gpt-test"));
        assert_eq!(
            value.base_url.as_deref(),
            Some("https://api.example.com/v1")
        );
        assert!(validate_config(cfg("unknown", None)).is_err());
        assert!(validate_config(cfg("custom", None)).is_err());
        let mut traversal = cfg("openai", None);
        traversal.models = BTreeMap::from([("coding".into(), ModelRef { slug: "../admin".into(), thinking: None })]);
        assert!(
            validate_config(traversal).is_err(),
            "model ids may not traverse a path"
        );
    }

    #[test]
    fn hex_round_trip_and_rejects_malformed_blobs() {
        let blob = vec![0u8, 1, 2, 254, 255];
        assert_eq!(from_hex(&to_hex(&blob)).unwrap(), blob);
        assert!(from_hex("abc").is_err());
        assert!(from_hex("zz").is_err());
    }

    #[test]
    fn openai_sse_delta_and_errors() {
        let line = br#"data: {"choices":[{"delta":{"content":"hello"}}]}"#;
        assert_eq!(
            api_stream_delta(ApiKind::OpenAi, line).unwrap().as_deref(),
            Some("hello")
        );
        let done = br#"data: [DONE]"#;
        assert_eq!(api_stream_delta(ApiKind::OpenAi, done).unwrap(), None);
        let error = br#"data: {"error":{"message":"bad key"}}"#;
        assert!(api_stream_delta(ApiKind::OpenAi, error)
            .unwrap_err()
            .contains("bad key"));
    }

    #[test]
    fn anthropic_sse_delta_only_reads_text_events() {
        let delta =
            br#"data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"hi"}}"#;
        assert_eq!(
            api_stream_delta(ApiKind::Anthropic, delta)
                .unwrap()
                .as_deref(),
            Some("hi")
        );
        let start =
            br#"data: {"type":"content_block_start","content_block":{"type":"text","text":""}}"#;
        assert_eq!(api_stream_delta(ApiKind::Anthropic, start).unwrap(), None);
    }

    #[test]
    fn google_sse_concatenates_parts_and_skips_thoughts() {
        let line = br#"data: {"candidates":[{"content":{"parts":[{"text":"a"},{"text":"b","thought":true},{"text":"c"}]}}]}"#;
        assert_eq!(
            api_stream_delta(ApiKind::Google, line).unwrap().as_deref(),
            Some("ac")
        );
    }

    #[test]
    fn chat_bodies_match_each_api_contract() {
        let messages = vec![
            json!({"role": "system", "content": "be brief"}),
            json!({"role": "user", "content": "hi"}),
            json!({"role": "assistant", "content": "hello"}),
            json!({"role": "user", "content": "again"}),
        ];
        for kind in [
            ApiKind::OpenAi,
            ApiKind::DeepSeek,
            ApiKind::Nvidia,
            ApiKind::OpenRouter,
            ApiKind::Custom,
        ] {
            let (path, body) = build_chat_request(kind, "model-id", &messages, Some(512));
            assert_eq!(path, "/chat/completions");
            assert_eq!(body["stream"], true);
            assert_eq!(body["max_tokens"], 512);
            assert_eq!(body["messages"].as_array().unwrap().len(), 4);
        }

        let (path, body) = build_chat_request(ApiKind::Anthropic, "claude", &messages, None);
        assert_eq!(path, "/messages");
        assert_eq!(body["system"], "be brief");
        assert_eq!(body["max_tokens"], 8192);
        assert_eq!(body["messages"].as_array().unwrap().len(), 3);

        let (path, body) = build_chat_request(ApiKind::Google, "models/gemini", &messages, None);
        assert_eq!(path, "/models/gemini:streamGenerateContent?alt=sse");
        assert_eq!(body["systemInstruction"]["parts"][0]["text"], "be brief");
        let contents = body["contents"].as_array().unwrap();
        assert_eq!(contents.len(), 3, "system turns become systemInstruction");
        assert_eq!(contents[0]["role"], "user");
        assert_eq!(contents[1]["role"], "model");
        assert_eq!(contents[2]["role"], "user");
    }

    #[test]
    fn model_lists_parse_per_provider() {
        let openai = br#"{"data":[{"id":"b"},{"id":"a"}]}"#;
        for kind in [
            ApiKind::OpenAi,
            ApiKind::DeepSeek,
            ApiKind::Nvidia,
            ApiKind::OpenRouter,
            ApiKind::Anthropic,
        ] {
            assert_eq!(
                parse_models(kind, openai).unwrap(),
                vec!["a".to_string(), "b".to_string()]
            );
        }
        let google = br#"{"models":[{"name":"models/gemini-2","supportedGenerationMethods":["generateContent"]},{"name":"models/embed","supportedGenerationMethods":["embedContent"]}]}"#;
        assert_eq!(
            parse_models(ApiKind::Google, google).unwrap(),
            vec!["gemini-2".to_string()]
        );
        assert!(parse_models(ApiKind::OpenAi, b"not json").is_err());
    }

    #[test]
    fn http_errors_map_to_actionable_statuses() {
        assert_eq!(probe_from_http(401, b"{}").status, "invalid_key");
        assert_eq!(probe_from_http(429, b"{}").status, "rate_limited");
        assert_eq!(
            probe_from_http(429, br#"{"error":{"code":"insufficient_quota"}}"#).status,
            "quota_exhausted"
        );
        assert_eq!(probe_from_http(402, b"{}").status, "billing_required");
        assert_eq!(probe_from_http(500, b"{}").status, "provider_error");
        assert!(!describe_http_error(401, b"secret-token").contains("secret-token"));
        assert_eq!(
            api_error_category("API request failed (401): invalid key"),
            "invalid_key"
        );
        assert_eq!(
            api_error_category("API request failed (429): slow down"),
            "rate_limited"
        );
        assert_eq!(
            api_error_category("API request failed (404): no model"),
            "model_not_found"
        );
        assert_eq!(
            api_error_category("cannot reach provider: dns"),
            "network_error"
        );
    }

    #[test]
    fn sse_line_decoder_rejects_a_line_that_never_ends() {
        let mut decoder = LineDecoder::default();
        let mut wrote = 0;
        while wrote <= MAX_SSE_LINE {
            let chunk = vec![b'x'; 16 * 1024];
            wrote += chunk.len();
            if let Err(error) = decoder.push(&chunk) {
                assert!(error.contains("byte limit"));
                return;
            }
        }
        panic!("an unterminated line was accepted");
    }

    #[test]
    fn sse_line_decoder_still_splits_normal_lines() {
        let mut decoder = LineDecoder::default();
        let lines = decoder.push(b"data: one\ndata: two\r\npartial").unwrap();
        assert_eq!(lines.len(), 2);
        assert_eq!(decoder.finish().unwrap().as_deref(), Some(&b"partial"[..]));
    }

    #[cfg(windows)]
    #[test]
    fn key_store_encrypts_at_rest_and_supports_removal() {
        let dir = tempfile::tempdir().unwrap();
        let store = ApiKeyStore::new(dir.path());
        let identity = "openai|https://api.openai.com/v1";
        assert!(!store.has("a0123456789ab", identity).unwrap());
        store
            .set("a0123456789ab", "sk-test-1234567890", identity)
            .unwrap();
        assert!(store.has("a0123456789ab", identity).unwrap());
        assert_eq!(
            store.get("a0123456789ab", identity).unwrap().as_deref(),
            Some("sk-test-1234567890")
        );
        let raw = std::fs::read_to_string(dir.path().join("api-credentials.json")).unwrap();
        assert!(
            !raw.contains("sk-test-1234567890"),
            "the credential file must never contain the key in plaintext"
        );
        // A key cannot follow a hand-edited endpoint change.
        assert!(!store
            .has("a0123456789ab", "custom|https://attacker.example/v1")
            .unwrap());
        assert!(store
            .get("a0123456789ab", "custom|https://attacker.example/v1")
            .is_err());
        store.remove("a0123456789ab").unwrap();
        assert!(!store.has("a0123456789ab", identity).unwrap());
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_round_trips_a_key_and_rejects_other_users_blobs() {
        let plain = b"sk-test-1234567890";
        let blob = protect(plain).unwrap();
        assert_ne!(blob, plain);
        assert_eq!(unprotect(&blob).unwrap(), plain);
        assert!(unprotect(b"not a dpapi blob").is_err());
    }
}
