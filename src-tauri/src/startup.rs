//! Small state machine for the native startup surfaces (3R-3).
use serde::Serialize;
use std::sync::Mutex;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupPhase {
    Initializing,
    NativeReady,
    MainLoading,
    Booting,
    Ready,
    Failed,
    ShuttingDown,
}

#[derive(Debug, Clone, Serialize)]
pub struct StartupSnapshot {
    pub phase: StartupPhase,
    pub message: String,
    pub sequence: u64,
    pub error: Option<String>,
    pub theme: String,
    pub handoff_complete: bool,
}

struct State {
    snapshot: StartupSnapshot,
}

pub struct StartupLifecycle(Mutex<State>);

impl StartupLifecycle {
    pub fn new() -> Self {
        Self(Mutex::new(State {
            snapshot: StartupSnapshot {
                phase: StartupPhase::Initializing,
                message: "Starting Neelima".into(),
                sequence: 0,
                error: None,
                theme: "system".into(),
                handoff_complete: false,
            },
        }))
    }

    pub fn snapshot(&self) -> StartupSnapshot {
        self.0.lock().unwrap().snapshot.clone()
    }

    /// Move through the permitted startup edges. A retry is the only edge out
    /// of Failed; shutdown is terminal. Duplicate updates are harmless.
    pub fn update(
        &self,
        phase: StartupPhase,
        message: impl Into<String>,
        error: Option<String>,
    ) -> bool {
        let mut state = self.0.lock().unwrap();
        let current = state.snapshot.phase;
        let allowed = match (current, phase) {
            (a, b) if a == b => true,
            (
                StartupPhase::Initializing,
                StartupPhase::NativeReady | StartupPhase::Failed | StartupPhase::ShuttingDown,
            ) => true,
            (
                StartupPhase::NativeReady,
                StartupPhase::MainLoading | StartupPhase::Failed | StartupPhase::ShuttingDown,
            ) => true,
            (
                StartupPhase::MainLoading,
                StartupPhase::Booting | StartupPhase::Failed | StartupPhase::ShuttingDown,
            ) => true,
            (
                StartupPhase::Booting,
                StartupPhase::Ready | StartupPhase::Failed | StartupPhase::ShuttingDown,
            ) => true,
            (StartupPhase::Failed, StartupPhase::Booting | StartupPhase::ShuttingDown) => true,
            (StartupPhase::Ready, StartupPhase::ShuttingDown) => true,
            _ => false,
        };
        let retrying = current == StartupPhase::Failed && phase == StartupPhase::Booting;
        if !allowed
            || (state.snapshot.handoff_complete && !retrying && phase != StartupPhase::ShuttingDown)
            || current == StartupPhase::ShuttingDown
        {
            return false;
        }
        if retrying {
            state.snapshot.handoff_complete = false;
        }
        state.snapshot.phase = phase;
        state.snapshot.message = message.into();
        state.snapshot.error = error;
        state.snapshot.sequence = state.snapshot.sequence.saturating_add(1);
        true
    }

    pub fn set_theme(&self, theme: impl Into<String>) {
        let mut state = self.0.lock().unwrap();
        state.snapshot.theme = theme.into();
        state.snapshot.sequence = state.snapshot.sequence.saturating_add(1);
    }

    /// Reserve the reveal/close operation once. A failed show can release the
    /// reservation so a later readiness signal may retry the native call.
    pub fn reserve_handoff(&self, success: bool) -> bool {
        let mut state = self.0.lock().unwrap();
        if state.snapshot.handoff_complete || state.snapshot.phase == StartupPhase::ShuttingDown {
            return false;
        }
        if success {
            if !matches!(
                state.snapshot.phase,
                StartupPhase::Booting | StartupPhase::Ready
            ) {
                return false;
            }
            state.snapshot.phase = StartupPhase::Ready;
            state.snapshot.message = "Ready".into();
            state.snapshot.error = None;
        } else {
            if !matches!(
                state.snapshot.phase,
                StartupPhase::Booting | StartupPhase::Failed
            ) {
                return false;
            }
            state.snapshot.phase = StartupPhase::Failed;
            if state.snapshot.error.is_none() {
                state.snapshot.message = "Neelima could not finish starting".into();
            }
        }
        state.snapshot.sequence = state.snapshot.sequence.saturating_add(1);
        state.snapshot.handoff_complete = true;
        true
    }

    pub fn release_handoff(&self) {
        let mut state = self.0.lock().unwrap();
        state.snapshot.handoff_complete = false;
    }

    /// Atomically enter the terminal shutdown phase. Only the first caller
    /// owns app exit and cleanup, so overlapping close/destroy events cannot
    /// issue duplicate shutdown requests. A pending handoff is invalidated.
    pub fn begin_shutdown(&self) -> bool {
        let mut state = self.0.lock().unwrap();
        if state.snapshot.phase == StartupPhase::ShuttingDown {
            return false;
        }
        state.snapshot.phase = StartupPhase::ShuttingDown;
        state.snapshot.message = "Closing Neelima".into();
        state.snapshot.error = None;
        state.snapshot.handoff_complete = false;
        state.snapshot.sequence = state.snapshot.sequence.saturating_add(1);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::{StartupLifecycle, StartupPhase};

    #[test]
    fn startup_edges_are_ordered_and_bad_edges_are_rejected() {
        let life = StartupLifecycle::new();
        assert!(!life.update(StartupPhase::Booting, "boot", None));
        assert!(life.update(StartupPhase::NativeReady, "services ready", None));
        assert!(life.update(StartupPhase::MainLoading, "opening", None));
        assert!(life.update(StartupPhase::Booting, "loading workspace", None));
    }

    #[test]
    fn failure_can_retry_and_handoff_is_idempotent() {
        let life = StartupLifecycle::new();
        assert!(life.update(StartupPhase::NativeReady, "services ready", None));
        assert!(life.update(StartupPhase::MainLoading, "opening", None));
        assert!(life.update(StartupPhase::Booting, "loading", None));
        assert!(life.update(StartupPhase::Failed, "failed", Some("read failed".into())));
        assert!(life.update(StartupPhase::Booting, "retrying", None));
        assert!(life.reserve_handoff(true));
        assert!(!life.reserve_handoff(true));
        assert_eq!(life.snapshot().phase, StartupPhase::Ready);
    }

    #[test]
    fn failure_handoff_and_shutdown_reject_late_updates() {
        let life = StartupLifecycle::new();
        assert!(life.update(StartupPhase::NativeReady, "services", None));
        assert!(life.update(StartupPhase::MainLoading, "opening", None));
        assert!(life.update(StartupPhase::Booting, "booting", None));
        assert!(life.update(StartupPhase::Failed, "failed", Some("error".into())));
        assert!(life.reserve_handoff(false));
        assert!(life.update(StartupPhase::Booting, "retrying", None));

        let shutting = StartupLifecycle::new();
        assert!(shutting.update(StartupPhase::ShuttingDown, "closing", None));
        assert!(!shutting.update(StartupPhase::NativeReady, "late", None));
    }

    #[test]
    fn shutdown_is_idempotent_and_prevents_late_handoff_or_updates() {
        let life = StartupLifecycle::new();
        assert!(life.update(StartupPhase::NativeReady, "services", None));
        assert!(life.update(StartupPhase::MainLoading, "opening", None));
        assert!(life.update(StartupPhase::Booting, "booting", None));
        assert!(life.begin_shutdown());
        assert!(!life.begin_shutdown());
        assert!(!life.reserve_handoff(true));
        assert!(!life.update(StartupPhase::Ready, "late ready", None));
        let snapshot = life.snapshot();
        assert_eq!(snapshot.phase, StartupPhase::ShuttingDown);
        assert!(!snapshot.handoff_complete);
    }
}
