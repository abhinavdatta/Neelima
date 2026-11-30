# Consolidated phase record

This file preserves the complete source records below in chronological/document order. The original root paths remain as short links to this consolidated record.

---

## Source record: PHASE3R-4E-EXECUTION-CHECK-INVESTIGATION.md

# Phase 3R-4E — Execution-Check Mismatch: Investigation and Disposition

**Status:** Root cause found and fixed in source; the native panel was not re-run.
3R-4E remains **partial** and 3R-4B remains **implementation verified; native acceptance pending**.
**Scope:** The `UNVERIFIED` row reported by the 3R-4E normal-approval pass, plus the
browser-bridge acceptance disposition. No mode-selection, settings, provider, terminal or
checkpoint behavior was changed.

## What was observed

The 3R-4E normal-approval run produced one `write_file` approval and wrote the reviewed file
correctly, but the execution-check row reported:

```
Execution check: no successful write recorded for probe.txt — claim(s) unverified.
```

The requested path was `approval-probe.txt`, and the summary never mentioned `probe.txt`.

## Evidence

Read from the normal-profile task created by that acceptance run
(`<app-data>/tasks/6424cdacc6ff425d9cc66e6b60fc0086/transcript.jsonl`, task id
`6424cdacc6ff425d9cc66e6b60fc0086`):

| Transcript entry | Exact text / data |
|---|---|
| `tool_calls` (id 708) | `write_file` args `{"path":"approval-probe.txt","content":"neelima approval acceptance probe."}`; status `ok`; output `wrote 34 bytes to approval-probe.txt [34 bytes, content verified on disk]` |
| `assistant` (id 709) | `Created approval-probe.txt with exactly the requested 34 bytes. Content verified on disk.` |
| `system` (id 711) | `Execution check: no successful write recorded for probe.txt — claim(s) unverified.` |

Independent disk verification of the 34-byte file is recorded in
`.tmp/phase3r4e-normal-approval-20261117-221846/approval-results.md`.

So the model's summary was accurate, the ledger recorded a successful write, and the audit still
said unverified. The mismatch was in the checker, not the model and not the approval path.

## Root cause

`classified_paths()` in `src-tauri/src/agent.rs` extracted claim paths with this token regex:

```
[A-Za-z0-9_][A-Za-z0-9_.-/\\]*[A-Za-z0-9_]\.[A-Za-z][A-Za-z0-9]{1,7}
```

Inside a character class `.-/` is a **range** from `.` (0x2E) to `/` (0x2F). It means
"`.` or `/`", not "`.`, `-`, `/`" — so `-` was never a member. Scanning
`approval-probe.txt` therefore could not start at `approval` (no extension in that prefix) and
started after the hyphen, yielding exactly `probe.txt`. The regex engine did what the pattern
said; the pattern did not describe hyphenated filenames.

The ledger held `approval-probe.txt`; the claim list held `probe.txt`; no match; `UNVERIFIED`.
This is a false negative in the audit signal, and hyphenated filenames are ordinary workspace
names, so it was not specific to the acceptance fixture.

## Fix

One character-class change, with the hyphen moved to the end so it is a literal member:

```
[A-Za-z0-9_][A-Za-z0-9_./\\-]*[A-Za-z0-9_]\.[A-Za-z][A-Za-z0-9]{1,7}
```

`recorded_matches_claim()` needed no change: it compares whole normalized strings and suffixes,
so a correct token verifies normally and a genuinely different file still does not match.

Regression tests added in `src-tauri/src/agent.rs`:

1. `hyphenated_claim_is_matched_whole` — uses the exact acceptance summary and ledger entry;
   asserts `verified against recorded file operations — approval-probe.txt` and no `unverified`.
2. `hyphenated_claims_keep_distinct_files_distinct` — `other-probe.txt` claimed against an
   `approval-probe.txt` write is still reported unverified, so the widening cannot create a
   false pass.

Before-fix behavior was reproduced at the regex level against the same sentence: the old class
returned `["probe.txt"]`, the new class returns `["approval-probe.txt"]`.

## Verification

```
cd src-tauri && cargo test --lib agent::tests
  test result: ok. 39 passed; 0 failed; 0 ignored

cd src-tauri && cargo test --lib
  test result: ok. 358 passed; 0 failed; 0 ignored
```

No UI file changed. `ui/src/verdict.ts` already classifies the `verified against recorded file
operations — …` shape (existing tests), so the panel needs no change to display the corrected
note.

## Browser-bridge acceptance disposition

**Decision: deferred, not failed, and not counted against mode selection. It is outside the
3R-4E acceptance boundary.** 3R-4E accepts the shipped in-app approval surface; browser-bridge
approval is not part of that surface because no transport ships. Bridge acceptance becomes
required only when the native host/backend integration lands, in its own checkpoint.

The repository ships extension source but states in `README.md`, `docs/BROWSER_EXTENSION.md`,
`docs/BROWSER-THREAT-MODEL.md` and `browser-extension/BUILD-STATUS.md` that no registered Native
Messaging host and no extension-to-backend request path are included. The 3R-4E checks confirmed
that on this machine: no extension in the default browser extension directories and no
HKCU/HKLM host registration. There was therefore no way to produce a browser-originated approval
without installing or simulating an integration the product does not have.

Within Neelima, the bridge-origin approval card and its `ApprovalAnnouncer`/transcript handling
already exist and are covered by existing tests; what is missing is the transport that would
deliver a request. That is an integration prerequisite, not a mode-selection defect.

Consequences recorded:

- 3R-4E approval acceptance covers the normal in-app path only. Browser-bridge approval stays
  **unavailable/unverified**.
- No mock, stub or injected event may be presented as bridge acceptance.
- When the native host/backend transport lands, add a scoped acceptance checkpoint that exercises
  propose → approve → execute and propose → deny with a real registered host. Do not fold it into
  mode-selection acceptance.

## Not established

- The native execution-check panel has **no native confirmation**. One targeted attempt was made
  after the fix (see `PHASE3R-4E-NATIVE-ACCEPTANCE.md`): the provider accepted the request but
  produced no assistant turn, so no execution-check row existed and the attempt was
  **inconclusive**, not a pass. Corrected native output is not claimed. The deterministic unit
  test uses the exact transcript text and ledger row.
- The `0xc0000139` full Tauri-linked test-runner failure is now root-caused separately: it is
  the Windows loader rejecting the lib test exe without its comctl32 v6 sibling manifest when a
  bare `cargo test` bypasses `scripts/test-rust.mjs`. It is not a product or toolchain defect;
  see [`PHASE3R-4E-RUST-RUNNER-0XC0000139.md`](PHASE3R-4E-RUST-RUNNER-0XC0000139.md). The
  isolated settings harness result (12/12) remains prior evidence.
- The historical Rust flake
  (`local_install_update_preserves_edits_and_recovers_failed_staging`) remains unresolved; this
  change does not touch it.

## Retest procedure (prepared, not run)

When a fresh, responding provider conversation is available, the single remaining native check
is specified in [`PHASE3R-4E-PANEL-RETEST-PROCEDURE.md`](PHASE3R-4E-PANEL-RETEST-PROCEDURE.md)
and implemented by `.tmp/3r4e-panel-check/retest.js`. It refuses a non-empty workspace, a
non-`full_access` mode, an already-running task, or a missing UI; sends exactly one prompt; and
classifies the result as PASS (row names `hyphen-panel-check.txt` and the bytes are exact),
FAIL (row unverified or truncated / bytes wrong), INCONCLUSIVE (no assistant turn or no row),
or REFUSED (nothing sent). A non-answer must not be retried immediately; it adds provider
history and is not product evidence.

## Files changed

- `src-tauri/src/agent.rs` — one token-class correction, two regression tests, explanatory comment.
- `docs/PHASE3R-4E-PANEL-RETEST-PROCEDURE.md` — prepared retest, prerequisites and criteria.
- `docs/PHASE3R-4E-NATIVE-ACCEPTANCE.md` — dated note pointing at this investigation.
- `NEELIMA_PROJECT_LOG_2026-10-20.md` — appended entry.
- This document.


---

## Source record: PHASE3R-4E-NATIVE-ACCEPTANCE.md

# Phase 3R-4E — Native Acceptance and Regression

**Status:** Partial native acceptance — corrected execution-panel native check outstanding; 3R-4B accepted 2026-11-18  
**Date:** 2026-11-17  
**Environment:** Windows, Tauri/WebView2, isolated build copy and test-only application identifier

## Isolation and evidence

The application was built from a disposable source copy at
`%LOCALAPPDATA%/Temp/neelima-3r4e-build-20261117-135651-db2717ae`, with an
isolated Cargo target directory. The test binary used the unique identifier
`com.neelima.phase3r4eacceptance.db2717ae`, an isolated settings/profile root,
an empty provider configuration, and a disposable workspace. It did not use
provider credentials. Evidence is in
`.tmp/phase3r4e-native-acceptance-20261117-135651-db2717ae/`.

**Isolation caveat:** An initial startup attempt used the production identifier
before this isolation was verified. It was closed normally before any UI
interaction or mode choice. We then confirmed the Tauri profile resolver did
not honor the attempted `APPDATA` override, so subsequent launches used only
the test identifier. The initial boot may have initialized or written a normal
application log; this cannot be ruled out. No settings choice, workspace
change, task, or terminal command was made in that attempt. This is recorded
rather than claiming perfect isolation.

## Results

| Scenario | Result | Evidence / notes |
|---|---|---|
| Startup and mode preference | Pass | First launch selected neither mode; boot did not change settings. Invalid `last_mode` did not auto-enter a mode or damage unrelated settings. Explicit Study/Coding choices persisted; relaunch presented “Continue in …” without auto-entry. See `A1-*`, `A8-*`, `A9-*`, `A10-*`. |
| Coding → Study → Coding | Pass | Same Coding root, Chat, Composer, and terminal DOM nodes survived the round trip; Search route and an unsent draft were retained. Study hid Coding and showed no Coding actions. See `B*-*`. |
| Background task and event delivery | Not tested | No provider/model was configured. No credentials or external service were introduced. |
| Pending task approval | Not tested | Requires a safely configured live task/provider. Normal and browser-bridge approval paths remain unproven. |
| Terminal/PTY retention | Pass | A loopback-only `ping.exe -t 127.0.0.1` process remained alive while Study was visible and after returning to Coding; the same terminal component returned live. The process exited after normal app shutdown. See `E1-*`, `G3-*`. |
| Provider WebView | Not tested | No authenticated provider session was configured; no session was injected. |
| Window controls and shutdown | Pass for exercised surfaces | Native selection and Study surfaces were maximized, restored, minimized, and restored. Closing Study and closing selection with a live PTY both exited the app cleanly; the latter left no CDP listener and cleaned up the PTY. See `G1-*`, `G2-*`, `G3-*`, `G4-*`. |

Splash target existence and mode-selection handoff were observed. The captured
splash image was taken during its fade and is not used as a visual acceptance
claim. Event subscription duplication was not directly measured; the mounted
DOM identity is evidence for retained UI, not a substitute for event-level
instrumentation.

## Regression checks

- `ui/node_modules/.bin/tsc --noEmit -p ui/tsconfig.json` — passed.
- `node --test ui/tests/mode-state.test.js ui/tests/motion-css.test.js ui/tests/boot-gate.test.js ui/tests/boot-failure-jsdom.test.js ui/tests/splash-state.test.js` — 31 passed, 1 failed. The existing boot-failure jsdom test timed out waiting for “workspace applied” because `textContent` was read from a null element (`ui/tests/boot-failure-jsdom.test.js:233`). This is a regression-test failure requiring follow-up; it was not changed here.
- `cargo test --locked --manifest-path Cargo.toml --lib settings::tests` in the disposable copy — compilation passed, but the Windows test executable exited with `0xc0000139` (`STATUS_ENTRYPOINT_NOT_FOUND`) before the harness reported test results. No new Rust test pass is claimed; the prior 12/12 result remains from the earlier 3R-4B verification report.

No production code was changed for this checkpoint. No files were staged, committed, or pushed. The pre-check `.tmp/` inventory was 3,257 files; the final inventory is 3,300, with new evidence confined to the unique directory above. Existing dirty worktree changes were preserved.

## Decision

3R-4E has useful partial native evidence, but is not complete: task/event,
approval, and provider-visibility scenarios remain untested, and one regression
test failed. Keep 3R-4B at **implementation verified; native acceptance pending**.
Do not mark 3R-4B formally accepted based on this partial run.

## Targeted completion pass — 2026-11-17

The new evidence is separate at
`.tmp/phase3r4e-completion-20261117-203338/`; earlier evidence above was
preserved.

- **Boot-failure test diagnosis:** the retry applied the workspace into the
  frontend store, but the test waited for `.topbar-context`, which only mounts
  after entering Coding. Startup now intentionally lands on mode selection.
  The test was corrected to assert `activeWorkspacePath` and the selector;
  `node --test ui/tests/boot-failure-jsdom.test.js` passes 1/1. No production
  behavior changed.
- **Updated selector native check:** rebuilt the test-identifier application
  with the current production UI bundle. The native screenshot shows the
  brand and window controls at the top edge, with controls at top-right. A real
  pointer drag in the top drag region moved the native window by `(70, 55)`
  pixels. The close control exited the app and removed its CDP listener.
  Evidence: `C1-updated-selector.png`, `C1-native-drag-result.json`,
  `C4-shutdown.json`.
- **Provider-dependent scenarios:** still not tested. The isolated settings
  show no provider accounts/models or browser session. No credentials were
  added and no external model was called. Thus background task/event delivery,
  normal approval, browser-bridge approval, and authenticated provider surface
  behavior remain unverified.
- **Rust settings verification:** the full Tauri-linked test executable still
  fails to start with `0xc0000139`, including a separate static-CRT build.
  Direct imports were checked against System32 exports and no matching
  Application Error event was found; the loader cause remains unidentified.
  To verify the settings code independently, a minimal harness compiled the
  repository's actual `src-tauri/src/settings.rs` with only the supporting
  settings dependencies and test shims for logging/provider endpoint helpers.
  All **12/12 settings module tests passed**. Harness sources and isolated
  Cargo output are preserved in this evidence directory. This verifies the
  settings module tests, but does not make the full app-linked Rust test binary
  runnable.

The targeted completion pass verifies the post-adjustment selector natively
and provides an isolated 12/12 settings-module test run. It does not close
3R-4E because provider-dependent native cases and the full Rust test runtime
remain unresolved. 3R-4B remains not formally accepted.

## Provider-backed acceptance attempt — 2026-11-17

**Disposition: Partially accepted, gaps remain.** No provider-backed native
scenario was started because no safe real provider was available in the
isolated profile. This is a provider/test-environment limitation, not a
reproduced product defect.

The starting snapshot is recorded in
`.tmp/phase3r4e-provider-acceptance-20261117-202940/baseline.md`: 57 tracked
files changed in the pre-existing worktree diff, 85 untracked status entries,
staged diff empty, `.tmp/` count 3,875 files, and no Neelima process. The fresh
evidence directory did not exist before this pass. The existing 3R-4E and
settings-harness evidence directories were left intact.

Provider inspection confirmed the current backend supports local Ollama
`/api/chat` and LM Studio-compatible `/chat/completions` paths, but this
machine had no Ollama executable/process/listener. `lms status` reported its
server off and `lms ls` reported no running daemon or valid installation.
The isolated test profile contained zero web-provider profiles and no Ollama
or LM Studio configuration; no credentials or cookies were inspected/copied.
Therefore:

| Scenario | Result | Reason |
|---|---|---|
| Real background Coding task/event delivery while in Study | Not tested | No configured real local or authenticated web provider; no mock was substituted. |
| Normal task approval through the real provider pipeline | Not tested | Requires a real provider response that requests an approval-worthy action. |
| Browser-bridge approval | Not tested | No authenticated supported provider/browser-bridge session or safe test page was available. |
| Provider WebView visibility/session retention | Not tested | No real provider profile/session; no authentication was performed or injected. |

Regression checks executed after this attempt:

- `node --test ui/tests/mode-state.test.js ui/tests/motion-css.test.js ui/tests/boot-gate.test.js ui/tests/boot-failure-jsdom.test.js ui/tests/splash-state.test.js` — **32 passed, 0 failed**. Generated bundle output was directed to the fresh evidence directory using `NEELIMA_TEST_OUTPUT_DIR`; prior evidence was not overwritten.
- `ui/node_modules/.bin/tsc --noEmit -p ui/tsconfig.json` — **passed**.
- The existing isolated settings harness was preserved and not rerun; its previously recorded **12/12** result remains the result for this pass.
- An attempted run of the same UI suite in the disposable native-build copy failed because that copy lacks the `esbuild` package. This is a harness-copy limitation; the authoritative source-workspace run above passed.

No Tauri-linked Rust test rerun, native relaunch, provider configuration change,
or credential/session change was made. No implementation defect was
reproduced. The baseline `.tmp/` count was 3,875 files; final count is 3,877,
with this pass's two new files in its unique evidence directory. Nothing was
staged, committed, or pushed.

**Recommendation:** **Partially accepted, gaps remain.** Keep 3R-4B unaccepted
until a real provider test profile is available or the affected scenarios are
formally waived. No 3R-4C, 3R-4D, Phase 4, or Study Mode implementation was
started.

## Normal-profile provider-backed completion pass — 2026-11-17

The user explicitly authorized use of the normal profile for testing. Fresh
evidence is in
`.tmp/phase3r4e-normal-profile-acceptance-20261117-211300/`; earlier evidence
was preserved. The app ran natively against the local loopback UI. The profile
was in `full_access`; provider configuration and approval defaults were not
changed, and no credentials/cookies were copied or inspected.

| Scenario | Result | Evidence / notes |
|---|---|---|
| Real Coding task and background event delivery | Pass | One ChatGPT-backed task began through Neelima's normal pipeline, showed waiting/submitting state, remained visible as background Coding work after switching to Mode Selection, completed there, and was present on return to Coding. A single file in the disposable workspace was verified on disk with exact requested content. The UI's separate execution-check panel reported `Unverified` for a claimed `probe.txt` path; this discrepancy is recorded and is not counted as an execution-audit pass. |
| Provider connection and WebView visibility | Pass | Sanitized diagnostics reported connected/ready/logged-in/mounted. Native child-window inspection showed the provider `WRY_WEBVIEW` visible in Coding, hidden (not destroyed) on Mode Selection, and visible again on return to Coding. No provider page contents or identity were recorded. |
| Pending normal approval | Not tested | The normal profile uses `full_access`. Changing the user's permission/approval configuration or inventing a riskier action was outside the safe test scope. |
| Browser-bridge approval | Not tested | No safe approval trigger was available without changing settings or adding an out-of-scope test surface. |

The normal `settings.json` was temporarily changed only to add the disposable
workspace and was restored from its pre-test backup; the restored SHA-256
matches the original (`74C379F4CA097B2BE7B6F7803D4191E95673029650CD598AD7B2BCBAF8D9D110`).
Provider settings and permissions were unchanged. The normal task history now
contains the one test task. The app and local Vite server were closed. Removal
of the disposable workspace and backup under `%LOCALAPPDATA%\Temp` was blocked
by the shell safety policy; both remain for manual cleanup.

Regression checks were rerun: the focused startup/mode/motion suite passed
**32/32** and TypeScript passed. Existing isolated settings-module evidence
remains **12/12**; the full Tauri-linked Rust runner still has the unresolved
`0xc0000139` startup failure and was not rerun.

**Decision:** 3R-4E is stronger but still partial because approval scenarios
remain untested and the full application-linked Rust test runtime remains
unresolved. Keep 3R-4B **implementation verified; native acceptance pending**;
do not formally accept it yet. No 3R-4C or 3R-4D work began.

## Normal approval follow-up — 2026-11-17

With the user's authorization, the already-authenticated ChatGPT test profile
was used; Gemini was not selected or contacted. A fresh isolated Tauri build
used the normal application identifier to retain that profile. In a new,
empty disposable workspace, the app's permission mode was temporarily changed
from `full_access` to `ask_all` through the in-app settings command.

| Scenario | Result | Evidence / notes |
|---|---|---|
| Normal task approval | Pass | ChatGPT produced one `write_file` request for `approval-probe.txt`; its path and exact content were inspected in the approval card and diff. Only that single write was approved. |
| Approval retention across mode switch | Pass | While pending, Mode Selection showed the background Coding approval status and return control. Returning to Coding showed the same pending card and decision controls. |
| Approved side effect | Pass | The app reported success; independent disk inspection confirmed the one 34-byte file with exact content `neelima approval acceptance probe.` |
| Execution-check panel | Not passed | It reported `UNVERIFIED` for a different claimed path, `probe.txt`. The exact `approval-probe.txt` write is verified, but the panel discrepancy is not counted as a pass. |
| Browser-bridge approval | Not tested | The extension was absent from the default Edge/Chrome extension directories and no HKCU/HKLM native-host registration was present. Project docs also state that extension-to-native-host/backend integration is not included. No mocked event was substituted. |

Settings were restored from the pre-test backup and the app closed normally.
The restored settings SHA-256 matches the prior baseline:
`74C379F4CA097B2BE7B6F7803D4191E95673029650CD598AD7B2BCBAF8D9D110`. No
Neelima process or CDP listener remained. The single test task remains in
normal history; the disposable workspace and isolated build/evidence directory
were retained. Evidence is in
`.tmp/phase3r4e-normal-approval-20261117-221846/approval-results.md`.

**Decision:** the normal approval path is now verified with ChatGPT, but the
browser-bridge approval path remains unavailable/unverified and the linked Rust
test runner's `0xc0000139` remains unresolved. 3R-4E stays partial; keep 3R-4B
**implementation verified; native acceptance pending**. No 3R-4C/4D work began.

## Execution-check mismatch — root cause (follow-up)

The `UNVERIFIED` row above is now explained. It was **not** a model false claim and
not an approval failure: the task transcript's summary said `approval-probe.txt`,
the ledger recorded that exact successful write, and the checker tokenized the
name as `probe.txt`. In the claim regex, `.-/` inside the character class was a
range (`.` through `/`), so `-` was not a member of the class and a hyphenated
filename lost its first segment. The class now ends with `-`, and two regression
tests cover the exact transcript and the distinct-file case. `cargo test --lib`
passed **358/358**.

One targeted native attempt followed (documented below); the provider produced no
assistant turn, so it was **inconclusive** and corrected native output is not
claimed. Browser-bridge approval is formally **deferred until the
native-host/backend transport exists** and is outside the 3R-4E boundary; it is an
integration prerequisite, not a mode-selection failure. Full write-up:
[`PHASE3R-4E-EXECUTION-CHECK-INVESTIGATION.md`](PHASE3R-4E-EXECUTION-CHECK-INVESTIGATION.md).

## Rust runner `0xC0000139` — root cause (follow-up)

The linked-runner failure is now explained and is **not** a product, Rust or
toolchain defect. The lib unit-test exe imports `TaskDialogIndirect` (comctl32
v6) through wry/tauri but carries no embedded manifest; Cargo cannot add one to
that target, so the loader binds comctl32 v5 and aborts before `main` unless the
repository's external sibling manifest is present. `scripts/test-rust.mjs`
(also `npm run test:rust`) builds first, writes `<exe>.manifest` next to every
test exe, then runs the suite — and `README.md` already documents exactly this.
The 3R-4E isolated copy used a bare `cargo test`, bypassing the script, so no
manifest existed for the freshly built exe; compilation succeeded and no test
ran. Through the supported runner, `--lib` passed **358/358** and
`--lib agent::tests` passed **39/39**. A bare `cargo test` in a fresh target
directory still aborts; that invocation requirement is unchanged. Full record:
[`PHASE3R-4E-RUST-RUNNER-0XC0000139.md`](PHASE3R-4E-RUST-RUNNER-0XC0000139.md).

## Targeted native panel re-check — blocked by provider state (follow-up)

A single native run of the corrected execution-check panel was attempted against
the same disposable-workspace scenario, without repeating the approval or
mode-switch matrix. The current debug build was launched on the normal profile
and CDP, mode selection, workspace choice and composer submission all worked;
the provider accepted the request (`Request: submitted · chatgpt`) but never
produced an assistant turn. After five minutes the capture reported
`assistant turns: 0, user turns: 2` with an empty block list, and the provider
window showed an unrelated ChatGPT Search conversation. Neelima correctly said
no complete reply was visible and performed no file operation or approval. The
task was cancelled; the disposable workspace contains only checkpoint metadata;
the pre-test settings were restored with a matching SHA-256
(`74C379F4CA097B2BE7B6F7803D4191E95673029650CD598AD7B2BCBAF8D9D110`).

**The corrected panel was not observed natively, and no native pass is claimed.**
The tokenizer fix remains verified by `cargo test --lib` (358/358) including the
exact transcript regression. Evidence and disclosures, including the two user
turns added to the provider page, are in `.tmp/3r4e-panel-check/RESULT.md`.

## Browser-bridge acceptance boundary (decision)

Browser-bridge approval is **outside the 3R-4E acceptance boundary**, not an open
failure. The shipped product has no registered Native Messaging host or
backend transport, so there is no browser-originated request that 3R-4E could
accept; the extension folder is source only. 3R-4E approval acceptance therefore
covers the in-app agent approval surface, which was verified. Bridge approval
becomes a required acceptance item only when that transport lands, in its own
scoped checkpoint. It does not block 3R-4B or further mode-selection work, and
no mock or injected event may stand in for it.

## Status after 3R-4B acceptance (2026-11-18)

3R-4B was formally accepted on the strength of the native mode-switch coverage
recorded here, with browser-bridge approval outside its boundary. 3R-4E remains
**partial**, and its only remaining acceptance item is native confirmation of the
corrected execution-check panel. That attempt was made and was inconclusive
because the embedded provider produced no assistant turn, not because of a
product failure; no native pass is claimed and the tokenizer fix remains covered
by the exact-transcript unit regression. The targeted re-check should wait for a
fresh, responding provider conversation (or a working local provider).

A minimal, isolated retest is prepared but has **not** been run:
[`PHASE3R-4E-PANEL-RETEST-PROCEDURE.md`](PHASE3R-4E-PANEL-RETEST-PROCEDURE.md) with
`.tmp/3r4e-panel-check/retest.js` (preflight plus one-shot check; PASS / FAIL /
INCONCLUSIVE / REFUSED, with a hyphen-aware truncation assertion). It reuses the
same disposable workspace and CDP harness, sends exactly one prompt, and repeats
none of the approval, mode-switch, provider-visibility or terminal scenarios.


---

## Source record: PHASE3R-4E-PANEL-RETEST-PROCEDURE.md

# Phase 3R-4E — Execution-Panel Retest Procedure

**Status:** Prepared, not run. 3R-4E remains partial until this produces native evidence.
**Purpose:** confirm one thing only — that a successfully written **hyphenated** filename is
reported as verified by the execution-check panel, rather than being tokenized into a shorter
name and reported `UNVERIFIED`.

This procedure deliberately does **not** repeat approval, mode-switch, provider-visibility,
terminal or any other 3R-4E scenario, and it does not change product code.

## Prerequisites

1. **A fresh, responding provider chat.** The embedded ChatGPT page must be on a normal
   conversation that has answered recently — not a Search results page, an error state, or a
   chat with a pending turn. Do not warm it up by sending more messages through Neelima; that
   adds to normal provider history. The retest itself is the probe, and a non-answer is
   **inconclusive**, not a product failure.
2. **The already-authorized normal profile.** The normal WebView2 profile carries the provider
   session. No `WEBVIEW2_USER_DATA_FOLDER` override, no credential or cookie copying.
3. **Current build.** `cargo build` in `src-tauri/` from the current source (the tokenizer fix is
   in `agent.rs`). The debug binary serves the embedded UI from `ui/dist`; no Vite server is
   needed unless the build is configured differently.
4. **Quiet machine.** No Neelima process running, no CDP listener on `127.0.0.1:9223`, and
   `full_access` permission mode (the check must not depend on an approval).
5. **Disposable workspace.** An empty directory under `%LOCALAPPDATA%\Temp`, with no unrelated
   files. The script refuses a non-empty workspace other than `.neelima/`.

## Steps

Run from the repository root. `setup.js` refuses to overwrite a previous baseline unless
`--force` is passed, so archive old evidence first.

```bash
# 1. New disposable workspace and exact settings backup
ws="$LOCALAPPDATA/Temp/neelima-3r4e-panel-retest-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$ws"
node .tmp/3r4e-panel-check/setup.js "$ws"
# records settings-before.json, settings-before.sha256 and workspace.json

# 2. Build if the binary predates the fix
(cd src-tauri && cargo build)

# 3. Launch the normal profile with CDP (no permission change)
powershell -NoProfile -ExecutionPolicy Bypass -File .tmp/3r4e-panel-check/launch.ps1

# 4. Preflight: mode, workspace, permission, no running task. Sends nothing.
node .tmp/3r4e-panel-check/retest.js preflight

# 5. The actual check: click Coding, type the prompt, send once, wait up to 8 minutes
node .tmp/3r4e-panel-check/retest.js
# optional: RETEST_TIMEOUT_MS=600000 node .tmp/3r4e-panel-check/retest.js

# 6. Close the app through its window, then restore settings and verify the hash
node .tmp/3r4e-panel-check/restore.js
```

Do not click **Capture current reply** repeatedly while waiting; the runner polls the transcript
itself. If the run is inconclusive, stop and wait for another fresh provider conversation rather
than resending immediately.

## Exact pass / fail criteria

The prompt asks for one file, `hyphen-panel-check.txt`, containing exactly
`neelima execution panel check.` and nothing else. The runner records
`.tmp/3r4e-panel-check/retest-result.json` and a screenshot.

| Outcome | Exit | Conditions (all must hold) |
|---|---|---|
| **PASS** | 0 | One write to `hyphen-panel-check.txt`; the execution-check row reads `Execution check: verified against recorded file operations — hyphen-panel-check.txt`; the row contains no `unverified`; the workspace file exists with exactly the requested bytes |
| **FAIL** | 1 | An execution-check row exists but reports the hyphenated file as unverified, or names a truncated token (e.g. `panel-check.txt`), or the file is missing / not byte-exact. This means the fix is ineffective or incomplete |
| **INCONCLUSIVE** | 2 | No execution-check row before timeout, task stopped/failed, or the provider produced no assistant turn. No native pass may be claimed |
| **REFUSED** | 3 | Workspace not empty, not the active workspace, not `full_access`, a task already running, or the UI is unreachable. Nothing was sent |

The truncated-name check is `(^|[^-\w/])panel-check\.txt`, so the full name
`hyphen-panel-check.txt` is not mistaken for a truncation.

## Evidence to retain

- `retest-result.json` (outcome, execution-check line, file size and SHA-256, elapsed time)
- `retest-pass.png` or `retest-fail.png`
- the disposable workspace file and `.neelima/` metadata
- `settings-before.sha256` and the restored settings hash
- the app log's `[capture-miss]` / provider lines if the result is inconclusive

## Cleanup and isolation

- Close the app through its native control; confirm no `neelima` process and no CDP listener.
- Stop any dev server started for the run, using its recorded PID.
- Restore settings from `settings-before.json` and confirm the SHA-256 matches. Never edit the
  shipping profile by hand.
- Retain the disposable workspace and all `.tmp/` evidence; do not clean it.
- No staging, commit, push, reset, clean, stash or branch switch.

## Scope boundaries

This retest verifies only the corrected panel output for a hyphenated filename. It is not a
re-run of 3R-4E, not approval acceptance, not mode-selection acceptance, and not browser-bridge
acceptance (the bridge has no transport and remains deferred to its own checkpoint). A FAIL is a
concrete defect in the claim tokenizer path and should be reviewed before any code change; an
INCONCLUSIVE result is a provider-availability problem and does not justify a code change.


---

## Source record: PHASE3R-4E-RUST-RUNNER-0XC0000139.md

# Phase 3R-4E — `0xC0000139` Rust Test-Runner Failure: Investigation

**Status:** Root-caused. Not a product, Rust or toolchain defect; it is the Windows loader
rejecting a test executable that lacks the comctl32 v6 manifest, which the repository's own
runner already supplies. **No source change was made in this checkpoint.**
**Scope:** The full/linked Rust test-runner failure (`STATUS_ENTRYPOINT_NOT_FOUND`) recorded
during 3R-4E. The execution-check fix was not touched and no native UI test was repeated.

## Symptom

```
cargo test --lib settings::tests   (in a disposable copy / separate target dir)
...
process didn't exit successfully: `...\target\debug\deps\neelima_lib-<hash>.exe`
(exit code: 0xc0000139, STATUS_ENTRYPOINT_NOT_FOUND)
```

The process aborts at load, before `main`, so the harness prints no test results. Cargo reports
this as a test failure even though no test ran.

## Root cause

`neelima_lib`'s unit-test executable links wry/tauri, whose Windows dialog chain imports
`TaskDialogIndirect` from **comctl32 v6**. An executable that does not declare the v6
side-by-side dependency binds the in-box comctl32 v5, which has no such export, and the loader
aborts with `0xC0000139`.

Two facts make this specific to the lib test target:

1. The executable has **no embedded manifest** — verified with `objdump -p` (it imports
   `comctl32.dll`) and by scanning for the UTF-16 `Microsoft.Windows.Common-Controls` string
   (0 hits).
2. Cargo does not apply the test link-arg channel to the lib's own unit-test target, and the app
   binary already embeds tauri-build's manifest, so a blanket link arg would create a duplicate
   `MANIFEST` resource. The repository therefore ships the v6 dependency as an **external**
   sibling file, `<exe>.manifest`.

That workaround is already implemented and documented:

- `src-tauri/tests/app.manifest` selects `Microsoft.Windows.Common-Controls` v6.
- `scripts/test-rust.mjs` runs `cargo test --no-run`, writes that manifest next to every `.exe`
  under the target dir's `debug`/`release` `deps`, then runs the suite.
- `package.json` exposes it as `test:rust`, and `README.md` says to use `npm run test:rust`, not
  a bare `cargo test`, and states the `0xc0000139` cause.

## Evidence

| Check | Command / observation | Result |
|---|---|---|
| Import present | `objdump -p <neelima_lib exe> \| grep "DLL Name"` | `comctl32.dll` imported |
| Manifest not embedded | `strings -el <exe> \| grep -ci common-controls` | `0` |
| Manifest selects v6 | `src-tauri/tests/app.manifest` | `<dependency>` on Common-Controls v6 |
| Sibling removed | rename `<exe>.manifest` away, run `<exe> --list` | exit `-1073741511` = `0xC0000139`, 0 stdout/stderr bytes |
| Sibling supplied by runner | `node scripts/test-rust.mjs --lib` | **358 passed / 0 failed**, exit 0 |
| Runner on focused module | `node scripts/test-rust.mjs --lib agent::tests` | **39 passed / 0 failed**, exit 0 |
| Harness patch log | `runner-lib.log` line 7 | `comctl32 v6 manifest written next to 0 test/binary exe(s).` (already written by the focused run) |

The `0 test/binary exe(s)` count is expected on the second run: the script rewrites a manifest
only when its bytes differ, so the previously patched files are left alone.

One incidental behavior worth recording: after deleting the sibling manifest and restoring the
same bytes **without relinking**, the already-built exe kept failing with `0xC0000139`; removing
and relinking the exe restored it. The script's build-then-patch order avoids this state. It is a
Windows image/SxS association quirk on an artifact, not a repository defect.

## Why the 3R-4E isolated run failed

The isolated acceptance copy used a bare:

```
cargo test --locked --manifest-path Cargo.toml --lib settings::tests
```

with its own target directory. That bypassed `scripts/test-rust.mjs`, so no sibling manifests
existed for the newly built lib test exe, and the loader aborted before the harness. Compilation
had succeeded; no test result was produced. The separate 12/12 settings harness result came from
a standalone shim and is unaffected by this failure.

So the earlier classification "unresolved full linked Rust runner failure" should be corrected:
the executable is not broken and the tests are not failing — the invocation omitted the
repository's Windows loader workaround.

## What is still true

- A bare `cargo test` in a **fresh** target directory will still abort on Windows. The supported
  command remains `npm run test:rust` (equivalently `node scripts/test-rust.mjs`).
- No guard prevents a future isolated run from bypassing the script and repeating this
  misdiagnosis. Options, not implemented because they are tooling decisions:
  - a `.cargo/config.toml` `[target.'cfg(windows)'] runner` that writes the sibling manifest and
    then executes the test binary, making bare `cargo test` work; or
  - leaving the documented wrapper as the only supported path and repeating the requirement in
    acceptance checklists.
- `cargo test --lib` in the working tree passes only because sibling manifests from prior
  runner runs are present; that is why the failure is intermittent across copies, not across
  code changes.

## Status impact

- The `0xC0000139` entry is no longer an unexplained blocker; it is a documented invocation
  requirement with a working supported path (358/358 through the runner).
- 3R-4E remains **partial**, unchanged: the browser-bridge approval path is deferred pending
  transport integration, and the corrected execution-check panel has not been re-verified
  natively.
- 3R-4B remains **implementation verified; native acceptance pending**.
- No UI, Rust source, security boundary or acceptance behavior was changed here. Build artifacts
  under `target/` were relinked during the A/B; they are ignored by Git, and all `.tmp/` evidence
  was preserved.

## Reproduction commands

```powershell
# Supported path (works from a clean target dir):
node scripts/test-rust.mjs --lib

# A/B on the loader requirement (artifact-level, no source change):
objdump -p target/debug/deps/neelima_lib-<hash>.exe | grep "DLL Name"
strings -el target/debug/deps/neelima_lib-<hash>.exe | grep -ci common-controls
# move <exe>.manifest away -> exe exits -1073741511 (0xC0000139) with no output
# restore/rebuild -> runner's manifest patch -> tests execute
```
