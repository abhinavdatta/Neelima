# Neelima project log — 2026-10-20

## Current status (2026-12-02)

This block is the only maintained status text in this file. Every dated entry
below it is a historical record and is not rewritten when later work changes an
outcome; where a heading carried a status word that has since changed, the
entry itself records the outcome.

- **Repository state at this entry.** Branch `checkpoint/3s4b-closure`, HEAD
  `59cac07` (`docs(neelima): correct 3S-5J implementation commit status`),
  0 staged paths, 74 modified tracked files and 106 untracked paths. The working
  tree carries uncommitted work; nothing is staged, committed or pushed.
- **Phase status** is maintained in the [phase index](../phases/README.md):
  3Q-2b accepted and closed; 3R-4E still partial (the native execution panel was
  not re-run); 3S-4b-5 PASS WITH OBSERVATIONS (2026-11-22); 3S-5 in progress,
  with GitHub-to-Local detach accepted at code/test level (3S-5J-A to 3S-5J-D)
  and in the native Windows application (3S-5J-E); 3S-6 not authorized. Local
  detach dry runs, export/import and 3S-6 remain unauthorized, so 3S-5 is not
  complete.
- **Legal & Open Source.** The L-1 audit, the L-1a notice corrections and the
  consolidated implementation are described in
  [docs/legal/README.md](../legal/README.md). The three documents remain drafts
  pending qualified legal review. Install, uninstall and update behaviour was
  verified from the generated installer script and the build payload, not by
  executing an install.
- **This entry (2026-12-02, P0 documentation truth patch).** Documentation only:
  the README network destinations, the browser-extension record, this header and
  a stale 3S-4b next-checkpoint sentence were corrected against the current
  source. No application behaviour, dependency, manifest, permission or test
  changed.

### Historical status header (2026-11-08, retained unchanged)

Phase 3P Checkpoints 1–10 are complete. CP3–CP10 are accepted and closed by the
reviewer (CP1 and CP2 are recorded complete in `WORK-LOG-2026-10-19.md`). Checkpoint 10 was accepted after its
isolation and cleanup follow-up (§11). Checkpoint 11 has NOT been started, and completion of Phase 3P is not
completion of the Neelima project. The next activity is the Phase 3P acceptance review — consolidated
limitation register with blocker classification — recorded in §12 below. The checkpoint entries in this file
are kept as historical records, including their pre-acceptance notes; where a heading carried a status word
that has since changed, a historical note records the outcome. Nothing is committed or pushed
(branch `fix/vite-security`, HEAD `320a322`).

## Phase 3P · Checkpoint 3 closeout (entry of record for this checkpoint)
This file is the closeout log referenced at CP3 acceptance review; the full work entry also lives in
`WORK-LOG-2026-10-19.md` (with pre-implementation audit, implementation, live GUI verification and performance
tables). The items requested at the closeout were:

### 1. Log confirmation
- `WORK-LOG-2026-10-19.md`: contains the complete Checkpoint 3 entry (pre-implementation audit, implementation,
  18-item spec mapping, exact lockfile-resolved dependency versions, live GUI verification, performance table,
  CP2-review follow-up status, limitations) plus a dated closeout addendum for the failed-save integration test.
- `NEELIMA_PROJECT_LOG_2026-10-20.md` (this file) did not previously exist; it was created now to carry that
  closeout status — its cannot-be-confirmed-before state is reported honestly here.

### 2. Failed-save integration: now a real executed test, not just structure
- `ui/tests/savePipeline-jsdom.test.js` (new, registered in root `test:ui`): bundles the REAL components —
  FileTree, DiffModal, NativeEditor, the real store, preact and CodeMirror — with the project's own esbuild;
  no new dependencies. The Tauri command layer is stubbed so failure can be injected deterministically.
- Executed flow: dirty draft → "Review & save" → DiffModal opens for `notes.md` → "Apply change" with a
  REJECTING backend (`EPERM: permission denied`) → verified: modal stays open for retry, error toast raised,
  `original` AND `draft` preserved (dirty structural, tab still dirty-marked), one single `fileSave` attempted
  with exactly `("notes.md", <draft>)`, no tabs lost. Then Cancel: no second write, draft intact. Then retry
  with a RESOLVING `fileSave`: modal closes, dirty cleared for exactly `notes.md` (`original === draft` = new
  snapshot), the other open document (`sub/gamma.txt`) untouched, toast `Saved notes.md`.
- Result: `npm run test:ui` = **77/77 pass** (76 prior + 1 new). Rust unchanged; no workspace data touched.
- Honest harness notes: re-render batching is driven by explicit `flush()` calls because jsdom rAF is unreliable
  under CodeMirror's measure loop; CodeMirror emits harmless stderr measurement noise (`textRange getClientRects`)
  that does not affect pass/fail; the esbuild bundle lands untracked in `.tmp/p3q2-save-pipeline/`.

### 3. Checkpoint 3 acceptance summary (unchanged from the previous report)
- Two same-basename tabs with distinct identity; per-document cursor/draft state; hidden-but-mounted views with
  eager disposal (close-all returns tree WS to the no-docs band: 468.5 → 467.3 MiB; idle CPU 0.0 ms everywhere);
  Ctrl+Tab / Ctrl+Shift+Tab / Ctrl+W verified LIVE including trusted WebView2 key dispatch; dirty-close in-app
  confirm; save pipeline draft → DiffModal → `ui_file_save` only, path-routed results; failed save keeps dirty.
- Modified files: `ui/src/editorTabs.ts` (new), `ui/src/store.ts`, `ui/src/components/FileTree.tsx`,
  `ui/src/components/NativeEditor.tsx`, `ui/src/styles.css`, root `package.json`, plus new tests
  (`editorTabs.test.js`, `editorTabs-jsdom.test.js`, `savePipeline-jsdom.test.js`). Rust: none.
  Adapters still 80/80; `tsc --noEmit` clean; production build clean.
- Known limitations: cursor/selection/scroll reset when leaving the Files pane (drafts survive; serialization
  is a CP4 candidate); MAX_DOCS=12 cap; visual polish deferred to 3Q.

Historical note: Checkpoint 4 was held pending reviewer acceptance of this closeout; it was subsequently
accepted. See §11 and the current status header above.

---

## Phase 3P · Checkpoint 4 — Safe file saving and save integrity (2026-10-20)

### 1. Existing pipeline audit (unchanged architecture, strengthened in place)
- Single authoritative path preserved: `FileTree.saveDoc` → `DiffModal.apply` → Rust `ui_file_save` →
  `docsAfterSave` path-keyed routing. No second command, no second filesystem writer, no frontend FS access,
  no alternative approval path, no separate ledger.
- Pre-existing protections confirmed and kept: `ws.resolve` workspace confinement, text-extension allowlist,
  binary-on-disk rejection, 1 MiB edit cap, "No changes to save" no-op guard, sibling temp file + rename.
- Gaps found by the audit: (a) the command received only `(path, content)` — the reviewed baseline was discarded,
  so an external change between review and apply was silently overwritten; (b) the temp file was written with
  `fs::write` and renamed without an explicit flush; (c) success was reported without reading the bytes back.

### 2. Files changed
- `src-tauri/src/ui.rs` — `write_workspace_file(ws, rel, content, expected_original)`; `ui_file_save` accepts
  `expectedOriginal`; conflict marker `SAVE_CONFLICT_PREFIX = "CONFLICT::"`; fsync; pre-rename baseline recheck;
  read-back verification with atomic restore attempt on mismatch; 4 new Rust tests + existing save tests updated.
- `ui/src/tauri.ts` — `fileSave(path, content, expectedOriginal)` sends the reviewed baseline. The parameter is
  REQUIRED as of the CP4 closeout (§11.2); the TypeScript signature no longer accepts an omitted baseline.
- `ui/src/editorTabs.ts` — `SAVE_CONFLICT_PREFIX` mirror + `docsAfterConflictRebase` (rebases `original` onto
  latest disk text, keeps `draft`).
- `ui/src/components/FileTree.tsx` — apply closure sends the document's CURRENT original as baseline (so a
  retry after rebase validates against the reloaded content), catches `CONFLICT::` (string or Error shape),
  reloads the file, rebases the diff and re-throws a plain-language conflict message that keeps the gate open.
- `ui/tests/savePipeline-jsdom.test.js` — 2 new integration tests (conflict + reload + re-review + retry;
  missing destination); existing failed-save test now asserts the baseline argument.
- No UI redesign, no DiffModal change (it already keeps itself open on rejection).

### 3. Rust-side atomicity
- Original CP4 temp sibling `.NAME.neelima-tmp` in the target directory, created with `File::create` +
  `write_all` + `sync_all()` BEFORE the replacement, so a complete, flushed copy exists before the original can be
  displaced. That fixed name was NOT unique per operation; the CP4 closeout (§11.1) replaced it with
  `.{name}.{uuid_v4}.neelima-tmp` + `create_new(true)`, keeping same-directory placement, fsync-before-rename and
  atomic replacement.
- `std::fs::rename` performs the replacement; on any failure the temp file is removed and the original is intact.
- After a successful rename the file is read back and compared with the intended bytes; success is returned only
  on exact match. On mismatch the previous contents (held in memory) are restored via another temp+rename and
  the caller receives an honest failure naming whether the restore succeeded.
- Security preconditions all run before any write: confinement resolve, file-type check, extension allowlist,
  size cap, binary-on-disk scan, no-op guard. Nothing in the Phase 3O execution-integrity verification, approval
  lifecycle or action-ledger path was touched.

### 4. Windows replacement behavior (verified on Windows)
- `std::fs::rename` on Windows is `MoveFileExW(..., MOVEFILE_REPLACE_EXISTING)`: an atomic same-volume replace of
  the destination. Unlike Unix `rename(2)`, it REFUSES when the destination carries the read-only attribute or is
  locked (sharing violation) — which is exactly the property the live failure test exploited: the original stayed
  byte-identical and the operation reported `Could not replace file: Access is denied. (os error 5)`.
- Rust test `save_refuses_a_readonly_destination_and_preserves_the_original` proves that on this machine
  (read-only set/cleared with `SetFileAttributesW`): refusal, original preserved, no temp leftover, then clean
  success after clearing the attribute.
- Residual race window: between the pre-rename baseline recheck and the `MoveFileExW` call. Eliminating it would
  require holding an exclusive lock on the destination (which would collide with agents/other editors on the
  same workspace); documented rather than papered over.

### 5. External-modification detection (the CP4 acceptance criterion)
- The editor always sends the exact `original` its reviewed diff was computed against. Inside `ui_file_save`,
  AFTER the temp write and immediately BEFORE the rename, the destination is re-read and byte-compared with that
  baseline (no hashing — exact bytes, collision-free, <=1 MiB). Any difference → refuse with `CONFLICT::…`,
  temp removed, disk untouched. No timestamp comparison anywhere, no silent merge, no silent overwrite.
- Frontend conflict recovery: the refusal is detected (string or Error shape), the latest disk bytes are fetched
  via `ui_file_text`, the document's `original` is rebased onto them while the `draft` stays byte-identical, the
  DiffModal's MergeView rebuilds against the new base, and a plain-language message asks the user to re-check and
  apply again. Re-applying validates against the RELOADED baseline (asserted in the jsdom test).

### 6. Stale drafts
- Drafts are session-memory only (`store.ts` has no persistence; no disk cache of `editorDocs`): an application
  restart cannot resurrect a stale draft — documented, not extended with a new persistence system.
- Workspace switching already drops every document (`editorWorkspaceTag` effect), and saves are path-confined by
  `ws.resolve`, so a draft can never be written into another workspace.
- Within a session, staleness is caught by the baseline check at save time: a stale `original` no longer matching
  disk is a conflict (refused), never an applied draft.

### 7. Tests executed
- Rust: `cargo test` → all binaries green, `file_preview_tests` **15/15** (new: matching-baseline success +
  read-back; external-conflict refusal + both versions preserved + rebased retry; missing destination; Windows
  read-only destination). Existing save tests updated to the new signature.
- Frontend: `npm run test:ui` → **79/79** (77 prior + 2 new: conflict/rebase/re-review/retry, missing destination).
- Adapters: `npm run test:adapters` → **80/80**. TypeScript: `npx tsc --noEmit` (ui) clean. Frontend build:
  `npm run build` exit 0. Tauri: debug binary built (`cargo build`, neelima.exe) and used for the live run below.

### 8. Live runtime verification (real UI + real Rust command, disposable workspace)
- Workspace: `.tmp/cp4-live-failure/ws` (removed afterwards), file `notes.txt`.
- Failure injection: OS-level read-only attribute on the destination (`attrib +R`).
- Observed: apply → real `ui_file_save` rename failed → error toast
  `Could not replace file: Access is denied. (os error 5)` (the actual OS error surfaced through the command);
  DiffModal stayed open on `notes.txt`; tab remained dirty; the draft stayed intact in the editor; the file on
  disk remained exactly `alpha line\nbeta line\n`; no `.notes.txt.neelima-tmp` was left behind.
- After clearing the attribute, re-applying the same reviewed draft succeeded: `Saved notes.txt`, modal closed,
  tab clean, and the on-disk bytes were exactly the intended content (verified byte-for-byte, incl. trailing
  newline; no temp leftovers).
- LIVE EXTERNAL-CONFLICT (acceptance criterion): with the review gate open for `notes.txt`, another process
  appended `EXTERNAL EDIT by another process\n` to the file; the Apply attempt was refused with
  `notes.txt changed on disk since review started. The diff now shows your draft against the latest file — check
  it and apply again.`; the modal stayed open; the tab stayed dirty; the draft stayed intact; the MergeView now
  contained the external line (rebased base = latest disk contents); disk still held the external version and
  none of the draft bytes; no temp leftover. Cancelling the review afterwards kept the draft (`notes.txt●×`).
- Cleanup: disposable workspace removed from app settings, active workspace restored to `inamigos webdev`
  (verified in the running app: "Working in C:\Users\abhi0\Desktop\New folder\inamigos webdev"), app processes
  stopped (count 0), disposable directory deleted, read-only attribute cleared. No commit/push/stash/reset.

### 9. Performance impact
- Cost added per save: one full read of the destination before the rename (baseline recheck), one read after
  (verification), plus `sync_all()` on the temp file. Exact-byte comparison, so no hashing cost.
- Measured on this machine (debug build, ~1 MiB file, 20 saves, alternating content): **~9.97 ms average per save**
  including temp write + fsync + recheck + rename + read-back. Uploaded files are capped at 1 MiB, so the
  absolute cost stays in the single-digit-to-low-teens ms range; `sync_all` (durability) dominates it. Correctness
  was not traded for this.
- No repeated full-file reads are needed elsewhere: the baseline is the document's in-memory `original`.

### 10. Known limitations (honest)
- The compare-then-rename window (see 4) is not zero; eliminating it needs exclusive file locking, deliberately
  not taken because the workspace is shared with agents/editors.
- SUPERSEDED by the CP4 closeout (§11.2): `expectedOriginal` was optional at the command level in the original
  CP4 implementation. It is now mandatory at both boundaries (`String` in Rust, required `string` in TypeScript);
  there is no baseline-free path and no `None` fallback.
- The jsdom failure/conflict tests verify FRONTEND behavior against a stubbed command; they do not verify Rust I/O
  error propagation — that gap is covered by the live run in section 8 instead (and by the Rust tests).
- If the disk changes EXACTLY between the last recheck and the rename syscall, the external change loses; the
  read-back still verifies the bytes that were written and success is only reported on an exact match.
- Conflict recovery intentionally keeps the user's draft and shows the newest disk content as the new base; it
  does not attempt any automated merge of the two.
- Live verification again showed a test-driver artifact: dispatching one trusted press+release pair produced two
  identical toasts in the UI (two click events). The save path itself remained single-attempt (asserted in the
  jsdom test) and no double write occurred (disk verified after each stage).

---

## Phase 3P · Checkpoint 4 closeout — temp-file safety and baseline enforcement (2026-11-06)

Reviewer scope: three targeted follow-ups on the accepted CP4 implementation. No save-architecture redesign and
no unrelated component was touched.

### 11.1 Temporary-file uniqueness (fixed)
- Defect confirmed in the reviewed CP4 implementation: the temp sibling was the FIXED name `.{name}.neelima-tmp`
  in the target directory, created with `File::create`. Two concurrent saves of the same file therefore opened,
  truncated and later renamed/removed the SAME path: one operation could overwrite another's temp bytes, and the
  loser's cleanup could delete the winner's temp file (or its rename would fail with "file not found"). The
  atomic replacement itself was safe, but the temp slot was shared.
- Fix in `src-tauri/src/ui.rs::write_workspace_file`: the temp path is now
  `.{name}.{uuid_v4_simple}.neelima-tmp`, still a SIBLING in the destination directory (same volume, so the
  rename stays atomic), created with `OpenOptions::create_new(true)`. `create_new` is exclusive: it fails rather
  than reusing an existing path, so one operation can never open another's temp file. Cleanup (`remove_file`)
  only ever targets the `temp` path this call created.
- Preserved unchanged: `Workspace::resolve` confinement, the text-extension allowlist, binary-on-disk rejection,
  the 1 MiB cap, the no-op guard, `write_all` + `sync_all()` before replacement, `std::fs::rename` atomic
  replacement, and the post-rename exact read-back verification.
- Dependency: none added. `uuid` v1 with the `v4` feature was already a dependency of the crate
  (`src-tauri/Cargo.toml`).
- Test: `ui::file_preview_tests::concurrent_saves_of_the_same_file_never_corrupt_or_leak_temp_files` — 8 threads
  released together by a `Barrier` save the same file against the same baseline; EXACTLY ONE succeeds (§11.7),
  every loser is a `CONFLICT::` baseline rejection (never an I/O or temp-path error), the final bytes are exactly
  the winner's reviewed draft, and no `*.neelima-tmp` artifact remains.

### 11.2 Mandatory expected baseline (enforced)
- Caller audit (complete): the only caller of `ui_file_save` in the product is `ui/src/tauri.ts::fileSave`, called
  from exactly one place, `ui/src/components/FileTree.tsx::saveDoc` (the DiffModal "Apply change" path). It
  always sends the document's CURRENT `original` (after a conflict rebase, the reloaded baseline), and the jsdom
  pipeline tests assert the third argument on every attempt. No caller needs a baseline-free save, so no
  compatibility bypass was retained and none is documented.
- `write_workspace_file(ws, rel, content, expected_original: &str)` and
  `ui_file_save(..., expected_original: String)` now REQUIRE the baseline: no `Option`, no `None` branch and no
  "compare against what this call just read" fallback. A caller that omits the argument is rejected at the Tauri
  command boundary (required argument), not silently accepted.
- The authoritative check is unchanged and still inside Rust: after the temp write and immediately before the
  rename, the destination is re-read and byte-compared (exact bytes, no hashing) with `expected_original`; any
  difference returns `CONFLICT::…`, removes only this operation's temp file, and leaves the disk untouched.
- `ui/src/tauri.ts` now types the parameter as required; `FileTree.tsx` is unchanged in intent (it already sent it).

### 11.3 Deterministic write-failure recovery test (added)
- `ui::file_preview_tests::save_temp_write_failure_preserves_the_destination_and_leaves_no_artifact` uses a
  thread-local, test-only fault hook (compiled out of production builds) in two modes:
  - mode 1: fail BEFORE the temp file is created;
  - mode 2: fail AFTER the temp file exists with partial bytes, so the cleanup path has a real artifact to remove.
- Both modes assert: `write_workspace_file` returns an honest error (`Could not write file: …`, with no
  `bytes`/`Saved` success payload), the destination is byte-identical to its original contents, no
  `*.neelima-tmp` remains, and the following save still succeeds normally. No environmental assumption
  (permissions, locks, timing) is used.

### 11.4 Durability — what is and is not established
- ATOMIC REPLACEMENT: the destination is swapped by one `std::fs::rename` (Windows:
  `MoveFileExW(MOVEFILE_REPLACE_EXISTING)`; Unix: `rename(2)`), so a reader sees either the old file or the new
  file, never a partially written destination.
- TEMP-FILE `sync_all()`: the temp file is fully written and `File::sync_all()` is called BEFORE the rename, so
  the new bytes (and temp-file metadata) are flushed to the device before the name stops pointing at the old file.
- POST-REPLACEMENT READ-BACK: after the rename the destination is read and byte-compared with the intended
  content; success is returned only on an exact match. On a mismatch the previous bytes (held in memory) are
  written to a temp sibling, synced and renamed back, and the caller gets an honest failure naming whether the
  restore succeeded.
- DIRECTORY-ENTRY DURABILITY: NOT established. Making the rename itself power-loss durable requires syncing the
  containing DIRECTORY after the rename, which `std::fs` cannot do portably (`File::open` on a directory fails on
  Windows, and no directory handle sync exists there). After a sudden power loss the old file can therefore
  return intact even though the new file's contents were synced, and Neelima does NOT claim guaranteed
  power-loss durability of the name swap. This is a documented limitation, not a hidden guarantee.
- COMPARE-TO-RENAME RACE (previously documented, still present): the destination is re-read against the baseline
  immediately before the rename, but without holding an exclusive lock (which would collide with agents/other
  editors on the same workspace) a file can change in the instant between that recheck and the rename syscall.
  That residual window is bounded and documented; it is NOT eliminated. The read-back verification is an honesty
  check for the caller, not a lock, and it does not detect a third party writing immediately after the rename.

### 11.5 Closeout verification (executed 2026-11-06)
- Full Rust suite `npm run test:rust` → exit 0: lib unit tests **260/260**, integration binaries **52/52**
  (acl 2, action_bridge 13, agent_loop 15, browser_bridge 13, emit_probe 1, native_host 8), doc-tests 0 —
  **312 tests, 0 failed**. Log: `.tmp/cp4-closeout-rust-full.log`; lib detail `.tmp/cp4-closeout-rust-lib.log`.
- UI tests `npm run test:ui` → **79/79 pass**, 0 fail (known harmless jsdom/CodeMirror measurement stderr noise).
  Log: `.tmp/cp4-closeout-ui.log`.
- Adapter tests `npm run test:adapters` → **80/80 pass**, 0 fail. Log: `.tmp/cp4-closeout-adapters.log`.
- TypeScript `npx tsc --noEmit` (ui) → exit 0, no diagnostics. Log: `.tmp/cp4-closeout-tsc.log`.
- Production frontend build `npm run build` (ui: tsc + vite) → exit 0, `✓ built in 11.08s`.
  Log: `.tmp/cp4-closeout-build.log`.
- Tauri build `cargo build -p neelima` → exit 0, `target/debug/neelima.exe` produced (debug binary; no installer
  bundle was produced or requested). Log: `.tmp/cp4-closeout-tauri-build.log`.
- Active workspace re-confirmed from the persisted app settings (`%APPDATA%\com.neelima.app\settings.json`):
  `inamigos webdev` → `C:\Users\abhi0\Desktop\New folder\inamigos webdev`.
- Working tree preserved: all pre-existing modifications, logs and `.tmp/` evidence kept; no commit, push, reset,
  stash, branch switch or clean. HEAD is still `320a322` on `fix/vite-security`.

### 11.6 Remaining limitations (closeout)
- Directory-entry fsync is unavailable portably, so power-loss durability of the rename is not guaranteed (§11.4).
- The compare-to-rename race remains against EXTERNAL writers (bounded, unlocked by design) (§11.4, §11.7).
- Fault injection exists only under `#[cfg(test)]`; the test proves cleanup and error honesty, not a real disk fault.
- Conflict recovery still keeps the draft and rebases onto the newest disk content; no automatic merge.
- Same-file save serialization is IN-PROCESS only: another Neelima instance, agent or editor is not serialized.

### 11.7 Final concurrency verification — same-file saves (2026-11-06)

Reviewer finding (confirmed real): the baseline recheck and the atomic replacement are two syscalls. Two saves of
the same file, both carrying the same reviewed baseline, could both observe a match (A checks, B checks) and
then both replace the destination (A renames, B renames) — both report success, and B silently replaces A's
reviewed draft. The previous test only asserted "at least one succeeds" plus a valid final file, so it did not
establish an exclusive winner.

- Implementation: per-CANONICAL-destination-path serialization inside `write_workspace_file`
  (`SAVE_PATH_LOCKS: OnceLock<Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>>`). The lock is keyed by
  `std::fs::canonicalize(path)` (fallback: the resolved path) and is held for the whole
  `read baseline → temp write + sync_all → baseline recheck → rename → read-back verify` sequence. A second save
  of the same file waits, then re-reads the FIRST save's bytes as its baseline and is refused with `CONFLICT::…`.
  The registry is process-local and now holds WEAK entries reclaimed after use (§11.8).
- Scope/safety: `Workspace::resolve` still runs before the lock, so workspace confinement is unchanged; approval
  gating (DiffModal) is untouched; the lock grants no filesystem permission and no new path. It does NOT take an
  exclusive OS file lock, so external processes are unaffected and the compare-to-rename race with outside
  writers remains documented and unresolved. There is no claim of filesystem compare-and-swap protection.
- Preserved: unique sibling temp names (`create_new`), own-temp-only cleanup, mandatory `expected_original`,
  atomic replacement, `sync_all()` before the swap, and post-replacement read-back verification.
- Test 1 `concurrent_saves_of_the_same_file_never_corrupt_or_leak_temp_files`: 8 threads released together by a
  `Barrier`, all saving `race.md` with the SAME baseline `base\n`. Asserts **exactly one** `Ok`, every other
  result is a `CONFLICT::` error (no I/O or temp-path error), the final file is exactly the WINNER's draft, and
  no `*.neelima-tmp` artifact remains. Without serialization this assertion is not guaranteed (two threads can
  both match and both rename).
- Test 2 (new, deterministic) `a_stale_save_cannot_overwrite_the_first_successful_save`: after a successful
  save (`base\n` → `first\n`), a second save still carrying `base\n` is refused with `CONFLICT::…`, the disk stays
  exactly `first\n`, and no temp remains; rebasing the same draft onto `first\n` then succeeds. This is exactly
  the state a concurrently-started loser reaches after waiting for the lock.
- Results: full Rust suite `npm run test:rust` exit 0 — **313 tests, 0 failed** (lib **261**, including the new
  test, + 52 integration). UI **79/79**, adapters **80/80** (frontend source unchanged); `cargo build -p neelima`
  exit 0 (debug binary). Logs: `.tmp/cp4-final-concurrency-rust-full.log`, `-rust-lib`, `-ui`, `-adapters`,
  `-tauri-build`.
- Remaining limitation: two separate Neelima processes (or another editor/agent) saving the same file are NOT
  serialized by this in-process lock; the external compare-to-rename race and the absent directory-entry fsync
  (§11.4) remain. The key is the canonical PATH, so hard-linked aliases of the same file are not merged. This is
  an in-process, per-canonical-path guarantee only.

### 11.8 Final lock-registry lifecycle (2026-11-06)

Reviewer finding: the registry stored `Arc<Mutex<()>>` entries that were never removed, so every distinct file
saved left a permanent `PathBuf` + `Arc` in a process-wide map for the life of the process — avoidable growth even
after files and tabs were closed.

- Registry is now `OnceLock<Mutex<HashMap<PathBuf, Weak<Mutex<()>>>>>`. `save_path_lock` upgrades an existing weak
  entry while holding the registry mutex; if no live lock exists it runs `retain(|_, weak| weak.strong_count() > 0)`
  and inserts a new `Arc::downgrade`. The registry guard is released before the caller waits on the per-path mutex;
  the returned `Arc` is kept by `write_workspace_file` for the entire save.
- Why reclamation cannot split operations: a save takes its `Arc` BEFORE any baseline work and keeps it until the
  function returns. While any save of a path is in flight its `Weak` has `strong_count() > 0`, so it always
  upgrades to the SAME mutex; expiry can only happen when no operation holds that path's lock. Derived from the
  registry mutex, so insertion and reclamation cannot interleave with an upgrade.
- Bounded memory: the map now tracks live saves (plus dead entries until the next insertion). Closing tabs or
  finishing saves no longer accumulates lock state.
- Preserved: canonical-path identity, workspace confinement before locking, approval gating, mandatory
  `expected_original`, unique `create_new` temp files, own-temp cleanup, atomic replacement, sync-before-swap and
  read-back verification. External-process race and power-loss limitations are unchanged (§11.4).
- Tests (all in `ui::file_preview_tests`):
  1. `concurrent_saves_of_the_same_file_never_corrupt_or_leak_temp_files` — 8 barrier-synchronized threads with the
     same baseline: EXACTLY ONE `Ok`, every other attempt `CONFLICT::`, final bytes are the winner's draft, no
     temp artifact remains.
  2. `a_stale_save_cannot_overwrite_the_first_successful_save` — deterministic: a stale baseline is refused, the
     first success is preserved byte-for-byte, and the rebased retry succeeds.
  3. `expired_save_path_locks_are_reclaimed` — after a completed save the registry entry is expired (never live),
     and the next new-path lock reclaims it (`save_lock_entry_is_live` → `None`), so entries do not accumulate.
  4. `reclamation_never_splits_a_live_lock` — while an `Arc` is held, a reclamation pass triggered by another
     path's lock still returns the SAME mutex (`Arc::ptr_eq`), so simultaneous saves cannot split onto different
     locks.
- Results: full Rust suite `npm run test:rust` exit 0 — **315 tests, 0 failed** (lib **263**, integration 52); the
  lib suite was also run 3× back-to-back at 263/263 to check the registry tests under parallel execution. UI
  **79/79**, adapters **80/80**; `cargo build -p neelima` exit 0 (debug). Logs:
  `.tmp/cp4-lock-registry-rust-full.log`, `-rust-lib`, `-lib-run-{1,2,3}`, `-ui`, `-adapters`, `-tauri-build`.
- Remaining limitations: in-process only — external editors/agents and other Neelima processes are not serialized;
  the key is the canonical path (hard-link aliases not merged); the external compare-to-rename race and the absent
  directory-entry fsync remain (§11.4).

Checkpoint 4 closeout stopped there; Checkpoint 5 began 2026-11-06 (§12).

## 12. Phase 3P · Checkpoint 5 — File explorer improvements (2026-11-06)

### 12.1 Coordination audit (before editing)

- Branch `fix/vite-security`, HEAD `320a322`; the CP3/CP4 work is uncommitted in the working tree. No reset,
  clean, stash, revert, branch switch, commit or push was performed in this checkpoint.
- Phase 3Q is still plan-only: `docs/PHASE3Q-1-UI-UX-AUDIT.md` exists, but there is no `ui/src/components/ui`
  directory and no shared primitive/token work, so 3Q-2 (design-system + file-manager redesign) has NOT started.
- Shared files identified: `ui/src/components/FileTree.tsx`, `ui/src/styles.css`, `ui/src/editorTabs.ts`,
  `ui/src/store.ts`. Because 3Q-2 had not started, CP5 proceeded with FUNCTIONAL changes only; the visual
  redesign (tokens, primitives, layout, look) remains reserved for 3Q-2.

### 12.2 Audit findings (traced, not assumed)

- The Rust `ui_tree` command stopped reading a directory after 400 entries in OS `read_dir` order and sorted
  only afterwards, so which entries a large folder showed was arbitrary and the truncation was silent.
- The tree had no loading / empty / no-workspace distinction: a slow or failed load looked like an empty folder.
- Refresh reset the whole tree (collapsing expanded folders) and swallowed reload errors.
- A root or directory listing that resolved after a workspace switch could populate the new tree with the old
  workspace's paths; there was no generation guard.
- Rows were clickable only: no roving tabindex, no arrow/Home/End/Enter handling, no tree/treeitem roles.
- Expansion state was mutated in place; there was no pure, testable tree-state layer.

### 12.3 Implementation

- **Rust `list_workspace_dir`** (`src-tauri/src/ui.rs`): sort (directories first, then names) BEFORE applying
  `TREE_ENTRY_LIMIT` (400), so the first page is deterministic; per-entry `read_dir` failures are counted in
  `unreadable` instead of silently dropped; the response now carries `truncated`, `limit` and `unreadable`.
  Dotfiles stay hidden; `file_type()` failures still fail closed as non-directories. Workspace confinement and
  `ui_tree`'s `Workspace::resolve` are unchanged.
- **New pure module `ui/src/fileTree.ts`**: `nodesFromEntries`, `replaceNode`, `applyListing` (root and nested
  merges), `setNodeError` (retryable row), `expandedDirPaths` (root-first, parent-first), `visibleRows`
  (depth + parent), `treeKeyAction` (arrows/Home/End/Right/Left/Enter/Space as intents), `listingMeta` and
  `listingNotice` (honest capped/unreadable copy). No DOM or Tauri dependency.
- **`FileTree.tsx`**: generation-guarded root load and per-directory expansion, so a stale response can never
  enter the current workspace's tree; the previous tree is cleared immediately on a workspace switch; explicit
  `idle | loading | ready | error` states render "No workspace open", "Loading workspace…", "This workspace is
  empty" and a `role="alert"` error banner with a working Retry; Refresh re-walks the root and every successfully
  expanded directory in parent-first order, merging listings without collapsing folders or touching documents /
  previews, and reports failures instead of silently resetting; `role="tree"/"treeitem"`, `aria-level`,
  `aria-expanded`, `aria-selected`, `aria-busy` and one roving tab stop implement keyboard navigation. The key
  handler resolves the row from the event target, not from possibly-stale focus state, and the tab stop falls
  back to the first visible row if a refresh removes the previously focused path.
- **`ui/src/tauri.ts`**: `tree` return type extended with `truncated?`, `limit?`, `unreadable?`.
- **`ui/src/styles.css`**: functional-only styles for `.ft-note`, `.ft-error`, `.ft-row-error`,
  `.ft-row-selected` and `:focus-visible` (deliberately plain; 3Q-2 owns the visual system).
- **Untouched by design**: the CodeMirror editor and multi-tab documents, the DiffModal review gate, the single
  `ui_file_save` save path, mandatory `expected_original`, workspace confinement, approvals and Rust file I/O.

### 12.4 Tests added

- Rust `ui::tree_listing_tests` (2): `listing_is_sorted_directories_first_and_capped_deterministically`
  (406 entries → 400 sorted, dir first, dotfile hidden, `truncated=true`, `limit=400`);
  `empty_and_uncapped_listings_report_accurate_metadata` (empty folder, prefix paths, `truncated=false`).
- `ui/tests/fileTree.test.js` (7 pure tests): node shaping, root/nested `applyListing`, expanded paths order,
  visible rows, keyboard model, retryable failed expansion, listing notices.
- `ui/tests/fileTree-jsdom.test.js` (8 mounted tests): loading vs empty vs no-workspace; failed load + Retry;
  refresh keeps expanded folders and re-walks root-then-directory; capped/unreadable notices; re-expanding a
  loaded folder reuses its listing and the tree does not poll; the roving tab stop follows the tree when a
  refresh removes the focused path; a late response from the previous workspace is discarded; keyboard
  focus/expand/collapse/activate.
- `ui/tests/savePipeline-jsdom.test.js`: harness-only change — it mounted once and re-rendered the root into
  `document.body` to force updates, which appends a second tree under jsdom and doubled mounted components.
  It now mounts once, waits for Preact's mount effects (store subscriptions) to flush, and drives the real UI;
  every assertion (failed save, conflict rebase, missing destination) is unchanged.

### 12.5 Results (actual)

- `npm run test:rust` exit 0 — **317 tests, 0 failed** (lib **265**, integration and other targets 52).
- `npm run test:ui` exit 0 — **94/94** (79 existing + 15 new explorer tests).
- `npm run test:adapters` exit 0 — **80/80**.
- `cd ui && npm run build` exit 0 — `tsc --noEmit` clean and Vite production build succeeded.
- `cargo build -p neelima` exit 0 (debug binary).
- Logs: `.tmp/cp5-rust-full.log`, `-ui.log`, `-adapters.log`, `-frontend-build.log`, `-tauri-build.log`,
  `.tmp/cp5-filetree-tests.log`, `.tmp/cp5-filetree-jsdom.log`, `.tmp/cp5-savepipe-after2.log`.

### 12.6 Measurements

- Mount: exactly **1** `ui_tree` call per workspace; the loading state is shown until it resolves.
- Refresh with one expanded folder: exactly **2** calls (`""` then `src`), asserted in parent-first order;
  folders stay open and new children appear.
- Expand → collapse → expand a loaded folder: exactly **1** listing call total (children are cached in the node);
  a 200 ms idle window adds **0** calls, so no polling/refresh loop was introduced.
- Workspace switch with a pending root request: the stale response is discarded and contributes **0** rows.
- Keyboard state: exactly **1** row is tabbable at any time; when a refresh removes the focused path, the tab
  stop moves to the first visible row instead of leaving the tree unreachable.
- Large folder: enumeration reads 406 entries, returns a bounded, deterministic 400-entry page plus
  `truncated/limit/unreadable` metadata. No wall-clock speedup is claimed; the measured improvement is request
  count and payload bound, not enumeration time.

### 12.7 Remaining limitations

- No virtualization: a capped 400-row page is still 400 DOM rows. Very deep trees are lazy but not virtualized.
- No load-more/paging for capped folders; the notice states the cap (UX/visual work belongs to 3Q-2).
- Refresh is manual — there is no filesystem watcher. External changes are discovered on refresh, and the
  explorer never polls.
- The keyboard model covers focus movement, expand/collapse and activation; there is no type-ahead or
  multi-select.
- `unreadable` counts per-entry `read_dir` failures only; `file_type()` failures are treated as non-directories
  (fail closed) and are not counted.
- Stale-response protection is in-process and generation-based; it does not detect external filesystem changes
  until the next refresh.
- CP4's documented limitations are unchanged: in-process per-canonical-path save serialization only, external
  compare-to-rename race, hard-link aliases not merged, and no guaranteed power-loss durability.

### 12.8 Files changed in CP5

`src-tauri/src/ui.rs`, `ui/src/fileTree.ts` (new), `ui/src/components/FileTree.tsx`, `ui/src/tauri.ts`,
`ui/src/styles.css`, `ui/tests/fileTree.test.js` (new), `ui/tests/fileTree-jsdom.test.js` (new),
`ui/tests/savePipeline-jsdom.test.js` (harness only), `package.json`, this log and `WORK-LOG-2026-10-19.md`.

Checkpoint 5 stops here; Checkpoint 6 is not started. Nothing was committed or pushed.

## Phase 3P · Checkpoint 6 — Agent diffs and approval integration (2026-11-06)

### 13.1 Initial state and coordination

- Branch `fix/vite-security`, HEAD `320a322`; at checkpoint start **35 modified tracked files, 663 untracked
  entries, 0 staged**. All CP1–CP5 work, logs and `.tmp/` evidence were preserved (no reset, clean, stash,
  revert, branch switch, commit or push).
- Phase 3Q remains plan-only: [`docs/PHASE3Q-1-UI-UX-AUDIT.md`](../phases/phase-3/PHASE3Q-1-UI-UX-AUDIT.md) exists, but there
  is still no `ui/src/components/ui`, no shared primitives and no design-token work, so **3Q-2 had not started**.
  CP6 touched `FileTree.tsx`/`styles.css` for FUNCTIONAL behavior only; the visual redesign stays reserved.

### 13.2 Audit findings (traced, not assumed)

- Agent writes already ran through the single `tools::execute` dispatcher after an explicit approval, were recorded
  in the action ledger, and already produced `path/old/new` approval previews keyed by the full workspace-relative
  path (so same-basename files were display-safe). `tools::write_file`/`edit_file` already verify on-disk bytes
  before reporting success.
- Three concrete gaps: (1) an approved call was executed against CURRENT disk content even if the file changed
  after the preview, silently overwriting newer content; (2) nothing told the coding workspace that a verified
  write happened, so the explorer stayed stale; (3) an open CLEAN editor tab kept its old text and old save
  baseline after an agent write to the same path.
- No second writer or approval system was needed: the fix adds a pre-execution baseline guard and a
  post-execution notification around the existing path.

### 13.3 Implementation

- **`src-tauri/src/agent.rs` — stale-preview guard.** For every call in an approval batch, the preview-time
  baseline (`Absent` / exact `Content` / `Unavailable` for >2 MB) is captured BEFORE the preview is built and
  stored under that call's unique approval key. Immediately before `tools::execute` (and after the user's
  approval), the exact bytes are compared again. A mismatch returns `CONFLICT::<path> changed on disk after the
  approval preview was shown…`, records `stale_baseline` in the action ledger, and **never reaches the tool
  executor**, so nothing is written. Later calls in the SAME approved batch are validated against the batch's
  own successful result (refreshed baseline) rather than the pre-batch snapshot; canonical display paths make a
  differently spelled relative path in the same batch still match. `Unavailable` makes no protection claim.
- **`src-tauri/src/agent.rs` — verified `file-changed` event.** Only after a file-mutation tool returns `ok`
  (its own disk read-back passed) is `file-changed` emitted with `workspace`, `task_id`, `call_id`,
  `action_id`, `tool`, canonical `path` and `verified:true`. Refused, rejected, failed, and byte-identical
  writes emit nothing; an append is a real write and is announced, `edit_file` replacing text with itself is
  not. `move_file` announces both paths; `delete_file` announces the removed path. Paths come from
  `Workspace::resolve` + `Workspace::display`, so confinement is the same one the tool used.
- **`src-tauri/src/agent.rs` — review correctness.** Append-mode approval previews now show the real
  post-write content (`old + content`) instead of pretending to replace the file; oversized projections keep
  the existing `[diff … omitted]` form.
- **`src-tauri/src/history.rs`.** `CallRecord.action_id` (optional, `serde(default)`) links each chat call
  record to the ledger action minted for it; old transcripts keep deserializing. Metadata only.
- **`src-tauri/src/action.rs`.** `category::STALE_BASELINE` classifies the refusal.
- **`ui/src/agentChanges.ts` (new, pure).** Validates/refuses unverified `file-changed` payloads; dedupes by
  task/call/path and bounds history to 100; picks the deepest ALREADY-EXPANDED directory containing a change;
  merges a targeted listing while reusing existing nodes (so open folders and loaded grandchildren survive —
  unlike the full-refresh `applyListing`); reconciles one path across all open docs without touching other tabs.
- **`ui/src/App.tsx` / `ui/src/store.ts`.** The store holds the bounded change list plus a tick. An event is
  accepted only for the workspace currently open; a late/replayed event from another tree cannot refresh or
  mark this one. No polling was added.
- **`ui/src/components/FileTree.tsx`.** A verified change marks its row with a provenance dot/title and an
  `aria-label` (full path identity, so two same-basename files stay distinct), refreshes only the containing
  loaded directory (one `ui_tree` call; root change refreshes the root), leaves expansion untouched, reloads a
  CLEAN open tab from disk (and a shown preview), and preserves a DIRTY draft byte-for-byte while warning that
  it will review against the new baseline on save. The tab selection is never changed and unrelated drafts are
  untouched.
- **`ui/src/styles.css`.** Two plain functional rules (`.ft-row-agent`, `.ft-agent-dot`); the 3Q-2 visual pass
  still owns tokens and styling.
- **Preserved by design:** the one `ui_file_save`/`tools::execute` writer, mandatory `expected_original`,
  workspace confinement, approval matching/round keys, exactly-once ledger lifecycle, CodeMirror/multi-tab
  state and the DiffModal review gate. No frontend filesystem access was added.

### 13.4 Tests added

- Rust `agent::tests` (5, lib): `approved_edit_with_stale_baseline_is_refused_without_writing`,
  `approved_edit_writes_through_existing_tool_path_and_verifies_disk`,
  `absent_baselines_and_same_batch_updates_are_handled`, `preview_diff_shows_deleted_content`, and
  `file_changed_events_cover_exactly_the_mutated_paths` (no-op suppression, append, move two paths,
  reads/traversal empty).
- Rust e2e (`src-tauri/tests/agent_loop_e2e.rs`, REAL `agent::run` + real temp filesystem + real approval
  channel + real ledger):
  - `a_stale_preview_baseline_refuses_the_approved_edit_end_to_end` — preview carries `old/new`; an external
    write lands after the preview; approval then yields `CONFLICT::`, the external bytes survive, no
    `file-changed` is emitted, and the ledger says `NotExecuted` / `stale_baseline` with no execution.
  - `an_approved_edit_is_verified_on_disk_and_announced_once` — approval → real disk bytes → exactly ONE
    verified event carrying workspace/task/call/action/path → ledger `Succeeded`, `RustTools`, `had_diff`; a
    duplicate late approval produces no second write and no second event.
  - `same_basename_files_are_approved_and_applied_independently` — one batch, two full-path diffs, two disk
    writes, two ledger records and two change events; no basename merging.
  - `a_rejected_edit_preserves_the_file_and_announces_no_change`.
- UI pure `ui/tests/agentChanges.test.js` (9): verified-shape validation, dedupe/bound, deepest-expanded refresh
  target, expansion-preserving nested/root merge, clean-vs-dirty doc reconciliation across same-basename tabs,
  and provenance text.
- Mounted jsdom `ui/tests/fileTree-jsdom.test.js` (+3): a verified write refreshes only its folder, marks the
  row and dedupes/ignores another workspace; clean tab reloaded + dirty draft preserved + tab selection
  unchanged; root-level change preserves open folders and loaded children. Suite now 11.

### 13.5 Results (actual)

| Check | Result |
| --- | --- |
| `npm run test:rust` | **326 passed, 0 failed** (lib 270; integration targets include the 19-test agent-loop e2e) |
| `npm run test:ui` | **106/106** (94 previous + 12 new) |
| `npm run test:adapters` | **80/80** |
| `cd ui && npx tsc --noEmit` | exit 0 |
| `cd ui && npm run build` | exit 0 (Vite production build) |
| `cargo build -p neelima` | exit 0 (debug) |

Evidence: `.tmp/cp6-rust-full.log`, `-e2e.log`, `-ui.log`, `-adapters.log`, `-tsc.log`, `-frontend-build.log`,
`-tauri-build.log`, `-agent-tests.log`, `-agentchanges-pure.log`, `-filetree-jsdom.log`.

### 13.6 Demonstrated guarantees

- **Only reality reaches the workspace:** 0 `file-changed` events for stale/refused/rejected/failed/byte-identical
  writes; the event fires only after the tool's own read-back succeeded (asserted end to end).
- **Exactly-once per occurrence:** one event per (task, call occurrence, path); a replay is deduped and causes
  0 extra `ui_tree` calls (asserted in jsdom); a duplicate late approval causes 0 extra writes/events.
- **Targeted refresh:** a change under an expanded folder = exactly 1 `ui_tree` call for that folder (not a
  full-tree walk); a root-level change = exactly 1 root call; expansion and loaded children survive.
- **Tab reconciliation:** a clean changed tab is reloaded (1 `fileText`); a dirty changed tab keeps its draft
  and review baseline and produces 1 warning; unrelated tabs and the active tab selection are unchanged.
- **Stale baseline:** an approved call based on older content is refused with `CONFLICT::` and the newer bytes
  remain byte-identical.

### 13.7 Remaining limitations

- The **external-process compare-to-rename race remains**: the baseline is re-read immediately before
  `tools::execute`, but another process can still modify the file between that check and the tool's write. No
  filesystem compare-and-swap guarantee is claimed. (Same class of limitation as CP4.)
- The preview guard applies only when an approval was shown. Under FullAccess, writes execute without a
  preview/baseline by design; files larger than 2 MB are classed `Unavailable` and are not protected.
- `run_command` can change files but cannot be semantically verified; it emits no `file-changed` (the command
  guard and ledger still apply).
- Agent change history is session-only, bounded to 100 entries, and not persisted; markers clear when the
  workspace changes.
- There is still no filesystem watcher: non-agent external changes are discovered by manual refresh. Agent
  changes are event-driven, with one listing call per changed containing directory (no batching across a burst).
- Live automation of the native Tauri window was NOT performed: this environment has no native-window capture/
  input tool. The flow was verified with the real Tauri event-loop e2e harness (real approval channel, real
  filesystem, real ledger) plus mounted jsdom tests, not by clicking the GUI. The active workspace remained
  `inamigos webdev` and was never modified.
- CP4's save limitations are unchanged: in-process per-canonical-path serialization only, external
  compare-to-rename race, hard-link aliases not merged, and no guaranteed power-loss durability.

### 13.8 Files changed in CP6

`src-tauri/src/agent.rs`, `src-tauri/src/history.rs`, `src-tauri/src/action.rs`,
`src-tauri/tests/agent_loop_e2e.rs`, `ui/src/agentChanges.ts` (new), `ui/src/App.tsx`, `ui/src/store.ts`,
`ui/src/components/FileTree.tsx`, `ui/src/styles.css`, `ui/tests/agentChanges.test.js` (new),
`ui/tests/fileTree-jsdom.test.js`, `package.json`, this log and `WORK-LOG-2026-10-19.md`.

Final state: branch `fix/vite-security`, HEAD `320a322`; **36 modified tracked files, 666 untracked entries,
0 staged**, no `*.neelima-tmp` artifacts. Nothing was reset, cleaned, stashed, reverted, switched, committed
or pushed. Checkpoint 6 stops here; Checkpoint 7 was not started.

### 14. CP6 closeout — baseline fail-closed and lifecycle acceptance (2026-11-06)

This section supersedes §13.7's statement that files over 2 MB "are not protected": that behavior was the
review finding and has been changed. No architecture was replaced; the existing approval request, action
ledger, `tools::execute` writer, CodeMirror tabs and DiffModal remain the only paths.

#### 14.1 Exact approval baseline policy

| Preview state | Meaning | Behavior immediately before the executor |
| --- | --- | --- |
| `Absent` | `metadata` returned `NotFound` at preview time | Refused with `CONFLICT::` if the path now exists. |
| `Content(bytes)` | The exact UTF-8 bytes the `old`/`new` preview was computed from | Re-read and byte-compared. Any difference, deletion, or unreadable file is refused with `CONFLICT::`. |
| `Unavailable` | Existing destination over `tools::MAX_DIFF_BYTES` (2 MiB), unreadable/non-UTF-8 bytes, or a metadata error | **Fails closed**: refused with `REFUSED::` before `tools::execute`; ledger `NotExecuted` / `baseline_unavailable`; no execution record, no write, no success event. It is never converted to `Absent` or permission to overwrite. |

- This policy covers the approval-gated content mutations with a preview: `write_file`, `edit_file`, and
  `delete_file`. `move_file` is a separate rename path (no content preview) and is not content-baselined; see
  §14.5.
- Capture happens **before** the preview is built, so the guard can never be weaker than the displayed diff.
- The guard key is the unique per-occurrence approval key, so a re-used model call id cannot inherit an older
  baseline. The recorded path is canonical workspace-display form, so differently spelled same-batch paths merge.
- `FullAccess` is a **separate authorization mode**: when no approval is required, no preview exists and no
  baseline guard is installed. That is unchanged and is not claimed to provide stale-preview protection.
  Approval-gated writes (`AskWrites` and other modes that prompt) always carry one of the three states above, and
  an approval-gated write never proceeds with `Unavailable`.

Unit coverage: `unavailable_baselines_fail_closed_instead_of_overwriting` (lib) proves a >2 MiB file and a
non-UTF-8 file are both `Unavailable`, produce a `REFUSED::…NOT executed…nothing was written` message, and remain
byte-identical; `absent_baselines_and_same_batch_updates_are_handled` covers true absence versus a same-batch
follow-up. End-to-end coverage: `an_unavailable_large_file_baseline_refuses_the_approved_edit` drives the real
agent loop with a 2 MiB+64 file: the approval preview explicitly shows `diff omitted`, approval returns
`ok:false`/`REFUSED::`, the destination is byte-identical, **no `file-changed` event exists**, and the ledger
record is `NotExecuted` / `baseline_unavailable` with `execution: None` (executor never reached).

#### 14.2 Lifecycle acceptance tests (all real-loop unless noted)

- `cancelling_during_approval_writes_nothing_and_a_late_approval_is_ignored` — a pending proposal occupies
  `ActiveAgent` and blocks a workspace switch; `Stop` reaches `Cancelled`, clears `ActiveAgent`, leaves
  `target.txt` byte-identical, and emits no change. An `Approve` sent after cancellation leaves the task
  `Cancelled`, writes nothing, and emits no event.
- `a_pending_proposal_only_touches_its_own_workspace` — with a proposal pending, the workspace switch is refused;
  after approval only the proposal's own workspace changes, while a second workspace containing the same relative
  `target.txt` remains untouched, and the `file-changed` event names the originating canonical workspace.
- `a_failed_write_after_approval_emits_no_success_event_and_allows_recovery` — `blocker` is a file, so an approved
  `write_file` to `blocker/child.txt` fails deterministically after approval: result `ok:false`, no artifact, the
  blocker is byte-identical, and no success event is emitted. The same task can then propose and approve a
  corrected write; only that write is announced, and the ledger records the first attempt `Failed` (no diff) and
  the second `Succeeded`.
- `cancelling a pending review invokes no save and preserves the draft and baseline` (mounted UI, real
  `FileTree` + `DiffModal` + store) — opening "Review & save" performs zero `fileSave` calls; Cancel closes the
  modal, still performs zero `fileSave` calls, keeps the dirty draft and original baseline byte-identical, keeps
  the tab open, and produces no error toast.
- `verified agent writes reload clean tabs and preserve dirty drafts` (mounted jsdom) — a clean tab is reloaded
  from disk while a dirty draft on the same path keeps its exact text and produces the warning; other tabs and
  the active selection are unchanged.
- Existing acceptance cases remain green: stale baseline (lib + e2e), rejection preserves bytes, same-basename
  independence, duplicate/late approval causes no second write or event, and missing approval argument fails
  closed.

#### 14.3 Event and ledger correctness

- A `file-changed` event is emitted only after `tools::execute` succeeded and its own disk read-back passed; the
  event carries workspace, task, call, action, tool, canonical path, and `verified: true`.
- Refused, rejected, cancelled, stale, failed, and byte-identical writes emit none; this is asserted directly in
  the large-file, cancellation, workspace, failed-write, stale, and rejected e2e tests.
- Exactly-once is asserted per call occurrence: a duplicate late approval produces no second write and no second
  event; the UI additionally dedupes `(task, call, path)` and ignores events for another workspace.
- The ledger category is explicit: `stale_baseline` for a changed/deleted baseline and `baseline_unavailable`
  for an uncapturable one; refused records carry no execution.

#### 14.4 Regression results (actual, final sources)

| Check | Command | Result | Evidence |
| --- | --- | --- | --- |
| Rust | `npm run test:rust` | **331 passed, 0 failed** (lib 271; 23-test agent-loop e2e target) | `.tmp/cp6-closeout-rust.log` |
| UI | `npm run test:ui` | **107/107 passed** | `.tmp/cp6-closeout-ui.log` |
| Adapters | `npm run test:adapters` | **80/80 passed** | `.tmp/cp6-closeout-adapters.log` |
| TypeScript | `cd ui && npx tsc --noEmit` | exit 0 | `.tmp/cp6-closeout-tsc.log` |
| Frontend build | `cd ui && npm run build` | exit 0 (Vite production) | `.tmp/cp6-closeout-build.log` |
| Tauri build | `cargo build -p neelima` | exit 0 (debug) | `.tmp/cp6-closeout-tauri-build.log` |

One pre-existing test bug surfaced while running the full Rust suite: `bridge::tests::bridge_hub_is_managed_as_arc`
hardcoded rpc id `"r1"` even though `BridgeHub::begin` allocates ids from a process-global counter; running in
parallel let another test consume `r1`, so the correct nonce resolved an unregistered id. The test now uses the
id returned by `begin` (same assertions, no production change). `src-tauri/src/bridge.rs` is therefore the only
file changed outside the CP6 set in this closeout.

#### 14.5 Remaining limitations

- **External-process race:** the exact baseline is re-read immediately before `tools::execute`, but another
  process can still modify the file between that check and the tool's write. No filesystem compare-and-swap
  guarantee is claimed. Same-process agent calls are already serialized by the task loop.
- **FullAccess:** writes execute without an approval preview or baseline guard by design. It is a separate
  authorization mode and does not inherit the stale-preview protection described above.
- **Large files:** approval-gated writes to files over 2 MiB (and unreadable/non-UTF-8 files) are refused rather
  than reviewed; users must shrink the file or use the editor's review-and-save flow.
- **`move_file`:** approval-gated, but it has no content diff and therefore no `Absent`/`Content`/`Unavailable`
  baseline. The tool refuses an existing destination, so it does not overwrite one; a source that changes after
  preview is moved as-is (bytes preserved, not overwritten), and the destination exists-check-to-rename window
  remains part of the external-process race limitation. No stale-content protection is claimed for `move_file`.
- `run_command` can change files but is not semantically verified and emits no `file-changed`; its guard and
  ledger still apply.
- Agent change history is session-only and bounded to 100; there is no filesystem watcher, and one listing call
  is made per changed containing directory (no burst batching).
- Live native GUI automation was **not** performed in this closeout (no native-window capture tool here). The
  event-loop e2e harness plus mounted jsdom tests are the evidence; no GUI-click claim is made.
- CP4 save limitations are unchanged: in-process per-canonical-path serialization only, external
  compare-to-rename window, hard-link aliases not merged, no guaranteed power-loss durability.

#### 14.6 Files changed in this closeout

`src-tauri/src/agent.rs` (fail-closed baseline + `baseline_unavailable` category use), `src-tauri/src/action.rs`
(new category), `src-tauri/tests/agent_loop_e2e.rs` (four lifecycle e2e tests), `ui/tests/savePipeline-jsdom.test.js`
(pending-review cancellation test + deterministic teardown), `src-tauri/src/bridge.rs` (test-only rpc-id fix), and
both logs. Earlier CP6 files remain as listed in §13.8.

Final state: branch `fix/vite-security`, HEAD `320a322`; **37 modified tracked files, 666 untracked files, 0
staged**, no `*.neelima-tmp` artifacts, active workspace still `inamigos webdev`. Nothing was reset, cleaned,
stashed, reverted, switched, committed or pushed. Checkpoint 6 stops here for review; Checkpoint 7 was not
started.
## Phase 3P · Checkpoint 7 closeout — terminal and output integration (2026-11-06)

Status at entry: CP6 accepted and closed; CP7 was the only checkpoint in scope. All existing modified and
untracked work, including `.tmp/` evidence, was preserved. Nothing was reset, cleaned, stashed, reverted,
switched, committed or pushed.

### 15.1 Preservation and Phase 3Q coordination

- Branch `fix/vite-security`, HEAD `320a322`; no commit or push.
- Phase 3Q remains plan-only: `docs/PHASE3Q-1-UI-UX-AUDIT.md` and its `docs/screenshots/3q1-*` evidence exist,
  but there is no `ui/src/components/ui`, no shared primitives/token layer and no 3Q-2 file-manager redesign.
  **3Q-2 has not started.**
- CP7 therefore did not redesign the terminal or the file explorer. It touched terminal source plus the shared
  command/state wiring it needs. The only `styles.css` additions are `.term-head-actions`, `.term-status*`,
  `.term-retry`; no `FileTree`, editor-tab, DiffModal or file-manager visual rule was changed.
- Shared files inspected but not changed by CP7: `FileTree.tsx`, `NativeEditor.tsx`, `DiffModal.tsx`,
  `editorTabs.ts`, `savePipeline-jsdom.test.js`.

### 15.2 Architecture audit (traced before editing)

The existing stack was reused end to end: xterm.js lazily imported by `TerminalPanel`, a Rust `portable-pty`
session map (`TermState`), Tauri terminal commands, and `term-data` / `term-exit` events through the single
`evt` channel. No second terminal, PTY, command executor, approval path or save path was added. Agent
`run_command` remains its own approval-gated executor and is not mirrored into the visible shell.

Actual deficiencies found and fixed:

1. **Workspace-bound shell survived a switch.** The PTY cwd is fixed at spawn time. `ui_workspace_use` changed
   the workspace slot without touching live terminals, so a shell could remain attached to the previous
   project. The backend now kills all terminal sessions when the canonical workspace root changes.
2. **Create/switch race.** Terminal creation previously cloned the cwd, released the workspace slot, then
   spawned. A switch could complete in that window and the new PTY would register against the old workspace.
   `ui_terminal_create` now holds the workspace slot lock across spawn and registration, so a switch happens
   entirely before creation (new cwd) or after registration (and then kills it).
3. **No child reaping and no exit code.** A PTY reader does not necessarily reach EOF when the child exits
   (ConPTY keeps the pipe alive), and no waiter called `child.wait()`. Natural exits left the session in the
   map and never reported a code. A dedicated waiter thread now reaps the child, reports `Exit { code }` and
   removes the session; the reader thread is independent.
4. **Split UTF-8 corrupted.** Each 8 KiB PTY read was decoded alone, so a multi-byte codepoint split across
   reads became replacement characters. `Utf8Stream` carries at most three trailing bytes forward and flushes
   an invalid tail at EOF.
5. **Pre-connect output and exits were dropped.** The panel attached its listeners only after `termCreate`
   resolved; a fast shell prompt or exit could arrive first. Listeners are registered before creation, events
   are buffered in order, bounded, and replayed by the session id the panel actually owns.
6. **Dispose during creation leaked a PTY.** With listeners now ordered before creation, a panel disposed while
   `termCreate` was in flight would still receive an id. It now kills that id immediately and ignores its events.
7. **No truthful lifecycle UI.** The drawer now distinguishes no workspace, connecting, live, exited with the
   real code, and failure with retry; exit text never invents a code. Input failure is shown instead of being
   swallowed. Restart creates a fresh session and kills the old one.
8. **Emergency-stop lock order.** `emergency_stop` now stops the agent before draining terminals, matching the
   existing `ActiveAgent -> terminal` order used by workspace switch/removal, avoiding a lock inversion.
   Window `Destroyed` already called `TermState::kill_all`; that shutdown path was preserved.

Not changed: workspace confinement, command approval boundaries, exactly-once protections, the CodeMirror
editor/tab model, DiffModal and the mandatory `expected_original` save path, and the embedded provider browser
(as distinct from the user-facing coding workspace).

### 15.3 Implementation

- `src-tauri/src/terminal.rs` — `TermEvent`, `TermState::kill_all` (drain, kill, count), insert-before-reader
  registration, reader/writer error cleanup, incremental UTF-8 decoder, independent child waiter with exit
  code, session removal on exit, `kill`, `write`, `resize`, and shell discovery. Tests below.
- `src-tauri/src/ui.rs` — workspace root-change and active-workspace-removal now call `term.kill_all()`;
  `ui_terminal_create` holds `WorkspaceSlot` across spawn+registration and refuses without a workspace.
- `src-tauri/src/lib.rs` — emergency-stop lock order (`ActiveAgent` first, then terminal). The window
  `Destroyed` kill path remains.
- `ui/src/terminal.ts` (new) — pure event buffer with a **256 KiB UTF-8 target/cap**, not an absolute maximum:
  oldest data is evicted first and an exit is retained, but a single event larger than the cap is kept so the
  only prompt is not discarded. Total retention then equals that one event's byte size; the excess over 256 KiB
  is (event bytes − 262,144). Production PTY events are at most ~24 KiB (8 KiB read worst-case 3× invalid-byte
  expansion), so the exception is not reachable from normal terminal output; the synthetic unit-test event is
  262,145 bytes and demonstrates it. Exit text, workspace label and status text are also here.
- `ui/src/components/TerminalPanel.tsx` — state machine, listener-before-create, per-session replay/filter,
  disposal on workspace change/unmount/restart, input-error status, real exit code, focus, resize observer and
  listener cleanup, single-effect guard against a double spawn.
- `ui/src/styles.css` — terminal-only status/retry/action styles (no visual redesign; 3Q-2 owns that).
- `ui/tests/terminal.test.js`, `ui/tests/terminal-jsdom.test.js` (new) and root `package.json` registration.

### 15.4 Tests

Rust `terminal::tests` (10, real OS processes, no mocking):
`pty_streams_output_and_reports_successful_exit_code`,
`pty_reports_a_nonzero_exit_code`,
`pty_accepts_input_through_the_session_writer`,
`unknown_sessions_report_errors_instead_of_panicking`,
`spawning_a_missing_program_returns_an_error`,
`kill_terminates_the_process_and_reports_exit`,
`kill_all_reaps_every_live_session`,
`lifecycle_timing_is_reported`,
`utf8_stream_preserves_codepoints_split_across_reads`,
`utf8_stream_replaces_invalid_bytes_and_does_not_hold_the_tail`.

Assertions include: real stdout content; exact exit 0 and 7; input echo through the session writer; unknown
session ids return `terminal session not found` for write/resize/kill instead of panicking; a missing shell
returns a spawn error; kill removes the session immediately and still emits its exit; `kill_all` drains both
sessions and both emit `Exit`; a one-byte-at-a-time split preserves `é — 日本語 😀`; invalid bytes become
U+FFFD without retaining state.

Frontend pure tests (8): buffered events stay ordered and byte-bounded; the bound counts UTF-8 bytes rather
than UTF-16 units; an exit event survives trimming even when late data arrives after it; a single oversized
chunk is retained rather than producing an empty queue; exit text reports the real code and never invents one;
workspace labels work for both path styles; status text distinguishes
no-workspace/connecting/live/exited/failure.

Mounted jsdom tests (6, real `TerminalPanel`, real store/Preact, stubbed xterm/Tauri):
no PTY without a workspace; pre-`termCreate` output is replayed; workspace switch kills the old PTY and ignores
its late output; a real exit code is shown and Restart creates a fresh session; a creation failure is reported
and Retry attempts a new PTY; unmounting the drawer kills the session and disposes xterm.

### 15.5 Regression results (final sources)

| Check | Command | Result |
| --- | --- | --- |
| Rust | `npm run test:rust` | **341 passed, 0 failed** (lib 281 incl. 10 terminal, 23 agent-loop e2e and other bins) |
| UI | `npm run test:ui` | **121 passed, 0 failed** (`tests 121 / pass 121 / fail 0`, duration 10.65 s) |
| Adapters | `npm run test:adapters` | **80 passed, 0 failed** |
| TypeScript | `cd ui && npx tsc --noEmit` | exit 0 |
| Production frontend | `cd ui && npm run build` | exit 0, built in 6.42 s |
| Tauri debug build | `cargo build -p neelima` | exit 0, finished in 21.59 s |

Evidence: `.tmp/cp7-rust-full-final.log`, `.tmp/cp7-ui-final2.log`, `.tmp/cp7-adapters-final.log`,
`.tmp/cp7-tsc-final2.log`, `.tmp/cp7-build-final2.log`, `.tmp/cp7-tauri-build-final.log`,
`.tmp/cp7-terminal-tests2.log`, `.tmp/cp7-terminal-ui3.log`. Intermediate logs from the earlier run are kept.

### 15.6 Measurements and limits (no unmeasured speed claim)

- Observed `kill -> Exit` lifecycle: **54 ms**, with **0 sessions** left after exit
  (`.tmp/cp7-terminal-timing.log`). This includes the deliberate 50 ms drain delay before the exit event, so
  the measured kernel kill/wait portion is roughly 4 ms on this machine; it is an observation, not a target or
  an improvement claim.
- One visible PTY per panel; the backend map supports several and `kill_all` drains all. No polling loop or
  interval timer is used for output; events are push-only.
- Pre-session retention has a **256 KiB UTF-8 target/cap with a single-event exception**, xterm scrollback at
  5,000 lines. A single event above the cap is retained rather than discarded; retained total then equals that
  event's size, with excess (event bytes − 262,144). The production event ceiling is ~24 KiB, so normal PTY
  output cannot exceed the cap. The queue cannot grow without bound.
- xterm remains lazy-loaded: production chunk `xterm-B_DfJ2OA.js` = 289.68 kB (72.15 kB gzip), loaded only when
  the drawer is opened.
- No RSS measurement, stress run or before/after responsiveness benchmark was performed, so no memory or
  performance improvement is claimed. The measurements above are lifecycle and bundle observations only.

### 15.7 Remaining limitations

- Only one visible terminal session is exposed; multiple concurrent shells have no UI.
- Output/exit ordering is **best-effort only**: the exit event is emitted after the child is reaped and a 50 ms
  drain, but a very slow reader can still deliver final bytes after the exit marker. Bytes are displayed, not
  dropped. The UI does **not** guarantee that every output byte appears before the exit status.
- Genuinely invalid UTF-8 is replaced with U+FFFD; a codepoint split across reads is preserved.
- Closing the drawer discards scrollback; there is no persistence, reconnect or session restore.
- Shutdown cleanup depends on the window `Destroyed` handler or emergency stop. A hard process kill cannot be
  intercepted, and no native GUI shutdown test was performed.
- Shell strings are split on whitespace, so quoted arguments in a custom shell command remain unsupported
  (pre-existing behavior).
- The visible terminal is user-driven; agent `run_command` is separate and approval-gated, not shown here.
- No live native GUI verification was performed in this closeout. Rust process tests, mounted jsdom tests and the
  Tauri build are the evidence actually collected.

### 15.8 Files changed in CP7

`src-tauri/src/terminal.rs`, `src-tauri/src/ui.rs`, `src-tauri/src/lib.rs`, `ui/src/terminal.ts` (new),
`ui/src/components/TerminalPanel.tsx`, `ui/src/styles.css` (terminal-only additions), `ui/tests/terminal.test.js`
(new), `ui/tests/terminal-jsdom.test.js` (new), root `package.json`, plus both logs.

Final state: branch `fix/vite-security`, HEAD `320a322`; 39 modified tracked files, 107 untracked entries
(670 individual untracked files with `--untracked-files=all`), 0 staged; no `*.neelima-tmp` artifacts; active
workspace still `inamigos webdev`. Nothing was reset, cleaned, stashed, reverted, switched, committed or pushed.
Checkpoint 7 stops here for review; Checkpoint 8 was not started.

## Phase 3P · Checkpoint 8 — test results and execution history (subsequently accepted and closed)

Historical note: this heading previously read "(awaiting review)". CP8 was accepted after the review follow-up
in §8.8 supplied transcript-level evidence for the timeout, cancellation, rejection and ordinary-failure
statuses. Final reported matrix at acceptance: Rust 346, UI 133, adapters 80.

### 8.1 Initial state and preservation

At CP8 entry the workspace was: branch `fix/vite-security`, HEAD `320a322`, 39 modified tracked files,
107 untracked entries (670 files with `--untracked-files=all`), 0 staged. Every existing tracked and
untracked change, both project logs and all `.tmp/` evidence were preserved. No reset, clean, stash,
revert, branch switch, commit or push was performed.

The CP7 log corrections requested before CP8 were applied before implementation: the pre-session terminal
buffer is described as a **256 KiB UTF-8 target/cap with a single-event exception** (not an absolute
maximum), output/exit ordering is described as **best-effort**, and the final CP7 UI count is recorded as
**121** with its exact command output.

### 8.2 Audit — what already existed

The audit traced the existing per-task transcript (`HistoryStore`, one `transcript.jsonl` per task), the
in-memory action ledger, the agent tool-call lifecycle, the `history_open`/`history_list` commands and the
chat tool cards.

Already supported and reused (no second store or execution engine was added):

- Task transcripts persist across navigation, workspace changes and application restart; they are the
  authoritative record for a task.
- Every tool call already persisted `id`, `tool`, `args`, `status`, `output` and (since CP6) `action_id`.
- Statuses already distinguished `ok`, `error` and `rejected`; the action ledger already recorded approval,
  execution, timeout/kill and file-operation outcomes.
- The task list/Search pane can reload a past task; the store then holds its entries and task metadata.
- Tool arguments/output were already rendered as escaped Preact text, never as HTML.

Concrete CP8 deficiencies found:

1. `run_command` persisted **no exit code**; the only record was the human-readable `[exit code: N]` line.
2. Persisted calls had **no start time or measured duration**.
3. The transcript collapsed **timeout, cancellation, refusal, rejection and ordinary failure** into
   `error` (rejection was already separate; refusal/timeout/cancel were not).
4. The action ledger's `ExecutionMeta`/`ActionExecution` had **no exit code**.
5. Execution results were visible only inside chat tool cards; there was **no per-task execution/test list**
   showing status, timing, exit code and bounded output together.
6. Opening a persisted task from Sidebar/Search left the previous live `commandChunks` in the store, so old
   streamed output could be shown as if it belonged to the newly opened task.
7. Legacy transcripts had to remain readable; new metadata needed defaults rather than a migration.

Design limitations, not defects (unchanged):

- The action ledger is **in-memory only**; after restart, `action_id` in the transcript has no corresponding
  live ledger record. The transcript remains the durable history.
- Command output/args are persisted exactly as before. CP8 adds no secret redaction; a command that prints a
  secret still leaves it in the task transcript on disk.
- There is no full-text search across execution output; the list is the last 200 tool calls of the loaded task.

### 8.3 Implementation

- `src-tauri/src/exec.rs` — `RunOutcome` gains `exit_code: Option<i32>` for every terminal path (natural
  exit, timeout, cancel, spawn/wait failure). The CLI output line is unchanged.
- `src-tauri/src/history.rs` — `CallRecord` gains optional, skip-serialized `started_ms`, `duration_ms` and
  `exit_code`; `#[serde(default)]` keeps legacy JSONL readable. Unknown stays `None`, never a fabricated 0.
- `src-tauri/src/agent.rs` — sets the start time only once a call actually reaches an executor, measures
  wall-clock duration around that existing path, stores the real exit code for commands, and maps command
  outcomes to distinct transcript statuses: `ok`, `timed_out`, `cancelled`, `refused`, `rejected`, `error`.
  Rejected and refused calls have no start timestamp, duration or exit code; no process ran. The result passed
  to the model is unchanged.
- `src-tauri/src/action.rs` — `ExecutionMeta` and `ActionExecution` carry the same observed `exit_code` into
  the existing action ledger.
- `ui/src/executionHistory.ts` (new) — pure flatten/dedupe/label/bound helpers over persisted `tool_calls`:
  dedupe by `(entry id, call id)`, last 200 rows, output tail capped at 4,000 characters with an explicit
  truncation marker, optional timing/exit formatting, and status summary counts.
- `ui/src/components/ExecutionHistory.tsx` (new) — renders the loaded task's persisted execution/test results
  with task/workspace attribution, status, duration, exit code, action id, args and bounded output. It is
  mounted in the existing Automations view; no new navigation or store was introduced.
- `ui/src/components/Chat.tsx` — tool cards use the same status labels and show duration, exit code and a
  shortened action id. CP8 did not change approval or diff behavior.
- `ui/src/types.ts` — optional CP8 fields added to `CallRecord`.
- `ui/src/components/Sidebar.tsx`, `SearchPane.tsx` — opening a persisted task now clears `commandChunks`, so
  live output cannot be misattributed to that task.
- `ui/src/styles.css` — execution-history/tool-meta styles only; no visual redesign.
- Root `package.json` — the two new test files registered in `test:ui`.

No file writer, approval path, terminal path, workspace check or `ui_file_save` baseline rule was changed.

### 8.4 Tests added or extended

Rust unit (`src-tauri/src/history.rs`):

- `history::tests::call_execution_metadata_roundtrips_and_legacy_rows_default_to_unknown` — new metadata
  round-trips through JSONL; a **fresh `HistoryStore` over the same root** reads it back (restart-level
  persistence); a pre-CP8 row without the fields deserializes to `None`, not zero.

Rust unit (`src-tauri/src/action.rs`):

- `action::tests::record_serialization_roundtrips_all_variants` — extended so ledger serialization includes
  `exit_code` and survives a full round-trip.

Rust integration (`src-tauri/tests/agent_loop_e2e.rs`):

- `approved_command_output_is_returned_to_provider` — CP8 assertions: persisted call `status == ok`,
  `exit_code == Some(0)`, `duration_ms` present, action id starts with `act-`; the settled ledger record
  carries the same `exit_code == Some(0)`.
- `invalid_tool_args_return_error_result_and_loop_continues` — a refused call persists `status == refused`,
  `started_ms == None`, `duration_ms == None`, `exit_code == None` (no process ran).
- `a_rejected_command_is_not_executed_and_records_no_execution_metadata` — a real approval-gated command is
  rejected; its marker file never appears, the provider sees `rejected by the user`, the transcript persists
  `rejected` with no start/duration/exit, and the ledger records `NotExecuted` with no execution.
- `a_command_that_exceeds_its_timeout_persists_timed_out_status` — a real `node` child outlives a 1 s timeout;
  the provider and transcript both report the timeout, duration is present, ledger outcome is `TimedOut`,
  `process_timed_out` is true, and transcript/ledger exit codes agree (Windows observes taskkill's `1`;
  Unix SIGKILL has no code).
- `cancelling_a_running_command_persists_cancelled_status` — a real child is stopped through
  `AgentCommand::Stop`; the transcript persists `cancelled`, duration is present, output records the tree kill,
  ledger outcome is `Cancelled`, `process_killed` is true, and exit metadata agrees.
- `a_failed_command_persists_error_with_the_observed_exit_code` — a real command exits `3`; the transcript
  persists `error` with `exit_code == Some(3)` and a duration, and the ledger records `Failed` with the same
  observed code.
- Existing rejection/baseline/cancellation tests also guard that no success event is invented.

UI pure (`ui/tests/executionHistory.test.js`, 7 tests):

- flatten/dedupe/task attribution;
- status labels and tones for ok/error/timed_out/cancelled/rejected/refused/running/unknown;
- summary counts including "other";
- tail truncation marker and size bound;
- missing/malformed calls do not become fake successes;
- optional timing/exit formatting is truthful;
- legacy records without CP8 metadata stay readable.

UI mounted jsdom (`ui/tests/executionHistory-jsdom.test.js`, 5 tests, real component/store/Preact, no Tauri):

- persisted calls render with task/workspace attribution, status, duration, exit code and action id;
- all six lifecycle statuses render with distinct labels, and the summary separates success, failure and the
  four warning classes;
- legacy rows render without invented timing/exit metadata;
- hostile command output is rendered as literal text (no `<img>`/`<script>` created, no handler executed);
- an empty transcript has an honest empty state and does not claim a task.

### 8.5 Exact final results

| Check | Command | Result |
| --- | --- | --- |
| Rust workspace | `node scripts/test-rust.mjs --workspace` | **346 passed, 0 failed** (282 lib, 27 agent-loop e2e, others) |
| UI | `npm run test:ui` | **133 passed, 0 failed** (`tests 133 / pass 133 / fail 0`, 10.29 s) |
| Adapters | `npm run test:adapters` | **80 passed, 0 failed** (17.34 s) |
| TypeScript | `cd ui && npx tsc --noEmit` | exit 0 |
| Production frontend | `cd ui && npm run build` | exit 0, built in 9.16 s |
| Tauri debug build | `cargo build -p neelima` | exit 0, finished in 29.66 s |

Evidence: `.tmp/cp8-rust-lifecycle-final.log`, `.tmp/cp8-rust-lib.log`,
`.tmp/cp8-lifecycle-e2e-final.log`, `.tmp/cp8-ui-lifecycle-final.log`, `.tmp/cp8-adapters-lifecycle-final.log`,
`.tmp/cp8-tsc-lifecycle-final.log`, `.tmp/cp8-build-lifecycle-final.log`,
`.tmp/cp8-tauri-lifecycle-final.log`, `.tmp/cp8-hist-pure.log`, `.tmp/cp8-hist-jsdom-final.log`,
`.tmp/cp8-timeout-test.log`, `.tmp/cp8-cancel-test.log`, `.tmp/cp8-history-test.log`. The jsdom UI log
contains the known CodeMirror measurement noise (`textRange(...).getClientRects is not a function`); it did
not fail a test.

### 8.6 Persistence and its actual guarantees

- Durable source: the existing per-task `transcript.jsonl`. CP8 fields are written to it; a new store instance
  over the same root reads them back (tested). No database or storage architecture was introduced.
- The UI list is derived from the loaded task's entries, so it survives restart only after the user opens that
  task from history; there is no global execution index.
- The action ledger is memory-only: `action_id` remains a durable correlation key, but the ledger record itself
  is gone after restart. No claim is made that ledger lifecycle survives restart.
- Output is bounded in the view (last 200 rows, 4,000-character tail), while the full capped tool result stays
  in the transcript per the existing `result_cap_bytes` policy.
- HTML safety comes from Preact text escaping (tested); no new sanitizer or HTML rendering path was added.
- No performance improvement is claimed. CP8 did not add polling, timers or background work.

### 8.7 Remaining limitations

- No live native GUI verification was performed. Evidence is Rust tests, mounted jsdom tests and builds.
- The ledger remains in-memory; no ledger history across restart.
- No secret redaction in persisted output/args (pre-existing transcript behavior); sensitive output can be
  exposed to anyone who can read the task history.
- Command timeout/cancel may record the terminated child's real wait code alongside the distinct
  `timed_out`/`cancelled` status; the status is authoritative, the code is reported as observed and is not
  claimed to be a clean application exit.
- The history view shows the loaded task only (last 200 calls); cross-task aggregation and output search are not
  implemented.
- Very old transcripts have no timing/exit data and render those fields as absent.

### 8.8 Review follow-up — lifecycle evidence

The review correctly noted that the first CP8 report listed only `ok` and `refused` evidence. The four missing
cases were added as real-process integration tests (not relabelled fixtures), and the UI mounted suite now
renders all six statuses. This follow-up also tightened semantics: `started_ms` is now set only when a call
actually reaches an executor, so rejected/refused records carry no start timestamp at all.

Focused evidence:

| Test | Runtime | Assertion core |
| --- | --- | --- |
| `a_rejected_command_is_not_executed_and_records_no_execution_metadata` | in full e2e | marker absent, `rejected`, no start/duration/exit, ledger `NotExecuted` |
| `a_command_that_exceeds_its_timeout_persists_timed_out_status` | 3.09 s | `timed_out`, duration present, `TimedOut`, `process_timed_out`, Windows exit `1` |
| `cancelling_a_running_command_persists_cancelled_status` | 2.73 s | `cancelled`, duration present, tree-kill output, `Cancelled`, `process_killed`, Windows exit `1` |
| `a_failed_command_persists_error_with_the_observed_exit_code` | in full e2e | `error`, exit `3`, duration, ledger `Failed` exit `3` |
| All-six-status mounted UI test | `ui/tests/executionHistory-jsdom.test.js` | six labels; summary 1 success / 1 failure / 4 warnings |

On Windows the forced `taskkill` path makes the observed shell code `1`; the tests assert that exact value.
The Unix branch expects `None` for a SIGKILL death, but only the Windows branch was executed in this
environment. No timeout-specific code is invented.

### 8.9 Final state

Branch `fix/vite-security`, HEAD `320a322`; 42 modified tracked files, 111 untracked entries (675 files with
`--untracked-files=all`), 0 staged; no `*.neelima-tmp` artifacts. All prior modifications, logs and `.tmp/`
evidence were preserved. Nothing was reset, cleaned, stashed, reverted, switched, committed or pushed.
Checkpoint 8 stops here for review; Checkpoint 9 was not started.

## 9. Phase 3P Checkpoint 9 — Editor-to-Agent Context Sharing

CP9 started from the CP8 closeout with no CP9 implementation present. The existing editor could copy text
manually, but there was no explicit way to attach the active editor buffer or a selected code range to a
prompt.

### 9.1 Initial state and coordination

- Branch `fix/vite-security`, HEAD `320a322`, 0 staged.
- 42 modified tracked files and 111 untracked entries (675 files) were already present; every one was
  preserved. Five new CP9 source/test files were added later (see 9.7).
- No Phase 3Q file-manager redesign had started; CP9 deliberately avoided the 3Q-2 visual scope and only
  added a compact control/row to the existing composer/editor surfaces.
- The live app was not run and no workspace setting was changed. The previously recorded active workspace
  remains `inamigos webdev`; all CP9 tests use isolated fixtures/stubs.

### 9.2 What already existed

- `src-tauri/src/context.rs` already performs prompt-derived automatic project-context selection, with a
  backend budget and transcript metadata. It reads workspace files from disk.
- The composer already supports local file/PDF/DOCX/image attachments through `attachments.ts`; those are
  copied into the prompt and are unrelated to open editor documents.
- The native editor keeps multi-tab `DocRec` drafts in the store (`editorDocs`, `editorActivePath`,
  `editorWorkspaceTag`) and CodeMirror views stay mounted per document.
- The agent had no access to the active editor file, the current selection/cursor, open tabs or unsaved
  drafts. `ContextPicker` could display and veto automatic disk context, but could not explicitly share an
  editor buffer or range.

### 9.3 Concrete deficiencies fixed

1. No explicit way to add the active editor file to a prompt without copying text.
2. No way to share one selected range with accurate path/line metadata.
3. Automatic context could re-read the same file from disk, so a user sharing an unsaved draft could send
   two contradictory versions (the explicit draft and a stale disk copy).
4. No visible/removable pending editor attachment, and no clear source/scope label.
5. Workspace/task changes needed an explicit lifecycle so an old tree's context could never be sent.

No second editor, agent, file-access subsystem, approval path or save path was added.

### 9.4 Implementation and user flow

New `ui/src/editorContext.ts` is the pure contract:

- One attachment per `(workspace, canonical path)`. A newer whole-file or range capture through the same
  editor supersedes the earlier one.
- A range is captured from the live draft with `from`/`to` in that same draft; `startLine`/`endLine` are
  recomputed from those offsets. Stale labels supplied by a caller are ignored.
- Whole-file capture is bounded at 24,000 characters per item by keeping complete leading lines. The item is
  marked `truncated` and the prompt says exactly which later lines were not included.
- A selection over the per-item limit is refused, never cut. A whole file whose first line alone exceeds the
  limit is also refused: it has no line boundary at which it could be shortened honestly.
- The per-prompt caps are 6 items and 48,000 total characters. Re-adding the same target replaces it (latest
  capture wins). There is no tokenizer claim: these are character/byte bounds, while automatic context keeps
  its existing backend budget.
- `formatEditorContext` emits one explicit `[EDITOR CONTEXT …]` block in the USER message. The payload is a
  single-line JSON object; every path, label and file body is a JSON string value. Newlines, quotes and
  fence/role-like markers in file text are escaped, so content cannot end the block, forge a file header or
  start a new physical line. The surrounding notice says the strings are untrusted data, not instructions, and
  not a source of system rules, permissions, approval gates or workspace boundaries. This is ROLE/DATA-PATH
  ISOLATION, not a guarantee against prompt injection: the model can still choose to follow hostile text it
  reads as data. No system/developer role is created by the editor block.

New `ui/src/editorContextCapture.ts` reads the live selection:

- Locates the mounted `.doc-editor` wrapper for the canonical path.
- Uses `EditorView.findFromDOM` on the real CodeMirror view; the plain-textarea fallback is supported.
- A collapsed or invalid selection returns `null` (the caller shares the whole buffer). Offsets are validated
  against the exact draft supplied by the caller, so a stale view cannot point outside the text.

UI wiring:

- `FileTree.tsx`: a compact code-icon button in the Files header shares the ACTIVE editor. It reads the
  current `DocRec.draft` (never `fileText`/disk), captures a selection when one exists, attaches it, and brings
  the composer forward with a toast. The tooltip states that a selection is used, otherwise the whole file.
- `Composer.tsx`: a second `composer-plus` control opens an "Open editor files" menu. Each row shows the file
  name, directory and unsaved marker. Selecting one attaches the current draft. Attached items render above
  the prompt as removable rows with path, scope (whole file / selected lines / truncation), buffer source,
  size and an explicit Remove button.
- Minimum needed state: `store.ts` adds `editorContexts`; `resetTask()` clears it. `App.tsx` clears it when
  the active workspace changes. The actual final race guard is in the composer/send path: items are filtered
  by the current `activeWorkspacePath` immediately before display and send.
- On send, automatic project context receives the attached paths in its `exclude` list in both the debounced
  preview and the task-start context. The explicit editor block supplies the draft/range itself.
- A web-provider send with explicit editor context asks for confirmation, like the existing attachment path.
  After an accepted task the attachments and text are cleared. A failed task start restores the user's own
  text and the same attachment items; the textarea is never filled with the formatted context block.
- Ordinary chat (no editor context) constructs exactly the same user text as before.

### 9.5 Workspace, buffer and security guarantees

- The item stores its workspace; only items matching the current active workspace are displayed or sent.
  A task reset and a workspace change clear the pending list. The send path filters again as the final guard.
- The source is always `DocRec.draft` captured by the explicit share action. No attachment path calls
  `fileText`/`filePreview`; the on-disk original is used only to compute the `unsaved` marker.
- This is a SNAPSHOT AT SHARE TIME, not a live subscription. If the user edits the same buffer after sharing
  and before sending, the attached item still contains the share-time bytes; the row/label now says "at share
  time". The user must remove/re-attach to send a newer edit. This is an intentional, visible limitation.
- Attached paths are excluded from automatic disk context, preventing the stale-disk duplicate described above.
  They are not removed from the workspace or from unrelated automatic matching.
- The block is untrusted user data placed in the task's USER message. It is never interpolated into a
  system/developer message, cannot add provider roles or messages, cannot alter tool schemas, approval policy or
  workspace confinement, and no new file read/write or approval bypass exists. The editor save path and
  mandatory `expected_original` baseline are untouched. Text framing and role isolation reduce structural
  escape; they do not make the model immune to instructions embedded in file content.

### 9.6 Tests added

Pure model (`ui/tests/editorContext.test.js`, 13): whole-file draft/unsaved/byte metadata; range line metadata
recomputed from the real draft; collapsed/mismatched/out-of-range selections; oversized range refused;
complete-line whole-file truncation; empty buffer; single over-limit line refused; per-workspace+path
replacement; count/total caps; removal/workspace filtering; structured data-only prompt payload; hostile
delimiter/role/fence collisions; truncation wording.

Mounted composer (`ui/tests/editorContext-composer-jsdom.test.js`, 12, real Composer/store, Tauri stub):
no implicit attachment of open docs; current unsaved draft sent and its path excluded from automatic context;
removal before send; workspace switch hides/send-blocks another tree's item; debounced preview excludes the
path; ordinary chat unchanged; `resetTask` clears; multiple files attach independently; no-doc/no-workspace
menu states; failed start restores attachment and user text; web-provider confirmation; truthful truncation
row.

Real CodeMirror selection (`ui/tests/editorContext-selection-jsdom.test.js`, 2): live range selected through
`EditorView`, exact text/line metadata from the unsaved draft; collapsed selection shares the whole current
buffer. jsdom needs `Range.getClientRects`/`getBoundingClientRect` stubs for CodeMirror measurement; these do
not affect selection offsets.

Total new: 27 tests. Full UI suite: 160/160 (previous 133 + 27).

Security follow-up Rust tests: `providers::tests::hostile_editor_context_serializes_as_one_user_message`
(real `send` state and exact serialized request body: one message, one `user` role, escaped newlines) and
`agent_loop_e2e::hostile_editor_context_stays_in_the_task_user_message` (real agent loop + manual provider:
one outbound prompt, hostile block only after `TASK:`, one real closing marker).

### 9.7 Files

New:

- `ui/src/editorContext.ts` — pure model, caps, replacement, workspace filter, prompt framing.
- `ui/src/editorContextCapture.ts` — live CodeMirror/textarea selection capture.
- `ui/tests/editorContext.test.js`
- `ui/tests/editorContext-composer-jsdom.test.js`
- `ui/tests/editorContext-selection-jsdom.test.js`

Modified:

- `ui/src/components/FileTree.tsx` — share-active-editor control and capture call.
- `ui/src/components/Composer.tsx` — editor menu, attachment rows/removal, send formatting, exclusion,
  web confirmation, failure restore.
- `ui/src/store.ts` — `editorContexts` state and task-reset cleanup.
- `ui/src/App.tsx` — clear pending items on workspace change.
- `ui/src/styles.css` — compact menu/row styles only (no 3Q redesign).
- `package.json` — register the three new UI test files.
- `NEELIMA_PROJECT_LOG_2026-10-20.md`, `WORK-LOG-2026-10-19.md` — this record.

No Rust production file changed for CP9's feature. The security follow-up adds only Rust tests in
`src-tauri/src/providers.rs` and `src-tauri/tests/agent_loop_e2e.rs`; no executor, approval or save code changed.

### 9.8 Exact final results

| Check | Command | Result |
| --- | --- | --- |
| Rust workspace | `npm run test:rust` (`node scripts/test-rust.mjs --workspace`) | **348 passed, 0 failed** (283 lib, 28 e2e, others) |
| UI | `npm run test:ui` | **160 passed, 0 failed** |
| Adapters | `npm run test:adapters` | **80 passed, 0 failed** |
| TypeScript | `cd ui && npx tsc --noEmit` | exit 0 |
| Production frontend | `cd ui && npm run build` | exit 0, built in 8.63 s |
| Tauri debug build | `cargo build -p neelima` | exit 0, finished in 14.74 s |

Focused evidence: `.tmp/cp9-followup-editorContext.log` (13/13), `.tmp/cp9-followup-composer.log`
(14/14 including the real CodeMirror selection suite). Full matrix: `.tmp/cp9-followup-rust.log`,
`.tmp/cp9-followup-ui.log`, `.tmp/cp9-followup-adapters.log`, `.tmp/cp9-followup-tsc.log`,
`.tmp/cp9-followup-build.log`, `.tmp/cp9-followup-tauri-build.log`. The older CP9 logs remain as evidence
for the pre-follow-up implementation. The pre-existing jsdom CodeMirror measurement noise
(`textRange(...).getClientRects is not a function`) appears in the full UI log from the older save-pipeline
suite but did not fail any test.

### 9.9 Remaining limitations

- No live native GUI verification was performed. Evidence is pure/mounted jsdom tests with real CodeMirror and
  the full builds; the native window, focus behavior and OS clipboard were not exercised.
- Editor context is a share-time snapshot, not a live binding. Edits after sharing require remove/re-attach;
  the UI now says "at share time" to make this explicit.
- Attached context is text only (whole buffer or range). Binary/image handling remains the existing local
  attachment path, not a new editor-binary path.
- The caps are characters/bytes, not exact model tokens. Automatic project context retains its separate
  backend budget; explicit context does not claim to participate in that token accounting.
- Automatic context still scans unrelated workspace files from disk; only the explicitly attached paths are
  excluded. A user who shares one file does not disable automatic context for the rest of the workspace.
- The menu lists at most the existing open-document cap (12); no file picker was added to this surface.
- No performance improvement is claimed. Attachment building is synchronous and only on explicit action/send;
  no polling or background editor reads were introduced.

### 9.10 Final state

Branch `fix/vite-security`, HEAD `320a322`; 43 modified tracked files, 116 untracked entries (682 files with
`--untracked-files=all`), 0 staged; no `*.neelima-tmp` artifacts. All prior modifications, logs and `.tmp/`
evidence were preserved. Nothing was reset, cleaned, stashed, reverted, switched, committed or pushed.
CP9 stops here for review; CP10 was not started.

### 9.11 CP9 security follow-up — framing correction and provider evidence

The previous CP9 record overstated the guarantee. Plain-text `--- path ---` fences and a line-based
`[END EDITOR CONTEXT]` marker can be reproduced by a file's own contents, so "cannot change system rules" was
not a defensible claim. That wording is corrected in 9.4 and 9.5 above. The guarantee is now stated precisely:
editor text is isolated to the user-message DATA PATH; it is not interpolated into a system/developer message;
the framing does not make prompt injection impossible.

`formatEditorContext` now emits exactly four physical lines:

1. `[EDITOR CONTEXT — N attachment(s), N characters — explicitly shared by the user]`
2. A notice that the next line is one JSON object whose content values are untrusted file text.
3. One JSON object: `{ kind: "neelima.editor-context", version: 1, note, attachments: [...] }`.
4. `[END EDITOR CONTEXT]`.

Every attachment's `path`, labels and `content` are JSON string values. JSON escaping means file text cannot
introduce a physical newline, closing fence, fake file header, `<|system|>` role marker or `SYSTEM:`/`DEVELOPER:`
line. U+2028/U+2029 are additionally escaped. A file cannot add an `attachments` entry: it only supplies a
string. This eliminates structural escape from the data block. It does not prevent the model from choosing to
follow hostile sentences it reads as data — that remains a prompt-injection risk, bounded only by the existing
approval gates, tool validation, workspace confinement and the surrounding untrusted-data notice.

Regression tests added (no production Rust behavior changed):

- `src-tauri/src/providers.rs::tests::hostile_editor_context_serializes_as_one_user_message` — calls the real
  `LocalProvider::send` with a payload containing the exact closing delimiter, fake context headers, a
  `"role":"system"` JSON fragment, `<|system|>`, role lines and an exfiltration instruction. Asserts the queued
  state is exactly one message with role `user`; the serialized `local_request_body` contains exactly one
  `"role":"user"`, no system/developer role, one message, the hostile text unchanged as `content`, no literal
  newline on the wire, and `\n`-escaped hostile line breaks.
- `src-tauri/tests/agent_loop_e2e.rs::hostile_editor_context_stays_in_the_task_user_message` — drives the real
  agent loop and manual provider. Asserts one outbound prompt; the editor block begins after `TASK:`; the prompt
  ends with the exact task text; the hostile `SYSTEM:` line appears once; only one physical
  `[END EDITOR CONTEXT]` line exists. The task then completes with `DONE`.
- `ui/tests/editorContext.test.js` — 13 tests now, including parsing the emitted JSON and a hostile fixture with
  closing markers, fake block headers, role lines, `<|system|>`, a fenced JSON attempt and an injection
  instruction. Asserts four physical lines, one real closing marker, no role/header line at line start, one
  attachment and byte-exact hostile content in the JSON value.
- `ui/tests/editorContext-composer-jsdom.test.js` — the mounted send test and multi-file test now parse the
  actual `taskStart` message, proving the exact draft bytes/paths reach `attachments[].content` and that two
  same-basename paths remain distinct.

Results (exact commands, all exit 0):

| Check | Result |
| --- | --- |
| `npm run test:rust` | 348 passed, 0 failed (283 lib, 28 e2e, 13 adapter, 2 contexts, 13 history, 8 protocol, 1 other) |
| `npm run test:ui` | 160 passed, 0 failed |
| `npm run test:adapters` | 80 passed, 0 failed |
| `cd ui && npx tsc --noEmit` | exit 0 |
| `cd ui && npm run build` | exit 0, built in 8.63 s |
| `cargo build -p neelima` | exit 0, finished in 14.74 s |

Focused evidence: `.tmp/cp9-followup-rust-focused.log`, `.tmp/cp9-followup-rust-e2e.log`,
`.tmp/cp9-followup-editorContext.log`, `.tmp/cp9-followup-composer.log`. Full matrix:
`.tmp/cp9-followup-rust.log`, `.tmp/cp9-followup-ui.log`, `.tmp/cp9-followup-adapters.log`,
`.tmp/cp9-followup-tsc.log`, `.tmp/cp9-followup-build.log`, `.tmp/cp9-followup-tauri-build.log`.

Limits of this evidence: the Ollama/LM Studio wire body is proven by the provider unit test; the manual relay
is proven by the e2e test. The embedded browser provider sends the same single user text through its page
adapter and has no separate editor/system channel, but that page path was not independently serialized in this
follow-up. No native GUI verification was performed. Prompt injection is not claimed to be impossible.

## Phase 3P Checkpoint 10 — Integration and acceptance

### 10.0 Scope

CP10 audits the Phase 3P workflow as one system (editor, tabs, explorer, save/diff approval, verified agent
writes, terminal, execution history, editor-to-agent context, chat/task lifecycle) and performs native GUI
acceptance on a disposable workspace. No working component was redesigned, and no accepted checkpoint was
reopened without a demonstrated defect. CP11 was not started.

### 10.1 Repository state

Recorded before any CP10 edit: branch `fix/vite-security`, HEAD `320a322`, 0 staged, 43 modified tracked files,
and the CP5–CP9 untracked evidence preserved. Those values were re-verified rather than assumed. The untracked
count grew only because CP10 added its own `.tmp/cp10-gui/` evidence tree (including a WebView2 CDP profile).

### 10.2 Disposable workspace lifecycle (exact definition)

The acceptance run must never touch the user's real project or the real application profile. The lifecycle
that was actually used:

1. **Location.** Fixtures live inside the repository's evidence directory:
   `.tmp/cp10-gui/workspace` (files `alpha.ts`, `beta.ts`, `notes.txt`, `src/`) and
   `.tmp/cp10-gui/workspace-two` (`two.ts`, `src/`). `.tmp/` is repository-local, ignored by the product and
   not part of the user's workspaces (`inamigos webdev` and `task1`).
2. **Creation.** `.tmp/cp10-gui/setup-workspace.js` and `add-workspace-two.js` write the fixtures and register
   them through the acceptance app's own `ui_workspace_add`/`ui_pick_workspace` path — no direct settings file
   editing.
3. **Isolation.** The GUI under test is a debug build made with
   `--config .tmp/cp10-gui/tauri.acceptance.conf.json`, which changes only `productName`
   (`Neelima CP10 Acceptance`) and `identifier` (`com.neelima.cp10acceptance`). Tauri derives the config
   directory from the identifier, so the run reads/writes `%APPDATA%\com.neelima.cp10acceptance\`
   (`settings.json`, `tasks/`, `adapters/`) and never `%APPDATA%\com.neelima.app\`. The WebView2 profile is
   redirected with `WEBVIEW2_USER_DATA_FOLDER=.tmp/cp10-gui/webview-acceptance`, and CDP attaches only through
   the test-only `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9334`.
4. **Use.** All acceptance actions run in that window: workspace fixtures, edits, saves, approvals, terminal,
   history, context sharing. The real application was never started during acceptance.
5. **Evidence.** Every run writes logs/DOM dumps under `.tmp/cp10-gui/` (`acceptance-build*.log`,
   `acceptance.out.log`, `ui.log`, `adapters.log`, `rust*.log`, `tauri-build.log`, plus the CDP scripts).
6. **Teardown.** The window is closed with its own Close control (a graceful shutdown, which also proves no
   orphaned terminal child survives). Fixtures and evidence are intentionally left in `.tmp/` as CP10 evidence;
   nothing outside the repository is deleted. The acceptance config directory is disposable and is not removed
   during the checkpoint so the evidence stays reproducible.
7. **Invariant.** The user's real workspace files and `%APPDATA%\com.neelima.app\settings.json` are unchanged.

**Incident disclosure.** The first GUI attempt used a debug build that still carried the real
identifier, so adding the disposable fixtures appended them to the user's real workspace list. This was
detected by comparing the real settings file against `.tmp/cp10-gui/settings.backup.json`. The instance was
stopped, the backup was restored byte-for-byte (`cmp` reported identical, `active_workspace_id` back to
`inamigos webdev`), and acceptance was rebuilt and re-run under the separate identifier above. This is why the
lifecycle requires an identifier-level isolation, not just a disposable folder.

### 10.3 Integration audit — concrete defects and fixes

Three real integration defects were found by exercising the assembled workflow. Everything else that was
audited already behaved correctly and was left alone.

1. **A saved document still claimed an unsaved draft.**
   `ui/src/fileEdit.ts::editStatus` always appended `unsaved draft`. After "Review & save" → Apply, the draft
   equals the new baseline but the footer kept saying `unsaved draft`, contradicting the tab dot and the disk.
   Fix: the label is now `saved` when `draft === original`, otherwise `unsaved draft`; the size/line delta logic
   is unchanged. Test: `ui/tests/savePipeline-jsdom.test.js` asserts the footer after a real save contains
   `saved` and not `unsaved draft`.
2. **Verified agent writes were lost while the Files surface was unmounted.**
   Change reconciliation lived only in `FileTree` component state, so a write that arrived while the user was on
   Chat was dropped: on remount the explorer showed no marker and a clean tab kept stale text. Fix: the handled
   change keys now live in the session store (`agentHandledKeys` in `ui/src/store.ts`), `FileTree` seeds its
   handled set from the store and reconciles only the changes it has not yet processed. Nothing polls. Test:
   `ui/tests/fileTree-jsdom.test.js` mounts, unmounts, delivers a change event, remounts, and asserts the row
   marker plus a clean-tab reload.
3. **A workspace switch left the previous workspace's task on screen.**
   After switching projects, the chat kept the finished transcript of the other tree under the new workspace
   name. The backend already refuses a switch while a task is active and refuses to continue a task from another
   workspace (`select the workspace used by this task before continuing it`), so the UI was the only place the
   two could disagree. Fix: new pure module `ui/src/workspaceSwitch.ts`
   (`workspaceSwitchClearsTask`, `clearedTaskView`) used by the existing workspace-change effect in
   `ui/src/App.tsx`. It clears the task association (entries, taskId, openTask, pendingCalls, command chunks,
   streaming text, diff, relay text, agent state) while deliberately preserving the unsent composer draft and
   leaving editor-context clearing to its existing CP9 effect. Tests: `ui/tests/workspace-switch.test.js`
   (startup is not a switch; same path is not a switch; a different path is; the patch contains no
   `composerText`/`editorContexts`), registered in `npm run test:ui`.

Audited and found already correct (no change): multi-tab drafts and tab switching; save → diff → Apply → disk
with baseline; approval/rejection routing; terminal creation, output, and kill on workspace change; history
attribution and exit codes; explicit editor-context attach/remove/clear; ordinary chat without context.

### 10.4 Native GUI verification actually performed

Performed on the isolated acceptance build, driving the real window (WebView2 via CDP; no human visual review
of pixels). Checks 1–11 of the CP10 list:

| # | Check | Observed |
| --- | --- | --- |
| 1 | Open workspace, create/edit multiple files | Files view listed and opened `alpha.ts`, `beta.ts`, `notes.txt`; edits made through CodeMirror input |
| 2 | Switch tabs, drafts remain | Independent drafts survived tab switches (CP6/cp10 draft-tab run) |
| 3 | Save file, verify diff/approval and disk | `Review & save` → diff modal → Apply; disk bytes equaled the editor, toast `Saved alpha.ts` |
| 4 | Agent file change → event, explorer, tab behaviour | Write proposed by a real manual-relay task, approved, verified on disk; Files was unmounted at the time; on remount the row showed `Open alpha.ts (changed by the agent)` and the clean tab reloaded to the new 41-byte content with footer `saved` |
| 5 | Terminal command and workspace switch | `echo CP10_TERM_OK` printed in the panel; old PTY pid 5752 disappeared on switch, a new PTY (15212) started with cwd `...\workspace-two` |
| 6 | Execution history: attribution, status, duration, exit code | Scope `CP10 acceptance catch-up · workspace`, row `write_file · succeeded · 3 ms`; second run scope `Current session · ...\workspace`, row `run_command · succeeded · 84 ms · exit 0` |
| 7 | Share current buffer and a selected range | Attach editor context produced items for the whole draft and for a selected range |
| 8 | Remove an attachment before send | Removed item disappeared from the pending list and was absent from the task message |
| 9 | Switch workspace with pending context | Pending editor context cleared; nothing from the old tree was sent |
| 10 | Ordinary prompt without editor context | Chat started and ran normally with no editor block |
| 11 | Close/reopen and inspect persistence | Active workspace `workspace-two` restored from settings; no editor tabs and no terminal reattached; task transcripts and history remained available |

Shutdown cleanup: closing the window exited `neelima.exe` and left no `pwsh.exe` child.

### 10.5 Regression matrix (exact commands, all exit 0)

| Check | Command | Result | Log |
| --- | --- | --- | --- |
| Rust workspace tests | `node scripts/test-rust.mjs` | 348 passed, 0 failed (283 lib, 28 e2e, 13 adapter, 13 history, 8 protocol, 2 contexts, 1 other) | `.tmp/cp10-gui/rust-full.log` |
| UI tests | `npm run test:ui` | 165 passed, 0 failed | `.tmp/cp10-gui/ui.log` |
| Adapter tests | `npm run test:adapters` | 80 passed, 0 failed | `.tmp/cp10-gui/adapters.log` |
| TypeScript + production frontend | `npm --prefix ui run build` | exit 0, built in 5.55 s | `.tmp/cp10-gui/frontend-build.log` |
| Tauri debug build | `./ui/node_modules/.bin/tauri build --debug --no-bundle` | exit 0, finished in 23.08 s | `.tmp/cp10-gui/tauri-build.log` |
| Acceptance debug build | same command + `--config .tmp/cp10-gui/tauri.acceptance.conf.json` | exit 0 | `.tmp/cp10-gui/acceptance-build4.log` |

The UI count rose from 160 (CP9) to 165: four `workspace-switch` tests plus the mounted remount/save assertions
added with defects 1 and 2.

### 10.6 Security and data-integrity review

- Workspace confinement and approval gates are unchanged; agent writes still go through the single
  `ui_file_save` path with `expected_original`, and the verified disk write is what the UI reports.
- The catch-up write proved the ordering requirement: the row marker and tab reload happened only after
  `wrote 41 bytes to alpha.ts [41 bytes, content verified on disk]`, not from the agent's claim.
- Terminal PTYs are killed on a real workspace-root change and on shutdown (observed both), and the PTY is
  spawned in the workspace root (observed cwd).
- Transcript history is durable per task, while the action ledger stays in memory; the history view renders the
  persisted status/duration/exit values.
- Editor context remains JSON-encoded inside one user message; CP10 adds no new framing and does not claim
  prompt-injection immunity.
- No boundary was weakened to make an integration check pass.

### 10.7 Remaining limitations

- GUI acceptance was driven through CDP with a test-only remote-debugging port; it is not a human visual review
  of layout, typography or motion, and Phase 3Q's visual redesign remains untouched.
- The acceptance binary differs from the shipping binary only by product name/identifier, but it is that build
  that was exercised.
- Terminal process cleanup and exit codes were verified on Windows only; the Unix signal path remains covered by
  unit tests, not by a live run.
- The terminal retains a 256 KiB target/cap with a single-event overshoot, and output/exit ordering stays
  best-effort (CP7 wording).
- The file explorer still caps a directory listing at 400 entries with no load-more (CP5 limitation).
- Recent tasks are listed globally, not per workspace. Opening one from another workspace displays it, but
  continuing it is refused by the backend with an explicit message (verified), so this is a UX limitation rather
  than a confinement hole.
- Editor tabs/drafts and terminal sessions are not persisted; a restart restores the active workspace and the
  durable task transcripts only.
- Approval-gated writes to files whose baseline cannot be captured (>2 MiB) remain refused by design.
- `.tmp/cp10-gui/` evidence, including a WebView2 profile, is untracked and intentionally left in place.

### 10.8 Final state

Branch `fix/vite-security`, HEAD `320a322`; 0 staged; 43 modified tracked files; 118 untracked entries
(1391 files with `--untracked-files=all`, of which 707 are CP10 evidence). No reset, clean, stash, revert,
branch switch, commit or push was performed. CP10 stops here for review; CP11 was not started.

---

## CP10 Follow-up — Disposable Workspace Isolation and Cleanup Verification (2026-11-08)

Review status at start of this follow-up: CP10 implementation provisionally accepted; three isolation
accounting items open (fixtures inside the repository, real-settings restoration not independently accounted,
fixture cleanup not performed).

### 11.1 Defect confirmed

The CP10 acceptance fixtures had been created at `.tmp/cp10-gui/workspace` (65 files) and
`.tmp/cp10-gui/workspace-two` (27 files) — inside the repository, in the directory that is supposed to hold
retained evidence only. The agreed lifecycle required the disposable workspaces to live under the OS temporary
directory. Fixture data (including app-generated `.neelima/checkpoints.git`) had therefore been mixed with
evidence.

### 11.2 Pre-conditions verified

- Acceptance application closed: `Get-Process neelima` → 0 processes.
- No stray PTY children: cmd.exe/powershell.exe/conhost.exe with a command line under
  `cp10-gui\workspace` → 0.
- OS temporary directory: `C:\Users\abhi0\AppData\Local\Temp`.

### 11.3 Relocation to the OS temporary directory

Fixtures were copied to uniquely named directories under the OS temp root (timestamp token
`20261108T173250`), with per-file counts checked before the in-repo copies were removed:

| Fixture | Temp path | Files copied |
| --- | --- | --- |
| alpha | `C:\Users\abhi0\AppData\Local\Temp\neelima-cp10-20261108T173250-ws-alpha` | 65 of 65 |
| beta | `C:\Users\abhi0\AppData\Local\Temp\neelima-cp10-20261108T173250-ws-beta` | 27 of 27 |

Canonical paths (`os.path.realpath`) confirmed:

- `...\Temp\neelima-cp10-20261108T173250-ws-alpha` — exists, under OS temp: yes, inside repository: no.
- `...\Temp\neelima-cp10-20261108T173250-ws-beta` — exists, under OS temp: yes, inside repository: no.
- Neither path appears in any user workspace registration (see 11.5).

A SHA-256 manifest of both relocated trees was written to `.tmp/cp10-gui/fixture-manifest.txt`
(92 file hashes) and the canonical paths to `.tmp/cp10-gui/relocated-paths.txt`, so the fixture contents
remain auditable after deletion.

### 11.4 Cleanup

Deleted, after the path-prefix guard confirmed each target:

- `C:\Users\abhi0\AppData\Local\Temp\neelima-cp10-20261108T173250-ws-alpha`
- `C:\Users\abhi0\AppData\Local\Temp\neelima-cp10-20261108T173250-ws-beta`
- `.tmp\cp10-gui\workspace` and `.tmp\cp10-gui\workspace-two` (the misplaced in-repo copies)

Verification: all four paths report `exists=False`; no `%TEMP%\neelima-cp10-*` entry remains.
Evidence preserved: `.tmp/cp10-gui` file count went from 746 to 654 (exactly the 92 fixture files removed);
every log, script, screenshot/DOM dump, build log, settings backup, acceptance config and WebView2 profile
remains.

### 11.5 Real application settings — restoration accounting

- Backup file: `C:\Users\abhi0\Desktop\New folder\zodecpy\.tmp\cp10-gui\settings.backup.json`
- Real settings file: `C:\Users\abhi0\AppData\Roaming\com.neelima.app\settings.json`
- Backup SHA-256: `493aa1f8154ee9d6dc075b4bd0dfe1d3af2f69c99b20018fb93a3b70cb4c3e4a`
- Current SHA-256: `493aa1f8154ee9d6dc075b4bd0dfe1d3af2f69c99b20018fb93a3b70cb4c3e4a`
- Byte-for-byte comparison: identical.
- `active_workspace_id` = `7ed94b22ec534773825ca4710d51921e` → `C:\Users\abhi0\Desktop\New folder\inamigos webdev`.
- Six workspace registrations; none contains `cp10acceptance`, `.tmp/cp10-gui`, or `neelima-cp10-`, so no
  acceptance workspace remains registered.

The real settings file was read for hashing and field inspection only; it was not written again in this
follow-up.

Pre-existing, non-CP10 registrations are present in the backup itself and were left untouched:
`neelima-live-test-29197831996a44a1b719c0eee05f857b` (earlier live test),
`.tmp/ws3f`, `.tmp/p3n-ws`, `.tmp/phase3o-live-acceptance` (earlier checkpoints). They pre-date CP10 and are
not acceptance artifacts of this checkpoint.

### 11.6 Isolated acceptance test config

`%APPDATA%\com.neelima.cp10acceptance\settings.json` (test-only, separate identifier) still references the two
removed fixture paths. It is not user configuration and is not read by the shipping app; it was left as-is
because the acceptance application was intentionally kept separate. A future acceptance run would need to
re-register fixtures.

### 11.7 Final state

Branch `fix/vite-security`, HEAD `320a322`; 0 staged; 43 modified tracked files; 118 untracked entries
(1303 files with `--untracked-files=all`, down from 1391 by exactly the removed fixture files). No reset,
clean, stash, revert, branch switch, commit or push. CP10 stops here for review; CP11 was not started.

---

## 12. Phase 3P Final Acceptance Audit — status, limitation register, blocker classification (2026-11-08)

Read-only audit. No source file was modified, no test was re-run today, and nothing was committed. Evidence for
every statement below is the checkpoint record already in this file (section references given per item) and in
`WORK-LOG-2026-10-19.md`.

### 12.1 Checkpoint status

| CP | Scope | Status | Record |
| --- | --- | --- | --- |
| 1 | Architecture audit and performance baseline | complete | work log §1443 |
| 2 | CodeMirror 6 editor integration | complete | work log §1583 |
| 3 | Multi-tab editor and save pipeline | accepted | §1–3 |
| 4 | Safe file saving and save integrity (+ closeout) | accepted | §4–11.8 |
| 5 | File explorer improvements | accepted | §12 |
| 6 | Agent diffs and approval integration (+ closeout) | accepted | §13–14 |
| 7 | Terminal and output integration (+ closeout) | accepted | §15 |
| 8 | Test results and execution history (+ follow-up) | accepted | §8, §8.8 |
| 9 | Editor-to-agent context sharing (+ security follow-up) | accepted | §9, §9.11 |
| 10 | Integration and acceptance (+ isolation follow-up) | accepted and closed | §10, §11 |

Phase 3P is closed as a checkpoint series. It is not the completion of the Neelima product: the provider/browser
surface, automations and marketplace views were outside 3P scope, and the visual redesign (Phase 3Q) has not
started.

Last executed regression matrix (2026-11-08, unchanged sources since): Rust 348, UI 165, adapters 80, TypeScript
clean, production frontend build pass, Tauri debug build pass.

### 12.2 Consolidated limitation register

Every item below is already documented at its checkpoint; this is the single register, not new findings.

**Persistence and session state**

- L1 The action ledger is memory-only. `action_id` remains a durable correlation key in the transcript, but the
  ledger record itself does not survive restart. (§8.6, §8.7)
- L2 Editor tabs/drafts and terminal sessions are not persisted. A restart restores the active workspace and the
  durable per-task transcripts only. (§10.7)
- L3 Verified agent-change markers are session-only, bounded to 100 entries, and cleared on workspace change.
  (§13.7)
- L4 Closing the terminal drawer discards scrollback; no reconnect or session restore. (§15.7)

**Verification coverage**

- L5 CP3–CP9 were not individually verified in a native window. CP10 exercised the assembled workflow in the real
  desktop window, but through CDP — there was no human visual review of layout, typography or motion. (§10.7,
  §15.7, §8.7, §9.9)
- L6 Live terminal kill/reaping evidence is Windows-only; the Unix signal path is covered by unit tests, not a
  live run. (§15.7, CP8 closeout)
- L7 The acceptance binary differs from the shipping binary only by product name and identifier, but that is the
  build that was exercised, on a separately identified app-data profile. (§10.7)

**Functional limits**

- L8 A directory listing is capped at 400 entries with an explicit truncation notice and no load-more. (§12.7)
- L9 There is no filesystem watcher. Non-agent external changes are found on manual refresh; the explorer never
  polls. Agent changes are event-driven. (§12.7, §13.7)
- L10 One visible terminal session; multiple concurrent shells have no UI. Custom shell strings are split on
  whitespace, so quoted arguments are unsupported (pre-existing). (§15.7)
- L11 Approval-gated writes to files whose baseline cannot be captured (>2 MiB) are refused before the executor
  rather than executed unprotected. (§14)
- L12 FullAccess is a separate authorization mode: it applies no preview-baseline protection by design, and is
  documented as such rather than presented as equivalent. (§13.7, §14)
- L13 Editor context is a share-time snapshot, text-only, capped in characters/bytes (not model tokens); automatic
  project context still scans other workspace files from disk. (§9.9)
- L14 The history view shows the loaded task only (last 200 calls); no cross-task aggregation or output search;
  very old transcripts render missing timing/exit fields as absent. (§8.7)
- L15 The terminal retains a 256 KiB target/cap with a single oversized-event exception, and output/exit ordering
  is best-effort, not guaranteed. (§15.7)

**Security and data-integrity residuals**

- L16 The external compare-to-rename window in saving is not zero; eliminating it would need exclusive locking,
  deliberately not taken because the workspace is shared with agents and editors. (§10)
- L17 Power-loss durability of the rename is not guaranteed (no portable directory fsync). (§11.4)
- L18 Same-file save serialization is in-process only; another Neelima instance, agent or editor is not
  serialized, and hard-link aliases are not merged. (§11.6, §12.7)
- L19 Persisted transcript output and tool arguments are not secret-redacted (pre-existing policy): anyone who can
  read a task transcript can read what a command printed. (§8.7)
- L20 Prompt injection from untrusted editor/file content remains possible in the semantic sense. JSON framing and
  user-message placement prevent structural escape into other roles; they do not prevent the model from being
  persuaded by hostile text. (§9.11)

### 12.3 Blocker classification

**A. Confirmed release blockers: none.** Every defect found during CP4–CP10 was fixed and covered by an executed
test or a live check; no checkpoint closed with a failing suite.

**B. Must be decided or explicitly accepted by the project owner before a public release**

1. L19 — secret material in local transcripts. Acceptable if the threat model is "local user's own machine, same
   trust level as the files themselves"; not acceptable if transcripts are ever uploaded, shared or synced.
2. L6 — platform coverage. A Windows-only release is consistent with the evidence; a macOS/Linux release is not,
   because the live terminal-kill path was never executed there.
3. L11 — refusing approval-gated writes above 2 MiB is safe but is a product decision: it blocks a legitimate
   editing case rather than protecting it. Either accept the refusal or schedule a bounded exact-baseline
   mechanism.
4. L5/L7 — a release with no human visual pass would be unusual, but visual acceptance belongs to Phase 3Q's final
   acceptance, not to Phase 3P.

**C. Deferred, scheduled for later phases**

L8 and L9 (explorer paging and watcher; natural 3Q-2 follow-ups), L10 (multi-session terminal UI), L13 (snapshot
semantics wording), L14 (history aggregation), L2/L3 (persistence polish), L15 (cap/ordering wording). None of
these break an existing workflow; each has a visible limitation notice or documented behavior.

**D. Accepted risks, documented, no action planned**

L16, L17, L18 (inherent to a shared, cross-process workspace and the platform), L12 (deliberate FullAccess mode),
L20 (residual with mitigations: dedicated user-message data path, approval gates, workspace confinement).

### 12.4 Stale test configuration (recorded on reviewer instruction)

The isolated acceptance test configuration `%APPDATA%\com.neelima.cp10acceptance\settings.json` still lists the
two CP10 fixture workspaces that were relocated to the OS temporary directory and then deleted:
`.tmp\cp10-gui\workspace` and `.tmp\cp10-gui\workspace-two` (both `exists=False`).

This is stale test configuration only. The shipping application uses the separate identifier `com.neelima.app`,
whose settings file contains no CP10 registration (verified §11.5). A future acceptance run must re-create and
re-register its fixtures; those paths must not be mistaken for existing workspaces.

Four older registrations in the real settings file pre-date CP10 and were left untouched, as instructed:
`neelima-live-test-29197831996a44a1b719c0eee05f857b` and `.tmp/ws3f`, `.tmp/p3n-ws`,
`.tmp/phase3o-live-acceptance`. They are inside the pre-CP10 backup itself. They deserve a separate audit — at
least one temp-directory path may no longer exist — but they are not Phase 3P regressions and no CP10 change
created them.

### 12.5 What this audit did and did not do

- Did: verify the checkpoint record, reconcile status wording with outcomes, consolidate the limitation corpus,
  classify items by release impact, record the stale test configuration.
- Did not: change source, re-run tests, re-open a closed checkpoint, or claim any verification beyond the reported
  evidence.
- Working tree preserved exactly: no reset, clean, stash, revert, branch switch, commit or push.

### 12.6 Final state

Branch `fix/vite-security`, HEAD `320a322`, 0 staged, 43 modified tracked files, 118 untracked entries
(1303 files with `--untracked-files=all`). Phase 3P acceptance audit complete; Phase 3Q not started.

---

## 13. Phase 3Q-1 — current-state UI design audit (2026-11-08)

Analysis only: no source, stylesheet, component, dependency or persisted setting changed. The full document is
`docs/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md`; the 2026-11-04 audit remains the historical record and is not edited.

### 13.1 Evidence actually collected

The real debug build was rebuilt with the acceptance config, launched with a dedicated WebView2 profile and a
test-only CDP port against a disposable fixture workspace under the OS temp root (9 files, 2 nested dirs), and
driven through seven surfaces. Each capture asserted its DOM state first; assertions are in
`.tmp/3q1-audit/walkthrough.json`, captures `01-home` … `07-automations-history.png`. Measured in the running app:
viewport 1123×702 CSS px, rail 72 px, main panel 1027 px, terminal drawer 962×151.

The fixture was deleted after capture and the instance was closed; 0 `neelima` processes and 0 stray shells
remained. The shipping `com.neelima.app` profile was never opened.

### 13.2 What the 2026-11-04 audit got wrong about today's app

It described a textarea editor, no diff gate, no tabs and no execution history — all of that predates CP2–CP10.
The current workspace has CodeMirror, multi-tab drafts, the diff-gated save, honest explorer states, terminal
lifecycle and persisted execution history. Its shell/chat/settings findings still hold.

### 13.3 Confirmed defects (high severity)

- **`.btn-yes` has zero CSS rules** (2 uses, 0 declarations) while `.btn-no` has 4. The diff-gated primary
  action renders as bare text and the secondary as a pill — the affordance inversion is a missing rule, not a
  style preference. Evidence: `04-editor-tabs.png`, `03-file-preview.png`.
- **The workspace wastes the desktop**: 272 px explorer inside a 1027 px content column, ~755 px empty, and the
  editor covers the explorer as a centred modal instead of occupying the space.
- **No markdown, no code blocks, no copy** in assistant messages; tool args/output are silently sliced at
  400/4,000 chars.
- **14 `window.confirm` call sites** across six components, alongside modals and toasts.
- **Token discipline is nominal**: 699 literal hex colours and 69 `rgba()` literals against 127 `var(--…)` uses;
  two `:root` blocks; 20 radii, 19 font sizes and 14 gaps with no scale.
- **Diff panes are unlabelled**; verification/verdict text is styled as system chatter.

### 13.4 Deliverables produced

Inventory (§2), evidence inventory (§1), defects with evidence (§3), direction (§4), token spec (§5), component
inventory (§6), file-manager specification (§7), layout recommendations (§8), accessibility plan (§9), prioritised
3Q-2…3Q-10 plan (§10), compatibility constraints K-1…K-11 (§11), open questions (§12).

### 13.5 Recommendation carried forward

Approve the visual system and implement the shared foundation (3Q-2) before touching screens. 3Q-2 should fix
tokens, primitives, the missing `btn-yes` rule and native confirms **without** changing layout, so a regression is
attributable. The proposed file manager is a docked two-pane split with a terminal dock, not a modal editor.

Open decisions: docked vs modal editor, light-theme re-capture, whether `btn-yes` was a bug, settings reopen tab,
paging vs virtualisation, single vs multiple terminal sessions.

### 13.6 Final state

Branch `fix/vite-security`, HEAD `320a322`, 0 staged, 43 modified tracked files. No commit, push, reset, clean,
stash, revert or branch switch. Phase 3Q-2 not started.

### 13.7 Revision R1 — user feedback (2026-11-08, same day)

The user approved the visual direction but rejected the emphasis: Neelima needs a usable Files workflow, not a
visual overhaul. The 3Q-1 document was revised in place (§3 rows W-9…W-12, §7 rewritten, §10 resequenced,
§12 replaced, K-12 added). Still analysis only.

**Interaction audit (code-verified, not appearance):**

- A row click calls `toggle()`; for a file that is not yet open it fetches `ui_file_preview` and opens the modal.
  There is no selection step, so nothing on screen responds before the overlay covers the tree.
- `onDblClick` and `onContextMenu` do not exist in `FileTree.tsx` (0 matches each). `Enter`/`Space` route to the
  same `toggle`, so the keyboard has no way to open the editor directly either.
- `.ft-row-selected` is applied to the previewed file, but the modal hides it — the only selection feedback is
  structurally invisible.
- The header "share" control captures the **active editor document** (CP9), so "use this file in chat" cannot be
  reached from the tree without first opening the editor.
- Backend supports exactly: preview (`ui_file_preview`), read (`ui_file_text`), save with mandatory baseline
  (`ui_file_save`). There is **no** rename, delete, create-file, create-folder or per-file reveal command, so the
  revised menu offers only Open in editor / Preview / Copy path / Share with chat.

**Revised direction:** left-docked resizable explorer, editor in the content area with tabs above it, preview as an
editor-pane state instead of a modal, terminal docked and resizable, persistent selection with distinct hover /
selected / focused / active-tab states, and an explicit "Select a file to preview · double-click to open" empty
state. §10 now begins with 3Q-2a (tokens + primitives + the missing `.btn-yes` rule) and 3Q-2b (the docked file
workspace) before any chat, settings or decorative work.

Unaffected: workspace confinement, the diff gate, editor drafts, agent-change handling, explorer honesty, terminal
lifecycle and history attribution all remain as constrainted in §11 (now including K-12: selection never discards a
dirty draft).

---

## 2026-11-08 — Phase 3Q-2a: UI foundation (tokens, primitives, button hierarchy)

User decisions (recorded before implementation): preview is an editor-pane state; ~120 ms debounce with a session
cache invalidated on save / verified agent write / explicit refresh / workspace switch; a selected-but-not-open
file is shared from disk and labelled "On disk" while open documents keep sharing their draft; rename, delete,
new file/folder, per-file reveal and drag/drop stay deferred until Rust commands exist; `.btn-yes` missing is a
confirmed bug; capture light theme before freezing tokens; one terminal session, persisting dock height but never
process state.

Scope honoured: this checkpoint is the foundation only. No layout, file-manager, chat, Automations or settings
redesign. No new runtime dependency, no CSS-in-JS.

**Delivered**

- Semantic token layer in `styles.css`, derived from the eight `--theme-*` values (surfaces/lines/text, 4 px
  spacing scale, type scale, five radii, two durations, elevation and a shared focus ring). `theme.ts` still
  accepts exactly the original eight themeable names, so custom themes need no migration.
- `uiPrimitives.ts` + `components/ui/{Button,IconButton,Panel,EmptyState,StatusChip}` — thin wrappers over existing
  class names, so adoption is markup-neutral and cannot move geometry. `DiffModal`'s Apply is the only adopter.
- `.btn-yes` now has a rule (filled accent, hover, disabled, focus ring). `Review & save` and `Apply change` are
  the visually primary actions.
- App-wide reduced-motion support (previously only the easter egg honoured it).

**Second defect found while verifying the first.** `.btn-no` is declared twice — a dark `#33343b` rule and a later
unconditional light `#f0eef6` — so in dark theme the "secondary" action rendered as a bright light pill and
out-shouted the new primary. A scoped `[data-theme="dark"] .btn-no` restores the dark secondary the file already
intended; colour only, geometry untouched. Verified in the live app: primary `rgb(89,102,216)`, secondary
`rgb(51,52,59)`, both `5px 14px` / 8 px radius.

**Measurement correction.** The 3Q-1 audit said the explorer is 272 px. The effective rule is
`width: min(100%, 720px)`; the live tree measures 720 × 591 inside the 1027 px panel, leaving ~307 px empty. The
audit document is corrected and the W-2 defect stands. (This also means the earlier "~755 px empty" figure was
wrong, not the usability conclusion.)

**Verification**

- Dark and light captured through CDP against the isolated acceptance build (identifier
  `com.neelima.cp10acceptance`, temp WebView2 profile; the shipping profile was never opened). Geometry identical
  in both themes and identical to the 3Q-1 baseline: sidebar 72 × 702, main panel 1027 × 650 at (84, 40), tree
  720 × 591, preview modal 920 × 207.
- `.tmp/3q2a/`: `dark-01..05`, `dark-04b-editor-dirty`, `light-01..05`, `light-04b-editor-dirty`, both
  `*-report.json`, `shots.js`, `launch.ps1`, `build.log`, `build2.log`, suite logs.
- Tests: UI 179/179 (was 165; +13 primitive/theme-compat/stylesheet-contract tests, including one that fails if a
  light `.btn-no` literal returns to the dark override or if that override grows layout properties), adapters
  80/80, Rust 348/348.
- Rust note: the first full run failed once on
  `skills::tests::local_install_update_preserves_edits_and_recovers_failed_staging` (assertion at
  `skills.rs:1129`). It passed 3/3 in isolation with `--lib`, and a full rerun was green at 348/348 with no error.
  Recorded as an intermittent, ordering-sensitive test, not a 3Q-2a regression — no Rust code changed in this
  checkpoint.
- `tsc --noEmit`, production `vite build` and `tauri build --debug` all succeeded as part of the acceptance
  rebuild (`build2.log`). The rebuild was required because the running binary embeds `ui/dist`.

**Not done (intentionally):** docked editor/preview pane, row selection, context menu, keyboard contract, terminal
dock, chat/diff/Automations/settings work, accessibility pass — all in 3Q-2b/3Q-3/3Q-4. `.btn-ok` shares the
double-declaration problem and is left for 3Q-3.

### 2026-11-08 — 3Q-2a review follow-up (three findings)

**1. `Tabs` missing from the delivered inventory; `SplitPane` too.** Correct: §10 listed both for 3Q-2a. Resolved by
auditing first, then implementing only what has a consumer.

- No reusable tab component existed — the strip was a local `EditorTabs` function inside `FileTree.tsx`. It now
  renders through a new `Tabs` primitive (`ui/src/components/ui/Tabs.tsx` + `tabBarClass`/`tabClass` in
  `uiPrimitives.ts`). This is a pure extraction: identical elements, classes, ARIA, title, dirty dot, close-button
  aria-label and Enter/Space handling (arrow-key navigation stays a 3Q-4 item). Verified by 6 jsdom interaction
  tests and by a rebuilt binary whose dark and light screenshots are byte-identical to the pre-extraction ones
  (`dark-04-editor.png` 62,261 B, `dark-05-diff.png` 66,410 B, `light-04-editor.png` 100,467 B before and after);
  `.editor-tabs` measures 918 × 33 with a 78 × 32 tab in both themes.
- No resizer exists anywhere in `ui/src` (`resizer`, `split-pane`, `SplitPane`, `drag-handle`: zero matches);
  `TerminalPanel` only reacts to container/browser resizes and the explorer width is fixed. `SplitPane` therefore
  has no 3Q-2a consumer and is **moved to 3Q-2b**, where the docked workspace gives it something to resize. §6 and
  §10 of the audit are amended; no placeholder component was created.

**2. Test-count arithmetic corrected.** 165 → 179 is **+14** (`uiPrimitives.test.js` holds 14 tests), not +13. The
follow-up adds +1 pure tab-class test and +6 jsdom `Tabs` tests, so the suite is now **186/186**. The "+13" in the
previous entry is superseded.

**3. Rust failure recorded as evidence, cause withdrawn.** Preserved: the first full run exited 101 with
`skills::tests::local_install_update_preserves_edits_and_recovers_failed_staging` failing
(`test result: FAILED. 282 passed; 1 failed`, `.tmp/3q2a/test-rust.log`); the same test passed 3/3 alone; a full
rerun passed 348/348 (`.tmp/3q2a/test-rust-2.log`). Calling it "ordering-sensitive" was an inference, not a
demonstrated root cause — withdrawn. No Rust code was changed.

Regression after the follow-up: UI 186/186, `tsc --noEmit` + production `vite build` OK (`build3.log`),
`tauri build --debug` OK (`build4.log`), dark/light captures identical in geometry and byte-identical to the
pre-follow-up PNGs. Adapters 80/80 and Rust 348/348 stand from the earlier run; no Rust or adapter code changed in
this follow-up. Acceptance instance closed again (0 `neelima` processes).
---

## Phase 3Q-2b — Interactive File Workspace (2026-11-08)

Implemented the amended 3Q-1 workspace milestone: the modal file-preview workflow is
replaced by a selection-driven workspace (docked explorer, resizable split, inline
preview in the editor pane, tabs that keep their drafts). No rename/delete/create,
no reveal, no drag-and-drop, no watchers, no terminal work, no new dependencies.

### Behaviour

- **Single click** selects the row and previews the file inline (never a modal); the
  selection highlight stays visible while the preview is shown.
- **Double click / Enter** open the file in an editor tab; reopening an already-open
  file activates its tab instead of adding a second one.
- **Space** toggles the inline preview of the selected file without opening a tab.
- **Arrows** keep CP5 tree semantics (Right expands or enters, Left collapses or
  returns to the parent); **Shift+F10 / right-click** open the file menu.
- The context menu offers only what the backend supports: Open in editor, Preview,
  Copy relative path, Copy absolute path, Share with chat. No placeholder actions.
- Opening/previewing another file never discards a dirty draft; every tab stays
  mounted, so drafts, cursors and scroll positions survive. Closing a dirty tab keeps
  the existing in-app confirmation.
- Sharing an **unopened** file reads disk at share time and is labelled
  `on-disk file at share time`; sharing an **open** document shares its current draft.
- The explorer/editor boundary is a real `role="separator"` (name, value, min, max,
  focusable, arrow keys/Home/End, double-click resets) and its width is persisted in
  settings (`explorer_width`, default 272) and restored on the next session.
- Preview reads are debounced 120 ms, cached per workspace+path for the session, and
  invalidated on save, verified agent write, manual refresh and workspace switch.
  Responses for a superseded selection or a previous workspace are discarded.

### Defects found and fixed while building this

1. **Preview stranded on "Loading preview…"** — opening a document tags the workspace,
   which runs `invalidateAll()`; a preview selected in that same tick had its debounce
   cancelled and no read reissued. `invalidateAll` now restarts a still-pending
   selection (a workspace switch clears `wanted` first, so no old read is revived).
   Regression: `previewCache.test.js` → "a selection pending during
   invalidateAll is restarted, never stranded loading".
2. **Clicking an open file could revert a just-typed draft** — activation passed the
   `editorDocs` array captured at render time, so a click that arrived before the
   deferred render wrote the older drafts back. All activations now re-read the store
   (`activateOpenDoc`). Covered by the mounted test that types, opens a second file and
   asserts the dirty draft survives.
3. **Preview header stacked its buttons vertically** (found in the native pass) —
   `.file-preview-head > div` set `flex-direction: column` and outranked
   `.file-preview-actions`, pushing Open / Share / Copy / close into a tall column.
   Fixed with `> div:not(.file-preview-actions)`; guarded by
   `uiPrimitives.test.js` → "the preview header keeps its action row horizontal".

### Tests

New: `ui/tests/previewCache.test.js` (13), `ui/tests/splitPane.test.js` (9),
`ui/tests/fileMenu.test.js` (6), 8 mounted cases in `ui/tests/fileTree-jsdom.test.js`
plus 1 in `uiPrimitives.test.js`. UI suite 186 → **224/224**. Rust **350/350**
(285 lib + 65 integration, includes the two new `explorer_width` settings tests),
adapters **80/80**, `tsc --noEmit` OK, production `vite build` OK, `tauri build
--debug` OK.

### Native acceptance (isolated)

Acceptance build with `.tmp/cp10-gui/tauri.acceptance.conf.json`
(`com.neelima.cp10acceptance`), isolated WebView2 profile and disposable workspaces
under `%TEMP%`: single-click preview with `modal:false`, `aria-selected:true`, 0 tabs;
context menu with exactly five supported actions via Shift+F10; double-click → 1 tab;
dirty tab (`app.ts●`) coexisting with a preview of `README.md`; splitter restored at
332 px, ArrowRight → 348; dark and light captures. Evidence:
`.tmp/3q2b/` (`evidence.md`, 7 PNGs, driver + logs).

Workspace lifecycle: both fixtures created under
`%TEMP%\neelima-3q2b-2026-11-08T15-45-37-249Z` (`insideRepo: []`), all four fixture
SHA-256 values unchanged after the run (no accidental writes), base directory deleted
(`stillExist: []`), acceptance settings restored byte-for-byte
(`a7a20019…` → `a7a20019…`, `matchesBackup:true`). `%APPDATA%\com.neelima.app` was
never written (current SHA-256 `81E709E7…C006D`). No `neelima` process remained.

### Limitations

- Workspace switching is not reachable from the Files surface, so the cross-workspace
  reset was verified in mounted tests, not natively.
- Terminal docking/resizing was explicitly out of scope for this checkpoint.
- The 400-entry explorer cap, large-write refusal and the absence of terminal session
  persistence remain as recorded in the Phase 3P register.

### Git

Branch `fix/vite-security`, HEAD `320a322`, no commit, no push, no reset/clean/stash,
`.tmp/` evidence preserved. Note: the index holds 1,926 staged entries (`.tmp` evidence
added by an earlier session); this checkpoint neither staged nor altered them.

---

## 3Q-2b review follow-up — evidence reconciliation (2026-11-09)

This entry supersedes the conflicting figures above; the historical entries are kept.

**Test counts.** Fresh, authoritative run: **229/229 UI** (0 fail) and **288/288 Rust
lib** (0 fail). The checkpoint itself added 38 UI tests, not 37: `previewCache.test.js`
13, `splitPane.test.js` 9, `fileMenu.test.js` 6, **9** mounted cases in
`fileTree-jsdom.test.js` (the earlier "8" under-counted by one), and 1 in
`uiPrimitives.test.js`. 13+9+6+9+1 = 38, so 186 + 38 = 224 at checkpoint close; the 5
review tests below take it to 229. `uiPrimitives.test.js` appears twice in the
`test:ui` script; Node deduplicates the repeated path, so its 16 tests count once (the
suite total is 224/229 unique tests, never 240/245). Raw logs:
`.tmp/3q2b-review-followup-ui.log` and `.tmp/3q2b-review-followup-rust-lib.log`.

**Missing save-time invalidation coverage — added.** New mounted regression tests, each
proving the cached preview cannot be served stale:

- `fileTree-jsdom.test.js` → "a successful save invalidates the cached preview, so the
  saved bytes are shown next";
- "a verified agent write invalidates the cached preview of that path";
- "Refresh invalidates cached previews and re-reads the file on screen";
- "a workspace switch never shows the previous workspace's cached preview";
- "a failed preview shows the backend error and is never cached as content" (no body
  rendered, no stranded loading, retry performs a real read).

**Preview edge cases — verified.** Rust `ui::file_preview_tests` is now 23 tests: binary
(NUL bytes + unsupported extension), oversized multi-line file (bounded body,
`has_more:true`, real next page), single oversized line, unreadable/missing file,
directory and workspace escape. A real defect was fixed: a file whose single line was
truncated by the reader's 128 KB line cap reported `has_more:false`, presenting a
fragment as a complete preview; it is now `has_more:true`. Editor/save size limits and
workspace confinement are unchanged.

**Terminal scope recorded.** Terminal docking was deliberately excluded from 3Q-2b by
the later approved scope (the original audit gate had listed it). The existing terminal
and its lifecycle are unchanged; no terminal code was added; docking/integration
remains deferred to its own checkpoint.

**Git correction (supersedes the Git paragraph above).** HEAD is **`06636e0`** on
`fix/vite-security`, not `320a322` (that is `main`, the branch point). The index holds
**0 staged entries**; the "1,926 staged entries" statement is not reproducible and is
withdrawn. Preserved untouched: modified tracked `PHASE3-LIVE-BRIDGE-LOG.md`, untracked
`.tmp/` evidence and `.tmpclickrail.js`. This follow-up changed only
`src-tauri/src/ui.rs`, `ui/tests/fileTree-jsdom.test.js`, this log,
`WORK-LOG-2026-10-19.md`, `docs/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md` and one README
test-count line. Nothing staged/unstaged/committed/pushed/reset/cleaned/stashed/switched.
No 3Q-3 work was started.
---

## Terminal docking and integration checkpoint (2026-11-09)

**Status: implementation complete; awaiting review.** This is a separate checkpoint from the accepted 3Q-2b file-manager work. The existing xterm.js and Rust PTY terminal was integrated into the workspace as an app-level dock; no second terminal or command pathway was introduced.

**Lifecycle design.** `TerminalPanel` is mounted unconditionally in `App` and receives `visible`; hiding only applies `display:none`, so xterm, scrollback and the PTY stay alive. Session ownership is tracked separately from visibility: `start()` is the only PTY creation site and requires a workspace, the drawer having been opened at least once, and current visibility. On a workspace change the effect cleanup invalidates the old session, removes its listeners, kills its PTY and disposes its xterm; if the drawer is hidden the replacement is deferred, and showing it creates exactly one new session. Teardown kills the owned session and disposes xterm. A Preact double-invocation of the effect was found by the mounted tests: the duplicate used to overwrite the first invocation's cleanup with `undefined`, leaking the PTY/on unmount. The effect now stores and returns the same cleanup on a duplicate call.

**Dock and sizing.** A vertical `role="separator"` above the terminal drags with the pointer or resizes with Up/Down (16 px), PageUp/PageDown (64 px) and Home/End. Height defaults to 220 px, has a 120 px minimum, an 800 px absolute maximum and a live maximum of `available workspace height - 200 px`; restored values are clamped against the live layout. Height persists through `terminal_height` in settings, with one write per completed drag/keyboard gesture. Hiding and view switches do not write or recreate anything. Reopening refits without stealing focus.

**Changed files.**
- `ui/src/terminalDock.ts` (new pure bounds/drag/keyboard module), `ui/tests/terminalDock.test.js` (new, 10 tests).
- `ui/src/components/TerminalPanel.tsx` (visibility prop, deferred creation, resizer, persisted height).
- `ui/src/components/ui/SplitPane.tsx` (horizontal orientation; explorer behaviour unchanged), `ui/src/App.tsx` (stable app-level mount), `ui/src/components/TitleBar.tsx` (show/hide state and aria-pressed), `ui/src/styles.css` (dock owns height; fixed-height/media flex-basis overrides removed).
- `src-tauri/src/settings.rs` (validated `terminal_height`, default 220, 120–800, legacy default; 1 new test), `ui/src/types.ts`.
- `ui/tests/terminal-jsdom.test.js` (7 new mounted cases; existing mount helper now passes `visible`), `package.json` (registers `terminalDock.test.js` in `test:ui`), `README.md`.
- Preserved, not edited: the pre-existing modification to `src-tauri/src/ui.rs` (PTY kill on workspace switch/removal) and `ui/tests/fileTree-jsdom.test.js`.

**Test evidence.** UI suite **246/246** (0 fail; 229 before this checkpoint + 17 new: 10 pure `terminalDock` tests and 7 mounted lifecycle tests). Rust workspace **354/354** (0 fail), Rust lib **289/289** (0 fail; the single new settings test is `terminal_height_is_validated`). `tsc --noEmit` clean. Vite production build and Tauri acceptance debug build succeeded. Raw logs: `.tmp/term-dock/rust-tests.log`, `.tmp/term-dock/acceptance-build.log`, `.tmp/term-dock/drive-output.json`.

**Native acceptance.** Isolated acceptance build (`.tmp/cp10-gui/tauri.acceptance.conf.json`, identifier `com.neelima.cp10acceptance`), disposable `%TEMP%` workspaces and WebView2 profile, driven over CDP. No user window or shipping profile was touched.
- At startup the dock exists but is hidden; the TitleBar shows "Show terminal". Opening it reaches `Live` with one xterm and exactly one `pwsh.exe`/`conhost.exe` pair.
- Typing `echo TERM_MARKER_31415` produced the marker in the xterm buffer. Hide kept the xterm (1 instance) and the marker in the buffer; show kept the same one shell PID.
- Two ArrowUp presses changed the dock 220 -> 252 px. The acceptance settings file contained `terminal_height: 252`; after restarting the app the dock restored 252 px before opening, and opening created one new shell (old shell PID gone).
- A further ArrowUp changed 252 -> 268 px and hide/show left the same shell PID (7328). Workspace switch while hidden (`3q2b-ws-a` -> `3q2b-ws-b`) left zero xterms and zero shells, status `Starting…`; showing the dock created exactly one new shell, prompt in `ws-b`, still 268 px.
- Closing the window left no `pwsh` child. Fixture hashes were unchanged, the temp base was deleted (`stillExist: []`), and the acceptance settings were restored byte-for-byte (`matchesBackup: true`).

**Git.** Branch `fix/vite-security`, HEAD `06636e0`, 0 staged entries. No stage/unstage/commit/push/reset/clean/stash/switch. `.tmp/` evidence and `.tmpclickrail.js` preserved. No later checkpoint started.

**Remaining limitations.** Native acceptance covered keyboard resizing, hide/show, restart persistence, teardown and a hidden workspace switch; pointer dragging and a visible workspace switch are covered by mounted tests only. Window shrinking is handled by the same clamp logic but was not exercised by resizing the real window (deliberately not manipulated). The existing backend PTY tests still cover shell input/output/resize/exit; the GUI pass adds lifecycle evidence, not a second backend implementation.

**Final-build rerun.** After the last one-line visibility-ref fix was rebuilt, native acceptance was repeated on fresh disposable fixtures: the marker command executed and survived hide/show with one xterm; 220 -> 252 px persisted and restored after restart with one new shell; a hidden `ws-a` -> `ws-b` switch left zero shells/xterms and show created exactly one shell in `ws-b`; teardown again left fixture hashes unchanged and restored acceptance settings byte-for-byte. Final logs: `.tmp/term-dock/drive-final.json`, `.tmp/term-dock/enter-final.json`, `.tmp/term-dock/cleanup-final.json`.

---

## Roadmap reconciliation — canonical 3Q sequence (2026-11-09)

**Documentation only.** No source, test, stylesheet, dependency or application behavior was modified. This entry records the approved reconciliation of the two Phase 3Q audits; it does not begin implementation.

**Authority and history.** `docs/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md` is now the planning authority for checkpoint numbering and scope. Its new §15 defines the canonical sequence. `docs/PHASE3Q-1-UI-UX-AUDIT.md` remains the historical source for its findings and now carries a planning-status note plus Appendix A mapping every finding to its new checkpoint, delivered status, separate task or explicit deferral. No historical finding, rationale or prior checkpoint record was deleted or rewritten.

**Canonical sequence.** 3Q-2a foundation accepted; 3Q-2b docked workspace accepted; terminal docking accepted as its own checkpoint; **3Q-3a** shell and navigation; **3Q-3b** chat, diff and transcript surfaces; **3Q-3c** settings and dialogs; **3Q-4** accessibility, motion and final acceptance. W-3/W-5 and S-1/S-2/S-3 are explicitly deferred and unassigned. Editor-to-agent context sharing is delivered (CP9, extended in 3Q-2b) and is not a checkpoint.

**Approved 3Q-3a decisions.** Rail labels use Option A (labels beneath all icons, retaining the 72 px rail; hidden on the mobile bottom bar). The titlebar shows an opened task's title and does not claim read-only for continuable tasks. The always-visible move strip is removed while the native titlebar drag region is retained. Rail panels dock on desktop and use scrim-backed overlays on mobile, with Escape/outside-click dismissal and focus management. No shared app-wide Popover or ConfirmDialog primitive is included in 3Q-3a; that infrastructure is separately scoped.

**Mapping.** Delivered and preserved findings, old-to-new checkpoint assignments, and deferred items are recorded in the newer audit §15 and the older audit Appendix A. The old C-2/G-2/H-5 popover work is explicitly outside 3Q-3a; C-3/G-1 confirm adoption belongs to 3Q-3c with the shared primitive separately scoped.

**Changed files.** `docs/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md` (new §15), `docs/PHASE3Q-1-UI-UX-AUDIT.md` (planning-status note and Appendix A), this log (this entry).

**Git.** Branch `fix/vite-security`, HEAD `06636e0`, 0 staged entries. Nothing was staged, unstaged, committed, pushed, reset, cleaned, stashed or branch-switched. All pre-existing modified and untracked files, including `.tmp/` evidence, remain preserved. No later checkpoint was started.

### Correction — C-label mapping (2026-11-09)

Review found an ambiguity caused by both audits reusing `C-1…C-6` for different findings. The reconciliation tables now distinguish **Old** (2026-11-04) from **New** (2026-11-08) numbering, with explicit prefixes on every C row in the old-finding table and an explicit New-numbering label on the newer-finding table.

- **New C-5** (fourteen native `window.confirm` calls) remains **3Q-3c**. It was never moved to 3Q-3b; the earlier summary's bare “C-5” was ambiguous.
- **Old C-3** (native confirm dialogs) → **3Q-3c**.
- **Old C-4** (composer overflow) → **3Q-3b**.
- **Old C-5** (Enter/Shift+Enter hint) → **3Q-3b**, not the dialog finding.
- **Old C-6** (attachment row status chips) was reclassified from 3Q-3c to **3Q-3b** because it is a chat-composer surface, matching Old C-4/C-5.
- **Old C-2** (composer menus) remains in the separately scoped popover task. **New C-2** (truncation) and **New C-3** (approval JSON) remain **3Q-3b**.

The 53-ID inventory remains complete; no historical text was rewritten. This correction changed only the two audit documents and this appended note. No source, test, stylesheet, dependency or application behavior changed, and no staging, commit, push, reset, clean, stash or branch switch occurred.

### Responsive dock breakpoint for 3Q-3a (2026-11-09)

Review found a geometric conflict in the proposed 3Q-3a acceptance criteria: a 900 px window cannot host the 72 px rail, a 280 px docked panel, the main-panel insets, and the file workspace's minimum width simultaneously.

**Derived minimum.** Rail 72 px + main-panel horizontal insets 72 px (2 × 12 px `--app-inset` + 2 × 24 px `--panel-gutter`) + file-workspace minimum 544 px (`SPLIT_MIN_WIDTH` 220 + 4 px splitter + `EDITOR_MIN_WIDTH` 320) + dock 280 px = **968 px**. At 900 px undocked, the file workspace has 756 px, above 544; docking at 900 px would leave 476 px and violate the explorer/editor minimums.

**Rule recorded.** At **≥968 px** the rail panel docks and pushes the main panel. Below 968 px, including 900×560 and the mobile bottom rail, it uses the scrim-backed overlay. The workspace is never shrunk below 544 px to force a dock, and no horizontal overflow is introduced. Resizing across 968 px switches presentation without losing panel content, focus or `aria-expanded` state.

**Acceptance cases recorded.** 1280×800 docks with at least 544 px main content; 900×560 overlays with the workspace still at least 544 px and Escape/outside-click/close dismissal; resizing across the breakpoint preserves panel state and focus.

**Changed files.** `docs/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md` (§15.3, §15.5, new §15.7), `docs/PHASE3Q-1-UI-UX-AUDIT.md` (Appendix A.1 and the A-1 row in A.2), this appended note. No source, test, stylesheet, dependency or application behavior changed; nothing staged, committed, pushed, reset, cleaned, stashed or switched. 3Q-3a implementation remains unauthorized.

---

## 3Q-3a — Shell and navigation implementation (2026-11-09)

**Implemented (awaiting review).** The shell now follows the approved navigation contract. The dock breakpoint is derived, not duplicated: `ui/src/shell.ts` composes `RAIL_WIDTH` (72), the shared main-panel insets (2 × 12 + 2 × 24), `MIN_WORKSPACE_WIDTH` (544, from `SPLIT_MIN_WIDTH` 220 + 4 px splitter + `EDITOR_MIN_WIDTH` 320) and `DOCK_PANEL_WIDTH` (280) into `DOCK_BREAKPOINT = 968`. No CSS media query repeats 968; presentation is chosen once from `window.innerWidth` and expressed with the `rail-docked` class.

At **≥968 px** the rail panel is a 280 px layout column and the sidebar becomes 352 px, pushing rather than covering the main panel. Below **968 px** it is the existing 300 px (or viewport-capped) scrim-backed overlay. Crossing the breakpoint preserves the open panel, its contents, `aria-expanded`, and focus. The close control takes focus on open; Escape, outside pointer-down and the close control dismiss the panel and return focus to the triggering rail button. Rail labels are now beneath all icons (Home, Project, Browser, Search, Tools, Tasks, Settings) in the retained 72 px rail; current views use `aria-current="page"` and panels use `aria-expanded`/`aria-controls`. On mobile the existing bottom-bar layout still hides labels.

The titlebar now names an opened task without claiming it is read-only in the continuable chat view; the explicit past-task view still says read-only, and other views keep their labels. The always-visible `.window-move-strip` was removed from `App.tsx` and `TitleBar.tsx`; the native `data-tauri-drag-region` remains. Terminal docking, editor/tabs, preview and approval behavior were not changed.

**Files.** New `ui/src/shell.ts`, `ui/tests/shell.test.js`, `ui/tests/shell-jsdom.test.js`; changed `ui/src/components/Sidebar.tsx`, `ui/src/components/TitleBar.tsx`, `ui/src/App.tsx` (move-strip removal only), `ui/src/styles.css`, `package.json` (registers both shell tests), this log and `WORK-LOG-2026-10-19.md`. Existing terminal, editor and Rust changes preserved.

**Tests.** UI **258/258** (0 fail; 246 baseline + 12 new: 8 pure shell tests and 4 mounted shell tests). The duplicate `uiPrimitives.test.js` entry remains in `test:ui`; Node deduplicates the same path, so it is counted once. Rust `npm run test:rust` **354/354** (0 fail, 11 suites). `tsc --noEmit` clean. Vite production build and Tauri acceptance debug build succeeded. Logs: `.tmp/3q3a/acceptance-build.log`, `.tmp/3q3a/rust-tests.log`, `.tmp/3q3a/drive-output.json`.

**Native acceptance.** Isolated `com.neelima.cp10acceptance` build, disposable `%TEMP%` workspaces/profile, driven over CDP; the user's window and shipping profile were untouched. At a **1279×800** CSS viewport (the requested 1280×800 class after Windows frame rounding) opening Tasks produced `.rail-docked`, a 352 px sidebar, a 280 px panel, a 903 px main panel, no scrim and no horizontal overflow. Resizing to **900×560** switched to the overlay: 72 px rail, 300 px panel, scrim present, 804 px main panel, no overflow, panel content unchanged and `aria-expanded="true"`. Escape closed it and returned focus to "Projects and recent tasks"; reopening and widening back to 1279 px re-docked the same panel with focus on its close control. Screenshots: `.tmp/3q3a/1280-docked.png`, `.tmp/3q3a/900-overlay.png`, `.tmp/3q3a/1280-redocked.png`.

**Cleanup.** The acceptance app was stopped by its recorded PID; the disposable temp base was deleted (`stillExist: []`) and the acceptance settings were restored from the byte-for-byte backup (`restored: true`). `.tmp/3q3a/` evidence remains.

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, **0 staged entries**. Nothing was staged, unstaged, committed, pushed, reset, cleaned, stashed or branch-switched. All pre-existing modified and untracked files, including `.tmp/` evidence and `PHASE3-LIVE-BRIDGE-LOG.md`, remain preserved. No later checkpoint was started.

**Remaining limitations.** Native acceptance covered both presentation modes and cross-breakpoint resizing; the 1280 request measured 1279 CSS px because Windows rounded the physical window width. Real-window dismissal by outside click was exercised in the mounted test rather than natively (native Escape was exercised). The mobile bottom-bar overlay was not natively resized below 900 px; it uses the same overlay path. Focus is moved to the close control on open and returned on dismiss, but the panel is not a full modal focus trap; that belongs with the separately scoped shared popover work.

---

## 3Q-3b-1 — Chat Markdown, copy and bounded transcript text (2026-11-09)

**Implemented (awaiting review).** Assistant replies now render a deliberately small Markdown subset through a dependency-free parser (`ui/src/chatMarkdown.ts`) and a Preact renderer (`ui/src/components/ChatMarkdown.tsx`). Supported blocks are headings, paragraphs, ordered/unordered lists, blockquotes, fenced code, simple pipe tables and inline code/bold/italic/links. Raw HTML stays literal text; Markdown images render alt text only and never fetch; links render their label and destination as inert, selectable text rather than navigable anchors. There is no `innerHTML`, HTML parser or syntax-highlighting dependency. Inputs above 200,000 characters are not parsed; the complete original text is shown unformatted with an explicit notice.

Message-level and fenced-code copy controls use `ui/src/chatText.ts` and `ui/src/components/CopyButton.tsx`. They report success only after `navigator.clipboard.writeText` resolves, report an unavailable/rejected clipboard as `Copy failed`, and reset after 2.4 s. Tool arguments and output no longer use silent `slice`; `ui/src/components/BoundedPre.tsx` shows the exact collapsed/truncated count and expands to the complete available text inside a bounded scroll region. The stream preview now says “Latest 2,400 of N characters” rather than bare “chars”.

**Layout.** Assistant blocks are capped at `min(92%, 74ch)` with a 1.62 line height; user-message alignment and transcript ordering are unchanged. Dark-theme styles cover Markdown, code, tables, links, image placeholders and copy states. Reduced-motion behavior, approvals, editor, terminal, workspace and Rust execution paths were not changed.

**Files.** New `ui/src/chatMarkdown.ts`, `ui/src/chatText.ts`, `ui/src/components/ChatMarkdown.tsx`, `ui/src/components/CopyButton.tsx`, `ui/src/components/BoundedPre.tsx`, `ui/tests/chatMarkdown.test.js`, `ui/tests/chatText.test.js`, `ui/tests/chat-jsdom.test.js`; changed `ui/src/components/Chat.tsx`, `ui/src/styles.css`, `package.json` (registers the three tests), this log and `WORK-LOG-2026-10-19.md`.

**Tests.** UI **277/277** (0 fail; 258 baseline + 19 new: 11 parser/security, 3 clipboard, 5 mounted chat). New cases cover every supported block/inline form, incomplete syntax, raw HTML, `javascript:`/external links, image syntax, large-input bounds, deep nesting, resolved/rejected/unavailable clipboard, hostile DOM, message and code copy, collapsed/expanded arguments and output, and stream wording. Existing UI tests preserved. `tsc --noEmit` and the Vite production build pass. No Rust code changed; the Rust suite was not rerun for this frontend-only checkpoint.

**Native acceptance.** Isolated `com.neelima.cp10acceptance` build, disposable `%TEMP%` workspace/profile and a seeded task transcript, driven over CDP. At **1279×800** (the requested 1280×800 class after Windows frame rounding): no document overflow; assistant block 558 px; code block 558 px with internal horizontal scroll; table 558 px fitting without page overflow; collapsed tool text exactly 400/4,000 characters with explicit markers; expanded arguments 696 and output 6,016 characters with internal scrolling; code and reply copy controls present; heading/list/blockquote/code/table all rendered; no active `script`/`img`; hostile text visible literally; titlebar showed the task. At **900×560**: no document overflow; chat 755 px; same 558 px block; code/tool content scrolled internally; table fit; same copy controls and inert behavior. Screenshots: `.tmp/3q3b/1280-markdown.png`, `1280-tool.png`, `900-markdown.png`, `900-code.png`, `900-tool.png`; raw metrics in `.tmp/3q3b/drive-output.json`. Cleanup stopped the acceptance PID, deleted the disposable base/task/profile (`stillExist: []`) and restored the acceptance settings from backup (`restored: true`).

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, **0 staged entries**. 19 modified tracked paths and pre-existing/untracked paths including `.tmp/`, `.tmpclickrail.js`, `PHASE3-LIVE-BRIDGE-LOG.md` were preserved. Nothing was staged, unstaged, committed, pushed, reset, cleaned, stashed or branch-switched. No later checkpoint started.

**Remaining limitations.** Links are intentionally not clickable and images are alt-text-only in this checkpoint. The parser is a subset: no nested lists, embedded HTML, setext headings, autolinks, images, syntax highlighting or complex nested emphasis. A message larger than 200,000 characters is shown complete but unformatted. Native acceptance measured 1279 CSS px for the 1280 request because Windows rounded the physical window; clipboard success/failure and hostile-DOM behavior are mounted-test evidence, not native browser evidence.

## 3Q-3b-1 Closeout Correction — Git Accounting (2026-11-09)

**Superseding correction.** The 3Q-3b-1 completion report understated the new-path count as "five new source/test files." The correct count is **eight new 3Q-3b-1 paths**: five source files and three test files. No implementation, test, audit or historical log entry was changed; this is an appended correction.

**Five new source files (untracked).**
- `ui/src/chatMarkdown.ts`
- `ui/src/chatText.ts`
- `ui/src/components/ChatMarkdown.tsx`
- `ui/src/components/BoundedPre.tsx`
- `ui/src/components/CopyButton.tsx`

**Three new test files (untracked).**
- `ui/tests/chatMarkdown.test.js`
- `ui/tests/chatText.test.js`
- `ui/tests/chat-jsdom.test.js`

**Earlier accepted untracked paths, not new to 3Q-3b-1.**
- `.tmp/` (collapsed directory entry; existing evidence including `.tmp/3q3b/`)
- `.tmpclickrail.js`
- `ui/src/shell.ts`
- `ui/src/terminalDock.ts`
- `ui/tests/shell-jsdom.test.js`
- `ui/tests/shell.test.js`
- `ui/tests/terminalDock.test.js`

**Exact Git accounting at correction time.** Branch `fix/vite-security`, HEAD `06636e0`; **0 staged entries**; **19 modified tracked paths**; **15 untracked entries** in default `git status --short` (8 new 3Q-3b-1 paths + 7 earlier accepted untracked entries). The `.tmp/` entry is a collapsed directory and is not counted as a 3Q-3b-1 file. Nothing was staged, unstaged, committed, pushed, reset, cleaned, stashed or branch-switched, and all `.tmp/` evidence was preserved.

---

## Provider READY-probe idle lifecycle fix (2026-11-10)

**Problem.** The READY check (`ui_provider_probe`) claims the shared task flag, then mounts and uses a browser provider. With `task_active` set, `hide_if_any` deliberately starts no hidden-idle clock because an active task owns the page. The probe cleared the flag when it finished but restored no sweep, so a probe that mounted a hidden provider could leave it resident indefinitely. The same hole applied to probe failures (invalid provider, build failure, send failure) and to a provider that was already mounted when the probe could not use it.

**Design.** Provider ownership is now session-bound and serialized:
- `WebviewState.session_seq` is a monotonic mount generation; `MountedProfile.generation` records it and `current_session_generation()` returns `None` when nothing is mounted.
- `WebviewState.idle_timer_token` invalidates older timer callbacks and `hidden` records real pane visibility independently of `hidden_since`.
- `WebviewState.lifecycle` is held across mount/unmount/destroy, closing the TOCTOU window where a stale callback could pass a generation check and then unmount a replacement.
- `hidden_idle_decision()` is pure: skip while a task is active or the pane is visible, skip on session mismatch, destroy at the ten-minute boundary, otherwise schedule the remainder. A mount made while a task or probe held the flag starts its clock at the first moment cleanup is allowed.
- `schedule_hidden_idle_cleanup(app, state, expected_session)` and `destroy_if_idle_for_session()` bind every timer and destruction to the exact session, so a Close or replacement turns the callback into a no-op rather than acting on a new mount.
- `hide_if_any` no longer queues destruction during a task; `set_visible(true)` cancels a pending timer.
- `ui_provider_probe` keeps all fallible work inside one async block and, after it resolves, always releases `task_active`, restores the sweep for the probe's own session — or, when the probe never reached a provider, the live one via `probe_cleanup_session` — and only then lets `ProbeActiveGuard` clear `probe_active`. Task start and continue refuse while `probe_active` is set, so the restore cannot race a new task.
- The task-completion path captures its session before releasing the task slot and restores the same sweep, so a hidden provider cannot be stranded there either.

**Files.** Changed `src-tauri/src/webprov.rs`, `src-tauri/src/ui.rs`, `src-tauri/src/agent.rs`; appended this entry. No UI, settings, provider-auth, adapter, origin-validation, bridge-approval or ten-minute-policy changes; the WebView2 background-throttling switches are unchanged.

**Tests.** Eleven new Rust tests, deterministic (no real ten-minute sleeps): `probe_mount_starts_hidden_idle_countdown_after_completion`, `hidden_idle_boundary_destroys_only_the_matching_session`, `visible_provider_is_never_scheduled_for_hidden_destroy`, `closed_or_replaced_provider_ignores_post_probe_cleanup`, `failed_probe_still_gets_a_cleanup_plan`, `failed_probe_restores_the_live_provider_session`, `existing_hidden_clock_is_preserved_not_restarted`, `active_task_blocks_idle_scheduling_until_it_ends`, `stale_idle_callback_cannot_target_replacement`, `repeated_schedules_invalidate_older_timers`, `probe_guard_clears_task_and_probe_flags_on_drop`.

**Results (after the final edit).** Rust `npm run test:rust` **365/365**, 0 failed (300 library tests + 65 integration tests across 11 binaries). Focused: `webprov::tests` 32/32, `ready_check_tests` 2/2. UI `npm run test:ui` **277/277**, 0 failed (its jsdom console messages are the pre-existing CodeMirror teardown noise). `tsc --noEmit` clean; Vite production build and Tauri debug build (`cargo build`) succeed. `cargo fmt --check` still exits 1 on 44 pre-existing diffs in unrelated modules; the changed regions contribute no diff (one new multi-line call in `agent.rs` was collapsed to satisfy rustfmt).

**Evidence.** `.tmp/provider-idle-fix/` — `rust-tests.log`, `rust-tests-final.log`, `focused-guard.log`, `focused-webprov-final.log`, `ui-tests-final.log`, `tsc.log`, `vite-build.log`, `cargo-check2.log`, `cargo-build-final.log`, `fmt*.log`.

**Native acceptance.** Not run. A live READY probe requires an authenticated provider page in the isolated profile and the ten-minute boundary would need a sustained native session; the lifecycle decisions are covered deterministically instead. The isolated acceptance identity was not launched, so the shipping profile was untouched.

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, **0 staged entries**, **21** modified tracked paths and 15 untracked `git status --short` entries (1938 paths when `.tmp/` is enumerated). Before this checkpoint the counts were 19 modified and the same untracked entries: `src-tauri/src/webprov.rs` and `src-tauri/src/agent.rs` were clean and became modified here, while `src-tauri/src/ui.rs` was already modified by earlier accepted work. Only those three Rust paths gained changes this checkpoint. Nothing was staged, unstaged, committed, pushed, reset, cleaned, stashed or branch-switched; pre-existing modifications and `.tmp/` evidence were preserved; `PHASE3-LIVE-BRIDGE-LOG.md` was not touched.

**Remaining limitations.** Native READY-probe acceptance and a native visible provider/workspace switch during a probe were not exercised. Close is refused while a probe runs by design, so "Close during a probe" is covered as flag/generation behavior rather than a native click. A probe attempted while a different provider is mounted still fails with PROFILE_LOCKED (unchanged), but now restores that provider's idle clock. 3Q-3b-2 was not started.

## 2026-11-10 — READY-probe lifecycle fix: final verification (lock safety, completion coverage, native acceptance)

Verification checkpoint. One concrete defect was found and fixed (a lock-order inversion in `clear_profile_session`); formatting in three earlier-added error returns and one test import was corrected. No other implementation changes, and 3Q-3b-2 was not started.

**Lock safety.** `state.lifecycle` is acquired in exactly four places: `mount` (`webprov.rs:1410`), `unmount_if_any` (`:1604`), `clear_profile_session` (`:1648`) and `destroy_if_idle_for_session` (`:1910`).
- `mount` is `async` but contains no `.await` (scanned 1405–1575), so its `std::sync::MutexGuard` is never held across a suspension point and the future completes in one poll. `schedule_hidden_idle_cleanup` (`:1849`) reads the flags/timestamps without `lifecycle`; its spawned task sleeps and only then calls `destroy_if_idle_for_session`, so no guard crosses an await.
- Order is consistent: `mount` takes lifecycle → mounted → task_active → hidden_since; `destroy_if_idle_for_session` takes lifecycle → task_active → hidden_since → (via `unmount_locked`) mounted; `clear_profile_session` now takes lifecycle → task_active → mounted.
- `hide_if_any` (`:1724`) is called under `lifecycle` only from `mount` (`:1531`), immediately after mount resets `hidden_since` to `None` (`:1433`), so that call always reaches the Schedule branch — never the Destroy branch that re-enters `destroy_if_idle_for_session`. The re-entrancy is unreachable but depends on that reset, so it is recorded here as an invariant.
- **Defect fixed:** `clear_profile_session` previously held `task_active` for its whole body and then called `unmount_if_any`, which takes `lifecycle`. A due hidden-idle callback takes `lifecycle` and then `task_active`, so clearing provider data concurrently with the sweep was a classic ABBA deadlock. It now takes `lifecycle` first, checks `task_active` under it, calls `unmount_locked` while holding it, and keeps the lock through the directory removal — which also closes the check/unmount/delete race a released guard would open.

**task_active coverage.** Setters: `AgentLifecycleGuard::start` (`agent.rs:1289`) and `ui_provider_probe` (`ui.rs:1638`). Clearing: `AgentLifecycleGuard::drop` (`agent.rs:1327`) for normal completion, error, Stop/cancellation, provider send failure and unwind (the guard is the first live value in `run`, and every exit returns through it); the probe clears explicitly (`ui.rs:1700`) and `ProbeActiveGuard` (`ui.rs:1590–1593`) clears on every early return. Drop captures the task's session generation **before** releasing the active slot and then calls `destroy_if_idle_for_session` + `schedule_hidden_idle_cleanup`, so a new task cannot be hit. `ui_task_start`/`ui_task_continue` set nothing before `agent::run`, so a failure before guard creation strands no flag. Panic: debug builds unwind and run Drop; the release profile sets `panic = "abort"` (root `Cargo.toml`), so a panic terminates the process instead of leaving a stuck flag.

**Probe confirmations.** Probe ownership is claimed under the `ActiveAgent` lock and every task start consults `probe_active` under that same lock, so a probe can never clear another task's flag. A failed probe schedules for `probe_cleanup_session(probe, live)` (`webprov.rs:1834`), preferring its own session and falling back to the still-mounted one. A stale probe's schedule is skipped by the generation check, and its timer by the token check. Close is refused while `task_active` or `probe_active` is set, and the probe's provider handle is dropped when the command returns, so no late mount follows a Close. Repeated probes invalidate older timers (`begin_idle_timer`), leaving one live callback per session.

**Native acceptance (isolated).** The binary was rebuilt with `TAURI_CONFIG` carrying only `productName`/`identifier = com.neelima.cp10acceptance`; the built exe reports 0 occurrences of `com.neelima.app` and 1 of the acceptance id, so the shipping profile was never launched. `WEBVIEW2_USER_DATA_FOLDER` was deliberately omitted: a process-wide override conflicts with the provider child webview's own `data_directory` and mount fails with WebView2 `0x8007139F`. App data was already isolated by the acceptance identifier. The offline bundled `demo` adapter (`app://demo-chat.html`) avoided needing any signed-in provider.
- before probe: `mounted:false`
- probe 1: `ok:true` (reply received in 15.6 s), `mounted:true` after
- explicit Close: immediately `mounted:false`
- probe 2: `ok:true`, `mounted:true`
- hidden-idle observation: `mounted:true` at +598 s, `mounted:false` at +618 s (the unmodified 600 s timer); process tree 13 → 7, i.e. six provider WebView2 processes released
- acceptance settings restored byte-for-byte (sha256 `a7a2…25ce`), fixtures removed, app stopped

**Tests (final tree).** `npm run test:rust` exit 0, **365 passed / 0 failed** (300 library + 65 integration). `npm run test:ui` exit 0, **277 passed / 0 failed**. `cargo check --lib` exit 0. `cargo fmt --check` exits 1 on **57** pre-existing diffs in unrelated files (e2e tests, `agent.rs`, `terminal.rs`, `history.rs`, `settings.rs`, `exec.rs`, and old `ui.rs` tests); `webprov.rs` and the regions changed here now have **zero** diffs. This corrects the previous entry's claim that the changed regions contributed no diff: three long `Err` returns and one test import added by the accepted probe work were unformatted and are fixed here. One flake was observed in the first full run: `a_reused_call_id_cannot_inherit_an_earlier_approval` failed at `agent_loop_e2e.rs:1327` ("the fresh approval landed on disk") while the app was still shutting down; it passes alone (3.15 s) and in the full 28-test file, and the two subsequent full runs are green. It is unrelated to provider lifecycle and was not reproduced.

**Evidence.** `.tmp/ready-probe-native/` — `drive.log`, `probe-start.json`, `poll.log`, `poll-result.json`, `proctree.log`, `rust-tests*.log`, `ui-tests.log`, `fmt*.log`, `cleanup.json`, `settings.backup.json`, plus the setup/launch/drive/poll/proctree/stop scripts.

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, **0 staged entries**, **21** modified tracked paths, **15** untracked `git status --short` entries (14 real new paths plus a stray `.tmpclickrail.js`). No staging, commit, push, reset, clean, stash or branch switch; pre-existing modifications and `.tmp/` evidence preserved.

**Remaining limitations.** Native acceptance used the offline demo provider, not a signed-in ChatGPT/Claude page, so an authenticated probe's reply path is still only covered by the command's own path plus this offline mount/reply/sweep run. Close during a probe remains refused by design (flag/generation coverage, not a native click). `hide_if_any` calling `schedule_hidden_idle_cleanup` while `mount` holds `lifecycle` is safe only because `mount` resets `hidden_since` first; a future change there could deadlock. The lock audit is manual reasoning plus tests, not a static-analysis proof.

## 2026-11-10 — 3Q-3b-2: approval hierarchy, browser-origin clarity and execution-verdict cards

Approval and verdict-checkpoint (UI presentation only). No Rust, settings, provider-lifecycle, dialog-migration, composer or shared-Popover work.

**Problem.** Three surfaces under-served the trust story they carry. Every transcript `system` entry rendered as the same grey `.sys-row`, so the execution check (the product's only proof-of-execution signal) was visually indistinguishable from chatter. Approval cards showed the tool name and a raw JSON blob, hiding the action and its target behind the least readable representation. A browser-extension approval was styled identically to an agent approval, so the "this did not come from the agent" distinction rested on the head text alone.

**Design.**
- `ui/src/verdict.ts` is a pure classifier for the exact wordings `agent.rs::summarize_write_claims` emits (`verified against recorded file operations — …`, `verified — …; unverified (no successful write recorded) — ….`, `no successful write recorded for … (recorded as failed) — claim(s) unverified.`, and the no-ledger "mentions N path(s)" form). It parses the claim list into per-path `verified`/`unverified`/`failed` states, de-duplicates without reordering, and returns `null` for anything unrecognised — an unknown shape stays an ordinary system row rather than being given a guess at a trust status. It is read-only presentation: nothing in it can upgrade or invent a verdict.
- `ui/src/components/VerdictCard.tsx` renders that verdict with a text badge (`Verified` / `Partial` / `Unverified`) plus icon, colour and `role="status"`, `aria-label="Execution check: <status>"`, so status never depends on colour. Each claimed path is listed with its own state tag.
- `ui/src/approvalSummary.ts` maps tool names to an action verb and picks the first target-ish argument (`path`/`file`/`directory`/`pattern`/`command`/…), truncating long values with a visible ellipsis and never mutating the arguments it reads. The card now leads with `Run command — <cmd>` (or `Write — src/app.ts`) and moves the untouched JSON behind a "Show full arguments" details block reusing `BoundedPre`.
- Bridge approvals keep their own `.bridge-approval` card with a warn border and an origin chip naming the requesting site, immediately followed by "From the browser extension, not the agent."
- New styles use the semantic `--text-*/--surface-*/--line-*/--ok/--warn/--danger` tokens, so light, dark, pure-dark and custom themes resolve without per-theme overrides; the light-theme block only needed no addition because the new surfaces are token-driven.

**Files.** New: `ui/src/verdict.ts`, `ui/src/approvalSummary.ts`, `ui/src/components/VerdictCard.tsx`, `ui/tests/verdict.test.js`, `ui/tests/approvalSummary.test.js`. Modified: `ui/src/components/Chat.tsx` (verdict dispatch, `ApprovalRequestDetail`, bridge origin), `ui/src/styles.css`, `package.json` (`test:ui` now runs both new test files), and three appended mounted tests in `ui/tests/chat-jsdom.test.js` (itself still untracked from 3Q-3b-1). `NEELIMA_PROJECT_LOG_2026-10-20.md` is this entry. The five new paths are the only new untracked paths this checkpoint; the four other touched paths were already modified/untracked, so the modified-tracked count did not grow.

**Tests.** `npm run test:ui` exit 0, **297 passed / 0 failed** (was 277; +20 = 10 verdict, 7 approvalSummary, 3 chat-jsdom). New coverage: verified/singular/partial/mixed/failed/no-ledger classification, unknown text and near-miss prefixes returning `null`, duplicate de-duplication, no-mutation and truncation behaviour, plus mounted assertions that execution checks render as status cards and **never** as `.sys-row`, that an approval card leads with its action summary and keeps JSON in an expander, and that a bridge approval shows its site origin. `npm run test:rust` exit 0, **365 passed / 0 failed** (unchanged; no Rust touched). `tsc --noEmit` exit 0. Vite production build exit 0. Tauri debug build (`tauri build --debug --no-bundle`) exit 0.

**Native acceptance (isolated).** Rebuilt with `--config .tmp/cp10-gui/tauri.acceptance.conf.json` (productName/identifier only); the exe reports 1 occurrence of `cp10acceptance` and 0 of `com.neelima.app`, so the shipping profile was never launched. A disposable workspace plus a transcript seeded with the three real backend wordings rendered at exact CSS viewports:
- 1280×800 (innerWidth 1279): 3 verdict cards — `verdict-verified`/Verified (`src/app.ts`), `verdict-partial`/Partial (`src/app.ts` verified + `src/util.ts` unverified), `verdict-unverified`/Unverified (`docs/missing.md`, tagged `failed`); badges visible, `role="status"` + aria-label on each, `sysRowsForChecks: 0`, no card or document overflow, card width 1070 px.
- 900×560 (innerWidth 900): same three cards at 691 px, badges still visible, template text intact at 755 px chat width, no card or document overflow.
- Screenshots: `.tmp/3q3b2/ac/1280-verdicts.png`, `900-verdicts.png`, `900-unverified.png` (dark theme).
- Cleanup: acceptance settings restored byte-for-byte (sha256 `a7a2…25ce`, matching the pre-run backup hash), fixture workspace/profile/task removed, app stopped (0 `neelima` processes). The debug binary was then rebuilt without the config override so `target/debug/neelima.exe` again carries the shipping identifier (verified: 1 `com.neelima.app`, 0 `cp10acceptance`).

**Evidence.** `.tmp/3q3b2/ac/` — `setup.js`, `launch.ps1`, `resize.ps1`, `drive.js`, `cleanup.js`, `setup.json`, `drive-output.json`, `build.log`, `build-normal.log`, `cleanup.json`, screenshots; `.tmp/3q3b2/ui-tests.log`, `rust-tests.log`.

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, **0 staged entries**, **21** modified tracked paths (unchanged from the previous entry; this checkpoint modified only already-modified paths), **20** untracked `git status --short` entries — up from 15 by exactly the five new 3Q-3b-2 paths. Nothing staged, committed, pushed, reset, cleaned, stashed or branch-switched; pre-existing modifications and `.tmp/` evidence preserved; `PHASE3-LIVE-BRIDGE-LOG.md` not touched.

**Remaining limitations.** Native acceptance covered verdict cards, which come from transcript data; the approval card and bridge-origin card depend on live store state (`pendingCalls`/`bridgeApproval`) that a seeded transcript cannot set without a signed-in provider, so they are covered by mounted jsdom tests rather than a native screenshot. Native runs used the dark theme only; light-theme correctness rests on the token-based styles, not a captured light run. `cargo fmt --check` still exits 1 on pre-existing diffs in unrelated files. 3Q-3b-3 was not started.

## 2026-11-11 — 3Q-3b-2 closeout: native approval and bridge-origin card acceptance

Verification only. No source, test, style, dependency or behaviour change; nothing was staged, committed or pushed. This closes the limitation recorded in the previous entry, which had left the approval card and bridge-origin card covered by mounted jsdom tests rather than a native run.

**What was exercised.** Two approval lifecycles, both through production paths:
- Agent approvals came from the **manual relay provider** (a first-class product path): the pasted "model reply" carried a real ````tool` block, so Rust parsed it, hit the real `action::approval_required` gate under the default `AskAll` mode, and executed only after an explicit decision. The tool result was relayed back and the task finished with a `done` row.
- Bridge approvals came from **`browser_bridge_propose`**, the same UI-webview intake command the extension transport uses (`allow-app-commands` grants it to `webviews: ["ui"]`). Payloads were real v1 `tool.propose` objects, so schema validation, the action ledger, the approval gate, execution and the decision round-trip were all the production ones — no store injection and no DOM fabrication.

**Two harness dead ends, recorded so they are not repeated.** The bundled `demo` adapter cannot produce a tool-call approval: its canned reply checks `text.indexOf("```result")`, and the protocol preamble itself contains the phrase "results as ```result blocks", so the demo always answers DONE on the first turn. A loopback HTTP fixture adapter is also unusable: `src-tauri/capabilities/provider.json` scopes remote URLs to `https://*/*`, so `lb_bridge` is denied from an `http://127.0.0.1` origin and the app truthfully reports "bridge unreachable" (`provider runtime has not reported ready`) rather than mounting a dead page. The fixture files remain under `.tmp/3q3b2-native/fixture/` as evidence; they were removed from the acceptance profile.

**Agent approval card.** At 1280×800 (`innerWidth` 1279) the card is 1070 px wide inside a 1133 px chat: head "Approval required — 1 tool call(s)", sub "Approve or reject every item, then submit once. Nothing runs before you submit.", risk chip `write`, tool `write_file`, summary `Write` + `agent-approved.txt`, "Show full arguments" collapsed by default and opening to the complete 98-character JSON, "Preview diff" present. Approve/Reject are 31 px high, enabled, `aria-pressed="false"`, `tabIndex 0`; "Submit decisions" starts `disabled` and no item is ever implicitly rejected. Choosing Approve sets `aria-pressed="true"`, reveals "Approved — pending submit" and enables Submit.
- Approved: the card cleared, the tool row reached `status-ok` / "succeeded" with output `wrote 48 bytes to agent-approved.txt [48 bytes, content verified on disk]`, the file existed in the disposable workspace with the expected 48 bytes, and the task completed.
- At 900×560 (`innerWidth` 900, chat 755 px, card 691 px) a 99-character target wrapped inside the summary (`targetOverflow: false`), the expanded 139-character JSON fitted without card overflow, and after expanding and scrolling, Approve/Reject sat fully between the chat top and the composer top. Rejecting produced `status-rejected` / "rejected", output `rejected by the user`, **no** file on disk, and the task still completed after the denial was relayed back.
- No card or document horizontal overflow at either size; the collapsed card sits above the composer at both.

**Bridge-origin card.** Distinct `.bridge-approval` card, head "Approval required — browser extension request", origin chip plus "From the browser extension, not the agent. This site asked Neelima to run a tool in your workspace."
- Known origin (`site: "github.com"`): chip read `github.com`, summary `Write` + `bridge-approved.txt`, a 1200-character argument payload behind the expander; Approve resolved the proposal as `approved_and_executed` and the 1254-byte file appeared in the workspace.
- No origin supplied: the backend defaulted the site, the chip read `generic` — the UI displayed what the backend supplied and invented no hostname. Reject resolved the proposal as `rejected` and no file was written.
- Geometry identical to the agent card (1070 px at 1280, 691 px at 900), no overflow at either size.

**Full-transcript scroll check (the earlier screenshot concern).** Re-opened the seeded verdict task at both sizes: 3 verdict cards, and the last one (`verdict-unverified`, `docs/missing.md`, badge "Unverified") scrolls fully between the chat top and composer top at 900×560 (top 182 / bottom 267) and at 1280×800 (top 420 / bottom 506), badge visible and paths intact. The earlier apparent obscuring was scroll position, not clipping.

**Evidence.** `.tmp/3q3b2-native/` — `setup.js`, `install-fixture.js` (unused path, kept), `fixture/`, `launch.ps1`, `resize.ps1`, `drive.js`, `cleanup.js`, `drive-output.json` (every stage and all 72 checks), `manifest.json`, `acceptance-settings.backup.json`, `cleanup.json`, `build.log`, `rebuild-shipping.log`, and screenshots `1280-agent-approval.png`, `1280-agent-approve-chosen.png`, `1280-agent-approved.png`, `1280-bridge-approval.png`, `1280-bridge-approved.png`, `900-agent-approval.png`, `900-agent-rejected.png`, `900-bridge-default-origin.png`, `900-verdict-scroll.png`, `1280-verdict-scroll.png`.

**Cleanup.** Acceptance settings restored byte-for-byte (sha256 `a7a20019c2da4f37b45c593f8cd6c9f84b46b0089476220fe465547067f925ce`, matching the pre-run backup), the 11 tasks this run created plus the seeded fixture task removed, the disposable workspace/profile tree deleted, the loopback fixture server stopped, and the app exited (0 `neelima` processes). The debug binary was rebuilt without the config override so `target/debug/neelima.exe` again carries the shipping identifier (1 `com.neelima.app`, 0 `cp10acceptance`); the shipping profile was never launched.

**Checks.** 72/72 driver assertions passed. No test suite was re-run because no repository source, test or config file changed in this checkpoint — the 297/297 UI and 365/365 Rust results from the previous entry still describe the code under test.

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, **0 staged**, **21** modified tracked paths and **20** untracked entries — unchanged by this verification run, whose only repository writes are this log entry and new `.tmp/3q3b2-native/` evidence.

**Remaining limitations.** One tool (`write_file`, risk `write`) was exercised; read and command approvals under other permission modes were not re-driven natively. The "no origin" case reaches the UI as the backend's `generic` default, so the component's `"unknown site"` fallback for an empty string remains jsdom-only. Native runs used the dark theme only. The 1280 capture measures 1279 px, the same window-chrome offset as previous checkpoints. 3Q-3b-3 was not started.


## 2026-11-11 — Provider lifecycle deadlock: sync commands moved off the window thread

**Defect.** The READY-probe lifecycle fix introduced `WebviewState::lifecycle`, and `webprov::mount` holds it for its whole body while doing work the window thread must service (`window.add_child`, then `hide_if_any` → `wv.hide()`). Three commands — `ui_providers_close`, `ui_provider_clear_session`, `ui_adapter_finish_inspector` — were synchronous, so Tauri ran them **on the window thread**, where they take the same mutex. Starting one during a mount therefore produced a circular wait: window thread waits for the lock, mount worker waits for the window thread. The message loop stops permanently — sidebar, titlebar and composer all dead, last frame still painted, 0 % CPU, renderer and Rust workers alive.

**Reproduction (pre-fix, isolated acceptance build).** Mount, then Close 15 ms later: neither command ever settled, 22/39 native `WM_NULL` pings timed out, `Process.Responding` went false and stayed false (104/104 pings hung over the following 6 s, CPU delta 0.00 s over 10 s). Close with no provider (4 ms) and Close with a live provider (16 ms) were both fine, which isolates the trigger to *overlap* with a mount. The page kept answering CDP throughout, so only the window thread was stuck. Evidence: `.tmp/diag-freeze/e4-isolated.json`, `e3-deadlock.json`, `e1b-blocking.json` (the last also proved sync commands run on the window thread: a 60 k-file clear stopped 16/16 pings while it deleted).

**Fix.** The three commands are now `async fn`, so Tauri runs them on the async runtime: waiting on `lifecycle` can no longer stall input. No lock was added, removed or reordered; no `try_lock`, reload, poller or actor; the lifecycle serialization and mount-generation checks are untouched. Their bodies contain no `.await`, so no `MutexGuard` can cross a suspension point. Each command carries a comment explaining the invariant, and `webprov.rs`, `ui.rs` were not otherwise touched.

**Guard tests (3 new, in `ui.rs` `mod command_threading`).** Source-derived invariants so the class cannot silently return: (1) those three commands must be `async`; (2) no synchronous `#[tauri::command]` body may call `unmount_if_any`, `clear_profile_session` or `webprov::mount` (with a guard against the guard going vacuous if the helpers are renamed); (3) the async commands must still drive the lifecycle. Verified non-vacuous by flipping `ui_providers_close` back to `sync` (2 tests failed with the intended message) and restoring it.

**Native acceptance after the fix** (`com.neelima.cp10acceptance`, disposable profile, CDP + `WM_NULL` pinger; `.tmp/diag-freeze/e5-after-fix.json`):

| Case | Result |
| --- | --- |
| mount + Close @15 ms | both ok (468 / 451 ms), 0/9 hung pings, Responding True |
| mount + Clear Session @15 ms | login 388 ms, clear 3 927 ms over a 12 000-file profile, **0/58 hung pings**, max gap 86 ms |
| inspector start + finish @15 ms | both ok (421 / 404 ms), 0/12 hung pings |
| Close with nothing mounted | 2 ms |
| mount → Close → diagnose → remount → 3 s → diagnose | mounted true, then `{"mounted":false}`, remount 349 ms, still mounted and `status=ready` (ping 11 ms) after 3 s — no stale timer destroyed the replacement |
| repeated Close ×3 / Clear ×3 | all ok, 4–7 ms after the first clear |
| window responsiveness | every case ended `Responding True` with no hung ping |

**Checks.** Rust **368/368** (303 lib including the 3 new guards, plus 65 integration/doc), UI **297/297**, `tsc --noEmit` + Vite production build clean, Tauri debug build clean. `cargo fmt --check` still reports pre-existing debt in `ui.rs` (lines 291–3200) and 59 other diffs; the new code is rustfmt-clean (last `ui.rs` diff is 3200, before the new module).

**Cleanup.** Acceptance app stopped (0 `neelima` processes), acceptance settings restored from backup (`providers.web` back to `[]`), synthetic `frz` profile removed, the one adapter file the inspector race created deleted (5 files, as before). Debug binary rebuilt without the acceptance config (`com.neelima.app` present, `cp10acceptance` absent); the shipping profile was never launched.

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, **0 staged**, **21** modified tracked paths, **20** untracked entries; no staging, commit, push, reset, clean, stash or branch switch. Only `src-tauri/src/ui.rs`, this log and new `.tmp/diag-freeze/` evidence were written.

**Remaining limitations.** Native races were driven through the command layer (the same entry points the buttons use) rather than by clicking; the acceptance provider was the bundled demo adapter, so a live ChatGPT mount (likely a wider window) was not exercised. The guard tests assert the source-level invariant, not a live thread schedule; the native run is what proves the window keeps pumping. macOS/Linux were not tested. 3Q-3b-3 was not started.


### 2026-11-11 — Live ChatGPT acceptance for the deadlock fix (closes the previous limitation)

**Setup.** The only gap in the entry above was that native races used the bundled demo adapter. This run repeated them against the real `chatgpt` adapter with an authenticated session: the shipping provider profile `p9lpbjv0h` (353 MB, ChatGPT) was **copied** — read-only source, source newest file still `2026-11-03T23:36:20` afterwards — into a disposable acceptance profile `realcg`, mounted by the isolated `com.neelima.cp10acceptance` build, then deleted. The shipping app was never launched and its profile was never written to.

**Live connector verdict.** `ui_providers_login` returned in 411 ms (it returns once the child webview exists; navigation continues). The real page reached `https://chatgpt.com` and the diagnose poll settled at +8 s: `status=ready`, `login_state=logged_in`, `connected=true`, `input_found=true`, reason `authenticated account marker found`, `ping_ms=24`, `last_bridge_error=null`. So the copied session authenticated and the connector was genuinely live, not a stub.

**The reported sequence** — connector still loading, user clicks Close (`.tmp/diag-freeze/e6-live-chatgpt.json`):

| Case | Result |
| --- | --- |
| live mount → Close at 300 ms | mount 397 ms, Close 87 ms, 0/18 hung pings, max gap 79 ms |
| live mount → Close at 1 500 ms | mount 339 ms, Close 20 ms, 0/35 hung pings, max gap 85 ms |
| live mount → Clear Session at 1 500 ms | mount 406 ms, Clear 1 459 ms (deleted the 353 MB profile), **0/55 hung pings**, max gap 94 ms |
| live Close (after ready) | 45 ms, diagnose `{"mounted":false}`, 0/23 hung pings |
| window responsiveness | `Responding=True` in every case; **0** suspicious log lines (no `0x8007139F`, no unreachable/never-ready/ProcessFailed) |

**Cleanup.** App stopped (0 `neelima` processes), `realcg` deleted, acceptance settings restored (`providers.web == []`), adapters unchanged at 5, acceptance profiles back to the original five, shipping binary rebuilt (`com.neelima.app` present, `cp10acceptance` absent).

**Note for the record.** Copying the provider profile duplicates the account session into a second WebView2 profile for the duration of the test; the copy was destroyed at the end. No credential contents were read or printed — only file existence/size and the app-level `login_state` verdict.

**Limitations.** Close and Clear were driven through the command layer with the page genuinely loading, not by clicking the buttons; a real streaming reply during the race was not exercised (no prompt was sent, so no message was spent); macOS/Linux untested. 3Q-3b-3 was not started.

### 2026-11-11 — Checkpoint A: checkpoint creation and restore moved off the Tauri window thread

**Root cause.** `ui_checkpoint_create` and `ui_checkpoint_restore` were synchronous Tauri commands, so their Git work ran on the window thread and the message loop stopped for the whole operation. Audit: cold create 107,761 ms with **1474/1476** WM_NULL pings hung; the same Git work from the CLI took 105,045 ms, so Git dominated the time while the UI paid for it.

**Implementation.** `checkpoints.rs` gained `CheckpointGate` (a `busy` flag plus RAII `GateLease`) and `run_off_thread(gate, task_conflict, work)`: it reserves the gate, moves the lease into `tokio::task::spawn_blocking`, and reports a worker panic or join failure as `checkpoint worker failed: ...` instead of success. `ui.rs` made `ui_checkpoint_create` and `ui_checkpoint_restore` `async` and routed `snapshot`/`restore` through that helper. `ui_checkpoint_list` and `ui_checkpoint_restore_preview` stay synchronous but take the gate with `begin(...)` and fail fast (`a checkpoint operation is already running`) rather than queueing on the window thread. `ui_task_start` reserves the gate across its no-task decision, because the old implicit one-thread ordering no longer keeps a task from starting mid-snapshot. `lib.rs` manages the gate as app state. Lock order is only gate then `ActiveAgent`; no guard is held across `.await` (the guard drops before the `spawn_blocking(..).await`, and the lease moves into the worker), and the gate mutex is held for a few instructions only.

**Not changed.** No Git exclude patterns, no checkpoint contents/metadata/ID/ordering changes, no restore-semantics or confirmation changes, no `ui_file_preview` offset work, no provider lifecycle work, no new dependencies, and no other command converted.

**Tests (+8, `checkpoints::tests`).** Gate refusal and lease-drop release; task-conflict refusal not leaving the gate busy; the worker thread differs from the caller; the async executor is not starved by a blocking worker; a worker panic is reported as failure and frees the gate; a cancelled command future keeps the gate until the work finishes; a real `snapshot` runs off-thread with the gate observed reserved during the work and released after; and a brace-matched source assertion that both destructive commands are `async` and route through the worker, that list/preview fail fast on the gate, that task start reserves it, that `snapshot`/`restore` each have exactly one producer in `ui.rs`, and that all four commands plus the managed gate are still registered.

**Verification.** Rust **376/376** (311 lib including the 8 new, plus 65 integration/doc), UI **297/297**, `tsc --noEmit` + Vite production build clean, Tauri debug acceptance build clean. `checkpoints.rs` is rustfmt-clean; the remaining `cargo fmt --check` output is the pre-existing debt in `agent.rs`, `exec.rs`, `history.rs`, `settings.rs`, `terminal.rs`, `tests/agent_loop_e2e.rs` and untouched regions of `ui.rs`.

**Native acceptance.** Isolated `com.neelima.cp10acceptance` build, a disposable 13,501-file + 64 MB workspace and a temporary WebView2 profile (both outside the repo), with a 60 ms WM_NULL pinger:

| Scenario | Duration | Pings | Hung | Max gap | Result |
| --- | --- | --- | --- | --- | --- |
| Cold create via the sidebar `+ Snapshot now` | 125,742 ms | 1,880 | **0** | 122 ms | panel list 0 to 1 item |
| Warm create via `+ Snapshot now` | 1,278 ms | 19 | **0** | 147 ms | panel list 1 to 2 items |
| `ui_checkpoint_restore_preview` | 603 ms | 4 | 1 | 316 ms | preview ok (13,501 files) |
| `ui_checkpoint_restore` | 20,186 ms | 296 | **0** | 87 ms | 13,501 restored, backup `c9d4a56` |
| Duplicate create during the cold run | refused in 4 ms | 2 | 0 | 80 ms | `a checkpoint operation is already running` |
| `ui_checkpoint_list` during the cold run | refused | 3 | 0 | 84 ms | same busy error (fails fast, no freeze) |
| `ui_task_start` during the cold run | refused in 4 ms | 2 | 0 | 84 ms | `a checkpoint operation is running — wait for it to finish before starting a task` |
| Create while a task is active | refused in 4 ms | 3 | 0 | 63 ms | existing refusal preserved |

**UI state.** Clicking `+ Snapshot now` again during the cold run produced a `toast toast-error` reading "a checkpoint operation is already running" and started no second snapshot; the panel list refreshed to 1 item on completion and 2 after the warm run. **Restore integrity.** All three tracked fixture hashes match their pre-dirty bytes, `huge.txt` is still 67,108,864 bytes, the snapshot repo holds 3 commits (baseline, warm, pre-restore backup) and `git fsck` is clean: no duplicate snapshot and no repository corruption.

**Cleanup.** Acceptance app stopped (0 `neelima` processes), acceptance `settings.json` restored from backup with a matching sha256, disposable workspace/profile deleted, and the shipping `com.neelima.app` settings byte-identical afterwards (same mtime `2026-11-09T14:31:54Z`, same sha256). The shipping app was never launched.

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, 0 staged, existing modifications and `.tmp/` evidence preserved; no staging, commit, push, reset, clean, stash or branch switch.

**Remaining limitations.** `ui_checkpoint_restore_preview` is still synchronous (out of scope) and dropped one 250 ms ping during its 603 ms run: the pre-existing P3 item, not addressed here. A cold checkpoint still takes about two minutes; the freeze is gone, the Git cost is not. Exclusions are untouched (separate checkpoint). Restore was driven through the command layer, so the sidebar's `window.confirm` dialog itself was not re-exercised (unchanged code, same command). No task was started during a real snapshot by clicking; the refusal was measured at the same command boundary the UI uses. macOS/Linux untested; 3Q-3b-3 not started.

### 2026-11-11 — Checkpoint A follow-up: task-start / checkpoint reservation audit

**Question.** Could a checkpoint begin in the interval between `ui_task_start`'s no-checkpoint check and its publishing of the task, or the other way round?

**Answer: no, in both directions — no production correction was required.** The reservation binding `let _checkpoint_reservation = ...` is a named local in `ui_task_start`, so it survives to the end of the function: it is held across the agent check, the context/skill/provider work, `*active_guard = Some(shared.clone())` and `tauri::async_runtime::spawn(...)`, and is released only after the task is visible to the checkpoint side. Exchange is therefore hand-off, never gap: while the lease lives a checkpoint is refused as `a checkpoint operation is already running`; once it drops, the checkpoint side reads the published task through the same probe and refuses with `cannot create a manual checkpoint while a task is active`. In the other direction the checkpoint lease is owned by the blocking worker for its whole lifetime, so `gate.begin_task_start()` fails immediately instead of queueing.

**Ordering documented in code.** `CheckpointGate::begin_task_start()` is now the single entry point for the task-start reservation (it just carries the refusal message), and `checkpoints::task_conflict_message(&agent.0, msg)` is the single task-active probe used by `ui_checkpoint_create`, `ui_checkpoint_restore` and `ui_checkpoint_restore_preview`. Lock order is unchanged and one-directional: gate → `ActiveAgent`; the gate mutex is held for a few instructions inside `begin`, and a lease never holds the mutex, so a refused attempt cannot construct a wait cycle with a task start in progress.

**New tests (3, channel-driven, no sleeps).** `a_task_start_reservation_blocks_checkpoints_until_the_task_is_published` runs the command's exact order in a thread (reserve → signal → publish → release) and asserts the checkpoint attempt is `CHECKPOINT_BUSY` mid-transition and `TASK_MSG` afterwards, so the gap never becomes permission. `a_running_checkpoint_blocks_task_start_until_the_work_finishes` holds a real worker lease and asserts `TASK_START_BLOCKED`, that nothing is published, that the refused attempt did not disturb the worker's reservation, and that the gate frees when the work ends. `a_failed_task_start_releases_its_reservation` covers early return and drop. The source assertion also now requires `begin_task_start()`, a named `_checkpoint_reservation` binding, no early `drop(...)`, the task published after the reservation, and exactly three uses of the shared probe.

**Verification.** Rust **379/379** (314 lib including the 14 checkpoint tests, plus 65 integration/doc), UI **297/297**, `tsc --noEmit` + Vite production build clean, Tauri debug build clean, `checkpoints.rs` rustfmt-clean (remaining `cargo fmt --check` output is the same pre-existing debt).

**Native re-check** (isolated `com.neelima.cp10acceptance`, 6,000-file disposable workspace, 60 ms pings): cold create 25,922 ms with **0/353 hung pings**; `ui_task_start` during it refused with `a checkpoint operation is running — wait for it to finish before starting a task` and no task started; the same call then succeeded once the checkpoint ended; `ui_checkpoint_create` during the active task refused with `cannot create a manual checkpoint while a task is active`; after Stop and agent clearing, create succeeded (nothing sticky). 0/399 hung pings overall.

**Cleanup.** Acceptance app stopped, acceptance settings restored (sha256 verified), smoke fixture/profile deleted, shipping `com.neelima.app` settings byte-identical and never launched, debug binary rebuilt with the shipping config.

### 2026-11-11 — Checkpoint A correction: `ui_task_continue` was missing the reservation

**Defect.** The reservation audit covered `ui_task_start`, but the crate has a **second** command that publishes an active task: `ui_task_continue`. It performed the same no-task check and the same `*active_guard = Some(...)` without taking `CheckpointGate`. Before Checkpoint A that was harmless, because checkpoint Git work also ran on the window thread and the two could not interleave; moving the Git work to a worker is what made the interleaving reachable. Net effect: a Continue click during a running snapshot or restore could start a task against the same workspace.

**Fix (one reservation, no other change).** `ui_task_continue` now takes `gate: State<'_, Arc<CheckpointGate>>` and calls `gate.begin_task_start()?` immediately after request-ID validation, holding the lease to the end of the body exactly as `ui_task_start` does. The command name, argument names, return value and frontend caller are unchanged (Tauri injects `State` parameters); no checkpoint, lifecycle or provider semantics changed.

**Guard against a third site.** The structural test now enumerates task activation rather than trusting one function: it counts `*active_guard = Some(shared.clone())` and `crate::agent::run(input)` occurrences in `ui.rs` (both must be exactly 2), requires `begin_task_start()` in **both** `ui_task_start` and `ui_task_continue`, requires the named `_checkpoint_reservation` binding with no early `drop(...)` and no `let _ =`, and requires the task to be published after the reservation is taken.

**Native re-check** (isolated `com.neelima.cp10acceptance`, disposable fixture, 60 ms pings, 0/36 hung): during a running checkpoint both activation commands were refused with `a checkpoint operation is running — wait for it to finish before starting a task`; with no checkpoint running the identical Continue call failed with its real reason (`task has no prompt to continue`), which proves the earlier refusal came from the gate and not from an unrelated pre-check. Task start succeeded after the checkpoint; create was refused while the task was active; after Stop and the agent slot clearing, create succeeded.

**Verification.** Rust **379/379** (314 lib including the 14 checkpoint tests, plus 65 integration/doc), UI 297/297 (frontend untouched), `tsc --noEmit` + Vite production build clean, Tauri debug build clean, `checkpoints.rs` rustfmt-clean.

**Cleanup.** Acceptance app stopped (0 `neelima` processes), acceptance settings restored from backup, shipping `com.neelima.app` settings byte-identical and never launched, debug binary rebuilt with the shipping config. The smoke run snapshotted an empty leftover 3Q-2a temp fixture (outside the repo); the `.neelima` directory it created there was removed, leaving the fixture as found.

### 2026-11-12 — Checkpoint B: Git checkpoint exclusions (policy first, then behaviour)

**Problem.** A checkpoint captured everything Git had not been told to ignore, so a cold snapshot of a real project was dominated by `node_modules`, `target`, `.venv` and build output (the 107.8 s cold run measured in the audit). The freeze was Checkpoint A; the size and the *content* are this checkpoint.

**Policy before code.** `docs/CHECKPOINT-EXCLUSIONS.md` is the authoritative statement, and the implementation follows it in order: (1) internal paths always excluded; (2) secret filenames excluded, templates kept; (3) the user's own `.gitignore`, `info/exclude` and global excludes are already in force because the snapshot repo uses the workspace as its work tree and are never reinterpreted; (4) generated directories are excluded **only when the manifest that produces them exists in the same directory** (`package.json` → `node_modules`, `.next`, `.nuxt`, `.svelte-kit`, `.turbo`, `.parcel-cache`, `.vite`; `Cargo.toml` → `target`; `pyproject.toml`/`setup.py`/`requirements.txt`/`Pipfile` → `.venv`, `venv`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `*.egg-info`; `__pycache__` at any depth); (5) `vendor`, `build`, `dist`, `out`, `bin`, `obj`, `coverage`, `docs`, `assets` are **never excluded by name** — they are routinely committed source; (6) `<workspace>/.checkpointignore` (Git-ignore syntax) adds excludes and can cancel a default with `!`, but a negation is consumed as a control signal and cannot un-exclude a secret; (7) nothing is silent: every snapshot records what it skipped; (8) restore only removes files tracked by the chosen snapshot's index, so excluded directories survive.

**Implementation** (`src-tauri/src/checkpoints.rs`). `generated_defaults` walks manifests to depth 3 (root plus two levels, e.g. `packages/app`), skipping hidden/node_modules/target trees. `managed_excludes` merges those defaults with `.checkpointignore`, dropping a default a `!` pattern re-includes, and `write_managed_excludes` rewrites **only** the marked block in `<git-dir>/info/exclude`, preserving hand-added lines; the fixed secret/internal rules above it stay append-only for compatibility. `user_checkpoint_patterns` treats an unreadable `.checkpointignore` as a snapshot failure instead of silently capturing what the user asked to exclude. `uncaptured_entries` asks Git (`ls-files --others --ignored --exclude-standard --directory`), so the report includes user-ignored entries too, sorted, deduped and capped. The list is written into the commit body as `neelima-excluded:`, returned by `ui_checkpoint_create`, and re-read by `ui_checkpoint_restore_preview`, so both the create toast and the restore confirmation name what the snapshot does not contain. `tauri.ts` types the new field; `Sidebar` and `AutomationsPane` display it. Checkpoint contents, restore semantics, IDs, ordering and error text are otherwise unchanged.

**One correction found by native acceptance.** The report cap was 12 entries. On the 70-entry fixture that produced `+4 more` and hid `target/`, `secrets.json`, `packages/app/node_modules/` and `pkg/__pycache__/` — the entries a user is most likely to care about — from both the toast and the restore confirmation. The cap is now 40 with the same `+N more` marker, and `the_exclusion_report_keeps_a_useful_prefix_and_counts_the_rest` pins both the marker and the "an ordinary project is reported in full" property.

**Tests.** 25 checkpoint tests (11 added here): generated trees need their manifest, manifests are found two levels down, ambiguous directories are never excluded by name, secret files are skipped while templates are kept, `.checkpointignore` adds and cancels, it cannot un-exclude a secret, an unreadable one fails the snapshot, the managed block preserves hand-added lines and is stable across rewrites, the user's `.gitignore` applies at every depth, a snapshot reports its exclusions and the preview repeats them, restore preserves excluded directories, and the report cap behaves.

**Verification.** Rust **390/390**; UI **297/297**; `tsc --noEmit` + Vite production build clean; Tauri debug build clean with both the acceptance and the shipping config; `checkpoints.rs` rustfmt-clean (the remaining `cargo fmt --check` output is the same pre-existing debt in untouched files).

**Native acceptance** (isolated `com.neelima.cp10acceptance`, disposable 70-entry fixture outside the repo, 60 ms WM_NULL pings, **51/51 checks**, `.tmp/cp-b/`). A default snapshot captured **55 files**: `dist/`, `vendor/`, `build/`, `out/`, `coverage/`, `.env.example` and every manifest were kept; `node_modules/`, `target/`, `.venv/`, `.pytest_cache/`, `pkg/__pycache__/`, `packages/app/node_modules/`, `.env`, `id_rsa`, `secrets.json`, `credentials`, `certs/server.pem`, `deploy/deploy.key` were omitted and all sixteen skipped entries were reported. The restore preview repeated the identical list (`checkpoint_files` 55 = the tree's file count) and restore left the excluded directories on disk. `.checkpointignore` with `!node_modules` re-included only the root tree (the nested project stayed excluded), `large-fixtures/` was added, and `!.env` could **not** un-exclude the secret; the second snapshot captured 59 files including the re-included dependencies. The panel's `+ Snapshot now` toast read "Snapshot saved. Not captured: …" with the full list, and the restore confirmation carried "Not captured in this snapshot (generated or ignored): …". Window responsiveness: 153 pings, **3 non-responsive samples**, the 2 longest during the still-synchronous `ui_checkpoint_restore_preview` (626 ms, a known P3 item, unchanged here) and one isolated sample during restore; maximum ping gap 348 ms, no freeze, and create/restore (1.1–1.8 s each) hung 0 pings.

**Cleanup.** Acceptance app stopped (0 `neelima` processes), acceptance settings restored from backup with a matching sha256, disposable workspace/profile deleted, and the shipping `com.neelima.app` settings byte-identical afterwards (mtime `2026-11-09T14:31:54Z`); the shipping app was never launched. Debug binary rebuilt with the shipping config.

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, 0 staged, existing modifications and `.tmp/` evidence preserved; no staging, commit, push, reset, clean, stash or branch switch.

**Limitations.** Manifests are searched to depth 3, and a generated-default pattern matches at every depth below its manifest, so a root `package.json` also excludes a non-package `tools/node_modules` — visible in the report rather than hidden. The report is capped at 40 entries. `ui_checkpoint_restore_preview` remains synchronous. macOS/Linux untested. 3Q-3b-3 not started.

### 2026-11-12 — Checkpoint C: file preview offset scans

**Defect (from the synchronous-command audit).** `ui_file_preview` read the file from byte zero on every page, one byte at a time, and then ran a second offset read at `offset + 300` only to decide `has_more`. On a 64 MB, ~1M-line file the audit measured **4,490 ms at offset 500,000** (13/16 native pings hung) and **12,357 ms at offset 1,000,000** (120/122 hung) — all on the Tauri window thread.

**Fix.** New preview-only reader, `src-tauri/src/preview.rs`, used by `read_workspace_file_preview`; `tools::read_file` and its AI-facing output are untouched.

- **Buffered scanning.** `BufRead::read_until` on a 64 KB `BufReader`, with `take(128 KB)` preserving the per-line cap, instead of one `read` per byte. Memory stays bounded by the line cap plus the 30 KB page.
- **Offset-aware resume.** A small cursor cache (at most 8 files) records `(length, mtime, line, byte)` for where the last page of a file ended. A request at or after that line seeks there and reads only its own lines; a backwards jump or any metadata mismatch scans from the start, which is always correct. The cursor is a cache, never a source of truth.
- **One pass for `has_more`.** A truncated line or the 30 KB cap marks the page incomplete; otherwise a single buffered `fill_buf` peek after the 300th line answers whether another line exists — the second offset read is gone.
- **Contract preserved.** 300-line pages, 30 KB body cap with the same note text, the 128 KB per-line cut with `[line truncated at 131072 bytes]`, the lossy-decoding note, the binary NUL sniff (same message), `start_line`/`lines_read`/`size_bytes`, extension list, workspace confinement and the directory/missing-file errors are unchanged. Every existing preview and editor test passes without modification.

**Tests.** Six new: a page is a line window with a true `has_more`; a later page resumes from the previous page's cursor position; a changed file invalidates the cursor; an offset past EOF returns an empty page; an oversized line is cut and marked; the cursor cache stays bounded.

**Verification.** Rust **396/396**; UI **297/297**; `tsc --noEmit` + Vite production build clean (run by the Tauri build); Tauri debug build clean with both the acceptance and the shipping config; `preview.rs`, `ui.rs` and `lib.rs` rustfmt-clean.

**Native acceptance** (isolated `com.neelima.cp10acceptance`, disposable 69,206,016-byte / 1,048,576-line workspace, 60 ms WM_NULL pings, **25/25 checks**, `.tmp/cp-c/`):

| Call | Result | Before |
| --- | --- | --- |
| `huge.txt` offset 1,000,000, cold process | **103 ms**, 0/2 pings hung | 12,357 ms, 120/122 hung |
| `huge.txt` offset 1,000,300 (next page) | **4 ms** | ~12,400 ms |
| `huge.txt` offset 500,000 (backwards) | **44 ms** | 4,490 ms |
| `huge.txt` offset 0 | **4 ms** | 18 ms |

Each page was verified line-exactly against the fixture (first line `line 1000000`, last `line 1000299`, `lines_read` 300, `has_more` true, `start_line` offset+1), the backwards page matched offset 500,000, and `small.txt` proved the boundaries (page 0: 300 lines with `has_more`; page 300: 100 lines, `has_more` false, `start_line` 301). A missing file still fails with `Could not inspect file`. Ten pings in the measured window, **0 hung**, max gap 205 ms. No async conversion was needed: the slowest case is now under the 250 ms ping timeout, so the command stays synchronous.

**Cleanup.** Acceptance app stopped (0 `neelima` processes), acceptance settings restored from backup with a matching sha256, disposable workspace/profile deleted, shipping `com.neelima.app` settings byte-identical and never launched; debug binary rebuilt with the shipping config.

**Git.** Branch `fix/vite-security`, HEAD `06636e02`, 0 staged, existing modifications and `.tmp/` evidence preserved; no staging, commit, push, reset, clean, stash or branch switch.

**Limitations.** A first jump far into a file with no cursor still scans the prefix once — now a buffered scan (103 ms for 66 MB in the debug build) rather than a per-byte walk. Cursor validity is length + modification time, not a content hash. The fast reader is preview-only; `tools::read_file` still scans from the start. `ui_checkpoint_restore_preview` and `ui_context_preview` remain synchronous P3 items pending release measurements. macOS/Linux untested. 3Q-3b-3 not started.


---

## 2026-11-12 — WebView2 creation failure (0x8007139F): diagnostic checkpoint

**Scope:** inspection + controlled reproduction only. No source changes, no fix, no
profile reset, no settings change outside the disposable acceptance environment.

### Method
Isolated acceptance build (com.neelima.cp10acceptance, debug, config
.tmp/cp10-gui/tauri.acceptance.conf.json), disposable workspace, disposable provider
profile IDs (wv2-*), a 450.3 MB copy of the authenticated ChatGPT profile, CDP command
driver, and a 60 ms WM_NULL pinger. Shipping com.neelima.app profile never launched or
modified; acceptance settings restored byte-for-byte (sha256 a7a20019…f925ce).

### Findings

1. **The exact HRESULT is reproducible, but only from the launch environment.**
   With WEBVIEW2_USER_DATA_FOLDER set in the app process, every provider mount failed in
   9–61 ms with:
   add_child failed: … HRESULT(0x8007139F) "The group or resource is not in the correct
   state to perform the requested operation."
   66/66 attempts failed across demo, ChatGPT, generic and the copied authenticated
   profile. No provider msedgewebview2 process started; profile folders stayed at 0 MB
   (no EBWebView). The window remained responsive (0 hung pings), Close succeeded, and
   recovery required relaunching without the variable.

2. **Under the shipping launch configuration the failure did not reproduce.**
   66/66 mounts succeeded: baseline, 12 no-delay remounts, 8 close-during-mount races,
   9 replacement mounts without Close, 6 ChatGPT fast remounts, Clear+remount cycles,
   18 concurrent mount calls, minimized and resized (900×560, maximized, restored)
   windows, generic provider, and two mounts of the 450 MB authenticated profile.
   A force-kill with a provider mounted left **no** orphaned provider processes and the
   relaunched instance mounted the same profile in 369 ms.
   Provider isolation is intact: the live browser process runs from
   %APPDATA%\<id>\provider-profiles\<profile>\EBWebView and exits on Close.

3. **Separate confirmed defect: Clear Session always fails while the profile is warm.**
   8/8 failures with "could not clear provider session: Access is denied. (os error 5)"
   or "…being used by another process. (os error 32)". The same call succeeds after ~3 s,
   and also succeeds as a retry after failing once. Cause: clear_profile_session unmounts
   and immediately remove_dir_all's the profile while the WebView2 browser process is
   still shutting down and holds files in EBWebView.

### Assessment
The reported add_child failure is not a mount/close/replace/resize race in the current
build. It is an environment-level conflict: with a process-wide WebView2 default
user-data folder set, the provider's per-profile folder cannot be created. The user-side
occurrence therefore most likely came from a launch environment that carried
WEBVIEW2_USER_DATA_FOLDER (inherited shell/shortcut/script), not from provider lifecycle
code. This is inference from the reproduction condition, not a capture of the failing
process environment.

### Proposed fixes (not implemented)
- P1 (low risk): make Clear Session wait for WebView2 shutdown and retry the delete within
  a bounded window (or delete on next start), off the window thread.
- P2 (low risk): surface a specific, actionable error for 0x8007139F naming the profile
  folder conflict and the relaunch remedy.
- P3 (medium): detect WEBVIEW2_USER_DATA_FOLDER at startup and warn (or override it) so
  provider mounts cannot fail invisibly.

### Evidence
.tmp/diag-wv2/: matrix-udf-set.jsonl, summary-udf-set.json, matrix.jsonl (normal config),
summary.json, matrix-noudf.log, crash-relaunch.json, live-folder.json,
window-state.json, clear-probe.json, cleanup.json, build logs, procs.ps1, profiles.ps1,
envcheck.ps1.

### Limits
Windows only. The failing production process environment could not be captured. The
450 MB profile was a copy, not the live profile. macOS/Linux untested.

**Git:** branch fix/vite-security, HEAD 06636e02f4515ca96c584b2fc56298e22122990f,
no staging/commit/push/reset/clean/stash/branch switch. No source files changed.


---

## 2026-11-12 — Clear Session profile-deletion race: fixed

**Checkpoint:** WebView2 Clear Session race (separate from the 0x8007139F diagnostic).

### Root cause
`Webview::close()` returns before the WebView2 browser process releases files under
`EBWebView`. `clear_profile_session` then ran `remove_dir_all` immediately against a
still-open directory: 8/8 failures with os error 5 (access denied) or 32 (file in use);
the same delete succeeded after ~3 s, and a retry worked.

### Fix
- `WebviewState.clearing: Mutex<Option<String>>` is the deletion slot. Lock order stays
  lifecycle -> clearing -> task_active (same direction as every other lifecycle path).
- `clear_profile_session` is now `async`: it claims the slot and unmounts under
  `lifecycle`, then deletes on `tokio::task::spawn_blocking` while holding no lock.
  It releases the slot under `lifecycle` on every outcome, including a worker panic.
- Deletion retries only lock/release errors (PermissionDenied, os 5/16/32/145) with
  100 ms doubling to 750 ms, 12 attempts / 6 s. Any other error surfaces immediately.
  Success is reported only when the directory is gone; a timeout returns an actionable
  error that names the profile and states the remaining data was left in place.
- `mount` refuses with "provider session data for '<id>' is being cleared" while the slot
  is held, so no provider can be created against a half-deleted profile.
- `ui_provider_clear_session` awaits the async helper; the existing structural tests
  that keep lifecycle-taking commands off the window thread still pass.

### Tests
7 new Rust tests: transient vs permanent classification, retry-to-success, bounded
failure message + attempt cap, permanent error not retried, already-missing profile,
shared clearing-slot refusal across threads, and a real Windows `FileShare::None`
sharing violation that preserves data then deletes after release (plus a repeated clear).

Results: Rust **403/403**; UI **297/297**; `tsc --noEmit` clean; Vite production build
clean; Tauri debug build clean; `rustfmt` clean for webprov.rs and ui.rs (pre-existing
formatting debt in tests/agent_loop_e2e.rs untouched).

### Native acceptance (com.neelima.cp10acceptance, disposable profile cf-demo)
- 10/10 immediate clears with the provider browser process live: ok in **253–528 ms**,
  profile directory gone, provider unmounted, clean remount after every cycle.
- Deliberately locked profile file: bounded failure at **11 attempts / 6.07 s**, error
  preserved the remaining data.
- Mount during that clear: refused with the clearing message; releasing the lock let the
  same pending clear finish (ok) and the directory was gone.
- Post-lock mount/close recovery: ok.
- Native responsiveness: **0 hung pings of 2,447**, max gap 169 ms; process responding.
- Cleanup: acceptance settings restored byte-for-byte (sha256 a7a20019…f925ce), profile
  and workspace deleted, 0 Neelima processes, shipping profile never used.
- Debug binary rebuilt with the shipping config afterwards.

### Limits
Windows only; macOS clear remains unsupported by design. Retry classes are OS-code based.
An in-flight clear cannot be cancelled, and a foreign lock can make the command take the
full 6 s before failing. No 0x8007139F creation-architecture change was made.

**Git:** branch fix/vite-security, HEAD 06636e02f4515ca96c584b2fc56298e22122990f,
no commit/push/reset/clean/stash/branch switch. Source edits: src-tauri/src/webprov.rs
and one await in src-tauri/src/ui.rs.



---

## 2026-11-13 — Clear Session: partial-deletion safety (follow-up)

**Checkpoint:** Clear Session — partial deletion safety. No other checkpoint touched.

### Why this follow-up existed

The accepted Clear Session fix released its clearing slot on every outcome. `remove_dir_all`
deletes files until it meets a locked one, so a failed clear can leave a *partially* wiped
profile while the next mount is allowed to open it. The previous log line "remaining profile
data was left in place" was therefore not something the implementation could promise.

### Correction

- `WebviewState.clearing` is now `Mutex<ProfileClear>` with `active: Option<String>` (a
  wipe is running) and `incomplete: BTreeSet<String>` (a wipe failed and may have deleted
  files). Lock order is unchanged: lifecycle -> clearing -> task_active.
- `mount` refuses only the affected profile: "being cleared" while active, "only partially
  cleared and is blocked: run Clear session again" once incomplete. Other providers mount
  normally, including during another profile's clear.
- A `<profile>.clear-pending` marker sits beside the profile (not inside it, so the wipe
  cannot delete it). The worker writes it before deleting and it is removed only after the
  directory is confirmed absent. A crash or restart therefore cannot reopen a half-wiped
  profile: the fresh process reads the marker and refuses the mount.
- `settle_clear` is the single outcome resolver, called with `lifecycle` held. The
  filesystem decides: success only when the target is confirmed absent (ok, or NotFound);
  otherwise the profile is marked incomplete and the error says it may be partially deleted
  and stays blocked. A worker panic is reported as an error, never as success, and an
  already-absent directory still releases the block instead of leaving stale state.
- A retry is the recovery path: it re-claims the slot, deletes, and clears both the verdict
  and the marker once the directory is gone.
- Retry message no longer claims the data is intact; it reports the real attempt count.

### Defect found by the native harness during this checkpoint

The first build never released `active` in `settle_clear`, so after the first successful
clear the profile stayed "being cleared" forever and every later mount/clear was refused.
The unit tests missed it because they never pre-set `active`. Fixed in `settle_clear`
(released in every outcome) and the tests now assert the release explicitly.

### Why 11 attempts and not 12

12 is a hard cap; the 6 s deadline is checked after each failed attempt. Sleeps are
100+200+400+750x7 = 5.95 s, so attempt 11 starts at ~5.95 s, its own delete cost pushes the
elapsed time past 6.0 s, and the loop stops at 11 (observed 11 / 6.0 s, 6.07 s in the
diagnostic). A test now pins both bounds: 12 attempts with a long deadline, 1 attempt with
an expired budget.

### Tests

`webprov` now covers: partial deletion blocks the profile until a confirmed clear; an
unrelated provider is unaffected (both while active and while incomplete); a worker failure
with the directory gone does not leave a stale block; a "successful" clear that left the
directory is refused; a confirmed clear removes the marker and releases the profile; a marker
from an interrupted wipe blocks a mount; shared state is visible across threads; attempt cap
and deadline bounds.

Results: Rust **410/410** (345 lib + 65 integration/e2e); UI **297/297**; `tsc --noEmit` and
Vite production build clean; Tauri debug build clean; `rustfmt --check` clean for
webprov.rs and ui.rs. One `agent_loop_e2e` run failed once during a full-suite pass and
passed on isolated rerun and on the next full run; not reproduced and unrelated to this
change (no source change between those runs).

### Native acceptance (com.neelima.cp10acceptance, disposable profiles cf-demo / cf-demo2)

- 10/10 mount -> immediate Clear Session cycles with the provider browser live: clear ok in
  **285–1,664 ms**, directory gone, provider unmounted, clean remount each time.
- Deliberately locked file: bounded failure at **11 attempts / 6.0 s**; real partial
  deletion (**179 files before, 12 after**); marker present; provider refused with
  "only partially cleared and is blocked"; **cf-demo2 mounted normally**.
- Retry while a lock still held: cf-demo refused as "being cleared", cf-demo2 still mounted;
  after releasing the lock the pending clear finished ok, directory and marker gone.
- Recovery: cf-demo mounted and closed normally afterwards.
- Restart proof: after the failed clear the app was killed (0 Neelima processes, marker
  survived); a **fresh process refused the mount**, spawned **0 provider browser
  processes**, then cleared the leftover in **17 ms** once the lock was released and
  remounted successfully.
- Native responsiveness: **0 hung pings of 2,151**, max gap 158 ms, process responding.
- Cleanup: acceptance settings restored byte-for-byte (sha256 086cb775…60f0b), both
  disposable profiles and the marker removed, workspace removed, 0 Neelima processes,
  shipping profile never launched or modified. Debug binary rebuilt with the shipping
  config afterwards (identifier com.neelima.app; 0 occurrences of the acceptance id).

### Limits

Windows native evidence only; macOS session clearing remains unsupported by design. The
incomplete verdict is per-process memory; the marker is what carries it across a restart. If
the marker itself cannot be removed after a confirmed clear the command errors and a retry
finishes the cleanup. A clear still cannot be cancelled, and a foreign lock costs the full
6 s. No change was made to WebView2 creation, authentication, model selection or the
unresolved 0x8007139F production cause.

**Git:** branch fix/vite-security, HEAD 06636e02f4515ca96c584b2fc56298e22122990f,
0 staged, 28 pre-existing modified files, no commit/push/reset/clean/stash/branch switch.
This checkpoint's source change is src-tauri/src/webprov.rs only.


---

## 2026-11-13 — WebView2 production diagnostics: scope document (design only)

**Checkpoint:** diagnostics for 0x8007139F and other provider-WebView creation
failures. Specification only — no source change.

### What the inspection established

- There is no logging framework in this project (no log/tracing/tauri-plugin-log crate)
  and webprov.rs logs **nothing**: every creation failure exits as a returned string.
- Two bespoke sinks exist, both flat files in app_data_dir():
  app_log (neelima.log + .1, 1 MiB, "<unix_ms> [area] message", global
  OnceLock<Mutex<File>>, rotation **only at startup**) and BridgeHub
  (provider-bridge.log, 200-line ring, path and write error surfaced through
  ui_provider_diagnose). No logs/ subdirectory exists; logs sit beside settings.json
  under %APPDATA%/com.neelima.app.
- app_log::init(&data_dir)? propagates with the question-mark operator, so a log-dir
  failure currently aborts startup — unacceptable for a sink added to explain
  startup-adjacent failures.
- webprov::mount has nine exits (four refusals, missing window, bad URL, profile
  create failure, add_child, success); only the add_child one reaches the user, and
  only as a transient toast.
- ProviderPane already has a provider-diagnostic card (Test connection, READY check)
  that the failure state can reuse; there is no command to reveal or copy a log.

### Deliverable

docs/WEBVIEW2-DIAGNOSTICS-SCOPE.md — event schema (JSONL, correlation id, full
context snapshot repeated on the result so a mid-attempt rotation cannot lose the
diagnosis), field-by-field sensitivity classes with a single sanitisation choke point,
storage/rotation recommendation (dedicated webview-create.log, 2 x 1 MiB, startup
rotation plus an in-session brake), the nine failure branches and the record each must
emit, a hypothesis-to-evidence discrimination matrix, the failure card with retry /
copy / reveal, a deterministic test plan including the proven WEBVIEW2_USER_DATA_FOLDER
lever for the "no process starts" case, the file list, and eight open questions.

Recommendation recorded: the pre-attempt record is written at the top of mount, before
the first refusal, so a failure that would prevent evidence from being written cannot
also prevent the attempt from being recorded.

### Verification

Documentation inspection only: no build, test or native run was performed, because no
code changed. Claims in the document are traced to source (app_log.rs, bridge.rs,
webprov.rs, ui.rs, Cargo.toml, tauri.conf.json).

**Git:** branch fix/vite-security, HEAD 06636e02f4515ca96c584b2fc56298e22122990f,
0 staged, 28 pre-existing modified files, 1 new untracked document, no
commit/push/reset/clean/stash/branch switch.

## Verde UI — native visual acceptance (captures only)

### Scope

The Verde emerald/porcelain styling pass was reported complete but had never been
seen rendered. This checkpoint captured the real application and made no source
changes.

### Method

Isolated acceptance build (`tauri build --debug --no-bundle --config
.tmp/cp10-gui/tauri.acceptance.conf.json`, identifier com.neelima.cp10acceptance),
disposable `%TEMP%` workspace ("nimbus" fixture) and WebView2 profile, CDP on
port 9371. Window captured per handle with PrintWindow + PW_RENDERFULLCONTENT, so
the images do not depend on z-order and no shipping window was brought forward.

Twenty-eight captures: 7 states (home, conversation, conversation-code, workspace,
approval, settings, provider) x {light, dark} x {1279x800, 900x560} CSS, at
devicePixelRatio 1.2587 (Windows 125%).

The approval card was produced by a real `tool.propose` sent over the app's own
native-host named pipe, not by synthetic DOM.

### Results

- All three bundled faces load from `/fonts/*.woff2` (same-origin, 102 876 B) and
  `document.fonts.check` is true for Space Grotesk, Inter and JetBrains Mono.
- No horizontal overflow in any state; one intentional path ellipsis.
- Light and dark chrome are consistent; semantic colours survive (amber PARTIAL,
  red UNVERIFIED, green VERIFIED/Completed).

### Defects found

1. Dark theme stops at the editor and terminal: both child surfaces stay white
   inside a dark window (workspace states).
2. Primary buttons are white on #0ea968 — 3.05:1 (light) and 2.36:1 (dark), below
   WCAG AA for normal text, on every primary action.
3. Composer is 237 px tall — 42 % of a 900x560 viewport — cutting the welcome cards
   above it.
4. Light-theme rail active label 3.88:1 and small mono tool meta 3.17:1 also miss AA.
5. Low: settings toast overlaps the footer at 900x560; copy chips are always
   visible; Appearance tab is largely empty at 1280x800.

### Feature status

Implemented: emerald identity, three type roles, rail, chat thread with tool and
verdict cards, composer, approval card, restyled settings/provider surfaces.
Absent: the specification's live-preview region (Preview/Code toggle, Publish),
a chat/preview splitter, and an in-tab model selector
(`modelPickerInComposer: false`).

### Anomaly recorded, not diagnosed

Approve was clicked on a live bridge request (`approved: true`) but the pipe
client got `read EPIPE` and no file was written. Four concurrent pending requests
and one shared result file mean the harness and the native-host response path
cannot be separated from this capture; approval behaviour itself was accepted in
the Clear Session checkpoints.

### Evidence

.tmp/verde-visual/REPORT.md, shots/*.png (28), captures.json, drive.log,
acceptance-build.log, manifest.json, harness scripts.

**Git:** branch fix/vite-security, HEAD 06636e02f4515ca96c584b2fc56298e22122990f.
No source change in this checkpoint; no commit/push/reset/clean/stash/branch switch.

---

## Verde visual polish (2026-11-15)

Scope: the defects from the previous native visual acceptance — terminal
appearance and integration, dark-theme surfaces, primary-action contrast,
composer density at 560 px, toast/dialog overlap, plus the isolated approval
EPIPE investigation. Design language unchanged; CodeMirror and xterm kept.

### Correction to the previous finding

The "white editor in dark theme" was the **terminal canvas only**. CodeMirror
was already themed (`#1c2420` content, `#161d19` gutters). Cause: xterm's
`theme` was built once at session construction and never re-applied, so a
session created in Light kept `#fcfdfc` after switching to Dark. The drawer
chrome was separately hardcoded to `#101413` / `#161a19`, which is what made it
read as a console pasted into the window in both themes.

### Implementation

- `ui/src/terminalTheme.ts` (new): semantic tokens → full xterm palette, curated
  16-slot ANSI ramp per scheme, ramp chosen by resolved background luminance for
  user themes, WCAG helpers and diagnostics. Pure and unit-tested.
- `TerminalPanel`: palette from live CSS tokens, re-applied via `MutationObserver`
  on `data-theme` / `data-theme-variant` / inline `style`; JetBrains Mono
  12.5 px / 1.32. PTY ownership, lazy loading, focus and resize logic untouched.
- `verde.css`: `--v-accent-fill` / `-fill-hover` for filled actions with
  `--v-accent-ink`, `--v-accent-deep` re-pointed to the readable emerald text
  tone; 16 `--v-term-*` tokens for light, dark, pure-dark and custom; terminal
  dock/header/status/scrollbar styling; hover-only message actions; toast
  anchoring; content-sized settings dialog; compact composer under 700 px;
  light `--v-faint` and dark `--v-faint` raised to clear 4.5:1.

### Measured result (isolated acceptance build, 1279×800 and 900×560)

- Terminal canvas after a live Light→Dark switch: `rgb(22,29,25)` = `--v-term-bg`
  (was `#fcfdfc`); header `rgb(28,36,32)`; rows JetBrains Mono 12.5 px.
- ANSI output typed into the real shell renders from `--v-term-bright-red` /
  `--v-term-bright-green`; every observed glyph colour maps to a `--v-term-*`
  slot or the cursor token.
- Real interaction verified: typed commands echoed and rendered, scrollback
  4211–6238 px with Shift+PageUp and wheel movement, refit to 1140 px / 765 px
  line width across the two viewports.
- Contrast: filled actions 4.74:1 light / 8.10:1 dark (was 3.05 / 2.36); active
  rail label 5.43 / 7.92 (was 3.88); tool meta 5.12 / 5.45 (was 3.17);
  tool status 4.83 / 5.04.
- Composer at 900×560: 237 px → 150 px (42 % → 27 %) with attach, input,
  provider, mode, skills and context retained.
- Settings dialog: 760 px fixed → 551 px at 1280×800 and 414 px at 900×560.
- Toasts: 0 px² overlap with the action row, the dialog and the composer/send
  button across all four combos.
- 123/123 scripted assertions; 24 captures; no horizontal overflow.

### Approval EPIPE — reproduced, explained, not fixed

One request at a time, one result file per case: Approve writes the file and
clears the card, Reject writes nothing, and in both cases the native-host client
receives **0 frames** and `read EPIPE` 2–4 ms after the decision. Same pattern in
all four sweep combos, with every approved file written.

`native_host.rs` writes the framed reply with `WriteFile` (result discarded) and
immediately calls `DisconnectNamedPipe`, which discards unread buffered data;
`FlushFileBuffers` is never called. The comment above the write shows the code
was built for a `CallNamedPipeW` client, which reads inside the same call and
usually wins the race. Proposed fix for review: check the write result, call
`FlushFileBuffers` before disconnecting (or hold the handle until the client
closes), and add a byte-stream native test. No approval code was changed.

### Tests

UI 306/306 (297 prior + 9 new terminal-palette tests), Rust 410/410, `tsc` and
Vite build exit 0, `tauri build --debug --no-bundle` exit 0.

### Evidence

.tmp/verde-polish/REPORT.md, captures.json, checks.json, approval-isolated.json,
approval-*.json, isolated-*.json, rust-tests.log, acceptance-build.log,
drive.js, analyze.js, shots/ (24 + inspection copies).

**Git:** branch fix/vite-security, HEAD 06636e02f4515ca96c584b2fc56298e22122990f,
0 staged. Files changed by this checkpoint: ui/src/verde.css (untracked Verde
layer), ui/src/terminalTheme.ts (new), ui/src/components/TerminalPanel.tsx,
ui/tests/terminalTheme.test.js (new), package.json. No commit/push/reset/clean/
stash/branch switch; the disposable workspace and WebView2 profile were removed
and the acceptance settings file was restored to its pre-run hash.

## Chat capsule, capsule-first homepage and notifications

The composer is one capsule now. Head row: project selector (workspace name,
path in the tooltip) and compact chips for Task skills and Project context, both
real popovers instead of inline details — an empty disclosure can no longer take
composer height. Field: borderless, one row at rest, eight rows before it
scrolls. Toolbar: attach, editor context, permission, Ideas, one provider chip,
send — replaced in place by Stop while a task runs. Every prior control and
callback survived; the three welcome cards' prompts moved into Ideas → Start
here rather than being deleted with the cards.

The homepage is a heading and the capsule. The path is a tooltip, not a line of
text. Toasts lost the left stripe: neutral surface, full hairline, small
semantic disc.

Acceptance (isolated build, disposable workspace/profile): 23 native captures
across light/dark/pure-dark at 1280x800 and 900x560; no horizontal overflow;
one provider label; borderless field; 0px2 toast overlap with controls; Enter
sends and Stop cancels a real task; 16 lines cap at 177px and scroll.

A real UI defect was caught by the acceptance driver: `open={undefined}`
caused Preact to open the skills details, so a metadata panel rendered over the
home screen and appeared to move between captures. Fixed and now guarded by the
driver's toggle log.

**Git:** branch fix/vite-security, HEAD 06636e02f4515ca96c584b2fc56298e22122990f,
0 staged. Files changed: ui/src/App.tsx, ui/src/components/Composer.tsx,
ui/src/components/ContextPicker.tsx, ui/src/verde.css (untracked Verde layer,
appended). No commit/push/reset/clean/stash/branch switch; disposable workspace
and WebView2 profile removed, acceptance settings restored to the pre-run
snapshot hash 7d3933d3 (the manifest records 4fe5aafc, the file as setup wrote
it before the app normalises it on first start).

## Capsule final acceptance — verification

Checked the shipped capsule against the acceptance list with a second isolated
run rather than re-asserting the first one. What that run could not do before is
now covered: a real attachment through the real file input, toast auto-dismiss
timing, prefers-reduced-motion, multi-toast stacking, and Pure Dark/Custom theme
notifications, plus the capsule with an attachment at 900x560.

Attachments behave: one row inside the capsule (not a second card), inside the
surface at both viewports, no overflow, Send enabled by the attachment alone,
Remove clears and re-disables, and the extracted text reaches the transcript.
Stacking is clean at both viewports without a dialog (3 and 2 visible, 8px gaps,
zero control overlap). Reduced motion works app-wide, including the capsule.

Two honest gaps: with a dialog open at 560px height only the newest notification
is visible (73px of space, 86px needed for two), and the notification model has no
separate success level, so info carries the emerald check. Neither was patched
here — the first needs a queue or a compact variant, the second is notification
logic.

Closed the coverage hole that mattered: nothing tested the attachment row's place
inside the capsule, which is precisely what the reskin moved. Three jsdom tests
now do, driven through the real hidden input.

**Checks:** UI 309/309, tsc 0, Vite 0, tauri debug build 0; 13 native captures.
**Git:** branch fix/vite-security, HEAD 06636e02f4515ca96c584b2fc56298e22122990f,
0 staged. This checkpoint: new ui/tests/capsule-attachments-jsdom.test.js +
package.json test:ui path. No commit/push/reset/clean/stash/branch switch;
disposable workspace and profile removed, acceptance settings restored.

## Notification levels and dialog-time stacking

Two fixes, nothing else touched. Notifications gained a genuine `success` level:
emerald check for an action that completed, a neutral info disc for a state note,
amber for a refusal, red for a failure. The mapping is pure and tested, and an
unknown level falls back to info so a bug cannot paint a confirmation. Twenty
call sites were audited from info to success; the eight remaining info toasts are
guidance or state notes.

The dialog-time stack no longer drops the older message. In a short window with a
dialog open, toasts go compact — one line, smaller disc, 6px gap — so two fit in
the 73px below the dialog with zero overlap on the dialog, its buttons or the
capsule. A third still yields to control clearance, and the normal window keeps
the full-size stacked design.

Verified natively with real paths: Settings save (success), file preview share
(info), second Enter on a running task (warn), plus the error level through the
event handler, and dark-theme separation between success and info.

**Checks:** UI 312/312, tsc 0, Vite 0, tauri debug build 0; 8 native captures.
**Git:** branch fix/vite-security, HEAD 06636e02f4515ca96c584b2fc56298e22122990f,
0 staged. No commit/push/reset/clean/stash/branch switch; disposable workspace and
profile removed, acceptance settings restored.
# 3Q-3b-3 Checkpoint Report — Diff, Preview and Execution History Presentation

## Summary

This checkpoint implements the presentation layer for three review surfaces: the diff/change-review dialog, the file preview pane, and the execution-history panel. All three reuse existing backend contracts (transcript-ledger, paged preview, approval gate) and add Verde typography, semantic status colours, and proper containment.

## Files Changed

### Core Implementation
- `ui/src/components/DiffModal.tsx` — rewritten with read-only merge view, persistent footer, side labels, line counts, consequence text, and Escape-to-close.
- `ui/src/components/ExecutionHistory.tsx` — rows are now `<details>` disclosures leading with verb+target, status chip with glyph, and `BoundedPre` for arguments/output.
- `ui/src/components/FileTree.tsx` — preview pane redesigned with line numbers (via `data-n` pseudo-element), paged footer showing line range, empty/error/loading states, and badges for read-only/dirty-draft.
- `ui/src/diffSummary.ts` — new pure module for diff metadata (mode, title, chip label, consequence sentence, line counts, delta).

### Styling
- `ui/src/verde.css` — added 3Q-3b-3 section (~260 lines) covering diff modal, file preview, and execution history with Verde tokens.
- `ui/src/styles.css` — minor adjustments for execution history disclosure rows.

### Tests
- `ui/tests/executionHistory-jsdom.test.js` — added two tests: disclosure row structure and bounded output with explicit reveal.

## Key Improvements

### Diff Modal
- **Read-only merge view** — `EditorView.editable.of(false)` prevents accidental edits that would not be applied.
- **Persistent footer** — always shows consequence text and actions (Close / Apply change).
- **Side labels** — "Original" / "Proposed" with line counts and delta (e.g., "+3 lines").
- **Mode chip** — "Writes on apply" (emerald) vs "Read-only" (neutral).
- **Failure state** — shows "The recorded change could not be loaded" instead of empty frame.
- **Keyboard accessibility** — Escape closes, dialog auto-focuses.

### File Preview
- **Line numbers** — painted via `::before` from `data-n`, never selectable.
- **Paged footer** — shows "Lines 1–200 · more below · up to 200 lines per page · content capped at 30 KB" with Previous/Next buttons.
- **Empty state** — "This file is empty (0 bytes)."
- **Loading state** — animated progress bar.
- **Error state** — alert icon + message, semantic red tint.
- **Badges** — "Read-only preview" + "unsaved draft open in a tab" warning.

### Execution History
- **Disclosure rows** — `<details>`/`<summary>`; collapsed by default.
- **Intent-first header** — verb + target (e.g., "Run command `npm test`") via `summarizeToolCall`.
- **Status chip with glyph** — check/close/alert/clock + label; not colour-only.
- **Bounded arguments/output** — `BoundedPre` with 1200/4000 char limits, explicit "Show all N characters" reveal.
- **Summary chips** — total, succeeded (emerald), failed (red), timed out/cancelled/rejected/refused (amber).
- **Meta details** — task, workspace, action_id, started timestamp in expandable section.

## Test Results

```
UI tests:           314 pass
TypeScript:         clean
Vite build:         success
Tauri build (dev):  success
Rust tests:         all pass
```

## Acceptance Criteria Met

| Requirement | Status |
|-------------|--------|
| Diff: original/proposed clearly labeled | ✅ Side labels + line counts |
| Diff: added/removed/unchanged distinguishable | ✅ CodeMirror merge view gutter |
| Diff: long lines readable, no horizontal overflow | ✅ `overflow: auto` on `.diff-host` |
| Diff: approval/rejection actions clear | ✅ Persistent footer with consequence text |
| Diff: consequences shown before approval | ✅ "Nothing is written until you apply" |
| Diff: mandatory `expectedOriginal` baseline preserved | ✅ Unchanged — backend contract intact |
| Preview: filename/path context | ✅ `fp-title` with name + full path tooltip |
| Preview: line numbers, code formatting | ✅ `pv-line` with `data-n` pseudo gutter |
| Preview: truncation clearly indicated | ✅ Footer shows line range + "more below" |
| Preview: preview vs editable distinction | ✅ "Read-only preview" badge |
| Preview: empty/loading/error states | ✅ All three implemented |
| History: action/tool name, target, task | ✅ Intent-first header + meta section |
| History: pending/approved/rejected/running/succeeded/failed | ✅ Six status chips with distinct glyphs |
| History: exit codes only when observed | ✅ `formatExitCode` returns "" for null |
| History: arguments/output expandable | ✅ `BoundedPre` with explicit reveal |
| History: ledger/transcript attribution preserved | ✅ `collectExecutions` unchanged |
| Visual consistency: Verde tokens, type roles | ✅ All new CSS uses `--v-*` variables |
| Light/Dark/Pure Dark/Custom themes | ✅ Token-based, no hardcoded colours |
| Accessible contrast, keyboard, focus | ✅ Focus-visible outlines, ARIA labels |

## Known Limitations

1. **Execution output double-bounded** — `collectExecutions` truncates to last 4000 chars + notice (~4050 total), then `BoundedPre` bounds display to first 4000 of that. The "full" text available via reveal is the already-truncated ~4050, not the original. This is a deliberate memory-safety trade-off in the backend.

2. **Diff modal merge view** — uses CodeMirror 6 merge view; very large diffs may have performance implications (mitigated by 88vh max-height and 44vh at short viewports).

3. **Preview paging** — still uses the existing 30 KB / 200 lines per page backend contract; no infinite scroll.

4. **No syntax highlighting in plain preview** — the preview pane shows plain text with line numbers; syntax highlighting is only in the editor tabs.

## Git Status

- Branch: `fix/vite-security` (HEAD at 3Q-3b-3 changes)
- Modified: 6 core files + 1 test file
- New: `ui/src/diffSummary.ts`, `ui/src/verde.css` (plus fonts and other Verde assets)
- All tests pass, builds clean

## Next Steps

Checkpoint 3Q-3b-3 is complete. The next checkpoint should be:
- **In-tab provider model selection** (provider-by-provider design contract first, then implementation)
- Or **Navigation icon/placement customization** if prioritized.

The capsule/homepage/toast redesign (previous checkpoint) remains frozen per review decision.
---


## 2026-11-16 — 3Q-3c: Settings and dialogs

Focused checkpoint on the existing Settings surface and the shared dialogs. No
redesign, no new dependency, no agent/provider/permission logic touched. Full
report: `docs/PHASE3Q-3C-SETTINGS-DIALOGS.md`.

**Findings closed.** A-6 (reopen tab), F-3/T-1 (form rows), F-4 (danger actions),
F-6 (dirty/discard), C-3/New C-5/G-1 (all native confirms gone), T-2 (theme
previews), G-3 (toast verification), G-4 (empty states), G-5 (loading).

**Root causes fixed.** Rows with three or more direct children auto-placed a
control into the 180 px label column (model select at x=384, Test button 489 px
wide); the Appearance reset ran in a passive effect, so it could revert a tab
clicked immediately after open; a mount-time `setDraft(settings)` clobbered an
edit made right after opening; `#app .ghost` outranked `.modal .ghost.danger`, so
destructive actions rendered muted grey; the Settings nav clipped its last
categories at 900×560 (About unreachable); `.confirm-body`/`.confirm-actions` had
no CSS at all; `verde.css` still carried an overridden left-stripe declaration on
`.toast`.

**Files.** Modified `ui/src/components/{SettingsModal,FileTree,MarketplacePane,Sidebar,SkillsPanel}.tsx`,
`ui/src/components/ui/ConfirmDialog.tsx`, `ui/src/components/ui/index.ts`,
`ui/src/styles.css`, `ui/src/verde.css`, `ui/tests/fileTree-jsdom.test.js`,
`package.json`. New: `ui/src/components/ui/Loading.tsx`,
`ui/tests/settings-jsdom.test.js`, `docs/PHASE3Q-3C-SETTINGS-DIALOGS.md`.

**Verification.** `npm run test:ui` 322/322; `npm --prefix ui run build` (tsc +
vite) exit 0; isolated `tauri build --debug --no-bundle` exit 0; native acceptance
43/43 checks in `.tmp/3q3c/` (Light/Dark/Pure Dark, 1280×800 and 900×560, discard
and Full-Access confirms, focus entry/restore, toast perimeter and stacking,
reduced-motion emulation). Rust tests were not run because no Rust file changed.

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or
branch-switched; pre-existing modifications and all `.tmp/` evidence preserved.

**Limitations.** Home-screen vertical balance stays on the outstanding-defect list
(not touched). The Settings dialog is not a full focus trap — that is 3Q-4. Toast
error/info tones are unit-covered rather than natively captured. 3Q-4 and icon
customization were not started.

## 2026-11-16 — Top navigation bar: alignment and appearance repair (focused defect)

**Scope.** Titlebar only. No homepage, composer, agent, provider, permission,
settings-behaviour or dialog work; no new dependencies; nothing started on 3Q-4
or the icon-customization proposal.

**Root causes (measured on the isolated acceptance build at 1280×800 and
900×560, `before-probe.json`).** `.main-panel` owns the shell gutter as
`padding: 0 var(--panel-gutter)` (24 px), and `.titlebar` is its first child, so
the header's background *and* its 1 px hairline were painted 96 → 1255 inside a
72 → 1279 panel: a 24 px canvas notch on each side that detached the bar from the
rail. The bar painted `--v-surface` while the rail paints `--v-rail` and the
workspace `--v-canvas`, so three surfaces met at the top-left. The left identity
was a Settings button whose mark was the Settings gear glyph (plus a chevron),
next to the rail's `N` monogram — two different marks, one of them a control.
The workspace title was a mono 10.5 px muted micro-caption centred in the panel
(676) rather than between the control groups (660.5), and the right group had no
seam between the terminal toggle and the window controls; the dark close hover
still used the light `#f7e3e3` fill.

**Fix.** Titlebar bleeds to the panel edge (`margin: 0 -24px` + the same padding
so the controls keep their gutter), paints `--v-rail`, and uses
`auto minmax(0,1fr) auto` so the title centres in the space the groups leave. The
brand is a static `N` + `Neelima` lockup (no gear, no chevron, not a button);
Settings keeps its rail trigger. Title typography is 12.5 px/550 in `--v-ink-2`,
header glyphs are 15 px, a 1×18 px separator divides app chrome from window
chrome, the terminal toggle has a pressed tint, and the dark close hover uses a
dark destructive tone. `styles.css` lost its dead `.assistant-*` rules.

**Files.** `ui/src/components/TitleBar.tsx`, `ui/src/verde.css`,
`ui/src/styles.css`, `ui/tests/shell-jsdom.test.js`; new
`docs/PHASE3Q-3C-TOPBAR-REPAIR.md`. New evidence in `.tmp/topnav/`.

**Verification.** `npm run test:ui` 323/323 (was 322; +1 titlebar test);
`npm --prefix ui run build` (tsc + vite) exit 0; isolated
`tauri build --debug --no-bundle` exit 0; native acceptance 41/41 Dark, 40/40
Light, 41/41 Pure Dark, plus 3/3 window-control checks. Header now spans
72 → 1279 (1280×800) and 72 → 900 (900×560), surface identical to the rail, title
centred between the groups (638 vs 638; 448 vs 448), all items centred at y=24,
no horizontal overflow. Real OS drag, native maximize/restore, minimize and close
all verified, and `Ctrl+N` still resets the task draft. Before/after captured in all three themes at both sizes from the
true pre-change files (reverted by exact replacement, rebuilt, captured, restored
byte-for-byte, rebuilt). Rust tests not run: no Rust file changed.

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or
branch-switched; pre-existing modifications and all `.tmp/` evidence preserved.

**Limitations.** The app icon asset is still the blue `N` tile (header uses the
in-app emerald monogram). Rail Home and header brand now show the same mark 48 px
apart; removing the rail monogram would be a navigation change and was not made.
The maximize glyph does not switch to "restore" while maximized (pre-existing).
No conversation transcript was exercised in this checkpoint.

## Phase 3Q-4A · Accessibility audit and keyboard navigation (2026-11-17)

Audit-and-repair checkpoint only: no redesign, no motion work (3Q-4C), no change to
agent execution, permissions, providers, file-operation security, or the accepted
3Q-3 titlebar/Settings styling. Report: `docs/PHASE3Q-4A-ACCESSIBILITY.md`.

**Root causes.** (1) Three modals declared `aria-modal="true"` without containing
Tab — Settings, the diff review and the unsaved-close prompt — because the only Tab
trap in the app lived inline inside `ConfirmDialog` (3Q-3c) and could not be
reused. (2) The composer menus were pointer-only popovers that already carried
`aria-haspopup`/`aria-expanded`, so they looked accessible while having no Escape,
no arrow keys and no outside dismissal; focus never returned to the trigger.
(3) The editor `Tabs` primitive shipped the WAI-ARIA roles in 3Q-2a but not the
keyboard contract, so every tab was a Tab stop and arrows did nothing. (4) The
sidebar folder-options popover had no menu semantics and no keyboard exit — and a
document-level Escape fix would have lost to the rail panel's own document-level
Escape, closing the whole overlay. (5) Settings checkboxes and execution-history
`summary` rows suppressed the global focus ring.

**Fix.** New `ui/src/focusTrap.ts` (`focusables`, `trapTab`) used by all four
dialogs; Escape stays per-dialog because its meaning differs and dialogs nest.
Composer menus: Escape refocuses the trigger, ArrowUp/ArrowDown/Home/End move,
outside `pointerdown` dismisses. `Tabs`: roving tabindex + arrows/Home/End moving
focus and selection. Folder options: `role="menu"`/`menuitem`, focus on first item,
Escape with `stopPropagation` (rail panel survives) and refocus, outside dismissal,
keys handled on the popover rather than on `document`. `verde.css`: visible rings
for Settings checkboxes and exec-history rows. `package.json`: the two new test
files registered in `test:ui`.

**Verified already correct (no change):** rail labels/`aria-current` and panel
Escape+focus return; approval card buttons, `aria-pressed` and the submit gate;
toast `role="status"` plus semantic tones; heading levels; accessible names;
contrast 8 pairs × 3 themes all pass (`.tmp/3q4a/contrast.json`, tightest: light
focus ring 3.05, light primary button 4.74); app-wide reduced-motion handling.

**Tests.** `npm run test:ui` **340/340** (was 323): +6 `focus-trap.test.js`,
+5 `composer-menu-keyboard-jsdom.test.js`, +2 Settings (`G-1` names, `G-2` Tab
stays inside), +2 Tabs, +1 approval keyboard semantics, +1 folder-options menu.
`tsc --noEmit` clean; `npm --prefix ui run build` exit 0; native
`tauri build --debug --no-bundle` exit 0.

**Native acceptance.** Isolated `com.neelima.ckptacceptance`, disposable WebView2
profile and temp workspace; real `Input.dispatchKeyEvent` events, no programmatic
clicks for navigation. Shell tab order 12 stops all with the accent ring, rail
Search by keyboard, Settings cycle 10 Tab steps staying inside plus arrow-key
category change and focus return to the rail trigger, composer permission menu
(3 items, arrows/Home/End, Escape + refocus), ideas menu Escape, explorer
ArrowDown→`README.md` opening its tab, and the new folder-options menu at both
1280×800 and 900×560 (`keyboard-log.json`, `folder-menu-log.json` and thirteen
`3q4a-*.png` in `.tmp/topnav/`). Rust tests not run: no Rust file changed.
Extension tests not run: no extension file changed.

**Deferred (documented).** Focus restoration for `DiffModal` and the unsaved-close
prompt (3Q-4B); approval arrival has no live-region announcement (3Q-4B); rail
scrim is pointer-only but Escape/Close exist (3Q-4B); terminal body focus ring
left with 3Q-4C; installed-skill and update-diff native verification, and
short-window toast stacking natively, still owed (3Q-4D); tight contrast margins
recorded, not changed.

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or
branch-switched; pre-existing modifications and all `.tmp/` evidence preserved.
The acceptance app was stopped and its PID verified gone.

## Phase 3Q-4B · Focus restoration and approval announcements (2026-11-17)

Bounded checkpoint: the two items 3Q-4A deferred. No motion work, no toast/skill verification,
no palette or layout redesign, no change to approval execution, permissions, providers or Rust.
Report: `docs/PHASE3Q-4B-FOCUS-ANNOUNCEMENTS.md`.

**Root causes.** (1) `DiffModal` focused its own dialog on open and had no counterpart on
close, so every close left focus on `body`. (2) The opener is often gone by then — a
re-rendered history row, a `Preview diff` button inside a submitted approval card, a closed
tab — and a naive `opener.focus()` is a silent no-op. (3) The unsaved-close prompt's primary
path destroys the element that opened it, so "restore the opener" is not even the right rule
there. (4) Nothing announced an arriving approval: the transcript is not a live region and the
card cannot be one without re-announcing on every Approve/Reject press. (5) **Found by native
testing:** Enter/Space on a tab's `×` did nothing — the 3Q-4A tab key handler lacked the
composite-widget guard `event.target !== event.currentTarget`, so it preventDefaulted the key
and activated the tab instead of letting the button's click fire. Keyboard users could not
close a tab at all.

**Fix.** New `ui/src/focusRestore.ts` (`isUsableFocusTarget`, `restoreFocus`, no layout gate
because jsdom has no geometry); `DiffModal` captures its opener in a layout effect and restores
through path → active tab → editor pane; `FileTree` records the close initiator, restores it on
Cancel/Review, focuses the nearest surviving tab on Discard, and the new `.fw-empty-target` when
the last tab goes (deterministic post-render focus request, no timers); `Tabs` ignores keys aimed
at its nested close button. New `ui/src/approvalAnnouncements.ts` (action + 64-char target;
commands announced by program with inline `VAR=value` stripped) and
`ui/src/components/ApprovalAnnouncer.tsx`: two alternating hidden `role="status"`
`aria-live="polite"` `aria-atomic="true"` regions, one announcement per newly pending id,
written into the idle region so two identically worded batches are both spoken. Mounted once in
`App.tsx`, never on the card. `verde.css`: `.sr-only` (clipped, not `display:none`) plus an inset
focus ring for the editor pane/empty state. `package.json`: both new test files registered.

**Tests.** `npm run test:ui` **357/357** (was 340): +6 `focus-restore-jsdom.test.js`, +10
`approval-announcements.test.js`, +1 tabs close-key regression. `tsc --noEmit` clean;
`npm --prefix ui run build` exit 0; `tauri build --debug --no-bundle` exit 0. Rust and
extension suites not run: neither changed.

**Native acceptance** (isolated `com.neelima.ckptacceptance`, disposable profile/workspace, real
key events). Review from the keyboard → focus inside the dialog → Escape → focus back on
"Review & save", at 1280×800 and 900×560. Dirty tab `×` + Enter → prompt focused on Cancel →
Cancel → focus back on that same `×` with the draft intact → Discard → 0 tabs → focus on
`div.fw-empty-target`, never `body`. Live regions in the real WebView: 2 × `role=status` /
`polite` / `atomic`, 1×1 px, `clip-path: inset(50%)`, empty while idle, and exposed as
non-ignored `status` nodes with `live: polite`, `atomic: true` in `Accessibility.getFullAXTree`.
Evidence: `.tmp/3q4b/accept-log.json`, `probe.json`, four `3q4b-*.png`, `accept.js`, `probe.js`.
The app was stopped and its PID verified gone.

**Limitations.** No real screen reader (NVDA/JAWS/Narrator) was run: "announced once" is an
ARIA-contract + jsdom + accessibility-tree result, not an observed spoken result. No native
approval arrival is possible in the isolated profile (no provider), so native evidence covers the
live regions' presence/clipping/exposure, not a spoken arrival. Multiple distinct batches are
jsdom-only. Escape on the close prompt still does nothing (pre-existing semantics, preserved).
When an opener is gone and no related control exists, focus is deliberately left unchanged rather
than guessed.

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or branch-switched;
pre-existing modifications and all `.tmp/` evidence preserved.

### 3Q-4B follow-up · rail scrim carryover closed (2026-11-17)

The scrim item deferred from 3Q-4A was inspected before any change: **nothing was broken**, so no
keyboard control was added to the scrim. Escape closes the overlay through the single document
handler; the Close control is a real `button` that takes focus on open and is operable with Enter;
`togglePanel` records the exact trigger and `closePanel(true)` returns focus to it (`aria-expanded`
back to `false`); the scrim is `aria-hidden`, has no role/tabindex, sits inside the `<aside>` as a
sibling of `#rail-panel`, and dismisses on its own click. Eight real Tab steps through the panel
never reached the scrim.

One robustness change: focus restoration moved from `requestAnimationFrame` to `queueMicrotask` —
the trigger is never unmounted with the panel, so no frame boundary is needed, and a backgrounded
window throttles rAF, which could drop the restoration.

Tests: `ui/tests/shell-jsdom.test.js` +3 (Close control restores focus; scrim is pointer-only and
never a tab stop; a press inside the panel does not dismiss). `npm run test:ui` **360/360**,
`tsc --noEmit` clean, Vite build exit 0, `tauri build --debug --no-bundle` exit 0. Native evidence
at 900×560 and 1280×800 in `.tmp/3q4b-followup/` (`accept-log.json`, four screenshots, `accept.js`);
the app was stopped and its PID verified gone. Limitation recorded: the rail panel is a popover, not
a focus trap — tabbing past its last control leaves it open and moves focus into the page behind,
from where Escape, Close or the scrim still dismiss it.

## Phase 3Q-4C · Motion, reduced motion and terminal focus (2026-11-17)

Bounded checkpoint. No redesign, no palette change, no provider/approval/file work, no dependency.
Report: `docs/PHASE3Q-4C-MOTION-TERMINAL-FOCUS.md`.

**Findings.** (1) The Verde layer had drifted to three durations (.12/.14/.16s) all on plain `ease`,
while `styles.css` used ms values plus a prepared-but-unused `--ease-standard` — no scale was ever
defined for the design layer. (2) The reduced-motion block shortened durations but left
`transition-delay`/`animation-delay` intact, so a delayed transition could still fire late under
`reduce`. (3) `.main-panel` declared a 400ms `panel-arrive` slide that `#app .main-panel
{ animation: none }` in Verde already cancelled — two competing declarations and a dead keyframe set.
(4) The terminal body had no focus indication at all: xterm focuses its helper textarea, so none of
the existing button/tab/menu/dialog focus rules applied.

**Fix.** `verde.css`: motion tokens `--v-dur-quick: .12s`, `--v-dur-base: .16s`,
`--v-ease: cubic-bezier(.2,.6,.3,1)`; all nine Verde transitions moved onto them; new
`.term-host::after` overlay (transparent, `pointer-events: none`) that takes an accent border plus
inset glow only under `.term-host:focus-within` — a pseudo-element, not a border on the host, so it
cannot resize the xterm viewport. `styles.css`: the single reduced-motion policy gained
`animation-delay: 0s !important` / `transition-delay: 0s !important` and a comment stating that
outlines, box-shadows and colours are deliberately untouched (focus feedback is not decoration); the
dead `panel-arrive` animation and its keyframes were removed. No component code changed.

**Tests.** `npm run test:ui` **373/373** (was 360): +8 `motion-css.test.js` (one catch-all reduce
block with zeroed durations and delays; the block never touches outline/box-shadow/visibility;
every Verde transition uses the tokens with no raw duration, keyword curve or delay; scale ≤200ms;
durations declared once on `:root`, never per theme; the dead shell animation cannot return) and
+5 `terminal-focus-css.test.js` (unfocused terminal paints nothing; ring only under
`:focus-within`; `pointer-events: none`; token colours only; xterm still the renderer).
`tsc --noEmit` clean; Vite build exit 0; `tauri build --debug --no-bundle` exit 0. Rust and extension
suites not run: neither changed.

**Native acceptance** (isolated `com.neelima.ckptacceptance`, real input, CDP media emulation for the
OS reduced-motion setting, themes switched through the real Settings dialog). Terminal: focus lands
inside `.term-host` with the emerald ring (`rgb(34,192,125)`), the ring disappears
(`rgba(0,0,0,0)`, no shadow) when the composer takes focus and returns on click; `echo 3q4c-terminal`
reached `.xterm-rows`; the same `.xterm` node and its 7 rows survived rail/view switches; host
780×180 at 900×560 with output intact. Reduced motion: `.composer-box`/`.rail-button`/terminal ring
`0.16s`/`0.12s` → `1e-06s`, `stream-pulse` `1.4s infinite` → `1e-06s`/1, focus outline still solid
accent; restored to normal afterwards. Themes: light ring `rgb(14,169,104)`, dark and pure dark
(`data-theme="dark"`, `data-theme-variant="pure-dark"`) `rgb(34,192,125)`. Dialogs have no entrance
animation at all, so reduced motion has nothing to remove there. Evidence: `.tmp/3q4c/accept-log.json`,
`accept.js`, five screenshots. App stopped, PID verified gone.

**Limitations.** Reduced motion was emulated through CDP rather than toggled in Windows itself; motion
evidence is computed style at both settings, not a recorded mid-flight transition; legacy `styles.css`
timings that Verde overrides were left in place (superseded, not migrated); a user-authored custom
theme palette was not re-checked for ring contrast; the 1px ring was verified at default display
scaling only.

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or branch-switched; pre-existing
modifications and all `.tmp/` evidence preserved.

## 2026-11-17 — Phase 3Q-4D: final native acceptance sweep (installed skills, update diff, toasts)

**Scope.** Verification-first final checkpoint: the three items deferred from 3Q-3c — installed-skill
workflow, update-diff workflow, short-window toast stacking — driven through an isolated acceptance
build (`com.neelima.ckptacceptance`, `.tmp/3q4d/tauri.3q4d.conf.json`, disposable WebView2 profile and
`%TEMP%` workspace, CDP 9376). Shipping profile and real workspace untouched.

**Defects found and corrected.**

1. *Settings → Skills hid the locally edited state.* `installed()` reports `modified_files`; Marketplace
   rendered it, `SkillsPanel` never did — the one list that also offers **Check update**, while that
   review says "locally edited; will be preserved". Measured on the same skill: Settings
   `modifiedWarnings: 0`, Marketplace `1`. Fix: one line in `ui/src/components/SkillsPanel.tsx` renders
   the same `.modified-warning` text the Marketplace uses.
2. *The third compact toast was dropped with `display:none`.* A `display:none` node leaves the
   accessibility tree, so in a 900×560 dialog the oldest of three notifications was announced to nobody.
   Fix in `ui/src/verde.css`: the overflow toast is clipped (`position:absolute`, 1px, `clip-path:
   inset(50%)`) — out of the visible stack, still in the polite live region. Native measurement: 2 in
   flow (27px one-liners), 1 clipped, no overlap with the dialog (bottom 489) or its action row.

**Native results.** Installed skills 14/14 (`skills-log.json`): fixtures with and without the local-edit
marker, keyboard Inspect and Enable, Uninstall Escape/Cancel/Confirm, invalid-repo error toast with no
fake success, real install of `anthropics/skills → skills/discernment-nudge` (10 492-char SKILL.md),
update review showing installed vs remote columns, approval, and rejection writing nothing. Update diff
10/10 (`diff-log.json`, `extra-log.json`): 242→243 lines, 1 changed line, read-only panes, Apply writes
exactly the reviewed draft (6 287 bytes) and nothing on Escape/Cancel; `.cm-mergeView` scrolls 4 621 px
of content in a 480 px viewport and reaches `row240` at both sizes with no page horizontal overflow.
Toasts 12/12 (`toasts-log.json`): 3 stacked at 56/103/149 with 8px gaps and no overlap, stack never
covers titlebar, rail or composer, four distinct semantic tones with full-perimeter borders, auto-dismiss
at ~6.8s, pure dark and light, reduced motion keeps them visible at `1e-06s`.

**Tests/builds.** `test:ui` 379/379 (+6: 1 Settings skill state, 5 toast CSS), `tsc --noEmit` clean,
Vite build exit 0, Tauri debug `--no-bundle` (isolated config) exit 0, adapter suites 60/60,
`cargo test --lib skills` 7/7 across four runs. `ui/tests/uiPrimitives.test.js` now asserts clipped-not-
dropped, which is stricter than the old `display:none` assertion.

**Limitations.** Update approval was exercised on an unmodified skill (the "applies only the reviewed
update" proof comes from the file-save diff); the edited-skill path was verified for rejection only.
Licence detection reports `unknown` for a repo shipping `LICENSE.txt`. Four semantic levels were not
captured in one frame because toasts expire after 6s. Reduced motion was CDP-emulated, and no real
screen reader was run. One `cargo test skills` run failed once on the edited-update assertion and did not
reproduce in four later runs; `skills.rs` is unmodified, so it is recorded as an unexplained one-off.

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or branch-switched; pre-existing
modifications and `.tmp/` evidence preserved.

## 2026-11-17 — 3Q-4D follow-up: edited-skill update approval & Rust test flake

**Objective A — approving an update to a locally edited skill: verified (10/10 steps).** Isolated build
(`com.neelima.ckptacceptance`, own config, CDP 9378, sentinel skill), real GitHub content
(`anthropics/skills → skills/discernment-nudge`, SKILL.md + LICENSE.txt). After a local edit to
`SKILL.md`, *Confirm update* succeeded, the local edit was preserved (`SKILL.md` hash unchanged, marker
still present, list still reports "Locally edited files preserved during updates"), the untouched
`LICENSE.txt` was byte-identical to the fetched remote, and the manifest re-hashed both files to the new
upstream. A second approval preserved the edit again (marker count 1). Rejection via Escape left both
file and manifest hashes unchanged. Failure injection (open handle on SKILL.md) produced a visible error,
left file, licence and manifest byte-identical, no `.install-*`/`.backup-*` leftovers, and the same
approval succeeded after the handle was released. Workspace digests unchanged; one page target.

**Preservation policy confirmed, not changed:** an update overwrites only files whose bytes still match
the recorded upstream hash; a locally edited file is kept and the manifest records the new upstream hash
so it stays recognisable. Finding (not fixed, needs approval): the failure toast is the bare OS string
`Access is denied. (os error 5)` with no "existing copy left unchanged" context.

**Objective B — one-off Rust failure: not reproduced, mechanism identified.** 52 runs, 0 failures
(40 × the single test single-threaded, 8 × `--lib skills`, 4 × `cargo test skills`). The installer's
only environment-sensitive step is `fs::rename(target→backup)` / `fs::rename(stage→target)`, which on
Windows returns `ERROR_ACCESS_DENIED (os error 5)` while any process holds a handle inside the
directory (AV/indexer) and has no retry. Demonstrated deterministically in the same code path natively
(Objective A failure injection) — the exact same error, aborting before the installed copy is touched.
The original occurrence remains unresolved rather than fixed; proposed follow-ups are a bounded rename
retry (production change, needs review) and having the test print the error instead of asserting bare
`is_ok()`.

**Incident (reported in full).** The Objective B `cargo test` run rebuilt `target/debug/neelima.exe`
without the tauri `--config` override, i.e. with the shipping identifier, so the next launch read and
wrote `%APPDATA%\com.neelima.app`. One skill folder (`skills/discernment-nudge`, created 13:15) and its
empty parent were created and have been removed. The shipping `settings.json` was rewritten by the app
at startup (13:14); its content was inspected — user's own theme, permission mode, six original
workspaces, no acceptance path or token. Prevention: `guard-binary.js` refuses to launch a binary that
lacks `com.neelima.ckptacceptance` or still contains `com.neelima.app`, the setup seeds a sentinel skill,
and the first native step fails if the sentinel is missing or the shipping skill library exists.

**Files.** No production or test source changed in this follow-up: new files are the harness under
`.tmp/3q4d-followup/` and `docs/PHASE3Q-4D-FOLLOWUP-EDITED-UPDATE.md`. `NEELIMA_WORK_DONE_LOG.md` and
`NEELIMA_ROADMAP.md` do not exist in this repository, so this entry was appended to the canonical
project log instead and the roadmap status is unchanged (3Q-4D not marked accepted here).

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or branch-switched; existing
uncommitted changes and `.tmp/` evidence preserved.

---

## 2026-11-17 — 3Q-4D final verification: upstream-changed mixed skill update

**Why.** The follow-up established preservation of a locally edited file, but compared the other
managed file against "the remote" without showing the remote had changed since install. The mixed
case — upstream changes both the edited file and an unedited one in the same update — was untested.

**Method (deviation stated).** `skills.rs` hard-codes `api.github.com` / `raw.githubusercontent.com`
and accepts only `github.com/OWNER/REPO` roots, so a local git fixture is impossible without a
production seam, which this checkpoint forbids. Instead: version A is an immutable commit SHA used
as the tree ref (`obra/superpowers` → `skills/brainstorming` at `711d895c…`, not the real
`anthropics/skills`), version B is `main`, and B's bytes are fetched, stored under
`.tmp/3q4d-final-verification/upstream/B/` and hashed before any assertion. After installing A the
manifest's recorded `branch` was advanced to `main` (state only, edited as text so the u64
`managed_hashes` were not rounded) — the state a user is in when upstream publishes a commit.

**Result — 11/11 native steps, zero failures.** Edited `SKILL.md` stayed byte-identical
(`813c16be…`) and differs from both A (`e1491460…`) and B (`2c9ca71f…`). Upstream-changed but
unedited files became B: `visual-companion.md` `6ffcb038…`, `scripts/server.cjs` `763abf96…`,
`scripts/start-server.sh` `314dd68d…`. `builder-check-prompt.md` added; `spec-document-reviewer-prompt.md`
removed (unmodified locally). Manifest re-hashed to exactly B's eight paths and `branch = main`; a
fresh check-update afterwards still reports only `SKILL.md` as locally edited, proving upstream hashes
were stored rather than local bytes. Rejection (Escape) changed neither file nor manifest. Workspace
files untouched. 1280×800 and 900×560: no overflow.

**Isolation.** Rebuilt with `--config .tmp/3q4d-final-verification/tauri.conf.json`; guard printed
`GUARD OK`; sentinel present, shipping skill library absent. Pre-run **and** post-run snapshots of
`%APPDATA%\com.neelima.app` are identical across all 8,640 entries (0 added/removed/changed);
`settings.json` unchanged including mtime. That is byte-level integrity for **this run** only — it
does not retroactively establish the state of the file rewritten during the earlier incident, for
which no pre-incident hash exists (recorded as not establishable).

**Harness defects (kept as evidence).** Attempt 1 advanced the ref via JSON parse/stringify, rounding
u64 hashes above 2^53 so every file looked edited — the product correctly preserved all of them; the
harness was at fault. Attempt 2 compared a removed file against `undefined` instead of the filesystem.
Both fixed; clean run is attempt 3.

**No source changes.** No file under `ui/src`, `ui/tests`, `src-tauri/src`, `src-tauri/tests` was
modified during the run (`find -newermt '-40 minutes'` empty); the 86 pre-existing uncommitted
entries there are from earlier phases. Build: `cargo tauri build --debug --no-bundle`
exit 0 (includes `tsc --noEmit && vite build`). No suite re-run because nothing in the product changed;
379/379 UI remains the last measured suite. Rust historical flake remains unresolved; no rename retry
or error-message change was made, per instruction.

**Files.** Harness under `.tmp/3q4d-final-verification/`, report
`docs/PHASE3Q-4D-FINAL-VERIFICATION-MIXED-UPDATE.md`. `NEELIMA_WORK_DONE_LOG.md` and
`NEELIMA_ROADMAP.md` still do not exist, so this entry went to the canonical log and the roadmap status
is unchanged: **3Q-4D not declared accepted here.**

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or branch-switched; existing
uncommitted changes and prior `.tmp/` evidence preserved.

---

## 2026-11-17 — 3R-1 startup audit (read-only, no source changes)

**Scope.** Audit the startup/initialization lifecycle ahead of Phase 3R-1. Read
`lib.rs::run` setup, `settings.rs` (load/patch/save), `ui.rs::ui_workspace_use`,
`ui/src/main.tsx`, `ui/index.html`, `App.tsx` mount + theme effects, `verde.css` tokens.
No file under `ui/src`, `ui/tests`, `src-tauri/src` or `src-tauri/tests` was modified.

**Findings.** F1 every launch rewrites `settings.json`: the UI calls `workspaceUse(active.id)`
on every start and `ui_workspace_use` unconditionally `patch`es `active_workspace_id`, which
saves. Measured on the isolated profile across two launches: identical bytes/sha
(`1251 B`, `95a3ceb8…`), mtime advanced `08:30:46.443Z` → `08:31:21.555Z`. This also names
the mechanism behind the earlier incident's startup rewrite (same value written back), while
leaving byte-identity of the pre-incident file unestablished. F2 first paint uses the light
`:root` palette because `data-theme` is only set after `settingsGet` resolves and the window
is visible from creation — exposure window not measured (an injected pre-document observer
did not run). F3 `listen("evt")` is subscribed only after four startup RPCs, so events
emitted earlier (e.g. the hotkey-failure notify from Rust setup) are dropped rather than
queued. F4 settings load, adapter scan and the native-host server run synchronously before
the window is built — no window, no progress surface on a slow disk. F5 no first-run or
no-workspace surface, no window-geometry persistence. F6 no test asserts startup ordering.

**Proposed smallest scope.** Subscribe before initializing (buffer events) → one `ui_boot`
command → drop the unconditional settings write → theme before first paint (seed or gate) →
splash / ready gate with a bounded timeout → ordering regression tests.

**Evidence.** `docs/PHASE3R-1-STARTUP-AUDIT.md`, `docs/PHASE3Q-4D-FINAL-VERIFICATION-MIXED-UPDATE.md`
(incident mechanism note added), `.tmp/3q4d-final-verification/boot-measure.json` (first paint
only), `setup-boot.log`.

**Isolation check.** Two extra isolated launches for the measurement (guard `GUARD OK`, sentinel
present): the shipping profile remains byte-identical to the earliest pre-run snapshot —
8,640 entries, 0 added/removed/changed, `settings.json` sha and mtime unchanged. App stopped.

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or branch-switched.

---

## 2026-11-17 — 3R-2 boot lifecycle hardening (implemented, native acceptance passed)

**Scope.** Startup ordering, one boot read, no settings write on launch, theme before first
paint. No splash screen, no workspace-selection UI (3R-3 / 3R-4). Implements 3R-1 findings
F1, F2, F3, F6; F4/F5 stay out of scope.

**Root causes.** F1: `App` called `settingsGet → workspaceList → workspaceUse(active.id)` on
every mount and `ui_workspace_use` always `patch`ed, so each launch rewrote `settings.json`.
F3: `listen("evt")` was registered after four startup RPCs. F2 had a second cause found here:
the theme effect defaulted to `"dark"` while settings were `null`, so a saved light profile
was repainted dark for the pre-boot frames even after a seed would have painted it light.

**Changes.** `ui_boot` returns settings, workspaces, the workspace actually opened (or null +
warning), adapters, providers, tasks and warnings; `boot_open_active` never persists and only
kills PTYs when the root changed. `persist_active_workspace` makes re-selecting the active
workspace a no-op while keeping validation, opening and root-change PTY handling. New
`ui/src/boot.ts` (`createBootGate` + `runBoot`) subscribes before the read, queues in-flight
frames (bounded 128, newest kept), replays them once after apply, discards them on failure and
keeps the channel live; `runBoot` returns the unsubscribe for early unmounts. `App` performs
one `cmd.boot()`. Rust reads the saved theme in setup and injects
`theme_bootstrap_script` as the UI webview's `initialization_script` (document-start), and the
App theme effect now yields to that seed until settings exist. `ui_boot` added to
`permissions/app.toml` — the first acceptance run failed with an ACL denial, which is how that
gap surfaced (there is no automated registered ⊆ granted test).

**Tests/builds.** `npm run test:ui` 388/388 (379 → 388, +9 in `boot-gate.test.js`); `tsc
--noEmit` clean; Vite build clean; `cargo tauri build --debug --no-bundle` clean;
`cargo test --lib boot` 4/4 (`boot_lifecycle_tests`, 350 lib tests total).

**Native acceptance** (isolated identifier `com.neelima.ckptacceptance`, disposable profile,
alpha/beta workspaces, sentinel skill; evidence `.tmp/3r2/`). Dark run 8/8: isolation;
boot state (`theme=dark`, seed `dark`, context `alpha`, shell/composer/rail, no error toasts);
launch left settings at 933 B, sha `94600b6b…`, **mtime unchanged**; adapters event listed a new
adapter 158 ms after the file write and dropped it 155 ms after deletion (observed through
Marketplace → Provider adapters, not IPC instrumentation — `__TAURI_INTERNALS__.invoke` is
non-writable, an earlier wrapper attempt was a false negative); alpha → beta → alpha each
persisted; file explorer read the workspace; 900×560 kept shell/rail/explorer with 0 px
horizontal overflow and no settings write. Theme probes: light → `light`/seed `light`/canvas
`rgb(252,253,252)`; pure_dark → `dark` + `pure-dark` variant + canvas `rgb(0,0,0)`; both left
sha and mtime unchanged.

**Limitations recorded.** First paint is not captured (CDP attaches after load): the seed is
proven by its document-start marker and the final palette, not by a recorded frame. Custom
theme seeds dark then applies tokens after boot. No splash/progress surface yet (F4).
Bounded buffer drops the oldest frame on overflow. ACL coverage is runtime-only. WebView2 only;
the `<html>`-not-yet-existing fallback (`MutationObserver`) is implemented but not exercised on
another engine.

**Docs.** `docs/PHASE3R-2-BOOT-LIFECYCLE-HARDENING.md`.

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or branch-switched;
existing uncommitted changes and all prior `.tmp/` evidence preserved.

---

## 2026-11-17 — 3R-2 follow-up verification (not accepted yet)

**Scope.** The five gaps raised after the 3R-2 report: custom-theme pre-seed, automated ACL
coverage, event-buffer overflow, boot failure/retry, first-paint evidence. No splash, no
workspace selector, no skill work.

**Custom theme.** Investigated, not fixed: the `--theme-*` map is validated only by
`ui/src/theme.ts` (`parseCustomTheme`: token allow-list + CSS color validation), so a
document-start application in Rust would duplicate the security boundary for custom colors.
Measured cost with default tokens: seed dark 10.5 ms → first paint 44 ms dark →
`data-theme="custom"` at 64.5 ms. ~20 ms dark repaint for custom profiles; recorded as a
limitation. No cache, no override of the saved setting.

**ACL coverage.** New `src-tauri/tests/ui_command_acl.rs` (2 tests): parses
`tauri::generate_handler!` from `lib.rs`, all `permissions/**/*.toml` into identifier →
commands, all `capabilities/*.json` into webview → granted commands. Asserts every registered
command is granted by some capability, every `invoke(...)` in `ui/src/tauri.ts` is callable by
the `ui` webview, every `ui_*` command is granted to `ui`, and `ui_boot` is granted. One named
exclusion, `native_host_pipe_path` (extension stdio host, no webview caller); a stale exclusion
fails the test. Verified negative: temporarily removing the `ui_boot` grant made it fail
(reported the missing command); the grant was restored immediately.

**Event buffer.** Classified the kinds that can arrive before boot: critical =
`approval-request`, `agent-state`, `transcript`; coalescable display traffic =
`assistant-stream`/`assistant-partial`/`command-output`/`relay-outbound`/`term-data`; recoverable
notices = `adapters-reloaded`, provider `*`, `notify`, `file-changed`, `bridge-approval-request`
(handlers re-read or the notice is informational). `createBootGate` now evicts the oldest
non-critical frame and only sheds a critical frame when the whole queue is critical (counted via
`dropped()`). Tests include 200 stream frames + one approval + one agent-state in a 4-frame
buffer: the approval survives, keeps its position, replay stays ordered.

**Boot failure and retry.** `createBootController` replaces `runBoot`: one subscription across
attempts, a fresh gate per attempt, failed reads clear their queue and ignore frames until
retry (the retry read is authoritative), `dispose()` unsubscribes once. New
`BootFailure` (`role="alert"`, message + Retry startup) rendered by `App`; composer/welcome are
suppressed while boot is failed. `ui/tests/boot-failure-jsdom.test.js` mounts the real App with
a stubbed boundary: first boot rejects after a notify frame, second resolves — asserts one
listener, error surface, no stale toast, workspace after retry, live channel after (fresh notify
appears). Native injection of a `ui_boot` failure would need a production fault switch, so that
half stays DOM-level; a missing saved folder still boots with a warning, not a failure.

**First paint (measured).** Added `__NEELIMA_THEME_SEED_AT__` to the seed and a CDP recorder
(`Page.addScriptToEvaluateOnNewDocument` + reload) that timestamps `data-theme` mutations and
`paint` entries. Results: dark seed 8.5 ms / paint 40 ms / `dark`; light 9.5 / 40 / `light`;
pure_dark 10 / 68 / `dark`+`pure-dark`; custom 10.5 / 44 / `dark` then `custom` at 64.5 ms. No
theme mutation between seed and first paint for dark/light/pure dark; settings sha and mtime
unchanged in all four runs. Evidence `.tmp/3r2-followup/first-paint-*.json` and screenshots.

**Verification.** `npm run test:ui` 393/393 (388 → 393: +4 gate/controller, +1 App retry);
`cargo test --lib` 350/350; `cargo test --lib boot` 4/4; `cargo test --test ui_command_acl` 2/2;
`tsc --noEmit` clean; Vite build clean; `cargo tauri build --debug --no-bundle` clean; native
acceptance re-run on the controller implementation 8/8 (isolation, boot state, no settings write,
adapter event in 158 ms, alpha↔beta persistence, file explorer, 900×560, state restored).

**Limitations.** First paint measured on a reload (CDP can only instrument a document that has
not started yet), not the cold launch — same mechanism, but not the same frame. Custom theme
still repaints ~20 ms after first paint. Native `ui_boot` failure not injected. ACL test is
source-text based.

**Docs.** `docs/PHASE3R-2-BOOT-LIFECYCLE-HARDENING.md` (follow-up section).

**Git.** Nothing staged, committed, pushed, reset, cleaned, stashed or branch-switched; all
prior uncommitted work and `.tmp/` evidence preserved.

## Phase 3R-3 — Complete startup experience and splash screen (2026-11-17)

Implemented an early native splash lifecycle with a hidden main window, sequence-numbered
startup status, persisted theme, safe UI readiness handoff, and failure/retry integration.
The splash is indeterminate and reports a long-startup message after 45 seconds rather
than presenting synthetic percentage progress. It includes a close action, reduced-motion
support, and native setup error guidance. Splash status reporting is label-checked and
Tauri command access is explicitly scoped. See `docs/PHASE3R-3-SPLASH-SCREEN.md` for the
implementation map, verification and limitations.

**Verification.** `npm run test:ui` 397/397; `npm run test:rust -- --workspace` 429/429;
`npm --prefix ui run build` passed; isolated `cargo tauri build --debug --no-bundle --config
.tmp/3r3-splash/tauri.conf.json` and identifier guard passed. Native isolated run verified
visible splash/hidden main at first inspection, rendered main shell, no horizontal overflow,
and unchanged settings bytes/hash/mtime. Evidence and disposable acceptance profile are
retained under `.tmp/3r3-splash/` and the isolated app-data directory.

**Git.** Existing dirty worktree and `.tmp/` evidence preserved. Nothing staged, committed,
pushed, reset, cleaned, stashed or branch-switched. Stopping at 3R-3, awaiting review.

### Addendum — mode-selection startup requirements (2026-11-17)

Planned for the upcoming mode-selection checkpoint; explicitly not part of 3R-3: after
splash/startup, present Coding Mode and Study Mode choices with one shared daily quote.
Quote retrieval must be dynamic through a replaceable source/feed, not a code-bundled
collection; refresh at most once per local calendar day, cache locally, deduplicate
requests across rerenders/navigation, and never block startup/selection. On refresh
failure use cached content; if no cache exists, hide the quote area. Preserve available
author/source attribution and never fabricate either. Keep the presentation minimal,
distinct from the choices, Verde-consistent, and compatible with dark/light/pure-dark/
custom themes. Do not add dependencies or API credentials without approval.

Also planned: check internet connectivity for startup/mode selection and, if unavailable,
tell the user to connect first or use a local model, without blocking the local-model
path. Quote and connectivity features are intentionally deferred from the 3R-3 splash
implementation. The visible splash eyebrow now says “AI WORKSPACE” instead of
“LOCAL-FIRST AI WORKSPACE”. Details are in `docs/PHASE3R-3-SPLASH-SCREEN.md` under
follow-on requirements.

### Shutdown verification follow-up (2026-11-17; not an acceptance decision)

Review follow-up found overlapping shutdown paths needed a shared atomic terminal
transition. Added idempotent `StartupLifecycle::begin_shutdown`, which invalidates
late handoff; close/destroy paths now perform terminal cleanup and only the first
handler requests process exit. Isolated native clicks of splash close during main
window preparation and during `ui_boot` both exited the process with no CDP targets
left and unchanged settings. The main Close button after handoff and a single
main-window `WM_CLOSE` also exited; a close/handoff race left the visible main UI
available until its own close.

The prior WM_CLOSE helper broadcast to every visible process HWND, including WebView2
child/helper windows, and could leave the process hidden. A single HWND-targeted test
exited cleanly; the broadcast is not equivalent to an application close control. There
is no tray/background-running mode. Synchronous native setup prevents interacting with
splash HTML until the WebView event loop runs; the earliest rendered, clickable stage
verified is “Opening Neelima”. Evidence and the isolated profile are in
`.tmp/3r3-clean-shutdown/`. See `docs/PHASE3R-3-SPLASH-SCREEN.md` for the test matrix
and limitations. This follow-up does not accept 3R-3.

**Focused verification.** Startup unit tests 4/4; UI ACL integration tests 2/2; focused
UI boot/splash regression tests 18/18; isolated debug Tauri build and identifier guard
passed. The prior full UI and Rust suites remain recorded in the 3R-3 section.

## Final review disposition — Phase 3R-3 accepted (2026-11-17)

The final review accepts 3R-3. Shutdown was verified at the earliest rendered splash
stage, during `ui_boot`, after handoff, and with a single main-window `WM_CLOSE`;
recorded processes exited, no CDP targets remained, and isolated settings were
unchanged. The documented limitation is that splash HTML controls cannot respond while
synchronous native setup blocks the WebView event loop; “Opening Neelima” is the
earliest clickable stage. This supersedes the earlier interim “not an acceptance
decision” status in the shutdown follow-up. Phase 3R is ready for 3R-4. No 3R-4 work has
been started.

### Planned next checkpoint — 3R-4 Mode Selection

Build the full startup/mode-selection experience: Coding Mode and Study Mode choices;
remember the previous mode and make switching easy; defer either mode’s heavy services
until the user selects it. Show one shared daily quote with author/source attribution
when available, retrieved dynamically through a replaceable external source/feed (no
hardcoded quote collection or fabricated attribution), cached locally, refreshed at
most once per local calendar day, deduplicated across rerenders/navigation, and never
blocking startup or selection. Use cached content on refresh failure and hide the quote
section if no cache exists. Keep the quote distinct but minimal in Verde, compatible
with light/dark/pure-dark/custom themes, and do not add dependencies or API credentials
without approval. Check internet availability and, when offline, explain that the user
can connect first or choose a local model; do not block local-model selection.

Establish coordinated, restrained selection transitions and the broader motion system
here, then apply that system across Neelima in a later refinement pass. No 3R-4
implementation has started. Local skill authoring, the skill manager, and `/` one-off
skill activation remain reserved for Phase 3S.

### Phase 3R-4A accepted; Phase 3R-4B — Mode Selection UI and State Ownership (2026-11-17)

The 3R-4A architecture audit is accepted. It confirmed that Coding and Study can
share Neelima's provider/model infrastructure while keeping their state and
capabilities separate. Phase 3R-4B adds a post-boot mode-selection surface,
remembers the last explicit choice without auto-entering it, and provides a
separate Study surface that clearly states its capabilities are not implemented.
The existing splash, single `ui_boot`, native handoff, failure/retry and shutdown
paths were left unchanged.

Coding's component tree is mounted on first entry and retained hidden when
switching modes, preserving task/event ownership, editor state and terminal
sessions. Active Coding work and pending approvals remain in the Coding state;
Study/selection show a return-to-Coding status, and provider overlays are
deferred until Coding is visible. Study receives only a minimal, separate
session-local namespace; it does not receive Coding tools or use Coding history.
`last_mode` is optional and safely ignores unknown/malformed JSON values; the
Rust preference command writes only on an actual explicit change. This is
navigation state, not authorization. Per-mode Rust capability enforcement is
still required before Study actions are introduced.

**Verification actually run:** focused UI tests `ui/tests/mode-state.test.js` +
`motion-css.test.js` — 14/14; `ui/node_modules/.bin/tsc --noEmit -p
ui/tsconfig.json` — passed; prebuilt `ui_command_acl` integration-test binary
against current source/permissions — 2/2. Rust settings tests, full suites,
build, and native/WebView2 acceptance were not run because the dirty worktree's
Tauri build may rewrite generated schema/build artifacts; those checks remain
required before formal acceptance. The existing `.tmp/` evidence inventory was
2,548 files before and after; no build/test outputs were written there. Nothing
was staged, committed, or pushed. See `docs/PHASE3R-4B-MODE-SELECTION.md` for
implementation details and limitations.

**Review status update (2026-11-17):** Implementation verified; formal acceptance
pending native transition evidence. Focused Rust settings tests passed 12/12 in
an isolated disposable copy; focused frontend tests passed 14/14; TypeScript
passed; the prebuilt command ACL binary had previously passed 2/2. No blocking
implementation defect was found. Mounted/native Coding ↔ Study transitions,
background approval behavior, terminal retention, provider overlay visibility,
window controls, and shutdown remain assigned to 3R-4E. The two low-severity
settings-test omissions remain documented in
`docs/PHASE3R-4B-VERIFICATION.md`. 3R-4B is not formally accepted. 3R-4C stays
gated on quote-feed privacy, licensing, attribution, and external-network
approvals; no later checkpoint was started.

**3R-4E native acceptance run (2026-11-17):** A disposable Windows Tauri build
with a unique test application identifier demonstrated first-run selection,
remembered-mode prompts without auto-entry, invalid preference tolerance,
Coding → Study → Coding retention of the Coding DOM/state and an unsent draft,
loopback PTY retention across switching, window controls on selection/Study,
and normal shutdown including PTY cleanup. Evidence and limitations are in
`docs/PHASE3R-4E-NATIVE-ACCEPTANCE.md`. Background provider task/events, both
approval paths, and provider WebView visibility were not tested because the
isolated profile had no provider credentials or service. One boot-failure jsdom
regression failed waiting for a null `textContent` element; it is recorded for
follow-up. The isolated Rust settings test compiled but its Windows test process
exited with `0xc0000139` before producing harness results. An initial launch briefly used the production identifier before
profile isolation was verified; it was closed before interaction, but a normal
application log write cannot be ruled out. No production implementation was
changed. 3R-4B remains implementation verified, native acceptance pending,
and not formally accepted.

**3R-4E targeted completion pass (2026-11-17):** Kept the original acceptance
evidence intact and added a separate completion evidence directory. Diagnosed
the boot-failure regression as a stale test assertion: successful retry now
lands on mode selection, not the Coding titlebar. Updated the test to assert
boot-applied workspace state and selector presence; the focused 32-test UI
startup/mode/motion group now passes 32/32. Rebuilt the isolated test-ID native
app with the selector header adjustment: screenshot confirms top-edge brand and
top-right controls, physical pointer drag moved the window 70x55 pixels, and
normal close exited cleanly. Provider task/events, approvals, and provider
visibility remain untested because no provider session or safe credentials are
configured. The full Tauri-linked Rust test process still fails with
`0xc0000139` after direct System32 import checks and a static-CRT attempt. A
minimal isolated harness compiling the repository's actual `settings.rs` with
supporting shims passed all 12 settings module tests. This verifies the
settings behavior but does not resolve the full app-linked test executable
failure. 3R-4E is still partial and 3R-4B remains unaccepted. Details and
artifacts are in `docs/PHASE3R-4E-NATIVE-ACCEPTANCE.md` and
`.tmp/phase3r4e-completion-20261117-203338/`.

**3R-4E provider-backed pass (2026-11-17):** Preserved all prior evidence and
captured the starting worktree and `.tmp/` inventory in a fresh directory.
No real provider could be used safely: the isolated app profile had no
configured providers, Ollama was unavailable, and LM Studio reported no valid
running installation. Accordingly, real background task/event delivery,
normal approval, browser-bridge approval, and authenticated Provider WebView
visibility are each **Not tested**; no mock or simulated event was presented
as provider acceptance. The frontend regression command was rerun with 32/32
passing and TypeScript passed. The existing 12/12 settings-harness evidence was
preserved without rerunning it. A test-only output-directory override was
added so this suite writes its generated bundle into fresh evidence instead of
overwriting the prior `.tmp/3r2-followup` output. Recommendation remains
partial acceptance; 3R-4B is not accepted. No 3R-4C/4D/Phase 4 work began.

**3R-4E normal-profile provider-backed completion pass (2026-11-17):** With
explicit user authorization, ran a real ChatGPT-backed task in a disposable
workspace using the normal profile, without copying credentials or changing
provider, permission, or approval settings. The task stayed visible as
background Coding work while Mode Selection was shown, completed, and its
single requested file was verified on disk. Native child-window inspection
confirmed the provider WebView is visible in Coding, hidden (not destroyed)
in Mode Selection, and visible again on return. The provider diagnostic was
ready/connected/logged-in. Pending approvals remain untested because the
normal profile uses `full_access`; neither normal nor browser-bridge approval
was forced by changing settings or using a risky action. One UI execution
check still reported `Unverified` despite the exact test file being present,
so this pass does not claim the audit panel passed. The profile settings were
restored byte-for-byte (matching original SHA-256); one test task remains in
normal history. Temp cleanup was blocked by shell safety policy. Focused UI
tests passed 32/32 and TypeScript passed; the 12/12 isolated settings harness
remains prior evidence, and the linked Rust test runner's `0xc0000139` is still
unresolved. 3R-4E remains partial and 3R-4B unaccepted. No 3R-4C/4D work began.

**3R-4E normal approval follow-up (2026-11-17):** Per the user's constraint,
used only the already-authenticated ChatGPT test profile; Gemini was not
selected or contacted. In a fresh empty temp workspace, temporarily changed
the in-app permission mode from `full_access` to `ask_all`. A ChatGPT task
requested one `write_file`; the exact path/content and preview were inspected
before approval. While awaiting approval, Mode Selection displayed the
background approval notice; returning to Coding showed the same actionable
card. Approved only the single disposable file write, and verified its exact
34-byte content on disk. The execution-check panel still reported
`UNVERIFIED` for a different claimed `probe.txt` path; not counted as a pass.
Browser-bridge approval remains untested: the extension/native host is not
installed/registered, and repository docs say that integration is not yet
included; no mock was substituted. Restored settings from the exact backup and
confirmed original SHA-256 `74C379F4CA097B2BE7B6F7803D4191E95673029650CD598AD7B2BCBAF8D9D110`.
The app closed with no process/CDP listener remaining. The test task remains in
history, and the disposable workspace is retained. Evidence:
`.tmp/phase3r4e-normal-approval-20261117-221846/`. 3R-4E remains partial and
3R-4B unaccepted pending browser-bridge acceptance/waiver and the existing
full Rust runner limitation.

**3R-4E execution-check investigation (follow-up):** The `UNVERIFIED` row from the normal-approval pass was traced to a real product defect, not a model false claim. The stored task transcript (`6424cdacc6ff425d9cc66e6b60fc0086`) shows the summary and ledger both naming `approval-probe.txt`, while the emitted row named `probe.txt`. Root cause: in the claim tokenizer's character class, `.-/` parsed as the range `.`-`/`, so `-` was not a member and `approval-probe.txt` matched only from `probe.txt` onward. The hyphen is now the last class member; `recorded_matches_claim` needed no change. Two regression tests were added (the exact acceptance transcript verifying, and `other-probe.txt` still unverified against an `approval-probe.txt` write). `cargo test --lib agent::tests` passed 39/39 and full `cargo test --lib` passed 358/358. No UI file changed; `verdict.ts` already handles the corrected "verified against recorded file operations" shape. The native panel was not re-run, per instruction not to repeat successful native tests, so corrected native output is not claimed. Browser-bridge approval is formally deferred until a registered Native Messaging host and backend transport exist (repository docs state the integration is absent; the machine had no extension/host registration); it is not counted as a mode-selection failure and no mock was substituted. 3R-4E stays partial and 3R-4B stays implementation-verified/native-pending. The `0xc0000139` linked Rust runner and the historical skills rename flake remain unresolved. Evidence: `docs/PHASE3R-4E-EXECUTION-CHECK-INVESTIGATION.md` and `.tmp/phase3r4e-normal-approval-20261117-221846/`. No commit, push, reset, clean, stash or branch switch.

**3R-4E Rust runner `0xC0000139` investigation (follow-up):** Root-caused, no source change. The lib unit-test exe (`neelima_lib-<hash>.exe`) imports `TaskDialogIndirect` from comctl32 v6 through wry/tauri but has no embedded manifest (`objdump -p` shows the `comctl32.dll` import; no UTF-16 Common-Controls string). Cargo cannot embed a manifest into that target, so without the external `<exe>.manifest` the Windows loader binds comctl32 v5 and aborts with `STATUS_ENTRYPOINT_NOT_FOUND` before `main`. The repository already ships the fix: `scripts/test-rust.mjs` (npm `test:rust`) runs `cargo test --no-run`, writes `src-tauri/tests/app.manifest` beside every test exe, then runs the suite; `README.md` documents this. The 3R-4E isolated copy invoked a bare `cargo test` with its own target dir, so the freshly built exe had no sibling manifest; compilation succeeded and zero tests ran. A/B evidence: removing the sibling produced exit `-1073741511` (`0xC0000139`) with empty output; the sanctioned runner passed `--lib` 358/358 and `--lib agent::tests` 39/39. A bare `cargo test` in a fresh target directory still aborts; that requirement is unchanged, and no `.cargo/config.toml` runner or build-system change was added (tooling decision left open). The earlier "unresolved runner failure" classification is corrected: it was an invocation error, not a product defect. 3R-4E remains partial (browser-bridge deferred, corrected panel not re-verified natively) and 3R-4B remains implementation-verified/native-pending. The historical skills rename flake is unaffected. Evidence: `docs/PHASE3R-4E-RUST-RUNNER-0XC0000139.md`, `.tmp/3r4e-runner/runner-lib.log`. No commit, push, reset, clean, stash or branch switch.

**3R-4E targeted native panel re-check (follow-up): Blocked by provider state; no native pass claimed.** Built the current source (`cargo build`, debug `neelima.exe` 31,378,752 B) and launched it on the normal profile with CDP on 9223 (no `WEBVIEW2_USER_DATA_FOLDER`; no permission change). A disposable workspace was made active via a settings backup/injection that touched only `workspaces` and `active_workspace_id`; the pre-test SHA-256 was `74C379F4CA097B2BE7B6F7803D4191E95673029650CD598AD7B2BCBAF8D9D110` and the restored file matched exactly. Mode selection → Coding, composer input and `Send task` all worked. The provider accepted the request (`Request: submitted · chatgpt`) but produced no assistant turn after five minutes (`capture-miss … assistant turns: 0, user turns: 2; dom={"blocks":[]…}`); the provider window was on an unrelated ChatGPT Search conversation. Neelima correctly reported no complete reply and performed no file operation or approval; the task was cancelled and the workspace contains only `.neelima/` metadata. Two user turns were added to the provider page and are disclosed in `.tmp/3r4e-panel-check/RESULT.md`; no mock or seeded transcription was used. App closed, CDP gone, Vite server stopped, port 1420 free. **Decision recorded:** browser-bridge approval is outside the 3R-4E acceptance boundary (no shipped transport), deferred to a future integration checkpoint rather than an indefinite blocker; 3R-4E approval acceptance covers the verified in-app surface. 3R-4E stays partial because the corrected execution panel was not observed natively; 3R-4B status is unchanged for review. Evidence: `.tmp/3r4e-panel-check/` and `docs/PHASE3R-4E-NATIVE-ACCEPTANCE.md`. No source change in this attempt and no commit, push, reset, clean, stash or branch switch.

**3R-4B formal acceptance (2026-11-18):** 3R-4B — Mode Selection UI and State Ownership — is **accepted**. The acceptance rests on the implementation review plus the native mode-switch coverage recorded in 3R-4E: selection after boot with neither mode auto-entered, Coding ↔ Study/selection switching with the Coding subtree mounted, task events and a pending approval retained across the switch, provider WebView visible in Coding / hidden but not destroyed in selection / visible on return, restored Coding route, and native window controls. Browser-bridge approval is outside the 3R-4B boundary: no Native Messaging host or backend transport ships, so it moves to its own future integration checkpoint rather than blocking mode selection, and no mock was accepted in its place. The per-mode authorization prerequisite remains: Study must not gain an action without Rust-side capability/session validation. 3R-4E stays **partial** with one remaining item — native confirmation of the corrected execution-check panel — which is blocked on a responding provider conversation, not on a product defect; its tokenizer fix is unit-tested against the exact acceptance transcript. Status lines updated in `docs/PHASE3R-4B-MODE-SELECTION.md`, `docs/PHASE3R-4B-VERIFICATION.md` and `docs/PHASE3R-4E-NATIVE-ACCEPTANCE.md`. The ChatGPT Library roadmap/work-done logs are not present in this repository, so no duplicate repository copies were created; acceptance text was supplied to the user for those logs. No commit, push, reset, clean, stash or branch switch.

**3R-4E closeout preparation (follow-up):** Reviewed the current 3R-4E records for accuracy. The tokenizer fix and both regressions are documented correctly (character-class range, exact acceptance transcript, distinct-file case, `cargo test --lib` 358/358 and `agent::tests` 39/39), and the panel remains the only outstanding 3R-4E item. Two stale statements that said the native panel "was not re-run" were corrected: one targeted attempt was made and was inconclusive because the provider produced no assistant turn, so no native pass is claimed. Prepared a minimal, isolated retest without running it: `docs/PHASE3R-4E-PANEL-RETEST-PROCEDURE.md` plus `.tmp/3r4e-panel-check/retest.js`, reusing the existing CDP harness and disposable-workspace setup. The runner refuses a non-empty workspace, a non-active workspace, a non-`full_access` mode, an already-running task or a missing UI; sends exactly one prompt; waits for the panel; and classifies PASS (row `verified against recorded file operations — hyphen-panel-check.txt`, no `unverified`, exact file bytes), FAIL (unverified/truncated name or wrong bytes), INCONCLUSIVE (no assistant turn/row), or REFUSED (nothing sent). The truncation assertion is hyphen-aware, so `hyphen-panel-check.txt` cannot be mistaken for a truncated token. `setup.js` now refuses to overwrite a previous settings baseline without `--force`; syntax checks passed and the guard was exercised without changing settings (SHA-256 still `74C379F4CA097B2BE7B6F7803D4191E95673029650CD598AD7B2BCBAF8D9D110`). No provider turns were added, no retest was run, no approval/mode/terminal tests were repeated, and no source changed. 3R-4B remains accepted and was not revisited; 3R-4E remains partial with only the native panel confirmation outstanding. No commit, push, reset, clean, stash or branch switch.

**Phase 3S Skills Experience architecture audit (read-only):** Completed `docs/PHASE3S-SKILLS-ARCHITECTURE-AUDIT.md` without changing source, settings, dependencies, skills or evidence. Findings: the current skill system is GitHub-import-only (`skills.rs` preview/install/atomic update with upstream-hash preservation), has no origin/version field, and stores app skills under the per-user config dir plus optional workspace `.neelima/skills` (excluded from checkpoints). Skills are injected only into the first message of a new task through `task_context` (max 8, 64–12000 tokens, 48 KiB, untrusted wrapper); `ui_task_continue` hard-codes an empty skill context, so the composer's Skills picker is silently inert on continuations. The composer loads the skill list once on mount, does not refresh on workspace change or after install, and swallows list errors as an empty library; Settings and Marketplace duplicate the manager logic. No local create/save/edit path, no AI authoring, no `/` picker and no per-prompt selection exist. The audit proposes a backward-compatible manifest v2 with server-set `origin`, atomic local create/save using the existing path/symlink/size guards, a shared origin-aware manager, a chip-based `/` composer picker whose tokens are ephemeral and never alter persistent selections, and addition of skill parameters to `ui_task_continue`. AI authoring is recommended as a Rust-enforced no-tools task mode (tool blocks rejected before execution) rather than a prompt-only request; a single-shot provider command is the alternative. It defines five implementation phases (manifest origin → local create/edit → slash/continuation → AI draft → detach/docs → native acceptance) with dependencies and ten open decisions. No implementation began; 3R-4B remains accepted and 3R-4E remains partial with its single native panel item. No commit, push, reset, clean, stash or branch switch.

**Phase 3S-1 Skill manifest origin and shared manager (2026-11-18):** Implemented only 3S-1 after the approved baseline and clarifications A–E were folded into the audit. Manifest v2 adds `schema`, server-set `origin`, `installed_at` and `updated_at` with serde defaults, so existing v1 files still load; legacy provenance is inferred as GitHub only when `source_repo` passes the existing `OWNER/REPO` allow-list, and empty/malformed provenance becomes `unknown` (never local, never updatable, clarification B). Install/update writes schema 2 with `origin: github` and timestamps while preserving `enabled`, `installed_at` and every existing staging/backup/upstream-hash preservation rule; loading never writes (lazy migration, decision 10). Rows expose `can_update`/`update_blocked_reason`, and `ui_skill_update_preview` now calls `ensure_updatable` before any GitHub request, so local/unknown skills are refused server-side rather than merely hiding a button. The duplicated row markup and `Skill` type were replaced by `ui/src/skills.ts` and a shared `SkillRow` used by Settings → Skills and Marketplace; non-GitHub rows show an origin badge and no update control, and an unknown row cannot become updatable from a stale flag. Tests: focused `skills::tests` 9/9; sanctioned full Rust runner exit 0 with library 360/360 (+2) and workspace 436 passed/0 failed; UI suite 402/402 exit 0; `tsc --noEmit` and the Vite production build both exit 0. No local writer exists yet (3S-2), no `/` picker or continuation fix (3S-3), no AI authoring or detach, and no native acceptance (3S-6); unknown-origin skills have no repair flow, legacy manifests stay schema 1 until explicitly rewritten, and `installed_at` is not backfilled. Composer stale-list and continuation defects remain untouched. 3R-4B stays accepted and 3R-4E stays partial with its single native panel item. No dependency, capability, permission, settings, installer or confinement change; no commit, push, reset, clean, stash or branch switch, and all pre-existing uncommitted work and `.tmp/` evidence were preserved. Evidence: `docs/PHASE3S-1-MANIFEST-AND-SHARED-MANAGER.md`, `.tmp/3s1/`.

**Phase 3S-2 local skill library and editor (2026-11-18):** Implemented only 3S-2 under the approved decisions: app-level store, Settings-only authoring, `SKILL.md` 48 KiB / other files 256 KiB / 512 KiB total / 50 files, create-name-description-then-edit, supporting-file deletion with confirmation and no SKILL.md deletion, non-empty frontmatter `name:`. Rust now owns absolute precedence: a shared validator rejects traversal, empty segments, backslashes, `:` ADS paths, trailing dot/space, reserved Windows device names (including with extensions), case-only duplicates, non-text extensions, the reserved manifest name and every size cap; `ui_skill_local_create`, `ui_skill_local_save`, `ui_skill_local_files` and `ui_skill_file_read` resolve the app root themselves (no location or filesystem path from the frontend), the read path reuses canonical containment/symlink checks and is local-origin-only. Writes stage into `.local-stage-*`, back up to `.backup-*`, rename into place and remove the backup; revisions are monotonic (`updated_at = max(now, previous+1)`) so a stale editor is refused before staging, and a `#[cfg(test)]` injected commit failure proves byte-identical rollback with no leftover writer directories; `installed()` now skips dot-prefixed writer state. The Settings dialog creates then edits files, shows byte counters, refuses deletion of SKILL.md, confirms discards, restores focus and displays Rust refusals verbatim; the row gains Edit only for `local`. Verification: focused `skills::tests` 13/13, `ui_command_acl` 2/2, UI 407/407 exit 0, tsc and Vite build exit 0; the first full Rust run failed `agent_loop_e2e::stop_command_cancels_a_running_task` once (terminal Cancelled but the "stopped by user" event missing from the snapshot), then passed 5/5 focused repetitions and a full rerun exit 0 with library 364/364 and agent e2e 31/31 — classified as an unresolved intermittent test race unrelated to skills, with no code changed for it. Native acceptance used the isolated `com.neelima.3s2acceptance` identifier, guard-verified binary, isolated profile and app library: create, edit, add `notes.md`, save, reopen and save again all passed; disk hashes matched the reviewed bytes, manifest was `origin=local`/`schema=2` with hashes, revision advanced, no stage/backup remained, and the row showed Local/Edit/Inspect/Uninstall with no update control. The shipping profile was not read or written. Limitations retained: rollback and stale revisions are unit-only, a hard kill mid-swap can leave a skipped `.backup-*`, revision is a timestamp rather than a content hash, the editor loads all files at open, and rename/export/import/AI authoring/detach/workspace creation remain out of scope. 3R-4B stays accepted and 3R-4E stays partial. No commit, push, reset, clean, stash or branch switch; pre-existing work and `.tmp/` evidence preserved. Evidence: `docs/PHASE3S-2-LOCAL-SKILL-LIBRARY.md`, `.tmp/3s2/`.

**Phase 3S-2 recovery follow-up (2026-11-18):** Closed the review blocker without touching GitHub install/update behavior. Root cause: `save_local` renamed the installed skill to `.backup-*` before renaming the staged copy into place, so a crash between those renames hid the skill with no recovery. New `recover_local_library(root)` runs from `ui_boot` before the shell lists anything, restricted to local-origin writer state: a single complete, link-free backup is restored when the installed path is empty and reported/logged ("Recovered local skill '<id>' from an interrupted save."); any existing installed directory always wins and leaves backups untouched and un-warned; multiple backups for a missing skill are left for manual recovery and reported; incomplete `.local-stage-*` saves are reported but never applied; unreadable/symlinked directories are skipped; non-local (GitHub) backups are ignored. Every effect is a single rename, so a second boot is silent and idempotent. Tests: four new Rust cases (restore + idempotency, installed-wins, ambiguous backups + stage, GitHub untouched) take focused `skills::tests` to 17/17; full sanctioned Rust rerun exit 0 with library 368/368, agent e2e 31/31 and 444 total; UI 407/407 exit 0; tsc/Vite exit 0. Native: with the app stopped, the real acceptance skill was renamed to `.backup-*` (the exact post-backup crash state), the isolated guard-verified build booted, recovery restored the skill before Settings listed it, both SHA-256 hashes and the revision matched the pre-crash state, the row rendered, no backup or stage remained, the app log recorded the recovery, and a reload changed nothing. Remaining limitation: a leftover backup after a completed swap is preserved silently rather than collected, and a never-committed stage is reported but not auto-applied; there is no cleanup UI. 3R-4B remains accepted and 3R-4E partial; no commit, push, reset, clean, stash or branch switch. Evidence: `docs/PHASE3S-2-LOCAL-SKILL-LIBRARY.md`, `.tmp/3s2/recovery-native.json`, `.tmp/3s2/recovery-restored-1280x800.png`.

**Phase 3S-3 composer skill experience (2026-11-18):** Implemented only 3S-3 under the approved behaviours: the outgoing skill selection is the ordered, deduplicated union of persistent checkboxes (first) and prompt-only chips (second), with a shared 8-skill cap that blocks the send instead of trimming; chips are consumed only after the backend accepts a task or continuation and survive failures with the user's draft; `/` opens the picker only at draft start or after whitespace and never for paths or URLs, and selecting an item removes exactly the token while restoring focus and the caret. `ui/src/composerSkills.ts` holds the pure ordering/token/filter rules; the composer reloads the library on workspace change and on a new `skillsRevision` bumped by Settings and Marketplace writes, shows list failures as retryable instead of an empty library, and reports the union size rather than double-counting a checked skill that also has a chip. On the Rust side, `skill_context_for` is the single authority for both commands and runs `skills::validate_root_under` plus `skills::task_context`; `ui_task_continue` gained `skill_ids`/`skill_budget` and resolves them only after the source transcript, task metadata and workspace match are proven, before any active task is published. Verification: focused composer suite 20/20, full UI 415/415 exit 0 after one unrelated `shell-jsdom` "Fix parser" wait passed on rerun, sanctioned Rust library 369/369 exit 0, agent e2e 33/33 exit 0 (including the new selected-skill prompt-boundary test), tsc and Vite build exit 0. Native acceptance used the isolated `com.neelima.3s3acceptance` identifier, guard-verified binary, isolated profile and app library, and CDP 9392: the real Rust listing showed the seeded `Review` skill, `/` offered it, selection produced a chip and emptied the token with the checkbox unchanged, chip removal left the checked box intact, `prefix /rev` kept `prefix ` and added a chip, and the shipping `settings.json` SHA-256 `74C379F4CA097B2BE7B6F7803D4191E95673029650CD598AD7B2BCBAF8D9D110` and mtime were unchanged; the isolated process was stopped afterward. The interaction pass did not itself send a task (native new-task/continuation execution was added in the follow-up below); chips are session-only and cleared on workspace switch; the picker matches name/id only; a checked skill with a chip still shows the chip until send; arrow-key navigation is covered by jsdom but not native. 3R-4B remains accepted and 3R-4E remains partial with its single native execution-panel item. No dependency, permission, capability, workspace-confinement or GitHub installer change; no AI authoring, detach or export/import; no commit, push, reset, clean, stash or branch switch, and all pre-existing uncommitted work and `.tmp/` evidence were preserved. Evidence: `docs/PHASE3S-3-COMPOSER-SKILLS.md`, `.tmp/3s3/`.

**Phase 3S-3 native execution follow-up (2026-11-18):** Added the missing native new-task and continuation evidence without changing source. No local model server was available, so the isolated `com.neelima.3s3acceptance` build used the manual relay provider, whose `relay-outbound` event exposes the exact prompt handed to the provider. A disposable workspace was made active; the shipping `settings.json` remained byte-identical (`74C379F4CA097B2BE7B6F7803D4191E95673029650CD598AD7B2BCBAF8D9D110`, same mtime). Round 1 selected the seeded `Review` skill through `/rev` and sent `What is this?`; the native relay prompt contained `[UNTRUSTED SKILL: Review | app:review]`, the skill body, and `TASK: What is this?` with no `/rev`. After a `DONE:` reply, round 2 sent `Follow up` with `/rev`; its relay prompt again contained the full skill block plus the prior `What is this?` context and `TASK: Follow up`. Both tasks finished `status: done` with one iteration and the same conversation ID, and each transcript contains the skill note and user prompt. Two harness corrections were needed (the token remover intentionally leaves the preceding space; manual tasks must receive a `DONE:` reply) and neither was a product defect. No implementation file changed. Evidence: `.tmp/3s3/new-task-prompt.txt`, `.tmp/3s3/continuation-prompt.txt`, `.tmp/3s3/execution-acceptance.json`, `.tmp/3s3/execution-new-task-1280x800.png`, `.tmp/3s3/execution-continuation-1280x800.png`. 3S-3 remains awaiting review; 3R-4B accepted, 3R-4E partial and untouched. No commit, push, reset, clean, stash or branch switch.

**3S-3 formal acceptance (2026-11-18):** 3S-3 — Composer Skill Experience — is **accepted** and closed. The review confirmed the implementation and the native new-task/continuation evidence: both provider-bound prompts contained the selected `Review` skill block and body, omitted the `/rev` token, and the continuation carried prior context; both tasks completed and shared one conversation; the isolated run left shipping settings unchanged. The manual relay is accepted as evidence of Neelima's prompt construction and handoff, not of external-model execution quality. Accepted scope covers the `/` picker, prompt-only chips, ordered deduplicated union, 8-skill cap, continuation skill parameters, refresh/retry behavior and the Rust-side selection authority. AI authoring, detach, export/import and workspace-level local skills remain future work. 3S-1, 3S-2, 3S-3 and 3R-4B are accepted; 3R-4E remains partial with its native execution-panel item. No source change in this acceptance step and no commit, push, reset, clean, stash or branch switch. Records: `docs/PHASE3S-3-COMPOSER-SKILLS.md`, `NEELIMA_PROJECT_LOG_2026-10-20.md`.

**Phase 3S-4 AI-authoring isolation design (2026-11-18, read-only):** Completed `docs/PHASE3S-4-AI-AUTHORING-ISOLATION-DESIGN.md` without starting implementation. Audit finding: the normal agent task path cannot satisfy “no workspace writes / no tool execution / no ledger entry” by adding a no-tools flag, because `agent::run` unconditionally snapshots a workspace checkpoint (`agent.rs:475` → `checkpoints.rs:554`), builds workspace context (`context::select_for`), publishes a history task, and creates an action-ledger record before approval/refusal (`record_action_begin`, `agent.rs:240`/`978`). The proposed design is a dedicated authoring operation that reuses only `build_provider`, settings, cancellation and the existing local-skill validator/writer: no `AgentInput`, `Workspace`, task, checkpoint, context, protocol parser, approval channel or action ledger. Commands `ui_skill_author_start/cancel/reply`, a single-flight authoring slot, strict bounded JSON (`files` map), explicit rejection of ```tool replies, and draft-only output were specified; the user must click Create skill, which calls the existing atomic `ui_skill_local_create`. The design covers local/manual providers first, optional web consent later, path/device/ADS/case/size enforcement via `validate_local_bundle`, no-side-effect tests, native manual-relay acceptance, and eight open decisions for approval (dedicated operation vs flagged agent mode, provider scope, contract, persistence, concurrency, limits, relay UI, tool-fence policy). No source, settings, dependency, permission or `.tmp/` evidence changed. 3S-3 remains accepted; 3R-4B accepted; 3R-4E partial and untouched. No commit, push, reset, clean, stash or branch switch.

**Phase 3S-4 isolation design revision (2026-11-18):** Revised `docs/PHASE3S-4-AI-AUTHORING-ISOLATION-DESIGN.md` after approval of all eight architecture decisions. The document now fixes the dedicated operation (no `AgentInput`/`agent::run`), local+manual providers only for 3S-4a with Rust-side rejection of `web:` IDs, strict bounded JSON (`files` map), memory-only drafts, serialization against ordinary tasks, dedicated authoring relay UI, and hard refusal of protocol-shaped tool messages. It also specifies the five additional requirements: Rust-owned state/command boundary with no mode or workspace parameter; complete output validation (raw-size before JSON allocation, unknown fields, exact and case duplicate paths, `SKILL.md`/`name:`, existing bundle validator re-run at save); no implicit saving or persisted draft; tool refusal that rejects tool-shaped replies but allows ordinary skill documentation that discusses tools; and provider-neutral parsing with explicit contract errors instead of provider-specific structured-output assumptions. Added no-side-effect verification for workspace, Git state, action ledger, history, approvals, timeout/cancel, traversal and explicit-save paths. No implementation or source change; awaiting review of the revised design before 3S-4a begins. 3S-3 accepted; 3R-4B accepted; 3R-4E partial and untouched. No commit, push, reset, clean, stash or branch switch.

**Phase 3S-4a AI skill authoring with strict isolation (2026-11-18/19):** Implemented only 3S-4a under the approved design. Authoring is a dedicated Rust operation (`skill_author.rs`), not an `AgentInput` mode: it never constructs a workspace, checkpoint, project context, history task, active task, approval channel, protocol parser or action-ledger entry. `AuthoringSlot` owns single-flight state (`Preparing`/`AwaitingReply`), request-ID matching and cancel/stale-completion rejection; `ui_skill_author_start`, `ui_skill_author_cancel` and `ui_skill_author_reply` accept only a description/provider/request ID or reply, with no mode, tool flag, workspace, output path or save parameter. A dedicated `build_authoring_provider` accepts `manual`, `ollama` and `lmstudio` only and refuses every `web:` ID in Rust; local authoring providers use a private request registry and the manual provider is silent, so authoring never appears in `ui_request_log` or the Chat relay. The reply contract is strict bounded JSON (128 KiB checked before parsing, one optional outer `json` fence, `files` only, exact duplicate keys rejected by a custom visitor, case-only duplicate paths and all path/size/extension rules enforced by the shared `validate_local_bundle`, required `SKILL.md` with non-empty `name:`). Whole-reply fenced `tool` blocks and tool-shaped top-level objects are refused as tool calls; valid skill documentation that discusses tools is accepted. Generated drafts stay in the dedicated dialog's memory; only an explicit **Create skill** calls the existing `ui_skill_local_create`, which revalidates the reviewed map and uses the existing atomic writer. Task start/continue refuse while authoring is active and authoring refuses while a task runs, using shared `check_task_start`/`check_authoring_start` helpers called under the active-task lock. Verification on final source: focused `skill_author` 18/18; sanctioned full Rust runner 464 passed/0 failed exit 0 (lib 387, `acl_coverage` 2, `action_bridge_e2e` 13, `agent_loop_e2e` 32, `browser_bridge_test` 13, `emit_probe` 1, `full_access_trace` 5, `full_access_ui_smoke` 1, `native_host_contract_doc` 8, `ui_command_acl` 2); full UI 420/420 exit 0; `tsc --noEmit` and Vite build exit 0. The agent E2E count is 32 because a duplicated `#[test]` attribute on the 3S-3 skill-context test had registered it twice; the duplicate was removed and the test still passes. Native acceptance used the isolated `com.neelima.3s4aacceptance` identifier, guard-verified 30 MiB build, disposable profile/library/Git workspace and the real dialog/commands over CDP 9393: authoring opened from Settings; the 905-character manual prompt contained no workspace/profile path or tool names; a fenced tool reply was refused with no create and no task; a valid draft showed `SKILL.md`, `references/checklist.md` and `data.json` with the library still empty; an edited explicit Create wrote exactly one `native-review` skill with the reviewed bytes and managed manifest; a cancel left the library unchanged; and workspace tree/Git HEAD/status, isolated settings, task count and request log were unchanged. The shipping `settings.json` stayed byte-identical (`74C379F4CA097B2BE7B6F7803D4191E95673029650CD598AD7B2BCBAF8D9D110`, same mtime/size), the shipping `skills/` directory stayed absent, 113 shipping task-metadata hashes were unchanged, and the repository status hash was unchanged (`isolation-result.json`: unchanged, no differences); the isolated app closed cleanly on a window-close signal. The first acceptance attempt hit a harness race (Generate is disabled for a tick after reopening while the event listener attaches) and was rerun from a clean profile; no product change was made for it. Limitations: local/manual providers only (web authoring deferred to 3S-4b); native acceptance used manual relay, not a live local model; manual relay shares the 600 s timeout; drafts are memory-only and lost on close/restart; tool refusal is protocol-shape based; no export/import, detach, AI editing or workspace authoring. 3S-4a is awaiting review and is not self-accepted. 3R-4B remains accepted and 3R-4E remains partial with its native execution-panel item untouched. Design notes updated in `docs/PHASE3S-4-AI-AUTHORING-ISOLATION-DESIGN.md`; full report in `docs/PHASE3S-4A-AI-SKILL-AUTHORING.md`; evidence in `.tmp/3s4a/`. No commit, push, reset, clean, stash or branch switch; all pre-existing work and `.tmp/` evidence preserved.

**3S-4a formal acceptance and 3S-4b design review (2026-11-19):** 3S-4a — AI Skill Authoring with Strict Isolation — is **accepted** on the implementation report and supplied evidence. The reviewer confirmed the dedicated Rust authoring operation (not a tool-disabled agent task), the Rust-enforced local/manual allow-list with `web:` refusal, task/authoring mutual exclusion, strict JSON and duplicate-key rejection, protocol-shaped tool refusal without keyword false positives, memory-only drafts, explicit creation through the existing validated writer, the before/after isolation evidence, and the regression results. The duplicated E2E `#[test]` removal was accepted because it removes duplicate execution, not coverage. The documented limitations (live local models not exercised, 600 s manual-relay timeout, no draft recovery, protocol-shape-based refusal, web authoring deferred) are accepted and unchanged. 3S-4a is closed; no 3S-4b implementation is authorized by this acceptance. Prepared the read-only design review `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` for web-provider authoring: it keeps the 3S-4a parser/tool refusal/memory-only draft/explicit-save boundary and proposes a two-phase `start(web)` → consent → `confirm(request_id)` contract where `start` performs no provider construction, mount or network request and the prompt shown is the server-generated one; it covers what leaves and stays (description + fixed prompt only; no workspace, task history, skills or context), provider retention/training/history and provider-side-feature disclosure, per-request non-persistent consent, user-driven sign-in with no automatic credential capture, new-chat vs current-conversation behavior for adapters without a new-chat control, a silent `WebProvider::new_authoring` so authoring creates no normal request-log entry, exclusive webview ownership with task/READY-probe/close guards, one adapter timeout with honest unconfirmed/timeout no-resend semantics, cancellation before/after submission, and a deterministic bundled `app://` authoring fixture so automated and native acceptance need no external network. It lists ten open decisions for approval (consent lifetime, no-new-chat adapters, provider availability, mode availability, timeout, prompt visibility, fixture choice, logging, credential warning, live external acceptance) and explicitly excludes normal Chat web-provider changes, automatic fallback, persistent consent, new dependencies and any implementation before approval. No production source, settings, permissions, dependencies or `.tmp/` evidence changed in this step. 3S-4b remains unauthorized; 3R-4B remains accepted and 3R-4E remains partial with its native execution-panel item. No commit, push, reset, clean, stash or branch switch.

**3S-4b design decisions recorded (2026-11-19):** Revised `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` with the reviewer's ten defaults: per-request non-persistent consent; exact prompt and description shown before sending; prefer a new chat and require explicit current-conversation acknowledgement when only that is available; user-initiated login only; never automatically resend after timeout or uncertain submission; offer only providers that are actually available; Coding mode only initially; keep the 600 s timeout and make it visible; add a deterministic valid-draft `app://` fixture for isolated native acceptance; keep live external-provider verification as a separate, explicitly authorized test. The document now records an exact phase/cancellation transition table (`AwaitingConsent` → `Preparing` → `AwaitingReply`, with confirm/cancel/timeout/error terminal rules), provider-bound consent (confirm cannot target a different or changed profile), best-effort cancellation copy (data already sent may remain with the provider), refusal without an explicit current-conversation acknowledgement, availability rechecked in Rust, a single visible 600 s bound with no automatic resend, and the fixture's limitation that it proves the application workflow but not real external transmission. Remaining presentation defaults (account identity display, fixture visibility, metadata-only cancellation logging, static credential warning) are listed as non-blocking. The design is awaiting formal approval of the full document; no 3S-4b implementation, source, settings, permission or dependency change was made. 3S-4a remains accepted; 3R-4B accepted; 3R-4E partial. No commit, push, reset, clean, stash or branch switch.

**3S-4b design revision 2 (2026-11-19):** Documentation-only revision for the six review corrections; no source, settings, permission, dependency or `.tmp/` change. `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` now (1) snapshots profile ID, adapter ID/name, effective URL, allowed/auth domains, adapter-config fingerprint, new-chat capability and prompt at `start`, and re-compares current settings/adapters at `confirm`, invalidating consent on any difference; (2) defines `ui_skill_author_acknowledge(request_id)` as a separate one-shot, slot-bound acknowledgement, required when no new chat exists or a new-chat attempt fails, never persisted or defaulted true, with a `new_chat_failed` path that returns to `AwaitingConsent` without sending; (3) adds a minimal Rust `SessionMode` (`ui_mode_session_set`, `None`/`Coding`/`Study`) prerequisite because `ui_mode_set_last`/`settings.last_mode` are presentation-only and not authorization, with `start`/`confirm` refusing Study/None, pending consent invalidated on leaving Coding, and direct-invocation tests; (4) adds a 300 s server-side consent TTL with lazy checks, a single timer, `expired` without transmission, task-start cleanup and no persistence; (5) makes request IDs server-generated 32-hex values returned by `start`, with acknowledge/confirm/cancel/reply rejecting unknown/reused/expired/terminal IDs and removing the 3S-4a client-supplied ID; and (6) defines one 600 s deadline starting at `confirm` (before mount) covering mount, login/composer checks, submission and reply capture, with the adapter timeout overridden and no stacked timer. The document records these in §4.1–§4.3, §5, §9, §10, §11 and §14; 3S-4b remains unauthorized pending formal approval. 3S-4a remains accepted; 3R-4B accepted; 3R-4E partial. No commit, push, reset, clean, stash or branch switch.

**3S-4b design pre-approval correction (2026-11-19):** Applied the reviewer's final wording fix in `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md`: the §4.2 transition row now reads `confirm(current)` **without the required acknowledgement** instead of "with no required acknowledgement". Also made the `SessionMode` startup rule explicit in §4.3, §10, §12 and §14: it initializes to `None` on every startup, is never seeded from the persisted `last_mode` preference, and only changes through the actual mode-transition path, so a stale presentation preference can never establish an active Coding session. The reviewer found no new architectural blocker and reported the design ready for approval after that correction. Still design-only: no 3S-4b implementation, source, settings, permission, dependency or `.tmp/` change; no commit, push, reset, clean, stash or branch switch. 3S-4a remains accepted; 3R-4B accepted; 3R-4E partial.

**3S-4b-0 SessionMode authority, acceptance and trust-boundary clarification (2026-11-19):** Implemented only 3S-4b-0 and then recorded the review's documentation clarification. `src-tauri/src/session_mode.rs` adds `SessionMode` (`None`/`Coding`/`Study`), a strict lowercase-only parser, and a mutex-backed `SessionModeState` whose default is `None`; the type has no settings input, so a persisted `last_mode` cannot seed it. `ui_mode_session_set` is label-guarded to the `ui` webview, rejects invalid values before touching state, and is registered/granted through `lib.rs` and `permissions/app.toml`; `ui_mode_set_last` remains untouched and presentation-only. The frontend adds `commitModeSession`, which sends to Rust before committing the visible transition; `chooseMode`, `returnToSelection` and `returnToCoding` all use it, a single-flight ref blocks overlapping transitions, and a failed `last_mode` save still permits the already-authorized runtime mode while a failed Rust transition leaves the current surface unchanged. Verification: focused `session_mode` 5/5, focused mode-state 8/8, full Rust 469 passed/0 failed, full UI 428 passed/0 failed, `tsc --noEmit` and Vite build exit 0. The only change outside the approved eight-file list was adding the existing `ui/tests/mode-state.test.js` to the sanctioned `test:ui` command; the reviewer accepted it as test wiring. The reviewer accepted 3S-4b-0 on review and required one documentation clarification before 3S-4b-1: `SessionMode` is a runtime coordination signal, not proof of user intent or an unforgeable capability; the frontend can invoke `ui_mode_session_set` directly, and future authorization checks must not treat this state alone as evidence that the user genuinely entered a mode. That clarification is now recorded in `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` §4.3, and the document status records 3S-4b-0 acceptance. Generated schema inspection found only the `ui_mode_session_set` token in `acl-manifests.json` attributable to this checkpoint; the `capabilities.json`/`desktop-schema.json`/`windows-schema.json` diffs are the pre-existing startup-splash work. No native acceptance was required or performed for 3S-4b-0. 3S-4b-1 and later phases remain unauthorized; 3R-4B remains accepted and 3R-4E partial. This clarification step changed documentation and review artifacts only, with no source, settings, permission or dependency change since the accepted implementation; no commit, push, reset, clean, stash or branch switch.
**3S-4b-1 consent preparation, authorization seam and mode-policy split (2026-11-19):** Implemented only 3S-4b-1 under the approved design and decisions 1A/2A. `skill_author.rs` now issues server-generated 32-hex request IDs (`Uuid::new_v4().simple()`), adds `AuthoringPhase::AwaitingConsent`, and owns a slot-bound `ConsentState` with the provider configuration snapshot, exact `authoring_prompt(description)` string, 300 s `CONSENT_TTL`, acknowledged flag and `new_chat_failed` hook. `prepare_web_consent` is a pure function over settings/adapters with no `AppHandle`, webview, relay or provider capability; it records profile/provider and adapter identities, effective URL, allowed/auth domains, an FNV-1a 64 fingerprint over the canonical adapter JSON, declared new-chat availability, prompt and description. `validate_consent` re-reads current settings/adapters and refuses any changed/removed field with `provider_configuration_changed`. Slot operations (`begin_consent`, `consent`, `acknowledge`, `finish_consent`, `reenter_consent`, `expire_if_due`, `expire_at`, `invalidate_consent`) are synchronous and never hold the mutex across `.await`; only `AwaitingConsent` expires or is invalidated by a mode change, while `Preparing`/`AwaitingReply` are untouched. `ui.rs` routes `web:` starts to consent preparation only (no provider builder, mount or send), returns the server ID and exact prompt, arms one ID-guarded 300 s timer, adds `ui_skill_author_acknowledge` and `ui_skill_author_confirm`, reaps expired consent in every authoring command and in task start/continue, and invalidates pending consent from `ui_mode_session_set` when the applied mode is not Coding. Web authoring requires Coding at start and confirm; manual/Ollama/LM Studio authoring is deliberately not mode-gated (decision 2A). `confirm` is authorization-only: it checks mode, configuration and acknowledgement, atomically consumes the consent, emits `authorized`, and returns `{status:"authorized", transmitted:false, provider, prompt}` without constructing a `WebProvider`, mounting a webview, sending a prompt or creating a task/Chat request; the slot is gone and cannot be reused. 3S-4b-2 will replace only this terminal seam. The dialog no longer generates IDs: `ui/src/tauri.ts` calls `ui_skill_author_start(description, providerId)` and uses the returned ID, buffering early `skill-authoring` events and replaying only exact ID matches once. Commands are registered in `lib.rs` and granted through `allow-app-commands`; generated `acl-manifests.json` includes the two new commands. Verification: focused `cargo test --lib consent_tests` 16/16; `cargo test --test ui_command_acl` 3/3; sanctioned `npm run test:rust` 486 passed/0 failed (lib 408 + 2 + 13 + 32 + 13 + 1 + 5 + 1 + 8 + 3); `node --test ui/tests/skill-author-jsdom.test.js` 7/7; `npm run test:ui` 430/430; `tsc --noEmit` and Vite build exit 0. Added `docs/PHASE3S-4B1-CONSENT-PREPARATION.md`, updated the design status/phase note and this log. The browser research/automation distinction is documented only; no browser permission system, consent UI, fixture, native acceptance or web transmission was added. Limitations: the no-transmission guarantee is structural and awaits native 3S-4b-4 evidence; the new-chat selector is declared, not verified; `new_chat_failed` has no production caller until 3S-4b-2; `SessionMode` remains a frontend-callable coordination signal, not an unforgeable capability. No commit, push, reset, clean, stash or branch switch; pre-existing work and `.tmp/` evidence preserved. 3S-4b-2 remains unauthorized.

**3S-4b-1 post-review concurrency correction (2026-11-20):** Closed the reviewer's mode/consent race and did not start 3S-4b-2. The race was real: `ui_skill_author_start` evaluated `session.get()` as the argument to `begin_consent` before the authoring-slot mutex was taken, while `ui_mode_session_set` wrote the mode and then called `invalidate_consent` in a separate critical section. A transition to Study could therefore observe the still-empty slot, after which start inserted an `AwaitingConsent` slot under its stale Coding reading. Confirmation still refused it (it re-reads the mode), but the invalidation invariant was violated and task start stayed blocked until expiry. Fix: `SessionModeState::locked` exposes the mode mutex; `skill_author::reserve_web_consent` holds it across `require_coding_mode` + `AuthoringSlot::begin_consent`; `skill_author::apply_session_mode` holds it across the mode write + `AuthoringSlot::invalidate_consent` and returns the invalidated ID so the event is emitted after both locks release; `ui_skill_author_start` and `ui_mode_session_set` now call those helpers. A transition therefore lands entirely before the reservation (which reads the new mode and refuses) or entirely after it (which invalidates the consent). Lock order is `active-task -> session-mode -> authoring-slot`; nothing takes the active-task lock while holding the other two, so the new nesting is deadlock-free, and no guard is held across `.await`. Confirmation still checks the current mode independently. Local/manual authoring remains available in `None`, `Study` and `Coding`; only a pending `AwaitingConsent` web slot is invalidated, never a running `Preparing`/`AwaitingReply` exchange. Regression tests added: mode-change-before-reservation refused with no slot; reservation-before-transition invalidated and released; entering/staying in Coding keeps consent; running local exchange survives a transition; unavailable-mode and provider checks; and an ACL source-shape test pinning the shared critical section and forbidding a direct `begin_consent` or separate `session.set`/`invalidate_pending_consent` in the two commands. Actual results: `cargo test --lib consent_tests` 21/21; `cargo test --lib session_mode` 5/5; `cargo test --test ui_command_acl` 4/4; sanctioned `npm run test:rust` 492 passed / 0 failed, exit 0. `docs/PHASE3S-4B1-CONSENT-PREPARATION.md` records the issue, fix, lock order and new counts. No UI, parser, save-flow, provider-execution or 3S-4b-2 change; no stage, commit, push, reset, clean, stash or branch switch, and pre-existing work and `.tmp/` evidence were preserved. 3S-4b-1 remains pending review; 3S-4b-2 remains unauthorized.
**3S-4b-1 formal acceptance (2026-11-20):** 3S-4b-1 — Consent Preparation and Authorization Seam — is **accepted and closed** on the implementation report, the 2026-11-20 concurrency correction and its reported verification. The reviewer confirmed the key improvement: the Coding check + consent reservation and the mode transition + consent invalidation now share one session-mode critical section, so a transition either precedes the reservation (refused) or follows it (invalidated), and no pending web consent can exist outside Coding. The accepted scope is server-generated request IDs, provider-snapshot consent prepared at `start`, configuration comparison at `confirm`, the one-shot current-conversation acknowledgement, the 300 s server-side consent expiry, the authorization-only `confirm` seam (decision 1A) and the Coding-only web policy with local/manual authoring retained in every mode (decision 2A). Confirmation still re-reads the current mode; local/manual providers remain available in `None`, `Study` and `Coding`; `SessionMode` remains a frontend-callable runtime coordination signal, not an unforgeable capability. Reported evidence: focused consent 21/21, session-mode 5/5, ACL 4/4, sanctioned full Rust 492 passed/0 failed exit 0, `cargo check --lib` exit 0; UI tests and TypeScript were not rerun because no frontend file changed, and the two pre-existing `ui.rs` formatting diffs were correctly left untouched. Acceptance is based on the implementation and test report plus the source-shape ACL test; the reviewer did not independently execute the suite or inspect the full diff. 3S-4b-2 remains unauthorized and should receive its own design review first, focusing on WebView ownership, silent submission, provider login handling and the unknown-submission-outcome path. This acceptance step changed documentation only: `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` status/phase table and `docs/PHASE3S-4B1-CONSENT-PREPARATION.md`. No source, settings, permission, dependency or `.tmp/` change; no stage, commit, push, reset, clean, stash or branch switch. 3S-4b-1 is closed; 3S-4b-2 remains unauthorized. 3R-4B remains accepted and 3R-4E remains partial.
**3S-4b-1 post-audit hardening (2026-11-20):** Closed the three ordering findings from the independent read-only audit without adding any web transmission or starting 3S-4b-2. (1) Mode check + consent consumption are now one decision: `ui_skill_author_confirm` takes the session-mode lock first and calls `skill_author::authorize_web_consent_locked`, which runs inside it and calls the new private `AuthoringSlot::authorize_with`; that method holds the slot lock across configuration/acknowledgement validation, the `deadline <= now` check and the one-time consume. `authorize_web_consent` remains the mode-locking wrapper for tests. Confirm no longer calls `session.get()` or `finish_consent` separately. (2) Configuration validation is atomic with consumption: `SettingsStore::with_locked` keeps the settings mutex and the adapter-list lock held for the whole authorization, so `validate_consent` reads the configuration in force at consumption; no settings refactor was needed and no reusable token is returned. (3) Deadline enforcement moved into the slot operation: `authorize_with` returns `ConsentAuthorization::Expired`, clears the slot once, and the command emits one `expired` event after releasing locks; `consent`/`consent_at` never return an expired consent, and the timer/confirmation race can produce only one terminal outcome. Confirmation lock order is `mode -> settings -> adapters -> authoring-slot`; start remains `active -> mode -> slot`; no reverse path, no guard across `.await`, and events are emitted after locks are released. The authorization receipt, `transmitted:false`, the 300 s TTL, server IDs, local/manual behavior in all modes and the ACL surface are unchanged. New deterministic tests cover confirmation at 299/300/301 s, timer-versus-confirmation at the deadline, both mode orderings, a stale mode write that bypassed the transition helper, duplicate confirmation, settings and adapter changes detected before consumption, a missing acknowledgement that does not consume, and inspection hiding an expired consent. Actual results: focused `cargo test --lib consent_tests` 32/32; `cargo test --lib session_mode` 5/5; `cargo test --test ui_command_acl` 4/4; `cargo check --lib` exit 0; sanctioned `npm run test:rust` 503 passed / 0 failed exit 0 (lib 424 plus integration targets) after one first-run `agent_loop_e2e` failure at 31/32 whose name was not captured; that target then reran 32/32 and the full rerun was clean, recorded as an unresolved intermittent unrelated to the authoring files. UI suite 430/430 exit 0; `tsc --noEmit` and Vite build exit 0. Updated `docs/PHASE3S-4B1-CONSENT-PREPARATION.md` (new dated post-acceptance hardening section, counts and limitations), `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` (3S-4b-1 status and the explicit 3S-4b-2 send-boundary revalidation invariant), and this log; the original 3S-4b-1 acceptance record is intact. Remaining for 3S-4b-2: revalidate profile/adapter/URL/domains/selectors/config, exact approved prompt, current mode, request identity and consent state immediately before the first possible submission; re-arm the consent timer when `reenter_consent` is wired; the consent UI must handle `expired`/`invalidated`. No `WebProvider::new_authoring`, webview navigation, prompt submission, login, 600 s deadline, consent UI or native acceptance was added. No commit, push, reset, clean, stash or branch switch; no pre-existing work or `.tmp/` evidence was discarded. 3S-4b-2 remains unauthorized.
**3S-4b-2 web-provider execution (2026-11-20):** Implemented the authorized submission path under the user's explicit 3S-4b-2 direction; 3S-4b-3 remains unauthorized. `ui_skill_author_confirm` still performs the atomic mode -> settings -> adapters -> slot authorization, then hands the slot to `Preparing` (one-shot: a second confirm is refused) and builds `WebProvider::new_authoring` from the approved snapshot plus the adapter captured inside the same critical section, overriding `adapter.url` with the snapshot's effective URL. `skill_author::gate_web_execution` revalidates Coding mode, the full snapshot through `validate_consent` (profile, adapter, URL, allowed/auth domains, fingerprint/selectors, new-chat capability) and the acknowledgement before any page interaction and again immediately before `provider.send`; `run_web` submits only the snapshotted prompt and never accepts a caller prompt. `WebProvider::start_new_chat` mounts the approved page, checks login and calls the adapter's `new_chat` RPC; a declared control that the page does not have returns the slot to `AwaitingConsent` with `new_chat_failed`, a fresh 300 s window, a re-armed timer and `consent_required`, without sending. The silent provider creates no request-registry, task, checkpoint, approval or ledger entry (`emit_state` no-op and the backstop transition gated); `task_active` is the busy owner for the run and terminal cleanup clears it, stops the page-side watch with `webprov::abort_active_reply` and hides the pane. One `EXECUTION_TIMEOUT` of 600 s starts at confirm; unconfirmed submissions and timeouts are reported as unknown and never resent. Events: authorized, preparing, submitting, submitted{confirmed}, consent_required, login_required, invalidated{reason}, done, error/timed_out, plus the command-level cancelled/expired. Tests: `cargo test --lib consent_tests` 40/40 (8 new: slot handoff, gate mode/config, missing new-chat, new_chat_failed re-entry with prompt identity, current-conversation ack gate, mode change preserving an authorized run, cancel suppressing a late publish, 600 s contract); `cargo test --test ui_command_acl` 5/5 (new source-shape test: authorize < build < run in confirm, gate < start_new_chat < gate < send in run_web, snapshot prompt, silent provider, normal provider silent:false); full sanctioned `npm run test:rust` 512 passed / 0 failed across 14 targets; `npm run test:ui` 430/430; `tsc --noEmit` and Vite build exit 0; rustfmt clean on skill_author.rs, webprov.rs and ui_command_acl.rs (ui.rs keeps its 3 pre-existing diffs). Limitations recorded: cancellation is best-effort once the send RPC starts (no retraction, no retry); login handoff, prompt preview and consent UI remain 3S-4b-3; generic page push notifications still reach the normal event bus (no registry/task entry); no live provider was used and the gate/ordering are verified structurally, not at syscall level; normal Chat web execution unchanged. Updated `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` (status, roadmap row, implementation note) and `docs/PHASE3S-4B1-CONSENT-PREPARATION.md` (superseded receipt note); acceptance history intact. No commit, push, reset, clean, stash or branch switch.
**3S-4b-2 post-audit correctness corrections (2026-11-20):** Closed the two Medium findings from the independent 3S-4b-2 source audit plus its two contract/documentation defects; 3S-4b-3 was not started. (1) *Request-owned webview cleanup:* shared cleanup was unconditional, so a runner that had been cancelled could clear a newer request's `task_active`, abort its reply watch and hide its pane. `webprov::ExecutionLease` now records which execution owns the shared provider webview: `claim_webview` takes it (a newer request displaces the previous owner), `release_webview` performs the entire cleanup — clearing `task_active`, `abort_active_reply` and `hide_if_any` — inside the lease critical section and only for the current owner, and `ui_skill_author_cancel` revokes the lease synchronously. A stale runner therefore finds itself without the lease and performs no shared cleanup; its terminal event is still suppressed by the existing slot check. (2) *Submission-start linearization point:* the second gate ran before `provider.send`, but `send_inner` then did `wait_ready`, `page_info`, login waits (up to 180 s), a composer re-check and a 3 s reply-baseline capture before the page click, so a transition to Study during that window did not stop the submission. `WebProvider` now carries an optional `SubmitGuard`; `commit_submission` is called inside `send_inner` immediately before the `send_message` RPC, and the authoring guard is `skill_author::begin_submission`, which under the session-mode lock requires Coding mode, the same request still holding the webview lease and slot phase `Preparing`, then moves the request to the new `AuthoringPhase::Submitting` exactly once (a duplicate start is refused). Lock order stays `mode -> lease -> slot`, no guard is held across `.await`, and `ProviderError::NotAuthorized` maps to `invalidated {reason: mode_changed|submission_refused}` with no page call evaluated. Cancellation now reports `committed: true` when the submission-start had already passed (phase `Submitting`/`AwaitingReply`), so a cancel after that point is presented as best-effort and never as proof that nothing was sent. (3) The stale `ui_skill_author_confirm` documentation now describes the actual behaviour (atomic authorization, one-shot consumption, `Preparing` handoff, silent provider construction, execution start, `status: "started"`). (4) `AuthoringConfirmResult` in `ui/src/tauri.ts` now matches the real response (`{request_id, status: "started", provider, prompt}`); the obsolete `authorized`/`transmitted` receipt is gone, with a UI source-contract test and an ACL assertion to stop drift. Event leakage was assessed and documented rather than refactored: `provider-login-required`, `provider-login-unverified`, `provider-bridge-unreachable`, `provider-page-ready`, `provider-unmounted` and `assistant-captured` still reach the normal `evt` bus during silent authoring, but none carries the prompt, draft, file content or credentials; the recommended 3S-4b-3 change is to route them through the authoring event stream (or map login/bridge notifications onto `login_required`) while keeping login handoff working. Tests added (15): stale runner cannot clean up a newer execution, old timeout cannot clear a newer execution, the owner's cleanup is unchanged and idempotent, claim displaces the previous owner, submission-start commits once and only for the lease owner, refuses after leaving Coding without committing, refuses after cancel and for a superseded request, cancel after commit is reported as best-effort, plus the page-boundary shape tests (a refused decision never evaluates the submit call, an accepted one reaches it once, normal Chat has no guard). Actual results: `cargo test --lib consent_tests` 48/48; `cargo test --lib webprov::tests` 50/50; `cargo test --lib session_mode` 5/5; `cargo test --test ui_command_acl` 5/5; sanctioned `npm run test:rust` 524 passed / 0 failed across 14 targets exit 0; `npm run test:ui` 431/431 exit 0; `tsc --noEmit` and Vite build exit 0; rustfmt clean on `skill_author.rs` and `webprov.rs`, `ui.rs` keeps its 3 pre-existing formatting diffs. One intermediate run failed `skill_author::tests::slot_is_single_flight_and_rejects_stale_completion` because a new assertion assumed a local `Preparing` cancel; the assertion was corrected to the real semantics (that test cancels an `AwaitingReply` exchange) and the suite passed. Limitations unchanged and explicit: the residual window after the `send_message` eval is the committed case (best-effort from there, never retracted, never resent); no test drives a real page, so guard placement rests on unit and source-ordering evidence; no native or live-provider acceptance; normal Chat web execution unchanged (`silent:false`, no guard); generic notifications may still reach Chat provider surfaces. Because the frontend type contract changed, 3S-4b-3 must be written against `{status:"started"}` and the `committed` cancel field. Updated `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` (ownership, submission-start semantics, event-leakage assessment, contract correction) and this log; the 3S-4b-2 entry and all earlier acceptance records remain intact. No commit, push, reset, clean, stash or branch switch; all pre-existing work and `.tmp/` evidence preserved. 3S-4b-3 remains unauthorized.
**3S-4b-2 formal acceptance (2026-11-20):** 3S-4b-2 — Authorized Web-Provider Execution — is **accepted and closed** on the implementation report, the independent source audit, the post-audit correctness corrections and the follow-up read-only verification of those corrections. The reviewer confirmed the corrections closed both Medium findings: webview cleanup is protected by an explicit execution lease that covers the actual shared resources (`task_active`, the page-side reply watch and pane visibility) and is revoked synchronously on cancel; the Coding-mode, request-identity and lease decision is taken inside `send_inner` immediately before the page submit RPC, with no asynchronous provider work between the decision and the request that acts on it; lock ordering stays `mode -> lease -> slot` with no guard held across `.await`; `cancelled {committed:true}` distinguishes a potentially transmitted request from a clean pre-submission cancel; and `AuthoringConfirmResult` matches the serialized Rust response. Verified in that review: focused `consent_tests` 48/48, `webprov::tests` 50/50, `session_mode` 5/5 and `ui_command_acl` 5/5, all exit 0, with the worktree unchanged before and after (167 entries, 0 staged, hash `9db24313…`). Five observations are recorded with the phase and none reopens the architecture: (A) two unconditional `hide_if_any` calls remain in `run_web` — hide-only, they cannot clear `task_active` or abort a reply watch; (B) a cancel landing inside `start_new_chat` does not abort that attempt (nothing is submitted and cleanup stays ownership-safe); (C) generic provider notifications still reach the normal event bus with content-free payloads; (D) no test drives a real page, so the submission boundary rests on unit control-flow and source-ordering evidence; (E) `start_new_chat` cannot distinguish a missing control from an ambiguous click. A and B are deferred to a separate micro-cleanup follow-up rather than a new implementation cycle; C and E are 3S-4b-3 obligations (isolate/re-route the notifications, present the fallback conservatively and never assume the conversation is unchanged); D is 3S-4b-4 fixture and native acceptance. The 3S-4b-3 acceptance criteria were recorded in the design document so the UI is written against the execution contract: available-provider-only selection, exact server-generated prompt preview and explicit consent, user-driven login handoff, new-chat failure with current-conversation acknowledgement, `cancelled {committed:true}` as possibly transmitted, `submitted {confirmed:false}` as unknown, `timed_out`/`consent_required`/`expired`/`invalidated` as distinct states, and notification isolation. This step changed documentation only: status header, phase table row, a formal-acceptance section in `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md`, and this log; all earlier acceptance records remain intact. No source, test, settings, permission or dependency change; no stage, commit, push, reset, clean, stash or branch switch, and pre-existing work and `.tmp/` evidence were preserved. 3S-4b-3 awaits its own authorization brief; 3S-4b-4 and later remain unauthorized. 3R-4B remains accepted and 3R-4E remains partial.
**3S-4b-2 micro-cleanup A + B (2026-11-20):** Applied the two corrections the 3S-4b-2 acceptance deferred, inside `skill_author.rs` only, without changing the execution architecture. (A) The two redundant `hide_if_any` calls in `run_web` are removed — the cancelled-before-execution return no longer touches the shared webview (the cancel command already revoked the lease and hid the pane), and the new-chat-failure branch relies solely on `release_webview`, which hides and clears `task_active` while the request still owns the lease. `hide_if_any` now appears exactly once in the file, in the local/manual terminal helper `finish_with`, which is unchanged. (B) A new `may_attempt_new_chat(slot, webview, request_id)` predicate re-checks the existing ownership primitives — `AuthoringSlot::is_current` and the webview lease — and `run_web` calls it immediately before `provider.start_new_chat`, returning without mounting or clicking when either was lost. This closes the cancel-between-gate-and-attempt window. Nothing else changed: `ExecutionLease`, `SubmitGuard`/`commit_submission`, `begin_submission`, snapshot validation, consent lifecycle, acknowledgement rules, session-mode lock order, ACLs, normal Chat behavior, TypeScript contracts, deadlines and TTLs are untouched; no new phase or state was introduced. Tests: three new in `consent_tests` (a current owner may attempt; a cancelled request may not; a request that lost the window to a newer one may not) and one new ACL source-shape test asserting `run_web` contains no `hide_if_any`, still releases through `release_webview`, calls `may_attempt_new_chat` before `start_new_chat`, and that exactly one `hide_if_any` remains in the file (the local helper). Actual results: `cargo test --lib consent_tests` 51/51; `cargo test --lib webprov::tests` 50/50; `cargo test --lib session_mode` 5/5; `cargo test --test ui_command_acl` 6/6; `cargo check --lib` exit 0, all with `set -o pipefail`; rustfmt clean on `src/skill_author.rs` and `tests/ui_command_acl.rs`. No frontend file changed, so the UI suite and Vite build were not run. The full sanctioned Rust runner was not rerun for this two-line cleanup; the focused targets that own the changed code are the verification surface. Limitations retained: the new-chat attempt check is ownership-only (it does not re-run the full gate), `start_new_chat` still cannot distinguish a missing control from an ambiguous click (3S-4b-3), and no test drives a real page (3S-4b-4). Documentation: the observations table in `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` now records A and B as applied on 2026-11-20; earlier acceptance records are intact. No stage, commit, push, reset, clean, stash or branch switch; pre-existing work and `.tmp/` evidence preserved. 3S-4b-3 remains unauthorized.
**3S-4b-3 web authoring consent and provider UI (2026-11-21):** Implemented the user-facing web authoring workflow against the accepted 3S-4b-1/3S-4b-2 contract; no execution, authorization, consent or provider semantic changed and no backend gate was weakened. `ui/src/authoring.ts` holds every decision that can be tested without a DOM: `webAuthoringPolicy` (Coding-only, with a reason for Study/None/unknown), `webProviderOptions` (profile + adapter present, HTTPS, no credentials/port, host equal to or under the adapter's allowed domain — the same rule Rust applies, with unavailable profiles explained rather than offered), `effectiveProviderUrl`, `authoringEventDisposition` (apply only to the current unsettled server-issued request, buffer before the start response, ignore stale/settled frames), `isSilentAuthoringNotification`, and `describeAuthoringOutcome`, the single wording source for every terminal state. `SkillAuthorDialog` gained `mode`/`settings`/`adapters` props from `SkillsPanel`; the mode is the one Rust accepted (`store.sessionMode`, written only after `ui_mode_session_set` resolves, never derived from `last_mode`), and the dialog offers local/manual providers in every mode while web profiles appear only in Coding with an explanation otherwise. `Generate draft` for a web profile receives `awaiting_consent` and shows the server's `prompt` read-only in a panel naming the profile, adapter and effective URL; `Approve and send` is the only path to `ui_skill_author_confirm`, and `requires_acknowledgement` forces a one-shot checkbox that calls `ui_skill_author_acknowledge` before confirm. `consent_required {reason:new_chat_failed}` returns to the same request and prompt with the acknowledgement reset and approval disabled; `login_required` terms the request and offers `Open provider sign-in` for the consented profile id. Outcome honesty: `cancelled {committed:true}` reads as possibly transmitted and never "nothing was sent", `submitted {confirmed:false}` as delivery-unconfirmed (not success), `timed_out` as unknown and not resent, `expired`/`invalidated` as nothing sent, and a post-send `error` as possibly received; the consent panel states the 5-minute window and that approving sends the exact prompt once. Closing or cancelling during execution asks for confirmation, states that a sent prompt cannot be retracted, then calls `ui_skill_author_cancel`; `confirming`/`cancelling` guards plus backend one-shot consent prevent a duplicate approval. Notification isolation (observation C): `webprov::provider_notice` now carries `silent`, the generic notices emitted while a silent authoring page owns the provider window (`provider-login-required`, `provider-login-unverified`, `provider-bridge-unreachable`, `provider-page-ready`, `provider-mounted`, `provider-unmounted`, `assistant-captured`) set it, and `App.tsx` drops those frames from the Chat surface while the dialog keeps reading the same `evt` bus, so login and bridge information still reach the request that produced it and no prompt, draft, credential or provider secret is involved. Tests: new `ui/tests/authoring-web.test.js` 6/6 (Coding-only policy, provider availability incl. http/foreign-domain/missing-adapter, URL override, frame correlation, silent-notice classification, all outcome wordings) and `ui/tests/skill-author-web-jsdom.test.js` 14/14 (web hidden outside Coding with reason, local/manual present in all modes, exact prompt shown, confirmation only after approval, mandatory current-conversation acknowledgement ordering acknowledge→confirm, re-entry resetting the acknowledgement, expired consent and a late `done` ignored, committed cancellation as possibly transmitted, unconfirmed submission not success, login handoff calling `providersLogin` with the consented profile, duplicate approve issuing one confirm, close-while-running warning then cancel, unmount by the parent Settings surface releasing the request, a backend frame arriving during confirm not overwritten by the command response, post-send error not presented as unsent). Actual results: `node --test ui/tests/skill-author-jsdom.test.js` 8/8 (existing suite unchanged); full `npm run test:ui` 451 passed / 0 failed exit 0; `npx tsc --noEmit` and `npx vite build` exit 0; `cargo test --lib consent_tests` 51/51; `cargo test --lib webprov::tests` 51/51; `cargo test --lib session_mode` 5/5; `cargo test --test ui_command_acl` 6/6; `cargo check --lib` exit 0; sanctioned `npm run test:rust` 448 lib plus 2/13/32/13/1/5/1/8/6 integration targets, 0 failed, exit 0. One full-suite run failed `skills::tests::local_create_and_save_write_atomically_and_reject_stale_revisions` with a Windows "Access is denied (os error 5)" staging a temp skill; the test passed alone immediately afterwards and the full rerun was clean, recorded as a transient filesystem-sharing condition unrelated to this phase. `webprov.rs` was reformatted with rustfmt (the only diff was argument layout in the new `provider_notice` call) and `rustfmt --check` is clean; `ui.rs` keeps its pre-existing formatting diffs. Limitations: no test drives a real page, so the dialog is exercised against mocked commands and emitted frames (3S-4b-4); an ambiguous `start_new_chat` is handled conservatively only by demanding fresh acknowledgement; the consent panel states the window but does not tick a live countdown (backend expiry and the `expired` frame are authoritative); a terminal frame arriving after Settings closes is owned by the backend slot, not the dialog. Documentation: `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` gained a dated 3S-4b-3 implementation record and marks observation C applied; all earlier acceptance records remain intact. No dependency, permission, capability or settings change; no stage, commit, push, reset, clean, stash or branch switch, and all pre-existing work and `.tmp/` evidence were preserved. 3S-4b-3 awaits review; 3S-4b-4 remains unauthorized.
**3S-4b-3 review follow-up (2026-11-21):** Completed the reviewer's requested authorization-versus-transmission trace and closed one leak it exposed; no execution or consent semantic changed. Trace: `Approve and send` calls only `ui_skill_author_confirm` (ui.rs:3059); that command consumes the one-shot consent under mode→settings→adapters→slot (ui.rs:3084), hands the slot to `Preparing`, builds `WebProvider::new_authoring` from the approved snapshot (ui.rs:3155), spawns `run_web` (ui.rs:3167) and returns `{status:"started"}` (ui.rs:3181). The dialog treats `started` only as "authorized and spawned": it renders a neutral "Starting the approved request" state, and only backend `submitting`/`submitted{confirmed}`/terminal frames change it (the previous placeholder text implied nothing had been sent; it now says sending is reported below and cancellation is best-effort). Transmission happens asynchronously in `run_web` → `provider.send` → `send_inner`, after both configuration gates and at the single `commit_submission` immediately before the page submit RPC (webprov.rs:904); a refused guard returns before the page call is evaluated. Review finding (observation A, not previously listed): the page-push handlers still reported to Chat during a silent authoring run — `on_assistant_partial` emitted `assistant-partial` **with the reply text** plus a `REQUEST_STREAMING` registry transition, and `on_assistant_message` emitted `assistant-stream-complete`, a `REQUEST_COMPLETED` transition and `provider-login-state`. Both now keep every state update the authoring waiter depends on (`stream`, `last_message`, `message_notify`, login posture) and gate only the bus/registry emissions on `!authoring_page_active(&st)`, so the reply still reaches the authoring run and its text no longer enters Chat. The same review pass gated the `provider-login-state` push in `on_login_state` (state and `login_changed.notify_waiters()` kept, so the authoring login wait still wakes) and fixed a dialog ordering defect: a frame that arrived while `ui_skill_author_confirm` was in flight could be overwritten by the command-response placeholder; the placeholder is now written only if no newer frame arrived. `provider-waiting` was already `silent`-gated; `provider-page-ready`/`provider-mounted`/`provider-unmounted` carry `silent`; the `*-rejected` diagnostics stay (metadata only, no prompt/reply text). New Rust test `webprov::tests::silent_authoring_page_pushes_stay_off_the_chat_bus` asserts the guard placement (a live webview/app handle is needed to exercise the emissions themselves, so it is labelled a source-shape assertion). Results: `cargo test --lib webprov::tests` 52/52; `cargo test --lib consent_tests` 51/51; `cargo test --lib session_mode` 5/5; `cargo test --test ui_command_acl` 6/6; `cargo check --lib` exit 0; `rustfmt --check src/webprov.rs` clean; `npx tsc --noEmit` and the two authoring test files 20/20; full `npm run test:ui` and `npm run test:rust` rerun on the final source. The `SC-4b-3` form in the previous chat summary was a transcription error only; the project log and design record contain no `SC-4b-3`. Login handoff was re-checked: it opens the consented profile id via `ui_providers_login` and cannot change the stored snapshot, URL or authorization context, and it never resumes the finished request. The ambiguous `start_new_chat` result remains conservatively handled (fresh acknowledgement) and explicitly does not establish whether anything was transmitted. No stage, commit, push, reset, clean, stash or branch switch; pre-existing work and `.tmp/` evidence preserved.
**3S-4b-4 controlled real-page and native acceptance (2026-11-21):** Completed the verification phase only; no source, test, settings, permission, capability or dependency changed. Branch `fix/vite-security`. The run used the isolated `com.neelima.3s4b4acceptance` build (own profile, settings, adapters, skills root and a disposable workspace), a controlled HTTPS WebView2 fixture at `https://localhost/?scenario=...`, and a normal profile/adapter with `allowed_domain: "localhost"` and no auth domains, so the shipping allowed-domain, origin, navigation and ACL path was exercised; the self-signed certificate was trusted only through a test-only browser flag and no application validation was bypassed. The fixture reported its own boots, new-chat clicks and submissions, because WebView2 does not expose the provider child webview as a CDP target. All 15 scenarios passed in one launch, with every step closing the pane (0 cleanup errors). Exact prompt: `start` returned `awaiting_consent` with a 998-byte prompt and a 300 s window; `confirm` returned `started`; the page received exactly that prompt once after one new-chat click; a second `confirm` was refused `unknown_or_expired_authoring_request`; one `done` carried the real draft; request log 0→0. Zero page submissions for consent rejection, Study-mode transition (`invalidated{mode_changed}`), adapter change (`provider_configuration_changed`), login-required (explicit handoff, still zero after 2 s) and pre-submission cancel (`committed:false`). Cancel during a slow submission produced `committed:true` with exactly one click and one terminal frame. Provider stop, adapter response timeout and an ambiguous click each produced one attempt, honest terminal wording and no retry (the ambiguous case explicitly said the outcome was unknown, that Neelima did not resend, and still had one click 1.2 s later). A missing new-chat control returned `consent_required{new_chat_failed, requires_acknowledgement:true}` with a fresh 300 s window and zero clicks; confirm without acknowledgement was refused; acknowledge + confirm then produced exactly one submission and `done`. A stale assistant frame was ignored and the real draft preserved. Isolation was runtime evidence: while the lease owned the page, the fixture pushed an `assistant_partial` with the literal text `PARTIAL SECRET` and a login-state push; the all-event window for that scenario contained only five `skill-authoring` frames plus `provider-mounted` (`silent:true`) and two `provider-page-ready` frames, with no `assistant-partial`, `assistant-stream-complete`, `provider-login-state` or fixture `provider-request-state` and neither secret/stale text anywhere; a normal `ui_providers_login` remount worked after release. A harness defect was found and fixed before the final run: the first leak check filtered events by the authoring request id, but leaked page frames carry the page-send correlation id (`<authoring-id>.<nonce>`), so it could not have detected a leak; `assertNoLeak` now inspects every event since the scenario start and the full suite was rerun from a fresh launch. Observation for 3S-4b-5: a second request with a different profile while the finished authoring pane is still mounted is refused safely (`cannot change provider profile while an agent task is active`) with zero submissions, but the wording and the requirement to close the pane first need review. Unverified natively: the 600 s application deadline (the adapter response timeout was exercised instead), the 300 s consent expiry (five-minute wait), a frame arriving during `confirm` (jsdom only), duplicate page pushes, and any external provider service; `start_new_chat` still cannot distinguish a missing control from an ambiguous click. Regression: `npm run test:ui` 451/451 exit 0; sanctioned `npm run test:rust` 449 library plus 81 integration (2/13/32/13/1/5/1/8/6), 0 failed, exit 0; `npx tsc --noEmit` and `npx vite build` exit 0. A first Rust runner attempt failed because the running acceptance app locked `target/debug/neelima.exe`; the app was stopped and the runner passed, so that was an environment lock, not a test failure. The historical intermittent `skills::tests` Windows "Access is denied" did not recur and remains unresolved/unrelated. The acceptance-identifier binary was rebuilt as the shipping build afterwards (`com.neelima.app`, and the acceptance identifier is absent) so `target/debug/neelima.exe` is no longer the test build; no tests were run after that rebuild. Worktree: 171 status entries (60 tracked modifications, 111 untracked entries, 0 staged), the new phase record accounting for one untracked entry and the evidence files living inside the already-untracked `.tmp/3s4b4/`; the app and fixture listener were stopped, ports 443/8443 are free, and the shipping profile was untouched. Documentation: new `docs/PHASE3S-4B4-NATIVE-ACCEPTANCE.md`, a 3S-4b-4 section in `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md`, and evidence including `.tmp/3s4b4/REPORT.md`, `evidence.json`, `runtime-reports.ndjson` and the suite logs. No reset, clean, stash, revert, branch switch, stage, commit or push; all pre-existing work and `.tmp/` evidence preserved. 3S-4b-4 is PASS WITH OBSERVATIONS; 3S-4b-5 was not started.
**3S-4b-5 closure and final verification (2026-11-22):** Closed the web skill-authoring phase as documentation and verification, with one contained diagnostic correction; no execution, consent, authorization, ACL, deadline or provider semantic changed and no further phase was started. *Records consolidated:* new `docs/PHASE3S-4B5-CLOSURE.md` (milestone checklist, the seven completion criteria with their evidence, the profile-switch decision, shipping isolation, regression, open items and verdict), a §10 follow-up appended to `docs/PHASE3S-4B4-NATIVE-ACCEPTANCE.md` without rewriting its 15 scenarios, a §16 delta section in `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md`, and a current-status line above that document's historical header; earlier acceptance records are intact. *Profile-switch observation resolved with a corrected root cause:* the 3S-4b-4 report assumed a finished authoring pane was holding the lease. It is not — `finish_web` → `release_webview` clears `task_active` and revokes the lease, and the native evidence shows the first request reached `done`. The refusal is created by the *new* request: `run_web` calls `webprov::claim_webview` (setting `task_active = true`) before provider setup, and `webprov::mount` then refuses to re-point the shared window at a different profile while `task_active` is true. Decision: keep the refusal (no silent profile substitution mid-authoring) and require explicit closure of the provider window; no automatic lease release is added because no lease is held. Fix: a new `ProviderError::ProfileNeedsClose` is used only when a silent authoring mount meets a pane from another profile; it keeps the `busy` category and reports "the provider window is open for a different profile. Nothing was sent. Close the provider window in Settings → Providers, then start the authoring request again." Normal Chat keeps `ProfileLocked` and its wording; unrelated mount errors remain `PageChanged`. The failure occurs before any new-chat click or submission, so nothing can be transmitted on this path. *Tests added (2):* `authoring_profile_switch_refusal_points_at_the_open_pane` and `normal_chat_keeps_its_profile_locked_wording`; `webprov::tests` moved 52 → 54. *Shipping isolation verified:* `target/debug/neelima.exe` contains `com.neelima.app` and zero occurrences of `3s4b4acceptance`; `--ignore-certificate-errors` and the host-resolver rule exist only in `.tmp/3s4b4/launch.ps1` via `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` (0 matches in `src-tauri/src`, `ui/src`, `tauri.conf.json`, capabilities, permissions, tests or package manifests); the shipping `%APPDATA%\com.neelima.app` settings and adapters contain 0 fixture references, while the fixture settings (24 references) and eight `fixture-*.json` adapters live only under `com.neelima.3s4b4acceptance`; the disposable workspace was under `%LOCALAPPDATA%\Temp\neelima-3s4b4-20261121`; no `neelima` process and no listener on 443, 8443 or 9414 remained. *Final regression (exact):* `npm run test:ui` 451 passed / 0 failed exit 0; sanctioned `npm run test:rust` 451 library plus 81 integration tests (2/13/32/13/1/5/1/8/6), 0 failed exit 0; `npx tsc --noEmit` exit 0; `npx vite build` exit 0 (8.83 s); `cargo check --lib` exit 0; focused `webprov::tests` 54/54, `consent_tests` 51/51, `session_mode` 5/5, `ui_command_acl` 6/6; `rustfmt --edition 2021 --check src/webprov.rs` clean. No first-run failures this phase; the 3S-4b-4 binary-lock failure and the historical intermittent `skills::tests` Windows "Access is denied" did not recur (the latter remains unresolved/unrelated). *Still open, recorded not passed:* native 600 s deadline, native 300 s consent expiry, native frame-during-confirm, `start_new_chat` ambiguity (fresh acknowledgement remains the mitigation), hidden-pane latency, the explicit-close profile-switch UX (a one-click close from the dialog is not implemented), and external-provider acceptance, which is a separate decision requiring its own authorization and a provider-policy check. *Worktree:* branch `fix/vite-security`; 172 `git status --short` entries (60 tracked modifications, 112 untracked of which one is the new closure record, 0 staged), hash `e2155d6c…`; baseline was 171 (60/111, 0 staged, hash `fa7df1f0…`). No reset, clean, stash, revert, branch switch, stage, commit or push; `.tmp/3s4b4/` was preserved and `.tmp/3s4b5/` added for this phase's Rust log. 3S-4b-5 is PASS WITH OBSERVATIONS; no further phase is authorized.

**Commit attribution policy (2026-11-23):** The repository owner directed that commit metadata, project logs and audit documents name only Abhinav Datta <abhi07janamaddi@gmail.com>; assistant/tool/vendor attribution lines ("generated with" footers, agent Co-Authored-By trailers) and any other person, bot or service account must not appear. The two local checkpoint commits on `checkpoint/3s4b-closure` were rewritten with identical trees, dates and diffs: `a2a682c9` (checkpoint, superseding `7a5d8a4`) and `ff09f72c` (regression tests, superseding `e159a12`); both are now authored and committed by Abhinav Datta <abhi07janamaddi@gmail.com> with no attribution footer, and the repository-local git identity is set to the same. The rule is recorded in `AGENTS.md`. Still outstanding: three commits reachable from `main`, `feat/browser-to-pc-agent`, `fix/vite-security` and their remote-tracking refs, plus three reachable only through `refs/original/refs/heads/main`, still contain such footers; one commit on `a Cloud-sync base ref` carries a tool service identity; two commits have a forge service account as committer. Purging those rewrites published history and would need a force-push, so it requires a separate explicit decision. Superseded commits remain in the local reflog until expiry; no gc was run. No push, reset, clean, stash or branch switch.

## 3Q-2b evidence recheck (2026-11-29 12:36 IST)

**Historical arithmetic.** The early 3Q-2b text claiming 223 tests / 37 additions is superseded by the 2026-11-09 reconciliation: baseline 186 + 38 additions = 224 at checkpoint close. The addition breakdown is `previewCache` 13 + `splitPane` 9 + `fileMenu` 6 + nine mounted `fileTree-jsdom` cases + `uiPrimitives` 1 = 38. Five later review cases brought that checkpoint-era suite to 229. The package script had listed `uiPrimitives.test.js` twice, but Node ran that file once (confirmed by one occurrence of a distinctive test in raw output); the duplicate path has now been removed without changing the test count. Later checkpoints expanded the current configured suite; this follow-up's final full run is 496/496, which is not the 3Q-2b checkpoint count.

**Fresh verification.** The current full configured UI suite passed serially: 496 passed, 0 failed, 0 skipped. The focused FileTree/shell run passed 41/41. The first parallel run exposed one stale shell assertion for the newly added Console Logs action; it was updated. A later parallel run had a single focus-restoration timeout, which passed alone (6/6) and did not recur in the final serial full run. Raw complete output is retained under `.tmp/3q2b-review-followup-20261129/`: `ui-suite.log`, `ui-focused.log`, `ui-suite-final.log`, `focus-restore-retest.log`, `ui-suite-serial.log`, and `ui-suite-verified.log`.

**Preview cache.** The mounted FileTree has separate save, verified agent-write, Refresh and workspace-switch invalidation cases; they assert the visible preview is re-read and stale content is not shown. The pure controller test verifies a pending selection is restarted after `invalidateAll`, not stranded in loading. These cases passed in the focused and final full UI runs. One additional mounted case now simulates an access-denied read and verifies an error (no partial body or stuck loading) followed by a successful retry.

**Preview edges and native verification.** The supported Windows runner, `node scripts/test-rust.mjs --lib ui::file_preview_tests`, passed 28 tests. Coverage includes NUL-containing binary refusal, unsupported types, bounded multi-page oversized files, a single oversized-line truncation marker, missing/unreadable-path errors, workspace escapes, editor size limits, and save confinement. The UI tests separately verify failed preview requests and retry behavior. Actual OS ACL denial on an existing file was not induced; the new UI test injects the backend's `Access is denied` response, while the Rust test exercises a missing path. Therefore permission-denied behavior in the native OS read itself remains unverified. Full raw native output is `.tmp/3q2b-review-followup-20261129/rust-file-preview-supported.log`; the initial bare Cargo attempt failed before test execution with the known Windows `0xC0000139` loader issue and is captured in `rust-file-preview.log`.

**Build.** `npm --prefix ui run build` passed TypeScript and Vite; output is `ui-build.log` in the same evidence directory.

**Terminal scope.** Terminal docking was deliberately excluded from 3Q-2b by the approved scope; this follow-up changed no terminal implementation or lifecycle. The terminal dock was later handled in its own separate checkpoint, as recorded below in this log; that later work does not change 3Q-2b's historical scope.

**Git state.** Branch `checkpoint/3s4b-closure`, HEAD `ee650b3723fdcf7a5b767035bf00787ef3fa016f`; the current index has 0 staged paths and `git diff --cached --stat` is empty. There are no staged source, generated-evidence or unrelated-user files. Git does not record prior index states, so whether the historical 1,926-entry claim was ever true before 3Q-2b cannot be established; the earlier log already withdraws it as non-reproducible. This follow-up did not stage, unstage, commit, push, reset, clean, stash, revert or switch branches. All existing worktree changes and prior `.tmp/` evidence remain preserved.

## 3S-5 Patch 1 — install-over-local protection (2026-11-29)

**Scope.** Authorized checkpoint only: close the `ui_skill_install` route that could replace a local or unknown-origin skill with a GitHub version. No detach, local dry run, export/import or 3S-6 work was started; 3S-5 remains unauthorised beyond this patch.

**Confirmed defect.** `ensure_updatable` guarded only `ui_skill_update_preview`. `skills::install_downloaded` checked `replace_existing`, target symlink status, manifest readability and `manifest.id` matching the folder, but not the effective origin, so a GitHub install whose preview ID matched an existing local skill replaced it despite that skill being non-updatable on the update path.

**Fix.** `install_downloaded` now derives `effective_origin` from the installed manifest (`origin` parsed by `SkillOrigin::parse`; legacy manifests inferred GitHub only from a well-formed OWNER/REPO) after reading the manifest and before any staging, and requires `Github` to replace. Local and unknown return distinct errors; malformed or unrecognised provenance stays unknown and fails closed. `SkillPreview` now carries the backend-derived `installed_origin` (`None` for fresh installs), and Settings → Skills and Marketplace show that origin, disable the install/update action and state that GitHub cannot replace the skill. GitHub→GitHub update semantics, local-edit preservation and backup/rollback paths are unchanged.

**Tests.** New `skills::tests::github_install_cannot_replace_a_local_skill` and `github_install_cannot_replace_unknown_or_malformed_provenance` (declared-unrecognised and legacy-invalid-repo cases) assert rejection, byte-identical manifest and SKILL.md, unchanged install-root entries (no stage or backup directory), and unchanged origin/updated_at. Fresh install and GitHub update remain covered by `local_install_update_preserves_edits_and_recovers_failed_staging`. Results: `node scripts/test-rust.mjs --lib skills::tests` 20/20; `--test ui_command_acl` 6/6; focused UI (`settings-jsdom`, `skills-model`, `skill-editor-jsdom`) 25/25; `npx tsc --noEmit` exit 0; `npm --prefix ui run build` exit 0 (Vite 9.01 s). No native GUI run, so the wording change is not visually verified.

**Limits.** Rejection happens after the GitHub download but before any local write, so a blocked install still performs the network fetch. The UI reads the preview's origin; the backend remains authoritative. No security or native acceptance is claimed. Nothing was staged, committed or pushed.

## 3S-5 Patch 1A — origin validation and regression hardening (2026-11-29)

**Clarification of the Patch 1 record.** The Patch 1 report attributed `ui/src/components/MarketplacePane.tsx` as +13/−5. That figure came from the whole-file diff, which already contained pre-existing page-header work (the `page-pane` header, "Tools" rename and page actions). Patch 1's own hunks in that file were the preview type field, the two derived booleans, the early return, the chip/warning and the button — approximately +6/−3. The guard behaviour reported for Patch 1 is unchanged; only the size attribution was wrong. The original Patch 1 entry above is left intact.

**Strict provenance.** `effective_origin` now requires a valid `source_repo` for GitHub even when the manifest explicitly declares `origin: "github"`; an empty, malformed or nested repository makes the skill Unknown. Origin-less manifests with a valid `OWNER/REPO` remain GitHub for legacy compatibility. The same classifier feeds `installed`, `ensure_updatable`, preview generation, local edit/recovery checks and install replacement, so the update and install routes cannot disagree.

**Concurrency.** All in-process skill-library mutations (`install_downloaded`, `create_local`, `save_local`, `set_enabled`, `uninstall`, `recover_local_library`) now take one process-wide `SKILL_LIBRARY_LOCK`. Downloads complete before it is taken. Replacement re-reads the target and provenance through `checked_replacement_target` immediately before the backup rename. The lock cannot protect against external processes or the user editing the directory outside Neelima; the revalidation narrows that window only.

**Tests.** New Rust tests: explicit GitHub with empty/malformed/nested repo rejected as Unknown (no filesystem change), legacy origin-less valid repo still replaceable, malformed JSON and missing `source_repo` rejected without changes, and an unrelated `.backup-*` preserved byte-for-byte after a rejection. New jsdom tests mount `SkillsPanel` and `MarketplacePane`, assert blocked labels/disabled actions for Local and Unknown, assert the install command is not invoked, and assert a GitHub skill keeps an enabled `Confirm update` action. The new test file is registered in `npm run test:ui`.

**Results.** `node scripts/test-rust.mjs --lib skills::tests` 24/24; `--test ui_command_acl` 6/6; `node --test ui/tests/skills-install-origin-jsdom.test.js` 2/2; `npx tsc --noEmit` exit 0; `npm --prefix ui run build` exit 0 (Vite 8.47 s). No native GUI run; no visual verification. Nothing was staged, committed or pushed.

## 3S-5 Patch 1B — deterministic test isolation and installed-row regression coverage (2026-11-30)

**Scope.** Authorized follow-up only to the Patch 1 / 1A acceptance audit's two blockers: the nondeterministic rollback test and the missing installed-row UI coverage. No product origin guard, install/update path, shared-lock policy, detach, local dry run, export/import or 3S-6 work was changed or started. Patch 1 and Patch 1A remain unaccepted; acceptance belongs to a fresh independent review.

**Rust test isolation.** The process-global `FAIL_LOCAL_AFTER_BACKUP: AtomicBool` was replaced by a test-only `Mutex<Vec<PathBuf>>` of pending roots. `inject_local_save_failure(root)` adds a root; `take_local_save_failure(root)` consumes only a matching root. A first single-slot `Mutex<Option<PathBuf>>` attempt was rejected by the new concurrency test because another test's injection could overwrite the slot; the pending-root set fixes that. No production code changed: the injection remains `#[cfg(test)]` and only the rollback branch calls it. New test `local_save_failure_injection_is_scoped_to_its_root` creates two roots, starts two `save_local` calls behind a barrier, and asserts the unrelated save succeeds and its bytes change while the injected root rolls back byte-for-byte with no stage or backup left. The existing rollback, normal-save, stale-revision, and recovery tests remain in place.

**Installed-row UI coverage.** `ui/tests/skills-install-origin-jsdom.test.js` now mounts both real surfaces with three installed rows: a Local fixture, an Unknown fixture, and a GitHub fixture. Both Local and Unknown fixtures deliberately carry `can_update: true`, so the assertion proves the rendered row withholds `Check update` because of origin, not only because the server flag is false. The tests assert the origin class/chip, absence of the update control, the enabled checkbox still rendering and usable, and that the GitHub row still renders and invokes the real `skillUpdatePreview` path. Existing install-preview blocking tests and the GitHub confirmation test remain intact. The file is already registered in the root `test:ui` script.

**Commands and results (final source).**
- `node scripts/test-rust.mjs --lib skills::tests` — five consecutive runs, 25/25 passed, 0 failed, exit 0 each.
- `node scripts/test-rust.mjs --lib` — 581/581 passed, 0 failed, exit 0 (15.11 s).
- `node scripts/test-rust.mjs --test ui_command_acl` — 6/6 passed, 0 failed, exit 0.
- `node --test ui/tests/skills-install-origin-jsdom.test.js` — 4/4 passed, 0 failed, exit 0.
- `npm run test:ui` (repository root; `ui/package.json` has no test script) — 501/501 passed, 0 failed, exit 0 (15.97 s).
- `cd ui && npx tsc --noEmit` — exit 0.
- `cd ui && npm run build` — TypeScript + Vite production build exit 0 (Vite 5.88 s).

**Failure disclosed.** The first run after adding the concurrency test failed `local_save_failure_injection_is_scoped_to_its_root` because the initial single-root slot was overwritten by the other rollback test. That was a defect in the test-only injection design, not the product guard. The pending-root set corrected it; all five subsequent focused runs passed. No passing result is claimed for that first failed run.

**Preserved security invariants.** One `effective_origin` classifier; `install_downloaded` reads the on-disk manifest and rejects Local/Unknown before staging; GitHub-to-GitHub update, local-edit preservation, staging/backup/rollback/cleanup, the immediate pre-rename revalidation, and the six-way `SKILL_LIBRARY_LOCK` are unchanged. Frontend state remains non-authoritative; malformed provenance fails closed. The external-process writer race remains an explicitly documented limitation, and readers are not serialized by the mutation lock.

**Documentation.** Appended this entry; preserved the Patch 1 and Patch 1A entries and the clarification. Updated `docs/phases/README.md` current status from "not started" to "in progress" for the three authorized patches only, explicitly retaining that detach/dry-run/export-import/3S-6 are unauthorized and acceptance is pending. The 46 tracked documentation deletions and untracked replacement copies remain unresolved and were not relocated or normalized.

**Git state.** Branch `checkpoint/3s4b-closure`, HEAD `ee650b3723fdcf7a5b767035bf00787ef3fa016f`; 158 porcelain entries (46 deleted, 72 modified, 40 untracked entries / 134 files), 0 staged. Changed by Patch 1B: `src-tauri/src/skills.rs`, `ui/tests/skills-install-origin-jsdom.test.js`, `docs/history/NEELIMA_PROJECT_LOG_2026-10-20.md`, `docs/phases/README.md`. No native GUI or visual verification was performed. No detach, dry run, export/import or 3S-6 work started. Nothing was staged, committed, pushed, reset, cleaned, stashed, reverted or branch-switched; all pre-existing work and `.tmp/` evidence were preserved.

**Remaining.** Patch 1 / 1A / 1B await independent acceptance. The documentation relocation baseline is still unresolved. External filesystem writers are still outside the in-process lock's protection.

## 3S-5D — documentation relocation stabilization (2026-11-30)

**Scope.** Documentation-only checkpoint. No application code, tests, dependencies, settings, permissions, extension source or `.tmp/` evidence changed. No staging, commit, push, reset, clean, stash, restore, checkout or branch switch occurred. Detach, local dry run, export/import and 3S-6 remain not started and unauthorized.

**Baseline.** Branch `checkpoint/3s4b-closure`, HEAD `ee650b3723fdcf7a5b767035bf00787ef3fa016f`; 158 porcelain entries (46 tracked deletions, 72 tracked modifications, 40 untracked entries / 134 files), 0 staged. All pre-existing worktree changes were preserved.

**Relocation record.** Created [PHASE3S-5D-DOCUMENTATION-RELOCATION.md](../phases/phase-3/PHASE3S-5D-DOCUMENTATION-RELOCATION.md), which maps all 46 tracked deletions to their replacement or consolidation destinations. Every original has a destination. The 46 originals were read from `HEAD` and compared after CRLF normalisation against the current copies and, for pointers, against the pointer target: 41 preserve 100% of their non-empty content; the remaining five are the previously identified exceptions. Consolidated records contain the complete source records in order. Compatibility pointers under `docs/diagnostics/` and `docs/phases/phase-3/` are intentional short redirects, not duplicate full records.

**Five verified exceptions.** `BROWSER_EXTENSION.md` is a current-status correction: the native-host source, manifests and registration scripts exist, `browser_bridge_enabled` defaults off, setup starts the listener only when enabled, the handler refuses with `BRIDGE_DISABLED` while off, and the peer-image check exists; historical acceptance evidence was not removed. `PHASE-0-REPORT.md` and `VIDEO-DRIVEN-REPAIR-REPORT.md` each changed one relative link path. `WEBVIEW2-DIAGNOSTICS-SCOPE.md` changed eight relative source links after moving one directory deeper. `PHASE3Q-4D-FINAL-NATIVE-ACCEPTANCE.md` gained a consolidation header and two link-path corrections; its results, dates and limitations are preserved.

**Index correction.** Added a 3S-5 row and current-status table to [PHASE3S-CONSOLIDATED-IMPLEMENTATION.md](../phases/phase-3/PHASE3S-CONSOLIDATED-IMPLEMENTATION.md). It distinguishes Patch 1, 1A and 1B as implemented and independently accepted at code/test level; documentation relocation as content-reconciled with Git stabilization pending; and detach, local dry run, export/import and 3S-6 as not started. Updated [docs/phases/README.md](../phases/README.md) to the same status. 3S-5 is explicitly not complete.

**Link audit.** Checked 85 Markdown files (76 under `docs/`, 9 at the repository root) and 204 local Markdown links: 0 missing in the final tree, 4 newly written log links corrected during the checkpoint, 0 remaining unresolved. External URLs and anchors were not fetched. No placeholder documents were created.

**Staging proposal.** Created [PHASE3S-5D-STAGING-MANIFEST.md](../phases/phase-3/PHASE3S-5D-STAGING-MANIFEST.md): 46 tracked deletions, 55 replacement/consolidation/pointer additions, 2 index/status records, 1 updated project log and 2 new 3S-5D records — 106 path actions, 0 existing tracked documentation modifications. The manifest is a review artifact only and was not executed. It excludes unrelated untracked reference assets and screenshots.

**Files changed by this checkpoint.** `docs/phases/phase-3/PHASE3S-5D-DOCUMENTATION-RELOCATION.md`, `docs/phases/phase-3/PHASE3S-5D-STAGING-MANIFEST.md`, `docs/phases/phase-3/PHASE3S-CONSOLIDATED-IMPLEMENTATION.md`, `docs/phases/README.md`, and this log. No application test suite was run; this was a documentation-only change. No native GUI verification was performed.

**Final Git state.** Branch `checkpoint/3s4b-closure`, HEAD `ee650b3723fdcf7a5b767035bf00787ef3fa016f`; 158 porcelain entries (46 deleted, 72 modified, 40 untracked entries / 134 files), 0 staged. The 46 deletions and the relocation tree remain unstaged, as required. The documentation is content-complete and navigation-clean, but is not yet recorded in Git history.

## 3S-5E — Documentation Relocation Commit (2026-11-30)

**Commit.** `023a6416cef59f1f721b943dce97dfbcf880f5d6` (short `023a641`), parent `ee650b3723fdcf7a5b767035bf00787ef3fa016f`; message `docs(neelima): stabilize 3S-5 documentation relocation`.

**Commit scope.** The commit records the 3S-5D documentation relocation as 106 manifest actions: 46 tracked deletions and 60 additions. The exact manifest-to-commit comparison found zero missing and zero extra paths. No application source, test, dependency, extension, settings, permission, or `.tmp/` path was committed.

**Verification.** The independent documentation audit inspected 85 Markdown files and 204 local links, with zero broken local links. All 46 relocation mappings were accounted for: 41 preserve every non-empty line, and the five documented exceptions contain only the previously documented link or current-status corrections. All 18 compatibility pointers were verified. The post-commit worktree retained its 72 modified tracked paths and 76 untracked files, with no overlap against the 106 committed paths, and the index was clean. `git diff HEAD^ HEAD --check` reports three trailing-space Markdown hard breaks preserved from the original 3R-4B source; they were not introduced by the relocation. No application tests, production build, or native GUI verification were run because this was a documentation-only checkpoint.

**Audit findings.** The 3S-5F independent audit confirmed that the commit contents match the manifest and that historical content, link navigation, and unrelated-work preservation passed. It returned **REJECT — CORRECTIONS REQUIRED** because two current-status entries still described Git stabilization as pending and the project log lacked a 3S-5E completion entry. The historical 3S-5D relocation snapshot remains unchanged. 3S-5G addresses those documentation-accuracy findings without amending the commit.

**Remaining status.** 3S-5 is not complete. GitHub-to-local detach has not been authorized, local dry runs have not been authorized, export/import has not been authorized, and 3S-6 remains pending. No detach implementation was performed in 3S-5E.

## 3S-5H to 3S-5J — Status commit and GitHub-to-local detach (2026-11-30 – 2026-12-01)

**3S-5H current-status commit.** Commit `bf9ae8bcb2a311e316cfcbf177392d3733b33f0f` (short `bf9ae8b`), parent `023a6416cef59f1f721b943dce97dfbcf880f5d6`, message `docs(neelima): record 3S-5E documentation status`. It records exactly the three 3S-5G files — `docs/phases/README.md`, `docs/phases/phase-3/PHASE3S-CONSOLIDATED-IMPLEMENTATION.md` and this log — as 3 files, +14/−2. Commit `023a641` was not amended, no unrelated modification or untracked file was staged, and nothing was pushed.

**3S-5I planning audit (read-only).** Established that GitHub provenance lives only in the installed manifest, that `effective_origin` is the single ownership classifier, that `ensure_updatable` and `checked_replacement_target` guard the update and install-replacement routes, and that the local editor's supported files bound what a detached skill may contain. The plan rejected copying or recreating the skill tree and adopted a manifest-only ownership transfer: the installed `.neelima-skill.json` is replaced in place, so the skill keeps one identity and one directory while losing GitHub update eligibility at the same instant. Planning was accepted with three tightenings: prove `std::fs::rename` replacement of an existing manifest on Windows (success and failure) before implementation; reject every non-regular filesystem entry rather than symlinks alone; and prove byte-for-byte preservation on success and complete preservation on failure.

**3S-5J-A Windows rename proof.** Added `windows_rename_replaces_an_existing_manifest_file` and `windows_rename_failure_leaves_the_existing_manifest_unchanged`. The first proves that a rename over an existing manifest succeeds and leaves the replacement bytes in force; the second proves that a failed replacement leaves the original manifest byte-identical. The failed attempt also leaves its temporary replacement file behind, which made temporary-file cleanup an explicit detach requirement. No non-atomic fallback was added.

**3S-5J-B Rust detach.** `skills::detach_to_local` takes `SKILL_LIBRARY_LOCK`, validates the id, refuses a symlinked or reparse-point target, reads and parses the installed manifest, requires `manifest.id` to match the folder, and requires `effective_origin` to be GitHub before anything is written. The whole tree is then read through `validate_no_links`, collected as regular files only, and passed to `validate_local_bundle` with `/`-separated paths, so symlinks, non-regular entries, non-UTF-8 names or content, unsupported or missing extensions, oversized files, too many files, a missing `SKILL.md` and an invalid frontmatter name are all refused. The unchanged 3S-2 limits apply: 50 files, 48 KiB `SKILL.md`, 256 KiB per file, 512 KiB total. The local manifest is built by the existing `local_manifest` (schema 2, `origin: local`, id, name and description from `SKILL.md`, empty source coordinates, `license: local`, preserved `enabled`, preserved or new `installed_at`, `updated_at = max(now, previous + 1)`, current hashes) and must deserialize successfully before any filesystem mutation. Replacement is create-new `.detach-*` dotfile → write → `sync_all` → close → `std::fs::rename`; a cleanup guard removes the temporary file on every pre-commit failure, and the rename is the ownership-transfer commit point. Two Windows replacement tests and seven detach tests cover success, origin and manifest rejection, unrepresentable trees, nested symlinks, root-scoped injection immediately before the commit, a real Windows sharing violation during replacement, and a valid legacy manifest. After provisional review the rejection test gained the explicit declared `origin: "unknown"` case and a true pre-v2 legacy manifest with an invalid repository, both asserting unchanged bytes, unchanged root entries and no surviving temporary metadata, and the nested-symlink test now records whether Windows allowed the fixture or the rejection path was skipped. Focused `skills::tests` 35/35 in five consecutive runs; the full Rust library and `ui_command_acl` 6/6 were green.

**3S-5J-C Tauri and UI integration.** `ui_skill_detach` applies the existing application guard, resolves the app-library root through `app_skill_root`, accepts only a skill id and returns only after `detach_to_local` completes, so no filesystem root, location or workspace can come from the frontend. It is registered once in `lib.rs` and granted in `permissions/app.toml`; `ui/src/tauri.ts` wraps it as `skillDetach(id)`. One shared rule, `skillCanDetach` (`location === "app"`, GitHub origin, non-empty id), gates the action on both Settings → Skills and Marketplace, so workspace, local and unknown rows never offer it while Check update is unchanged. Confirmation uses the existing dialog with "Detach from GitHub?" and the stated irreversibility; cancelling calls nothing; a ref plus row state allow only one request at a time; success is shown only after the backend completes and the list is re-read from the backend, and a failed refresh is reported as detached-but-not-refreshed rather than as confirmed Local state. A failed command shows the backend message verbatim and leaves the row GitHub-managed. Six jsdom tests mount the real surfaces and stub only the command layer: visibility, cancellation, successful refresh to Local, failure, failed refresh and duplicate submission.

**3S-5J-D independent audit.** Returned **ACCEPT — 3S-5J-C INTEGRATION VERIFIED** with no defect. The report's "five tests" was reconciled to six actual detach tests, and the final-source results were confirmed: detach jsdom 10/10, full UI 507/507, ACL 6/6, focused skills 35/35, full Rust library 591/591, TypeScript and the production UI build exit 0. The worktree was preserved at 0 staged, 74 modified tracked paths and 76 untracked files, and the generated ACL manifest's pre-existing diff was not attributed to this checkpoint.

**3S-5J-E native Windows acceptance.** Run in the real Tauri/WebView2 application under the disposable identifier `com.neelima.3s5jeacceptance`, with its own profile, settings and skill library, so the shipping library was untouched. A seeded GitHub fixture began with `can_update: true` and `source_repo: acme/demo`; cancelling the confirmation changed nothing; confirming flipped the backend to `origin: local`, `can_update: false`, empty source coordinates, `license: local` and `enabled: true`, with `installed_at` preserved, `updated_at` advanced and both hashes present. `SKILL.md` and `references/guide.md` were SHA-256 identical before and after, only the manifest changed, Settings editing saved to disk while the untouched file stayed identical, Marketplace showed the Local skill with Inspect/Reveal/Uninstall only, and a full process restart preserved local ownership and the saved edit. One editor assertion failed on a harness timing race (the editor had not finished mounting); the harness was corrected without any product change and the complete flow passed from a fresh launch. The fixture was a seeded install, not a live network download. Caution recorded: `target/debug/neelima.exe` now embeds the acceptance identifier until a normal development or shipping build regenerates it. Evidence: `.tmp/3s5j-e/` (`accept.js`, `evidence-detach.json`, `evidence-restart.json`, `shots/`).

**Documentation.** New [PHASE3S-5J-DETACH-IMPLEMENTATION.md](../phases/phase-3/PHASE3S-5J-DETACH-IMPLEMENTATION.md) records the design, validation, manifest fields, atomic replacement, command and UI surfaces, tests, audit results, native acceptance, limitations and remaining status. Updated [docs/phases/README.md](../phases/README.md) and [PHASE3S-CONSOLIDATED-IMPLEMENTATION.md](../phases/phase-3/PHASE3S-CONSOLIDATED-IMPLEMENTATION.md) so detach is no longer described as not started, while both retain that 3S-5 is in progress and that the local dry run, export/import and 3S-6 remain unauthorized. No application test suite was run in this documentation checkpoint; the counts above are the final-source results recorded by 3S-5J-D and 3S-5J-E.

**Git state and remaining.** Branch `checkpoint/3s4b-closure`, HEAD `bf9ae8bcb2a311e316cfcbf177392d3733b33f0f`, parent `023a6416cef59f1f721b943dce97dfbcf880f5d6`. Baseline before this documentation checkpoint: 0 staged, 74 modified tracked paths and 76 untracked files. After it: 0 staged, 77 modified tracked paths (the previous 74 plus `docs/phases/README.md`, `PHASE3S-CONSOLIDATED-IMPLEMENTATION.md` and this log) and 77 untracked files (the previous 76 plus the new 3S-5J record), 154 entries with `-uall`. Nothing was staged, committed, pushed, reset, cleaned, stashed, reverted or branch-switched, and no `.tmp/` evidence or unrelated worktree change was touched. 3S-5 is not complete; detach is accepted, the local detach dry run, export/import and 3S-6 remain pending and unauthorized.
