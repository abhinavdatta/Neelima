//! AIQ-3A: Provider Capability Registry.
//!
//! One normalized record per (provider, model) with PER-FIELD provenance.
//! Nothing is fabricated: a capability with no evidence is `unknown`, and a
//! value that exists always carries where it came from
//! (provider-reported / official-docs / ui-observed / user-declared /
//! inferred) plus when it was retrieved so staleness can be shown. User
//! edits always land as `user-declared`. Subscriptions and plan labels are
//! NEVER mapped to capabilities (AIQ-4 boundary).
//!
//! Persistence: `<app_data>/capability-registry.json`, bounded to 512 model
//! records. The store is the only writer; commands validate inputs before
//! anything reaches the file.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use tauri::Manager;
use std::path::PathBuf;
use std::sync::Mutex;

/// Maximum number of (provider, model) records kept in the file.
pub const MAX_RECORDS: usize = 512;

/// Records older than this are surfaced as "may be stale" (informational;
/// nothing is auto-deleted — deleting evidence is never automatic).
pub const STALE_AFTER_DAYS: u64 = 30;

/// Where a capability value came from. Serde matches the UI's provenance
/// strings ("provider-reported", "official docs", …) 1:1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Provenance {
    #[serde(rename = "provider-reported")]
    ProviderReported,
    #[serde(rename = "official docs")]
    OfficialDocs,
    #[serde(rename = "UI-observed")]
    UiObserved,
    #[serde(rename = "user-declared")]
    UserDeclared,
    #[serde(rename = "inferred")]
    Inferred,
    #[serde(rename = "unknown")]
    Unknown,
}

impl Provenance {
    pub fn as_str(&self) -> &'static str {
        match self {
            Provenance::ProviderReported => "provider-reported",
            Provenance::OfficialDocs => "official docs",
            Provenance::UiObserved => "UI-observed",
            Provenance::UserDeclared => "user-declared",
            Provenance::Inferred => "inferred",
            Provenance::Unknown => "unknown",
        }
    }
}

/// One capability value with its evidence. `value: None` + `Unknown` is the
/// honest "we do not know" state and is rendered as such by the UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Stated<T> {
    #[serde(default)]
    pub value: Option<T>,
    pub provenance: Provenance,
    /// Epoch ms when the value was last confirmed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retrieved_at_ms: Option<u64>,
    /// Free-form source note (e.g. "GET /v1/models", "model id pattern").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

impl<T> Stated<T> {
    pub fn unknown() -> Self {
        Stated { value: None, provenance: Provenance::Unknown, retrieved_at_ms: None, source: None }
    }
    pub fn stated(value: T, provenance: Provenance, now_ms: u64, source: &str) -> Self {
        Stated {
            value: Some(value),
            provenance,
            retrieved_at_ms: Some(now_ms),
            source: Some(source.to_string()),
        }
    }
}

/// Normalized capabilities for one (provider, model). Every field carries its
/// own provenance; there is deliberately no "defaults per provider family"
/// table here — assuming capabilities IS the fabrication this registry exists
/// to prevent.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelCapabilities {
    pub provider_id: String,
    pub model: String,
    pub context_window_tokens: Stated<u64>,
    pub max_output_tokens: Stated<u64>,
    /// Thinking levels the model actually exposes (e.g. ["low","normal","high"]).
    pub reasoning_levels: Stated<Vec<String>>,
    pub streaming: Stated<bool>,
    pub tool_calling: Stated<bool>,
    pub vision: Stated<bool>,
    pub file_support: Stated<bool>,
    pub structured_output: Stated<bool>,
    /// "available" | "deprecated" — availability as observed, never guessed
    /// from a subscription label.
    pub availability: Stated<String>,
    /// AIQ-5 pricing-store version reference (set by the usage phase).
    pub pricing_version: Stated<String>,
    /// Free-text note (e.g. observed rate limits from provider docs). Never
    /// machine-acted-on.
    pub rate_limit_note: Stated<String>,
}

impl ModelCapabilities {
    pub fn unknown(provider_id: &str, model: &str) -> Self {
        ModelCapabilities {
            provider_id: provider_id.to_string(),
            model: model.to_string(),
            context_window_tokens: Stated::unknown(),
            max_output_tokens: Stated::unknown(),
            reasoning_levels: Stated::unknown(),
            streaming: Stated::unknown(),
            tool_calling: Stated::unknown(),
            vision: Stated::unknown(),
            file_support: Stated::unknown(),
            structured_output: Stated::unknown(),
            availability: Stated::unknown(),
            pricing_version: Stated::unknown(),
            rate_limit_note: Stated::unknown(),
        }
    }

    /// True when any evidence in the record is older than STALE_AFTER_DAYS.
    pub fn may_be_stale(&self, now_ms: u64) -> bool {
        let fields = [
            self.context_window_tokens.retrieved_at_ms,
            self.max_output_tokens.retrieved_at_ms,
            self.reasoning_levels.retrieved_at_ms,
            self.streaming.retrieved_at_ms,
            self.tool_calling.retrieved_at_ms,
            self.vision.retrieved_at_ms,
            self.file_support.retrieved_at_ms,
            self.structured_output.retrieved_at_ms,
            self.availability.retrieved_at_ms,
        ];
        fields
            .into_iter()
            .flatten()
            .any(|t| now_ms.saturating_sub(t) > STALE_AFTER_DAYS * 24 * 3600 * 1000)
    }
}

/// User-supplied patch (AIQ-3A: users declare; the registry records the
/// declaration). Every present field lands as `user-declared`.
#[derive(Debug, Clone, Deserialize)]
pub struct CapabilityPatch {
    pub context_window_tokens: Option<u64>,
    pub max_output_tokens: Option<u64>,
    pub reasoning_levels: Option<Vec<String>>,
    pub streaming: Option<bool>,
    pub tool_calling: Option<bool>,
    pub vision: Option<bool>,
    pub file_support: Option<bool>,
    pub structured_output: Option<bool>,
    pub availability: Option<String>,
    pub rate_limit_note: Option<String>,
}

/// In-memory registry backed by `<app_data>/capability-registry.json`.
#[derive(Default)]
pub struct RegistryStore {
    inner: Mutex<Option<RegistryInner>>,
}

#[derive(Default, Clone, Serialize, Deserialize)]
struct RegistryInner {
    /// provider_id → model → capabilities. BTreeMap keeps the file stable.
    entries: BTreeMap<String, BTreeMap<String, ModelCapabilities>>,
}

fn registry_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("capability-registry.json"))
}

impl RegistryStore {
    fn load(&self, app: &tauri::AppHandle) -> RegistryInner {
        let mut guard = self.inner.lock().unwrap();
        if guard.is_none() {
            let loaded = registry_path(app)
                .and_then(|path| std::fs::read(path).ok())
                .and_then(|bytes| serde_json::from_slice::<RegistryInner>(&bytes).ok())
                .unwrap_or_default();
            *guard = Some(loaded);
        }
        guard.as_ref().expect("registry just loaded").clone()
    }

    fn persist(&self, app: &tauri::AppHandle, inner: &RegistryInner) -> Result<(), String> {
        let Some(path) = registry_path(app) else {
            return Err("capability registry: no app data dir".into());
        };
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let bytes = serde_json::to_vec_pretty(inner).map_err(|e| e.to_string())?;
        std::fs::write(&path, &bytes).map_err(|e| e.to_string())
    }

    pub fn get(&self, app: &tauri::AppHandle, provider_id: &str, model: &str) -> ModelCapabilities {
        let inner = self.load(app);
        inner
            .entries
            .get(provider_id)
            .and_then(|models| models.get(model))
            .cloned()
            .unwrap_or_else(|| ModelCapabilities::unknown(provider_id, model))
    }

    /// Record user-declared capabilities (AIQ-3A: user edits keep user
    /// provenance; nothing else may claim user-declared).
    pub fn set_user_declared(
        &self,
        app: &tauri::AppHandle,
        provider_id: &str,
        model: &str,
        patch: &CapabilityPatch,
        now_ms: u64,
    ) -> Result<ModelCapabilities, String> {
        let provider_id = sanitize_token(provider_id, 64);
        let model = sanitize_token(model, 128);
        if provider_id.is_empty() || model.is_empty() {
            return Err("capability registry: provider and model are required".into());
        }
        let mut inner = self.load(app);
        let record = inner
            .entries
            .entry(provider_id.clone())
            .or_insert_with(|| BTreeMap::new());
        let cap = record
            .entry(model.clone())
            .or_insert_with(|| ModelCapabilities::unknown(&provider_id, &model));
        let source = "user settings";
        if let Some(v) = patch.context_window_tokens {
            cap.context_window_tokens = Stated::stated(v, Provenance::UserDeclared, now_ms, source);
        }
        if let Some(v) = patch.max_output_tokens {
            cap.max_output_tokens = Stated::stated(v, Provenance::UserDeclared, now_ms, source);
        }
        if let Some(v) = patch.reasoning_levels.clone() {
            let cleaned: Vec<String> = v
                .into_iter()
                .map(|s| sanitize_token(&s, 24))
                .filter(|s| !s.is_empty())
                .take(8)
                .collect();
            cap.reasoning_levels = Stated::stated(cleaned, Provenance::UserDeclared, now_ms, source);
        }
        if let Some(v) = patch.streaming {
            cap.streaming = Stated::stated(v, Provenance::UserDeclared, now_ms, source);
        }
        if let Some(v) = patch.tool_calling {
            cap.tool_calling = Stated::stated(v, Provenance::UserDeclared, now_ms, source);
        }
        if let Some(v) = patch.vision {
            cap.vision = Stated::stated(v, Provenance::UserDeclared, now_ms, source);
        }
        if let Some(v) = patch.file_support {
            cap.file_support = Stated::stated(v, Provenance::UserDeclared, now_ms, source);
        }
        if let Some(v) = patch.structured_output {
            cap.structured_output = Stated::stated(v, Provenance::UserDeclared, now_ms, source);
        }
        if let Some(v) = patch.availability.clone() {
            let value = match v.as_str() {
                "available" | "deprecated" => v,
                _ => return Err("capability registry: availability must be available|deprecated".into()),
            };
            cap.availability = Stated::stated(value, Provenance::UserDeclared, now_ms, source);
        }
        if let Some(v) = patch.rate_limit_note.clone() {
            cap.rate_limit_note = Stated::stated(v.chars().take(300).collect::<String>(), Provenance::UserDeclared, now_ms, source);
        }
        let updated = cap.clone();
        enforce_bound(&mut inner);
        self.persist(app, &inner)?;
        Ok(updated)
    }

    /// Record model EXISTENCE discovered from the provider itself (the
    /// `/v1/models`-style listing). Provider-reported provenance, availability
    /// only — no capability is invented from a model id.
    pub fn note_discovered_models(
        &self,
        app: &tauri::AppHandle,
        provider_id: &str,
        models: &[String],
        now_ms: u64,
    ) -> Result<usize, String> {
        let provider_id = sanitize_token(provider_id, 64);
        if provider_id.is_empty() {
            return Err("capability registry: provider is required".into());
        }
        let mut inner = self.load(app);
        let record = inner
            .entries
            .entry(provider_id.clone())
            .or_insert_with(|| BTreeMap::new());
        let mut noted = 0usize;
        for model in models.iter().take(64) {
            let model = sanitize_token(model, 128);
            if model.is_empty() {
                continue;
            }
            let cap = record
                .entry(model.clone())
                .or_insert_with(|| ModelCapabilities::unknown(&provider_id, &model));
            cap.availability = Stated::stated(
                "available".to_string(),
                Provenance::ProviderReported,
                now_ms,
                "provider model listing",
            );
            noted += 1;
        }
        enforce_bound(&mut inner);
        self.persist(app, &inner)?;
        Ok(noted)
    }

    pub fn list(&self, app: &tauri::AppHandle, now_ms: u64) -> Vec<ModelCapabilities> {
        let inner = self.load(app);
        inner
            .entries
            .values()
            .flat_map(|models| models.values().cloned())
            .collect()
    }
}

/// Keep the file bounded: drop the oldest records when over MAX_RECORDS.
fn enforce_bound(inner: &mut RegistryInner) {
    let mut total: usize = inner.entries.values().map(|m| m.len()).sum();
    if total <= MAX_RECORDS {
        return;
    }
    while total > MAX_RECORDS {
        // Find the record with the oldest maximum retrieved_at (missing
        // timestamps count as oldest) and remove it.
        let mut oldest: Option<(String, String, u64)> = None;
        for (provider, models) in inner.entries.iter() {
            for (model, cap) in models.iter() {
                let newest = [
                    cap.context_window_tokens.retrieved_at_ms,
                    cap.availability.retrieved_at_ms,
                    cap.max_output_tokens.retrieved_at_ms,
                ]
                .into_iter()
                .flatten()
                .min()
                .unwrap_or(0);
                if oldest.as_ref().map(|(_, _, t)| newest < *t).unwrap_or(true) {
                    oldest = Some((provider.clone(), model.clone(), newest));
                }
            }
        }
        let Some((provider, model, _)) = oldest else { break };
        if let Some(models) = inner.entries.get_mut(&provider) {
            models.remove(&model);
            total -= 1;
            if models.is_empty() {
                inner.entries.remove(&provider);
            }
        } else {
            break;
        }
    }
}

/// Conservative token sanitizer for ids coming from the webview.
fn sanitize_token(value: &str, max: usize) -> String {
    value
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':' | '/' | '@'))
        .take(max)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    // AIQ-3: an absent record is ALL-UNKNOWN — the registry never invents a
    // capability to fill a gap.
    #[test]
    fn unknown_records_stay_unknown() {
        let cap = ModelCapabilities::unknown("openai", "gpt-x");
        assert_eq!(cap.context_window_tokens.value, None);
        assert_eq!(cap.context_window_tokens.provenance, Provenance::Unknown);
        assert_eq!(cap.vision.value, None);
        // No retrieved timestamps → the staleness check has no evidence to
        // judge and must NOT claim staleness.
        assert!(!cap.may_be_stale(10_000_000_000));
    }

    // AIQ-3: staleness is computed from retrieved timestamps only.
    #[test]
    fn staleness_uses_retrieved_timestamps() {
        let now = 1_800_000_000_000u64;
        let mut cap = ModelCapabilities::unknown("p", "m");
        cap.context_window_tokens = Stated::stated(128_000, Provenance::OfficialDocs, now - 1_000, "docs");
        assert!(!cap.may_be_stale(now));
        cap.context_window_tokens.retrieved_at_ms = Some(now - 40 * 24 * 3600 * 1000);
        assert!(cap.may_be_stale(now), "40-day-old evidence must be flagged");
    }

    // AIQ-3: the bound drops the oldest evidence first and never panics.
    #[test]
    fn registry_bound_drops_oldest() {
        let mut inner = RegistryInner::default();
        for i in 0..4u64 {
            let mut cap = ModelCapabilities::unknown("p", &format!("m{i}"));
            cap.availability = Stated::stated("available".to_string(), Provenance::ProviderReported, 1_000 + i, "test");
            inner
                .entries
                .entry("p".into())
                .or_default()
                .insert(format!("m{i}"), cap);
        }
        // Shrink the bound for the test by calling enforce with a full map.
        // MAX_RECORDS is 512; simulate overflow by inserting many.
        for i in 4..520u64 {
            let mut cap = ModelCapabilities::unknown("p", &format!("m{i}"));
            cap.availability = Stated::stated("available".to_string(), Provenance::ProviderReported, 1_000 + i, "test");
            inner
                .entries
                .entry("p".into())
                .or_default()
                .insert(format!("m{i}"), cap);
        }
        enforce_bound(&mut inner);
        let total: usize = inner.entries.values().map(|m| m.len()).sum();
        assert!(total <= MAX_RECORDS, "bound enforced: {total}");
        // The oldest record (m0) must have been dropped first.
        assert!(!inner.entries.get("p").map(|m| m.contains_key("m0")).unwrap_or(false));
    }

    #[test]
    fn sanitize_token_strips_hostile_input() {
        assert_eq!(sanitize_token("gpt-4o<script>", 64), "gpt-4oscript");
        assert_eq!(sanitize_token(&"a".repeat(300), 64).len(), 64);
        assert_eq!(sanitize_token("ok.model_1:2/3@x", 64), "ok.model_1:2/3@x");
    }
}
