//! AIQ-5: usage accounting — an honest, local, source-labelled event store.
//!
//! Design (matches `ui/src/aiq/usage.ts`, whose tested aggregation remains
//! the single summarizer — the backend is a dumb, bounded store):
//!   • API providers: one event per completed reply. Provider-REPORTED usage
//!     is recorded when the stream actually carried a usage object;
//!     otherwise a chars÷4 ESTIMATE is recorded and labelled `estimated`.
//!     Nothing is invented to fill `cached`/`reasoning` — they stay absent.
//!   • Browser providers: usage is NOT visible through permitted means, so
//!     the event is an ESTIMATE from the same chars÷4 heuristic, labelled
//!     `estimated` end to end. If a future permitted source exists it must
//!     be labelled `reported` at the capture point.
//!   • Cost: computed at RECORD time from the versioned pricing store (so
//!     historical pricing versions survive) and stored on the event with the
//!     pricing version id. No pricing entry → cost stays absent (never a
//!     guessed per-token price for subscriptions).
//!   • Dedupe lives in the UI aggregation (request_id + retry_of collapse),
//!     and the store ALSO refuses to double-append the same request_id with
//!     both token legs filled (the browser path merges its two halves).
//!
//! Privacy: events carry counts, ids and timestamps only — never prompt or
//! reply text. The file lives in the app data dir and is user-owned data.

use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::Manager;

/// Events cap: past this many lines the store still appends, but summary
/// reads the most recent MAX_SUMMARY_EVENTS lines (bounded work).
pub const MAX_SUMMARY_EVENTS: usize = 50_000;
/// Maximum stored file size before rotation (usage events are diagnostic
/// data, not evidence — rotated, not deleted).
pub const MAX_EVENTS_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UsageEvent {
    pub request_id: String,
    pub provider: String,
    pub model: String,
    /// Unix ms.
    pub ts: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tokens_in: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tokens_out: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cached: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<u64>,
    /// Cost computed at record time from the pricing version below; absent
    /// when no pricing existed (never guessed).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cost: Option<f64>,
    /// reported | estimated | unavailable | subscription | local
    pub source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retry_of: Option<String>,
    /// Pricing version used for `cost` (provenance; absent when no cost).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pricing_version: Option<String>,
    /// Delivery path for browser rounds (push/backstop) — diagnostics only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub via: Option<String>,
}

/// One versioned pricing entry (user-declared; the store NEVER invents
/// prices). Historical versions are kept so old events keep their numbers.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PricingEntry {
    pub provider: String,
    pub model: String,
    /// Price per 1M tokens.
    pub input_per_m: Option<f64>,
    pub output_per_m: Option<f64>,
    pub cached_per_m: Option<f64>,
    pub currency: String,
    /// Effective date "YYYY-MM-DD" — the entry applies to events on/after it.
    pub effective: String,
    /// Version id, e.g. "v2026-12-01".
    pub version: String,
    /// Provenance — user-declared for anything entered through the command.
    pub source: String,
    pub at_ms: u64,
}

#[derive(Default)]
pub struct UsageStore {
    inner: Mutex<Option<UsageInner>>,
}

#[derive(Default, Clone, Serialize, Deserialize)]
struct UsageInner {
    events_written: u64,
    pricing: Vec<PricingEntry>,
}

fn usage_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("usage-events.jsonl"))
}

fn pricing_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("usage-pricing.json"))
}

/// chars÷4 local estimate — always labelled `estimated` upstream.
pub fn estimate_tokens(chars: usize) -> u64 {
    (chars / crate::context_manager::CHARS_PER_TOKEN_ESTIMATE) as u64
}

impl UsageStore {
    fn load(&self, app: &tauri::AppHandle) -> UsageInner {
        let mut guard = self.inner.lock().unwrap();
        if guard.is_none() {
            let loaded = pricing_path(app)
                .and_then(|path| std::fs::read(path).ok())
                .and_then(|bytes| serde_json::from_slice::<UsageInner>(&bytes).ok())
                .unwrap_or_default();
            *guard = Some(loaded);
        }
        guard.as_ref().expect("usage inner just loaded").clone()
    }

    fn persist_inner(&self, app: &tauri::AppHandle, inner: &UsageInner) -> Result<(), String> {
        let Some(path) = pricing_path(app) else {
            return Err("usage store: no app data dir".into());
        };
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let bytes = serde_json::to_vec_pretty(inner).map_err(|e| e.to_string())?;
        std::fs::write(&path, &bytes).map_err(|e| e.to_string())
    }

    fn rotate_if_needed(&self, path: &PathBuf) {
        if let Ok(meta) = std::fs::metadata(path) {
            if meta.len() > MAX_EVENTS_BYTES {
                let rotated = path.with_extension("jsonl.1");
                let _ = std::fs::rename(path, &rotated);
            }
        }
    }

    /// Append one event. Browser rounds call this TWICE per request (input
    /// estimate at send, output estimate at delivery); the second call with
    /// the same request_id MERGES instead of duplicating.
    pub fn record(
        &self,
        app: &tauri::AppHandle,
        mut event: UsageEvent,
    ) -> Result<(), String> {
        if event.request_id.is_empty() || event.provider.is_empty() {
            return Err("usage store: request id and provider are required".into());
        }
        let inner = self.load(app);
        // Cost at record time from the pricing version effective on this day.
        let day = ts_day(event.ts);
        let pricing = latest_pricing(&inner.pricing, &event.provider, &event.model, &day);
        if let Some(pricing) = pricing {
            if event.cost.is_none() {
                if let Some(cost) = compute_cost(&event, pricing) {
                    event.cost = Some(cost);
                    event.pricing_version = Some(pricing.version.clone());
                }
            }
        }
        let Some(path) = usage_path(app) else {
            return Err("usage store: no app data dir".into());
        };
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        self.rotate_if_needed(&path);
        // Merge path: an existing event with the same request_id gets its
        // missing token legs filled (browser send → delivery), never doubled.
        if let Ok(existing) = std::fs::read(&path) {
            let existing_text = String::from_utf8_lossy(&existing).into_owned();
            let existing_lines: Vec<&str> = existing_text.lines().collect();
            let mut merged: Option<UsageEvent> = None;
            for line in existing_lines.iter().rev() {
                if let Ok(prev) = serde_json::from_str::<UsageEvent>(line) {
                    if prev.request_id == event.request_id {
                        merged = Some(prev);
                        break;
                    }
                }
            }
            if let Some(prev) = merged {
                // A merged event must NOT be re-costed as a second request.
                let mut combined = prev.clone();
                if combined.tokens_in.is_none() {
                    combined.tokens_in = event.tokens_in;
                }
                if combined.tokens_out.is_none() {
                    combined.tokens_out = event.tokens_out;
                    combined.ts = event.ts.max(prev.ts);
                }
                if combined.cost.is_none() && event.cost.is_some() {
                    combined.cost = event.cost;
                    combined.pricing_version = event.pricing_version.clone();
                }
                // With BOTH token legs now present, recompute the cost from
                // the pricing effective on the merged event's day so the
                // stored number covers the whole round (the input-side cost
                // alone would understate it).
                if combined.cost.is_none() {
                    let day = ts_day(combined.ts);
                    if let Some(pricing) =
                        latest_pricing(&inner.pricing, &combined.provider, &combined.model, &day)
                    {
                        if let Some(cost) = compute_cost(&combined, pricing) {
                            combined.cost = Some(cost);
                            combined.pricing_version = Some(pricing.version.clone());
                        }
                    }
                }
                combined.source = lowest_source(&prev.source, &event.source);
                // Rewrite the file with the merged event replacing the old
                // line (bounded file; the merge path is rare — one rewrite
                // per browser reply at delivery time).
                let mut out = String::new();
                for line in existing_lines.iter() {
                    match serde_json::from_str::<UsageEvent>(line) {
                        Ok(prev_line) if prev_line.request_id == event.request_id => {
                            if let Ok(line_json) = serde_json::to_string(&combined) {
                                out.push_str(&line_json);
                                out.push('\n');
                            }
                        }
                        _ => {
                            out.push_str(line);
                            out.push('\n');
                        }
                    }
                }
                std::fs::write(&path, out).map_err(|e| e.to_string())?;
                return Ok(());
            }
        }
        let line = serde_json::to_string(&event).map_err(|e| e.to_string())?;
        let mut f = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|e| e.to_string())?;
        f.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
        f.write_all(b"\n").map_err(|e| e.to_string())?;
        let mut guard = self.inner.lock().unwrap();
        if let Some(inner) = guard.as_mut() {
            inner.events_written += 1;
        }
        Ok(())
    }

    /// Raw events (newest last), bounded to the most recent window.
    pub fn events(&self, app: &tauri::AppHandle) -> Vec<UsageEvent> {
        let Some(path) = usage_path(app) else { return Vec::new() };
        let Ok(file) = std::fs::File::open(&path) else { return Vec::new() };
        let lines: Vec<String> = BufReader::new(file).lines().map_while(Result::ok).collect();
        let start = lines.len().saturating_sub(MAX_SUMMARY_EVENTS);
        lines[start..]
            .iter()
            .filter_map(|line| serde_json::from_str::<UsageEvent>(line).ok())
            .collect()
    }

    /// Add a pricing entry (user-declared). Historical versions are kept.
    pub fn set_pricing(
        &self,
        app: &tauri::AppHandle,
        mut entry: PricingEntry,
    ) -> Result<PricingEntry, String> {
        entry.provider = sanitize(&entry.provider, 64);
        entry.model = sanitize(&entry.model, 128);
        if entry.provider.is_empty() || entry.model.is_empty() {
            return Err("pricing: provider and model are required".into());
        }
        if entry.effective.len() != 10 || entry.effective.matches('-').count() != 2 {
            return Err("pricing: effective date must be YYYY-MM-DD".into());
        }
        if entry.version.is_empty() || entry.version.len() > 64 {
            return Err("pricing: version id is required".into());
        }
        if entry.currency.len() > 8 {
            return Err("pricing: currency code too long".into());
        }
        entry.source = "user-declared".into();
        entry.at_ms = crate::history::now_ms();
        let mut inner = self.load(app);
        inner.pricing.retain(|e| {
            !(e.provider == entry.provider
                && e.model == entry.model
                && e.version == entry.version)
        });
        inner.pricing.push(entry.clone());
        inner.pricing.sort_by(|a, b| {
            a.provider
                .cmp(&b.provider)
                .then(a.model.cmp(&b.model))
                .then(a.effective.cmp(&b.effective))
        });
        self.persist_inner(app, &inner)?;
        Ok(entry)
    }

    pub fn pricing(&self, app: &tauri::AppHandle) -> Vec<PricingEntry> {
        self.load(app).pricing
    }
}

/// Latest pricing entry for (provider, model) effective on/before `day`.
pub fn latest_pricing<'a>(
    entries: &'a [PricingEntry],
    provider: &str,
    model: &str,
    day: &str,
) -> Option<&'a PricingEntry> {
    entries
        .iter()
        .filter(|e| e.provider == provider && e.model == model && e.effective.as_str() <= day)
        .max_by_key(|e| (e.effective.as_str(), e.at_ms))
}

/// Cost from the event's token counts and a pricing entry. Absent inputs →
/// absent cost (partial pricing only prices what is known).
pub fn compute_cost(event: &UsageEvent, pricing: &PricingEntry) -> Option<f64> {
    let mut total = 0.0f64;
    let mut any = false;
    if let Some(tokens_in) = event.tokens_in {
        if let Some(pin) = pricing.input_per_m {
            total += (tokens_in as f64 / 1_000_000.0) * pin;
            any = true;
        }
    }
    if let Some(tokens_out) = event.tokens_out {
        if let Some(pout) = pricing.output_per_m {
            total += (tokens_out as f64 / 1_000_000.0) * pout;
            any = true;
        }
    }
    if let Some(cached) = event.cached {
        if let Some(pc) = pricing.cached_per_m {
            total += (cached as f64 / 1_000_000.0) * pc;
            any = true;
        }
    }
    if any {
        Some((total * 10_000.0).round() / 10_000.0)
    } else {
        None
    }
}

fn ts_day(ts: u64) -> String {
    // UTC day key from unix ms (deterministic; the UI buckets the same way).
    let days = ts / 86_400_000;
    let secs = days * 86_400;
    let (y, m, d) = civil_from_days(secs as i64);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Days-since-epoch → (year, month, day). Howard Hinnant's algorithm.
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

fn lowest_source(a: &str, b: &str) -> String {
    let rank = |s: &str| match s {
        "reported" => 0,
        "local" => 1,
        "estimated" => 2,
        "subscription" => 3,
        _ => 4,
    };
    if rank(a) >= rank(b) {
        a.to_string()
    } else {
        b.to_string()
    }
}

fn sanitize(value: &str, max: usize) -> String {
    value
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':' | '/' | '@'))
        .take(max)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    // AIQ-5: cost is computed ONLY from real pricing entries; a missing
    // entry leaves the cost absent — never a guessed price.
    #[test]
    fn cost_requires_pricing_and_matches_the_entry() {
        let mut event = UsageEvent {
            request_id: "r1".into(),
            provider: "api:openai".into(),
            model: "gpt-test".into(),
            ts: 1_800_000_000_000,
            tokens_in: Some(1_000_000),
            tokens_out: Some(500_000),
            cached: None,
            reasoning: None,
            cost: None,
            source: "reported".into(),
            retry_of: None,
            pricing_version: None,
            via: None,
        };
        let pricing = PricingEntry {
            provider: "api:openai".into(),
            model: "gpt-test".into(),
            input_per_m: Some(2.0),
            output_per_m: Some(8.0),
            cached_per_m: None,
            currency: "USD".into(),
            effective: "2026-01-01".into(),
            version: "v2026-01-01".into(),
            source: "user-declared".into(),
            at_ms: 1,
        };
        let cost = compute_cost(&event, &pricing).unwrap();
        assert!((cost - 6.0).abs() < 1e-9, "1M in @2 + 0.5M out @8 = 6");
        assert_eq!(latest_pricing(&[pricing.clone()], "api:openai", "gpt-test", "2026-06-01").unwrap().version, "v2026-01-01");
        assert!(latest_pricing(&[pricing], "api:openai", "gpt-test", "2025-06-01").is_none(), "not yet effective");
        assert!(compute_cost(&event, &PricingEntry {
            provider: "api:openai".into(),
            model: "gpt-test".into(),
            input_per_m: None,
            output_per_m: None,
            cached_per_m: None,
            currency: "USD".into(),
            effective: "2026-01-01".into(),
            version: "v0".into(),
            source: "user-declared".into(),
            at_ms: 1,
        }).is_none(), "no prices → no cost, never invented");
        // Estimate path keeps the same constant as the context manager.
        assert_eq!(estimate_tokens(400), 100);
    }

    // AIQ-5: the day key is UTC and stable (the UI buckets by the same key).
    #[test]
    fn day_keys_are_utc_and_stable() {
        assert_eq!(ts_day(1_800_000_000_000), "2027-01-15");
        assert_eq!(ts_day(0), "1970-01-01");
        assert_eq!(ts_day(86_400_000), "1970-01-02");
    }

    #[test]
    fn sanitize_strips_hostile_input() {
        assert_eq!(sanitize("openai<script>", 64), "openaiscript");
        assert_eq!(sanitize(&"a".repeat(300), 64).len(), 64);
    }
}

// ---- Tauri commands (AIQ-5) ------------------------------------------------

/// AIQ-5: the raw usage events for a period plus the pricing entries and the
/// budget. The aggregation (dedupe, grouping, daily buckets, cost display)
/// lives in the UI's tested `usage.ts` — the backend stays an honest store.
/// Events carry counts/ids/timestamps only, never prompt or reply text.
#[tauri::command]
pub fn usage_summary(
    webview: tauri::Webview,
    app: tauri::AppHandle,
    store: tauri::State<'_, Arc<UsageStore>>,
    settings: tauri::State<'_, crate::settings::SettingsStore>,
    period: String,
) -> Result<serde_json::Value, String> {
    let _ = webview;
    let now = crate::history::now_ms();
    let all = store.events(&app);
    let filtered = match period.as_str() {
        "day" => {
            let today = ts_day(now);
            all.into_iter()
                .filter(|e| ts_day(e.ts) == today)
                .collect::<Vec<_>>()
        }
        "month" => {
            let this_month = &ts_day(now)[..7];
            all.into_iter()
                .filter(|e| ts_day(e.ts).starts_with(this_month))
                .collect::<Vec<_>>()
        }
        // "custom" and anything else = all recorded history (honest default).
        _ => all,
    };
    let budget_soft = settings.get().usage_budget_soft;
    Ok(serde_json::json!({
        "period": period,
        "events": filtered,
        "pricing": store.pricing(&app),
        "budget": {
            "soft": budget_soft,
            "currency": "USD",
        },
        "updated_ms": now,
    }))
}

/// AIQ-5: add a versioned pricing entry (user-declared; historical versions
/// are preserved so old events keep their numbers).
#[tauri::command]
pub fn aiq_pricing_set(
    webview: tauri::Webview,
    app: tauri::AppHandle,
    store: tauri::State<'_, Arc<UsageStore>>,
    entry: PricingEntry,
) -> Result<PricingEntry, String> {
    let _ = webview;
    store.set_pricing(&app, entry)
}

/// AIQ-5: all stored pricing versions (inspection surface).
#[tauri::command]
pub fn aiq_pricing_list(
    webview: tauri::Webview,
    app: tauri::AppHandle,
    store: tauri::State<'_, Arc<UsageStore>>,
) -> Result<serde_json::Value, String> {
    let _ = webview;
    Ok(serde_json::json!({ "entries": store.pricing(&app) }))
}
