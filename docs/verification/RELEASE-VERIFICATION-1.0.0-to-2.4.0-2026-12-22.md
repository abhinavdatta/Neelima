# Neelima release verification — v1.0.0 to v2.4.0 (2026-12-22)

**Scope:** the release entries kept from v1.0.0 and the consolidated v2.0.0–v2.4.0
entries in `CHANGELOG.md` (the old planned v1.1.0–v1.6.0 scope). Each claim was
checked against the source and the test suites on Windows.

## Suite results (Windows, 2026-12-22)

| Check | Result | Evidence |
|---|---|---|
| TypeScript build (`tsc --noEmit`) | PASS | `docs/verification/evidence/build-typescript-1797946192097.log` |
| UI suite (`npm run test:ui`) | 755 pass / 0 fail on rerun (first run 754/755: one 3 s wait timed out under parallel load; the same test passed 3/3 alone) | `.tmp/v240-ui-rerun.log` |
| Adapter runtime suites | 83 pass / 0 fail | `docs/verification/evidence/tests-adapters-1797946269369.log` |
| Browser extension suites | 25 pass / 0 fail | `docs/verification/evidence/tests-extension-1797946274712.log` |
| Rust unit + integration tests (`cargo test`) | PASS: 659 unit + all integration targets (`acl_coverage` 2, `action_bridge_e2e` 13, `agent_loop_e2e` 32, `browser_bridge_test` 13, `emit_probe` 1, `full_access_trace` 5, `full_access_ui_smoke` 1, `native_host_contract_doc` 8, `ui_command_acl` 6) | `docs/verification/evidence/tests-rust-1797946404358.log` |
| Changelog data fresh | PASS | engine run |
| Installer legal copies current | PASS | engine run |
| Legal licence inventory check | PASS (498 Rust, 71 npm packages) | engine run |
| Browser smoke + visual regression (Playwright) | BLOCKED — Playwright is not installed here | engine run |
| Native desktop application testing | NOT RUN — manual acceptance | engine run |
| Live AI providers | NOT RUN — needs credentials and connectivity | engine run |

The engine report for that run is `docs/verification/latest.md` (verdict FAIL
only because of the one UI timing flake; the direct rerun was 755/755).

## Release matrix

### v1.0.0 — Study screenshots, document highlighter, shortcuts and reader fixes

Present: screenshot engine (`src-tauri/src/screenshot.rs`,
`ui/src/screenshot/**`, `ui/src/components/ScreenshotCapture.tsx`,
`ui_screenshot_save`), Study highlighter (`StudyMode.tsx` setting and toggle),
reader fixes and shortcuts. The entry is unchanged from the 2026-12-19 release.

### v2.0.0 — Unified conversation rendering, conversation lifecycle and navigation

Present: shared rich engine consumed by Main Chat, Study desktop/mobile, Study
document reader, streaming preview and live coding (`RichMessage` imports);
dependency-free highlighter for js/ts/jsx, rust, python, bash, css, sql, json,
yaml; LaTeX normalization (`$…$`, `\(…\)`, `$$…$$`, `math`/`latex`/`tex`
fences, `role="math"`); click-to-load URL preview cards; image gallery and
shared lightbox; progressive streaming with stable block ids and caret;
conversation lifecycle (`ui_history_open_conversation`, `updated_ms` sort,
negative-id optimistic echo in `Composer.tsx`, task creation inside the start
command, re-entrancy lock); full-page Checkpoints section with snapshot list,
preview + confirm restore and running-task gate, transcript search and
open/continue in chat; baseline checkpoint limited to first creation
(`agent.rs`). Tests: `rich-engine-jsdom`, `chat-jsdom`,
`conversation-lifecycle-jsdom`, `checkpoints-pane-jsdom`,
`editorContext-composer-jsdom`.

### v2.1.0 — Data ownership: portable archives, cloud integration and deletion controls

Present: Data Controls sub-tabs (Overview, Import, Export, Cloud accounts,
Delete, Local archives); `.nelarchive` builder with `manifest.json` per-file
SHA-256 map, `manifest.sha256` integrity file and archive version gate
(`datacontrols.rs`); export takes conversations, optional Study payload and
attachments only (no settings/keys/tokens); preview-then-commit import
(`ui_data_import_preview` / `ui_data_import_commit`) with provenance timestamp;
deletion history `deletions.jsonl` with scopes local/cloud/everywhere/wipe/
archive/cloud-file/logs and `cloud-exports-index.json`; digest-addressed
attachment store with archive round trip and re-keying; Google Drive, Dropbox
and OneDrive modules with upload/list/download/share/revoke/delete and
DPAPI-encrypted tokens; share-link detection with a TeraBox limitation note.
Recorded gaps stand: OneDrive untested on a live tenant, `neelima://` deep link
not implemented, no automatic cloud sync. Tests: `datacontrols.rs` unit tests,
`data-logs-jsdom`, UI suite.

### v2.2.0 — API Live Coding Workspace and Verification Engine

Present: `live_coding.rs` with `ui_live_code_start` / `ui_live_code_stop`,
outbound review, cancellation and caps; `LiveCodingPane.tsx` stages files from
fenced blocks, sanitizes paths, shows diffs and applies only through
`ui_file_save` with the baseline. The workspace is its own rail view, not a
split panel beside chat (changelog wording corrected). Verification engine:
`scripts/verification/report.mjs`, `run-verification.mjs`,
`playwright_smoke.py`, `ui_verification_report` / `ui_verification_history`
and the Developer → Tests card. Added in this round: browser console + network
log capture, screenshot capture, baseline visual-regression check
(`visual-regression`), copy-ready AI diagnosis prompt. The runner spawned `npm`
directly, which fails on Windows (ENOENT); it now uses the platform shell on
Windows. Legal counts 498 Rust / 71 npm and the module-agnostic ACL parser are
verified by the legal check and `acl_coverage` / `ui_command_acl`.

### v2.3.0 — Browser AI interaction bridge: attachments, human verification and session recovery

Present: adapter-configurable file input, change-event upload, pre-click
honest failures, upload confirmation before send and `attachment_progress`
events; consent/CAPTCHA detection parks the send, posts
`human_verification_required`, and `resume_after_verification` reruns the same
prompt; mid-send `session_expired` detection preserves the parked prompt;
SPA navigation/popstate/hashchange re-check login state; extension native-host
disconnect records activity and reconnects on demand. Tests:
`adapter-runtime-jsdom` (consent/resume, attachment upload/progress) and the
extension suites. Not verified: live provider pages, real consent/CAPTCHA
pages and real browser disconnections.

### v2.4.0 — Reliability hardening: error guidance, log retention and audit remediation

Present: `errorHelp.ts` covers provider credentials, rate limits,
network/offline, sign-in expiry, permissions, file in use, disk full, missing
file, save conflict, running task, archive version, validation, skill
provenance, internal/ACL and unknown; recognised errors stay as 10 s toasts,
critical errors open `CriticalErrorDialog` with technical details, copy log
and a fixed-tracker issue URL built in Rust (`ui_issue_reporter_open`,
percent-encoded); `BootFailure` has copy diagnostics and report actions; log
retention defaults to 14 days, max 365, 0 = manual, startup + hourly sweep,
active log line trimming, Settings radio group (7/14/30/90/off) persisted as
`log_retention_days`, manual log deletions recorded with scope `logs`, Console
Logs delete control; BUG-0001…0007 regression tests and BUG-0008/0014
tombstone + `deletion_blocked` guards present. Version manifests are 2.4.0.

## Discrepancies closed in this round

1. v1.4.0 planned bullets for screenshot capture, visual regression comparison
   and browser network log collection were implemented in the verification
   engine.
2. The verification runner failed all checks on Windows (`npm` ENOENT); fixed
   with platform-shell quoting.
3. Changelog v2.2.0 corrected for the live-coding view and diagnosis prompt.
4. A 3 s wait in `editorContext-composer-jsdom.test.js` timed out under full
   suite load; the wait budget is now 6 s (no assertion changed).

## Remaining gaps (recorded, not hidden)

- Playwright is not installed on this machine, so browser smoke and visual
  regression report BLOCKED; the pure-Python PNG compare was self-tested.
- Native desktop acceptance and live provider flows remain manual/NOT RUN.
- OneDrive live tenant, TeraBox (no public API), deep-link registration and
  automatic cloud sync remain as recorded in v2.1.0.
- The live coding workspace is not a split panel beside chat.
