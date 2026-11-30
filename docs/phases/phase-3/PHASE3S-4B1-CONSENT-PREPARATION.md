# Phase 3S-4b-1 — Consent Preparation and Authorization Seam

**Status:** implemented 2026-11-19; post-review concurrency correction applied
2026-11-20; post-acceptance hardening applied 2026-11-20. **Accepted and
closed 2026-11-20.** 3S-4b-1 only.
**Scope:** server-issued request IDs, web consent preparation, provider snapshot,
confirmation comparison, one-shot acknowledgement, 300 s expiry, Coding-only
web authoring, and the authorization-only `confirm` seam. No web transmission.

## Acceptance

3S-4b-1 was accepted and closed on 2026-11-20 after review of the implementation
report and the concurrency correction. The reviewer confirmed that the shared
critical section places the Coding check + consent reservation and the mode
transition + invalidation in the correct order, that confirmation still checks
the current mode independently, that local/manual authoring remains available
in every mode, and that `SessionMode` remains a frontend-callable coordination
signal rather than an unforgeable capability. Acceptance was based on the
implementation and test report plus the source-shape ACL test; the reviewer did
not independently execute the suite or inspect the full repository diff. The
pre-existing formatting differences in `ui.rs` were left untouched and are not
acceptance blockers. 3S-4b-2 remains unauthorized.

## Approved decisions

1. **1A — authorization-only confirm.** `ui_skill_author_confirm` validates the
   pending consent, consumes it atomically, emits `authorized`, and returns
   `{status:"authorized", transmitted:false, provider, prompt}`. It constructs
   no `WebProvider`, mounts no webview, performs no network request, creates no
   Chat request or agent task, and leaves no reusable token. 3S-4b-2 replaces
   this terminal receipt with the silent authoring run.
2. **2A — mode policy.** Web skill authoring requires Rust
   `SessionMode::Coding`. Manual, Ollama and LM Studio authoring remain
   available in `None`, `Study` and `Coding`. Persisted `last_mode` never seeds
   the runtime mode. Leaving Coding invalidates a pending web consent, but does
   not cancel an already-running local/manual exchange.

## Request identity

`ui_skill_author_start` no longer accepts a request ID. Rust issues
`Uuid::new_v4().simple()` — 32 lowercase hexadecimal characters — and returns
it. `acknowledge`, `confirm`, `cancel` and `reply` accept only the current ID.
Unknown, reused, expired and terminal IDs are refused. `cancel` remains an
idempotent no-op because dialog teardown must not fail and cancellation cannot
transmit. A cleared slot has no tombstone registry; a stale ID is simply
unknown.

The frontend migration buffers `skill-authoring` events that arrive before the
start promise resolves, matches them against the server-issued ID, and replays
each matching frame once. Buffered frames are cleared on start failure, cancel
and dialog reset.

## Consent snapshot

`skill_author::prepare_web_consent` is a pure function over `&Settings`,
`&[Adapter]`, a provider ID, a description and a clock-free input set. It has no
`AppHandle`, webview, relay, provider or state parameter, so the web start
branch has no capability to transmit.

The snapshot stores:

- profile ID and provider name;
- adapter ID and name;
- effective URL (profile override or adapter URL);
- allowed domain and authentication domains;
- adapter fingerprint;
- whether the adapter declares a new-chat selector;
- the exact `authoring_prompt(description)` string;
- the original description.

`validate_consent` re-reads the current settings and adapters and compares
every field. The fingerprint is FNV-1a 64 over `serde_json::to_vec(&adapter)`;
`Adapter` has no map fields, so field declaration order and `Vec` order make the
bytes deterministic. It is a change detector, not a cryptographic signature.
The declared new-chat selector is not called “verified”: verification belongs to
3S-4b-2.

## Lifecycle

`AuthoringPhase::AwaitingConsent` is added. One `AuthoringSlot` entry exists
from start to a terminal outcome.

- Web start stores the snapshot, prompt and deadline; it does not build a
  provider.
- Local/manual start keeps the 3S-4a `Preparing` path.
- `acknowledge` is required only when no new-chat selector exists or a
  new-chat attempt failed; it is slot-bound, memory-only and cleared with the
  slot.
- `confirm` refuses a changed configuration, a non-Coding mode, a missing
  acknowledgement, an expired/unknown ID, or a consent consumed concurrently by
  cancel.
- Expiry is 300 s, checked lazily by every authoring command and by task
  start/continue, plus one timer per consent guarded by the exact request ID.
  Expiry clears the slot, emits `expired`, transmits nothing and releases task
  start.
- `Preparing`/`AwaitingReply` are not expired or invalidated by mode changes.
- `reenter_consent` implements the 3S-4b-2 `new_chat_failed` hook: it clears
  the acknowledgement, sets `new_chat_failed`, refreshes the 300 s window and
  sends nothing.

All slot methods are synchronous and never hold the mutex across `.await`.
`start` holds the active-task lock only for the atomic check/reserve step.

## Post-review concurrency correction (2026-11-20)

**Reported issue.** A web consent could be reserved under a stale `Coding`
reading:

1. `ui_skill_author_start` read the mode as `Coding` for `begin_consent`'s
   argument.
2. `ui_mode_session_set` stored `Study` and called `invalidate_consent` while
   the slot was still empty, so invalidation found nothing.
3. `ui_skill_author_start` then acquired the slot and inserted the consent.

Confirmation still refused it because it re-reads the mode, but it violated the
invalidation invariant and blocked task start until expiry.

**Fix.** The mode check and the consent insertion are now one critical section,
and the mode transition and consent invalidation are one critical section, over
the same session-mode lock:

- `SessionModeState::locked` runs a closure under the mode mutex.
- `skill_author::reserve_web_consent` holds that lock across
  `require_coding_mode` and `AuthoringSlot::begin_consent`.
- `skill_author::apply_session_mode` holds it across the mode write and
  `AuthoringSlot::invalidate_consent`, returning the invalidated request ID so
  the event is emitted after both locks are released.
- `ui_skill_author_start` uses the reservation helper; `ui_mode_session_set`
  uses the transition helper.

A transition now lands either entirely before the reservation (which then reads
`Study` and refuses) or entirely after it (which invalidates the consent). No
pending consent can exist outside `Coding`.

Lock order is `active-task -> session-mode -> authoring-slot`. Nothing acquires
the active-task lock while holding the mode or slot lock, so the new nesting
cannot deadlock. Both critical sections are synchronous and hold no guard across
`.await`. Confirmation still re-reads the current mode independently; a
concurrent transition either clears the consent or loses the atomic consume, so
no reusable consent survives it.

Local/manual authoring is unchanged and remains available in `None`, `Study`
and `Coding`; the transition helper only invalidates an
`AwaitingConsent` web slot and leaves a running `Preparing`/`AwaitingReply`
exchange alone.

## Post-acceptance hardening (2026-11-20)

The independent source audit found three residual ordering gaps in the
authorization seam. This hardening closes all three. The architecture, the
300 s TTL, the authorization-only receipt and `transmitted:false` are
unchanged, and no transmission capability was added.

**1. Mode check and consent consumption are one decision.**
`ui_skill_author_confirm` acquires the session-mode lock first and calls
`skill_author::authorize_web_consent_locked`, which runs inside that lock and
calls `AuthoringSlot::authorize_with`. That method holds the authoring-slot lock
while the configuration and acknowledgement checks run, checks
`deadline <= now`, and consumes the exact consent it checked. A concurrent
`apply_session_mode` therefore either runs before the check (which refuses in
`Study`) or after the consume (and finds an empty slot). `confirm` no longer
calls `session.get()` or `finish_consent` separately. `authorize_web_consent`
remains as the wrapper that acquires the mode lock itself for callers that do
not hold it (unit tests).

**2. Configuration validation and consumption are atomic.**
`ui_skill_author_confirm` calls the new `SettingsStore::with_locked` and keeps
the adapter-list lock for the whole authorization. `validate_consent` therefore
reads the configuration that remains in force until the consent is consumed. A
change can only land before the critical section (and invalidates the consent)
or after it (and applies to a later request). No settings refactor was needed,
and confirmation still returns no reusable token.

**3. Deadline enforcement is inside the slot operation.**
`authorize_with` rejects `deadline <= now` with
`ConsentAuthorization::Expired`, clears the slot exactly once, and the command
emits one `expired` event after releasing the locks. `consent`/`consent_at`
never return an expired consent. The timer and confirmation therefore race for
the same slot: only one can consume it, and only one terminal event is emitted.

Confirmation lock order is literally
`mode -> settings -> adapters -> authoring-slot`: the command takes the mode
lock, then `with_locked`, then the adapter list. No path acquires these in
reverse; nothing reads settings while holding the mode lock, and
`ui_skill_author_start` still takes `active -> mode -> slot` after releasing
the settings/adapters it only clones.
All guards are released before events are emitted, and no guard crosses an
`.await` (`ui_skill_author_confirm` is synchronous).

Verification: focused consent **32 passed / 0 failed**; `session_mode`
**5 / 5**; ACL **4 / 4**; full sanctioned Rust **503 passed / 0 failed**,
exit 0; UI **430 / 430**, exit 0; `tsc --noEmit` and Vite build exit 0. The
first full Rust run after the change reported one `agent_loop_e2e` failure
(31/32); the target reran 32/32 and a full rerun passed 503/0. The failing
test's name was not captured in the filtered first-run output, so it is
recorded as an unresolved intermittent unrelated to the authoring files rather
than claimed as fixed.

The 3S-4b-2 invariant is unchanged and now explicit: confirmation is an
authorization receipt, not a reusable token. Immediately before the first
possible submission, 3S-4b-2 must revalidate the profile identity, adapter
identity, effective URL, allowed/auth domains, adapter selectors and relevant
configuration, exact approved prompt, current session mode, request identity
and consent state, and refuse if any changed. It must not rely solely on the
earlier confirmation snapshot.

## Commands and permissions

- `ui_skill_author_start(description, providerId)` returns the server ID and
  either `started` or `awaiting_consent`.
- `ui_skill_author_acknowledge(requestId)`.
- `ui_skill_author_confirm(requestId)`.
- `ui_skill_author_cancel(requestId)`.
- `ui_skill_author_reply(requestId, text)`.

All are registered in `lib.rs` and granted through `allow-app-commands`.
`ui_mode_session_set` now also invalidates a pending consent when the applied
mode is not Coding.

## Tests

Focused Rust (`cargo test --lib consent_tests`): **32 passed / 0 failed**
(16 original + 5 ordering + 11 hardening tests).
Focused `cargo test --lib session_mode`: **5 passed / 0 failed**.
ACL (`cargo test --test ui_command_acl`): **4 passed / 0 failed** (the new
test pins the shared critical section and the atomic confirmation path).
Full sanctioned Rust runner: **503 passed / 0 failed** (lib 424 plus integration
targets).
Dialog suite (`node --test ui/tests/skill-author-jsdom.test.js`): **7 passed /
0 failed**, including early-event buffering and failed-start cleanup.
Full UI suite: **430 passed / 0 failed**.
`tsc --noEmit`: exit 0. Vite production build: exit 0.

Tests cover ID format/uniqueness, unavailable profiles/adapters, every
snapshotted field, provider switching, all three session modes, acknowledgement
rules, invalidation, lazy expiry at 299/300 s, stale timers, single-flight,
consent non-reuse, task-start release, prompt equality and the absence of
workspace/tool data in the prompt. The corrections add both operation
orderings: transition-before-reservation is refused and
reservation-before-transition is invalidated, plus entering/staying in `Coding`
keeps a consent, a running local/manual exchange survives a transition, and all
three local/manual providers remain available in all three modes. The hardening
tests additionally cover confirmation at 299/300/301 s, a timer/confirmation
race at the deadline, duplicate confirmation, a stale mode write that bypassed
the transition helper, settings and adapter changes detected before
consumption, a missing acknowledgement that does not consume, and inspection
that never returns an expired consent.

## Browser research versus automation

This checkpoint does not add browser functionality. The architecture
distinction recorded for later work is:

- **Research:** search, read, retrieve references, display images and
  educational material. It may use a browser surface in Study mode.
- **Automation:** click, type, submit, navigate authenticated workflows and act
  on external sites on the user's behalf. It remains Coding-only.

They share browser infrastructure but must not share one permission. No
skill-category classification or browser permission system is implemented
here; that belongs to a later checkpoint.

## Limitations

- No web transmission exists in 3S-4b-1. The no-transmission guarantee is
  structural (no capability in `prepare_web_consent`, no provider builder in the
  web start branch, no provider in confirm) and will be exercised natively in
  3S-4b-4. Unit tests do not prove the absence of network syscalls.
- The new-chat selector is declared, not verified.
- `new_chat_failed` has no production caller until 3S-4b-2.
- No consent UI, provider picker, prompt preview or acknowledgement checkbox.
  The dialog still ignores `expired`/`invalidated` events; 3S-4b-3 must handle
  them.
- `SessionMode` is a runtime coordination signal, not proof of user intent or
  an unforgeable capability; `ui_mode_session_set` is frontend-callable. The
  corrections guarantee ordering and invalidation consistency, not renderer
  trust.
- Confirmation remains an authorization receipt with no transmission. 3S-4b-2
  must revalidate the exact provider configuration, prompt, mode and request
  immediately before the first possible submission.
- `reenter_consent` refreshes the 300 s deadline but does not re-arm a timer;
  3S-4b-2 must handle that when wiring `new_chat_failed`.
- Local/manual authoring is deliberately available in every mode (decision 2A).

## Deferred to 3S-4b-2

Silent `WebProvider::new_authoring`, request-registry suppression, webview busy
ownership, READY-probe/close/clear guards, login and challenge mapping, the
single 600 s deadline starting at confirm, unconfirmed-submission handling, the
actual transmission behind the confirm seam, and the `new_chat_failed` return
path.

## 3S-4b-2 update (2026-11-20)

All deferred items above are now implemented in 3S-4b-2 (design note in
`PHASE3S-4B-WEB-AUTHORING-DESIGN.md`). The 3S-4b-1 authorization contract is
unchanged in its ordering and one-shot property, but its receipt is superseded:
`ui_skill_author_confirm` now returns `status: started` (no `transmitted:false`
field) and spawns the gated web execution. Approval transitions the slot to
`Preparing` rather than emptying it, so a second confirm is refused while
cancel and the task exclusion still work. The `new_chat_failed` path re-arms
the 300 s consent timer. Local/manual authoring is unchanged.
