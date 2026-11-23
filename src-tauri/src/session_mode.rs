//! Runtime-only application mode authority (3S-4b-0).
//!
//! This is deliberately separate from `settings.last_mode`: that value is a
//! persisted presentation preference and must never authorize a command or
//! establish an active mode. The runtime mode starts at `None` on every launch
//! and changes only through the real UI transition path.

use std::sync::Mutex;

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SessionMode {
    #[default]
    None,
    Coding,
    Study,
}

impl SessionMode {
    /// Strict wire parser for `ui_mode_session_set`. No aliases and no
    /// case-folding: an unknown value must be rejected, never silently
    /// interpreted as `None`.
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "none" => Some(Self::None),
            "coding" => Some(Self::Coding),
            "study" => Some(Self::Study),
            _ => None,
        }
    }
}

/// Process-local authority for the currently active mode. The default is
/// `None`; nothing in this type reads settings, so a persisted `last_mode`
/// cannot seed it.
#[derive(Default)]
pub struct SessionModeState(Mutex<SessionMode>);

impl SessionModeState {
    pub fn get(&self) -> SessionMode {
        *self.0.lock().unwrap()
    }

    pub fn set(&self, mode: SessionMode) -> SessionMode {
        *self.0.lock().unwrap() = mode;
        mode
    }

    /// Run `f` while holding the mode lock. Web-consent reservation and mode
    /// transitions use this primitive so the two operations cannot interleave:
    /// a start that verifies Coding and installs its consent under this lock is
    /// ordered either entirely before or entirely after a transition.
    ///
    /// The closure must not call back into `SessionModeState`.
    pub fn locked<T>(&self, f: impl FnOnce(&mut SessionMode) -> T) -> T {
        let mut mode = self.0.lock().unwrap();
        f(&mut mode)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::{AppMode, SettingsStore};
    use std::fs;

    fn temp_dir(label: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("neelima-{label}-{}", uuid::Uuid::new_v4()))
    }

    #[test]
    fn a_fresh_session_starts_in_none() {
        assert_eq!(SessionModeState::default().get(), SessionMode::None);
    }

    #[test]
    fn persisted_last_mode_never_seeds_the_runtime_mode() {
        for mode in [AppMode::Coding, AppMode::Study] {
            let dir = temp_dir("session-mode-preference");
            let store = SettingsStore::load(&dir).unwrap();
            store.set_last_mode(mode).unwrap();
            assert_eq!(store.get().last_mode, Some(mode));

            // A fresh state represents a new process. It has no settings input
            // and no constructor argument, so the saved preference cannot
            // become active authority.
            assert_eq!(SessionModeState::default().get(), SessionMode::None);

            // The preference survives a reload; the runtime mode still starts
            // at None.
            let reloaded = SettingsStore::load(&dir).unwrap();
            assert_eq!(reloaded.get().last_mode, Some(mode));
            assert_eq!(SessionModeState::default().get(), SessionMode::None);
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn actual_transitions_set_exactly_the_requested_mode() {
        let runtime = SessionModeState::default();
        assert_eq!(runtime.set(SessionMode::Coding), SessionMode::Coding);
        assert_eq!(runtime.get(), SessionMode::Coding);
        assert_eq!(runtime.set(SessionMode::Study), SessionMode::Study);
        assert_eq!(runtime.get(), SessionMode::Study);
        assert_eq!(runtime.set(SessionMode::None), SessionMode::None);
        assert_eq!(runtime.get(), SessionMode::None);
    }

    #[test]
    fn invalid_session_mode_values_are_rejected() {
        for value in ["", "Coding", "STUDY", "selection", "null", "future"] {
            assert_eq!(
                SessionMode::parse(value),
                None,
                "{value:?} must be rejected"
            );
        }
        assert_eq!(SessionMode::parse("none"), Some(SessionMode::None));
        assert_eq!(SessionMode::parse("coding"), Some(SessionMode::Coding));
        assert_eq!(SessionMode::parse("study"), Some(SessionMode::Study));
    }

    #[test]
    fn preference_and_runtime_state_remain_independent() {
        let dir = temp_dir("session-mode-independence");
        let store = SettingsStore::load(&dir).unwrap();
        let runtime = SessionModeState::default();

        store.set_last_mode(AppMode::Coding).unwrap();
        assert_eq!(store.get().last_mode, Some(AppMode::Coding));
        assert_eq!(runtime.get(), SessionMode::None);

        runtime.set(SessionMode::Study);
        assert_eq!(runtime.get(), SessionMode::Study);
        assert_eq!(store.get().last_mode, Some(AppMode::Coding));

        assert!(store.set_last_mode(AppMode::Study).unwrap());
        assert_eq!(store.get().last_mode, Some(AppMode::Study));
        assert_eq!(runtime.get(), SessionMode::Study);
        let _ = fs::remove_dir_all(&dir);
    }
}
