//! AIQ-0 §8 / AIQ-2: correlated, TEXT-FREE delivery-timeline records for
//! browser-AI replies (the embedded provider webview path).
//!
//! Clock domains are kept strictly separate — no cross-domain total is ever
//! computed, because that would fabricate data:
//!   • page segment — offsets from the page's monotonic clock, relative to
//!     the final quiet-window extraction start (the quiet-window duration
//!     itself is a detection safeguard, deliberately NOT part of delivery);
//!   • Rust segment — offsets from `received_ms` (epoch) at `lb_bridge`
//!     receipt: accept (validation + seq gate) and delivered (transcript
//!     event emit, set by the agent loop);
//!   • frontend segment — measured live in the UI (not persisted here).
//!
//! Records are metadata only: request id, sequence number, lengths, offsets.
//! No prompt or reply text ever enters this module. The ring is bounded so a
//! long session cannot grow it, and `ui_delivery_timelines` exposes the
//! snapshot plus p50/p95/max per delivery path.

use serde::Serialize;
use std::collections::VecDeque;

/// Bounded ring size. 32 rounds is ample for p50/p95 over a debugging
/// session and caps memory at a few KiB.
pub const MAX_TIMELINES: usize = 32;

/// Page-mark stage allowlist. Anything else is dropped at the bridge before
/// a record is built.
pub const MARK_STAGES: &[&str] = &["extract_start", "extract_end", "completion", "push"];

#[derive(Debug, Clone, Serialize)]
pub struct DeliveryMark {
    /// Fixed stage name (≤24 chars, validated).
    pub s: String,
    /// Page monotonic clock, milliseconds.
    pub t: i64,
}

/// Raw, UNVALIDATED mark as it arrives from the page (serde view). `t`
/// stays f64 until `sanitize_marks` has validated the shape.
#[derive(Debug, Clone, serde::Deserialize)]
pub struct DeliveryMarkRaw {
    #[serde(default)]
    pub s: String,
    #[serde(default)]
    pub t: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct DeliveryTimelineRecord {
    /// Full correlation id (`{task_id}.{8 hex}`) — not a secret; the UI
    /// already sees it in request lifecycle events.
    pub request_id: String,
    pub seq: u64,
    /// Provider adapter id, for per-provider comparison (AIQ-0 §C).
    pub adapter: String,
    /// Epoch ms at `lb_bridge` receipt (Rust clock domain origin).
    pub received_ms: u64,
    /// Page-clock marks, offsets relative to the FIRST mark (extract_start).
    /// Empty for backstop-delivered rounds (the push never arrived, so the
    /// page never sent marks).
    pub page_marks: Vec<DeliveryMark>,
    /// Rust clock: `accept_assistant_push` decision, ms after receipt.
    pub accept_ms: Option<u64>,
    /// Rust clock: transcript event emitted to the frontend, ms after
    /// receipt (set by the agent loop or the backstop delivery).
    pub delivered_ms: Option<u64>,
    /// "push" (primary path) or "backstop" (two-agreeing-reads poller).
    pub via: &'static str,
    /// Reply length in bytes (metadata only).
    pub text_len: usize,
    /// Whether the push arrived on a retry (page marks say push_retry_N).
    pub push_retries: u32,
}

#[derive(Default)]
pub struct DeliveryTimelineStore(std::sync::Mutex<VecDeque<DeliveryTimelineRecord>>);

impl DeliveryTimelineStore {
    pub fn record(&self, record: DeliveryTimelineRecord) {
        let mut ring = self.0.lock().unwrap();
        if ring.len() >= MAX_TIMELINES {
            ring.pop_front();
        }
        ring.push_back(record);
    }

    /// Attach the agent-side "delivered" leg to the newest record for a task
    /// (request ids are `{task_id}.{8 hex}`; the agent knows only task_id).
    pub fn note_delivered(&self, task_id: &str, delivered_ms: u64) {
        let mut ring = self.0.lock().unwrap();
        if let Some(record) = ring
            .iter_mut()
            .rev()
            .find(|r| r.delivered_ms.is_none() && r.request_id.starts_with(&format!("{task_id}.")))
        {
            record.delivered_ms = Some(delivered_ms);
        }
    }

    /// The newest record belonging to a task (for the transcript card).
    pub fn latest_for_task(&self, task_id: &str) -> Option<DeliveryTimelineRecord> {
        self.0
            .lock()
            .unwrap()
            .iter()
            .rev()
            .find(|r| r.request_id.starts_with(&format!("{task_id}.")))
            .cloned()
    }

    pub fn snapshot(&self) -> Vec<DeliveryTimelineRecord> {
        self.0.lock().unwrap().iter().cloned().collect()
    }
}

/// Percentile over a sorted list (nearest-rank). Returns None for empty
/// input — the UI shows "unavailable" rather than a fabricated number.
fn percentile(sorted: &[u64], p: f64) -> Option<u64> {
    if sorted.is_empty() {
        return None;
    }
    let index = (((sorted.len() as f64) - 1.0) * p).round() as usize;
    sorted.get(index).copied()
}

/// Per-path latency statistics. Both segments are reported separately (the
/// page→Rust IPC gap lives between them and is honestly unmeasured).
#[derive(Debug, Clone, Serialize)]
pub struct DeliveryStats {
    pub path: &'static str,
    pub rounds: usize,
    /// Page segment span (extract_start → push), ms: p50 / p95 / max.
    pub page_p50: Option<u64>,
    pub page_p95: Option<u64>,
    pub page_max: Option<u64>,
    /// Rust segment span (receipt → transcript emit), ms: p50 / p95 / max.
    pub rust_p50: Option<u64>,
    pub rust_p95: Option<u64>,
    pub rust_max: Option<u64>,
}

pub fn stats_for(records: &[DeliveryTimelineRecord], path: &'static str) -> DeliveryStats {
    let matched: Vec<&DeliveryTimelineRecord> =
        records.iter().filter(|r| r.via == path).collect();
    let mut page: Vec<u64> = matched
        .iter()
        .filter_map(|r| page_span(r))
        .collect();
    let mut rust: Vec<u64> = matched
        .iter()
        .filter_map(|r| {
            r.delivered_ms
                .map(|d| d.saturating_sub(r.received_ms))
        })
        .collect();
    page.sort_unstable();
    rust.sort_unstable();
    DeliveryStats {
        path,
        rounds: matched.len(),
        page_p50: percentile(&page, 0.50),
        page_p95: percentile(&page, 0.95),
        page_max: percentile(&page, 1.0),
        rust_p50: percentile(&rust, 0.50),
        rust_p95: percentile(&rust, 0.95),
        rust_max: percentile(&rust, 1.0),
    }
}

/// Page segment span: first mark (extract_start) → push mark. None unless
/// both marks exist (backstop records have no page marks at all).
pub fn page_span(record: &DeliveryTimelineRecord) -> Option<u64> {
    let first = record.page_marks.first().map(|m| m.t)?;
    let push = record
        .page_marks
        .iter()
        .find(|m| m.s == "push")
        .map(|m| m.t)?;
    Some((push - first).max(0) as u64)
}

/// Build a validated page-mark list: stage names from the allowlist (plus
/// `push_retry_N`), finite timestamps, ≤16 entries. Returns the cleaned list
/// and the retry count.
pub fn sanitize_marks(raw: Vec<DeliveryMarkRaw>) -> (Vec<DeliveryMark>, u32) {
    let mut out = Vec::new();
    let mut retries = 0u32;
    for mark in raw.into_iter().take(16) {
        if !mark.t.is_finite() {
            continue;
        }
        let name = mark.s.trim().to_string();
        let ok = MARK_STAGES.contains(&name.as_str())
            || (name.starts_with("push_retry_")
                && name["push_retry_".len()..].bytes().all(|b| b.is_ascii_digit()));
        if !ok {
            continue;
        }
        if name.starts_with("push_retry_") {
            retries += 1;
        }
        out.push(DeliveryMark {
            s: name,
            t: mark.t as i64,
        });
    }
    (out, retries)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(via: &'static str, marks: Vec<(&str, i64)>, rust: Option<u64>) -> DeliveryTimelineRecord {
        DeliveryTimelineRecord {
            request_id: format!("task.{}", via),
            seq: 1,
            adapter: "test".into(),
            received_ms: 1_000,
            page_marks: marks
                .into_iter()
                .map(|(s, t)| DeliveryMark { s: s.into(), t })
                .collect(),
            accept_ms: Some(1),
            delivered_ms: rust,
            via,
            text_len: 10,
            push_retries: 0,
        }
    }

    // AIQ-2: the stats must be honest — separate clock domains, separate
    // numbers; missing legs stay None instead of becoming zeros.
    #[test]
    fn stats_are_per_path_and_never_mix_clock_domains() {
        let store = DeliveryTimelineStore::default();
        store.record(record(
            "push",
            vec![("extract_start", 0), ("completion", 4), ("push", 7)],
            Some(1_010),
        ));
        store.record(record(
            "push",
            vec![("extract_start", 100), ("push", 150)],
            Some(1_020),
        ));
        store.record(record("backstop", vec![], Some(1_030)));
        let snap = store.snapshot();
        assert_eq!(snap.len(), 3);
        let push = stats_for(&snap, "push");
        assert_eq!(push.rounds, 2);
        assert_eq!(push.page_p50, Some(7));
        assert_eq!(push.page_max, Some(50));
        assert_eq!(push.rust_p50, Some(10));
        assert_eq!(push.rust_max, Some(20));
        let backstop = stats_for(&snap, "backstop");
        assert_eq!(backstop.rounds, 1);
        assert_eq!(backstop.page_p50, None, "no page marks: unavailable, not zero");
        assert_eq!(backstop.rust_p50, Some(30));
        // An empty store reports None everywhere.
        let empty = stats_for(&[], "push");
        assert_eq!(empty.page_p50, None);
        assert_eq!(empty.rust_p50, None);
    }

    // AIQ-2: mark sanitization keeps only allowlisted stages and bounds the
    // list; retries are counted from the retry marks.
    #[test]
    fn marks_are_sanitized_and_retry_counted() {
        let raw = vec![
            DeliveryMarkRaw { s: "extract_start".into(), t: 0.0 },
            DeliveryMarkRaw { s: "completion".into(), t: 4.0 },
            // Unknown stage names are dropped (page content is untrusted).
            DeliveryMarkRaw { s: "evil <script>".into(), t: 5.0 },
            DeliveryMarkRaw { s: "push_retry_1".into(), t: 6.0 },
            DeliveryMarkRaw { s: "push".into(), t: 7.0 },
            DeliveryMarkRaw { s: "nan".into(), t: f64::NAN },
        ];
        let (marks, retries) = sanitize_marks(raw);
        assert_eq!(retries, 1);
        assert_eq!(marks.len(), 4);
        assert!(marks.iter().all(|m| MARK_STAGES.contains(&m.s.as_str()) || m.s.starts_with("push_retry_")));
        // 20 marks in → capped at 16.
        let flood: Vec<DeliveryMarkRaw> = (0..20)
            .map(|i| DeliveryMarkRaw { s: "push".into(), t: i as f64 })
            .collect();
        assert_eq!(sanitize_marks(flood).0.len(), 16);
    }

    // AIQ-2: the delivered leg attaches to the newest unmatched record of the
    // task and never overwrites an existing one.
    #[test]
    fn note_delivered_attaches_once_per_round() {
        let store = DeliveryTimelineStore::default();
        store.record(record("push", vec![("push", 1)], None));
        store.record(DeliveryTimelineRecord {
            request_id: "task-2.deadbeef".into(),
            seq: 2,
            adapter: "test".into(),
            received_ms: 2_000,
            page_marks: vec![],
            accept_ms: Some(1),
            delivered_ms: None,
            via: "push",
            text_len: 5,
            push_retries: 0,
        });
        store.note_delivered("task-2", 2_012);
        let snap = store.snapshot();
        assert_eq!(snap[1].delivered_ms, Some(2_012));
        assert_eq!(snap[0].delivered_ms, None, "a different task must not match");
        store.note_delivered("task-2", 2_050);
        assert_eq!(
            store.snapshot()[1].delivered_ms,
            Some(2_012),
            "delivered is written once"
        );
    }

    #[test]
    fn page_span_needs_first_and_push_marks() {
        let full = record("push", vec![("extract_start", 10), ("push", 45)], None);
        assert_eq!(page_span(&full), Some(35));
        let no_push = record("push", vec![("extract_start", 10)], None);
        assert_eq!(page_span(&no_push), None);
        let empty = record("backstop", vec![], None);
        assert_eq!(page_span(&empty), None);
    }
}
