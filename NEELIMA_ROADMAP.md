# Neelima — Canonical Roadmap

**Created:** 2026-12-14 (roadmap reconciliation) · **Application version at creation:** 0.6.22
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
| Study Mode | **In progress**, unaccepted; see §6 and the assessment | `docs/study/STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md` |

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
