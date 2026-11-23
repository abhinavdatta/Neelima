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
