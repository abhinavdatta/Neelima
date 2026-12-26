//! Collapse bursts of identical frontend-console messages into fewer log
//! lines. A crashing render used to push the same window.error into the log
//! dozens of times per second (BUG-0041's repeating TypeError read as "random
//! junk" in the console), drowning the useful entries. The deduper keeps the
//! first occurrence, silently swallows identical repeats inside a short
//! window, re-writes every 25th repeat so an ongoing burst stays visible,
//! and summarizes the burst size once a different message arrives or the
//! window elapses.
//!
//! Pure logic — no Tauri types — so it is unit-tested here and re-verified
//! through the standalone mirror crate when the full Tauri lib cannot build
//! in the sandbox.

/// Identical entries inside this window count as one burst.
pub const DIAG_DEDUPE_WINDOW_MS: u64 = 2000;

/// Re-write an ongoing burst every Nth repeat so the log keeps showing that
/// the message is still occurring (not just once, forever silent).
pub const DIAG_DEDUPE_MILESTONE_EVERY: u32 = 25;

/// What the caller should do with the entry it just recorded.
#[derive(Debug, PartialEq, Eq)]
pub enum DiagAction {
    /// Write the entry to the log as-is.
    Write,
    /// Identical repeat inside the window — suppress it.
    Suppress,
    /// The previous burst just ended (different key or window elapsed); it
    /// had repeated this many times beyond the first line, so write a one-
    /// line collapse summary before writing the new entry.
    WriteWithBurst(u32),
}

#[derive(Debug)]
pub struct DiagDedupe {
    last_key: Option<String>,
    last_ms: u64,
    count: u32,
}

impl DiagDedupe {
    pub const fn new() -> Self {
        Self { last_key: None, last_ms: 0, count: 0 }
    }

    /// Record one entry occurrence and decide what to do with it.
    pub fn record(&mut self, key: &str, now_ms: u64) -> DiagAction {
        let within_window = now_ms.saturating_sub(self.last_ms) < DIAG_DEDUPE_WINDOW_MS;
        if self.last_key.as_deref() == Some(key) && within_window {
            self.count = self.count.saturating_add(1);
            self.last_ms = now_ms;
            // Keep an ongoing burst visible without flooding: every Nth
            // repeat is written for real.
            if self.count % DIAG_DEDUPE_MILESTONE_EVERY == 0 {
                return DiagAction::Write;
            }
            return DiagAction::Suppress;
        }
        // The previous burst (if any) has ended.
        let ended_burst = self.count.saturating_sub(1);
        self.last_key = Some(key.to_string());
        self.last_ms = now_ms;
        self.count = 1;
        if ended_burst > 0 {
            DiagAction::WriteWithBurst(ended_burst)
        } else {
            DiagAction::Write
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{DiagAction, DiagDedupe};

    #[test]
    fn first_occurrence_is_written() {
        let mut dedupe = DiagDedupe::new();
        assert_eq!(dedupe.record("error|window.error|TypeError x", 1000), DiagAction::Write);
    }

    #[test]
    fn identical_repeats_inside_the_window_are_suppressed() {
        let mut dedupe = DiagDedupe::new();
        assert_eq!(dedupe.record("k", 1000), DiagAction::Write);
        for ms in [1050u64, 1100, 1400, 1900, 2500] {
            assert_eq!(dedupe.record("k", ms), DiagAction::Suppress, "repeat at {ms}");
        }
    }

    #[test]
    fn every_25th_repeat_is_rewritten_so_ongoing_bursts_stay_visible() {
        let mut dedupe = DiagDedupe::new();
        assert_eq!(dedupe.record("k", 1000), DiagAction::Write);
        let mut actions = Vec::new();
        for n in 1..=50u64 {
            actions.push(dedupe.record("k", 1000 + n));
        }
        // repeats 2..=50: milestones land on 25 and 50 (counts), i.e. the
        // 24th and 49th recorded repeat actions.
        let written = actions.iter().filter(|a| **a == DiagAction::Write).count();
        assert_eq!(written, 2, "milestones at count 25 and 50");
    }

    #[test]
    fn a_ended_burst_is_summarized_when_a_different_message_arrives() {
        let mut dedupe = DiagDedupe::new();
        assert_eq!(dedupe.record("a", 1000), DiagAction::Write);
        for n in 1..=17u64 {
            assert_eq!(dedupe.record("a", 1000 + n), DiagAction::Suppress);
        }
        assert_eq!(
            dedupe.record("b", 1400),
            DiagAction::WriteWithBurst(17),
            "the 17 repeats of the old message are summarized"
        );
        assert_eq!(dedupe.record("b", 1500), DiagAction::Suppress);
    }

    #[test]
    fn the_window_elapsing_also_ends_a_burst() {
        let mut dedupe = DiagDedupe::new();
        assert_eq!(dedupe.record("a", 1000), DiagAction::Write);
        for n in 1..=5u64 {
            assert_eq!(dedupe.record("a", 1000 + n), DiagAction::Suppress);
        }
        assert_eq!(
            dedupe.record("a", 5000),
            DiagAction::WriteWithBurst(5),
            "same key after the window is a new burst; the old one is summarized"
        );
        assert_eq!(dedupe.record("a", 5010), DiagAction::Suppress);
    }

    #[test]
    fn a_single_occurrence_needs_no_burst_summary() {
        let mut dedupe = DiagDedupe::new();
        assert_eq!(dedupe.record("a", 1000), DiagAction::Write);
        assert_eq!(dedupe.record("b", 1100), DiagAction::Write);
        assert_eq!(dedupe.record("c", 1200), DiagAction::Write);
    }
}
