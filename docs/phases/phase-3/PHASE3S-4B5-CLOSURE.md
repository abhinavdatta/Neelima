# Phase 3S-4b-5 — Closure and Final Verification

**Status:** PASS WITH OBSERVATIONS (2026-11-22)
**Phase:** 3S-4b-5 — closure. No execution, consent, authorization, ACL, deadline
or provider-semantic change. One contained diagnostic-wording correction in
`src-tauri/src/webprov.rs` plus two tests; everything else is verification and
records.
**Prerequisites:** 3S-4b-1, 3S-4b-2 (including micro-cleanup A+B) and 3S-4b-4
accepted; 3S-4b-3 review closed with observations.
**Evidence:** `.tmp/3s4b4/` (3S-4b-4 native acceptance) and
`.tmp/3s4b5/` (this phase's regression log).
**Next phase:** none authorized. External-provider acceptance and the remaining
fixture-hardening items are separate decisions.

## 1. What this phase did

1. Consolidated the 3S-4b records so the design, the 3S-4b-4 acceptance report
   and the project log agree on status, scenario counts, suites and open items.
2. Investigated the profile-switching observation from 3S-4b-4, identified a
   different root cause than the report assumed, decided the lifecycle rule and
   corrected the misleading diagnostic for silent authoring.
3. Verified that the shipping build and profile are isolated from the acceptance
   fixture, its browser flags and its disposable data.
4. Re-ran the final regression suites and recorded exact commands, counts and
   exit codes.
5. Kept the external-provider test out of closure: it needs its own
   authorization and a provider-policy check.

## 2. Milestone closure checklist

| Milestone | Status | Basis |
|---|---|---|
| 3S-4b-0 design review | Closed 2026-11-19 | Design accepted |
| 3S-4b-1 consent preparation | Closed 2026-11-20 | Implementation, concurrency correction, post-audit hardening |
| 3S-4b-2 authorized execution | Closed 2026-11-20 | Implementation, independent audit, corrections, formal acceptance |
| 3S-4b-2 A+B micro-cleanup | Passed 2026-11-20 | Redundant hides removed; pre-attempt ownership check |
| 3S-4b-3 consent and provider UI | PASS WITH OBSERVATIONS 2026-11-21 | Authorization-versus-transmission trace; push-event isolation |
| 3S-4b-4 controlled real-page acceptance | PASS WITH OBSERVATIONS 2026-11-21 | 15/15 native scenarios in one isolated run |
| 3S-4b-5 closure | PASS WITH OBSERVATIONS 2026-11-22 | This record |

## 3. Completion criteria

| Criterion | Result | Evidence |
|---|---|---|
| Consent is consumed exactly once | Met | Native scenario 1: second `confirm` refused `unknown_or_expired_authoring_request`; `consent_tests` 51/51 |
| Transmission only after all authorization and configuration checks | Met for the controlled path | Runtime: zero submissions for consent rejection, mode change, adapter change, login-required and pre-submission cancel. Submission-start remains unit-tested inside `send_inner` immediately before the page RPC |
| No duplicate submissions | Met | Exactly one click per authorized scenario, including cancel-during-send and the ambiguous-click case |
| Cancellation and timeout outcomes truthful | Met | `committed:false` / `committed:true` distinction; ambiguous submission and adapter timeout reported as unknown, never retried |
| Authoring content never leaks into Chat | Met | Runtime isolation: `PARTIAL SECRET` and login pushes stayed out of the all-event window; only authoring frames plus silent mount/ready notices |
| Webview lease released on every terminal path | Met | Lease revocation in `release_webview`; normal provider mount succeeded after the authoring run; registry 0→0 |
| Controlled real-page tests reproducible | Met, with the listed gaps | 15/15 in one launch from a fresh app start; harness and fixture in `.tmp/3s4b4/` |

## 4. Profile-switching observation — resolved

### What 3S-4b-4 reported

A second authoring request that selected a different provider profile while the
previous authoring pane was still mounted failed with
`provider setup failed: cannot change provider profile while an agent task is active`
and submitted nothing. The acceptance recorded it as a safe refusal with poor
wording and deferred the lifecycle decision to this phase.

### Actual root cause

The finished pane holds no lease. `finish_web` calls `release_webview`, which
revokes the execution lease, clears `task_active` and hides the pane; the native
evidence shows the first request reached `done`.

The block is created by the *new* request:

1. `run_web` calls `webprov::claim_webview(request_id)` before any provider
   setup, setting `task_active = true` for the run (intentional: it keeps idle
   cleanup and unrelated lifecycle work off the page).
2. The request then asks the provider to mount its consented profile.
3. `webprov::mount` refuses to re-point the shared window at a different profile
   while `task_active` is true (`PROFILE_LOCKED`), because in normal Chat that
   state can mean another task is using the page.

So the refusal is the authoring request colliding with its own busy claim. The
message is literally true (an authoring execution is an agent task) but the
guidance — "finish or stop the running task" — is not actionable, and the
finished pane is not at fault.

### Decision

- **Keep the refusal.** Silently re-pointing the single provider window at
  another profile mid-authoring would unmount a page the user did not ask to
  replace. Explicit closure stays required.
- **No automatic lease release is added.** There is no lease to release on a
  finished pane; the visible repair is to close the provider window (Settings →
  Providers → "Close provider session") before authoring with a different
  profile.
- **Correct the wording for silent authoring.** A new
  `ProviderError::ProfileNeedsClose` is used only when a silent authoring mount
  meets a pane from a different profile. It keeps the `busy` category and says:
  "the provider window is open for a different profile. Nothing was sent. Close
  the provider window in Settings → Providers, then start the authoring request
  again." Normal Chat keeps `ProfileLocked` and its existing wording; unrelated
  mount errors remain `PageChanged`.
- **No submission is possible in this path.** The failure occurs during provider
  setup, before the new-chat click or any prompt submission, which the 3S-4b-4
  native evidence already demonstrated with zero clicks.

New tests (in `webprov::tests`):

- `authoring_profile_switch_refusal_points_at_the_open_pane` — busy category,
  no "agent task is active", no selector-drift wording, states that nothing was
  sent, names the Settings control.
- `normal_chat_keeps_its_profile_locked_wording` — normal Chat is unchanged and
  non-profile mount errors still classify as page drift.

Residual: the dialog still only displays the backend message. A future UI
improvement could offer a one-click "Close provider session" from that error;
that is UI work for a later phase and was not added here.

## 5. Shipping-build isolation

| Check | Result |
|---|---|
| Shipping identifier restored | `target/debug/neelima.exe` contains `com.neelima.app`; `3s4b4acceptance` appears 0 times |
| Test-only browser flags | `--ignore-certificate-errors` and the host-resolver rule exist only in `.tmp/3s4b4/launch.ps1`, supplied through `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`; 0 matches in `src-tauri/src`, `ui/src`, `tauri.conf.json`, capabilities, permissions, tests or package manifests |
| Fixture URLs/adapters in shipping config | 0 fixture references in `%APPDATA%\com.neelima.app\settings.json` and its adapters |
| Acceptance data separation | Fixture settings (24 references) and the eight `fixture-*.json` adapters live only under `%APPDATA%\com.neelima.3s4b4acceptance`; the disposable workspace was `%LOCALAPPDATA%\Temp\neelima-3s4b4-20261121` |
| No acceptance runtime left | No `neelima` process and no listener on 443, 8443 or 9414 (the CDP port) |

The certificate trust flag changes browser trust only; no application
allowed-domain, origin or ACL validation was bypassed by the acceptance or is
present in the shipping configuration.

## 6. Final regression

| Command | Result |
|---|---|
| `npm run test:ui` | 451 passed / 0 failed, exit 0 (21.2 s) |
| `npm run test:rust` (sanctioned runner) | 451 library + 81 integration tests (2/13/32/13/1/5/1/8/6), 0 failed, exit 0 |
| `npx tsc --noEmit` (in `ui/`) | exit 0 |
| `npx vite build` (in `ui/`) | exit 0, built in 8.83 s |
| `cargo check --lib` | exit 0 |
| `cargo test --lib consent_tests` | 51 passed, 0 failed |
| `cargo test --lib webprov::tests` | 54 passed, 0 failed (52 + 2 new) |
| `cargo test --lib session_mode` | 5 passed, 0 failed |
| `cargo test --test ui_command_acl` | 6 passed, 0 failed |
| `rustfmt --edition 2021 --check src/webprov.rs` | clean |

First-run failures: none in this phase. The 3S-4b-4 run's Rust failure was an
environment lock on `target/debug/neelima.exe` while the acceptance app was
running, and it did not recur. The historical intermittent `skills::tests`
Windows "Access is denied" condition did not recur; it remains an unresolved
filesystem-sharing observation, not a passing result.

## 7. Outstanding items

These are open, not passed:

| Item | Status | Where it belongs |
|---|---|---|
| App-level 600 s execution deadline | Unverified natively (needs a controllable clock or shortened test-only deadline); unit-tested | Fixture hardening |
| 300 s consent expiry | Unverified natively (five-minute wait); Rust and jsdom tests only | Fixture hardening |
| Frame arriving during `confirm` | jsdom only; no native hook holds the command response | Fixture hardening |
| `start_new_chat` ambiguity | Missing control and ambiguous click are still indistinguishable; fresh acknowledgement is the mitigation | Later hardening |
| Hidden-pane latency | Hidden WebView2 suspends `requestAnimationFrame`, so sends fall back to the adapter's 5 s settle timer; latency only | Informational |
| Profile switch with a mounted pane | Refusal retained; wording corrected here; a one-click close from the dialog is not implemented | Later UI phase |
| External provider service | Not tested; needs separate authorization and a provider-policy check before any automation | Separate decision |
| Historically intermittent Windows file access in `skills::tests` | Unresolved observation; did not recur in 3S-4b-4 or 3S-4b-5 | Unrelated |

## 8. Worktree

Branch `fix/vite-security`. Starting point: 171 `git status --short` entries
(60 tracked modifications, 111 untracked, 0 staged), status hash `fa7df1f0…`.
Ending point: 172 entries (60 tracked modifications, 112 untracked — the new
closure record is the one addition; 0 staged), hash `e2155d6c…`.
No reset, clean, stash, revert, branch switch, stage, commit or push. `.tmp/`
evidence was preserved; this phase added `.tmp/3s4b5/` and did not overwrite
`.tmp/3s4b4/`.

## 9. Verdict

**PASS WITH OBSERVATIONS.** The phase's closure goals are met: the records agree,
the profile-switch observation has a verified root cause and a decided lifecycle
with corrected diagnostics, the shipping build is isolated from the acceptance
fixture, and every sanctioned suite passes. The unverified deadline/expiry
paths, the native frame-during-confirm gap, the ambiguous new-chat result and the
external-provider question remain open and are recorded as such.

Stop after 3S-4b-5. No further phase is authorized.
