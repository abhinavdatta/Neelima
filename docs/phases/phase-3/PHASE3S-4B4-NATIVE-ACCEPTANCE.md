# Phase 3S-4b-4 — Controlled Real-Page and Native Integration Acceptance

**Status:** PASS WITH OBSERVATIONS (2026-11-21)
**Phase:** 3S-4b-4 — verification only; no feature or source change
**Prerequisites:** 3S-4b-1, 3S-4b-2 and the A+B micro-cleanup accepted; 3S-4b-3 review closed with observations.
**Evidence:** `.tmp/3s4b4/` (`evidence.json`, `runtime-reports.ndjson`, `server-requests.ndjson`, `REPORT.md`, suite logs)
**Next phase:** 3S-4b-5 — closed 2026-11-22 (follow-up in §10); no further phase authorized

## 1. What this phase covered

The earlier authoring phases were verified with unit tests, mocked commands and
source-shape assertions. 3S-4b-4 exercises the real Tauri command path against a
real WebView2 provider page and records what the page actually received. It does
not redesign the dialog, change consent or execution semantics, or add a browser
permission system.

The acceptance used the isolated identifier `com.neelima.3s4b4acceptance`
(`.tmp/3s4b4/tauri.conf.json`) with its own profile, settings, adapters, skills
root and a disposable workspace. `accept.js` refuses to run unless that
workspace is active, so a shipping-identifier build cannot be mistaken for the
acceptance build. The shipping profile was not mounted.

## 2. Controlled fixture

`fixture.html` + `server.js` serve eight deterministic scenarios over HTTPS at
`https://localhost/?scenario=<name>` with a self-signed certificate whose SAN is
`localhost`. The test-only browser flags `--ignore-certificate-errors` and a
host-resolver rule affect certificate trust and name resolution, not the app's
validation. The adapter/profile used by the run declares
`allowed_domain: "localhost"`, `auth_domains: []`, a real adapter fingerprint
and selectors, and goes through the same `start`/`confirm` snapshot and
`gate_web_execution` path as any configured provider. No allow-list, origin,
ACL or navigation rule was bypassed.

The page reports `boot`, `new_chat`, `submission`, `partial_push`,
`login_push`, `stale_injected` and `assistant_reply` events to the fixture
server. That record is the proof of what the page actually did, because WebView2
does not expose the provider child webview as a CDP target. Prompts in the
evidence are the fixed authoring prompt plus the typed fixture description; no
credentials, cookies or production provider state appear.

## 3. Scenarios and results

All 15 scenarios ran in one app launch; 15 passed, 0 failed, and every step
closed the provider pane successfully (0 cleanup errors).

| # | Scenario | Page submissions | Observed result |
|---|---|---|---|
| 1 | Exact prompt, one consent, one submission | 1 | `start` returned `awaiting_consent` with a 998-byte prompt and a 300 s window; `confirm` returned `started`; a second `confirm` was refused `unknown_or_expired_authoring_request`; the page received exactly the approved prompt once; one terminal `done` with `Fixture Skill`; request log 0→0 |
| 2 | Consent rejected | 0 | `cancelled{committed:false}`; a later confirm was refused; no page click |
| 3 | Mode changed to Study after consent | 0 | `invalidated{reason:"mode_changed"}`; confirm refused `skill_authoring_requires_coding_mode`; no page click |
| 4 | Adapter changed after consent | 0 | confirm refused `provider_configuration_changed`; no page click |
| 5 | Login required | 0 | `login_required` terminal; explicit `ui_providers_login` handoff; after 2 s still 0 submissions and 0 new-chat clicks |
| 6 | Cancel before submission | 0 | `cancelled{committed:false}`; no page click |
| 7 | Cancel during a slow submission | 1 | `cancelled{committed:true}`; exactly one click, one terminal frame; presented as possibly transmitted |
| 8 | Provider stops generating | 1 | one attempt; honest `error`; no retry |
| 9 | Adapter response timeout | 1 | one attempt; honest timeout `error`; no retry |
| 10 | Invalid draft JSON | 1 | one submission; parse-error terminal; nothing saved |
| 11 | New-chat control missing | 1 | `consent_required{reason:"new_chat_failed", requires_acknowledgement:true}` with a fresh 300 s window and 0 clicks; confirm before acknowledgement refused `acknowledgement_required`; acknowledge + confirm produced exactly one submission and `done` |
| 12 | Stale frame for another request | 1 | stale push ignored; real draft preserved; one terminal `done` |
| 13 | Ambiguous submission click | 1 | one attempt; terminal `error` says the outcome is unknown and Neelima did **not** resend; 1.2 s later still exactly one click |
| 14 | Profile switch after a finished authoring pane | 0 | safe refusal: `provider setup failed: cannot change provider profile while an agent task is active`; no mount, click or submission |
| 15 | Isolation and lease release | 1 | silent mount; page pushed `PARTIAL SECRET` partial text and a login push; no Chat-facing frame or text; request log unchanged; normal provider mount worked after release |

## 4. Isolation evidence

Scenario 15 is the runtime isolation check. While the authoring lease owned the
page, the fixture posted `assistant_partial` with the literal text
`PARTIAL SECRET` and a `login_state` push. The harness recorded every `evt`
frame emitted during the scenario and found only:

```
skill-authoring ×5, provider-mounted, provider-page-ready ×2
```

The mount frame carried `silent: true`. There was no `assistant-partial`,
`assistant-stream-complete`, `provider-login-state` or fixture
`provider-request-state`, and neither `PARTIAL SECRET` nor the injected stale
text appeared anywhere in the window. The fixture report confirms the pushes
were sent, so this is suppression, not absence.

**Harness defect found and corrected:** the first version of the leak check
filtered events by the authoring request ID. A leaked `assistant-partial` frame
carries the page-send correlation ID (`<authoring-id>.<nonce>`), not the
authoring ID, so the filter could not have seen a leak. `assertNoLeak` now
snapshots all events since the scenario started, and the full suite was rerun
from a fresh app launch after the fix; the final `evidence.json` is from that
rerun.

## 5. What the evidence proves

- Consent is consumed exactly once; a second confirmation cannot reuse it.
- No scenario that was refused (consent rejection, mode change, adapter change,
  login required, pre-submission cancel) produced a page submission.
- The page received the exact approved prompt once in the successful path, and
  one new-chat click.
- Cancellation after the submission-start decision is reported as
  `committed:true` while a pre-submission cancel is `committed:false`; the
  former is not described as retracted.
- Provider error, adapter timeout and ambiguous submission each produce one
  attempt with honest terminal wording and no automatic retry.
- The new-chat fallback requires fresh acknowledgement before it can submit.
- A stale frame and a late callback cannot replace the terminal result.
- Authoring reply text does not reach the normal event bus, while the page's
  login push still updates internal state.
- The lease is released on every terminal path, and the shared provider pane is
  usable for a normal mount afterwards.
- No normal request-registry entry was created by any authoring run (0→0 in
  scenarios 1 and 15).

## 6. What remains unverified or observed

| Item | Status |
|---|---|
| App-level 600 s `timed_out` | **Unverified natively.** It requires a ten-minute wait; scenario 9 exercises the adapter response timeout instead, which ends as an honest `error`. The 600 s branch remains unit-tested only. |
| 300 s consent expiry | **Unverified natively.** It requires a five-minute wait; expiry, timer/confirm races and re-entry are covered by Rust and jsdom tests only. |
| Frame arriving during `confirm` | Covered by the jsdom suite only; no deterministic native hook holds the command response. |
| Duplicate page pushes | Not forced natively; duplicate confirmation was. |
| External provider service | Not tested. The fixture is a real WebView2 page and a real HTTPS origin, but it does not prove a live provider's DOM or service behavior. |
| `start_new_chat` ambiguity | Still cannot distinguish a missing control from a click with an unknown effect. The fallback's fresh-acknowledgement rule remains the mitigation. |
| Profile switch with a finished pane mounted | Observed safe refusal with an internal-sounding message ("while an agent task is active"). It submitted nothing, but the behavior and wording should be reviewed in 3S-4b-5: a user can be blocked from switching profiles until the authoring pane is closed. |
| Hidden-pane latency | A hidden WebView2 suspends `requestAnimationFrame`, so the adapter falls back to its 5 s settle timer for each submission. Latency only; no correctness claim. |
| Self-signed certificate | Allowed by a test-only browser flag; no app validation was weakened. |

## 7. Regression results

| Check | Result |
|---|---|
| `npm run test:ui` | 451 passed, 0 failed, exit 0 |
| `npm run test:rust` (sanctioned runner) | 449 library + 81 integration (2/13/32/13/1/5/1/8/6), 0 failed, exit 0 |
| `npx tsc --noEmit` | exit 0 |
| `npx vite build` | exit 0, built in 6.87 s |

A first Rust runner attempt failed because the acceptance app was still running
and locked `target/debug/neelima.exe`; that was an environment lock, not a test
failure. The app was stopped and the runner passed. The previously reported
intermittent Windows `skills::tests` "Access is denied" condition did not recur;
it remains an unresolved filesystem-sharing observation unrelated to this phase.

## 8. Worktree

Branch `fix/vite-security`. At the end of the run: 171 `git status --short`
entries (60 tracked modifications, 111 untracked entries, 0 staged); the new
phase record accounts for one of the untracked entries, and the evidence files
live inside the already-untracked `.tmp/3s4b4/`. No source, test,
documentation, settings, capability or dependency file was changed by the
acceptance. No reset, clean, stash, revert, branch switch, stage, commit or
push. The isolated app and fixture listener were stopped; the shipping profile
was untouched.

## 9. Verdict

**PASS WITH OBSERVATIONS.** The controlled real-page acceptance meets the
phase's completion criteria for every scenario it can exercise: one-shot
consent, no unauthorized or duplicate submission, truthful cancel/timeout
outcomes, no authoring content in Chat, lease release on every terminal path,
and reproducible page-side evidence. The unverified 600 s deadline, the
external-provider gap, the native frame-during-confirm gap and the profile-switch
observation are recorded rather than hidden. The implementation is safe to carry
into 3S-4b-5; no execution or UI feature was added here.

Stop after 3S-4b-4. 3S-4b-5 is not started.

## 10. 3S-4b-5 follow-up (2026-11-22)

The profile-switch observation in §6 was investigated in 3S-4b-5 and its
explanation corrected. The finished pane holds no lease: `finish_web` →
`release_webview` clears `task_active` and revokes the execution lease, and this
record's own evidence shows the first request reached `done`. The refusal is
caused by the *new* request claiming the shared window (`claim_webview`) before
provider setup; `webprov::mount` then refuses to re-point the window at a
different profile while `task_active` is true.

The refusal is retained (no silent profile substitution mid-authoring), explicit
closure of the provider window stays required, and the misleading diagnostic was
corrected for silent authoring only: `ProviderError::ProfileNeedsClose` reports
the open pane, states that nothing was sent, and points at Settings → Providers.
Normal Chat keeps its existing wording. See `docs/PHASE3S-4B5-CLOSURE.md` §4.

No earlier text in this record was rewritten; the 15 scored scenarios, their
results and the unverified list above remain as recorded on 2026-11-21.
