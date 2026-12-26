# NCR-1 — Baseline Reconciliation and Audit Remediation

**Date:** 2026-12-23
**Repository:** `C:\Users\abhi0\Desktop\New folder\zodecpy`
**Branch / commit:** `main` @ `ac23d2d` (origin `https://github.com/abhinavdatta/Neelima.git`)
**Scope:** NEELIMA NCR-1 brief — repository reconciliation, verification gates,
sequential remediation batches AR-1…AR-8, acceptance deliverables.
**No commits, pushes, resets, stashes or reverts were made.** The working tree
already contained a large uncommitted state (and untracked `src-tauri/src/cloud.rs`,
`src-tauri/src/datacontrols.rs`, `ui/tests/audit-repairs-regression.test.js`);
all existing work was preserved.

---

## 1. Stage 1 — Baseline reconciliation

### 1.1 Register reconciliation (29 vs 28 discrepancy)

`BUG_REPORT.md` enumerates exactly 35 entries, `BUG-0001`…`BUG-0035`, with no gaps.
The prior "29 unresolved vs 28 enumerated" figure was a historical off-by-one
count against the register, not a missing defect identifier. **The register stays
35 entries; no issue was invented.** Before NCR-1: 9 fixed (BUG-0001…BUG-0007,
plus Batch 1 BUG-0008/BUG-0014 awaiting a Windows `cargo test` run), 26 open.

### 1.2 Dec 21 audit vs current tree

The prior P1 report (2026-12-22) was produced in a Linux sandbox without `cargo`:
its UI count was 754/755 (one legal-inventory failure from missing cargo), and
every Rust-side finding was left open. On this Windows machine (`cargo`/`rustc`
1.98.1, Node v24.16.0) each reported defect was re-checked in source before any
edit. All 26 open findings were still present as described; Batch 1's
BUG-0008/BUG-0014 code was inspected (tombstones under `transcript_lock`, refusal
guards in `ui_task_delete`, `ui_data_delete_conversations`,
`ui_data_wipe_conversations`) and **verified** by the full Rust run below.

Baseline gate anomaly reproduced: `npm run test:rust` gave **659 passed, 1 failed**
(`providers::tests::local_cancel_reports_cancel_requested_then_cancelled`, a
fixed-sleep race; it passed solo) and the lib failure stopped integration tests
from running. The test was made deterministic by polling for the `"submitted"`
state up to 3 s instead of sleeping 400 ms.

---

## 2. Stage 2 — Verification gates (after remediation)

All commands ran in the project root on Windows/Git Bash.

| Gate | Result | Notes |
| --- | --- | --- |
| `npm run changelog:generate` | **ok** | 25 releases (25 released, 0 planned, 0 development) |
| `npm run changelog:check` | **ok** | generated file current |
| `cargo check --workspace` | **ok (exit 0)** | 11 pre-existing warnings, no errors |
| `npm run test:rust` | **752 passed, 0 failed** | lib 671, acl_coverage 2, action_bridge_e2e 13, agent_loop_e2e 32, remaining integration suites 34; 0 doc-tests |
| `npm run test:adapters` | **83 passed, 0 failed** | 3 adapter suites |
| `npm run test:extension` | **25 passed, 0 failed** | 5 extension suites |
| `ui` typecheck (`npx tsc --noEmit`) | **clean (exit 0)** | run separately and inside the build |
| `npm --prefix ui run build` | **ok (exit 0)** | production Vite build; only chunk-size / dynamic-import warnings |
| `npm run test:ui` | **784 passed, 0 failed** | baseline was 770; +14 NCR-1 tests |
| `npm run legal:check` | **ok** | now runnable with cargo present (prior sandbox block gone) |
| `npm run installer:legal:check` | **ok** | installer legal copies current |
| `git diff --check` | **ok (exit 0)** | no whitespace errors |

Not executed (and why):

- Real desktop app run / visual inspection (splash, window controls, focus ring,
  legacy rail): no interactive UI session was run here; UI changes are covered by
  jsdom/structural tests and a production build only.
- Live OAuth/cloud provider calls and live link previews: no credentials or
  network fixtures; Rust unit tests cover the token locking, URL gate and image
  inlining helpers.
- Installer build/install/upgrade and non-Windows Unix-socket runtime: platform
  artifacts not built and AR-8 is design-gated.

---

## 3. Stage 3 — Remediation batches

### AR-1 — Conversation deletion and agent lifecycle (VERIFIED, no new code)

- **BUG-0008, BUG-0014** (Batch 1, 2026-12-21) were verified against current
  implementation: `HistoryStore` tombstones deleted ids; `append_unlocked` and
  `update_task` refuse tombstoned ids under `transcript_lock`; `delete_task`
  tombstones before removal; `ui_task_delete`, `ui_data_delete_conversations` and
  `ui_data_wipe_conversations` refuse while the target task is running.
- **Verification:** full Windows `npm run test:rust` green, including
  `history::tests` (18/18: resurrection race, finalization refusal, recovery) and
  integration suites. Classification: **VERIFIED**.

### AR-2 — Settings persistence

- **BUG-0009 — FIXED.** Root cause: FE declared/sent `highlighter`, but Rust
  `Settings` had no field, so serde dropped it. Added `#[serde(default)]
  pub highlighter: bool` (default off) to `src-tauri/src/settings.rs`; existing
  FE toggle/tests already present. Regression test:
  `settings::tests::highlighter_setting_defaults_off_and_roundtrips` (passes).

### AR-3 — Terminal and transcript integrity

- **BUG-0012 — FIXED.** Root cause: `shell_cmd.split_whitespace()` broke quoted
  executable paths. Added quote-aware `split_shell_command` in `terminal.rs`,
  used by `open_process`; test `shell_command_split_respects_quoted_executable_paths`.
- **BUG-0016 — FIXED.** Root cause: `append_once` re-parsed the whole transcript
  per event under the lock. Added a lazily loaded in-memory seen-id index
  (`seen: Mutex<HashMap<String, HashSet<u64>>>`), maintained by `append`,
  `append_once` and delete; test `append_once_dedupes_with_a_loaded_in_memory_id_index`.
- **BUG-0018 — FIXED.** Root cause: plain `fs::write` of `meta.json`. Added
  temp-file + rename `write_meta_atomic` used by create and update;
  test `meta_writes_are_atomic_and_leave_no_partial_files`.
- **BUG-0019 — FIXED.** Root cause: corrupt transcript lines dropped silently.
  `read_transcript_counted` counts them; `ConversationTranscript.skipped_lines`
  is returned by `ui_history_open_conversation`; `openConversation` shows a warn
  toast when lines were skipped. Rust test
  `corrupt_transcript_lines_are_counted_and_reported`; FE suite green.
- **BUG-0035 — FIXED.** Root cause: live command chunks stopped at 200 KB with no
  marker. `agent.rs` emits one `command-output-capped` event; `App.tsx` handles
  it and appends a clear paused marker to the tool card; regression pin added.
- **Adjacent fix:** the flaky provider cancel test was made deterministic (see
  §1.2).

### AR-4 — Cloud and export security

- **BUG-0010 — FIXED.** Root cause: BE returned remote `og:image` URLs the CSP
  blocks. `cloud.rs` now fetches `og:image` through the HTTPS-only SSRF client
  (`inline_link_image`, raster types only, 1 MiB cap) and returns a data URL, or
  clears the image honestly; tests `link_image_resolution_only_keeps_https_urls`
  and existing link-metadata tests pass.
- **BUG-0011 — FIXED.** Root cause: unlocked refresh read-modify-write over
  `cloud-tokens.json`. Added `TOKEN_REFRESH_LOCK` held across refresh and
  `TOKEN_FILE_LOCK` around token file RMW, also in `store_token`/`drop_token`;
  test `concurrent_token_stores_keep_every_provider`.
- **BUG-0025 — FIXED.** Root cause: archive export copied transcript/tool text
  verbatim. `datacontrols.rs` now runs an export-redaction pass (using the
  `outbound::authorize` review markers) over task titles, transcript text, tool
  args/output, diffs, conversation titles and summary titles, and updates the
  module claim; test `exported_transcripts_redact_credential_shaped_text`.
- **BUG-0028 — FIXED.** Root cause: preview gate text implied http(s) while the
  transport is HTTPS-only. `fetch_link_metadata` now explicitly requires HTTPS
  with the matching error message and doc comment.

### AR-5 — Startup and resource management

- **BUG-0017 — FIXED.** Root cause: no watchdog when the UI throws before
  handoff. Added `StartupLifecycle::fail_stalled` (refuses to override a
  completed handoff or terminal phase; unit test
  `stall_watchdog_fails_a_boot_without_handoff_only`) and a 90 s native watchdog
  thread in `lib.rs` that flips the snapshot to Failed and emits
  `startup-status` to the splash (existing splash failure surface renders it).
  The 90 s timer itself was not waited out in a live app run.
- **BUG-0015 — PARTIALLY FIXED.** Backend `checkpoints::list` now returns at most
  `LIST_LIMIT = 100` newest snapshots via `--max-count=100`; the pane labels the
  window and notes older snapshots remain in the repository; regression pin
  added. **Remaining:** no `gc`/prune of `.neelima/checkpoints.git` (changing
  history would invalidate existing checkpoint ids/references) and no load-more.

### AR-6 — Study, search and composer correctness

- **BUG-0013 — PARTIALLY FIXED.** `importStudyData` previously copied only
  conversations. It now merges subjects, documents, cards, sessions and
  conversations, re-keys colliding ids, remaps subject/document links through id
  maps, respects Study caps and returns per-type counts; Data Controls toast shows
  the counts; regression test covers colliding ids and link remapping. **Remaining
  limitation:** original binary study files live in IndexedDB and are not carried
  by the `.nelarchive` JSON payload; only JSON text/material metadata is restored.
- **BUG-0033 — FIXED.** Root cause: handlers closed over render-time `data`.
  `StudyMode.update` now reads the latest stored record for functional updates;
  `StudyHome`, `PracticeLoop` and `StudyLibrary` use functional updaters
  (`commit((current) => …)`); structural pins added. No mounted concurrency test.
- **BUG-0034 — FIXED.** Added `STUDY_HISTORY_TURNS = 20` and
  `recentStudyTurns` in `studyChat.ts`; Study ask path now sends only the newest
  20 successful turns; unit test added.
- **BUG-0021 — FIXED.** `SearchPane` now groups rows with `groupConversations`,
  opens `row.task`, and applies the Title/Workspace filter to the matching field
  only (no provider match in Workspace mode); jsdom test added.
- **BUG-0022 — FIXED.** `resetTask` no longer clears `composerText`; the Composer
  still clears it explicitly on accepted send. jsdom test added.

### AR-7 — Robustness, accessibility and polish

- **BUG-0020 — FIXED.** Added `TASK_PROMPT_MAX_CHARS = 100_000` and
  `validate_task_prompt`, enforced in both `ui_task_start` and `ui_task_continue`
  with an honest error; Rust test
  `task_prompt_cap_is_enforced_at_the_command_boundary`.
- **BUG-0023 — FIXED (doc).** `Chat.tsx` docstring now says status + final capped
  output and notes live chunks stay in Automations; structural pin added.
- **BUG-0024 — FIXED.** Legacy rail `Checkpoints.tsx` now uses the shared
  `createSnapshot`/`restoreCheckpoint` flow (preview, confirm, backup), disables
  snapshot/restore while an agent runs or an operation is in flight, and closes
  its confirm dialog correctly; structural pin added. No mounted test of the
  legacy rail.
- **BUG-0029 — PARTIALLY FIXED.** Removed dead `.side-nav`, `.side-item`,
  `.chip-solid`, `.chip-link` selectors from `styles.css` and marked the file as
  the legacy base layer; regression pin added. **Remaining:** the 616 hard-coded
  hex values are not tokenized.
- **BUG-0030 — FIXED.** `motion.css` now maps `--motion-focus` per theme:
  light `#0b6e45`, dark `#42d392`; structural pin added.
- **BUG-0031 — FIXED.** Phone-width overrides in `styles.css` moved to 40×40;
  added `(pointer: coarse)` 40×40 rules and a `verde.css` override with higher
  specificity; structural pin added. Not visually checked at phone width.
- **BUG-0032 — FIXED.** Local Ollama/LM Studio streaming now skips and counts
  malformed NDJSON lines consistently (logging the skipped count with
  `app_log`) while explicit `error` events still abort; test
  `malformed_local_stream_lines_are_skipped_not_fatal`.

### AR-8 — Native bridge security (BLOCKED, no code change)

- **BUG-0026 — BLOCKED.** Verified still present: `native_host.rs` Unix socket
  server accepts any local connection without `SO_PEERCRED`/uid validation
  (Windows has the image check plus `PIPE_REJECT_REMOTE_CLIENTS`, documented as
  not authentication). Needs a non-Windows shipping/security decision and Unix
  platform implementation.
- **BUG-0027 — BLOCKED.** Verified still present: `browser_bridge.rs` reads
  `site` from the proposal, sets `page_origin: None`, and `Chat.tsx` displays
  `request.site` as the origin chip. Needs a native-host protocol change to
  carry a browser-verified origin (and refusal of empty origins) before the
  extension work.
- No code was changed for AR-8.

---

## 4. Stage 4 — Final classification (all 35 register entries)

| Class | Count | IDs |
| --- | --- | --- |
| **FIXED** | 28 | BUG-0001…0007 (prior verified), BUG-0009, 0010, 0011, 0012, 0016, 0017, 0018, 0019, 0020, 0021, 0022, 0023, 0024, 0025, 0028, 0030, 0031, 0032, 0033, 0034, 0035 |
| **VERIFIED** | 2 | BUG-0008, BUG-0014 (Batch 1 fix confirmed by full Windows Rust run) |
| **PARTIALLY FIXED** | 3 | BUG-0013, BUG-0015, BUG-0029 |
| **BLOCKED** | 2 | BUG-0026, BUG-0027 |
| **OPEN** | 0 | — |
| **NOT TESTED** | 0 | — |

Note: classification "FIXED" means the code and its regression test/gate passed;
runtime-only paths called out above (visual layout, live OAuth/network, timer
expiry in a live app, IndexedDB file bytes) were not exercised end-to-end.

### Feature verification matrix

| Feature / area | State | Evidence | Remaining |
| --- | --- | --- | --- |
| Conversation deletion / lifecycle | VERIFIED | `history::tests` 18/18; full Rust 752/752; guard code inspected | none |
| Settings persistence (highlighter) | FIXED | Rust round-trip test; UI suite 784/784 | none |
| Terminal shell parsing | FIXED | Rust quoted-path split test | real PTY with spaced path not launched |
| Transcript append / meta / corrupt lines | FIXED | 3 Rust tests + FE warn toast wiring | none |
| Live output cap marker | FIXED | Rust event + FE handler pins; build | not viewed live |
| Cloud token refresh locking | FIXED | Rust concurrent-store test | live provider OAuth not run |
| Link preview (HTTPS + inlined image) | FIXED | Rust URL-gate/helper tests | live network fetch not run |
| Archive export redaction | FIXED | Rust redaction test | none |
| Checkpoint listing / legacy rail | PARTIALLY FIXED | Rust window cap + FE note; shared-action pin | no git gc/prune; legacy rail not mounted-tested |
| Startup stall watchdog | FIXED | Rust `fail_stalled` unit test + watchdog wiring pin | 90 s timer not waited out live |
| Study archive import | PARTIALLY FIXED | JS import merge test (subjects/docs/cards/sessions/links) | binary study bytes not in archive |
| Study concurrent writes | FIXED | latest-read updater + structural pins | no mounted concurrency test |
| Study history payload cap | FIXED | 20-turn slice test | none |
| Search grouping/filter | FIXED | jsdom test | none |
| Composer draft preservation | FIXED | jsdom test | none |
| Task prompt cap | FIXED | Rust boundary test | none |
| Legacy Checkpoints rail consistency | FIXED | structural pin | legacy rail not mounted-tested |
| CSS dead rules / focus ring / phone targets | PARTIALLY FIXED | structural pins; build | dead rules/focus/targets fixed; hex tokenization remains; not viewed |
| Local provider malformed NDJSON | FIXED | Rust skip/count test | live Ollama/LM Studio not run |
| Native bridge security (BUG-0026/0027) | BLOCKED | source re-verified | protocol/platform decision + implementation |
| Native desktop runtime / installer / live providers | NOT TESTED | outside this session | manual acceptance |

---

## 5. Changed-file inventory (NCR-1)

Paths marked `*` were already untracked in the working tree before NCR-1 and
were edited in place; all other paths were pre-existing modified files.

**Rust (`src-tauri/src/`)**

| File | Change |
| --- | --- |
| `settings.rs` | BUG-0009 `highlighter` field/default + round-trip test |
| `terminal.rs` | BUG-0012 quote-aware `split_shell_command` + test |
| `history.rs` | BUG-0016 seen-id index; BUG-0018 atomic meta; BUG-0019 `skipped_lines`; 3 tests |
| `providers.rs` | BUG-0032 skip/count malformed local lines + test; flaky cancel test made deterministic |
| `agent.rs` | BUG-0035 one-time `command-output-capped` event |
| `cloud.rs` * | BUG-0010 HTTPS-only + inlined og:image; BUG-0011 refresh/file locks; BUG-0028 gate alignment; tests |
| `datacontrols.rs` * | BUG-0025 export redaction pass + doc + test |
| `startup.rs` | BUG-0017 `fail_stalled` + test |
| `lib.rs` | BUG-0017 90 s watchdog thread emitting `startup-status` |
| `checkpoints.rs` | BUG-0015 `LIST_LIMIT` + `--max-count` |
| `ui.rs` | BUG-0020 `TASK_PROMPT_MAX_CHARS` validation in start/continue + test |

**Frontend (`ui/src/`)**

| File | Change |
| --- | --- |
| `App.tsx` | BUG-0035 `command-output-capped` handling + marker |
| `conversations.ts` | BUG-0019 warn toast for skipped lines |
| `tauri.ts` | BUG-0019 `skipped_lines?: number` type |
| `store.ts` | BUG-0022 draft preserved by `resetTask` |
| `components/SearchPane.tsx` | BUG-0021 conversation grouping + field-only filter |
| `components/Chat.tsx` | BUG-0023 docstring corrected |
| `components/Checkpoints.tsx` | BUG-0024 shared actions, busy lock, confirm close |
| `components/CheckpointsPane.tsx` | BUG-0015 100-window label/note |
| `components/StudyMode.tsx` | BUG-0033 latest-record update; BUG-0034 `recentStudyTurns` |
| `components/DataControlsPane.tsx` | BUG-0013 Study import count toast |
| `study/studyStore.ts` | BUG-0013 full Study merge with re-keying/link remap |
| `study/studyChat.ts` | BUG-0034 `STUDY_HISTORY_TURNS` + `recentStudyTurns` |
| `study/StudyHome.tsx` | BUG-0033 functional updaters |
| `study/PracticeLoop.tsx` | BUG-0033 functional updater |
| `study/StudyLibrary.tsx` | BUG-0033 functional `commit`/updaters |
| `styles.css` | BUG-0029 dead selectors removed + legacy note; BUG-0031 40 px phone/coarse controls |
| `verde.css` | BUG-0031 40 px phone/coarse override |
| `motion/motion.css` | BUG-0030 theme-specific `--motion-focus` |

**Tests (`ui/tests/`)**

| File | Change |
| --- | --- |
| `audit-repairs-regression.test.js` * | 10 NCR-1 regression pins |
| `editorContext-composer-jsdom.test.js` | BUG-0022 draft-preservation test |
| `tasks-search-jsdom.test.js` | BUG-0021 grouping/workspace test |
| `study-data.test.js` | BUG-0013 import merge + BUG-0034 history slice tests |

**Docs**

| File | Change |
| --- | --- |
| `docs/audits/core-completion/NCR-1-BASELINE-RECONCILIATION-2026-12-23.md` | this report |
| `BUG_REPORT.md` | appended §16 (sections 1–15 preserved) |
| `NEELIMA_ROADMAP.md` | appended §15 status (historical §1–14 preserved) |
| `NEELIMA_WORK_DONE_LOG.md` | prepended 2026-12-23 NCR-1 entry |

---

## 6. Remaining defects and follow-ups

1. **BUG-0013 (partial):** archive restores Study JSON data (subjects,
   materials, cards, sessions, conversations) but not original binary files
   stored in IndexedDB; archive format/export copy needs to state or carry that.
2. **BUG-0015 (partial):** checkpoint listing is capped at 100; repository
   pruning/gc and "load more" are not implemented.
3. **BUG-0029 (partial):** legacy `styles.css` retains hard-coded hex colours
   (616 occurrences); tokenization was not attempted in this pass.
4. **BUG-0026 (blocked):** Unix native-host socket has no peer credential check.
5. **BUG-0027 (blocked):** bridge approval card shows extension-supplied `site`
   instead of a browser-verified origin.
6. **Not tested end-to-end:** desktop app visual run (CSS/target/watchdog),
   live OAuth/cloud/link-preview calls, installer build/install, non-Windows
   native host, and real IndexedDB Study file restoration.
