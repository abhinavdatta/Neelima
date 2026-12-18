# Neelima — Work Done Log

This log starts on 2026-12-14. It records delivery facts from that date on. It does not
replace the earlier records and it does not edit them:

- `CHANGELOG.md` — released behaviour, with times.
- `docs/history/WORK-LOG-2026-10-19.md` and `docs/history/NEELIMA_PROJECT_LOG_2026-10-20.md`
  — the long delivery history.
- `docs/phases/**` — phase reports and their acceptances.

Rules used in this log: an entry names what was changed, what was checked and what was not
checked. A build or a passing test is not acceptance. Work is attributed to the repository
owner.

---

## 2026-12-17 — DS-0 / Appearance-1 reconciliation, Windows installer Stage 5A and Study Mode drag fix

**Type:** read-only design-system reconciliation, then owner-approved Windows installer
Stage 5A implementation, installer guidelines and dark palette pass, plus Study Mode header
drag-region fix. No commit, push, reset, clean, stash or branch switch. Application titlebar,
navigation, settings, themes, CSP, Tauri capabilities/permissions, version and app icon are
unchanged.

**Starting state:** branch `main`, HEAD
`fa679369ba20b3a0c01c38007a427a2ca026576f`, clean working tree, version 0.8.5 in
`Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `ui/package.json` and
`ui/package-lock.json`.

### What changed

- Added the read-only reconciliation report
  `docs/audits/appearance-1/DS-0-APPEARANCE-1-RECONCILIATION-2026-12-17.md`. It records the
  documentation conflicts, repository baseline, token contradictions, theme matrix, platform
  capability matrix, Liquid Glass feasibility, Appearance-1 audit and Appearance-2
  recommendations as Verified / Inconsistency / Proposed / Unverified / Blocked. The old
  `APPEARANCE-1-AUDIT.md` is preserved and superseded as history.
- Added `scripts/generate-installer-legal.mjs` and root scripts `installer:legal` and
  `installer:legal:check`. It renders `docs/legal/PRIVACY.md` and `docs/legal/TERMS.md` into
  local HTML pages without adding legal text; it does not change the draft status.
- Added `src-tauri/installer/legal/privacy.html` and `terms.html` (generated local copies).
- Added `src-tauri/icons/installer.ico` (emerald "N" installer/uninstaller icon, 7 sizes),
  `src-tauri/installer/sidebar.bmp` (164 × 314, 24-bit) and `src-tauri/installer/header.bmp`
  (150 × 57, 24-bit; regenerated as a dark Verde header in the follow-up, SHA-256
  `2ef52f69d962475b415fe0c119bed76920d0649dbde6817bfe6dc411e51dc22d`). Existing blue app icon
  files are untouched.
- Added `src-tauri/installer/installer.nsi`, based on the Tauri CLI 2.13.1 template. Stage 5A
  changes: Welcome title/copy with draft legal links that open the local HTML pages; dark
  Verde MUI2 palette (`MUI_BGCOLOR "101613"`, `MUI_TEXTCOLOR "E9EFE9"`, dark install-details
  colours), dark custom Installation options page, Welcome primary button **Continue**
  (restored to **Next >** on leave), accent `#35D495` legal links; per-machine/upgrade note on
  the directory page; custom Installation options page with Desktop and Start Menu shortcut
  checkboxes (default on; `/NS` still suppresses both) and requirement notes; Finish copy and
  Launch Neelima; uninstall confirmation wording, **Remove Neelima** button text, Tauri's
  existing application-data checkbox and data deletion behaviour preserved; uninstall
  completion copy. No hooks, no fake progress, no telemetry, no new network calls, no new
  data deletion.
- Added `docs/design-system/INSTALLER_GUIDELINES.md`: normative installer architecture, data
  safety, dark Verde visual rules, screen/copy rules, legal handling, accessibility, working
  reference and change checklist.
- Fixed Study Mode window dragging: `.mode-drag-region` now covers the mode header
  (`inset: 0; cursor: move`), header child rows pass pointer events through to the drag
  region, and interactive controls re-enable pointer events. Added CSS guard test
  `ui/tests/mode-header-css.test.js`.
- Updated `src-tauri/tauri.conf.json` `bundle.windows.nsis` with `template`, `installerIcon`,
  `uninstallerIcon`, `headerImage`, `uninstallerHeaderImage` and `sidebarImage`. `installMode`
  (perMachine), English language, WebView2 `downloadBootstrapper`, `bundle.icon`, CSP and
  version are unchanged.
- Updated `docs/design-system/INSTALLER_DESIGN.md` (Stage 5A implemented record and dark
  palette validation), `INSTALLER_GUIDELINES.md`, `ICONOGRAPHY_AND_ASSETS.md`, `README.md`,
  `DESIGN_ENFORCEMENT.md`, `AGENTS.md`, the DS-0 reconciliation addendum,
  `NEELIMA_ROADMAP.md` (design-system/installer status only) and this log.

### Checked in this round

- Baseline before Stage 5A edits: `npm --prefix ui run build` exit 0 (13.19 s);
  `npm run test:ui` 674 tests, 674 pass; `npm run test:adapters` 81 tests, 81 pass;
  `cargo check --manifest-path src-tauri/Cargo.toml` exit 0 (41.69 s); `npm run legal:check`
  exit 0 (before the installer legal generator changes).
- `node scripts/generate-installer-legal.mjs --check` and `npm run installer:legal:check`
  exit 0; generated HTML matches the authoritative draft Markdown.
- Quick NSIS-only bundle check after the palette pass: `npx --prefix ui tauri bundle --bundles nsis`
  exit 0 (`.tmp/installer-build/bundle-check.log`).
- Final release build: `npx --prefix ui tauri build --bundles nsis` exit 0, release compile
  11m 03s, UI build 8.04 s. Produced `target/release/bundle/nsis/Neelima_0.8.5_x64-setup.exe`
  (5,390,383 bytes, SHA-256
  `9772cdc2681dd55a71e18a07cc419aec81cf4711daca19f6183f65366d3445b7`). No NSIS warnings or
  errors; only the pre-existing Cargo workspace-profile warning for `native-host/Cargo.toml`.
- Inspected the final installer with 7-Zip: NSIS-3 Unicode, LZMA solid; x86 NSIS
  installer/uninstaller stubs and x64 0.8.5 application payload (expected for Tauri NSIS);
  embedded legal HTML matches the generated files byte for byte; embedded sidebar and dark
  header BMPs match the source assets (SHA-256 `d5ffe613…` and `2ef52f69…`); local build
  signature status is NotSigned.
- `node --test ui/tests/mode-header-css.test.js`: 4 tests, 4 pass, 0 fail.
  `npm run test:ui`: 675 tests, 675 pass, 0 fail, 52.7 s. `npm run test:adapters`: 81 tests,
  81 pass, 0 fail, 20.1 s. `npm run legal:check`, `npm run installer:legal:check`, JSON parse
  of the config/package files and `git diff --check` all exit 0.

### Not checked

- The built installer was not executed. Fresh install, upgrade over an existing install,
  UAC approve/cancel, WebView2 bootstrap, shortcut creation/removal, launch after finish,
  uninstall with and without **Delete the application data**, silent `/S`, DPI 100/150/200%,
  high contrast and screen reader behaviour are **Unverified**.
- Legal documents remain `1.0-draft.2` ("Draft — pending legal review", "Not yet in force");
  legal review is still required. No acceptance checkbox or acceptance store was added.
- The installer was not Authenticode-signed locally; signing remains in the release workflow
  and was not exercised in this round.
- The Study Mode drag fix was verified by CSS guard test and the production build, but not
  by an interactive window drag on screen.
- No installer screenshots were captured. Fully custom Stage 5B pages and Appearance-2 were
  not started.

### Next

1. Manual Windows 11 verification of the built Stage 5A installer (install, upgrade,
   shortcuts, launch, uninstall with and without application-data deletion) and an
   interactive Study Mode window-drag check.
2. Legal review of `docs/legal/PRIVACY.md` and `docs/legal/TERMS.md`.
3. Owner review of the reconciliation report and the open decisions in `NEELIMA_ROADMAP.md`
   §10 before any fully custom Stage 5B page or Appearance-2 work.

---

## 2026-12-15 — Study workspace layout and first Study answer path

**Type:** implementation. The owner asked to build the reference layout.

### What changed

- Study Mode now opens as a conversation-first workspace: sidebar (scope, New chat, Home,
  Library, Search, Files/Chats, file tree, Settings), centre reader (document tabs, zoom,
  page pager, PDF or text page) and a right panel (Ask, Notes, Details, Related,
  Annotations).
- `ui/src/components/StudyMode.tsx` is the orchestrator. New Study components:
  `StudySidebar.tsx`, `StudyAside.tsx`, `StudyHome.tsx`, `StudyLibrary.tsx`, `PdfReader.tsx`,
  `studyFiles.ts` (IndexedDB for PDF bytes), `studyChat.ts` (provider list and prompt turns).
- `studyData.ts`: documents carry `kind` (text/PDF), `pages` and `notes`; Study conversations
  and messages are stored under the same local Study record and survive a restart. Old records
  read as text with empty notes.
- New Rust command `ui_study_ask` (`src-tauri/src/ui.rs`, registered in `lib.rs`, granted in
  `permissions/app.toml`). It requires the runtime mode to be Study, accepts only Study inputs
  (question, earlier turns, one document), reuses `build_provider` / `Provider::send` /
  `wait_reply` and the outbound review, and refuses web sessions and the manual relay. There is
  no workspace, tool, skill, approval or checkpoint in this path.
- One reply returns per question; token streaming and stop are not implemented yet.
- Settings modal: new `mode` prop. Study opens the same dialog and hides Context, Skills and
  Developer; Coding is unchanged. A dedicated Study settings tab is not added yet.
- PDF pages are drawn with the bundled pdfjs-dist from bytes kept in the renderer IndexedDB
  store; extracted text still powers questions. A missing PDF is reported, not invented.
- Annotations tab is present with an honest empty state; highlights are not built.
- CSS: new workspace block at the end of `study.css`, Verde tokens only, with narrow-window
  rules. Layout uses the light/dark theme tokens, not a hard-coded light theme.

### Checks

- `npm --prefix ui run build` — exit 0.
- `npm run test:ui` — 660 tests, 0 fail, after the Settings tab filter kept the existing source
  pattern; `study-data.test.js` extended with conversation and document tests.
- `cargo check --manifest-path src-tauri/Cargo.toml` — exit 0.
- `cargo test --test acl_coverage --test ui_command_acl` — 8 passed (command ACL in lock-step).

### Runtime check (debug build, CDP)

- Entered Study Mode in the debug build (window 1123 × 702). Layout: sidebar 232 px, reader
  centre 507 px, Ask panel 384 px; no horizontal overflow.
- Added a subject, reached Library, pasted material, opened it in the reader, typed a note,
  opened Settings from Study. Settings showed Appearance, Sound effects, Providers, Local
  models, Safety, Legal & Open Source, About: Context, Skills and Developer were absent.
- Screenshots: `docs/screenshots/neelima-study-reader.png`,
  `neelima-study-notes.png`, `neelima-study-library.png`, `neelima-study-settings.png`.
- No API provider key or local model was configured in this session, so a live Study answer
  was not produced; the composer showed the honest “No model set up” state with a Settings
  link. The PDF page path was not exercised with a real PDF file in this run.
- The check subject was deleted afterwards; the Study record is back to empty.

### Not done

- Token-by-token streaming and stop for Study answers.
- Rust-owned `StudyStore` and the `localStorage` migration; conversations still live in the
  local Study record.
- Study settings tab; highlights; real citations; a study answer has no page citation yet.
- Mobile target verification: no mobile target exists in this repository.

---

## 2026-12-14 — Study direction correction: conversation-first audit and proposal

**Type:** read-only audit and documentation. No application source, dependency, version or
`.tmp/` evidence changed. No commit, push, reset or branch switch.

### What the owner directed

Study Mode must be a persistent, ChatGPT-style conversational learning workspace. The current
subject-and-timer dashboard must not define the finished experience. The master prompt asks
for an audit and design proposal first, then checkpoint-by-checkpoint implementation.

### Audit findings (verified in source)

1. There is no provider-only ask path. The only working AI path is `ui_task_start` →
   `agent::run`, which requires a Coding `Workspace`, project context, skills, a checkpoint
   snapshot, a tool nonce and approvals. The Phase 3R-4A audit forbids Study from using it.
   A new mode-gated Study request path is required before any chat UI can work.
2. `ChatMarkdown` supports paragraphs, headings, lists, quotes, tables and code. Links are
   plain text, and images are deliberately rendered as `[image: alt]` with no `src`, so no
   network request. There is no math, SVG or gallery support. Rich rendering is missing
   infrastructure, not a style gap.
3. Settings is one global modal with ten tabs, and `App` mounts it only in Coding mode. Study
   Mode has no Settings entry point at all. There is no mode-aware tab list and no Study
   settings group. This is the settings-parity gap.
4. Study has no Rust command surface; its record is WebView `localStorage` under
   `neelima.study.v1`, with no conversations or messages.
5. `tauri.conf.json` bundles NSIS only, and `src-tauri/gen` has no `android` or `apple`
   project. No mobile target exists to verify, so no mobile acceptance can be claimed.
6. `Composer.tsx` (887 lines) and `Chat.tsx` are bound to the Coding store and context. Their
   interaction patterns are reusable; the components are not.

### Decisions recorded

- One application, one provider runtime, one request lifecycle; a separate mode-gated Study
  request path assembles only Study context.
- Study owns its conversations and domain data in app data; Coding history is untouched.
- The conversation is the primary surface; Study Home, library, reader, practice and settings
  are supporting destinations that keep the conversation alive.
- One settings system: a Study tab plus a mode-aware tab list, not a second modal.
- Recorded checkpoint order changes: Study-1 sub-checkpoints 1A–1F (conversation foundation)
  now precede Study-2. History is preserved; the change is stated, not hidden.

### Documents

- New: `docs/study/STUDY-CONVERSATION-ARCHITECTURE-2026-12-14.md` — audit, target information
  architecture, desktop and mobile layouts, settings mapping, data ownership, security rules,
  dependency graph, checkpoint mapping and the 20 acceptance tests mapped to checkpoints.
- `NEELIMA_ROADMAP.md`: development direction and Study-1 sub-checkpoint table added; the
  earlier Study-0..Study-9 entries are unchanged.
- This log entry.

### Not done, on purpose

No chat UI, no study command, no store move and no settings tab were built. The engine must
work first; a composer without a working answer would be the nonfunctional prototype the
direction forbids.

### Next

Owner review of the proposal, then Study-1C (Rust Study request path), 1D (conversation model
and store with migration), 1E (conversation surface), 1F (settings parity).

---

## 2026-12-14 — Study foundation cleanup (C1–C3) and Sound effects layout

**Type:** application source change, tests, native verification. No version bump,
no Rust command surface, no PDF reader, no AI feature.
**Starting state:** branch `checkpoint/3s4b-closure`, HEAD `f9e173e`, version 0.6.23.

### C1 — unused Study mode state removed

- `ui/src/modeState.ts`: `ModeSessionState.study` removed, including its
  initialiser. It was never written after creation; `StudyMode` kept its route
  in local state, so the prop always carried a null `subjectId`.
- `ui/src/components/StudyMode.tsx`: the `study` prop and its route lookup are
  gone; the surface starts on the overview.
- `ui/src/App.tsx`: passes no `study` prop.
- `ui/tests/mode-state.test.js`: the assertion that pinned the slice now
  asserts the opposite contract - the mode state holds only `activeMode` and
  `coding`, and no `study` key exists.

### C2 — Study store folded into the surface

- `ui/src/study/studyStore.ts` now exports only `readStudyData()` and
  `writeStudyData(data)`. The module singleton, the listener set,
  `subscribeStudyData` and `useStudyData` are deleted.
- `StudyMode` owns the record in `useState` and writes through `update`, which
  writes storage once per change and returns the validated value.
- `PracticeLoop` takes an `onChange` callback instead of importing a writer, so
  exactly one component holds the live record.
- Preserved: subject management and colours, material import and paste, timer
  start/pause/resume/discard/save, stale-timer recovery, notes, session history,
  statistics, validation, duplicate-name refusal and delete cascades.

### C3 — one document text limit

- `MAX_DOCUMENT_TEXT` is now 24,000 characters, matching
  `attachments.MAX_ATTACHMENT_TEXT_CHARS`.
- Text saved under the earlier 60,000-character limit is still read at that size
  (`MAX_STORED_DOCUMENT_TEXT`), so lowering the limit does not cut existing
  material. Only new text is held to 24,000.
- `addDocument` refuses text over the limit with a clear message instead of
  slicing it.
- `attachments.ts` exposes `extractAttachment()`, which reports `truncated`, so
  a PDF, DOCX or text file longer than the extractor limit is refused and
  explained instead of imported as a prefix. `extractAttachmentText()` keeps the
  previous return value for the Coding attachment path, so that path is
  unchanged.
- The import card states the character limit; the paste field counts characters
  and is bounded by the same number.
- New tests: exact-limit material accepted, over-limit refused with no record,
  30,000-character legacy material read whole, extraction truncation flag on a
  small file, a large file and an exact-limit file.

### Sound effects page — real cause found and layout changed

The page was still broken because `themeStyles.css` sets
`:root[data-style="…"] #app .settings-block` to a 190 px + 1fr grid and loads
*after* `styles.css`. The earlier sound rules had equal specificity, so the theme
rule won and every tile returned to two columns with the copy in the narrow rail
and the controls crushed beside it. The earlier layout probe missed this because
its test page had no `data-style` attribute.

- The page is now a single stacked column: Sounds, Event sounds, Sound folder.
- Every sound rule is scoped `#app .settings-panel > section.sound-settings …`,
  which is one element more specific than the theme rule, so it wins on any
  theme style.
- The bento spans, the 1000 px two-column rules and the 700 px one-column rule
  are deleted; the stack is the only layout.
- On/Off stay side by side inside their tile; volume, event selects and folder
  controls take the full tile width.

### Verification (this pass)

- `npm --prefix ui run build` exit 0 (also after the CSS change).
- `node --test ui/tests/study-data.test.js` 20/20 pass.
- `node --test ui/tests/attachments.test.js` 5/5 pass.
- `node --test ui/tests/mode-state.test.js` 8/8 pass.
- `npm run test:ui` 660/660 pass, exit 0, both before and after the CSS change.
- `npm run legal:check` exit 0 (no dependency change).
- Rust unchanged; no Rust test run needed.
- Native run: `tauri build` exit 0, then the release exe was driven over CDP to
the real UI. Sound page measured in the running window: panel 828 px, three
tiles all 760 px wide, stacked at y = 217, 459, 901, `display: flex`, no
horizontal overflow; On/Off 359 px each, four selects 649 px each.
- Study run in the same window: subject created, card added, Practice on a
subject with nothing due showed "Nothing is due yet. This round takes every
card." and started a full round; the round finished after one grade and offered
Save only because it had reviewed a card.
- Screenshots: `docs/screenshots/neelima-0623-sound-stacked.png`,
  `neelima-0623-study-home.png`, `-study-subject.png`, `-study-cards.png`,
  `-study-practice-prompt.png`, `-study-practice-answer.png`,
  `-study-round-finished.png`.

### Not verified

- Sound playback was not heard; only the layout was seen.
- The app was driven programmatically, not by hand. A person has not yet used
  the page.

---

## 2026-12-14 — v0.6.23 practice entry fix, cleanup and release

**Type:** application source change, documentation and a release build.
**Starting state:** branch `checkpoint/3s4b-closure`, HEAD `f9e173e`, version 0.6.22.

### Reported defect

Pressing Practice on a subject with no cards due opened the practice screen on
“Round finished” with 0 cards reviewed, and offered to save a session.

### Changed

- `ui/src/components/StudyMode.tsx`: one `openPractice` entry point. Nothing due
  starts a full round and says so; zero cards refuses and asks for a card. The
  review timer now starts here, once, and reuses a paused timer. Removed the
  timer-sync effect that only existed for the old in-round start. Card and paste
  drafts, and a pending delete confirmation, reset when another subject opens.
- `ui/src/study/PracticeLoop.tsx`: the round no longer touches the timer and no
  longer starts one on mount. Deleted the effect that pruned deleted cards from
  the queue (no card can be deleted while a round is open). A round with no card
  shows “Nothing to practise” and offers no save. Save appears only after one
  card was graded, and the screen says when the round is saved. Dropped a
  duplicated progress span.
- `ui/src/study/studyData.ts`: `CARD_BOX_DAYS`, `PRACTICE_DUE_LIMIT` and
  `PRACTICE_ALL_LIMIT` are internal; nothing outside the module used them.
- `ui/src/study/study.css`: card answers are no longer clipped to four lines.
- Version 0.6.23 in `Cargo.toml`, `src-tauri/Cargo.toml`,
  `src-tauri/tauri.conf.json`, `ui/package.json`, `ui/package-lock.json` and the
  `SettingsModal` fallback. `npm run legal:generate` refreshed
  `licenses.generated.ts` (it still carried 0.6.20 and lacked the PSF-2.0 entry).

### Checks

- `npm --prefix ui run build` exit 0.
- `node --test ui/tests/study-data.test.js` 18/18 pass.
- `npm run test:ui` 656/657. The one failure was
  `approval-announcements.test.js` “a newly pending approval is announced once”
  (2000 ms timeout). That file passes 10/10 when run alone; it does not touch
  Study code. Recorded as a flake, not fixed and not weakened.
- `npm run legal:generate` exit 0, then `npm run legal:check` exit 0.
- `CARGO_BUILD_JOBS=2 npm exec --prefix ui tauri build` exit 0, 6 min 10 s.

### Artifacts

| File | Size | SHA-256 |
| --- | --- | --- |
| `target/release/neelima.exe` | 12,975,104 B | `bdf040ab125a3ade4764616b2b6d66a2854b181ea2babab9812bf67aa7513795` |
| `target/release/bundle/nsis/Neelima_0.6.23_x64-setup.exe` | 5,281,343 B | `efcb861b6a26af2ade9bb69a95adcd22fcc57b1fb1c855450857fa8489b22f61` |

Built 2026-12-14 20:48:32 IST. The release executable was started for the owner
to try.

### Not verified

The practice screen was not clicked through by the agent. The owner is the first
to see the new entry-point behaviour in the running app.

---

## 2026-12-14 — Roadmap reconciliation and Study Mode formalisation

**Type:** documentation only. No application source, dependency, version, permission or
`.tmp/` evidence was changed. No commit, push, reset, clean, stash or branch switch.

**Starting state:** branch `checkpoint/3s4b-closure`, HEAD `f9e173e`, 120 changed or untracked
paths, 41,732 files in `.tmp/`, version 0.6.22 in `Cargo.toml`, `src-tauri/Cargo.toml`,
`src-tauri/tauri.conf.json` and `ui/package.json`.

### What was inspected

- Expected roadmap files `NEELIMA_ROADMAP.md` and `NEELIMA_WORK_DONE_LOG.md`: **neither
  existed**. Phase status was held in `docs/phases/README.md`, releases in `CHANGELOG.md`.
- Study implementation: `ui/src/study/studyData.ts`, `studyStore.ts`, `study.css`,
  `PracticeLoop.tsx`, `ui/src/components/StudyMode.tsx`, `ui/tests/study-data.test.js`.
- Mode architecture: `ui/src/modeState.ts`, `App.tsx` mode transitions, `ModeSelection.tsx`,
  `ui/src/components/GlobalContextMenu.tsx` (`data-platform`), `ui/src/platform.ts`,
  `ui/tests/mode-state.test.js`.
- Rust: `session_mode.rs`, `ui_mode_session_set` / `ui_mode_set_last` in `ui.rs`,
  `skill_author.rs` consent invalidation on a mode change.
- Design and platform: `verde.css` tokens, `study.css` and `styles.css` mobile rules,
  `workspace.css` dock band, `attachments.ts` (PDF/DOCX/text extraction limits).
- Records: `docs/phases/README.md`, `PHASE3R-4A-MODE-SELECTION-AUDIT.md`,
  `PHASE3S-CONSOLIDATED-IMPLEMENTATION.md`, `CHANGELOG.md`, the historical work log.

### Findings recorded

1. The four-phase sequence in the reconciliation brief (3R → 4 → 5 → 6) has no repository
   record. "Phase 4" already labels execution-security hardening in the Rust sources, and
   "Phase 6 packaging" appears once, in `scripts/package-windows.ps1`. Phase 5 has no record.
   No missing requirement was reconstructed; the phases are logged as unreconciled.
2. 3R-4E remains partial (native panel not re-run). 3S-5 remains in progress with local detach
   dry runs, export/import and 3S-6 not authorized.
3. `ModeSessionState.study` in `ui/src/modeState.ts` is never written outside its initialiser,
   so the `study` prop in `StudyMode` always receives a null `subjectId`. The route it appears
   to restore is held in local component state instead.
4. `ui/src/study/studyStore.ts` is an external store with a listener set and a hook, used by
   exactly two components. A plain `useState` in the Study surface keeps the same behaviour.
5. Sound settings CSS (`ui/src/styles.css:2171-2255`) is internally consistent and correctly
   scoped; no rule needs removal. It was not viewed in the running app this round.
6. No repository record defines an "Adaptive Design System 2.0". Study uses the existing Verde
   tokens, so this is not a blocker, but the name should not be used as if it were a record.
7. The Study foundation has no Rust command surface. Study data lives in WebView
   `localStorage` under `neelima.study.v1`, which will not hold PDF files or a real reader.

### Decisions

- Study Mode is formally established as a dedicated initiative with nine checkpoints
  (Study-1 to Study-9) and a completed Study-0 assessment. It begins ahead of its original
  planned position; the historical sequence is preserved, nothing renumbered.
- The checkpoints are proposed planning milestones. They are not accepted or implemented.
- The PDF viewer, highlighter and "explain this" feature are assigned to Study-3 and Study-4.
  They were not started, per the reconciliation brief.
- The proposed cuts C1 (remove the Study slice), C2 (replace the Study external store) and C3
  (align the two text caps) are written down and **not applied**.

### Documents created

- `NEELIMA_ROADMAP.md` — canonical roadmap, milestone state, sequencing conflicts, Study
  initiative with dependencies and acceptance criteria, desktop/mobile boundaries, security
  requirements, outstanding decisions.
- `NEELIMA_WORK_DONE_LOG.md` — this log.
- `docs/study/STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md` — fresh-eyes assessment, verified
  versus reported claims, proposed cuts, reader/tutoring design, risks.

### Checked in this round

- Read the files above. No build, test, native run or network request was made, because no
  application file changed.
- Previous round's evidence stands as reported: UI build exit 0, 657 UI tests passing, 18 of
  them Study data tests. Not re-run here.

### Not checked

- The Study surface and the sound page were not viewed in the running application.
- No native acceptance run exists for any Study screen.
- The installed application remains 0.6.22; no new build was made.

### Next

1. Owner decision on C1–C3.
2. Study-1: Rust Study boundary and app-data persistence with migration from
   `neelima.study.v1`.
3. Study-2, then Study-3 (reader and highlighter), then Study-4 ("explain this").
