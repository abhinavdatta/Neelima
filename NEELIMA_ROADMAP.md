# Neelima — Canonical Roadmap

**Created:** 2026-12-14 (roadmap reconciliation) · **Application version at creation:** 0.6.22
**Current application version:** 1.0.0 (2026-12-19)
**Owner:** Abhinav Datta
**Status of this document:** planning record. It does not accept a milestone by itself.

> This file is new. Before 2026-12-14 the repository had no canonical roadmap file: phase
> status lived in [`docs/phases/README.md`](docs/phases/README.md), delivery history in
> `CHANGELOG.md` and the dated project logs, and phase reports in `docs/phases/`. The prompt
> for this reconciliation named `NEELIMA_ROADMAP.md` and `NEELIMA_WORK_DONE_LOG.md`; neither
> existed. This file is the canonical roadmap from now on, and
> [`NEELIMA_WORK_DONE_LOG.md`](NEELIMA_WORK_DONE_LOG.md) is the running delivery log. Neither
> file replaces the older records, and no older entry is edited or removed.

## 1. Sources of truth

| Question | Record |
| --- | --- |
| What is planned, and in what order? | this file |
| What was delivered, when, with what evidence? | [`NEELIMA_WORK_DONE_LOG.md`](NEELIMA_WORK_DONE_LOG.md), `CHANGELOG.md`, dated project logs |
| What did a phase report accept? | `docs/phases/**` |
| What can the code do now? | the source tree; the assessment linked per initiative |

A report is evidence, not proof. This roadmap distinguishes **verified** (source, test or
named manual run inspected) from **reported** (stated in a record and not re-checked here).

## 2. Product roles

| Build | Role |
| --- | --- |
| Desktop | Coding Mode (workspace, agent, terminal, editor) and Study Mode |
| Android / iOS | Native Study Mode, and PC Coding Mode Remote (paired, later) |
| Any mobile build | never a full desktop Coding application |

Mobile must not initialise or expose: local agent execution, the desktop terminal,
arbitrary PC filesystem access, desktop process management, the desktop Resource Monitor,
or desktop build/development tooling. Mobile Study data is independent and must never
overwrite or reuse a desktop Coding workspace.

## 3. Recorded milestones and their true state

The repository records phases 0, 3Q, 3R and 3S. The sequence in the reconciliation brief
(Phase 3R → Phase 4 → Phase 5 → Phase 6) does **not** match those records; see §4.

| Milestone | State | Basis |
| --- | --- | --- |
| Phase 0 — spike and platform report | Accepted, closed | `docs/phases/phase-0/` |
| 3Q-2b | Accepted, closed | `docs/phases/README.md` |
| 3Q-4D — accessibility, focus, motion, terminal focus | Accepted, closed | `docs/phases/phase-3/PHASE3Q-4D-*` |
| 3R-1 startup audit, 3R-2 boot hardening, 3R-3 splash | Accepted | `docs/phases/phase-3/PHASE3R-1..3` |
| 3R-4A mode-selection audit | Accepted as an audit; no implementation | `PHASE3R-4A-MODE-SELECTION-AUDIT.md` |
| 3R-4B mode selection | Accepted | `PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md` |
| **3R-4E native acceptance** | **Partial** — execution-check mismatch fixed in source; the native panel was not re-run | `docs/phases/README.md` |
| 3S-4a, 3S-4b-5 | Accepted and closed (2026-11-22) | `PHASE3S-4B5-CLOSURE.md` |
| 3S-5 skills | **In progress** — patches 1, 1A, 1B and 5J detach accepted at code/test level; detach accepted in the native Windows app. Local detach dry runs, export/import and 3S-6 are **not started and not authorized** | `PHASE3S-CONSOLIDATED-IMPLEMENTATION.md` |
| 3S-6 | Not started; not authorized | same |
| Study Mode | **In progress**, unaccepted; see §6 and the assessment. Source features delivered up to v1.0.0 (see §5) are not a formal acceptance | `docs/study/STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md` |

No unfinished milestone is marked complete. A green build is not acceptance.

## 4. Sequencing reconciliation and conflicts

### 4.1 Conflicts found

1. **Phase numbering does not match the repository.** The brief lists Phase 3R → Phase 4
   (Safety and Recovery) → Phase 5 (Release Readiness) → Phase 6 (Original scope to be
   recovered). No repository record defines those four phases in that order.
2. **"Phase 4" already means something else in code.** `src-tauri/src/{agent,sec,exec,tools,
   protocol,providers,settings}.rs` use "Phase 4" for execution-security hardening
   (approval matching, command denylisting, path confining, bounds on model output), dated
   2026-10-23 in the historical work log. That is a different scope from "Safety and
   Recovery".
3. **"Phase 6" has one reference only.** `scripts/package-windows.ps1` says "Phase 6
   packaging". There is no recorded Phase 6 requirement list. Per the brief, no missing
   Phase 6 requirement is invented here; it stays **undefined** until the owner supplies it.
4. **Phase 5 has no record at all.** Release readiness is currently expressed only by
   `CHANGELOG.md` release entries and the legal/attribution pipeline.
5. **3R-4E is still partial** while later work (3S, Study) proceeded. This is a real open
   item, not a documentation gap.

### 4.2 Decision

- Historical sequence is preserved as recorded. Nothing is renumbered or deleted.
- Phase 4, 5 and 6 are recorded as **unreconciled** in this repository. Their scope must be
  confirmed by the owner before they are scheduled or claimed.
- **Study Mode development starts now**, ahead of the originally planned position. The reason
  is that the Study foundation already runs in source and a large part of it (subjects,
  materials, sessions, timer, cards) is useful on its own and is the base for the Study
  checkpoints in §6.
- Starting Study does **not** accept 3R-4E, 3S-5 or 3S-6, and does not close them.

## 5. Development direction

1. Finish and formally assess the existing Study foundation (Study-0) before new Study scope.
2. Proceed Study-1 → Study-9 checkpoint by checkpoint, each with explicit acceptance.
3. 3R-4E native re-run and the 3S-5 remaining items stay open and owned separately.
4. No Phase 4/5/6 work is scheduled until their scope is confirmed.
5. **Conversation-first correction (2026-12-14):** Study Mode is a conversational learning
   workspace. The conversation is the primary surface; subjects, materials, the timer,
   flashcards, quizzes and revision become supporting workspaces. The recorded order changes:
   the conversational foundation (Study-1 sub-checkpoints) comes before Study-2. Proposal:
   [`docs/study/STUDY-CONVERSATION-ARCHITECTURE-2026-12-14.md`](docs/study/STUDY-CONVERSATION-ARCHITECTURE-2026-12-14.md).
   The proposal is **awaiting review**; no UI change is authorized by it.

### Design system and Windows installer status (recorded 2026-12-17)

- `docs/design-system/` is a design reference set, not a roadmap milestone. No repository
  record defines "Adaptive Design System 2.0".
- Read-only DS-0 / Appearance-1 reconciliation was completed against `main` at `fa67936`
  (v0.8.5). Report:
  `docs/audits/appearance-1/DS-0-APPEARANCE-1-RECONCILIATION-2026-12-17.md`. It records the
  baseline, contradictions, platform capability matrix and proposed Appearance-2 steps.
- Windows installer Stage 5A was approved and implemented on 2026-12-17: installer-only
  branding assets, dark Verde MUI2 palette and header, a copied Tauri NSIS template, local
  links to the draft legal documents, optional shortcut controls and explicit uninstall data
  wording. `INSTALLER_GUIDELINES.md` records the normative rules and working map. Local
  NSIS build exit 0.
- **Not accepted yet:** native Windows install/upgrade/uninstall checks are unverified;
  legal documents remain drafts pending legal review; fully custom progress/step pages remain
  a proposal; no new theme id or Appearance-2 work is approved.

### Release 1.0.0 status (recorded 2026-12-19)

- **Version:** 1.0.0 in the Cargo, Tauri and UI manifests; `CHANGELOG.md` adds the v1.0.0
  entry and keeps v0.8.5 and earlier entries; Settings → About labels the build
  **Beta (stable)**. The release label does not by itself accept any milestone in §3.
- **In the uncommitted working tree (code/test level, not accepted here):** Study PDF
  screenshot capture with annotations, crop, clipboard copy, PNG/JPG save and AI attachment;
  document highlighter; Settings → Shortcuts; provider model catalogue with refresh/probe and
  per-mode model choice; Study reader fixes (text selection on non-PDF surfaces, clamped
  panel widths with auto-heal, 5,000-paragraph plain-text limit with chunked rendering and
  truncation notice, DOCX style map and limits tooltip); Coding rail collapse button removed
  (Study navigation hide/show kept); Developer Mode Features tab; screenshot sources listed
  in Open Source.
- **Still open:** Study-0 owner acceptance; persistence of highlights across restart and
  citation/grounding work in Study-3 and Study-4; Study-6 notes/question banks/quizzes;
  Study-7 math/diagrams; Study-9 native and mobile acceptance (no Android/iOS targets in
  tree); 3R-4E native re-run; 3S-5 remaining items; legal review of Privacy and Terms;
  native manual verification of the 1.0.0 features and the Stage 5A installer.

### Study-1 sub-checkpoints (proposed, awaiting review)

| ID | Scope | State |
| --- | --- | --- |
| 1A | Architecture audit: Coding chat, provider runtime, settings, storage, platform | Done (read-only) |
| 1B | Information architecture and design approval | Proposed |
| 1C | Mode-gated Rust Study request path (provider assembly, answer, errors) | First cut: `ui_study_ask` (API and local models, Study mode only); single reply, no token streaming yet |
| 1D | Conversation model, Study store and `localStorage` migration | First cut: conversations, messages, notes and PDF page count in the Study record; Rust `StudyStore` and migration still open |
| 1E | Conversation surface: sidebar, transcript, composer | First cut: sidebar, reader tabs and PDF/text reader, Ask/Notes/Details/Related panel, permanent conversation; streaming and highlights open |
| 1F | Settings parity: one modal, mode-aware tabs, Study settings group | First cut: Settings opens in Study and hides Context, Skills, Developer; Study tab still open |

Study-2 now follows 1E. Study-4 owns grounding and citations; the mode switch itself ships
with 1E. A shared rich-content renderer (images, SVG, math) is a dependency for Study-7 and is
not implemented.

## 6. Study Mode initiative

**Status:** proposed initiative. Checkpoints are planning milestones, not accepted work.
**Detail and evidence:** [`docs/study/STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md`](docs/study/STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md)

### Study-0 — Foundation assessment (current)

- **Scope:** audit the delivered Study foundation, the mode wiring and the sound-settings CSS
  fix; decide what is kept, what is cut, and what must exist before Study-2 starts.
- **Status:** assessment done; cuts C1-C3 applied and verified in the running application
  on 2026-12-14. **Not formally accepted**; owner acceptance is outstanding.
- **Completion criteria:** owner accepts the foundation as the Study-1 base.

### Study-1 — Architecture and Isolation (sub-checkpoints above)

- **Scope:** independent Study state and persistence; subject, document, card and session
  models; Rust-side authorization and capability boundaries; separation from Coding
  workspaces, tasks, terminals and approvals; shared provider configuration without a second
  provider stack.
- **Dependencies:** Study-0 accepted.
- **Implementation:** Study-owned Rust state and a Study command surface; no reuse of
  `ui_task_start`'s coding tool loop; one provider runtime shared by both modes.
- **Security:** Rust rejects Study commands unless the runtime mode is `study`; Study
  commands cannot read a Coding workspace; no tool execution.
- **Persistence:** Study data in app data with a versioned schema and a migration path from
  the current WebView `localStorage` record `neelima.study.v1`.
- **Offline:** all Study state operations work with no network.
- **UI/UX:** no visible change beyond reliability; no second theme or component system.
- **Automated tests:** Rust authorization tests (wrong mode, wrong WebView), schema
  migration and round-trip tests, UI tests for the store boundary.
- **Manual native acceptance:** open Study, add a subject, close and reopen the app, confirm
  the data returns; confirm Coding data is untouched.
- **Completion criteria:** all of the above verified on Windows native, with mode checks in
  Rust and not only in the UI.

### Study-2 — Subject and Material Management

- **Scope:** create, rename and delete subjects; a persistent material library; PDF, DOCX,
  TXT, Markdown and other approved formats; metadata; import validation and error handling.
- **Dependencies:** Study-1.
- **Implementation:** subject editing (today only create/delete); library records with file
  identity; format allow-list; size and page limits.
- **Security:** imports validated in Rust; file paths confined; no arbitrary filesystem read.
- **Persistence:** PDF bytes stored under app data, not in `localStorage`.
- **Offline:** import, list and delete work offline.
- **UI/UX:** library list, empty states, per-format errors, keyboard and touch parity.
- **Automated tests:** format allow-list, oversize, corrupt and encrypted PDF, duplicate
  import, delete cascade.
- **Manual native acceptance:** import one PDF, one DOCX and one Markdown file; reopen the
  app; confirm each is present, readable and deletable.
- **Completion criteria:** a material survives restart and can be read; invalid imports fail
  with a clear message and no partial record.

### Study-3 — Document Reader and Intelligence

- **Scope:** PDF and textbook reader; document indexing; local text extraction and OCR;
  retrieval and search; page and section identity; source-grounded retrieval.
- **Dependencies:** Study-2.
- **Implementation:** page renderer (`pdfjs-dist` is already a dependency for text
  extraction), persistent extracted text with page numbers, local index, OCR as an explicit
  optional step, reader tools (highlight, note, search, jump to page).
- **Security:** rendered content is untrusted; no remote fetch of the document; no script
  execution from the file.
- **Persistence:** highlights and notes keyed by document id and page, versioned.
- **Offline:** reading, highlighting, search and retrieval work offline. OCR may need a local
  model; it must degrade honestly.
- **UI/UX:** readable page scaling, high-contrast and reduced-motion paths, 44 px touch
  targets, keyboard-only highlighting.
- **Automated tests:** page text mapping, highlight geometry round trip, search result
  citation, corrupt page, scanned page without text.
- **Manual native acceptance:** open a real textbook PDF, highlight a passage, close and
  reopen, confirm the highlight returns on the same page and position.
- **Completion criteria:** a highlighted passage keeps its page and text identity across a
  restart, and search returns a source location that opens.
- **Note:** the requested PDF viewer with a highlighter belongs to this checkpoint.

### Study-4 — AI Tutoring

- **Scope:** explanations grounded in selected material; context-aware tutoring; page and
  section citations; explicit refusal to answer when the material does not support the
  answer; local model support and optional consent-based cloud reasoning; offline-first where
  practical.
- **Dependencies:** Study-1 (mode-scoped request envelope) and Study-3 (page identity).
- **Implementation:** a Study request path separate from the coding agent loop; prompt built
  from the selected excerpt plus its citation; provider choice shared with Settings.
- **Security:** the user sees the exact excerpt before it is sent; no workspace, task,
  terminal or skill context is attached; every send is an explicit action.
- **Persistence:** the request and its answer are saved with the citation; nothing is sent
  automatically.
- **Offline:** local model works offline; cloud is optional and unavailable offline.
- **UI/UX:** "explain this" from a highlight; the answer shows the document title, page and
  the quoted passage; a clear "not in your material" state.
- **Automated tests:** excerpt assembly, citation correctness, missing-citation refusal,
  consent gate, offline refusal, no network on view or highlight.
- **Manual native acceptance:** highlight a paragraph, explain it with a local model, confirm
  the answer quotes the right page; repeat with a passage that has no answer in the material
  and confirm the honest refusal.
- **Completion criteria:** every tutoring answer cites a page that exists, and unsupported
  answers are labelled, not invented.

### Study-5 — Learning Modes

- **Scope:** Exam Mode (answer only from the supplied material, citations required, no
  unmarked outside information), Study Mode (teaching, step-by-step, examples), Hybrid Mode
  (material first, outside knowledge only when clearly marked).
- **Dependencies:** Study-4.
- **Implementation:** one request contract with a mode field; a visible label for any
  outside-information content; per-mode saved preference.
- **Security:** the mode label is enforced in Rust at request time, not only in the prompt.
- **Persistence:** mode choice per session; the label is stored with each answer.
- **Offline:** all three modes work with a local model; cited retrieval is local.
- **UI/UX:** a mode switch that says what each mode will and will not use.
- **Automated tests:** exam mode never emits an uncited claim in tests; hybrid marks outside
  content; study mode keeps citations.
- **Manual native acceptance:** ask the same question in all three modes and compare the
  citations and the outside-information labels.
- **Completion criteria:** the three modes behave differently in a way the user can see, and
  Exam Mode never presents outside knowledge as material content.

### Study-6 — Notes and Assessment

- **Scope:** notes and annotations; question banks; question-to-source mapping; practice
  tests; quizzes; answer evaluation and explanations.
- **Dependencies:** Study-3 and Study-4. **Partly delivered:** cards with a practice loop
  (flashcard / typed-answer question, spaced boxes) exist; notes, question banks, tests,
  quizzes and answer evaluation do not.
- **Implementation:** question records that carry a source reference; quiz session records;
  evaluation through Study-4 with citations.
- **Security:** user answers and notes stay local unless the user asks for an explanation.
- **Persistence:** notes, question bank and attempts are versioned and survive restart.
- **Offline:** authoring, practising and grading by hand work offline; AI evaluation is
  optional.
- **UI/UX:** reuse the existing practice loop and card model; no second card system.
- **Automated tests:** question-to-source mapping, attempt history, quiz scoring, delete
  cascade.
- **Manual native acceptance:** build a five-question quiz from one chapter, take it, restart
  the app, confirm the attempt and the source links.
- **Completion criteria:** every question points at a source location, and an attempt is
  reproducible after a restart.

### Study-7 — Technical Learning

- **Scope:** equation rendering, LaTeX, circuit diagrams, block diagrams, educational
  illustrations, subject-specific explanations.
- **Dependencies:** Study-3 (rendering) and Study-5 (explanations).
- **Implementation:** one math renderer and one diagram approach, chosen with a licence
  check; no second animation framework.
- **Security:** rendered input is untrusted; no remote asset loading.
- **Persistence:** formulas and diagrams are stored as text/source, not images only.
- **Offline:** local rendering only.
- **UI/UX:** readable in light, dark and forced-colours; reduced-motion safe.
- **Automated tests:** LaTeX rendering, malformed input, diagram fallback text.
- **Manual native acceptance:** open a page with equations and a circuit diagram; confirm
  legibility at 100 % and 150 % scale.
- **Completion criteria:** equations and diagrams render offline and never break the reader.

### Study-8 — Revision and Analytics

- **Scope:** schedules, revision planning, progress, subject-wise analytics, session
  statistics, learning history, practice performance.
- **Dependencies:** Study-2 and Study-6. **Partly delivered:** session records,
  all-time/7-day totals, per-subject totals, card due counts.
- **Implementation:** extend the existing statistics rather than a second tracker.
- **Security:** analytics are local; no telemetry.
- **Persistence:** derived from stored sessions and attempts; no duplicate counters.
- **Offline:** fully offline.
- **UI/UX:** readable charts with text alternatives; no colour-only meaning.
- **Automated tests:** week window, timezone edge, empty history, large history.
- **Manual native acceptance:** record several sessions across days and confirm the totals
  and the plan match the history.
- **Completion criteria:** every number on screen can be derived from stored records.

### Study-9 — Cross-Platform Acceptance

- **Scope:** desktop Study Mode; Android-native and iOS-native Study Mode; touch interfaces;
  import and persistence validation; offline testing; accessibility and reduced-motion
  testing; regression testing.
- **Dependencies:** Study-1 to Study-8.
- **Implementation:** mobile builds expose Study only; the mobile dock, safe-area insets and
  `data-platform` rules are verified on device.
- **Security:** no desktop capability is initialised on mobile; PC remote access needs
  pairing, authentication, authorization and revocation (not in scope here).
- **Persistence:** Study data survives app backgrounding and restart on each platform.
- **Offline:** full Study use with no network; cloud explanation clearly unavailable.
- **UI/UX:** touch targets, safe areas, keyboard avoidance, large text, reduced motion.
- **Automated tests:** platform detection, layout contract tests, persistence round trip.
- **Manual native acceptance:** one run on Windows, one Android phone, one Android tablet and
  one iPhone, each with import, read, highlight, explain and restart.
- **Completion criteria:** every listed platform passes its manual run; a build alone is not
  acceptance.

## 7. Desktop and mobile capability boundaries

| Capability | Desktop Coding | Desktop Study | Mobile Study |
| --- | --- | --- | --- |
| Local agent execution | yes | no | no |
| Desktop terminal / PTY | yes | no | no |
| Arbitrary PC filesystem | confined workspace | Study library only | Study library only |
| Desktop process / Resource Monitor | yes | no | no |
| Study library, reader, highlights | no | yes | yes |
| Local model or consented cloud reasoning | yes | yes (Study-4) | on-device only when proven |
| PC Coding Mode Remote | — | — | later, paired only |

## 8. Security and isolation requirements (Study)

1. The runtime mode is authority, not the visible surface; Study commands are refused unless
   the mode is `study` and the caller is the `ui` WebView.
2. Study never calls the coding task path, tools, skills, approvals or workspace resolver.
3. Imported documents are untrusted input: validate in Rust, confine paths, bound size,
   never execute embedded content.
4. Nothing is sent to a provider without an explicit user action that shows the exact content.
5. Every tutoring answer carries its source; an unsupported answer is labelled.
6. Study data never writes Coding settings, workspace ids, task history or editor context.
7. Local data has a versioned schema and a documented retention and delete path.

## 9. Acceptance rules

A checkpoint is accepted only when all of these are recorded:

- scope implemented as written, with deviations listed;
- automated tests named and passing;
- the manual native run named, with the build identity and what was seen;
- security and persistence requirements checked, not assumed;
- known limitations stated;
- the owner accepts, and the acceptance names what was **not** verified.

A successful build, a passing unit test, or a written report alone is not acceptance.

## 10. Outstanding decisions

1. Scope of the brief's Phase 4, Phase 5 and Phase 6 (unrecorded in this repository).
2. Whether 3R-4E native re-run happens before or after Study-2.
3. Whether Study-1 moves Study data from `localStorage` to an app-data file now or after the
   PDF library exists (the assessment recommends: before Study-3).
4. Provider choice for Study tutoring: shared selection with Coding, or a separate Study
   preference (recommendation: shared configuration, separate per-mode selection).
5. OCR approach and its offline model, if any.
6. Mobile Study scope for the first release (recommendation: read, highlight, practise;
   tutoring only with an on-device path).
7. Who owns the PC Coding Mode Remote pairing design, and when it is scheduled.
8. Whether to accept the 2026-12-17 design-system reconciliation, approve an Appearance-2
   token-contract plan, and approve the Windows installer Stage 5B custom pages.
9. Which Study checkpoints (if any) the 1.0.0 features close, after the owner manual run
   named in `NEELIMA_WORK_DONE_LOG.md` (2026-12-19 entry).
10. Whether to approve the Conversational Interface 2.0 architecture proposal (§12, Gate C)
    and authorize implementation (Gate D). (2026-12-22: implementation for §12 is
    scheduled through the Core Completion programme, §14; the Gate C proposal remains
    the governing design document.)
11. Whether to accept the Browser Extension 2.0 Gate B audit (§13), review the Gate C
    architecture proposal (`docs/ext/EXT2-ARCHITECTURE-PROPOSAL-2026-12-22.md`,
    open questions Q1–Q7), approve the EXT-1..EXT-3 release-gate scope, and authorize
    implementation (Gate D). (2026-12-22: implementation for §13 is scheduled through
    the Core Completion programme, §14; the Gate C proposal and Q1–Q7 remain the
    governing design documents.)

## 11. Data Controls and portable conversations initiative (2026-12-20)

Status after the 2026-12-20 implementation round. Statuses follow the four-way
rule: **Implemented** (code + automated tests exist), **Partially implemented**
(works but with named gaps), **Designed but not implemented**, **Blocked by
provider limitations**.

### 11.1 Portable conversation archive (Implemented)

- Format `neelima-conversation-archive` v1 (`.nelarchive`, ZIP): `manifest.json`
  with per-member SHA-256, `manifest.sha256`, `conversations/<conversation_id>.json`
  (tasks + full transcripts, keyed by original task id), optional `study.json`.
- Writer: `src-tauri/src/datacontrols.rs` (`build_archive_members`,
  `write_archive_members`); exporter command `ui_data_export` (single,
  multi-select or all conversations + Study payload).
- Reader: full validation before anything touches the task store — manifest
  integrity, version gate (newer versions refuse with an update prompt), per
  member and total decompression caps (zip-bomb guard), exact-name member reads
  (zip-slip impossible), 32-hex id rules matching `history::valid_task_id`.
- Import: always re-keyed. Fresh task ids, fresh conversation ids, fresh
  transcript entry ids (from the live monotonic counter); `running` status
  coerced to `done`; every imported task carries `TaskMeta.import`
  (`ImportInfo { imported_at, archive, original_id, original_conversation_id }`)
  so the UI can badge imported history and deletion can target it.
- Import preview: `ui_data_import_preview` returns conversation-level
  summaries (tasks/messages/dates/provider + local-duplicate detection)
  before commit; the user selects which conversations to import
  (`ui_data_import_commit`). Duplicate imports are safe (fresh ids).
- Imported conversations are native: they render through the same Chat
  surface and rendering engine as live history, keep historical timestamps,
  ordering and the original provider label, and support copy, scroll,
  search (title/workspace), details and deletion. Historical provider/model
  identity is preserved in `TaskMeta.provider` — nothing regenerates or
  fabricates content, and no message is presented as generated by the
  currently selected model.
- Settings surface: **Settings → Data Controls** (Overview / Import / Export /
  Delete / Cloud accounts / Local archives), `ui/src/components/DataControlsPane.tsx`.
- Exports never contain settings, API keys, provider tokens or browser
  sessions; the writer reads only task metadata + transcripts (+ the optional
  Study chat payload handed over by the UI).

### 11.2 Unified Chat Rendering Engine (Implemented)

- `ui/src/rich/` is now the single rendering pipeline for chat content:
  Main Chat (`Chat.tsx` assistant entries), Study Mode desktop + mobile
  (`StudyAside.tsx`, `StudyMobileChat.tsx`), Study document reader
  (`StudyDocumentView.tsx`), streaming preview (`StreamPreview` via
  `RichMessage streaming`), and imported conversations (same transcript
  pipeline, no special-casing).
- Capabilities active: markdown subset, code blocks with copy + syntax
  highlighting (`ui/src/rich/highlight.ts`, pure tokenizer, no new npm
  dependencies), LaTeX subset (inline + display), sanitized SVG with
  Preview/Source, sandboxed HTML artifacts with Preview/Source + opt-in
  interactions (iframe `sandbox`, per-mode CSP, no Tauri internals),
  images with the shared lightbox (zoom/rotate/copy/save, Escape + arrows,
  focus trap), user pasted images clickable into the lightbox, standalone
  URLs as link cards with ON-DEMAND metadata fetch (`ui_link_preview`,
  SSRF-guarded, user-triggered; Neelima never contacts a linked site by
  itself), tables, charts, attachments.
- Tool calls, approvals, verdicts and diffs remain structural transcript
  cards; they are not message content and are intentionally not part of the
  renderer. The Legal pane keeps the plain `ChatMarkdown` renderer on
  purpose (static app-authored documents).
- Streaming: real provider stream data renders progressively through the
  engine with stable block ids (deterministic per content) and a streaming
  caret; the 6,000-character tail cap keeps long file-writing replies cheap.
  No artificial typing animation.
- Tests: `ui/tests/rich-engine-jsdom.test.js` (highlighter, normalization of
  every supported content type, id determinism, safeUrl allow-list, SVG
  sanitization, sandboxed iframe, link card, lightbox, oversized-input
  degradation, imported-message normalization); `ui/tests/chat-jsdom.test.js`
  updated to the engine DOM and extended with copy-failure reporting.

### 11.3 Cloud storage integrations (Partially implemented)

Implemented in `src-tauri/src/cloud.rs` + commands in `commands_data.rs`:

- **Google Drive** (Implemented): OAuth 2.0 installed-app PKCE with loopback
  redirect (`http://127.0.0.1:<ephemeral port>`), scope limited to
  `drive.file` (app-created files only), upload (multipart, tagged
  `neelimaExport=v1` via appProperties), list, download, share link
  (anyone-reader), revoke anonymous permissions, delete. Refresh-token flow
  implemented. The user supplies their own OAuth client ID (created in
  Google Cloud Console) — Neelima never ships or invents credentials.
- **Dropbox** (Implemented): OAuth PKCE with offline access, files upload to
  `/Neelima Exports` (overwrite mode), list (folder pagination), download,
  public share link (create or reuse), revoke shared link, delete.
- **OneDrive** (Partially implemented): OAuth device-code flow, Graph API
  upload sessions (4 MiB chunks), list, download, anonymous view link,
  revoke anonymous permission, delete. Account email + refresh implemented.
  Marked partial because it has not been exercised against a live tenant.
- **TeraBox** (Blocked by provider limitations): links are detected and
  reported as a limitation — no verified public API for authenticated
  download/upload/sharing of arbitrary user files, and undocumented
  endpoints are out of scope. The UI offers the normal fallback: download
  manually, import from the file.
- Token storage: DPAPI-encrypted (`cloud-tokens.json` in the config dir,
  same mechanism as API keys); non-Windows builds refuse token storage
  rather than persisting plaintext. Tokens are never returned to the
  webview, written into exports, or logged; the UI sees only a redacted
  connection view.
- Network security (all cloud traffic): HTTPS-only, DNS pre-resolution with
  non-public answer rejection + address pinning, no system proxy, redirects
  followed manually with per-hop re-validation, response caps, content-type
  checks (a provider webpage is refused — a page is not a download).
- Share-link import (Implemented for Drive/Dropbox/OneDrive public links):
  provider detection, Drive interstitial replay, Dropbox `dl=1` conversion,
  OneDrive `shares/u!…` API, both as pasted links and (via
  `ui_cloud_import_from_url`) as part of the import wizard. Private links
  work through a connected account for downloads (`files.get?alt=media`,
  `/files/download`, Graph item content); unauthenticated private links fail
  with a clear "connect your account" message.

### 11.4 Cloud export management + deletion (Implemented)

- Local archive management: list (integrity + counts + SHA-256), reveal,
  delete, re-import; archives live in `app_data/exports/`.
- Cloud management: list Neelima-managed exports per connected account
  (stable provider file ids — never filename-only), upload from Local
  archives with optional share link, download back into Local archives,
  delete with provider confirmation reported explicitly
  (`{ deleted, provider_confirmed }` — never claims success without the
  provider's answer), revoke sharing access (Drive permissions, Dropbox
  links, OneDrive anonymous permissions).
- Deletion controls: conversation-scoped delete (all tasks sharing the
  conversation id), explicit wipe ("DELETE ALL" typed confirmation), local
  archive delete, cloud delete. Deletion results report successes, missing
  resources and failures separately; partial failure never silently retries.
- Data ownership: a cloud export is a copy, not a live sync. Editing or
  deleting a local conversation never modifies previously exported archives.
  Automatic synchronization is not implemented (deliberately — it would be
  a separate opt-in initiative with conflict rules).

### 11.5 Designed but not implemented

- **Windows deep-link protocol registration** (`neelima://` or `web+neelima:`
  handler opening the import wizard): the flow is designed (single-instance
  already focuses the window; the import wizard accepts a URL), but
  registration belongs in the NSIS installer template and needs a native
  Windows run to verify. Requires installer change + manual acceptance.
- **Automatic cloud synchronization**: intentionally not built (see 11.4).
- **In-app OAuth client provisioning**: users must create their own provider
  OAuth client IDs; provisioning them for all users would require a
  Neelima-operated backend, which the architecture explicitly avoids.

### 11.6 Verification state (2026-12-20)

- Rust: `datacontrols.rs` + `cloud.rs` pure-logic suites — 26/26 passing
  (roundtrip, re-keying, status coercion, tamper refusal, version gate,
  foreign ZIPs, duplicate imports, delete grouping, traversal refusal,
  PKCE/authorize/token/device-code parsing, Drive confirm-form parsing,
  Dropbox/OneDrive link conversion, disposition filenames, metadata
  extraction, token-file redaction). Harness: `/tmp/dc-check` equivalents
  documented in the work-done log (Tauri linkage cannot be compiled in the
  Linux sandbox; command glue reviewed against the ACL checks below).
- UI: `npm run test:ui` — 691/691 passing (includes the new 7-test rich
  engine suite and the updated chat suite); `npm run build` (tsc + vite)
  green.
- ACL: `tests/acl_coverage.rs` parser updated for multi-module command
  registration (`commands_data::*`, `screenshot::*`); lib.rs and
  permissions/app.toml verified in lock-step (126 registered, 125 granted,
  `native_host_pipe_path` exempt by design).
- Not verified in this environment: native Windows run, live OAuth against
  real Google/Microsoft/Dropbox tenants, installer packaging. These need the
  owner's manual run per §9 before any checkpoint is accepted.

### 11.7 Settings integration: merged sections and Data Controls UI rebuild (Implemented, 2026-12-20)

- Settings rail reduced 12 → 9 tabs. **Local models** is now a third Providers
  sub-tab (Provider sessions / API providers / Local models); **Data Controls** renders
  inside the Safety pane under a "Data controls" divider (tab relabeled
  **"Safety & Data"**); **Keyboard shortcuts** is a third About sub-tab
  (Overview / Changelog / Keyboard shortcuts). No pane content or setting was dropped;
  `neelima:settings-open-tab` deep links keep working and accept a `subTab`.
- The Data Controls pane presentation was rebuilt (command layer untouched): pill
  section nav, one card per job, and cloud providers as full-width status cards.
  Cloud accounts sits three sections into the pane instead of being the last sub-tab.
- TeraBox is now an explicit dashed **"Link import only"** card in Cloud accounts
  (honest provider limitation — no verified public API, no invented endpoints),
  consistent with §11.3; previously it existed only as an Import footnote.
- Verification: `tsc --noEmit` + `vite build` green; `npm run test:ui` 703/704 (the
  one failure is the legal-inventory regeneration check, which needs the Rust
  toolchain absent from the delivery sandbox — environmental, unrelated); new
  `Merge-1` jsdom test guards the merged rail and pane reachability. Native Windows
  acceptance still pending per §9.

## 12. Neelima Conversational Interface 2.0 — Unified Hybrid Chat Experience (proposed, 2026-12-22)

**Status:** proposed standalone initiative, recorded 2026-12-22. **All milestones are
NOT STARTED.** Nothing in this section authorizes source-code implementation: code work
begins only after the owner grants Gate D (§12.6). This initiative is deliberately
**not** part of Adaptive Design System 2.0 (which itself has no canonical record in this
repository, see §5) and **not** part of the Study initiative (§6). The brief also
requires that proposed / designed / implemented / tested / accepted are never treated as
interchangeable statuses.

Source: owner-directed Conversational Interface 2.0 brief (2026-12-22), including the
CI-11 Conversation Export and Document Generation addendum (added after CI-10 by the
same brief).

### 12.1 Objective

Redesign the entire conversational interface around a **unified hybrid experience** in
which the user can immediately distinguish:

1. what Neelima is **saying** — normal user and assistant messages;
2. what Neelima is **doing** — thinking status, request processing, tool and agent
   activity, file operations, search, provider/model operations, background tasks;
3. what Neelima needs **permission** to do — approval and authorization requests.

Today these share one conversational stream with insufficient visual distinction. The
redesign is architectural and functional, not a CSS makeover. It follows the existing
Neelima design foundation (Verde palette, design tokens, Liquid Glass and Material 3
Expressive principles, motion system), must feel native to Neelima, and must not
reproduce another application's interface wholesale.

### 12.2 Scope

- **Normal conversation** — clear user/assistant presentation, message grouping, full
  rich rendering through the shared engine (markdown, code with highlighting, LaTeX,
  images and galleries, sanitized SVG, link previews, tables, charts, attachments);
  contextual message actions (copy, edit, regenerate, retry, share, branch, delete where
  supported) that appear contextually rather than cluttering every message; no
  unnecessary decorative card around every response; message identifiers, conversation
  relationships and persistence contracts preserved.
- **Thinking and activity interface** — a collapsible activity panel/timeline covering
  thinking status, request processing, tool selection and execution, file
  inspection/creation/modification, search, provider operations, background tasks,
  progress and completion/failure; per-item type, description, status (queued, running,
  waiting, completed, failed, cancelled), timestamps where useful, expandable details;
  consecutive related activity grouped into an expandable timeline; clean summary by
  default, no raw internal log dumps in the conversation; the panel remains inspectable
  after execution finishes. Only permitted reasoning summaries, execution plans, tool
  activity and progress that the provider and application are allowed to expose may be
  shown. Private chain-of-thought is never exposed; thinking activity is never invented
  when the execution system has not supplied it.
- **Permission and authorization interface** — dedicated approval cards that never look
  like ordinary assistant messages, stating what Neelima wants to do, why, which
  resource or file is affected, potential consequences, reversibility where known, and
  state (pending, approved, denied, expired, cancelled, execution completed/failed);
  approve and deny controls, plus approve-once / defined-scope **only where the existing
  authorization architecture supports it**; never blanket approval or broader
  permissions; controls connect to the actual Rust authorization system — a visual
  approval never simulates authorization and the frontend never bypasses security
  checks; cards remain correctly represented across conversation reopen, application
  restart, navigation, execution resume, denial and expiry.
- **Unified conversation rendering architecture** — one consistent presentation system
  across Main Chat, Coding Mode, Study Mode (desktop and mobile), conversation history
  and imported conversations; no second independent rendering implementation; the
  architecture distinguishes user messages, assistant messages, activity events,
  permission requests, tool results, system events, errors/warnings and structured
  content using strongly typed, discriminated presentation models; presentation
  concerns stay separate from execution, authorization and persistence logic; events
  are not forced into normal chat-message data structures; existing conversation data
  and compatibility preserved; no breaking transcript migration without an explicit
  migration plan approved by the owner.
- **Conversation state and lifecycle** — visible distinction of idle, generating,
  thinking, executing, waiting-for-permission, waiting-for-provider, completed, failed
  and cancelled; model-response state never confused with agent-task state (an
  assistant message can finish while a tool operation still runs); correct behaviour
  under rapid successive messages, multiple tool calls, streaming, interrupted
  generation, permission delays, navigation, conversation switching, application
  restarts and agent recovery; no duplicated messages or activity entries, no incorrect
  ordering, no stale execution indicators.
- **Composer** — existing functionality preserved (model and provider selection,
  attachments, file context, slash commands, tool controls, send/stop, keyboard
  interactions, Coding and Study capabilities); composer visually separate from the
  timeline; no overlap of composer and conversation content in any layout state
  (long responses, expanded panels, permission cards, attachments, mobile keyboard).
- **Desktop and mobile adaptation** — designed for the actual available viewport, not
  scaled down: comfortable reading width, expandable activity panels and contextual
  controls on desktop; compact layout, touch-friendly controls, properly adapted
  activity panels, readable permission cards, no horizontal overflow, keyboard and
  safe-area handling on mobile; no desktop-only functionality on mobile surfaces where
  unsupported; existing platform boundaries (§2, §7) respected.
- **Motion** — Material 3 Expressive-inspired motion through Neelima's existing motion
  system for activity expansion/collapse, message appearance, streaming indicators,
  permission-card appearance, approval/denial state changes, contextual actions,
  composer interaction and navigation; motion communicates state changes rather than
  decorating; respects reduced-motion preferences; no unnecessary continuous animations,
  no expensive layout recalculations, stable scrolling, no flicker during streaming.
- **Accessibility** — keyboard navigation, visible focus indicators, screen-reader
  labels, correct semantic roles, appropriate announcement of important state changes,
  accessible permission controls, sufficient contrast, reduced-motion support,
  appropriate touch-target sizes; permission requests understandable without relying on
  colour.
- **Performance** — no regressions in large-conversation rendering, long transcripts,
  streaming updates, activity timeline updates, repeated markdown parsing, syntax
  highlighting, image rendering, scroll performance or component re-render frequency;
  memoization, virtualization and incremental rendering where justified; no
  unnecessary dependencies; no expensive blur/refraction effects on every message;
  existing transcript append-once and deduplication guarantees preserved.

### 12.3 Dependencies

| Dependency | State in this repository | Note |
| --- | --- | --- |
| Shared rich rendering engine `ui/src/rich/` | Implemented (§11.2) | extended, not replaced; CI-11 export shares it |
| Agent execution and authorization contracts (`agent.rs` approval flow, `ui_approve`, bridge decision command, append-once history) | Implemented | must not be weakened or bypassed by the redesign |
| Design tokens, themes and motion system (`themeStyle.ts`, `ui/src/motion/*`, Verde palette, `docs/design-system/` reference set) | Implemented; three theme styles withdrawn by record | the design basis; no second design-token architecture; withdrawn themes are not re-enabled |
| "Adaptive Design System 2.0" (named by the brief as a dependency) | **No canonical repository record** (§5) | the operative recorded dependency is the implemented token/motion infrastructure above |
| Study conversation surfaces (`StudyAside.tsx`, `StudyMobileChat.tsx`) and Live Coding pane | Implemented, on separate data models | must be reconciled into the unified layer (audit §3, §10) |

### 12.4 Identifier namespace

`CI-1` … `CI-11`. Conflict check (2026-12-22): no `CI-` identifier exists in
`NEELIMA_ROADMAP.md`, `NEELIMA_WORK_DONE_LOG.md`, `CHANGELOG.md` or `BUG_REPORT.md`;
no clash with Study-N, 3Q/3R/3S, DS-0, Appearance-1, Merge-1 or BUG-xxxx ids.

### 12.5 Milestones

| ID | Milestone | Depends on | State |
| --- | --- | --- | --- |
| CI-1 | Existing Chat UI audit | — | NOT STARTED (the 2026-12-22 Gate B audit §12.11 is planning material, not the milestone) |
| CI-2 | Unified conversation architecture | CI-1; owner design approval | PARTIAL — unified rendering engine and transcript contracts already shipped; no separate gate-approved architecture pass |
| CI-3 | Normal message experience | CI-2 | PARTIAL — core applied by owner direction: v2.5.0 timeline/bubbles, v2.6.0 open-typography remake + chat-remake.css layer |
| CI-4 | Thinking and activity timeline | CI-2 | PARTIAL — agent-activity timeline applied in v2.5.0, restyled as a slim rail in v2.6.0 |
| CI-5 | Permission and approval interface | CI-2 | PARTIAL — pending-decision chip (v2.5.0); the mandatory AI accuracy disclaimer applied in v2.6.0; full milestone acceptance not run |
| CI-6 | Message actions and interactions | CI-3 | PARTIAL — hover/focus-revealed contextual actions shipped; full milestone acceptance not run |
| CI-7 | Adaptive desktop and mobile layout | CI-3, CI-4, CI-5 | NOT STARTED |
| CI-8 | Motion, glass and visual integration | CI-3, CI-4, CI-5 | PARTIAL — motion tokens + Optimizations settings (v2.5.0), staggered transcript entrance + contract-gated pulses (v2.6.0) |
| CI-9 | Accessibility and performance | CI-3 … CI-8 | NOT STARTED |
| CI-10 | Application-wide testing and acceptance | CI-1 … CI-9 | NOT STARTED |
| CI-11 | Conversation export and document generation | CI-2 (shared engine and content model) | NOT STARTED |

**Status note (2026-12-22, v2.5.0 + v2.6.0).** By owner direction on 2026-12-22 the
Conversational Interface 2.0 core was applied directly to the working tree rather
than through the full gate sequence: v2.5.0 delivered the activity timeline,
approval pending-state, per-surface checkpoints and the Optimizations settings;
v2.6.0 delivered the chat remake the owner ordered the same day — live coding
requested from the chatbox and scoped to its chat, checkpoints inside every chat
with the navigation entries removed, the marketplace remake, and the mandatory AI
accuracy disclaimer above every composer. The rows above record that as PARTIAL:
the shipped work is real and tested (see CHANGELOG v2.5.0/v2.6.0 and the work log
of the same day), but the milestones' full acceptance criteria — CI-1 audit,
CI-7 adaptive layout, CI-9 accessibility/performance pass, CI-10 acceptance —
are not yet met, and this note does not claim they are.

**CI-1 — Existing Chat UI Audit.** Inventory all existing chat components; identify
duplicated rendering systems; map existing event and authorization contracts; identify
reusable design-system components; record architectural risks. The 2026-12-22 Gate B
audit (§12.11) is read-only planning material for this milestone; CI-1 itself is not
started and produces its own verified audit only after authorization.

**CI-2 — Unified Conversation Architecture.** Define message and activity presentation
contracts; lifecycle state handling; permission-card data contracts; shared component
boundaries; backward compatibility. Includes the unified presentation model that
reconciles the three existing conversation data models (coding transcripts, Study
conversations, provider streaming) without a breaking transcript migration.

**CI-3 — Normal Message Experience.** Redesigned user and assistant messages; rich
content rendered through the shared engine; contextual message actions. No decorative
card wrapped around every response; sufficient whitespace and clear visual
relationships; existing message identifiers and persistence contracts preserved.

**CI-4 — Thinking and Activity Timeline.** Collapsible activity panels integrating the
actual agent/tool events (`evt` envelope kinds, `agent-state` transitions, `tool_calls`
and `system` entries); status transitions and expandable details; activity grouping;
states queued/running/waiting/completed/failed/cancelled; no private chain-of-thought;
nothing invented; no raw log dumps; panel stays inspectable after completion.

**CI-5 — Permission and Approval Interface.** Dedicated authorization cards connected to
the existing backend authorization (`ui_approve` decisions, bridge approval command);
lifecycle persistence and error handling; states pending/approved/denied/expired/
cancelled/completed/failed; approval cards can never bypass backend authorization;
approve-once/scope semantics require an explicit backend authorization design first
(today only per-call approve and the `permission_mode` setting exist).

**CI-6 — Message Actions and Interactions.** Contextual message actions and
interactions; keyboard and pointer behaviour. Actions that have no backend contract
today (edit, regenerate, branch, share) are recorded as backend gaps and are not
simulated in the UI; each requires its own backend design and approval.

**CI-7 — Adaptive Desktop and Mobile Layout.** Responsive layouts for the actual
viewport; composer, navigation and viewport interaction testing; mobile keyboard and
safe-area handling; no horizontal overflow; no desktop-only functionality on mobile
surfaces (mobile builds expose Study only, per §2).

**CI-8 — Motion, Glass and Visual Integration.** Neelima design tokens; Liquid Glass via
the existing primitives and withdrawn-theme rules (Original UI preserved, disabled
themes not re-enabled, no duplicate theme settings, no second token system);
Material 3 Expressive transitions through the existing motion system; theme
compatibility validated.

**CI-9 — Accessibility and Performance.** Accessibility testing (keyboard, screen
reader, contrast, reduced motion, touch targets); rendering benchmarks; long-transcript
and streaming tests (memoization, virtualization, incremental streaming rendering);
regressions resolved.

**CI-10 — Application-Wide Testing and Acceptance.** All supported conversation surfaces
tested; application restart and recovery; permission lifecycle; rich-content rendering;
regression and integration suites; a complete acceptance report. Owner acceptance per
§9. A green build is not acceptance.

**CI-11 — Conversation Export and Document Generation.** A complete conversation export
system integrated into the unified chat interface, sharing the unified rendering and
content model — more than a basic text download, and never a separate export parser per
mode.

- **Formats:** PDF (.pdf), Markdown (.md), Plain text (.txt), Word (.docx),
  HTML (.html), JSON (.json), CSV (.csv) where the conversation data is suitable.
  Real format generators; no fake extensions, no renamed formats.
- **Export scope:** complete conversation; selected messages; message ranges; user-only;
  assistant-only; with or without permitted activity summaries; with/without timestamps
  and metadata. The original conversation is never modified during export.
- **Content preservation:** message ordering, sender identification, timestamps,
  markdown headings and formatting, code blocks with language identifiers, tables,
  LaTeX, images and attachments, hyperlinks, lists, quotes, structured content; a clear
  fallback for unsupported content — never silent deletion.
- **PDF:** A4 and other standard page sizes; portrait and landscape; configurable
  margins; document title; optional metadata; headers and footers; page numbering;
  consistent typography; proper code-block formatting; table handling; image embedding;
  Unicode and multilingual text; no broken layouts, clipped text or out-of-bounds
  tables.
- **Word:** genuine DOCX preserving headings, paragraphs, lists, tables, code
  formatting where possible, hyperlinks, images and structure; sensible document
  styles, not everything as plain paragraphs.
- **Markdown and TXT:** markdown export preserves supported markdown source rather than
  flattening formatted content; TXT is readable plain text with clear sender separation
  and appropriate code/table/link handling.
- **JSON and CSV:** structured conversation data (message identifiers, roles,
  timestamps, supported content metadata); documented CSV schema with correct handling
  of multiline messages, quotation marks and special characters; CSV is not pretended to
  suit every rich-content conversation.
- **Export preview and settings:** format selection, export scope, optional activity
  inclusion, optional timestamps and metadata, PDF layout settings, preview where
  practical, export progress, success and error feedback; last-used preferences kept
  only through the existing settings infrastructure, where supported.
- **Security and privacy:** no hidden chain-of-thought; no credentials, provider
  secrets or authorization tokens; no hidden system prompts; attachment-access
  restrictions respected; permitted activity summaries clearly distinguished from
  internal execution data; generation local wherever possible; no uploads to external
  document-generation services without explicit authorization.
- **Performance and reliability:** large conversations handled; UI not blocked during
  generation; background processing with progress and cancellation; missing attachments
  and unsupported content handled; safe temporary-file handling; incomplete exports
  never presented as successful; generated-file integrity verified.
- **Integration:** Main Chat, Coding Mode, Study Mode, conversation history; exposed
  through the conversation menu and contextual message actions; reuses the unified
  rendering and content model.
- **Testing and acceptance:** every format tested independently — correct content,
  order, formatting, Unicode, image and attachment handling, large-document generation,
  export scope, activity filtering, no hidden reasoning or secrets, valid output files,
  successful reopening in standard applications; format-specific limitations recorded
  honestly. **Acceptance criterion:** a user can export a conversation and reopen the
  resulting document in the corresponding application without losing essential
  conversation content or structure. This milestone is not marked complete until
  independently tested.

### 12.6 Execution and approval gates

- **Gate A — Roadmap addition.** The initiative and its milestone structure may be added
  to the canonical roadmap. **Done 2026-12-22** (this section).
- **Gate B — Architecture audit.** Inspect the current implementation and produce an
  architecture report. **Done 2026-12-22**, read-only:
  [`docs/audits/ci2/CI2-CHAT-UI-ARCHITECTURE-AUDIT-2026-12-22.md`](docs/audits/ci2/CI2-CHAT-UI-ARCHITECTURE-AUDIT-2026-12-22.md).
- **Gate C — Design and architecture approval.** The proposed component architecture,
  visual specifications, event contracts, permission integration and migration strategy
  are presented for owner review:
  [`docs/ci/CI2-ARCHITECTURE-PROPOSAL-2026-12-22.md`](docs/ci/CI2-ARCHITECTURE-PROPOSAL-2026-12-22.md).
  **Awaiting owner review** — the proposal authorizes nothing.
- **Gate D — Implementation authorization.** **Not granted.** No source-code
  implementation begins until the owner explicitly approves the implementation scope.
- **Gate E — Acceptance.** Each milestone needs implementation evidence, test results
  and documented acceptance (§9). Completing the roadmap addition does **not** authorize
  implementation of the entire initiative.

### 12.7 Testing requirements

A milestone is not complete because its UI looks correct; actual functionality is
tested: normal message rendering; streaming and interrupted responses; multiple
simultaneous activities; activity expansion and collapse; tool execution success and
failure; permission approval and denial; expired and cancelled permissions; conversation
restart and recovery; message deduplication; conversation switching; long-conversation
performance; rich-content rendering; keyboard navigation; screen-reader accessibility;
reduced motion; desktop and mobile layouts; theme compatibility; existing Coding Mode
functionality; existing Study Mode functionality; and, for CI-11, every export format
per its acceptance criterion.

Additionally verified: permission cards cannot bypass backend authorization; activity
events do not accidentally become ordinary assistant messages; normal messages are not
classified as activity events.

### 12.8 Project safety rules

Before implementation: inspect the current git branch, commit and working-tree status;
identify modified, staged and untracked files; inspect the latest roadmap and work log;
inspect the existing chat architecture and shared rendering implementation; verify the
current permission and agent execution contracts; identify relevant tests. All existing
uncommitted work is preserved.

Never: reset, clean, stash, revert or overwrite existing work; delete existing
components merely because they appear redundant; replace the existing rendering engine
without a verified migration plan; weaken authorization or security boundaries;
introduce cloud dependencies for local functionality; expose private chain-of-thought;
create a second design-token architecture; change unrelated application functionality;
claim a feature works without testing it; mark milestones accepted without the required
owner acceptance.

### 12.9 Acceptance

Initiative-level criterion: a coherent conversational experience in which users can
immediately distinguish what Neelima is saying, what Neelima is doing and what Neelima
needs permission to do — the conversation feels simple while the underlying system
remains powerful. Architectural integrity, security, performance and existing
functionality are never sacrificed for visual appearance.

Every milestone is accepted only under §9 (implementation as written with deviations
listed, named passing tests, a named manual native run, security and persistence
checked, known limitations stated, owner acceptance naming what was not verified).
Documented is not implemented; a build is not acceptance.

### 12.10 Deliverables

| # | Deliverable | State (2026-12-22) |
| --- | --- | --- |
| 1 | Updated canonical `NEELIMA_ROADMAP.md` | Done — §12 (Gate A) |
| 2 | Updated `NEELIMA_WORK_DONE_LOG.md` | Done — planning entry (Gate A–C records) |
| 3 | Existing Chat UI audit report | Done (Gate B, read-only) |
| 4 | Unified conversation architecture proposal | Drafted — awaiting owner review (Gate C) |
| 5 | Component and interaction specifications | Pending Gate C/D |
| 6 | Permission-card integration specification | Pending Gate C/D |
| 7 | Desktop and mobile layout specifications | Pending Gate C/D |
| 8 | Implementation and regression test plan | Pending Gate C/D |
| 9 | Milestone-by-milestone implementation report | Pending Gates D/E |
| 10 | Final application-wide acceptance report | Pending Gate E |

### 12.11 Gate state (recorded 2026-12-22, updated later the same day)

| Gate | State |
| --- | --- |
| A — roadmap addition | Done (§12 recorded) |
| B — architecture audit | Done, read-only — `docs/audits/ci2/CI2-CHAT-UI-ARCHITECTURE-AUDIT-2026-12-22.md` |
| C — design and architecture approval | Proposal drafted, **awaiting owner review** — `docs/ci/CI2-ARCHITECTURE-PROPOSAL-2026-12-22.md` |
| D — implementation authorization | **Granted in part (2026-12-22, owner message):** "the chat remake was not applied… reimplement them" is the owner's direct order to apply the remake. The CORE of CI-3 (cleaner message presentation + contextual message actions), CI-4 (collapsible agent-activity timeline over the real tool-call events) and CI-5 (approval state chips; wiring unchanged) shipped in v2.5.0. CI-1/CI-2 formal contracts, CI-6–CI-11 remain NOT STARTED and still need the full Gate C review before their larger surface changes. |
| E — acceptance | Not reached for the full initiative; the v2.5.0 core scope has its own mounted tests (`ui/tests/chat-remake-jsdom.test.js`) and is recorded in `CHANGELOG.md` / `NEELIMA_WORK_DONE_LOG.md`. |

Recommended execution order: approve/review the Gate C proposal, approve the visual
design, then implement milestone by milestone (CI-2 → CI-3/CI-4/CI-5 → CI-6 → CI-7/CI-8
→ CI-9 → CI-10, with CI-11 after CI-2), each with its own tests and acceptance.

## 13. Neelima Browser Extension 2.0 — Unified Browser Companion (proposed, 2026-12-22)

Standalone initiative, recorded from the owner's unified upgrade brief ("Neelima Browser
Extension — Unified Upgrade Plan", 2026-12-22). It is deliberately **not** filed under
Conversational Interface 2.0 (§12) or any other initiative. One extension, one shared
connection/permission/task/activity architecture — not three disconnected extensions.

### 13.1 Objective

Upgrade the existing Neelima Browser Bridge into a unified browser companion that
combines three capabilities in one coherent product: (1) an AI-to-desktop bridge for
compatible AI websites, (2) a browser assistant for page understanding, selected text
and research workflows, and (3) a developer companion for code, project context, diffs
and GitHub workflows. Neelima desktop remains the final authority for filesystem access,
command execution, permissions, agent operations and security decisions. **The extension
is the interface; the desktop is the authority. The extension must never grant itself
filesystem access or authorize commands.** No second agent execution architecture may be
created inside the extension.

### 13.2 Scope

| Module | Main responsibilities |
| --- | --- |
| Connection | Desktop detection, connection health, reconnection, diagnostics |
| AI integrations | ChatGPT, Claude, Gemini adapters + extensible registry + best-effort generic compatibility (no universal-compatibility promise) |
| Browser assistant | Page understanding, selected text, research collections with source attribution, user-selected multi-tab context |
| Developer tools | Code analysis, GitHub workflows, project context, change previews and diffs |
| Workspace | User-selected folders/files, attachment, access revocation |
| Permissions | Per-operation approval (Ask Every Time) and scoped session approval (Mode B) |
| Task engine | Task lifecycle, progress, cancellation, duplicate prevention |
| Activity | Execution timeline, results, failures, audit history |
| Export and research | Save collected research; export supported content |
| Settings | Providers, privacy, permissions, appearance, diagnostics |

### 13.3 Dependencies

| Dependency | Recorded state | Consequence for this initiative |
| --- | --- | --- |
| Browser bridge pipeline (`browser-extension/`, `native-host/`, `browser_bridge.rs`, `native_host.rs`) | Implemented and unit/contract tested; **live registered-browser E2E never verified** (audit §7) | extend, do not rebuild; EXT-1 must produce the first live Windows verification |
| Desktop authorization infrastructure (permission modes `ask_all`/`ask_writes`/`full_access`, workspace binding, tool allowlist, typed args validation) | Implemented, shared with the agent route | Mode A (Ask Every Time) maps onto it; Mode B (scoped session approval) is new |
| Unified action ledger (`action.rs`) | Implemented; records every bridge intake and refusal | task history and activity build on it |
| Agent/task execution (`task_manager.rs`, tools registry) | Implemented | EXT-3 reuses it; no second executor in the extension |
| Neelima design tokens (Verde), Liquid Glass layer, existing SVG icon set | Implemented | EXT-8 uses them; "Adaptive Design System 2.0" as named by the brief has no canonical repository record (§5, §12.3) — the operative dependency is the implemented token/motion infrastructure |
| Conversational Interface 2.0 (§12) | Proposed, NOT STARTED | informational: §12's presentation models may inform side-panel activity rendering; not a blocker for EXT-0..EXT-3 |

### 13.4 Identifier namespace

`EXT-0` … `EXT-11`. Conflict check (2026-12-22): no `EXT-` identifier exists in
`NEELIMA_ROADMAP.md`, `NEELIMA_WORK_DONE_LOG.md`, `CHANGELOG.md` or `BUG_REPORT.md`;
no clash with Study-N, 3Q/3R/3S, DS-0, Appearance-1, Merge-1, BUG-xxxx or CI-x ids.

### 13.5 Milestones (all NOT STARTED)

| ID | Milestone | Brief phase | Depends on | State |
| --- | --- | --- | --- | --- |
| EXT-0 | Existing extension audit | 0 | — | **DONE as audit, see §13.11** |
| EXT-1 | Native messaging and connection | 1 | owner authorization (Gate D) | NOT STARTED |
| EXT-2 | Security and permission system | 2 | EXT-1 | NOT STARTED |
| EXT-3 | Unified task engine | 3 | EXT-2 | NOT STARTED |
| EXT-4 | AI provider adapter system | 4 | EXT-3 | NOT STARTED |
| EXT-5 | Browser assistant | 5 | EXT-3 | NOT STARTED |
| EXT-6 | Developer companion | 6 | EXT-3 | NOT STARTED |
| EXT-7 | Workspace and file integration | 7 | EXT-2 | NOT STARTED |
| EXT-8 | Extension UI redesign | 8 | EXT-3, EXT-4, EXT-5, EXT-6, EXT-7 | NOT STARTED |
| EXT-9 | Advanced features | 9 | EXT-8 | NOT STARTED |
| EXT-10 | Reliability and security audit | 10 | EXT-1 … EXT-9 | NOT STARTED |
| EXT-11 | Documentation and release | 11 | EXT-10 | NOT STARTED |

**Release gate:** per the brief's own recommendation, **EXT-1 → EXT-2 → EXT-3 form the
first release gate**. Until native messaging, authorization and task execution are
proven end to end on Windows, no additional browser feature work (EXT-4 onward) may
start.

**EXT-0 — Existing extension audit.** Inspect every extension, native-host, IPC and
installer file; verify each previously reported concern; deliver an audit report before
implementation. Status: the read-only audit is complete —
`docs/audits/ext2/EXT2-BROWSER-EXTENSION-AUDIT-2026-12-22.md` (Gate B). Remaining EXT-0
acceptance artifact: a live Windows registered-browser connection check is deferred into
EXT-1 acceptance, since no Windows host was available for the audit.

**EXT-1 — Native messaging and connection.** One canonical protocol schema; versioned
capabilities; validation of every message; correct framing and size limits; request/task
correlation; malformed/oversized/truncated handling; disconnect/reconnect; desktop
restart; duplicate-initialization prevention; diagnostics without secrets; only the
intended extension identity talks to the host; define what "authenticated local IPC"
means concretely (BUG-0026 peer-credential gap). Acceptance must include the Phase 13
end-to-end script run on real Windows Chrome/Edge.

**EXT-2 — Security and permission system.** Mode A (Ask Every Time) and Mode B (scoped
session approval with explicit scope, permitted operations, expiry, immediate revocation,
visible status) on ONE backend authorization infrastructure; workspace confinement
(canonical paths, traversal/symlink/junction defence, separate read/create/edit/delete/
execute capabilities); approval interface showing requester, operation, target, scope,
consequences and disclosure warnings; explicit consent before any local content is
disclosed to an external AI provider (audit concern 12); rejection never silently retried
through another provider.

**EXT-3 — Unified task engine.** One lifecycle (created/submitted/queued/running/
waiting-for-approval/paused/completed/failed/cancelled/expired) shared by popup, side
panel, context menu, AI websites, assistant and developer workflows; unique IDs;
correlation; duplicate prevention; persistent state where appropriate; retry without
duplicate execution; cancellation; timeouts; progress; task history with source
attribution. The extension never invents progress or reports success before the backend
confirms it. Includes a decision on durable idempotency (audit §4).

**EXT-4 — AI provider adapter system.** Registry-driven adapters for ChatGPT, Claude,
Gemini plus a best-effort generic mode: page detection, input discovery, user-authorized
context extraction, result insertion, loading/error detection, capability reporting,
adapter versioning. Provider code isolated so one website update cannot break all
integrations; no fragile global selectors; safe failure on unsupported layouts; no
bypassing of authentication, paywalls or security controls; no provider claimed as
supported without a verified workflow.

**EXT-5 — Browser assistant.** Page understanding, selected-text explanation, structured
extraction, documentation/code/error explanation, research collections with URLs and
titles preserved, notes saved locally through Neelima, user-selected multi-tab context
with pre-submission preview. No continuous silent surveillance; no automatic collection
of passwords, cookies, auth data or hidden fields.

**EXT-6 — Developer companion.** Code explanation/review, stack-trace and build-error
explanation, GitHub repository/issue/PR context where supported, diff display,
apply-approved-changes through Neelima's existing agent infrastructure, browser-task-to-
local-project linking. No second filesystem/terminal/Git engine; no GitHub credentials in
extension storage.

**EXT-7 — Workspace and file integration.** Workspace/folder/file selectors, attachment,
permission summary, revocation, operation history, external-disclosure indication — all
through Neelima's existing backend; no second file manager.

**EXT-8 — Extension UI redesign.** Toolbar popup, unified side panel (assistant, page
context, research, developer, tasks/activity, workspace — one task engine), dedicated
approval cards, settings. Neelima emerald identity, shared design tokens, SVG icons,
restrained Liquid Glass, purposeful Material 3 Expressive motion; no cyberpunk styling,
no separate theme engine, no re-enabled disabled themes; Original UI preserved.

**EXT-9 — Advanced features.** Multi-tab research, research collections, documentation
mode, prompt enhancement, GitHub workflows, cross-provider handoff with explicit
disclosure, local AI mode, research export, task-history filtering, quick actions,
diagnostics. Only after EXT-1..EXT-3 pass their release gate.

**EXT-10 — Reliability and security audit.** Threat tests (path traversal, symlink
escape, approval replay, forged website requests, oversized messages), cross-platform
tests, regression suite, performance (service-worker suspension, large pages, observer
cleanup), including resolution decisions for BUG-0026 (non-Windows) and durable
idempotency.

**EXT-11 — Documentation and release.** Protocol specification, installation and
registration instructions, supported-provider list (verified only), adapter development
guide, permission and security documentation, troubleshooting, user/developer guides,
test report, known limitations; additive updates to `NEELIMA_ROADMAP.md` and
`NEELIMA_WORK_DONE_LOG.md` without rewriting historical entries.

### 13.6 Execution and approval gates

| Gate | Meaning |
| --- | --- |
| A | Roadmap addition (this §13) |
| B | Architecture audit of the existing extension (done — see §13.11) |
| C | Design/architecture approval by the owner |
| D | Implementation authorization by the owner — **no source-code implementation until explicitly granted** |
| E | Per-milestone acceptance (roadmap §9 rules) |

### 13.7 Security and privacy rules (binding for every milestone)

- The desktop backend is the final authority; extension preferences are display-only;
  no website or AI provider can approve an operation.
- Both permission modes enforce the same backend security rules; no blanket approval;
  revalidation on every operation; revocation invalidates active access, not just a UI
  toggle.
- Only explicitly user-selected folders are accessible; never a drive, home directory or
  arbitrary parent.
- External disclosure of local file contents to a cloud provider requires explicit
  consent (what is shared, destination, why); rejection is final per operation.
- No second agent execution architecture; no second filesystem, terminal or Git engine
  inside the extension; no webpage-invokeable privileged operations; no credentials,
  cookies or tokens in extension storage; no cloud dependency for local functionality.
- Approval interface states consequences and disclosure warnings before a decision.

### 13.8 Testing requirements

Every layer independently and together: native messaging (registration, framing,
versioning, invalid/oversized messages, disconnects, restart, correlation, concurrency);
authorization (both modes, expiry, revocation, traversal/symlink/junction, replay,
forged requests); provider integrations (each named provider verified individually,
layout changes, SPA navigation, duplicates, safe failure on unsupported sites); browser
assistant (selection, tab context, attribution, cancellation); developer companion
(diff, approval/rejection, cancellation, concurrency); performance (large content, many
tabs, service-worker suspension, memory, observer cleanup); and the end-to-end
acceptance script of the brief (install → register → connect → submit → approval →
result → disconnect/reconnect). A passing unit test is never a substitute for the
end-to-end run.

### 13.9 Acceptance

| Checkpoint | Must be demonstrated |
| --- | --- |
| Connection | Extension communicates with the real Neelima desktop backend on Windows |
| Authorization | A website cannot bypass backend permissions |
| Workspace | Only selected folders are accessible |
| Task execution | Requests, approvals and results survive realistic browser lifecycle events |
| AI integrations | Each named provider has a verified working workflow |
| Browser assistant | Selected page and tab context handled correctly |
| Developer companion | Proposed file changes previewed and explicitly authorized |
| Release | Installation, recovery, documentation and security checks pass |

The final report must separate: implemented and verified; implemented but not fully
verified; partially implemented; not implemented; known limitations; remaining security
risks; tests executed and results; files changed; build and release instructions.
Completion is never reported from compilation or unit tests alone.

### 13.10 Deliverables

Updated roadmap and work log (additive); audit report (done, §13.11); architecture
proposal; component and permission-card specs; layout specs; test plan; per-milestone
reports; final acceptance report per §13.9.

### 13.11 Gate state (recorded 2026-12-22)

| Gate | State |
| --- | --- |
| A — roadmap addition | Done (§13 recorded) |
| B — architecture audit | Done, read-only — `docs/audits/ext2/EXT2-BROWSER-EXTENSION-AUDIT-2026-12-22.md` (25/25 extension tests re-run; Rust results reported, not re-run; live Windows E2E remains unverified) |
| C — design and architecture approval | Proposal drafted, **awaiting owner review** — `docs/ext/EXT2-ARCHITECTURE-PROPOSAL-2026-12-22.md` (grounded in the Gate B audit; EXT-1..3 detailed, EXT-4+ outlook only; open questions Q1–Q7) |
| D — implementation authorization | **Not granted** |
| E — acceptance | Not reached |

Recommended execution order: owner reviews the Gate B audit and the Gate C proposal
(including Q1–Q7), approves the EXT-1..3 release-gate scope, then implement milestone
by milestone (EXT-1 → EXT-2 → EXT-3, each with its own tests and the Windows
end-to-end demonstration) before any EXT-4+ feature work begins.

## 14. Core Development and Product Completion programme (recorded 2026-12-22)

The owner issued the "NEELIMA — Core Development and Product Completion" brief
(2026-12-22): seven prompts executed strictly in order, each audited, implemented,
tested and documented before the next begins, under eleven mandatory safety rules
(inspect before modifying; never assume a roadmap feature is implemented because its
UI exists; preserve user data, settings, conversations and project history; never
reset/clean/stash/revert unrelated work; no new cloud dependencies; local-first and
privacy architecture preserved; reuse existing components; accurate roadmap,
BUG_REPORT and work-log updates; implemented vs partially implemented vs broken vs
missing vs unverified kept distinct; no completion claim without passing acceptance
criteria).

| Prompt | Initiative | State |
| --- | --- | --- |
| 1 | Baseline reconciliation and audit remediation | **COMPLETE** — `docs/audits/core-completion/P1-BASELINE-RECONCILIATION-2026-12-22.md`; `BUG_REPORT.md` §15; fresh suites 754/755 UI (1 cargo-environment fail), 83/83 adapters, 25/25 extension, tsc clean |
| 2 | Core AI and conversation reliability | NOT STARTED (next in order) |
| 3 | Agent execution, tasks and permission reliability | NOT STARTED |
| 4 | Data ownership, import/export and recovery | NOT STARTED |
| 5 | Adaptive design and conversational interface completion, including the mandatory persistent AI accuracy disclaimer | NOT STARTED |
| 6 | Unified Browser Extension 2.0 | NOT STARTED (Gate B audit and Gate C proposal already in place, §13) |
| 7 | Release hardening and end-to-end validation | NOT STARTED |

Version consolidation executed alongside Prompt 1 per the owner's instruction: the
planned v1.1.0–v1.6.0 changelog scope entries and the `v1.1.0-dev` development
snapshot were consolidated into released **v2.0.0–v2.4.0** (`CHANGELOG.md` "Version
split" note, 2026-12-22), and all application manifests moved 1.0.0 → 2.4.0.

Second owner direction the same day (2026-12-22): the v1.1.0–v1.6.0 numbering was
restored as explicit released entries with per-feature implementation markers
(honest Implemented / Partially implemented / Not implemented per scope bullet,
including the recorded v1.2.0 deep-link and cloud-sync gaps and the v1.4.0
visual-regression partial), and **v2.5.0** shipped the owner-ordered chat remake
core (CI-3/4/5 essence), per-surface checkpoints (chat + live coding), the
Settings → Optimizations tab (motion level, reduce transparency, streaming
preview length, Aurora ambience — all settings-backed) and the fluid-motion wave.
Manifests moved 2.4.0 → 2.5.0. See `CHANGELOG.md` "Restoration" note and the
v2.5.0 entry; suite evidence in `NEELIMA_WORK_DONE_LOG.md` (2026-12-22).

Gate interaction: when the programme reaches Prompt 5 and Prompt 6, those prompts
constitute the owner's implementation authorization — the Gate D of §12.6 and §13.6
respectively. The Gate C proposals (`docs/ci/CI2-ARCHITECTURE-PROPOSAL-2026-12-22.md`,
`docs/ext/EXT2-ARCHITECTURE-PROPOSAL-2026-12-22.md`) remain the governing design
documents for that work, including their open questions Q1–Q7 and Q1–Q7(EXT).

## 15. Localization & AI Language Integration — Phase 1 (delivered 2026-12-24)

The owner supplied a phased Localization & AI Language Integration specification (ChatGPT-drafted, owner-approved direction) and this programme was appended to the roadmap per its rules: audit-first, Phase 1 only, architecture before migration, honesty about scope.

**Phase 1 status: DELIVERED in v2.9.0.** Full record: `NEELIMA_LOCALIZATION_PHASE1.md` (assessment, decisions, files, `.nelanguage` schema, translation backend interfaces, AI Language Instruction Layer, tests, verification, limitations, remaining work, Phase 2 plan). Delivery evidence: `NEELIMA_WORK_DONE_LOG.md` (2026-12-24 v2.9.0 entry).

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Localization foundation, Languages page under About, `.nelanguage` schema + security contracts, three AI response-language modes + persistence, translation backend interfaces, AI Language Instruction Layer | **DELIVERED (v2.9.0)** — migrated surfaces: About + Languages only; honesty states for Phase 2/3 features |
| 2 | `.nelanguage` import/export end-to-end, file associations, single-instance handoff, import notifications, pack installation/removal, CLDR plurals, RTL audit | Planned (contracts frozen in `ui/src/i18n/languagePack.ts`) |
| 3 | Cloud/local/hybrid translation engine on the frozen backend contracts (`ui/src/i18n/translation.ts`; local-only consent guard already test-pinned) | **Core delivered (v2.10.0)** — Rust engine + transports + Settings tab + commands; response-display wiring in the chat stream still open |
| 4 | AI Language Instruction Layer integration across all surfaces (the Layer itself shipped in Phase 1 for Coding + Study) | **Partially delivered — override core added (v2.10.0)**: `task_language_block_with_override` (per-message, user-driven, invalid tags ignored); the composer control that sends the override is still open |
| 5 | Application-wide translation migration (Main Chat, Coding, Study, Settings, Tasks, dialogs, menus, notifications, onboarding, installer, errors) | Planned |
| 6 | Unified Browser Extension language integration | Planned (builds on §13) |
| 7 | Translation editor and community language packs | Planned |
| 8 | Mobile optimization and full regression | Planned |

**Phase 3+4 core status (2026-12-25, v2.10.0):** the translation engine
(`src-tauri/src/translation.rs`: routing matrix with the hard local-only
guarantee, consent gate, protected-content segmentation, bounded LRU cache,
in-flight dedup, timeout/cancellation, Ollama/LM Studio/loopback and
OpenAI-compatible cloud transports over the existing key store) and the
per-message reply-language override (`ai_language.rs`) are delivered and
mirror-crate tested (31/31) plus frontend suites (11). Full record:
`docs/localization/PHASE-3-4-DELIVERY-REPORT-2026-12-25.md`. Honest gaps:
response-translation display in the chat stream (Phase 5/6), the composer
override control, the Phase 2 pack installation, and Windows-native owner
verification (`npm run test:rust`, real provider round trips) are open.

Spec conflicts resolved during Phase 1 (documented, least disruptive): the spec calls Neelima "ONLINE-FIRST" while the app's own product identity is local-first with online AI inference — the connectivity model was respected for the translation architecture (cloud requires connectivity; local optional) without rewriting the product identity. "Do not silently change existing user preferences" is honoured by the Match My Message default (no instruction for undetectable Latin-script messages = byte-identical behaviour for existing users).


## 15.1 Localization & AI Language Integration — Phases 2–8 increment (delivered 2026-12-25, v2.11.0)

The owner reported from the installed v2.10.0 build: (a) switching a language
changed only the Languages section, not the whole app; (b) the new sections did
not follow the app's design rules; (c) the Translation tab belonged in the
Languages tab; (d) the remaining phases should be completed and applied. This
increment answers all four and continues the programme table above (the table
keeps its v2.10.0 wording; this section supersedes the status column).

| Phase | Delivered in v2.11.0 |
| --- | --- |
| 5 | App-wide migration: catalog 71 → 625 stable keys (shell, mode selection, home, title bar, navigation, composer, chat, tasks/history/search, console logs, boot failure, all Settings rail tabs, About, Languages suite); App root subscribes to locale switches so the entire UI re-renders on change; document direction follows RTL (Arabic) with code/terminal kept LTR; all nine bundled locales carry complete 625-key tables, pinned by the per-locale 100 % coverage test. English fallback remains guaranteed for the deliberately deferred surfaces (MotionLab, Developer diagnostics deep panels, ShotEditor, Study deep surfaces). |
| 2 (completion on this lineage) | Real `.nelanguage` installation: `language_packs.rs` (Tauri-free, mirror-tested 5/5) validates and installs packs atomically into the app data folder; `.nelanguage` file association in the installer bundle; OS double-click / Open With handoff through single-instance + first-instance deferred check with a queued result drained by the Languages page; installed packs are selectable, applicable and removable. |
| 4 (completion) | The composer override control shipped: a per-message "AI reply language" capsule menu passes the override through `ui_task_start` / `ui_task_continue` → `AgentInput.language_override` → `task_language_block_with_override` (invalid tags normalize away; nothing persisted). |
| Translate-home remake | The Settings → Translation rail tab moved into About → Languages as a localized section, plus a real translate tool (paste → translate/cancel, original/translated/both, cache badge, copy) on the Phase 3 engine; old deep links to the `translation` tab land on About → Languages. Design uses the shared settings primitives (`settings-group`, `field-row`, `dc-*`, `btn-*`) — the same rules as the rest of Settings, full borders, no left-edge accent marks. |
| 7 | Translation editor inside About → Languages: pick a language (bundled or installed pack), all 625 keys with English source, search, untranslated/incomplete filters, drafts with per-entry revert + explicit save (localStorage, never silently overwriting shipped tables), reset behind confirmation, per-entry machine suggestions through the configured engine (accept/reject, provider named, respects consent/local-only), session-only live preview, placeholder integrity check, export as a real `.nelanguage` archive through the save dialog. |
| 6 | Extension language integration: `language.get` bridge operation returns a read-only policy snapshot (the app stays authoritative — no `language.set` write path exists by design); the popup gains a localized language section (assistance toggle is extension-local) with a stale-marked cached fallback; popup/options UI strings localize into the same ten languages; 5 new contract tests (30/30 extension suite). In-page response translation inside third-party provider sites remains documented as unsupported. |
| 8 | Regression recorded: 871/871 UI tests with cargo available (870/871 in the delivery sandbox where `cargo` is not on the default PATH — the one failure is the legal-inventory no-op check, which shells `cargo metadata`), 30/30 extension tests, mirror crate 36/36, `tsc --noEmit` + production build green, changelog + legal inventory regenerated at 2.11.0. Owner-side verification still open: `npm run test:rust` (cannot build the Tauri lib here), OS double-click scenario, real provider translation round trips. |

Honest limitations (also in `docs/localization/PHASE-5-8-DELIVERY-REPORT-2026-12-25.md`):
the bundled non-English tables are machine-assisted and unreviewed — the
Languages page keeps reporting per-locale completeness honestly and the Phase 7
editor is the intended correction tool; the chat-stream response-translation
display (`translate_outgoing_responses`) is still not wired to the live stream;
in-page browser response translation is unsupported this increment.

**Version mapping (owner question answered):** versions increment per delivered
batch, not per phase number: v2.9.0 = Phase 1 + 2-lineage bugfixes, v2.10.0 =
Phase 3 + 4 core, v2.11.0 = Phases 2-completion + 4-completion + 5 + 6 + 7 + 8
in one batch. Had each phase shipped alone, each would have taken one minor
bump.

---

## 2026-12-26 — status increment: v2.11.2/v2.11.3 batches + BUG-0049 pack-format correction

This section continues the programme table above; the v2.11.0 increment wording
stands and is superseded only where a row below repeats it. No planned scope
changed: this increment records fixes, one deliverable correction and
acceptance status only.

| Item | Status after 2026-12-26 |
| --- | --- |
| Phase 2 — `.nelanguage` import | The importer is unchanged and correct. The 2026-12-25 audit bundle's example packs and `NELANGUAGE-FORMAT-1.md` described the superseded v1.1.0-era single-JSON shape and failed at the parser's first check on every entry point — picker, drag-drop and the OS double-click hand-off (BUG-0049, register). Corrected ZIP-format example packs and a corrected spec (`NELANGUAGE-FORMAT-2.md`) were delivered on 2026-12-26; old artifacts left untouched. Owner acceptance open: import the corrected packs via picker, drag-drop, then double-click (association registers via an installed build; dev builds need a manual Open-with). |
| Phase 2 — `.nelanguage` export | Audited 2026-12-26 (owner question "is the export code broken too?"): `ui_language_pack_export` → `build_pack_bytes` emits exactly the ZIP container the importer requires, with the in-crate `build_pack_roundtrip` test pinning build → install; the UI handler's fixed author, locale-table display name and full merged table satisfy every manifest rule. Not executed in the sandbox (no cargo) — the Windows export → re-import round trip remains owner-side acceptance. |
| Languages UI | BUG-0047 (ten classes with zero CSS rules) and BUG-0048 (Data Controls-style `dc-nav`/`dc-card` sub-sections, six tabs) are fixed in the audit tree. Honest discrepancy recorded: the register labels the BUG-0048 batch v2.11.3, but `Cargo.toml`, `tauri.conf.json` and `ui/package.json` still read 2.11.2 — the bump has not been applied to any tree. Owner visual pass in Dark and Light still open. |
| Windows build | BUG-0046 association config fixed (v2.11.2). A further owner-side break with 8 compile errors (Phase 4 parameter doc comments, `PendingPacks` path and `State` access, missing `TranslationSettings` import, `String::to_str` misuse, dialog-closure lifetime) was resolved owner-side on 2026-12-26 via the delivered line-by-line fix guide; the app reaches launch. Formal confirmation not recorded — implied by the owner's running-app reports the same day. |
| Localization programme (Phases 1-8) | Delivered per the v2.11.0 increment; the catalog migration row there says 625 keys while the current tree holds 613 and the phases report says 245 — the tree count (613) is the authoritative one until a fresh audit says otherwise. Open items are unchanged: owner-side acceptance runs (Rust suite, OS double-click, live provider translation round trips) plus the corrected-example import above. |

## 2026-12-28 — AIQ series programme (owner-directed): phase-to-version mapping and status

Owner directive: implement the complete AIQ-0…AIQ-8 prompt series into the app,
each phase shipping as its own version, +0.2 minor per phase, rolling the major
when the minor would pass 9 (the series' own rule). The mapping below is
canonical for the whole programme; per-phase detail lives in the CHANGELOG, the
bug register and `docs/audits/aiqN/`.

| Phase | Version | Objective | Status after this entry |
| --- | --- | --- | --- |
| AIQ-0 | 3.0.0 | Baseline audit + latency instrumentation plan | Delivered (static half): `docs/audits/aiq0/AIQ0-BASELINE-STATIC-2026-12-27.md`; runtime measurement is owner-machine work per the plan |
| AIQ-1 | 3.2.0 | Core reliability and safety foundations (tracks A–E) | Delivered this entry; register BUG-0051…0059; owner `cargo test` + native acceptance outstanding |
| AIQ-2 | 3.4.0 | Browser AI response delivery latency repair | Pending (next phase) |
| AIQ-3 | 3.6.0 | Provider Capability Registry + Dynamic Context Manager | Pending |
| AIQ-4 | 3.8.0 | Browser AI consent enforcement (storage exists since the AIQ UI layer) | Pending |
| AIQ-5 | 4.0.0 | Usage capture, pricing store, cost monitor backend | Pending |
| AIQ-6 | 4.2.0 | In-chat Testing and Verification Engine | Pending |
| AIQ-7 | 4.4.0 | Evidence-based controlled repair workflow | Pending |
| AIQ-8 | 4.6.0 | Integrated acceptance and release verification | Pending |

Standing constraints recorded for every phase: inspect-first discipline; no
destructive git operations; docs append-only; no safeguard weakening to hit
targets (AIQ-0 §5 list is binding for AIQ-2); honest completion taxonomy (code
presence is not verified behavior; sandbox has no cargo — Rust suites and
native runs are owner-side acceptance steps in every phase).

## 2026-12-28 — AIQ programme status increment: AIQ-0…AIQ-8 delivered through v4.6.0

Per-phase delivery recorded in CHANGELOG (v3.2.0, v3.4.0, v3.6.0, v3.8.0,
v4.0.0, v4.2.0, v4.4.0, v4.6.0), the bug register (BUG-0051…0060 + BUG-0016
resolved + BUG-0059 delivery integrity) and `docs/audits/aiqN/`. Final
statuses: AIQ-1…AIQ-7 implemented in source with in-sandbox suites green
(UI 915/914 + 1 environmental, adapters 85/85, extension 30/30, tsc/build/
changelog clean); AIQ-8 delivered the integrated audit with the honest
blocker list. NOT claimed: any Rust-suite execution (no cargo here) or
native runtime acceptance — the owner-side battery in the AIQ-8 report §7
gates any release. The phase→version mapping (3.0.0 → 4.6.0) is the one
recorded in the 2026-12-28 AIQ entry above.
