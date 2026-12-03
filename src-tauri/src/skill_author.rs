//! Phase 3S-4a: isolated AI skill authoring.
//!
//! This module deliberately does not use the normal agent protocol, task
//! history, checkpoints, approvals, action ledger or workspace helpers. It owns
//! a single in-memory request, parses a strict JSON draft, and returns the
//! reviewed file map to the UI. Only the existing local-skill writer may
//! persist it, and only after an explicit user action.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Notify;
use tokio::time::Instant;

use crate::adapters::{validate_profile_url, Adapter, AdaptersState};
use crate::providers::Provider;
use crate::session_mode::{SessionMode, SessionModeState};
use crate::settings::{Settings, SettingsStore};
use crate::skills::{self, MAX_LOCAL_FILES, MAX_LOCAL_FILE_BYTES, MAX_SKILL_MD_BYTES};
use crate::webprov::{self, WebviewState};

/// The authoring instruction is bounded before it reaches a provider.
pub const MAX_DESCRIPTION_BYTES: usize = 8 * 1024;
/// A provider reply is bounded before JSON allocation/parsing.
pub const MAX_REPLY_BYTES: usize = 128 * 1024;
/// One authoring request must complete within this window unless cancelled.
const REPLY_TIMEOUT: Duration = Duration::from_secs(600);
/// A prepared web consent is valid for this long. Expiry is server-side and
/// performs no transmission.
pub const CONSENT_TTL: Duration = Duration::from_secs(300);
/// One authorized web authoring execution, measured from confirmation. It
/// covers page setup, login wait, submission and the reply wait.
pub const EXECUTION_TIMEOUT: Duration = Duration::from_secs(600);

/// Providers supported by 3S-4a. `web:` providers are intentionally rejected
/// in Rust; hiding them in the UI is not the security boundary.
pub const ALLOWED_PROVIDERS: [&str; 3] = ["manual", "ollama", "lmstudio"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AuthoringPhase {
    /// A web request is prepared but nothing has been transmitted.
    AwaitingConsent,
    Preparing,
    /// 3S-4b-2 post-audit: the submission-start decision has committed under the
    /// session-mode lock. From here the prompt may reach the provider, so later
    /// cancels and mode changes are best-effort, never proof of non-delivery.
    Submitting,
    AwaitingReply,
}

/// Everything the user consented to, captured at `start`. The prompt is
/// generated once here and never accepted from the caller again.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct WebConsentSnapshot {
    pub profile_id: String,
    pub provider_name: String,
    pub adapter_id: String,
    pub adapter_name: String,
    pub effective_url: String,
    pub allowed_domain: String,
    pub auth_domains: Vec<String>,
    pub adapter_fingerprint: String,
    /// The adapter DECLARES a new-chat control. Actual verification happens
    /// when the page is driven in 3S-4b-2.
    pub has_new_chat: bool,
    pub prompt: String,
    pub description: String,
}

#[derive(Clone, Debug)]
pub struct ConsentState {
    pub snapshot: WebConsentSnapshot,
    pub deadline: Instant,
    pub acknowledged: bool,
    pub new_chat_failed: bool,
}

/// Outcome of the atomic web-consent confirmation.
#[derive(Debug)]
pub enum ConsentAuthorization {
    /// The consent was checked and consumed while every invariant held.
    Approved(ConsentState),
    /// The deadline elapsed first; the slot was cleared and must be announced.
    Expired(String),
    /// The mode or configuration no longer permits the request; the slot was
    /// cleared and must be announced with `reason`.
    Invalidated {
        request_id: String,
        reason: &'static str,
        error: String,
    },
}

/// Internal refusal from an atomic consent check. A configuration refusal
/// invalidates the pending consent; an acknowledgement or unknown-ID refusal
/// leaves it intact for a corrected retry.
enum CheckFailure {
    Unknown(String),
    Configuration(String),
    Acknowledgement(String),
}

struct AuthoringRun {
    request_id: String,
    cancel: Arc<Notify>,
    phase: AuthoringPhase,
    consent: Option<ConsentState>,
}

/// Single-flight state shared by the commands and the background runner. The
/// slot is the authority: the UI cannot start a second operation or inject a
/// mode/workspace/save parameter.
#[derive(Default)]
pub struct AuthoringSlot {
    run: Mutex<Option<AuthoringRun>>,
}

impl AuthoringSlot {
    /// Reserve the single authoring slot. A second start is refused without
    /// touching the active request.
    pub fn begin(&self, request_id: &str) -> Result<Arc<Notify>, String> {
        let mut run = self.run.lock().unwrap();
        if run.is_some() {
            return Err("an authoring request is already in progress".into());
        }
        let cancel = Arc::new(Notify::new());
        *run = Some(AuthoringRun {
            request_id: request_id.to_string(),
            cancel: cancel.clone(),
            phase: AuthoringPhase::Preparing,
            consent: None,
        });
        Ok(cancel)
    }

    /// Reserve the single slot for a web consent. Nothing is constructed or
    /// transmitted here: this only stores the snapshot, prompt and deadline.
    pub fn begin_consent(
        &self,
        request_id: &str,
        snapshot: WebConsentSnapshot,
        now: Instant,
        mode: SessionMode,
    ) -> Result<(), String> {
        require_coding_mode(mode)?;
        let mut run = self.run.lock().unwrap();
        if run.is_some() {
            return Err("an authoring request is already in progress".into());
        }
        *run = Some(AuthoringRun {
            request_id: request_id.to_string(),
            cancel: Arc::new(Notify::new()),
            phase: AuthoringPhase::AwaitingConsent,
            consent: Some(ConsentState {
                snapshot,
                deadline: now + CONSENT_TTL,
                acknowledged: false,
                new_chat_failed: false,
            }),
        });
        Ok(())
    }

    /// Clone the pending consent for inspection. An elapsed deadline is
    /// reported as absent; the slot itself is left for lazy expiry to clear.
    pub fn consent(&self, request_id: &str) -> Option<ConsentState> {
        self.consent_at(request_id, Instant::now())
    }

    /// Deadline-aware inspection used by tests and preflight. This never
    /// returns a consent whose 300 s window already elapsed.
    pub fn consent_at(&self, request_id: &str, now: Instant) -> Option<ConsentState> {
        self.run
            .lock()
            .unwrap()
            .as_ref()
            .filter(|run| {
                run.request_id == request_id && run.phase == AuthoringPhase::AwaitingConsent
            })
            .and_then(|run| run.consent.as_ref())
            .filter(|consent| consent.deadline > now)
            .cloned()
    }

    /// Atomically check and consume a consent. The slot lock is held while
    /// `check` runs, so the exact state that was checked is the state consumed.
    /// The caller is responsible for holding the session-mode lock, which keeps
    /// a mode transition from interleaving with the check/consume.
    fn authorize_with<F>(
        &self,
        request_id: &str,
        now: Instant,
        check: F,
    ) -> Result<ConsentAuthorization, CheckFailure>
    where
        F: FnOnce(&ConsentState) -> Result<(), CheckFailure>,
    {
        let mut run = self.run.lock().unwrap();
        let matches = run.as_ref().is_some_and(|active| {
            active.request_id == request_id && active.phase == AuthoringPhase::AwaitingConsent
        });
        if !matches {
            return Err(CheckFailure::Unknown(
                "unknown_or_expired_authoring_request: no consent is pending for this request"
                    .to_string(),
            ));
        }
        let expired = run
            .as_ref()
            .and_then(|active| active.consent.as_ref())
            .is_some_and(|consent| consent.deadline <= now);
        if expired {
            let expired_id = run
                .take()
                .map(|active| active.request_id)
                .unwrap_or_else(|| request_id.to_string());
            return Ok(ConsentAuthorization::Expired(expired_id));
        }
        {
            let consent = run
                .as_ref()
                .and_then(|active| active.consent.as_ref())
                .expect("AwaitingConsent always carries a consent");
            check(consent)?;
        }
        // Hand the slot to the execution phase instead of dropping it. The
        // authorization itself is used exactly once: a second confirm finds
        // `Preparing` and is refused. Keeping the slot also keeps cancellation
        // and the single-flight task exclusion working for the run that this
        // confirmation just authorized. The approved consent stays on the slot
        // only so a failed new-chat attempt can return to `AwaitingConsent`;
        // it is never returned as an authorization a second time.
        let active = run.as_mut().expect("checked above");
        active.phase = AuthoringPhase::Preparing;
        Ok(ConsentAuthorization::Approved(
            active
                .consent
                .clone()
                .expect("AwaitingConsent always carries a consent"),
        ))
    }

    /// Record the one-shot current-conversation acknowledgement on this slot.
    pub fn acknowledge(&self, request_id: &str) -> Result<(), String> {
        let mut run = self.run.lock().unwrap();
        let active = run
            .as_mut()
            .filter(|run| {
                run.request_id == request_id && run.phase == AuthoringPhase::AwaitingConsent
            })
            .ok_or_else(|| {
                "unknown_or_expired_authoring_request: no pending consent for this request"
                    .to_string()
            })?;
        let consent = active
            .consent
            .as_mut()
            .expect("AwaitingConsent always carries a consent");
        if !consent_requires_acknowledgement(consent) {
            return Err(
                "acknowledgement_not_required: a new provider chat is available for this request"
                    .into(),
            );
        }
        consent.acknowledged = true;
        Ok(())
    }

    /// Atomically consume the consent. Returns the approved state exactly once;
    /// a concurrent cancel/expiry wins and returns None.
    pub fn finish_consent(&self, request_id: &str) -> Option<ConsentState> {
        let mut run = self.run.lock().unwrap();
        let matches = run.as_ref().is_some_and(|active| {
            active.request_id == request_id && active.phase == AuthoringPhase::AwaitingConsent
        });
        if !matches {
            return None;
        }
        run.take().and_then(|active| active.consent)
    }

    /// 3S-4b-2: a failed new-chat attempt returns the authorized run to
    /// consent with a fresh 300 s window and a cleared acknowledgement. No
    /// prompt is sent here. Accepts a pending slot (re-entry) or a run that was
    /// just authorized and is still in `Preparing`.
    pub fn reenter_consent(&self, request_id: &str, now: Instant) -> bool {
        let mut run = self.run.lock().unwrap();
        let active = run.as_mut().filter(|run| {
            run.request_id == request_id
                && matches!(
                    run.phase,
                    AuthoringPhase::AwaitingConsent | AuthoringPhase::Preparing
                )
        });
        let Some(active) = active else {
            return false;
        };
        let Some(consent) = active.consent.as_mut() else {
            return false;
        };
        active.phase = AuthoringPhase::AwaitingConsent;
        consent.new_chat_failed = true;
        consent.acknowledged = false;
        consent.deadline = now + CONSENT_TTL;
        true
    }

    /// Lazy expiry used by every command and by task start/continue. Only a
    /// pending consent expires; a running authoring exchange is unchanged.
    pub fn expire_if_due(&self, now: Instant) -> Option<String> {
        let mut run = self.run.lock().unwrap();
        let due = run.as_ref().is_some_and(|active| {
            active.phase == AuthoringPhase::AwaitingConsent
                && active
                    .consent
                    .as_ref()
                    .is_some_and(|consent| consent.deadline <= now)
        });
        if !due {
            return None;
        }
        run.take().map(|active| active.request_id)
    }

    /// Timer guard: only the exact consent that armed this timer can expire.
    /// A newer request has a different server-generated ID.
    pub fn expire_at(&self, request_id: &str, now: Instant) -> bool {
        let mut run = self.run.lock().unwrap();
        let due = run.as_ref().is_some_and(|active| {
            active.request_id == request_id
                && active.phase == AuthoringPhase::AwaitingConsent
                && active
                    .consent
                    .as_ref()
                    .is_some_and(|consent| consent.deadline <= now)
        });
        if !due {
            return false;
        }
        *run = None;
        true
    }

    /// Leaving Coding invalidates a pending consent. An already-running
    /// authoring exchange is deliberately left alone.
    pub fn invalidate_consent(&self) -> Option<String> {
        let mut run = self.run.lock().unwrap();
        let pending = run
            .as_ref()
            .is_some_and(|active| active.phase == AuthoringPhase::AwaitingConsent);
        if !pending {
            return None;
        }
        run.take().map(|active| active.request_id)
    }

    pub fn is_active(&self) -> bool {
        self.run.lock().unwrap().is_some()
    }

    pub fn is_current(&self, request_id: &str) -> bool {
        self.run
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|run| run.request_id == request_id)
    }

    /// Clone the cancellation signal of the current request without taking the
    /// slot, so an authorized execution can be cancelled like any other run.
    pub fn cancel_signal(&self, request_id: &str) -> Option<Arc<Notify>> {
        self.run
            .lock()
            .unwrap()
            .as_ref()
            .filter(|run| run.request_id == request_id)
            .map(|run| run.cancel.clone())
    }

    pub fn phase(&self, request_id: &str) -> Option<AuthoringPhase> {
        self.run
            .lock()
            .unwrap()
            .as_ref()
            .filter(|run| run.request_id == request_id)
            .map(|run| run.phase)
    }

    /// Move from provider setup to the reply wait. Returns false when the
    /// request was cancelled in the meantime.
    pub fn mark_awaiting(&self, request_id: &str) -> bool {
        let mut run = self.run.lock().unwrap();
        match run.as_mut() {
            Some(active) if active.request_id == request_id => {
                active.phase = AuthoringPhase::AwaitingReply;
                true
            }
            _ => false,
        }
    }

    /// End the request if it is still current. A cancelled request returns
    /// false so the runner never publishes a late completion.
    pub fn finish(&self, request_id: &str) -> bool {
        let mut run = self.run.lock().unwrap();
        if run
            .as_ref()
            .is_some_and(|active| active.request_id == request_id)
        {
            *run = None;
            true
        } else {
            false
        }
    }

    /// Cancel only the named current request. Idempotent for an unknown id.
    /// The outcome records whether the submission-start decision had already
    /// committed, so the caller can report an honest best-effort cancel instead
    /// of claiming nothing was sent.
    pub fn cancel(&self, request_id: &str) -> Option<CancelledRun> {
        let mut run = self.run.lock().unwrap();
        if run
            .as_ref()
            .is_some_and(|active| active.request_id == request_id)
        {
            let active = run.take().expect("checked above");
            return Some(CancelledRun {
                committed: matches!(
                    active.phase,
                    AuthoringPhase::Submitting | AuthoringPhase::AwaitingReply
                ),
                cancel: active.cancel,
            });
        }
        None
    }
}

/// A fresh unpredictable request ID. 32 lowercase hexadecimal characters.
pub fn new_request_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

/// Result of cancelling the current authoring request. `committed` means the
/// submission-start decision had already passed, so the prompt may have reached
/// the provider: the cancel is best-effort and must not be reported as "nothing
/// was sent".
#[derive(Debug)]
pub struct CancelledRun {
    pub cancel: Arc<Notify>,
    pub committed: bool,
}

/// 3S-4b-2 post-audit: the submission-start linearization point.
///
/// The session-mode lock, the webview lease and the authoring slot are taken in
/// the documented order (mode -> lease -> slot) so a mode transition, a
/// cancellation or a newer request cannot interleave between the checks and the
/// commit. Either this returns `Ok`, which fixes the request in `Submitting`
/// under Coding mode while it still owns the provider window, or nothing is
/// committed and no page submission may follow.
pub fn begin_submission(
    slot: &AuthoringSlot,
    session: &SessionModeState,
    webview: &WebviewState,
    request_id: &str,
) -> Result<(), String> {
    session.locked(|mode| {
        require_coding_mode(*mode)?;
        webview
            .authoring_lease
            .while_owned_by(request_id, || {
                let mut run = slot.run.lock().unwrap();
                let active = run
                    .as_mut()
                    .filter(|active| active.request_id == request_id)
                    .ok_or_else(|| {
                        "submission_refused: this authoring request is no longer active".to_string()
                    })?;
                if active.phase != AuthoringPhase::Preparing {
                    return Err(
                        "submission_refused: this authoring request has already started submitting"
                            .to_string(),
                    );
                }
                active.phase = AuthoringPhase::Submitting;
                Ok(())
            })
            .unwrap_or_else(|| {
                Err(
                    "submission_refused: this authoring request no longer owns the provider window"
                        .to_string(),
                )
            })
    })
}

/// Web skill authoring is Coding-only. Local/manual authoring is deliberately
/// not gated (decision 2A).
pub fn require_coding_mode(mode: SessionMode) -> Result<(), String> {
    if mode == SessionMode::Coding {
        Ok(())
    } else {
        Err(
            "skill_authoring_requires_coding_mode: web skill authoring is available in Coding mode only"
                .into(),
        )
    }
}

/// Reserve a web consent only while the runtime mode is still Coding at the
/// instant the slot is installed. The session-mode lock is held across the
/// check and the insertion, and `apply_session_mode` changes the mode and
/// clears pending consent under that same lock. A transition therefore lands
/// either entirely before this reservation (refused here) or entirely after it
/// (invalidated there); it cannot leave a pending consent under a stale mode.
pub fn reserve_web_consent(
    authoring: &AuthoringSlot,
    session: &SessionModeState,
    request_id: &str,
    snapshot: WebConsentSnapshot,
    now: Instant,
) -> Result<(), String> {
    session.locked(|mode| {
        require_coding_mode(*mode)?;
        authoring.begin_consent(request_id, snapshot, now, *mode)
    })
}

/// Apply a runtime mode transition and invalidate any pending web consent in a
/// single critical section. Returns the applied mode and, when one was pending,
/// the request ID of the invalidated consent so the caller can emit after both
/// locks are released. A running local/manual exchange is not a pending
/// consent and is deliberately untouched.
pub fn apply_session_mode(
    authoring: &AuthoringSlot,
    session: &SessionModeState,
    next: SessionMode,
) -> (SessionMode, Option<String>) {
    session.locked(|mode| {
        *mode = next;
        let invalidated = if next == SessionMode::Coding {
            None
        } else {
            authoring.invalidate_consent()
        };
        (next, invalidated)
    })
}

/// Confirm one prepared web consent while acquiring the session-mode lock
/// here. Kept for callers (and unit tests) that do not hold the mode lock yet.
/// The production command takes the mode lock first and calls
/// `authorize_web_consent_locked` so its total lock order is the documented
/// one: mode -> settings -> adapters -> authoring-slot.
pub fn authorize_web_consent(
    authoring: &AuthoringSlot,
    session: &SessionModeState,
    request_id: &str,
    now: Instant,
    settings: &Settings,
    adapters: &[Adapter],
) -> Result<ConsentAuthorization, String> {
    session.locked(|mode| {
        authorize_web_consent_locked(authoring, *mode, request_id, now, settings, adapters)
    })
}

/// The confirmation decision for a caller that already holds the session-mode
/// lock and holds the settings and adapter locks for the whole call. The mode,
/// configuration, acknowledgement, deadline and consumption checks are one
/// ordered decision: nothing can change the mode or the provider configuration
/// between the check and the consumption, and an elapsed deadline consumes the
/// slot instead of authorizing it.
pub fn authorize_web_consent_locked(
    authoring: &AuthoringSlot,
    mode: SessionMode,
    request_id: &str,
    now: Instant,
    settings: &Settings,
    adapters: &[Adapter],
) -> Result<ConsentAuthorization, String> {
    if let Err(error) = require_coding_mode(mode) {
        return match authoring.invalidate_consent() {
            Some(invalidated) => Ok(ConsentAuthorization::Invalidated {
                request_id: invalidated,
                reason: "mode_changed",
                error,
            }),
            None => Err(error),
        };
    }
    match authoring.authorize_with(request_id, now, |consent| {
        validate_consent(&consent.snapshot, settings, adapters)
            .map_err(CheckFailure::Configuration)?;
        if consent_requires_acknowledgement(consent) && !consent.acknowledged {
            return Err(CheckFailure::Acknowledgement(
                "acknowledgement_required: confirm that the prompt will use the provider's current conversation"
                    .into(),
            ));
        }
        Ok(())
    }) {
        Ok(authorized) => Ok(authorized),
        Err(CheckFailure::Configuration(error)) => match authoring.invalidate_consent() {
            Some(invalidated) => Ok(ConsentAuthorization::Invalidated {
                request_id: invalidated,
                reason: "provider_configuration_changed",
                error,
            }),
            None => Err(error),
        },
        Err(CheckFailure::Unknown(error)) | Err(CheckFailure::Acknowledgement(error)) => {
            Err(error)
        }
    }
}

/// A deterministic change detector over the whole adapter configuration. FNV-1a
/// is dependency-free and not a cryptographic signature.
pub fn adapter_fingerprint(adapter: &Adapter) -> String {
    let bytes = serde_json::to_vec(adapter).unwrap_or_default();
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

fn unavailable(reason: impl std::fmt::Display) -> String {
    format!("web_provider_unavailable: {reason}")
}

fn configuration_changed(field: &str) -> String {
    format!("provider_configuration_changed: {field} changed since consent")
}

/// Prepare a web consent snapshot without touching a provider, webview or
/// network. The signature deliberately exposes no transmission capability.
pub fn prepare_web_consent(
    settings: &Settings,
    adapters: &[Adapter],
    provider_id: &str,
    description: &str,
) -> Result<WebConsentSnapshot, String> {
    let profile_id = provider_id
        .strip_prefix("web:")
        .filter(|id| !id.is_empty())
        .ok_or_else(|| unavailable("provider id must name a web profile"))?;
    let profile = settings
        .providers
        .web
        .iter()
        .find(|profile| profile.id == profile_id)
        .ok_or_else(|| unavailable(format!("profile '{profile_id}' is not configured")))?;
    let adapter = adapters
        .iter()
        .find(|adapter| adapter.id == profile.adapter_id)
        .ok_or_else(|| unavailable(format!("adapter '{}' is missing", profile.adapter_id)))?;
    let effective_url = profile.url.clone().unwrap_or_else(|| adapter.url.clone());
    validate_profile_url(&effective_url, &adapter.allowed_domain).map_err(unavailable)?;
    let has_new_chat = adapter
        .selectors
        .new_chat
        .as_deref()
        .is_some_and(|selector| !selector.trim().is_empty());
    Ok(WebConsentSnapshot {
        profile_id: profile.id.clone(),
        provider_name: profile.name.clone(),
        adapter_id: adapter.id.clone(),
        adapter_name: adapter.name.clone(),
        effective_url,
        allowed_domain: adapter.allowed_domain.clone(),
        auth_domains: adapter.auth_domains.clone(),
        adapter_fingerprint: adapter_fingerprint(adapter),
        has_new_chat,
        prompt: authoring_prompt(description),
        description: description.to_string(),
    })
}

/// Compare the current configuration against the consent snapshot. Every
/// snapshotted field is checked; any difference refuses confirmation.
pub fn validate_consent(
    snapshot: &WebConsentSnapshot,
    settings: &Settings,
    adapters: &[Adapter],
) -> Result<(), String> {
    let profile = settings
        .providers
        .web
        .iter()
        .find(|profile| profile.id == snapshot.profile_id)
        .ok_or_else(|| configuration_changed("provider profile"))?;
    let adapter = adapters
        .iter()
        .find(|adapter| adapter.id == snapshot.adapter_id)
        .ok_or_else(|| configuration_changed("provider adapter"))?;
    if profile.adapter_id != snapshot.adapter_id {
        return Err(configuration_changed("profile adapter"));
    }
    if profile.name != snapshot.provider_name {
        return Err(configuration_changed("provider name"));
    }
    if adapter.name != snapshot.adapter_name {
        return Err(configuration_changed("adapter name"));
    }
    let effective_url = profile.url.clone().unwrap_or_else(|| adapter.url.clone());
    validate_profile_url(&effective_url, &adapter.allowed_domain)
        .map_err(|_| configuration_changed("provider URL"))?;
    if effective_url != snapshot.effective_url {
        return Err(configuration_changed("provider URL"));
    }
    if adapter.allowed_domain != snapshot.allowed_domain {
        return Err(configuration_changed("allowed domain"));
    }
    if adapter.auth_domains != snapshot.auth_domains {
        return Err(configuration_changed("authentication domains"));
    }
    if adapter_fingerprint(adapter) != snapshot.adapter_fingerprint {
        return Err(configuration_changed("adapter configuration"));
    }
    let has_new_chat = adapter
        .selectors
        .new_chat
        .as_deref()
        .is_some_and(|selector| !selector.trim().is_empty());
    if has_new_chat != snapshot.has_new_chat {
        return Err(configuration_changed("new-chat capability"));
    }
    Ok(())
}

pub fn consent_requires_acknowledgement(consent: &ConsentState) -> bool {
    !consent.snapshot.has_new_chat || consent.new_chat_failed
}

/// 3S-4b-2: the only decision that may precede a prompt submission. Every
/// refusal is decided before the caller reaches the provider's submit call.
#[derive(Debug, PartialEq)]
pub enum WebExecutionGate {
    /// All invariants hold at this instant; the caller may submit the exact
    /// approved prompt to the approved provider.
    Submit,
    /// The declared new-chat control was not found on the page. No prompt may
    /// be sent; the slot must return to `AwaitingConsent`.
    ConsentRequired,
    /// The mode or the provider configuration changed after confirmation.
    Invalidated { reason: &'static str, error: String },
    /// A precondition failed without changing the slot (for example a missing
    /// acknowledgement on a consent that should not exist).
    Refused(String),
}

/// Revalidate the execution precondition immediately before the first possible
/// submission. `new_chat_clicked` is `None` when no new-chat attempt was made,
/// `Some(true)` when a real control was clicked, and `Some(false)` when the page
/// reported no control. Configuration, URL, domains, selectors and the exact
/// new-chat capability are compared through `validate_consent`.
pub fn gate_web_execution(
    consent: &ConsentState,
    mode: SessionMode,
    settings: &Settings,
    adapters: &[Adapter],
    new_chat_clicked: Option<bool>,
) -> WebExecutionGate {
    if mode != SessionMode::Coding {
        return WebExecutionGate::Invalidated {
            reason: "mode_changed",
            error: require_coding_mode(mode).unwrap_err(),
        };
    }
    if let Err(error) = validate_consent(&consent.snapshot, settings, adapters) {
        return WebExecutionGate::Invalidated {
            reason: "provider_configuration_changed",
            error,
        };
    }
    if consent.snapshot.has_new_chat && !consent.new_chat_failed && new_chat_clicked == Some(false)
    {
        return WebExecutionGate::ConsentRequired;
    }
    if consent_requires_acknowledgement(consent) && !consent.acknowledged {
        return WebExecutionGate::Refused(
            "acknowledgement_required: confirm that the prompt will use the provider's current conversation"
                .into(),
        );
    }
    WebExecutionGate::Submit
}

/// Reject `web:` providers before any provider is constructed or any network
/// request can be attempted.
pub fn provider_allowed(provider_id: &str) -> Result<(), String> {
    if provider_id.starts_with("web:") {
        return Err("web providers are not available for AI skill authoring yet".into());
    }
    if ALLOWED_PROVIDERS.contains(&provider_id) {
        Ok(())
    } else {
        Err(format!(
            "provider '{provider_id}' is not available for AI skill authoring"
        ))
    }
}

/// The authoring/task exclusion policy, shared by both command sites so it is
/// tested once. Each caller holds the active-task lock while calling this, so
/// the decision is atomic with respect to the other side.
pub fn check_task_start(task_active: bool, authoring: &AuthoringSlot) -> Result<(), String> {
    if task_active {
        return Err("a task is already running — stop it first".into());
    }
    if authoring.is_active() {
        return Err("AI skill authoring is in progress — finish or cancel it first".into());
    }
    Ok(())
}

pub fn check_authoring_start(task_active: bool) -> Result<(), String> {
    if task_active {
        return Err("a task is running — finish or stop it before authoring a skill".into());
    }
    Ok(())
}

pub fn validate_description(description: &str) -> Result<(), String> {
    if description.trim().is_empty() {
        return Err("describe the skill before generating a draft".into());
    }
    if description.len() > MAX_DESCRIPTION_BYTES {
        return Err(format!(
            "description is too large ({} bytes; maximum {MAX_DESCRIPTION_BYTES})",
            description.len()
        ));
    }
    Ok(())
}

/// The provider-neutral authoring contract. It never asks for tool use, and
/// the parser does not keyword-scan file contents.
pub fn authoring_prompt(description: &str) -> String {
    format!(
        "Draft one Neelima skill from the request below.\n\n\
Return exactly one JSON object and nothing else. The object has one field, \"files\", \
whose value is an object mapping relative paths to UTF-8 text. Do not add any other field.\n\n\
Rules:\n\
- Include \"SKILL.md\".\n\
- \"SKILL.md\" must begin with YAML frontmatter containing a non-empty name: field. \
A description: field is optional.\n\
- Supporting paths must be relative, use forward slashes, and have one of these extensions: \
.md, .txt, .json, .yaml, .yml, .csv.\n\
- Do not use absolute paths, '..', a leading slash, backslashes, colons, reserved device names, \
trailing dots/spaces, or paths that differ only by case.\n\
- At most {MAX_LOCAL_FILES} files. \"SKILL.md\" is at most {MAX_SKILL_MD_BYTES} bytes; \
each other file is at most {MAX_LOCAL_FILE_BYTES} bytes.\n\
- Write only ordinary skill content. Do not wrap the reply in a fence.\n\n\
<USER_REQUEST>\n{description}\n</USER_REQUEST>\n"
    )
}

/// A validated, memory-only draft. It is never written here.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SkillDraft {
    pub files: std::collections::BTreeMap<String, String>,
    pub name: String,
    pub description: String,
}

/// Deserialize `files` without losing duplicate exact keys, which the stock
/// map deserializer would silently overwrite.
struct UniqueFiles(std::collections::BTreeMap<String, String>);

impl<'de> Deserialize<'de> for UniqueFiles {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        struct Visitor;
        impl<'de> serde::de::Visitor<'de> for Visitor {
            type Value = UniqueFiles;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("an object mapping file paths to text")
            }
            fn visit_map<A>(self, mut map: A) -> Result<UniqueFiles, A::Error>
            where
                A: serde::de::MapAccess<'de>,
            {
                let mut files = std::collections::BTreeMap::new();
                while let Some((key, value)) = map.next_entry::<String, String>()? {
                    if files.insert(key.clone(), value).is_some() {
                        return Err(serde::de::Error::custom(format!(
                            "duplicate file path in draft: {key}"
                        )));
                    }
                }
                Ok(UniqueFiles(files))
            }
        }
        deserializer.deserialize_map(Visitor)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawDraft {
    files: UniqueFiles,
}

fn has_tool_fence(text: &str) -> bool {
    text.lines().any(|line| {
        let line = line.trim_start();
        line.starts_with("```tool")
            && line
                .as_bytes()
                .get(7)
                .map_or(true, |next| next.is_ascii_whitespace())
    })
}

fn looks_like_tool_message(value: &Value) -> bool {
    value.is_object()
        && value.get("files").is_none()
        && (value.get("tool").is_some()
            || value.get("tool_name").is_some()
            || value.get("tool_use").is_some())
}

fn strip_outer_fence(reply: &str) -> Result<String, String> {
    let trimmed = reply.trim();
    if !trimmed.starts_with("```") {
        return Ok(trimmed.to_string());
    }
    let first_newline = trimmed
        .find('\n')
        .ok_or_else(|| "provider reply contains an unterminated fence".to_string())?;
    let info = trimmed[3..first_newline].trim();
    if info == "tool" || info.starts_with("tool ") || info.starts_with("tool-") {
        return Err("provider returned a tool call instead of a skill draft".into());
    }
    if !info.is_empty() && info != "json" {
        return Err(format!(
            "provider reply is fenced as '{info}', not a JSON skill draft"
        ));
    }
    let body = trimmed[first_newline + 1..].trim_end();
    if !body.ends_with("```") {
        return Err("provider reply contains an unterminated fence".into());
    }
    Ok(body[..body.len() - 3].trim().to_string())
}

/// Parse and validate the strict authoring contract. No filesystem operation
/// occurs here; the returned map is memory-only until an explicit save.
pub fn parse_authoring_draft(reply: &str) -> Result<SkillDraft, String> {
    if reply.len() > MAX_REPLY_BYTES {
        return Err(format!(
            "provider reply is too large ({} bytes; maximum {MAX_REPLY_BYTES})",
            reply.len()
        ));
    }
    let body = strip_outer_fence(reply)?;
    if !body.starts_with('{') {
        if has_tool_fence(&body) {
            return Err("provider returned a tool call instead of a skill draft".into());
        }
        return Err("provider reply is not a JSON skill draft".into());
    }

    let raw: RawDraft = match serde_json::from_str(&body) {
        Ok(raw) => raw,
        Err(err) => {
            // A top-level tool protocol message is a different failure from an
            // ordinary malformed draft. Only inspect it after strict parsing
            // failed, so valid drafts remain valid.
            if let Ok(value) = serde_json::from_str::<Value>(&body) {
                if looks_like_tool_message(&value) {
                    return Err("provider returned a tool call instead of a skill draft".into());
                }
            }
            return Err(format!("invalid skill draft JSON: {err}"));
        }
    };

    let files = raw.files.0;
    skills::validate_local_bundle(&files)?;
    let markdown = files
        .get("SKILL.md")
        .ok_or_else(|| "draft is missing SKILL.md".to_string())?;
    let (name, description) = skills::draft_identity(markdown)?;
    Ok(SkillDraft {
        files,
        name,
        description,
    })
}

pub(crate) fn emit(app: &AppHandle, request_id: &str, status: &str, extra: Value) {
    let mut payload = json!({
        "kind": "skill-authoring",
        "request_id": request_id,
        "status": status,
    });
    if let (Some(payload), Some(extra)) = (payload.as_object_mut(), extra.as_object()) {
        for (key, value) in extra {
            payload.insert(key.clone(), value.clone());
        }
    }
    let _ = app.emit("evt", payload);
}

fn finish_with(
    app: &AppHandle,
    slot: &AuthoringSlot,
    request_id: &str,
    status: &str,
    extra: Value,
    webview_state: &Arc<WebviewState>,
) {
    if slot.finish(request_id) {
        emit(app, request_id, status, extra);
        webprov::hide_if_any(app, webview_state);
    }
}

/// Run one authoring exchange. This never creates a task, checkpoint, approval
/// or action-ledger entry; it only talks to the constructed provider and emits
/// authoring events.
#[allow(clippy::too_many_arguments)]
pub async fn run(
    app: AppHandle,
    mut provider: Provider,
    provider_id: String,
    description: String,
    request_id: String,
    cancel: Arc<Notify>,
    slot: Arc<AuthoringSlot>,
    webview_state: Arc<WebviewState>,
) {
    if !slot.is_current(&request_id) {
        return;
    }
    emit(&app, &request_id, "preparing", json!({}));

    let prompt = authoring_prompt(&description);
    // Phase B: authoring prompts leave the machine like any other task
    // prompt, so they pass the same outbound policy at `Provider::send`.
    if let Err(error) = provider
        .send(
            &request_id,
            &request_id,
            &prompt,
            true,
            crate::outbound::SendKind::TaskStart,
        )
        .await
    {
        finish_with(
            &app,
            &slot,
            &request_id,
            "error",
            json!({ "message": format!("provider failed: {error}") }),
            &webview_state,
        );
        return;
    }

    if provider_id == "manual" {
        if !slot.mark_awaiting(&request_id) {
            return;
        }
        emit(
            &app,
            &request_id,
            "relay",
            json!({ "prompt": prompt, "provider": provider_id }),
        );
    } else if !slot.mark_awaiting(&request_id) {
        return;
    }

    let reply = match tokio::time::timeout(REPLY_TIMEOUT, provider.wait_reply(cancel)).await {
        Ok(Ok(reply)) => reply,
        Ok(Err(error)) => {
            finish_with(
                &app,
                &slot,
                &request_id,
                "error",
                json!({ "message": format!("provider did not return a draft: {error}") }),
                &webview_state,
            );
            return;
        }
        Err(_) => {
            finish_with(
                &app,
                &slot,
                &request_id,
                "error",
                json!({ "message": "provider reply timed out" }),
                &webview_state,
            );
            return;
        }
    };

    match parse_authoring_draft(&reply) {
        Ok(draft) => finish_with(
            &app,
            &slot,
            &request_id,
            "done",
            json!({ "draft": draft }),
            &webview_state,
        ),
        Err(error) => finish_with(
            &app,
            &slot,
            &request_id,
            "error",
            json!({ "message": error }),
            &webview_state,
        ),
    }
}

/// Terminal cleanup for a web execution. The trust-critical part: the visible
/// event is emitted only while this request still owns the slot (a cancel took
/// it otherwise), and the shared webview cleanup is emitted only while this
/// request still owns the webview lease. A stale runner therefore cannot clear
/// a newer request's `task_active`, abort its reply watch or hide its pane. No
/// prompt is ever resent here.
fn finish_web(
    app: &AppHandle,
    slot: &AuthoringSlot,
    request_id: &str,
    status: &str,
    extra: Value,
    webview_state: &Arc<WebviewState>,
) {
    if slot.finish(request_id) {
        emit(app, request_id, status, extra);
    }
    webprov::release_webview(app, webview_state, request_id);
}

/// 3S-4b-2 micro-cleanup: may this request still attempt the declared new chat?
/// The slot and the webview lease must both still belong to it, so a cancel or a
/// takeover that landed after the gate cannot mount the page or click the
/// new-chat control. Uses only the existing ownership primitives.
pub fn may_attempt_new_chat(
    slot: &AuthoringSlot,
    webview: &WebviewState,
    request_id: &str,
) -> bool {
    slot.is_current(request_id) && webview.authoring_lease.is_owned_by(request_id)
}

/// Build the submission-start gate handed to the provider. It captures only the
/// app handle, the slot, the webview state and the server-issued request id; the
/// decision itself is `begin_submission`, taken under the session-mode lock.
fn submission_guard(
    app: AppHandle,
    slot: Arc<AuthoringSlot>,
    webview_state: Arc<WebviewState>,
    request_id: String,
) -> webprov::SubmitGuard {
    Arc::new(move || {
        let session: tauri::State<'_, SessionModeState> = app.state();
        begin_submission(&slot, session.inner(), &webview_state, &request_id)
    })
}

/// Arm one server-side consent timer for a re-entered consent window. The
/// timer is guarded by the server-issued request ID, so it can only clear the
/// consent it was created for.
fn arm_consent_timer(
    app: AppHandle,
    slot: Arc<AuthoringSlot>,
    request_id: String,
    deadline: Instant,
) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep_until(deadline).await;
        if slot.expire_at(&request_id, Instant::now()) {
            emit(&app, &request_id, "expired", json!({}));
        }
    });
}

/// 3S-4b-2: execute one authorized web authoring request. The provider was
/// built from the approved snapshot, never from whatever the settings say now.
/// The gate is re-evaluated before the first page interaction and again after
/// page setup, and the provider carries a submit guard whose decision is taken
/// inside `send` immediately before the page-side submit RPC (see
/// `begin_submission`). A refusal at any of those points ends the request
/// without a prompt submission.
#[allow(clippy::too_many_arguments)]
pub async fn run_web(
    app: AppHandle,
    mut provider: webprov::WebProvider,
    consent: ConsentState,
    request_id: String,
    cancel: Arc<Notify>,
    slot: Arc<AuthoringSlot>,
    webview_state: Arc<WebviewState>,
) {
    if !slot.is_current(&request_id) {
        return;
    }
    emit(
        &app,
        &request_id,
        "preparing",
        json!({ "provider": consent.snapshot.provider_name }),
    );
    let provider_name = consent.snapshot.provider_name.clone();
    // One deadline for the whole authorized execution, measured from confirm.
    let deadline = Instant::now() + EXECUTION_TIMEOUT;

    // Preflight: the mode and configuration in force right now must still match
    // the snapshot. No page is touched before this succeeds.
    let (settings_now, adapters_now, mode) = {
        let settings: tauri::State<'_, SettingsStore> = app.state();
        let adapters: tauri::State<'_, AdaptersState> = app.state();
        let session: tauri::State<'_, SessionModeState> = app.state();
        let adapters_now = adapters.list.lock().unwrap().clone();
        (settings.get(), adapters_now, session.get())
    };
    match gate_web_execution(&consent, mode, &settings_now, &adapters_now, None) {
        WebExecutionGate::Submit => {}
        WebExecutionGate::ConsentRequired => {
            finish_web(
                &app,
                &slot,
                &request_id,
                "error",
                json!({ "message": "authoring precondition failed: no new-chat result" }),
                &webview_state,
            );
            return;
        }
        WebExecutionGate::Invalidated { reason, error } => {
            finish_web(
                &app,
                &slot,
                &request_id,
                "invalidated",
                json!({ "reason": reason, "message": error }),
                &webview_state,
            );
            return;
        }
        WebExecutionGate::Refused(error) => {
            finish_web(
                &app,
                &slot,
                &request_id,
                "error",
                json!({ "message": error }),
                &webview_state,
            );
            return;
        }
    }

    if !slot.is_current(&request_id) {
        // Cancelled between authorization and execution: nothing was sent. The
        // cancel command already revoked the lease and hid the pane, so this
        // path must not touch the shared webview (it may already belong to a
        // newer request).
        return;
    }

    // Busy ownership: this authoring run owns the shared provider webview until
    // it ends, so idle cleanup and a profile switch cannot take it mid-request.
    // The lease is what makes the matching cleanup conditional later.
    webprov::claim_webview(&webview_state, &request_id);

    let attempted_new_chat = consent.snapshot.has_new_chat && !consent.new_chat_failed;
    let mut new_chat_clicked = None;
    if attempted_new_chat {
        // The gate above ran before the page was touched. A cancel or takeover
        // that landed since then must not mount the page or click the control,
        // so ownership is rechecked as late as possible before the attempt.
        if !may_attempt_new_chat(&slot, &webview_state, &request_id) {
            return;
        }
        match provider.start_new_chat().await {
            Ok(true) => new_chat_clicked = Some(true),
            Ok(false) => {
                // The adapter declares a control the live page does not have.
                // Nothing has been submitted: return to consent so the user can
                // explicitly allow the current conversation. `release_webview`
                // is the only cleanup here: it hides the pane and clears the
                // busy flag while this request still owns the lease.
                webprov::release_webview(&app, &webview_state, &request_id);
                let now = Instant::now();
                if slot.reenter_consent(&request_id, now) {
                    emit(
                        &app,
                        &request_id,
                        "consent_required",
                        json!({
                            "reason": "new_chat_failed",
                            "requires_acknowledgement": true,
                            "consent_expires_in_ms": CONSENT_TTL.as_millis() as u64,
                        }),
                    );
                    arm_consent_timer(
                        app.clone(),
                        slot.clone(),
                        request_id.clone(),
                        now + CONSENT_TTL,
                    );
                }
                return;
            }
            Err(webprov::ProviderError::NeedsLogin) => {
                finish_web(
                    &app,
                    &slot,
                    &request_id,
                    "login_required",
                    json!({ "message": format!("sign in to {provider_name} in the provider window, then author again") }),
                    &webview_state,
                );
                return;
            }
            Err(error) => {
                finish_web(
                    &app,
                    &slot,
                    &request_id,
                    "error",
                    json!({ "message": format!("provider setup failed: {error}") }),
                    &webview_state,
                );
                return;
            }
        }
    }

    // A cancel between page setup and the gate must stop before submission.
    // The cancel command removes the slot and revokes the lease, so this is the
    // ownership check.
    if !slot.is_current(&request_id) {
        webprov::release_webview(&app, &webview_state, &request_id);
        return;
    }

    // Second gate: page setup can take long enough for the mode or the provider
    // configuration to change. Revalidate before the submit call.
    let (settings_now, adapters_now, mode) = {
        let settings: tauri::State<'_, SettingsStore> = app.state();
        let adapters: tauri::State<'_, AdaptersState> = app.state();
        let session: tauri::State<'_, SessionModeState> = app.state();
        let adapters_now = adapters.list.lock().unwrap().clone();
        (settings.get(), adapters_now, session.get())
    };
    match gate_web_execution(
        &consent,
        mode,
        &settings_now,
        &adapters_now,
        new_chat_clicked,
    ) {
        WebExecutionGate::Submit => {}
        WebExecutionGate::ConsentRequired => {
            webprov::release_webview(&app, &webview_state, &request_id);
            let now = Instant::now();
            if slot.reenter_consent(&request_id, now) {
                emit(
                    &app,
                    &request_id,
                    "consent_required",
                    json!({
                        "reason": "new_chat_failed",
                        "requires_acknowledgement": true,
                        "consent_expires_in_ms": CONSENT_TTL.as_millis() as u64,
                    }),
                );
                arm_consent_timer(
                    app.clone(),
                    slot.clone(),
                    request_id.clone(),
                    now + CONSENT_TTL,
                );
            }
            return;
        }
        WebExecutionGate::Invalidated { reason, error } => {
            finish_web(
                &app,
                &slot,
                &request_id,
                "invalidated",
                json!({ "reason": reason, "message": error }),
                &webview_state,
            );
            return;
        }
        WebExecutionGate::Refused(error) => {
            finish_web(
                &app,
                &slot,
                &request_id,
                "error",
                json!({ "message": error }),
                &webview_state,
            );
            return;
        }
    }

    // Final ownership check: a cancel that landed while the gate ran must not
    // be followed by a submission.
    if !slot.is_current(&request_id) {
        webprov::release_webview(&app, &webview_state, &request_id);
        return;
    }

    // The guard is the submission-start decision `send` takes immediately before
    // the page-side submit RPC. It re-checks Coding mode, the slot's request
    // identity and the webview lease, so nothing asynchronous between here and
    // the click can be submitted under a stale authorization. It is attached
    // before the `submitting` event so a refusal is not announced as a stage
    // that happened.
    provider.submit_guard = Some(submission_guard(
        app.clone(),
        slot.clone(),
        webview_state.clone(),
        request_id.clone(),
    ));
    emit(
        &app,
        &request_id,
        "submitting",
        json!({ "provider": provider_name }),
    );
    // Phase B: this path talks to `WebProvider` directly (it needs the
    // submission guard), so it must pass the outbound policy explicitly — the
    // `Reviewed` argument is what makes that impossible to skip.
    let reviewed = match crate::outbound::authorize(
        crate::outbound::SendKind::UserFollowUp,
        &consent.snapshot.prompt,
    ) {
        Ok(review) => review.text,
        Err(reason) => {
            finish_web(
                &app,
                &slot,
                &request_id,
                "invalidated",
                json!({ "reason": "outbound_policy", "message": reason }),
                &webview_state,
            );
            return;
        }
    };
    if let Err(error) = provider
        .send(&request_id, &request_id, &reviewed, false)
        .await
    {
        if let webprov::ProviderError::NotAuthorized(reason) = &error {
            let reason_code = if reason.contains("requires_coding_mode") {
                "mode_changed"
            } else {
                "submission_refused"
            };
            finish_web(
                &app,
                &slot,
                &request_id,
                "invalidated",
                json!({ "reason": reason_code, "message": reason }),
                &webview_state,
            );
            return;
        }
        let (status, message) = match error {
            webprov::ProviderError::NeedsLogin => (
                "login_required",
                format!("sign in to {provider_name} in the provider window, then author again"),
            ),
            other => (
                "error",
                format!("provider did not accept the prompt: {other}"),
            ),
        };
        finish_web(
            &app,
            &slot,
            &request_id,
            status,
            json!({ "message": message }),
            &webview_state,
        );
        return;
    }

    let confirmed = provider
        .state
        .submission_unconfirmed
        .lock()
        .unwrap()
        .is_none();
    emit(
        &app,
        &request_id,
        "submitted",
        json!({ "provider": provider_name, "confirmed": confirmed }),
    );

    if !slot.mark_awaiting(&request_id) {
        finish_web(
            &app,
            &slot,
            &request_id,
            "cancelled",
            json!({}),
            &webview_state,
        );
        return;
    }

    let remaining = deadline.saturating_duration_since(Instant::now());
    match tokio::time::timeout(remaining, provider.wait_reply(cancel)).await {
        Ok(Ok(reply)) => match parse_authoring_draft(&reply) {
            Ok(draft) => finish_web(
                &app,
                &slot,
                &request_id,
                "done",
                json!({ "draft": draft }),
                &webview_state,
            ),
            Err(error) => finish_web(
                &app,
                &slot,
                &request_id,
                "error",
                json!({ "message": error }),
                &webview_state,
            ),
        },
        Ok(Err(error)) => {
            let message = if error == "stopped" {
                "authoring cancelled".to_string()
            } else {
                format!("provider did not return a draft: {error}")
            };
            finish_web(
                &app,
                &slot,
                &request_id,
                "error",
                json!({ "message": message }),
                &webview_state,
            );
        }
        Err(_) => finish_web(
            &app,
            &slot,
            &request_id,
            "timed_out",
            json!({ "message": "authoring timed out after 600 s; the prompt outcome is unknown and was not resent" }),
            &webview_state,
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn files(entries: &[(&str, &str)]) -> serde_json::Map<String, Value> {
        entries
            .iter()
            .map(|(path, content)| ((*path).to_string(), Value::String((*content).to_string())))
            .collect()
    }

    fn draft(entries: &[(&str, &str)]) -> String {
        json!({ "files": files(entries) }).to_string()
    }

    fn skill_md(name: &str, body: &str) -> String {
        format!("---\nname: {name}\n---\n{body}")
    }

    #[test]
    fn valid_draft_is_accepted() {
        let text = draft(&[
            ("SKILL.md", &skill_md("Review", "Check the diff.")),
            ("notes.txt", "supporting notes"),
        ]);
        let parsed = parse_authoring_draft(&text).expect("valid");
        assert_eq!(parsed.name, "Review");
        assert_eq!(parsed.files.len(), 2);
    }

    #[test]
    fn json_fence_is_accepted() {
        let text = format!(
            "```json\n{}\n```",
            draft(&[("SKILL.md", &skill_md("Review", "x"))])
        );
        assert_eq!(parse_authoring_draft(&text).unwrap().name, "Review");
    }

    #[test]
    fn malformed_json_is_rejected() {
        assert!(parse_authoring_draft("{\"files\":").is_err());
        assert!(parse_authoring_draft("not a draft").is_err());
    }

    #[test]
    fn unknown_fields_are_rejected() {
        let text = json!({
            "files": files(&[("SKILL.md", &skill_md("Review", "x"))]),
            "mode": "agent"
        })
        .to_string();
        assert!(parse_authoring_draft(&text)
            .unwrap_err()
            .contains("unknown field"));
    }

    #[test]
    fn exact_duplicate_keys_are_rejected() {
        let first = serde_json::to_string(&skill_md("A", "one")).unwrap();
        let second = serde_json::to_string(&skill_md("B", "two")).unwrap();
        let text = format!("{{\"files\":{{\"SKILL.md\":{first},\"SKILL.md\":{second}}}}}");
        assert!(parse_authoring_draft(&text)
            .unwrap_err()
            .contains("duplicate"));
    }

    #[test]
    fn tool_fence_is_refused() {
        let text = "```tool\n{\"tool\":\"read_file\"}\n```";
        assert!(parse_authoring_draft(text)
            .unwrap_err()
            .contains("tool call"));
    }

    #[test]
    fn top_level_tool_message_is_refused() {
        let text = "{\"tool\":\"write_file\",\"args\":{\"path\":\"x\"}}";
        assert!(parse_authoring_draft(text)
            .unwrap_err()
            .contains("tool call"));
    }

    #[test]
    fn documentation_mentioning_tools_remains_valid() {
        let body = "A skill may document a tool call like this:\n\
`inline example` and a fenced ```tool example in prose.\n";
        let text = draft(&[("SKILL.md", &skill_md("Docs", body))]);
        let parsed = parse_authoring_draft(&text).expect("documentation is not a protocol reply");
        assert_eq!(parsed.name, "Docs");
    }

    #[test]
    fn oversized_reply_is_rejected_before_parsing() {
        let text = "x".repeat(MAX_REPLY_BYTES + 1);
        assert!(parse_authoring_draft(&text)
            .unwrap_err()
            .contains("too large"));
    }

    #[test]
    fn missing_skill_md_is_rejected() {
        let text = draft(&[("notes.txt", "x")]);
        assert!(parse_authoring_draft(&text)
            .unwrap_err()
            .contains("SKILL.md"));
    }

    #[test]
    fn empty_name_is_rejected() {
        let text = draft(&[("SKILL.md", &skill_md("", "x"))]);
        assert!(parse_authoring_draft(&text).unwrap_err().contains("name"));
    }

    #[test]
    fn case_only_duplicate_paths_are_rejected() {
        let text = draft(&[
            ("SKILL.md", &skill_md("Review", "x")),
            ("Notes.md", "one"),
            ("notes.md", "two"),
        ]);
        assert!(parse_authoring_draft(&text).unwrap_err().contains("case"));
    }

    #[test]
    fn traversal_and_unsupported_files_are_rejected() {
        for path in [
            "../x.md",
            "sub/../../x.md",
            "C:/x.md",
            "con.md",
            "x.exe",
            "x.md:ads",
        ] {
            let text = draft(&[("SKILL.md", &skill_md("Review", "x")), (path, "x")]);
            assert!(
                parse_authoring_draft(&text).is_err(),
                "{path} should be rejected"
            );
        }
    }

    #[test]
    fn description_is_bounded() {
        assert!(validate_description("").is_err());
        assert!(validate_description("  ").is_err());
        assert!(validate_description(&"x".repeat(MAX_DESCRIPTION_BYTES + 1)).is_err());
        assert!(validate_description("a useful skill").is_ok());
    }

    #[test]
    fn task_start_is_refused_while_authoring_is_active() {
        let slot = AuthoringSlot::default();
        let _request = slot.begin("active").unwrap();
        let error = check_task_start(false, &slot).unwrap_err();
        assert!(error.contains("authoring is in progress"), "{error}");
        // The running-task refusal keeps priority over the authoring message.
        assert!(check_task_start(true, &slot)
            .unwrap_err()
            .contains("already running"));
    }

    #[test]
    fn authoring_start_is_refused_while_a_task_is_active() {
        let error = check_authoring_start(true).unwrap_err();
        assert!(error.contains("task is running"), "{error}");
        check_authoring_start(false).expect("idle is allowed");
    }

    #[test]
    fn web_providers_are_rejected_by_rust() {
        assert!(provider_allowed("web:chatgpt").is_err());
        assert!(provider_allowed("manual").is_ok());
        assert!(provider_allowed("ollama").is_ok());
        assert!(provider_allowed("lmstudio").is_ok());
        assert!(provider_allowed("something-else").is_err());
    }

    #[test]
    fn slot_is_single_flight_and_rejects_stale_completion() {
        let slot = AuthoringSlot::default();
        let cancel = slot.begin("one").unwrap();
        assert!(slot.begin("two").is_err());
        assert!(slot.is_active());
        assert_eq!(slot.phase("one"), Some(AuthoringPhase::Preparing));
        assert!(slot.mark_awaiting("one"));
        assert_eq!(slot.phase("one"), Some(AuthoringPhase::AwaitingReply));

        let cancelled = slot.cancel("one").expect("current");
        assert!(
            cancelled.committed,
            "the exchange had already reached the provider, so its cancel is best-effort"
        );
        assert!(!slot.is_active());
        assert!(!slot.finish("one"));
        cancelled.cancel.notify_waiters();
        cancel.notify_waiters();

        // A new request can use the released slot.
        let _second = slot.begin("two").unwrap();
    }
}

#[cfg(test)]
mod consent_tests {
    use super::*;
    use crate::adapters::{Adapter, Selectors};
    use crate::settings::WebProfile;

    fn settings() -> Settings {
        let mut settings = Settings::default();
        settings.providers.web.push(WebProfile {
            id: "p1".into(),
            adapter_id: "chatgpt".into(),
            name: "ChatGPT".into(),
            url: None,
        });
        settings
    }

    fn adapter() -> Adapter {
        Adapter {
            id: "chatgpt".into(),
            name: "ChatGPT".into(),
            url: "https://chatgpt.com/".into(),
            selectors: Selectors {
                new_chat: Some("a[aria-label=\"New chat\"]".into()),
                ..Selectors::default()
            },
            allowed_domain: "chatgpt.com".into(),
            ..Adapter::default()
        }
    }

    fn snapshot() -> WebConsentSnapshot {
        prepare_web_consent(&settings(), &[adapter()], "web:p1", "Review a diff").unwrap()
    }

    fn coding_session() -> SessionModeState {
        let session = SessionModeState::default();
        session.locked(|mode| *mode = SessionMode::Coding);
        session
    }

    #[test]
    fn server_generates_32_lowercase_hex_request_ids() {
        let mut seen = std::collections::BTreeSet::new();
        for _ in 0..128 {
            let id = new_request_id();
            assert_eq!(id.len(), 32, "{id}");
            assert!(id
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)));
            assert!(seen.insert(id));
        }
    }

    #[test]
    fn web_consent_snapshot_binds_the_exact_prompt_and_provider() {
        let started = snapshot();
        assert_eq!(started.profile_id, "p1");
        assert_eq!(started.provider_name, "ChatGPT");
        assert_eq!(started.adapter_id, "chatgpt");
        assert_eq!(started.effective_url, "https://chatgpt.com/");
        assert_eq!(started.allowed_domain, "chatgpt.com");
        assert!(started.has_new_chat);
        assert_eq!(started.prompt, authoring_prompt("Review a diff"));
        assert_eq!(started.adapter_fingerprint, adapter_fingerprint(&adapter()));
    }

    #[test]
    fn prompt_contains_no_workspace_or_tool_data() {
        let started = snapshot();
        let prompt = &started.prompt;
        assert!(prompt.contains("<USER_REQUEST>"));
        assert!(!prompt.contains("C:\\workspace"));
        assert!(!prompt.contains("read_file"));
        assert!(!prompt.contains("write_file"));
        assert!(!prompt.contains("https://chatgpt.com/"));
    }

    #[test]
    fn unavailable_profiles_and_adapters_are_refused() {
        let mut missing_profile = settings();
        missing_profile.providers.web.clear();
        assert!(
            prepare_web_consent(&missing_profile, &[adapter()], "web:p1", "x")
                .unwrap_err()
                .contains("web_provider_unavailable")
        );
        assert!(prepare_web_consent(&settings(), &[], "web:p1", "x")
            .unwrap_err()
            .contains("web_provider_unavailable"));
        assert!(prepare_web_consent(&settings(), &[adapter()], "p1", "x").is_err());
    }

    #[test]
    fn valid_snapshot_still_validates() {
        validate_consent(&snapshot(), &settings(), &[adapter()]).expect("unchanged");
    }

    #[test]
    fn every_bound_field_is_revalidated() {
        let started = snapshot();

        let mut renamed = settings();
        renamed.providers.web[0].name = "Renamed".into();
        assert!(validate_consent(&started, &renamed, &[adapter()])
            .unwrap_err()
            .contains("provider_configuration_changed"));

        let mut url = settings();
        url.providers.web[0].url = Some("https://chatgpt.com/other".into());
        assert!(validate_consent(&started, &url, &[adapter()])
            .unwrap_err()
            .contains("provider_configuration_changed"));

        let mut domain = adapter();
        domain.allowed_domain = "example.com".into();
        assert!(validate_consent(&started, &settings(), &[domain]).is_err());

        let mut auth = adapter();
        auth.auth_domains.push("accounts.google.com".into());
        assert!(validate_consent(&started, &settings(), &[auth]).is_err());

        let mut selector = adapter();
        selector.selectors.input = "#other".into();
        assert!(validate_consent(&started, &settings(), &[selector]).is_err());

        let mut timing = adapter();
        timing.quiet_ms += 1;
        assert!(validate_consent(&started, &settings(), &[timing]).is_err());

        let mut input = adapter();
        input.input.max_chars = Some(10);
        assert!(validate_consent(&started, &settings(), &[input]).is_err());

        let mut no_chat = adapter();
        no_chat.selectors.new_chat = None;
        assert!(validate_consent(&started, &settings(), &[no_chat]).is_err());

        let mut removed = settings();
        removed.providers.web.clear();
        assert!(validate_consent(&started, &removed, &[adapter()]).is_err());
        assert!(validate_consent(&started, &settings(), &[]).is_err());
    }

    #[test]
    fn confirmation_cannot_target_another_profile() {
        let started = snapshot();
        let mut other = settings();
        other.providers.web[0].id = "p2".into();
        other.providers.web[0].name = "Other".into();
        assert!(validate_consent(&started, &other, &[adapter()])
            .unwrap_err()
            .contains("provider_configuration_changed"));
    }

    #[test]
    fn only_web_authoring_requires_coding_mode() {
        assert!(require_coding_mode(SessionMode::Coding).is_ok());
        for mode in [SessionMode::Study, SessionMode::None] {
            assert!(require_coding_mode(mode)
                .unwrap_err()
                .contains("skill_authoring_requires_coding_mode"));
        }
        let slot = AuthoringSlot::default();
        slot.begin("local")
            .expect("local authoring is not mode-gated");
    }

    #[test]
    fn ack_is_required_without_a_new_chat_and_refused_when_unnecessary() {
        let now = Instant::now();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(slot.acknowledge("id").is_err(), "new chat exists");
        slot.finish_consent("id");

        let mut no_chat = adapter();
        no_chat.selectors.new_chat = None;
        let snap = prepare_web_consent(&settings(), &[no_chat], "web:p1", "x").unwrap();
        slot.begin_consent("id2", snap, now, SessionMode::Coding)
            .unwrap();
        assert!(slot.acknowledge("id2").is_ok());
        assert!(slot.consent("id2").unwrap().acknowledged);
        assert!(
            slot.acknowledge("id2").is_ok(),
            "idempotent within one slot"
        );
        assert!(slot.acknowledge("other").is_err());
    }

    #[test]
    fn acknowledgement_clears_on_invalidation_and_reentry() {
        let now = Instant::now();
        let slot = AuthoringSlot::default();
        let mut no_chat = adapter();
        no_chat.selectors.new_chat = None;
        let snap = prepare_web_consent(&settings(), &[no_chat], "web:p1", "x").unwrap();
        slot.begin_consent("id", snap, now, SessionMode::Coding)
            .unwrap();
        slot.acknowledge("id").unwrap();

        assert!(slot.reenter_consent("id", now + CONSENT_TTL));
        let consent = slot.consent("id").unwrap();
        assert!(!consent.acknowledged);
        assert!(consent.new_chat_failed);
        assert!(consent_requires_acknowledgement(&consent));

        assert_eq!(slot.invalidate_consent(), Some("id".into()));
        assert!(!slot.is_active());
        assert!(slot.consent("id").is_none());
        assert!(slot.acknowledge("id").is_err());
    }

    #[test]
    fn consent_expires_lazily_at_exactly_300_seconds() {
        let now = Instant::now();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(slot.expire_if_due(now + Duration::from_secs(299)).is_none());
        assert!(slot.is_active());
        assert_eq!(slot.expire_if_due(now + CONSENT_TTL), Some("id".into()));
        assert!(!slot.is_active());
        assert_eq!(slot.expire_if_due(now + CONSENT_TTL), None, "idempotent");
    }

    #[test]
    fn an_old_timer_cannot_clear_a_newer_consent() {
        let now = Instant::now();
        let slot = AuthoringSlot::default();
        slot.begin_consent("old", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(slot.finish_consent("old").is_some());
        slot.begin_consent("new", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(!slot.expire_at("old", now + CONSENT_TTL));
        assert!(slot.consent("new").is_some());
        assert!(!slot.expire_at("new", now + Duration::from_secs(299)));
        assert!(slot.expire_at("new", now + CONSENT_TTL));
        assert!(!slot.is_active());
    }

    #[test]
    fn running_authoring_is_not_expired_or_invalidated() {
        let now = Instant::now();
        let slot = AuthoringSlot::default();
        slot.begin("local").unwrap();
        assert!(slot
            .expire_if_due(now + Duration::from_secs(99_999))
            .is_none());
        assert!(slot.invalidate_consent().is_none());
        assert!(slot.is_active());
    }

    #[test]
    fn expired_consent_no_longer_blocks_task_start() {
        let now = Instant::now();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(
            check_task_start(false, &slot).is_err(),
            "pending consent blocks"
        );
        slot.expire_if_due(now + CONSENT_TTL);
        check_task_start(false, &slot).expect("expiry releases the slot");
    }

    #[test]
    fn consent_is_single_flight_and_consumed_once() {
        let now = Instant::now();
        let slot = AuthoringSlot::default();
        slot.begin_consent("one", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(slot
            .begin_consent("two", snapshot(), now, SessionMode::Coding)
            .is_err());
        let approved = slot.finish_consent("one").expect("current consent");
        assert_eq!(approved.snapshot.profile_id, "p1");
        assert!(slot.finish_consent("one").is_none(), "not reusable");
        assert!(slot.consent("one").is_none());
    }

    #[test]
    fn non_coding_mode_is_refused_before_storing_a_slot() {
        let slot = AuthoringSlot::default();
        let error = slot
            .begin_consent("id", snapshot(), Instant::now(), SessionMode::Study)
            .unwrap_err();
        assert!(error.contains("skill_authoring_requires_coding_mode"));
        assert!(!slot.is_active());
    }

    #[test]
    fn confirmation_at_299_seconds_is_authorized() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        let outcome = authorize_web_consent(
            &slot,
            &session,
            "id",
            now + Duration::from_secs(299),
            &settings(),
            &[adapter()],
        )
        .unwrap();
        assert!(matches!(outcome, ConsentAuthorization::Approved(_)));
        // The consent is consumed exactly once, but the slot now belongs to the
        // authorized execution so cancel and the single-flight exclusion still
        // work while the provider runs.
        assert_eq!(slot.phase("id"), Some(AuthoringPhase::Preparing));
        assert!(slot.consent("id").is_none(), "no pending consent remains");
        assert!(slot.is_active(), "the execution owns the slot");
    }

    #[test]
    fn confirmation_at_or_after_300_seconds_expires_without_authorizing() {
        for elapsed in [CONSENT_TTL, CONSENT_TTL + Duration::from_secs(1)] {
            let now = Instant::now();
            let session = coding_session();
            let slot = AuthoringSlot::default();
            slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
                .unwrap();
            let outcome = authorize_web_consent(
                &slot,
                &session,
                "id",
                now + elapsed,
                &settings(),
                &[adapter()],
            )
            .unwrap();
            match outcome {
                ConsentAuthorization::Expired(id) => assert_eq!(id, "id"),
                other => panic!("expected expiry, got {other:?}"),
            }
            assert!(!slot.is_active());
        }
    }

    #[test]
    fn expiry_and_confirmation_race_cannot_both_succeed() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();

        // The timer wins: confirmation finds no consent.
        slot.begin_consent("timer", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(slot.expire_at("timer", now + CONSENT_TTL));
        assert!(authorize_web_consent(
            &slot,
            &session,
            "timer",
            now + CONSENT_TTL,
            &settings(),
            &[adapter()],
        )
        .is_err());

        // Confirmation wins: the timer cannot expire it a second time.
        slot.begin_consent("confirm", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(matches!(
            authorize_web_consent(
                &slot,
                &session,
                "confirm",
                now + CONSENT_TTL,
                &settings(),
                &[adapter()],
            )
            .unwrap(),
            ConsentAuthorization::Expired(_)
        ));
        assert!(!slot.expire_at("confirm", now + CONSENT_TTL));
    }

    #[test]
    fn mode_change_first_refuses_confirmation() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        let (applied, invalidated) = apply_session_mode(&slot, &session, SessionMode::Study);
        assert_eq!(applied, SessionMode::Study);
        assert_eq!(invalidated.as_deref(), Some("id"));
        assert!(
            authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()],).is_err()
        );
    }

    #[test]
    fn confirmation_first_then_mode_change_leaves_no_consent() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(matches!(
            authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()],).unwrap(),
            ConsentAuthorization::Approved(_)
        ));
        let (applied, invalidated) = apply_session_mode(&slot, &session, SessionMode::Study);
        assert_eq!(applied, SessionMode::Study);
        assert!(invalidated.is_none());
    }

    #[test]
    fn independent_mode_check_refuses_and_invalidates() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        // A stale write that bypassed apply_session_mode still cannot authorize.
        session.locked(|mode| *mode = SessionMode::Study);
        let outcome =
            authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()]).unwrap();
        match outcome {
            ConsentAuthorization::Invalidated { reason, .. } => {
                assert_eq!(reason, "mode_changed")
            }
            other => panic!("expected invalidation, got {other:?}"),
        }
        assert!(!slot.is_active());
    }

    #[test]
    fn duplicate_confirmation_cannot_consume_twice() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(matches!(
            authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()],).unwrap(),
            ConsentAuthorization::Approved(_)
        ));
        assert!(
            authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()],).is_err()
        );
        assert!(slot.consent("id").is_none());
    }

    #[test]
    fn configuration_change_before_consumption_invalidates() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();

        let mut renamed = settings();
        renamed.providers.web[0].name = "Renamed".into();
        let outcome =
            authorize_web_consent(&slot, &session, "id", now, &renamed, &[adapter()]).unwrap();
        match outcome {
            ConsentAuthorization::Invalidated { reason, .. } => {
                assert_eq!(reason, "provider_configuration_changed")
            }
            other => panic!("expected invalidation, got {other:?}"),
        }
        assert!(
            !slot.is_active(),
            "a changed configuration consumes nothing"
        );
    }

    #[test]
    fn adapter_change_before_consumption_invalidates() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();

        let mut changed = adapter();
        changed.selectors.input = "#other".into();
        let outcome =
            authorize_web_consent(&slot, &session, "id", now, &settings(), &[changed]).unwrap();
        assert!(matches!(
            outcome,
            ConsentAuthorization::Invalidated {
                reason: "provider_configuration_changed",
                ..
            }
        ));
        assert!(!slot.is_active());
    }

    #[test]
    fn missing_acknowledgement_does_not_consume() {
        let now = Instant::now();
        let session = coding_session();
        let mut no_chat = adapter();
        no_chat.selectors.new_chat = None;
        let snap = prepare_web_consent(&settings(), std::slice::from_ref(&no_chat), "web:p1", "x")
            .unwrap();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snap, now, SessionMode::Coding)
            .unwrap();

        let error = authorize_web_consent(
            &slot,
            &session,
            "id",
            now,
            &settings(),
            std::slice::from_ref(&no_chat),
        )
        .unwrap_err();
        assert!(error.contains("acknowledgement_required"));
        assert!(
            slot.consent("id").is_some(),
            "the slot survives a missing acknowledgement"
        );

        slot.acknowledge("id").unwrap();
        assert!(matches!(
            authorize_web_consent(
                &slot,
                &session,
                "id",
                now,
                &settings(),
                std::slice::from_ref(&no_chat),
            )
            .unwrap(),
            ConsentAuthorization::Approved(_)
        ));
    }

    #[test]
    fn inspection_never_returns_an_expired_consent() {
        let now = Instant::now();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(slot
            .consent_at("id", now + Duration::from_secs(299))
            .is_some());
        assert!(slot.consent_at("id", now + CONSENT_TTL).is_none());
        assert!(
            slot.is_active(),
            "inspection does not clear the slot by itself"
        );
    }

    #[test]
    fn mode_change_before_reservation_refuses_the_web_slot() {
        let session = SessionModeState::default();
        session.locked(|mode| *mode = SessionMode::Study);
        let slot = AuthoringSlot::default();
        let error =
            reserve_web_consent(&slot, &session, "id", snapshot(), Instant::now()).unwrap_err();
        assert!(error.contains("skill_authoring_requires_coding_mode"));
        assert!(
            !slot.is_active(),
            "no pending consent may exist outside Coding mode"
        );
    }

    #[test]
    fn reservation_before_mode_change_is_cleared_by_the_transition() {
        let session = SessionModeState::default();
        session.locked(|mode| *mode = SessionMode::Coding);
        let slot = AuthoringSlot::default();
        reserve_web_consent(&slot, &session, "id", snapshot(), Instant::now()).unwrap();
        assert!(slot.consent("id").is_some(), "reserved while Coding");

        let (applied, invalidated) = apply_session_mode(&slot, &session, SessionMode::Study);
        assert_eq!(applied, SessionMode::Study);
        assert_eq!(invalidated.as_deref(), Some("id"));
        assert_eq!(session.get(), SessionMode::Study);
        assert!(
            slot.consent("id").is_none(),
            "a pending consent cannot survive the transition that invalidates it"
        );
        assert!(!slot.is_active());
    }

    #[test]
    fn entering_coding_keeps_a_pending_consent() {
        let session = SessionModeState::default();
        session.locked(|mode| *mode = SessionMode::Coding);
        let slot = AuthoringSlot::default();
        reserve_web_consent(&slot, &session, "id", snapshot(), Instant::now()).unwrap();

        let (applied, invalidated) = apply_session_mode(&slot, &session, SessionMode::Coding);
        assert_eq!(applied, SessionMode::Coding);
        assert!(invalidated.is_none());
        assert!(
            slot.consent("id").is_some(),
            "staying in Coding must not clear the consent"
        );
    }

    #[test]
    fn mode_change_leaves_a_running_local_authoring_slot_alone() {
        let session = SessionModeState::default();
        session.locked(|mode| *mode = SessionMode::Coding);
        let slot = AuthoringSlot::default();
        slot.begin("local").unwrap();

        let (_, invalidated) = apply_session_mode(&slot, &session, SessionMode::Study);
        assert!(invalidated.is_none());
        assert!(
            slot.is_current("local"),
            "a running local/manual exchange is not a pending consent"
        );
    }

    #[test]
    fn local_manual_providers_remain_available_in_every_mode() {
        for mode in [SessionMode::None, SessionMode::Coding, SessionMode::Study] {
            let session = SessionModeState::default();
            session.locked(|current| *current = mode);
            for provider in ["manual", "ollama", "lmstudio"] {
                provider_allowed(provider)
                    .unwrap_or_else(|error| panic!("{provider} in {mode:?}: {error}"));
                let slot = AuthoringSlot::default();
                slot.begin(provider)
                    .unwrap_or_else(|error| panic!("{provider} in {mode:?}: {error}"));
            }
            assert_eq!(session.get(), mode);
        }
    }

    #[test]
    fn approval_hands_the_slot_to_execution_without_a_second_authorization() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(matches!(
            authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()]).unwrap(),
            ConsentAuthorization::Approved(_)
        ));
        assert_eq!(slot.phase("id"), Some(AuthoringPhase::Preparing));
        assert!(slot.cancel_signal("id").is_some());
        assert!(
            authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()]).is_err(),
            "an authorized request cannot be authorized again"
        );
        assert_eq!(slot.phase("id"), Some(AuthoringPhase::Preparing));
    }

    #[test]
    fn execution_gate_allows_only_a_current_coding_unchanged_request() {
        let now = Instant::now();
        let consent = {
            let slot = AuthoringSlot::default();
            slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
                .unwrap();
            slot.consent("id").unwrap()
        };
        assert_eq!(
            gate_web_execution(
                &consent,
                SessionMode::Coding,
                &settings(),
                &[adapter()],
                None,
            ),
            WebExecutionGate::Submit
        );
        assert!(matches!(
            gate_web_execution(
                &consent,
                SessionMode::Study,
                &settings(),
                &[adapter()],
                None,
            ),
            WebExecutionGate::Invalidated {
                reason: "mode_changed",
                ..
            }
        ));

        let mut renamed = settings();
        renamed.providers.web[0].name = "Renamed".into();
        assert!(matches!(
            gate_web_execution(&consent, SessionMode::Coding, &renamed, &[adapter()], None),
            WebExecutionGate::Invalidated {
                reason: "provider_configuration_changed",
                ..
            }
        ));

        let mut changed = adapter();
        changed.selectors.send_button = "#elsewhere".into();
        assert!(matches!(
            gate_web_execution(&consent, SessionMode::Coding, &settings(), &[changed], None),
            WebExecutionGate::Invalidated {
                reason: "provider_configuration_changed",
                ..
            }
        ));
    }

    #[test]
    fn missing_new_chat_control_requires_consent_instead_of_submitting() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        let consent =
            match authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()])
                .unwrap()
            {
                ConsentAuthorization::Approved(consent) => consent,
                other => panic!("expected approval, got {other:?}"),
            };
        assert_eq!(
            gate_web_execution(
                &consent,
                SessionMode::Coding,
                &settings(),
                &[adapter()],
                Some(false),
            ),
            WebExecutionGate::ConsentRequired
        );
        assert_eq!(
            gate_web_execution(
                &consent,
                SessionMode::Coding,
                &settings(),
                &[adapter()],
                Some(true),
            ),
            WebExecutionGate::Submit
        );
    }

    #[test]
    fn failed_new_chat_returns_to_consent_with_a_fresh_window_and_prompt() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        let approved =
            match authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()])
                .unwrap()
            {
                ConsentAuthorization::Approved(consent) => consent,
                other => panic!("expected approval, got {other:?}"),
            };

        let reentered_at = now + Duration::from_secs(20);
        assert!(slot.reenter_consent("id", reentered_at));
        assert_eq!(slot.phase("id"), Some(AuthoringPhase::AwaitingConsent));
        let consent = slot.consent("id").expect("pending again");
        assert!(consent.new_chat_failed);
        assert!(!consent.acknowledged);
        assert_eq!(consent.deadline, reentered_at + CONSENT_TTL);
        assert_eq!(
            consent.snapshot.prompt, approved.snapshot.prompt,
            "returning to consent must not change the approved prompt"
        );
        assert_eq!(
            gate_web_execution(
                &consent,
                SessionMode::Coding,
                &settings(),
                &[adapter()],
                None,
            ),
            WebExecutionGate::Refused(
                "acknowledgement_required: confirm that the prompt will use the provider's current conversation"
                    .into()
            )
        );
        let error = authorize_web_consent(
            &slot,
            &session,
            "id",
            reentered_at,
            &settings(),
            &[adapter()],
        )
        .unwrap_err();
        assert!(error.contains("acknowledgement_required"));

        slot.acknowledge("id").unwrap();
        let consent = slot.consent("id").unwrap();
        assert_eq!(
            gate_web_execution(
                &consent,
                SessionMode::Coding,
                &settings(),
                &[adapter()],
                None,
            ),
            WebExecutionGate::Submit
        );
        assert!(matches!(
            authorize_web_consent(
                &slot,
                &session,
                "id",
                reentered_at,
                &settings(),
                &[adapter()]
            )
            .unwrap(),
            ConsentAuthorization::Approved(_)
        ));
    }

    #[test]
    fn current_conversation_gate_requires_the_one_shot_acknowledgement() {
        let mut no_chat = adapter();
        no_chat.selectors.new_chat = None;
        let snap = prepare_web_consent(&settings(), std::slice::from_ref(&no_chat), "web:p1", "x")
            .unwrap();
        assert!(!snap.has_new_chat);
        let mut consent = ConsentState {
            snapshot: snap,
            deadline: Instant::now() + CONSENT_TTL,
            acknowledged: false,
            new_chat_failed: false,
        };
        assert!(matches!(
            gate_web_execution(
                &consent,
                SessionMode::Coding,
                &settings(),
                std::slice::from_ref(&no_chat),
                None,
            ),
            WebExecutionGate::Refused(_)
        ));
        consent.acknowledged = true;
        assert_eq!(
            gate_web_execution(
                &consent,
                SessionMode::Coding,
                &settings(),
                std::slice::from_ref(&no_chat),
                None,
            ),
            WebExecutionGate::Submit
        );
    }

    #[test]
    fn mode_change_does_not_discard_an_authorized_execution() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        let consent =
            match authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()])
                .unwrap()
            {
                ConsentAuthorization::Approved(consent) => consent,
                other => panic!("expected approval, got {other:?}"),
            };
        let (_, invalidated) = apply_session_mode(&slot, &session, SessionMode::Study);
        assert!(invalidated.is_none());
        assert!(
            slot.is_current("id"),
            "an authorized execution keeps ownership; the gate refuses a new submission"
        );
        assert!(matches!(
            gate_web_execution(&consent, session.get(), &settings(), &[adapter()], None),
            WebExecutionGate::Invalidated {
                reason: "mode_changed",
                ..
            }
        ));
    }

    #[test]
    fn cancelled_execution_cannot_publish_a_late_result() {
        let now = Instant::now();
        let session = coding_session();
        let slot = AuthoringSlot::default();
        slot.begin_consent("id", snapshot(), now, SessionMode::Coding)
            .unwrap();
        assert!(matches!(
            authorize_web_consent(&slot, &session, "id", now, &settings(), &[adapter()]).unwrap(),
            ConsentAuthorization::Approved(_)
        ));
        assert!(slot.cancel("id").is_some());
        assert!(
            !slot.finish("id"),
            "the runner's terminal publish must be refused after a cancel"
        );
        assert!(!slot.is_active());
    }

    #[test]
    fn the_execution_deadline_is_six_hundred_seconds() {
        assert_eq!(EXECUTION_TIMEOUT, Duration::from_secs(600));
        assert!(EXECUTION_TIMEOUT > CONSENT_TTL);
    }

    /// Approve one web consent and hand the slot to execution, without claiming
    /// the webview: the caller decides when execution owns the window.
    fn approve(slot: &AuthoringSlot, session: &SessionModeState, request_id: &str) {
        session.locked(|mode| *mode = SessionMode::Coding);
        slot.begin_consent(request_id, snapshot(), Instant::now(), SessionMode::Coding)
            .unwrap();
        let outcome = authorize_web_consent(
            slot,
            session,
            request_id,
            Instant::now(),
            &settings(),
            &[adapter()],
        )
        .unwrap();
        assert!(matches!(outcome, ConsentAuthorization::Approved(_)));
    }

    /// The ownership decision `webprov::release_webview` makes, minus its Tauri
    /// side effects (a unit test has no app handle).
    fn release_ownership(webview: &WebviewState, request_id: &str) -> bool {
        webview.authoring_lease.revoke_if(request_id, || {
            *webview.task_active.lock().unwrap() = false;
        })
    }

    #[test]
    fn a_cancelled_runner_cannot_clean_up_a_newer_execution() {
        let slot = AuthoringSlot::default();
        let session = coding_session();
        let webview = WebviewState::default();
        approve(&slot, &session, "a");
        webprov::claim_webview(&webview, "a");
        assert!(*webview.task_active.lock().unwrap());

        // The cancel command removes the slot and revokes the lease.
        let cancelled = slot.cancel("a").expect("a is current");
        assert!(!cancelled.committed);
        assert!(release_ownership(&webview, "a"));

        // A newer request takes the window.
        slot.begin_consent("b", snapshot(), Instant::now(), SessionMode::Coding)
            .unwrap();
        webprov::claim_webview(&webview, "b");

        // A's runner finally reaches its terminal cleanup.
        assert!(
            !release_ownership(&webview, "a"),
            "a no longer owns the window"
        );
        assert!(
            *webview.task_active.lock().unwrap(),
            "a's cleanup must not clear b's busy flag"
        );
        assert!(webview.authoring_lease.is_owned_by("b"));
    }

    #[test]
    fn an_old_timeout_cannot_clear_a_newer_execution() {
        let webview = WebviewState::default();
        webprov::claim_webview(&webview, "old");
        webprov::claim_webview(&webview, "new");
        assert!(!release_ownership(&webview, "old"));
        assert!(*webview.task_active.lock().unwrap());
        assert!(webview.authoring_lease.is_owned_by("new"));
    }

    #[test]
    fn a_runner_cleans_up_the_window_it_still_owns() {
        let webview = WebviewState::default();
        webprov::claim_webview(&webview, "a");
        assert!(release_ownership(&webview, "a"));
        assert!(!*webview.task_active.lock().unwrap());
        assert!(
            !release_ownership(&webview, "a"),
            "cleanup is idempotent and releases the lease once"
        );
    }

    #[test]
    fn submission_start_commits_once_and_only_for_the_owner() {
        let slot = AuthoringSlot::default();
        let session = coding_session();
        let webview = WebviewState::default();
        approve(&slot, &session, "a");

        let error = begin_submission(&slot, &session, &webview, "a").unwrap_err();
        assert!(error.contains("no longer owns the provider window"));
        assert_eq!(slot.phase("a"), Some(AuthoringPhase::Preparing));

        webprov::claim_webview(&webview, "a");
        begin_submission(&slot, &session, &webview, "a").expect("committed in Coding");
        assert_eq!(slot.phase("a"), Some(AuthoringPhase::Submitting));

        let error = begin_submission(&slot, &session, &webview, "a").unwrap_err();
        assert!(
            error.contains("already started submitting"),
            "a duplicate submission-start cannot produce a second send: {error}"
        );
    }

    #[test]
    fn submission_start_refuses_after_the_mode_left_coding() {
        let slot = AuthoringSlot::default();
        let session = coding_session();
        let webview = WebviewState::default();
        approve(&slot, &session, "a");
        webprov::claim_webview(&webview, "a");

        let (applied, invalidated) = apply_session_mode(&slot, &session, SessionMode::Study);
        assert_eq!(applied, SessionMode::Study);
        assert!(
            invalidated.is_none(),
            "an authorized run is not a pending consent"
        );

        let error = begin_submission(&slot, &session, &webview, "a").unwrap_err();
        assert!(error.contains("requires_coding_mode"), "{error}");
        assert_eq!(
            slot.phase("a"),
            Some(AuthoringPhase::Preparing),
            "a refused submission-start must not commit"
        );
    }

    #[test]
    fn cancellation_before_submission_start_refuses_it() {
        let slot = AuthoringSlot::default();
        let session = coding_session();
        let webview = WebviewState::default();
        approve(&slot, &session, "a");
        webprov::claim_webview(&webview, "a");

        let cancelled = slot.cancel("a").expect("current");
        assert!(!cancelled.committed);

        let error = begin_submission(&slot, &session, &webview, "a").unwrap_err();
        assert!(error.contains("no longer active"), "{error}");
    }

    #[test]
    fn cancellation_after_submission_start_is_best_effort() {
        let slot = AuthoringSlot::default();
        let session = coding_session();
        let webview = WebviewState::default();
        approve(&slot, &session, "a");
        webprov::claim_webview(&webview, "a");
        begin_submission(&slot, &session, &webview, "a").expect("committed");

        let cancelled = slot.cancel("a").expect("current");
        assert!(
            cancelled.committed,
            "a cancel after submission-start must be reported as possibly transmitted"
        );
    }

    #[test]
    fn a_superseded_request_cannot_submit() {
        let slot = AuthoringSlot::default();
        let session = coding_session();
        let webview = WebviewState::default();
        approve(&slot, &session, "a");
        webprov::claim_webview(&webview, "a");

        slot.cancel("a");
        slot.begin_consent("b", snapshot(), Instant::now(), SessionMode::Coding)
            .unwrap();
        webprov::claim_webview(&webview, "b");

        let error = begin_submission(&slot, &session, &webview, "a").unwrap_err();
        assert!(
            error.contains("no longer active") || error.contains("no longer owns"),
            "{error}"
        );
        assert!(*webview.task_active.lock().unwrap());
    }

    #[test]
    fn a_current_owner_may_attempt_a_new_chat() {
        let slot = AuthoringSlot::default();
        let session = coding_session();
        let webview = WebviewState::default();
        approve(&slot, &session, "a");
        assert!(
            !may_attempt_new_chat(&slot, &webview, "a"),
            "the attempt needs the webview lease, not just the slot"
        );
        webprov::claim_webview(&webview, "a");
        assert!(may_attempt_new_chat(&slot, &webview, "a"));
    }

    #[test]
    fn a_cancelled_request_cannot_attempt_a_new_chat() {
        let slot = AuthoringSlot::default();
        let session = coding_session();
        let webview = WebviewState::default();
        approve(&slot, &session, "a");
        webprov::claim_webview(&webview, "a");
        assert!(may_attempt_new_chat(&slot, &webview, "a"));

        // The cancel command removes the slot and revokes the lease.
        slot.cancel("a").expect("a is current");
        release_ownership(&webview, "a");

        assert!(
            !may_attempt_new_chat(&slot, &webview, "a"),
            "a cancelled request must not mount the page or click the new-chat control"
        );
    }

    #[test]
    fn a_request_that_lost_the_window_cannot_attempt_a_new_chat() {
        let slot = AuthoringSlot::default();
        let session = coding_session();
        let webview = WebviewState::default();
        approve(&slot, &session, "a");
        webprov::claim_webview(&webview, "a");
        webprov::claim_webview(&webview, "b");
        assert!(
            !may_attempt_new_chat(&slot, &webview, "a"),
            "a stale request must not touch the page a newer request owns"
        );
        assert!(webview.authoring_lease.is_owned_by("b"));
    }
}
