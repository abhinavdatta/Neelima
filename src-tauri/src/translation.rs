// LOC-3 — Translation execution engine (cloud / local / hybrid routing).
//
// Pure orchestration only: routing decision, protected-content segmentation,
// bounded cache, in-flight deduplication, timeout and cancellation. The
// module deliberately contains NO Tauri types, so it compiles and runs its
// tests stand-alone; `ui.rs` resolves the configured providers and supplies
// the real HTTP transport through a caller closure.
//
// Privacy rules enforced here (and pinned by tests):
// - `local_only` routing NEVER produces a cloud backend, no matter what is
//   configured or consented. This is the hard guarantee, not a UI hint.
// - Any cloud backend requires `cloud_consent == true` at request time.
// - Local runtime endpoints must be loopback (same policy as
//   `providers::ensure_local_endpoint`, re-implemented here without a Tauri
//   dependency).
// - Text content never reaches the log; callers log counts and backends only.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::Notify;

/// Maximum number of individually translated segments before the engine
/// falls back to one whole-text request with a preservation prompt.
const MAX_PER_SEGMENT_CALLS: usize = 8;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TranslationRoutingMode {
    /// Local runtimes only. Never falls back to cloud.
    LocalOnly,
    /// Cloud providers only; requires consent. Never falls back to local.
    CloudOnly,
    /// Try local first; cloud only as an explicit fallback (consent needed).
    LocalFirst,
    /// Try cloud first (consent needed); local as fallback.
    CloudFirst,
    /// One explicitly selected provider ("manual provider selection").
    Manual,
}

impl TranslationRoutingMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            TranslationRoutingMode::LocalOnly => "local_only",
            TranslationRoutingMode::CloudOnly => "cloud_only",
            TranslationRoutingMode::LocalFirst => "local_first",
            TranslationRoutingMode::CloudFirst => "cloud_first",
            TranslationRoutingMode::Manual => "manual",
        }
    }
}

/// Which backend a manual routing selection points at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ManualTarget {
    LocalOllama,
    LocalLmStudio,
    Api(String),
}

/// Translation preferences. Stored under `Settings::translation`; older
/// settings files load cleanly because `Settings` is `#[serde(default)]`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct TranslationSettings {
    pub routing: TranslationRoutingMode,
    /// Which configured local runtime translates: "ollama" | "lmstudio".
    pub local_provider: Option<String>,
    /// Explicit model slug for local translation. When unset, the caller
    /// resolves the provider's first configured model.
    pub local_model: Option<String>,
    /// Hosted API provider id (`settings.providers.api[*].id`).
    pub cloud_provider_id: Option<String>,
    /// Model id for cloud translation. When unset, the caller resolves the
    /// provider's first configured model.
    pub cloud_model: Option<String>,
    /// Provider selector for `Manual` routing: "local:ollama",
    /// "local:lmstudio" or "api:<id>".
    pub manual_provider: Option<String>,
    /// Sending ANY text to a hosted provider requires this explicit opt-in.
    /// Default false; cloud routing is refused without it at request time.
    pub cloud_consent: bool,
    /// Bounded in-memory translation cache.
    pub cache_enabled: bool,
    /// Hard cap on cached entries (validated 0..=1000).
    pub cache_max_entries: usize,
    /// Per-request wall-clock budget in seconds (validated 5..=300).
    pub timeout_secs: u64,
}

impl Default for TranslationSettings {
    fn default() -> Self {
        TranslationSettings {
            routing: TranslationRoutingMode::LocalOnly,
            local_provider: None,
            local_model: None,
            cloud_provider_id: None,
            cloud_model: None,
            manual_provider: None,
            cloud_consent: false,
            cache_enabled: true,
            cache_max_entries: 200,
            timeout_secs: 90,
        }
    }
}

/// Shape validation at settings-save time. Availability and consent are
/// enforced per request (`choose_route`), not here, so a user can save a
/// cloud routing configuration first and grant consent afterwards.
pub fn validate_translation_settings(ts: &TranslationSettings) -> Result<(), String> {
    if let Some(provider) = &ts.local_provider {
        if provider != "ollama" && provider != "lmstudio" {
            return Err(
                "translation.local_provider must be \"ollama\" or \"lmstudio\"".into(),
            );
        }
    }
    if ts.cache_max_entries > 1000 {
        return Err("translation.cache_max_entries must be 1000 or smaller".into());
    }
    if !(5..=300).contains(&ts.timeout_secs) {
        return Err("translation.timeout_secs must be 5..=300".into());
    }
    if ts.routing == TranslationRoutingMode::Manual {
        parse_manual_provider(
            ts.manual_provider
                .as_deref()
                .ok_or("translation.manual_provider must be set when routing is \"manual\"")?,
        )?;
    }
    if let Some(tag) = &ts.local_model {
        if tag.len() > 200 {
            return Err("translation.local_model must be 200 characters or shorter".into());
        }
    }
    if let Some(tag) = &ts.cloud_model {
        if tag.len() > 200 {
            return Err("translation.cloud_model must be 200 characters or shorter".into());
        }
    }
    Ok(())
}

/// Parse a manual routing selector.
pub fn parse_manual_provider(raw: &str) -> Result<ManualTarget, String> {
    if raw == "local:ollama" {
        return Ok(ManualTarget::LocalOllama);
    }
    if raw == "local:lmstudio" {
        return Ok(ManualTarget::LocalLmStudio);
    }
    if let Some(id) = raw.strip_prefix("api:") {
        if is_safe_provider_id(id) {
            return Ok(ManualTarget::Api(id.to_string()));
        }
        return Err("manual provider id may only contain letters, digits, \"-\" and \"_\"".into());
    }
    Err(
        "translation.manual_provider must be \"local:ollama\", \"local:lmstudio\" or \"api:<id>\""
            .into(),
    )
}

fn is_safe_provider_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

// ---------------------------------------------------------------------------
// Backend selection
// ---------------------------------------------------------------------------

/// A concrete translation backend, resolved by the caller from settings.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Backend {
    /// `runtime` is "ollama" or "lmstudio".
    Local(String),
    Cloud { provider_id: String },
}

impl Backend {
    pub fn descriptor(&self) -> String {
        match self {
            Backend::Local(runtime) => format!("local:{runtime}"),
            Backend::Cloud { provider_id } => format!("cloud:{provider_id}"),
        }
    }
}

/// Backend *kind* used for routing decisions before the caller resolves the
/// concrete provider/model.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackendKind {
    Local,
    Cloud,
}

/// Decide the ordered backend list for the automatic routing modes.
///
/// The returned list is tried in order: the first backend that resolves and
/// answers wins; the second entry is the explicit fallback. The invariant
/// pinned by tests: `LocalOnly` never yields `Cloud`, and any list containing
/// `Cloud` requires consent.
pub fn choose_route(
    mode: TranslationRoutingMode,
    local_ready: bool,
    cloud_ready: bool,
    consent: bool,
) -> Result<Vec<BackendKind>, String> {
    match mode {
        TranslationRoutingMode::LocalOnly => {
            if local_ready {
                Ok(vec![BackendKind::Local])
            } else {
                // Hard privacy rule: no cloud fallback, ever.
                Err("no local translation provider is configured or reachable; local-only routing never falls back to cloud".into())
            }
        }
        TranslationRoutingMode::CloudOnly => {
            if !consent {
                return Err(
                    "cloud translation requires explicit consent in Settings → Translation"
                        .into(),
                );
            }
            if cloud_ready {
                Ok(vec![BackendKind::Cloud])
            } else {
                Err("no hosted API provider is configured for translation".into())
            }
        }
        TranslationRoutingMode::LocalFirst => {
            if local_ready {
                let mut list = vec![BackendKind::Local];
                if consent && cloud_ready {
                    list.push(BackendKind::Cloud);
                }
                Ok(list)
            } else if consent && cloud_ready {
                Ok(vec![BackendKind::Cloud])
            } else {
                Err("no translation backend is available: local is not ready and cloud is not consented/configured".into())
            }
        }
        TranslationRoutingMode::CloudFirst => {
            if !consent {
                return Err(
                    "cloud translation requires explicit consent in Settings → Translation"
                        .into(),
                );
            }
            if cloud_ready {
                let mut list = vec![BackendKind::Cloud];
                if local_ready {
                    list.push(BackendKind::Local);
                }
                Ok(list)
            } else if local_ready {
                Ok(vec![BackendKind::Local])
            } else {
                Err("no translation backend is available: cloud is not configured and local is not ready".into())
            }
        }
        TranslationRoutingMode::Manual => {
            Err("manual routing is resolved by the caller from translation.manual_provider".into())
        }
    }
}

// ---------------------------------------------------------------------------
// Locale tag + endpoint policy
// ---------------------------------------------------------------------------

/// Same tag rules the settings validator and the frontend mirror enforce:
/// 2-8 letter primary subtag, optional alphanumeric subtags, 35 chars max.
pub fn is_bcp47_like(tag: &str) -> bool {
    if tag.is_empty() || tag.len() > 35 {
        return false;
    }
    let subs: Vec<&str> = tag.split('-').collect();
    if !subs[0].chars().all(|c| c.is_ascii_alphabetic()) || !(2..=8).contains(&subs[0].len()) {
        return false;
    }
    subs[1..]
        .iter()
        .all(|s| (1..=8).contains(&s.len()) && s.chars().all(|c| c.is_ascii_alphanumeric()))
}

/// Loopback-only policy for local inference endpoints, with the same
/// semantics as `providers::ensure_local_endpoint` (127.0.0.0/8, localhost,
/// 0.0.0.0, ::1, *.localhost). Hand-rolled parsing keeps this module free of
/// Tauri/URL-crate dependencies.
pub fn ensure_loopback_endpoint(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    let (scheme, rest) = trimmed
        .split_once("://")
        .ok_or_else(|| format!("'{url}' is not a valid URL — expected e.g. http://localhost:11434"))?;
    if scheme != "http" && scheme != "https" {
        return Err(format!(
            "unsupported scheme '{scheme}' — local runtimes use http://localhost:<port>"
        ));
    }
    let host_port = rest
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .split('@')
        .next_back()
        .unwrap_or("");
    let host = host_port
        .rsplit_once(':')
        .map(|(h, _)| h)
        .unwrap_or(host_port);
    let host = host.trim_start_matches('[').trim_end_matches(']');
    if host.is_empty() {
        return Err("endpoint URL has no host".into());
    }
    let octets: Vec<Option<u8>> = host.split('.').map(|p| p.parse::<u8>().ok()).collect();
    let is_ipv4_loopback =
        octets.len() == 4 && octets[0] == Some(127) && octets[1..].iter().all(|o| o.is_some());
    let is_local = host == "localhost"
        || host.eq_ignore_ascii_case("0.0.0.0")
        || host == "::1"
        || host.to_ascii_lowercase().ends_with(".localhost")
        || is_ipv4_loopback;
    if is_local {
        Ok(())
    } else {
        Err(format!(
            "'{host}' is not a local endpoint. Translation via local runtimes only talks to this machine (e.g. http://localhost:11434)."
        ))
    }
}

// ---------------------------------------------------------------------------
// Protected-content segmentation
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Segment {
    Protected(String),
    Translatable(String),
}

#[derive(Debug, Clone, Copy)]
struct Span {
    start: usize,
    end: usize,
}

/// Split text into protected and translatable segments. Protected content
/// (code, URLs, paths, LaTeX, JSON, placeholders) is returned verbatim and
/// never sent to a provider when the whole message is protected; mixed text
/// has its translatable segments translated individually and reassembled.
pub fn segment_text(text: &str) -> Vec<Segment> {
    if text.trim().is_empty() {
        return vec![Segment::Protected(text.to_string())];
    }
    // A message that is entirely one JSON document is never translated.
    if (text.trim_start().starts_with('{') || text.trim_start().starts_with('['))
        && serde_json::from_str::<serde_json::Value>(text).is_ok()
    {
        return vec![Segment::Protected(text.to_string())];
    }
    let spans = plan_spans(text);
    let mut out = Vec::new();
    let mut cursor = 0usize;
    for span in spans {
        if span.start > cursor {
            push_segment(&mut out, &text[cursor..span.start], false);
        }
        push_segment(&mut out, &text[span.start..span.end], true);
        cursor = span.end;
    }
    if cursor < text.len() {
        push_segment(&mut out, &text[cursor..], false);
    }
    out
}

fn push_segment(out: &mut Vec<Segment>, raw: &str, protected: bool) {
    if raw.is_empty() {
        return;
    }
    if protected {
        out.push(Segment::Protected(raw.to_string()));
        return;
    }
    // Merge adjacent translatable segments so the layout stays one chunk.
    if let Some(Segment::Translatable(last)) = out.last_mut() {
        last.push_str(raw);
    } else {
        out.push(Segment::Translatable(raw.to_string()));
    }
}

fn plan_spans(text: &str) -> Vec<Span> {
    let mut spans: Vec<Span> = Vec::new();
    let char_indices: Vec<(usize, char)> = text.char_indices().collect();
    let total = text.len();

    // Pass 1: fenced code blocks (line-anchored).
    let bytes = text.as_bytes();
    let mut line_start = 0usize;
    let mut fence_open: Option<usize> = None;
    for idx in 0..=total {
        let at_line_end = idx == total || bytes[idx] == b'\n';
        if at_line_end {
            let line = &text[line_start..idx];
            let indented = line.trim_start_matches(' ');
            if indented.starts_with("```") {
                if fence_open.is_none() {
                    // An opening fence may carry a language tag.
                    fence_open = Some(line_start);
                } else {
                    spans.push(Span {
                        start: fence_open.take().unwrap(),
                        end: idx.min(total),
                    });
                }
            }
            line_start = idx + 1;
        }
    }
    // Unterminated fence: protect to end of text.
    if let Some(start) = fence_open {
        spans.push(Span { start, end: total });
    }

    // Pass 2: inline constructs outside already-protected ranges.
    let protected = |spans: &Vec<Span>, pos: usize| spans.iter().any(|s| pos >= s.start && pos < s.end);
    let chars = &char_indices;
    let mut i = 0usize;
    while i < chars.len() {
        let (pos, ch) = chars[i];
        if protected(&spans, pos) {
            i += 1;
            continue;
        }
        let span = match ch {
            '`' => inline_code(text, chars, i),
            'h' if starts_url(text, pos) => Some(url_span(text, pos)),
            '$' => math_span(text, chars, i),
            '{' => placeholder_span(text, pos),
            'c' | 'd' | 'e' | 'f' | 'z' | 'C' | 'D' | 'E' | 'F' | 'Z' => windows_drive_span(text, pos),
            '/' | '.' => unix_path_span(text, pos, &spans),
            _ => None,
        };
        if let Some(span) = span {
            spans.push(span);
            // Continue scanning after this span.
            while i < chars.len() && chars[i].0 < span.end {
                i += 1;
            }
        } else {
            i += 1;
        }
    }
    spans.sort_by_key(|s| s.start);
    spans
}

fn starts_url(text: &str, pos: usize) -> bool {
    let rest = &text[pos..];
    rest.starts_with("http://") || rest.starts_with("https://")
}

fn url_span(text: &str, start: usize) -> Span {
    let rest = &text[start..];
    let end = rest
        .find(|c: char| c.is_whitespace() || c == ')' || c == '"' || c == '<')
        .unwrap_or(rest.len());
    Span {
        start,
        end: start + end,
    }
}

fn inline_code(text: &str, chars: &[(usize, char)], idx: usize) -> Option<Span> {
    let (start, _) = chars[idx];
    // Closing backtick must be on the same line.
    let line_end = text[start..]
        .find('\n')
        .map(|off| start + off)
        .unwrap_or(text.len());
    let mut j = idx + 1;
    while j < chars.len() && chars[j].0 < line_end {
        let (pos, ch) = chars[j];
        if ch == '`' {
            if pos > start + 1 {
                return Some(Span { start, end: pos + 1 });
            }
            return None; // empty `` — not code
        }
        j += 1;
    }
    None
}

fn math_span(text: &str, chars: &[(usize, char)], idx: usize) -> Option<Span> {
    let (start, _) = chars[idx];
    let line_end = text[start..]
        .find('\n')
        .map(|off| start + off)
        .unwrap_or(text.len());
    let rest_same_line = &text[start..line_end];
    if let Some(off) = rest_same_line[2..].find("$$") {
        if rest_same_line.starts_with("$$") {
            return Some(Span {
                start,
                end: start + 2 + off + 2,
            });
        }
    }
    if rest_same_line.starts_with("$$") {
        return None;
    }
    // Single-$ span only when the content looks like LaTeX (contains a
    // backslash, ^, _ or {) so money amounts stay translatable.
    let mut j = idx + 1;
    let mut looks_like_math = false;
    while j < chars.len() && chars[j].0 < line_end {
        let (pos, ch) = chars[j];
        if ch == '$' {
            if looks_like_math && pos > start + 1 {
                return Some(Span { start, end: pos + 1 });
            }
            return None;
        }
        if matches!(ch, '\\' | '^' | '_' | '{') {
            looks_like_math = true;
        }
        j += 1;
    }
    None
}

fn placeholder_span(text: &str, start: usize) -> Option<Span> {
    let rest = &text[start..];
    let mut end = 0usize;
    let bytes = rest.as_bytes();
    if bytes.first() != Some(&b'{') {
        return None;
    }
    for (idx, b) in bytes.iter().enumerate().skip(1) {
        match b {
            b'}' => {
                end = idx + 1;
                break;
            }
            b if b.is_ascii_alphanumeric() || *b == b'_' || *b == b'.' || *b == b'-' => {}
            _ => return None,
        }
        if idx > 70 {
            return None;
        }
    }
    if end == 0 || end < 3 {
        return None;
    }
    Some(Span {
        start,
        end: start + end,
    })
}

fn windows_drive_span(text: &str, start: usize) -> Option<Span> {
    let rest = &text[start..];
    let bytes = rest.as_bytes();
    if bytes.len() >= 3 && bytes[1] == b':' && bytes[2] == b'\\' {
        let end = rest
            .find(|c: char| c.is_whitespace())
            .unwrap_or(rest.len());
        if end > 3 {
            return Some(Span {
                start,
                end: start + end,
            });
        }
    }
    None
}

fn unix_path_span(text: &str, start: usize, spans: &[Span]) -> Option<Span> {
    // Only start after whitespace or beginning so "1/2" stays translatable.
    let prev = text[..start].chars().next_back();
    if let Some(c) = prev {
        if !c.is_whitespace() && c != '(' && c != '"' {
            return None;
        }
    }
    let rest = &text[start..];
    let end = rest
        .find(|c: char| c.is_whitespace() || c == ')' || c == '"' || c == ',')
        .unwrap_or(rest.len());
    let candidate = &rest[..end];
    let looks_like_path = (candidate.starts_with("./") || candidate.starts_with("../"))
        || (candidate.starts_with('/')
            && candidate.len() >= 3
            && candidate[1..]
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '_' | '.' | '-'))
            && candidate[1..].contains('/'));
    if looks_like_path && !spans.iter().any(|s| start > s.start && start < s.end) {
        return Some(Span {
            start,
            end: start + end,
        });
    }
    None
}

/// True when every segment is protected (nothing to send to a provider).
pub fn is_protected_only(segments: &[Segment]) -> bool {
    segments
        .iter()
        .all(|s| matches!(s, Segment::Protected(_)))
}

/// The system prompt used for both per-segment and whole-text requests.
pub fn translation_system_prompt(target_locale: &str) -> String {
    format!(
        "You are a translation engine. Translate the user's text into the language whose BCP-47 tag is \"{target_locale}\". \
Return ONLY the translated text — no explanations, no surrounding quotes, no language notes. \
Preserve line breaks, leading and trailing whitespace, punctuation style and every {{placeholder}} token exactly. \
Never translate or alter code, URLs, file paths, JSON or LaTeX."
    )
}

// ---------------------------------------------------------------------------
// Bounded LRU cache
// ---------------------------------------------------------------------------

pub(crate) struct LruCache {
    map: HashMap<String, (String, u64)>,
    clock: u64,
    max: usize,
}

impl LruCache {
    pub(crate) fn new(max: usize) -> Self {
        LruCache {
            map: HashMap::new(),
            clock: 0,
            max: max.max(1),
        }
    }

    pub(crate) fn set_limit(&mut self, max: usize) {
        self.max = max.max(1);
        while self.map.len() > self.max {
            self.evict_oldest();
        }
    }

    pub(crate) fn get(&mut self, key: &str) -> Option<String> {
        if let Some(entry) = self.map.get_mut(key) {
            self.clock += 1;
            entry.1 = self.clock;
            return Some(entry.0.clone());
        }
        None
    }

    pub(crate) fn insert(&mut self, key: String, value: String) {
        self.clock += 1;
        if self.map.len() >= self.max {
            self.evict_oldest();
        }
        self.map.insert(key, (value, self.clock));
    }

    pub(crate) fn clear(&mut self) -> usize {
        let n = self.map.len();
        self.map.clear();
        n
    }

    pub(crate) fn len(&self) -> usize {
        self.map.len()
    }

    fn evict_oldest(&mut self) {
        if let Some(oldest) = self
            .map
            .iter()
            .min_by_key(|(_, (_, stamp))| *stamp)
            .map(|(k, _)| k.clone())
        {
            self.map.remove(&oldest);
        }
    }
}

fn cache_key(context: &str, target_locale: &str, text: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(context.as_bytes());
    hasher.update(b"\x01");
    hasher.update(target_locale.as_bytes());
    hasher.update(b"\x01");
    hasher.update(text.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest.iter() {
        hex.push_str(&format!("{byte:02x}"));
    }
    hex
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

/// Outcome of one translation request. `text` is the translated result;
/// `backend` names what actually answered ("local:ollama", "cloud:openai");
/// `fallback_used` is true when the primary backend failed and the fallback
/// answered; `protected_only` is true when nothing was sent at all.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TranslationOutcome {
    pub request_id: String,
    pub text: String,
    pub backend: String,
    pub cached: bool,
    pub fallback_used: bool,
    pub protected_only: bool,
}

#[derive(Debug, Clone)]
pub struct TranslateRequest<'a> {
    pub request_id: &'a str,
    pub text: &'a str,
    pub target_locale: &'a str,
    pub settings: &'a TranslationSettings,
    /// Stable descriptor of the resolved providers, e.g.
    /// "local:ollama/llama3|cloud:openai/gpt-4o-mini" — part of the cache key
    /// so a configuration change invalidates cached results.
    pub context: &'a str,
    pub local_ready: bool,
    pub cloud_ready: bool,
    /// Resolved backend for `Manual` routing; None otherwise.
    pub manual_backend: Option<Backend>,
}

/// Shared state managed by the app: bounded cache, in-flight deduplication
/// and per-request cancellation handles.
pub struct TranslationService {
    cache: Mutex<LruCache>,
    inflight: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
    jobs: Mutex<HashMap<String, Arc<Notify>>>,
}

impl Default for TranslationService {
    fn default() -> Self {
        Self::new()
    }
}

impl TranslationService {
    pub fn new() -> Self {
        TranslationService {
            cache: Mutex::new(LruCache::new(200)),
            inflight: Mutex::new(HashMap::new()),
            jobs: Mutex::new(HashMap::new()),
        }
    }

    /// Drop all cached translations; returns how many were removed.
    pub fn cache_clear(&self) -> usize {
        self.cache
            .lock()
            .expect("translation cache mutex poisoned")
            .clear()
    }

    pub fn cache_len(&self) -> usize {
        self.cache
            .lock()
            .expect("translation cache mutex poisoned")
            .len()
    }

    /// Register a cancellation handle for a request. `cancel(request_id)`
    /// works even if it fires before the request reaches its select loop
    /// (notify_one stores a permit when nobody is waiting yet).
    pub fn register_job(&self, request_id: &str) {
        self.jobs
            .lock()
            .expect("translation jobs mutex poisoned")
            .insert(request_id.to_string(), Arc::new(Notify::new()));
    }

    pub fn finish_job(&self, request_id: &str) {
        self.jobs
            .lock()
            .expect("translation jobs mutex poisoned")
            .remove(request_id);
    }

    pub fn cancel(&self, request_id: &str) -> bool {
        let jobs = self.jobs.lock().expect("translation jobs mutex poisoned");
        if let Some(notify) = jobs.get(request_id) {
            notify.notify_one();
            true
        } else {
            false
        }
    }

    fn cancel_handle(&self, request_id: &str) -> Option<Arc<Notify>> {
        self.jobs
            .lock()
            .expect("translation jobs mutex poisoned")
            .get(request_id)
            .cloned()
    }

    /// Translate one request end-to-end: routing, segmentation, dedup,
    /// cache, timeout, cancellation. `caller` performs the actual provider
    /// exchange for one backend and one text; the engine never sees HTTP.
    pub async fn translate<F, Fut>(
        &self,
        req: TranslateRequest<'_>,
        caller: F,
    ) -> Result<TranslationOutcome, String>
    where
        F: Fn(Backend, String) -> Fut,
        Fut: Future<Output = Result<String, String>>,
    {
        if !is_bcp47_like(req.target_locale) {
            return Err(format!(
                "'{}' is not a valid target locale tag",
                req.target_locale
            ));
        }
        if req.text.trim().is_empty() {
            return Err("nothing to translate: the text is empty".into());
        }
        let consent = req.settings.cloud_consent;

        // Resolve the ordered backend list for this request.
        let backends: Vec<Backend> = if req.settings.routing == TranslationRoutingMode::Manual {
            let backend = req
                .manual_backend
                .clone()
                .ok_or("manual routing selected but no provider was resolved")?;
            if matches!(backend, Backend::Cloud { .. }) && !consent {
                return Err(
                    "cloud translation requires explicit consent in Settings → Translation"
                        .into(),
                );
            }
            vec![backend]
        } else {
            let kinds = choose_route(
                req.settings.routing,
                req.local_ready,
                req.cloud_ready,
                consent,
            )?;
            let mut resolved = Vec::with_capacity(kinds.len());
            for kind in kinds {
                resolved.push(match kind {
                    BackendKind::Local => Backend::Local(
                        req.settings
                            .local_provider
                            .clone()
                            .unwrap_or_else(|| "ollama".to_string()),
                    ),
                    BackendKind::Cloud => Backend::Cloud {
                        provider_id: req.settings.cloud_provider_id.clone().ok_or(
                            "cloud routing selected but no hosted API provider is configured",
                        )?,
                    },
                });
            }
            resolved
        };

        let key = cache_key(req.context, req.target_locale, req.text);

        // Bounded cache (limit follows the live settings).
        if req.settings.cache_enabled {
            let mut cache = self.cache.lock().expect("translation cache mutex poisoned");
            cache.set_limit(req.settings.cache_max_entries);
            if let Some(text) = cache.get(&key) {
                return Ok(TranslationOutcome {
                    request_id: req.request_id.to_string(),
                    text,
                    backend: String::new(),
                    cached: true,
                    fallback_used: false,
                    protected_only: false,
                });
            }
        }

        // In-flight deduplication: identical concurrent requests share one
        // execution; the second arrival re-checks the cache after the lock.
        let lock = {
            let mut inflight = self
                .inflight
                .lock()
                .expect("translation inflight mutex poisoned");
            Arc::clone(
                inflight
                    .entry(key.clone())
                    .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(()))),
            )
        };
        let _guard = lock.lock().await;
        if req.settings.cache_enabled {
            let mut cache = self.cache.lock().expect("translation cache mutex poisoned");
            if let Some(text) = cache.get(&key) {
                return Ok(TranslationOutcome {
                    request_id: req.request_id.to_string(),
                    text,
                    backend: String::new(),
                    cached: true,
                    fallback_used: false,
                    protected_only: false,
                });
            }
        }

        let notify = self.cancel_handle(req.request_id);
        let work = self.execute(&req, &backends, &caller);
        let result = match notify {
            Some(handle) => {
                let wait = handle.notified();
                tokio::pin!(wait);
                tokio::select! {
                    res = tokio::time::timeout(
                        Duration::from_secs(req.settings.timeout_secs),
                        work,
                    ) => match res {
                        Ok(inner) => inner,
                        Err(_) => Err(format!(
                            "translation timed out after {}s",
                            req.settings.timeout_secs
                        )),
                    },
                    _ = wait => Err("translation cancelled".into()),
                }
            }
            None => {
                match tokio::time::timeout(Duration::from_secs(req.settings.timeout_secs), work)
                    .await
                {
                    Ok(inner) => inner,
                    Err(_) => Err(format!(
                        "translation timed out after {}s",
                        req.settings.timeout_secs
                    )),
                }
            }
        };

        match result {
            Ok(outcome) => {
                if req.settings.cache_enabled && !outcome.protected_only {
                    self.cache
                        .lock()
                        .expect("translation cache mutex poisoned")
                        .insert(key, outcome.text.clone());
                }
                Ok(outcome)
            }
            Err(err) => Err(err),
        }
    }

    async fn execute<F, Fut>(
        &self,
        req: &TranslateRequest<'_>,
        backends: &[Backend],
        caller: &F,
    ) -> Result<TranslationOutcome, String>
    where
        F: Fn(Backend, String) -> Fut,
        Fut: Future<Output = Result<String, String>>,
    {
        let segments = segment_text(req.text);
        if is_protected_only(&segments) {
            return Ok(TranslationOutcome {
                request_id: req.request_id.to_string(),
                text: req.text.to_string(),
                backend: String::new(),
                cached: false,
                fallback_used: false,
                protected_only: true,
            });
        }

        let translatable_count = segments
            .iter()
            .filter(|s| matches!(s, Segment::Translatable(_)))
            .count();

        let mut last_error = String::new();
        let mut fallback_used = false;
        let mut answered: Option<(Backend, String)> = None;

        for (index, backend) in backends.iter().enumerate() {
            let call_result = if translatable_count <= MAX_PER_SEGMENT_CALLS {
                translate_segmented(req, &segments, caller, backend).await
            } else {
                // Too many segments: one whole-text request guarded by the
                // preservation prompt instead of dozens of round trips.
                caller(backend.clone(), req.text.to_string()).await
            };
            match call_result {
                Ok(text) => {
                    if index > 0 {
                        fallback_used = true;
                    }
                    answered = Some((backend.clone(), text));
                    break;
                }
                Err(err) => {
                    last_error = err;
                }
            }
        }

        let (backend, text) =
            answered.ok_or_else(|| format!("translation failed: {last_error}"))?;
        Ok(TranslationOutcome {
            request_id: req.request_id.to_string(),
            text,
            backend: backend.descriptor(),
            cached: false,
            fallback_used,
            protected_only: false,
        })
    }
}

/// Translate each translatable segment individually and reassemble the
/// original layout with protected content byte-identical.
async fn translate_segmented<F, Fut>(
    req: &TranslateRequest<'_>,
    segments: &[Segment],
    caller: &F,
    backend: &Backend,
) -> Result<String, String>
where
    F: Fn(Backend, String) -> Fut,
    Fut: Future<Output = Result<String, String>>,
{
    let mut out = String::with_capacity(req.text.len());
    for segment in segments {
        match segment {
            Segment::Protected(raw) => out.push_str(raw),
            Segment::Translatable(raw) => {
                let translated = caller(backend.clone(), raw.clone()).await?;
                // Keep the segment's own leading/trailing layout verbatim.
                let lead = raw.len() - raw.trim_start().len();
                let trail = raw.len() - raw.trim_end().len();
                out.push_str(&raw[..lead]);
                out.push_str(translated.trim());
                out.push_str(&raw[raw.len() - trail..]);
            }
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// HTTP transports (used by ui.rs; kept here so the module is self-contained)
// ---------------------------------------------------------------------------

fn extract_error_reason(body: &str) -> String {
    let reason = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| {
            v.pointer("/error/message")
                .or_else(|| v.pointer("/error"))
                .and_then(|m| m.as_str().map(str::to_string))
        })
        .unwrap_or_else(|| body.to_string());
    let mut short: String = reason.chars().take(200).collect();
    // Defense in depth: an API error must never echo the key back.
    if short.contains("Bearer ") {
        short = short.split("Bearer ").next().unwrap_or("").to_string();
    }
    short
}

/// One-shot translation through a local runtime (Ollama or LM Studio).
/// Non-streaming on purpose: one answer, no UI streaming surface.
pub async fn translate_via_local(
    client: &reqwest::Client,
    runtime: &str,
    base_url: &str,
    model: &str,
    system: &str,
    user: &str,
) -> Result<String, String> {
    ensure_loopback_endpoint(base_url)?;
    if model.is_empty() {
        return Err("no local model configured for translation".into());
    }
    let url = match runtime {
        "ollama" => format!("{}/api/chat", base_url.trim_end_matches('/')),
        "lmstudio" => format!("{}/v1/chat/completions", base_url.trim_end_matches('/')),
        other => return Err(format!("unknown local runtime '{other}'")),
    };
    let body = match runtime {
        "ollama" => serde_json::json!({
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user}
            ],
            "stream": false
        }),
        _ => serde_json::json!({
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user}
            ],
            "stream": false,
            "temperature": 0.2
        }),
    };
    let response = client
        .post(&url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("local translation request failed: {e}"))?;
    let status = response.status();
    let raw = response
        .text()
        .await
        .map_err(|e| format!("reading local translation reply failed: {e}"))?;
    if !status.is_success() {
        return Err(format!(
            "local runtime returned HTTP {}: {}",
            status.as_u16(),
            extract_error_reason(&raw)
        ));
    }
    let value: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| format!("invalid JSON from local runtime: {e}"))?;
    let content = match runtime {
        "ollama" => value
            .pointer("/message/content")
            .and_then(|v| v.as_str())
            .map(str::to_string),
        _ => value
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .map(str::to_string),
    };
    let content = content.ok_or_else(|| {
        format!("local runtime reply had no message content ({runtime})")
    })?;
    if content.trim().is_empty() {
        return Err("local runtime returned an empty translation".into());
    }
    Ok(content)
}

/// One-shot translation through an OpenAI-compatible hosted endpoint. The
/// API key is sent as a bearer header and never logged; failures report the
/// HTTP status plus a short provider reason only.
pub async fn translate_via_cloud(
    client: &reqwest::Client,
    base_url: &str,
    api_key: &str,
    model: &str,
    system: &str,
    user: &str,
) -> Result<String, String> {
    if api_key.is_empty() {
        return Err("no API key stored for the selected cloud provider".into());
    }
    if model.is_empty() {
        return Err("no model configured for cloud translation".into());
    }
    let base = base_url.trim_end_matches('/').to_string();
    let url = if base.ends_with("/chat/completions") {
        base
    } else {
        format!("{base}/chat/completions")
    };
    let body = serde_json::json!({
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user}
        ],
        "temperature": 0.2,
        "stream": false
    });
    let response = client
        .post(&url)
        .bearer_auth(api_key)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("cloud translation request failed: {e}"))?;
    let status = response.status();
    let raw = response
        .text()
        .await
        .map_err(|e| format!("reading cloud translation reply failed: {e}"))?;
    if !status.is_success() {
        return Err(format!(
            "cloud provider returned HTTP {}: {}",
            status.as_u16(),
            extract_error_reason(&raw)
        ));
    }
    let value: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| format!("invalid JSON from cloud provider: {e}"))?;
    let content = value
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .ok_or("cloud provider reply had no message content")?;
    if content.trim().is_empty() {
        return Err("cloud provider returned an empty translation".into());
    }
    Ok(content)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn settings(mode: TranslationRoutingMode) -> TranslationSettings {
        TranslationSettings {
            routing: mode,
            local_provider: Some("ollama".into()),
            local_model: Some("llama3".into()),
            cloud_provider_id: Some("openai".into()),
            cloud_model: Some("gpt-4o-mini".into()),
            ..TranslationSettings::default()
        }
    }

    // ---- routing ----

    #[test]
    fn local_only_never_falls_back_to_cloud() {
        for cloud_ready in [true, false] {
            for consent in [true, false] {
                let route = choose_route(
                    TranslationRoutingMode::LocalOnly,
                    true,
                    cloud_ready,
                    consent,
                )
                .expect("local is ready");
                assert_eq!(route, vec![BackendKind::Local]);
                assert!(!route.contains(&BackendKind::Cloud));
            }
        }
    }

    #[test]
    fn local_only_refuses_when_no_local_provider() {
        for cloud_ready in [true, false] {
            for consent in [true, false] {
                let route = choose_route(
                    TranslationRoutingMode::LocalOnly,
                    false,
                    cloud_ready,
                    consent,
                );
                assert!(route.is_err(), "local-only must fail closed without local");
                if let Ok(list) = route {
                    assert!(!list.contains(&BackendKind::Cloud));
                }
            }
        }
    }

    #[test]
    fn cloud_routing_requires_consent() {
        for mode in [
            TranslationRoutingMode::CloudOnly,
            TranslationRoutingMode::CloudFirst,
        ] {
            let route = choose_route(mode, true, true, false);
            assert!(route.is_err(), "{:?} without consent must refuse", mode);
        }
    }

    #[test]
    fn local_first_falls_back_only_with_consent() {
        let route = choose_route(TranslationRoutingMode::LocalFirst, true, true, true)
            .expect("both ready");
        assert_eq!(
            route,
            vec![BackendKind::Local, BackendKind::Cloud],
            "fallback allowed with consent"
        );
        let route = choose_route(TranslationRoutingMode::LocalFirst, true, true, false)
            .expect("local ready");
        assert_eq!(route, vec![BackendKind::Local], "no cloud without consent");
    }

    #[test]
    fn cloud_first_falls_back_to_local() {
        let route = choose_route(TranslationRoutingMode::CloudFirst, true, true, true)
            .expect("both ready");
        assert_eq!(route, vec![BackendKind::Cloud, BackendKind::Local]);
        let route = choose_route(TranslationRoutingMode::CloudFirst, true, false, true)
            .expect("consent given, cloud not configured");
        assert_eq!(route, vec![BackendKind::Local]);
    }

    // ---- settings validation ----

    #[test]
    fn validation_bounds() {
        let mut ts = settings(TranslationRoutingMode::LocalOnly);
        assert!(validate_translation_settings(&ts).is_ok());
        ts.cache_max_entries = 1001;
        assert!(validate_translation_settings(&ts).is_err());
        ts.cache_max_entries = 200;
        ts.timeout_secs = 4;
        assert!(validate_translation_settings(&ts).is_err());
        ts.timeout_secs = 301;
        assert!(validate_translation_settings(&ts).is_err());
        ts.timeout_secs = 90;
        ts.local_provider = Some("webchat".into());
        assert!(validate_translation_settings(&ts).is_err());
        ts.local_provider = None;
        ts.routing = TranslationRoutingMode::Manual;
        assert!(validate_translation_settings(&ts).is_err(), "manual needs a provider");
        ts.manual_provider = Some("api:openrouter".into());
        assert!(validate_translation_settings(&ts).is_ok());
        ts.manual_provider = Some("api:bad id!".into());
        assert!(validate_translation_settings(&ts).is_err());
    }

    // ---- locale tags ----

    #[test]
    fn tag_validation() {
        for ok in ["en-US", "hi-IN", "de", "zh-Hans-CN", "pt-BR"] {
            assert!(is_bcp47_like(ok), "{ok} should be valid");
        }
        for bad in ["", "e", "toolongtagname-x", "en..US", "1n-US", "en-!"] {
            assert!(!is_bcp47_like(bad), "{bad} should be invalid");
        }
    }

    // ---- endpoint policy ----

    #[test]
    fn loopback_policy() {
        for ok in [
            "http://localhost:11434",
            "http://127.0.0.1:1234/v1",
            "http://127.5.4.3:8080",
            "http://[::1]:1234",
            "http://mine.localhost:9999",
        ] {
            assert!(ensure_loopback_endpoint(ok).is_ok(), "{ok} is loopback");
        }
        for bad in [
            "https://api.openai.com/v1",
            "http://10.0.0.4:11434",
            "ftp://localhost:11434",
            "not a url",
            "http://",
        ] {
            assert!(ensure_loopback_endpoint(bad).is_err(), "{bad} must be refused");
        }
    }

    // ---- segmentation ----

    fn protected_texts(text: &str) -> Vec<String> {
        segment_text(text)
            .into_iter()
            .filter_map(|s| match s {
                Segment::Protected(raw) => Some(raw),
                Segment::Translatable(_) => None,
            })
            .collect()
    }

    #[test]
    fn fenced_code_is_protected() {
        let text = "Please fix\n```rust\nfn main() { println!(\"hi\"); }\n```\nthanks a lot";
        let segments = segment_text(text);
        assert!(matches!(segments[0], Segment::Translatable(_)));
        assert!(matches!(segments[1], Segment::Protected(_)));
        assert!(matches!(segments[2], Segment::Translatable(_)));
        let protected = protected_texts(text).join("");
        assert!(protected.contains("fn main()"), "code must stay verbatim");
    }

    #[test]
    fn unterminated_fence_is_protected_to_end() {
        let text = "look at this\n```\nstuff that never closes";
        let segments = segment_text(text);
        assert!(matches!(segments.last(), Some(Segment::Protected(_))));
    }

    #[test]
    fn inline_constructs_are_protected() {
        let text = "See `config.json` then https://example.com/a?b=1 and send {user_name} to C:\\dir\\file.txt or /etc/hosts now";
        let protected = protected_texts(text).join("\n");
        assert!(protected.contains("`config.json`"));
        assert!(protected.contains("https://example.com/a?b=1"));
        assert!(protected.contains("{user_name}"));
        assert!(protected.contains("C:\\dir\\file.txt"));
        assert!(protected.contains("/etc/hosts"));
        // And the translatable prose survives around them.
        let segments = segment_text(text);
        assert!(matches!(segments[0], Segment::Translatable(_)));
    }

    #[test]
    fn latex_and_money_are_distinguished() {
        let text = "It costs $5 or $6 today, while $$\\frac{1}{2}$$ is math and \\(x^2\\) inline";
        let protected = protected_texts(text).join("\n");
        assert!(protected.contains("$$\\frac{1}{2}$$"));
        assert!(!protected.contains("$5"), "money must stay translatable");
    }

    #[test]
    fn whole_json_is_protected() {
        let text = "{\"key\": \"value\", \"n\": 42}";
        let segments = segment_text(text);
        assert_eq!(segments.len(), 1);
        assert!(matches!(segments[0], Segment::Protected(_)));
    }

    #[test]
    fn unix_path_heuristic_ignores_fractions() {
        let text = "mix 1/2 with 3/4 but keep ./scripts/build.sh and /usr/local/bin";
        let protected = protected_texts(text).join("\n");
        assert!(!protected.contains("1/2"));
        assert!(protected.contains("./scripts/build.sh"));
        assert!(protected.contains("/usr/local/bin"));
    }

    // ---- cache ----

    #[test]
    fn lru_bounds_and_eviction() {
        let mut cache = LruCache::new(2);
        cache.insert("a".into(), "1".into());
        cache.insert("b".into(), "2".into());
        cache.get("a"); // bump a
        cache.insert("c".into(), "3".into()); // evicts b
        assert!(cache.get("b").is_none());
        assert!(cache.get("a").is_some());
        assert!(cache.get("c").is_some());
        cache.set_limit(1); // shrink evicts again
        assert_eq!(cache.len(), 1);
        assert_eq!(cache.clear(), 1);
        assert_eq!(cache.len(), 0);
    }

    // ---- orchestration ----

    fn outcome_of(result: Result<TranslationOutcome, String>) -> TranslationOutcome {
        result.expect("translate should succeed")
    }

    #[tokio::test]
    async fn translates_translatable_segments_only() {
        let service = TranslationService::new();
        let ts = settings(TranslationRoutingMode::LocalOnly);
        let text = "Say hello\n```js\nconst a = 1;\n```\nand goodbye";
        let calls = Arc::new(AtomicUsize::new(0));
        let calls2 = Arc::clone(&calls);
        let req = TranslateRequest {
            request_id: "r1",
            text,
            target_locale: "hi-IN",
            settings: &ts,
            context: "local:ollama/llama3",
            local_ready: true,
            cloud_ready: true,
            manual_backend: None,
        };
        let outcome = outcome_of(
            service
                .translate(req, move |backend, segment| {
                    let calls = Arc::clone(&calls2);
                    async move {
                        assert!(matches!(backend, Backend::Local(_)));
                        assert!(!segment.contains("const a"), "code must not be sent");
                        calls.fetch_add(1, Ordering::SeqCst);
                        Ok(format!("[{}]", segment.trim()))
                    }
                })
                .await,
        );
        assert_eq!(calls.load(Ordering::SeqCst), 2, "two prose segments");
        assert!(outcome.text.contains("```js\nconst a = 1;\n```"));
        assert!(outcome.text.contains("[Say hello]"));
        assert!(outcome.text.contains("[and goodbye]"));
        assert_eq!(outcome.backend, "local:ollama");
        assert!(!outcome.protected_only);
    }

    #[tokio::test]
    async fn protected_only_text_never_calls_a_provider() {
        let service = TranslationService::new();
        let ts = settings(TranslationRoutingMode::LocalOnly);
        let req = TranslateRequest {
            request_id: "r2",
            text: "{\"a\": 1}",
            target_locale: "de-DE",
            settings: &ts,
            context: "ctx",
            local_ready: true,
            cloud_ready: true,
            manual_backend: None,
        };
        let outcome = outcome_of(
            service
                .translate(req, |_, _| async {
                    panic!("provider must not be called for protected-only text")
                })
                .await,
        );
        assert!(outcome.protected_only);
        assert_eq!(outcome.text, "{\"a\": 1}");
    }

    #[tokio::test]
    async fn cache_hit_skips_the_provider() {
        let service = TranslationService::new();
        let ts = settings(TranslationRoutingMode::LocalOnly);
        let calls = Arc::new(AtomicUsize::new(0));
        let make_req = || TranslateRequest {
            request_id: "r3",
            text: "just prose",
            target_locale: "fr-FR",
            settings: &ts,
            context: "ctx",
            local_ready: true,
            cloud_ready: false,
            manual_backend: None,
        };
        let calls2 = Arc::clone(&calls);
        let first = outcome_of(
            service
                .translate(make_req(), move |_, text| {
                    let calls = Arc::clone(&calls2);
                    async move {
                        calls.fetch_add(1, Ordering::SeqCst);
                        Ok(text)
                    }
                })
                .await,
        );
        assert!(!first.cached);
        let second = outcome_of(
            service
                .translate(make_req(), |_, _| async {
                    panic!("cached request must not reach the provider")
                })
                .await,
        );
        assert!(second.cached);
        assert_eq!(first.text, second.text);
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn duplicate_concurrent_requests_share_one_call() {
        let service = Arc::new(TranslationService::new());
        let ts = settings(TranslationRoutingMode::LocalOnly);
        let calls = Arc::new(AtomicUsize::new(0));
        let mut handles = Vec::new();
        for _ in 0..3 {
            let service = Arc::clone(&service);
            let calls = Arc::clone(&calls);
            let ts = ts.clone();
            handles.push(tokio::spawn(async move {
                let req = TranslateRequest {
                    request_id: "r4",
                    text: "same text",
                    target_locale: "es-ES",
                    settings: &ts,
                    context: "ctx",
                    local_ready: true,
                    cloud_ready: false,
                    manual_backend: None,
                };
                service
                    .translate(req, move |_, text| {
                        let calls = Arc::clone(&calls);
                        async move {
                            calls.fetch_add(1, Ordering::SeqCst);
                            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                            Ok(text.to_uppercase())
                        }
                    })
                    .await
                    .expect("should translate")
            }));
        }
        for handle in handles {
            let _ = handle.await.expect("task joined");
        }
        assert_eq!(
            calls.load(Ordering::SeqCst),
            1,
            "dedup must collapse identical concurrent requests"
        );
    }

    #[tokio::test]
    async fn fallback_runs_only_when_listed() {
        let service = TranslationService::new();
        let mut ts = settings(TranslationRoutingMode::LocalFirst);
        ts.cloud_consent = true;
        let req = TranslateRequest {
            request_id: "r5",
            text: "prose only",
            target_locale: "de-DE",
            settings: &ts,
            context: "ctx",
            local_ready: true,
            cloud_ready: true,
            manual_backend: None,
        };
        let outcome = outcome_of(
            service
                .translate(req, |backend, text| async move {
                    match backend {
                        Backend::Local(_) => Err("ollama is down".into()),
                        Backend::Cloud { .. } => Ok(format!("cloud:{text}")),
                    }
                })
                .await,
        );
        assert!(outcome.fallback_used);
        assert_eq!(outcome.backend, "cloud:openai");
    }

    #[tokio::test]
    async fn local_first_without_consent_has_no_fallback() {
        let service = TranslationService::new();
        let ts = settings(TranslationRoutingMode::LocalFirst); // consent false
        let req = TranslateRequest {
            request_id: "r6",
            text: "prose only",
            target_locale: "de-DE",
            settings: &ts,
            context: "ctx",
            local_ready: true,
            cloud_ready: true,
            manual_backend: None,
        };
        let result = service
            .translate(req, |backend, _| async move {
                match backend {
                    Backend::Local(_) => Err("ollama is down".into()),
                    Backend::Cloud { .. } => Ok("cloud answered".into()),
                }
            })
            .await;
        let err = result.expect_err(
            "without consent there is no cloud fallback, so a failed local backend must fail the request",
        );
        assert!(
            err.contains("ollama is down"),
            "the failure must be the local one, not a cloud answer: {err}"
        );
    }

    #[tokio::test]
    async fn manual_cloud_backend_requires_consent() {
        let service = TranslationService::new();
        let mut ts = settings(TranslationRoutingMode::Manual);
        ts.cloud_consent = false;
        let req = TranslateRequest {
            request_id: "r7",
            text: "prose",
            target_locale: "de-DE",
            settings: &ts,
            context: "ctx",
            local_ready: true,
            cloud_ready: true,
            manual_backend: Some(Backend::Cloud {
                provider_id: "openai".into(),
            }),
        };
        let result = service
            .translate(req, |_, _| async { Ok("x".to_string()) })
            .await;
        assert!(result.is_err(), "manual cloud without consent must refuse");
    }

    #[tokio::test]
    async fn timeout_is_enforced() {
        let mut ts = settings(TranslationRoutingMode::LocalOnly);
        ts.timeout_secs = 5;
        let service = TranslationService::new();
        let req = TranslateRequest {
            request_id: "r8",
            text: "prose",
            target_locale: "de-DE",
            settings: &ts,
            context: "ctx",
            local_ready: true,
            cloud_ready: false,
            manual_backend: None,
        };
        tokio::time::pause();
        let result = service
            .translate(req, |_, _| async {
                tokio::time::sleep(Duration::from_secs(60)).await;
                Ok("too late".to_string())
            })
            .await;
        tokio::time::resume();
        let err = result.expect_err("must time out");
        assert!(err.contains("timed out"), "got: {err}");
    }

    #[tokio::test]
    async fn cancellation_works_even_before_the_wait_starts() {
        let ts = settings(TranslationRoutingMode::LocalOnly);
        let service = TranslationService::new();
        service.register_job("r9");
        // Cancel BEFORE the request runs: notify_one stores a permit.
        assert!(service.cancel("r9"));
        let req = TranslateRequest {
            request_id: "r9",
            text: "prose",
            target_locale: "de-DE",
            settings: &ts,
            context: "ctx",
            local_ready: true,
            cloud_ready: false,
            manual_backend: None,
        };
        let result = service
            .translate(req, |_, _| async {
                // Never resolves: with a stored cancel permit, only the
                // cancellation branch can complete this select.
                std::future::pending::<Result<String, String>>().await
            })
            .await;
        service.finish_job("r9");
        let err = result.expect_err("pre-cancelled request must be cancelled");
        assert!(err.contains("cancelled"), "got: {err}");
    }

    #[tokio::test]
    async fn invalid_target_locale_is_refused() {
        let service = TranslationService::new();
        let ts = settings(TranslationRoutingMode::LocalOnly);
        let req = TranslateRequest {
            request_id: "r10",
            text: "prose",
            target_locale: "not a tag!",
            settings: &ts,
            context: "ctx",
            local_ready: true,
            cloud_ready: false,
            manual_backend: None,
        };
        assert!(service
            .translate(req, |_, _| async { Ok("x".to_string()) })
            .await
            .is_err());
    }

    // ---- prompt ----

    #[test]
    fn system_prompt_pins_preservation_rules() {
        let prompt = translation_system_prompt("hi-IN");
        assert!(prompt.contains("hi-IN"));
        assert!(prompt.contains("ONLY"));
        assert!(prompt.contains("{placeholder}"));
        assert!(prompt.contains("Never translate"));
    }

    // ---- error redaction ----

    #[test]
    fn error_reason_is_short_and_key_free() {
        let body = r#"{"error":{"message":"bad key sk-Bearer abcdef should not leak"}}""#;
        let reason = extract_error_reason(body);
        assert!(reason.len() <= 220);
        assert!(!reason.contains("Bearer abcdef"), "key fragment must be cut");
    }
}
