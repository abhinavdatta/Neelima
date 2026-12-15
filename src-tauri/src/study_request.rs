//! Cancellation slot for the single in-flight Study answer.
//!
//! The desktop Coding agent has its own stop channel. Study never shares that
//! path: each Study question takes a fresh cancellation token here and a
//! mode-gated `ui_study_stop` call notifies only that token. A stale request
//! can never clear a newer request's token because cleanup is keyed by id.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::Notify;

#[derive(Default)]
pub struct StudyRequestSlot {
    next_id: AtomicU64,
    active: Mutex<Option<(u64, Arc<Notify>)>>,
}

impl StudyRequestSlot {
    /// Register the token for a new question. The returned id must be passed
    /// to `finish` when the question ends.
    pub fn begin(&self) -> (u64, Arc<Notify>) {
        let id = self.next_id.fetch_add(1, Ordering::SeqCst) + 1;
        let token = Arc::new(Notify::new());
        if let Ok(mut active) = self.active.lock() {
            *active = Some((id, token.clone()));
        }
        (id, token)
    }

    /// Release the slot only when it still belongs to this question.
    pub fn finish(&self, id: u64) {
        if let Ok(mut active) = self.active.lock() {
            if active.as_ref().is_some_and(|(current, _)| *current == id) {
                *active = None;
            }
        }
    }

    /// Wake the current wait, if any. `notify_one` stores a permit so a stop
    /// that arrives just before the provider starts waiting is not lost.
    pub fn stop(&self) -> bool {
        let token = self
            .active
            .lock()
            .ok()
            .and_then(|active| active.as_ref().map(|(_, token)| token.clone()));
        match token {
            Some(token) => {
                token.notify_one();
                true
            }
            None => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stop_notifies_only_the_current_request() {
        let slot = StudyRequestSlot::default();
        let (first_id, _first) = slot.begin();
        assert!(slot.stop());

        let (second_id, _second) = slot.begin();
        slot.finish(first_id);
        assert!(slot.active.lock().unwrap().is_some(), "old cleanup keeps the new token");
        assert!(slot.stop());

        slot.finish(second_id);
        assert!(!slot.stop());
    }
}
