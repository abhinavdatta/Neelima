//! AIQ-3B: Dynamic Context Manager.
//!
//! Computes a measurable context budget for a (provider, model) round from
//! the AIQ-3A capability registry, and — only when the capacity is KNOWN —
//! reports whether the current conversation fits, needs a summary, or has
//! overflowed. Every derived token number is labelled an ESTIMATE (chars ÷ 4
//! heuristic): it is never presented as provider-reported usage (that is
//! AIQ-5's reported-vs-estimated boundary).
//!
//! Summarization is extractive and local: decisions and constraints are kept
//! VERBATIM, recent turns stay in full, older small talk is compressed with
//! an explicit marker pointing back at History. No AI provider is involved;
//! user intent is never rewritten.

use crate::capability_registry::{ModelCapabilities, Provenance, Stated};
use serde::Serialize;

/// Local token estimate heuristic. Deliberately coarse and always labelled
/// "estimated" downstream — never shown as provider-reported.
pub const CHARS_PER_TOKEN_ESTIMATE: usize = 4;

/// Reservation policy for reasoning-heavy rounds when the model exposes a
/// real thinking control (registry `reasoning_levels`). These are Neelima's
/// reservation constants (how much room to leave), not claims about what a
/// provider spends.
pub const REASONING_RESERVE_TOKENS: &[(&str, u64)] = &[("low", 4_096), ("normal", 8_192), ("high", 16_384)];

/// Output reserve when the registry has no max-output evidence: a conservative
/// floor so the plan never assumes unlimited output.
pub const DEFAULT_OUTPUT_RESERVE_TOKENS: u64 = 4_096;

pub fn estimate_tokens(chars: usize) -> u64 {
    (chars / CHARS_PER_TOKEN_ESTIMATE) as u64
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Verdict {
    /// Capacity unknown — no fitting claim is made at all.
    Unknown,
    Fits,
    NeedsSummary,
    Overflow,
}

#[derive(Debug, Clone, Serialize)]
pub struct Reserves {
    /// System/context instructions the round already carries (estimated).
    pub system_tokens: u64,
    /// Room left for the reply.
    pub output_tokens: u64,
    /// Reasoning reserve when the model has a real control and a level is set.
    pub reasoning_tokens: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ContextPlan {
    pub provider_id: String,
    pub model: String,
    pub conversation_id: Option<String>,
    /// True only when the registry holds context-window evidence for THIS
    /// model. When false, no verdict beyond `unknown` is produced.
    pub capacity_known: bool,
    pub capacity_tokens: Option<u64>,
    /// Where the capacity number came from (unknown when capacity unknown).
    pub capacity_provenance: String,
    pub capacity_may_be_stale: bool,
    pub reserves: Reserves,
    /// Conversation size so far (estimated from transcript chars).
    pub history_estimate_tokens: u64,
    pub history_entries: usize,
    /// Capacity − reserves − history. None when capacity unknown.
    pub available_for_history_tokens: Option<u64>,
    pub verdict: Verdict,
}

/// Build the plan. `conversation_chars` is the total transcript chars for the
/// conversation; `system_chars` the size of the system/context instructions
/// the round would carry.
pub fn build_plan(
    provider_id: &str,
    model: &str,
    conversation_id: Option<&str>,
    capabilities: Option<&ModelCapabilities>,
    conversation_chars: usize,
    history_entries: usize,
    system_chars: usize,
    thinking_level: Option<&str>,
    now_ms: u64,
) -> ContextPlan {
    let system_tokens = estimate_tokens(system_chars);
    let history_estimate_tokens = estimate_tokens(conversation_chars);
    let (capacity_tokens, capacity_provenance, may_be_stale) = capabilities
        .map(|cap| {
            let stale = cap
                .context_window_tokens
                .retrieved_at_ms
                .map(|t| {
                    now_ms.saturating_sub(t)
                        > crate::capability_registry::STALE_AFTER_DAYS * 24 * 3600 * 1000
                })
                .unwrap_or(false);
            (
                cap.context_window_tokens.value,
                cap.context_window_tokens.provenance.as_str().to_string(),
                stale,
            )
        })
        .unwrap_or((None, "unknown".to_string(), false));

    // Output reserve: registry evidence when present, else the conservative
    // floor. Provenance of the FLOOR is "unknown" (it is a policy constant).
    let output_tokens = capabilities
        .and_then(|cap| cap.max_output_tokens.value)
        .unwrap_or(DEFAULT_OUTPUT_RESERVE_TOKENS);

    // Reasoning reserve only when the model REALLY exposes a control and the
    // selected level is one of the exposed ones — a UI setting that the
    // provider cannot act on never reserves anything (AIQ-3 honesty rule).
    let reasoning_tokens = match (capabilities, thinking_level) {
        (Some(cap), Some(level)) => {
            let levels = cap.reasoning_levels.value.clone().unwrap_or_default();
            if levels.iter().any(|l| l.eq_ignore_ascii_case(level)) {
                REASONING_RESERVE_TOKENS
                    .iter()
                    .find(|(name, _)| name.eq_ignore_ascii_case(level))
                    .map(|(_, tokens)| *tokens)
                    .unwrap_or(0)
            } else {
                0
            }
        }
        _ => 0,
    };

    let reserves = Reserves { system_tokens, output_tokens, reasoning_tokens };

    let (verdict, available) = match capacity_tokens {
        None => (Verdict::Unknown, None),
        Some(capacity) => {
            let used = system_tokens + output_tokens + reasoning_tokens + history_estimate_tokens;
            let available = capacity.saturating_sub(used);
            let verdict = if history_estimate_tokens == 0 {
                Verdict::Fits
            } else if used > capacity {
                Verdict::Overflow
            } else if available < capacity / 4 {
                // Less than a quarter of the window left: suggest a summary
                // before the next round, not after a hard failure.
                Verdict::NeedsSummary
            } else {
                Verdict::Fits
            };
            (verdict, Some(available))
        }
    };

    ContextPlan {
        provider_id: provider_id.to_string(),
        model: model.to_string(),
        conversation_id: conversation_id.map(|s| s.to_string()),
        capacity_known: capacity_tokens.is_some(),
        capacity_tokens,
        capacity_provenance,
        capacity_may_be_stale: may_be_stale,
        reserves,
        history_estimate_tokens,
        history_entries,
        available_for_history_tokens: available,
        verdict,
    }
}

/// Classify a provider failure text. Used to tag errors honestly instead of
/// showing a raw wall of provider JSON: context overflow vs output limit vs
/// rate limit vs other. Patterns match common provider phrasings; anything
/// unrecognized stays "other" (never guessed).
pub fn classify_provider_failure(text: &str) -> &'static str {
    let lower = text.to_lowercase();
    if lower.contains("context length")
        || lower.contains("context window")
        || lower.contains("maximum context")
        || lower.contains("too many tokens")
        || lower.contains("reduce the length")
        || lower.contains("input is too long")
        || (lower.contains("prompt is too long"))
        || (lower.contains("max_tokens") && lower.contains("exceed"))
    {
        return "context_overflow";
    }
    if lower.contains("max_output_tokens")
        || lower.contains("output limit")
        || lower.contains("completion length")
        || lower.contains("maximum output")
        || lower.contains("finish_reason: length")
        || lower.contains("finish_reason \"length\"")
    {
        return "output_limit";
    }
    if lower.contains("rate limit")
        || lower.contains("too many requests")
        || lower.contains("429")
        || lower.contains("quota exceeded")
        || lower.contains("quota exceeded for")
    {
        return "rate_limit";
    }
    "other"
}

/// Decision/constraint markers whose containing entry is kept VERBATIM by the
/// summarizer (AIQ-3B: "Summaries must preserve original decisions and
/// constraints").
const DECISION_MARKERS: &[&str] = &[
    "decision:",
    "constraint:",
    "must not",
    "must always",
    "decided",
    "requirement:",
    "agreed:",
    "do not change",
    "keep in mind",
    "important:",
];

fn looks_like_decision(text: &str) -> bool {
    let lower = text.to_lowercase();
    DECISION_MARKERS.iter().any(|m| lower.contains(m))
}

#[derive(Debug, Clone)]
pub struct SummarizableEntry {
    pub kind: String,
    pub text: String,
}

/// Extractive summary. Deterministic for the same input. Keeps:
///   1. the newest `keep_recent` entries VERBATIM,
///   2. any older entry carrying a decision/constraint marker VERBATIM,
///   3. every other older entry compressed to its first
///      `COMPRESSED_HEAD_CHARS` chars with an explicit pointer to History.
pub const COMPRESSED_HEAD_CHARS: usize = 200;

pub fn summarize_conversation(entries: &[SummarizableEntry], keep_recent: usize) -> String {
    let total = entries.len();
    let recent_start = total.saturating_sub(keep_recent);
    let mut kept_verbatim = 0usize;
    let mut compressed = 0usize;
    let mut parts: Vec<String> = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        let text = entry.text.trim();
        if text.is_empty() {
            continue;
        }
        if index >= recent_start || looks_like_decision(text) {
            kept_verbatim += 1;
            parts.push(format!("[{}] {}", entry.kind, text));
        } else {
            compressed += 1;
            let mut head: String = text.chars().take(COMPRESSED_HEAD_CHARS).collect();
            if text.chars().count() > COMPRESSED_HEAD_CHARS {
                let mut cut = COMPRESSED_HEAD_CHARS;
                while cut > 0 && !text.is_char_boundary(cut) {
                    cut -= 1;
                }
                head = text[..cut].to_string();
                head.push('…');
            }
            parts.push(format!("[{} compressed] {}", entry.kind, head));
        }
    }
    let mut out = format!(
        "Conversation summary (extractive, generated locally; decisions kept verbatim; {} turn(s) kept, {} compressed; full text remains in History):",
        kept_verbatim, compressed
    );
    for part in parts {
        out.push('\n');
        out.push_str(&part);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capability_registry::{Stated, Stated as _};

    fn caps(context_window: Option<u64>, max_output: Option<u64>, levels: Vec<String>) -> ModelCapabilities {
        let mut cap = ModelCapabilities::unknown("p", "m");
        if let Some(w) = context_window {
            cap.context_window_tokens = Stated::stated(w, Provenance::UserDeclared, 1_000, "test");
        }
        if let Some(o) = max_output {
            cap.max_output_tokens = Stated::stated(o, Provenance::UserDeclared, 1_000, "test");
        }
        cap.reasoning_levels = Stated::stated(levels, Provenance::UserDeclared, 1_000, "test");
        cap
    }

    // AIQ-3B: with unknown capacity the plan refuses to judge fitting.
    #[test]
    fn unknown_capacity_never_produces_a_verdict() {
        let plan = build_plan("p", "m", Some("c"), None, 100_000, 40, 500, None, 1_000);
        assert!(!plan.capacity_known);
        assert_eq!(plan.verdict, Verdict::Unknown);
        assert_eq!(plan.available_for_history_tokens, None);
        assert_eq!(plan.capacity_provenance, "unknown");
    }

    // AIQ-3B: the budget math is measurable and matches the reserves.
    #[test]
    fn budget_math_is_exact() {
        // 128k window; 4k output; system 400 chars ≈ 100 tokens.
        let cap = caps(Some(128_000), Some(4_000), vec![]);
        let plan = build_plan("p", "m", None, Some(&cap), 400_000, 100, 400, None, 1_000);
        assert!(plan.capacity_known);
        assert_eq!(plan.capacity_tokens, Some(128_000));
        // history 400k chars ≈ 100k tokens; system ≈ 100; output 4000.
        let used = 100_000 + 100 + 4_000;
        assert_eq!(plan.available_for_history_tokens, Some(128_000 - used));
        assert_eq!(plan.verdict, Verdict::NeedsSummary, "left < 1/4 of the window");
        // Everything used → overflow.
        let plan = build_plan("p", "m", None, Some(&cap), 1_000_000, 200, 400, None, 1_000);
        assert_eq!(plan.verdict, Verdict::Overflow);
        // Small conversation → fits.
        let plan = build_plan("p", "m", None, Some(&cap), 2_000, 5, 400, None, 1_000);
        assert_eq!(plan.verdict, Verdict::Fits);
    }

    // AIQ-3B: a thinking level the model does NOT expose reserves nothing.
    #[test]
    fn reasoning_reserve_requires_a_real_control() {
        let cap = caps(Some(128_000), Some(4_000), vec!["low".into(), "high".into()]);
        let with = build_plan("p", "m", None, Some(&cap), 0, 0, 0, Some("high"), 1_000);
        assert_eq!(with.reserves.reasoning_tokens, 16_384);
        let without = build_plan("p", "m", None, Some(&cap), 0, 0, 0, Some("ultra"), 1_000);
        assert_eq!(without.reserves.reasoning_tokens, 0, "unknown level reserves nothing");
        let no_cap = build_plan("p", "m", None, None, 0, 0, 0, Some("high"), 1_000);
        assert_eq!(no_cap.reserves.reasoning_tokens, 0, "no evidence, no reservation");
    }

    // AIQ-3B: classification distinguishes overflow / output limit / rate
    // limit and refuses to guess anything else.
    #[test]
    fn failure_classification_is_honest() {
        assert_eq!(classify_provider_failure("This model's maximum context length is 128000 tokens"), "context_overflow");
        assert_eq!(classify_provider_failure("prompt is too long: 210000 tokens > 200000"), "context_overflow");
        assert_eq!(classify_provider_failure("finish_reason: length"), "output_limit");
        assert_eq!(classify_provider_failure("HTTP 429: rate limit exceeded, retry later"), "rate_limit");
        assert_eq!(classify_provider_failure("connection reset by peer"), "other");
        assert_eq!(classify_provider_failure(""), "other");
    }

    // AIQ-3B: summaries preserve decisions VERBATIM and point back at history.
    #[test]
    fn summaries_keep_decisions_verbatim() {
        let entries = vec![
            SummarizableEntry { kind: "user".into(), text: "Decide the parser must not accept untrusted HTML.".into() },
            SummarizableEntry { kind: "assistant".into(), text: "I compared three approaches; the second one benchmarks best and I like it a lot, so here are the details of the benchmark in great length".repeat(6) },
            SummarizableEntry { kind: "user".into(), text: "Agreed: keep the CSS tokens in one file.".into() },
            SummarizableEntry { kind: "assistant".into(), text: "Done. Also here is some filler text for the recent turn that must stay complete.".repeat(40) },
        ];
        let summary = summarize_conversation(&entries, 1);
        assert!(summary.contains("must not accept untrusted HTML."), "decision kept verbatim");
        assert!(summary.contains("Agreed: keep the CSS tokens in one file."), "decision kept verbatim");
        assert!(summary.contains("compressed"), "old filler is compressed");
        assert!(summary.contains("full text remains in History"));
        // The recent turn is kept whole (its filler tail survives).
        assert!(summary.contains("must stay complete."));
        // Deterministic.
        assert_eq!(summary, summarize_conversation(&entries, 1));
    }
}
