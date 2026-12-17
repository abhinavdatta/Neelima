# Study-0 — Foundation Assessment and Pre-Ship Review

> **Status update (2026-12-16, v0.8.0):** cuts C1–C3 stayed in. Since this was
> written, Study grew a conversation surface, a mode-gated Rust request path,
> and a mobile touch layout — but the Study-1 Rust store/app-data migration
> described in §6 still hasn't happened; study data still lives in
> `localStorage` (key `neelima.study.v1`) with PDF bytes in IndexedDB. The
> reader/highlighter design in §6 remains a design, not built features. The
> assessment below is unchanged.

**Date:** 2026-12-14
**Owner:** Abhinav Datta
**Type:** read-only assessment plus roadmap documentation. No application source changed.
**Branch:** `checkpoint/3s4b-closure` · **HEAD:** `f9e173e` · **Version:** 0.6.22
**Status:** assessment complete; cuts C1-C3 applied on 2026-12-14; **Study-0 not
formally accepted** (owner acceptance is still outstanding)

Companion records: [`NEELIMA_ROADMAP.md`](../../NEELIMA_ROADMAP.md),
[`NEELIMA_WORK_DONE_LOG.md`](../../NEELIMA_WORK_DONE_LOG.md).

## 1. Why this review exists

The Study foundation and the sound-settings CSS fix were delivered in the previous round. The
owner asked for a fresh-eyes review before shipping: simplify anything overbuilt, remove
unused mode wiring, and cut what is not needed. The same request asked for a PDF viewer with a
highlighter and an "explain this" path to the AI.

The reconciliation brief that came with the request says not to modify application source,
not to start Study-3 or AI tutoring, and to finish and assess the foundation first. This
document follows that order. The PDF viewer and the AI explanation are therefore **designed
here and not implemented**. Nothing in `ui/src`, `src-tauri` or the tests was edited.

## 2. Baseline preserved

| Item | Value |
| --- | --- |
| Branch / HEAD | `checkpoint/3s4b-closure` / `f9e173e` |
| Changed or untracked paths before this work | 120 |
| `.tmp/` evidence | present, 41,732 files, untouched |
| Staged changes | none |
| Commits, resets, stashes, cleans | none |
| Application source, dependencies, versions | unchanged |

Three documentation files were added by this task: this assessment, `NEELIMA_ROADMAP.md` and
`NEELIMA_WORK_DONE_LOG.md`.

## 3. Verified versus reported

"Verified" means this assessment read the code, the test or the record and confirmed the
claim. "Reported" means a record states it and this assessment did not re-run it.

| Claim | State | Evidence |
| --- | --- | --- |
| Subjects, materials, sessions and a timer exist in Study Mode | Verified | `ui/src/study/studyData.ts`, `ui/src/components/StudyMode.tsx` |
| Cards, typed-answer questions and a practice loop exist | Verified | `studyData.ts` (`addCard`, `gradeCard`, `practiceQueue`), `ui/src/study/PracticeLoop.tsx` |
| Study data is WebView-local JSON, key `neelima.study.v1` | Verified | `ui/src/study/studyStore.ts` |
| No Tauri permission or capability was added for Study | Verified | Study imports only `../attachments` and local storage; no new command |
| Rust recognises `study` as a runtime mode | Verified | `src-tauri/src/session_mode.rs`, `ui.rs:1270` `ui_mode_session_set` |
| Study is separate from Coding workspace, tasks and terminal | Verified | Study storage is namespaced; no coding import; Coding tree stays mounted and hidden |
| The sound page CSS collision is fixed | Verified by reading; layout probe **reported** | `ui/src/styles.css:2171-2255` |
| Sound page looks correct in the running app | **Not verified** | app was not opened |
| Study screens look and behave correctly in the app | **Not verified** | app was not opened; only pure-logic and jsdom tests run |
| 657 UI tests pass at this source state | Reported | previous round; not re-run here (no source change since) |
| Adaptive Design System 2.0 exists as a named, specified system | **Not found** | no such term or record in the repository |

## 4. Fresh-eyes findings

### 4.1 Unused mode wiring (real, removable)

`ui/src/modeState.ts` declares a Study slice that nothing writes:

```
study: { route: "overview"; subjectId: string | null; documentId: string | null; sessionId: string | null }
```

- `createModeSession()` sets it to all-null (§3, line 26).
- `enterMode()` does not touch it.
- No other module writes `study.*`. A repository-wide search for `study.` and `study:` finds
  only the declaration, the initialiser, and the read in `StudyMode.tsx`.
- `StudyMode` receives `study={modeSession.study}` and reads only `study.subjectId`, which is
  therefore **always null**. Its route state is already local (`useState` in `StudyMode`).

Effect: the prop and the slice look like route restoration that does not exist. This is the
"unused modeState wiring" the owner asked to remove.

### 4.2 Overbuilt store for one consumer (real, removable)

`ui/src/study/studyStore.ts` is a module-level external store: a `current` value, a `Set` of
listeners, `subscribeStudyData`, and a `useStudyData` hook. It has exactly two consumers:
`StudyMode` (the hook) and `PracticeLoop` (the writer). There is no cross-tree consumer, no
background writer, no second mounted Study surface. The listener set and the hook add
indirection without a use.

A plain `useState` in `StudyMode` plus the two storage helpers keeps every behaviour:
persistence on each change, tolerant read, no per-tick writes. It removes the singleton and
the subscription plumbing.

### 4.3 Smaller points

| Point | Finding |
| --- | --- |
| Text cap mismatch | `studyData.MAX_DOCUMENT_TEXT` is 60,000 characters, but `attachments.MAX_ATTACHMENT_TEXT_CHARS` is 24,000, so an imported PDF or DOCX can never exceed 24k. The larger limit only applies to pasted text. Harmless, but the two numbers should say why they differ. |
| Practice timer start | `PracticeLoop` starts a review timer once per round; `StudyMode` syncs its controls to a running timer. Both are needed, but neither is exercised by a test or by hand. |
| Mode selection copy | `ModeSelection` describes subjects and materials, not cards or practice. Minor copy gap. |
| Statistics | All exported statistics are used by the surface; `subjectTotals`, `weekSeconds`, `weekSessions` each render. Nothing to cut there. |
| Cards keep a dead link | A card may reference a material; removing the material clears the link and keeps the card. Covered by a test. Correct choice. |
| `StudyChange<T>` | Small, used by every mutation. Keep. |

### 4.4 Sound-settings CSS verdict

The block at `ui/src/styles.css:2171-2255` is internally consistent:

- every rule carries `#app` and, where it competes with the shared grid, `.settings-panel`;
- the reason for that specificity is written in the block comment;
- bento spans are reset at 1000 px and 700 px, so no tile keeps a desktop span in a narrow
  window;
- coarse-pointer rules give 40 px targets;
- no leftover unprefixed `.sound-settings` rule remains, and the section overrides the
  default `settings-block` grid rather than duplicating it.

Nothing should be cut here. The earlier layout probe (1200 px and 420 px) is reported and not
re-run; the page was not viewed in the running app. Treat the visual result as unverified.

## 5. Cuts (proposed, then applied on 2026-12-14)

**Result:** C1, C2 and C3 are now in the source. C4 (copy) is not. See §9 for what
changed and how it was checked. The proposals below are kept as written, because
they are the reasoning behind the change.

Ordered by value. Each is small and reversible.

**C1 — Remove the Study slice from `ModeSessionState`.**
Delete `study` from `ui/src/modeState.ts` (declaration, initialiser), drop the `study` prop in
`StudyMode.tsx`, and remove the initial-route lookup in its `useState` initialiser.
*Test impact:* `ui/tests/mode-state.test.js` asserts the study object exists; that assertion
is a spec statement, so it changes with the contract. No other test reads it.
*Risk:* none functional; the removed state was never set.

**C2 — Replace the Study external store with surface state.**
Keep `readStudyData()` and a `writeStudyData(data)` helper in `studyStore.ts`. In
`StudyMode`, hold `const [data, setData] = useState(readStudyData)` and pass a `setData`
callback to `PracticeLoop` instead of having it import a writer. Delete the listener set, the
`current` singleton and `useStudyData`.
*Test impact:* none; the tests cover `studyData.ts` only.
*Risk:* low. The only behaviour to keep is "write on change, never on a tick", which already
holds. Do C1 and C2 as one small change, then re-run the UI suite and the build.

**C3 — Align the two text caps.** Set the document cap to the attachment cap, or comment why
pasted text may be longer than an extraction. Do this with C2 or later.

**C4 — Update the mode-selection copy** to mention practice. Cosmetic; do with any Study UI
change.

Not proposed: splitting `studyData.ts`. It is long (570 lines) but pure, flat and
covered; splitting it now would cost more than it saves.

## 6. PDF reader, highlighter and "explain this" — design for Study-3 and Study-4

This is the requested feature, designed and not built.

### 6.1 What already helps

- `pdfjs-dist` is a current dependency and already renders text for `attachments.ts`.
- The Study surface has subject, material and card routing and a versioned data record.
- The mode authority (`SessionMode::Study`) exists in Rust.
- The mode-selection audit (`PHASE3R-4A`) already states the rule that matters here: Study
  must not borrow the coding agent path, and mode checks belong in Rust.

### 6.2 What blocks it today

1. **Storage.** Study data is JSON in WebView `localStorage`. A PDF file and page highlights
   do not fit there. The reader needs the file in app data and an id to open it.
2. **No Study command surface.** Study has no Rust commands, so it cannot read a stored PDF or
   send a Study request under mode control.
3. **No page identity.** Extracted text keeps `[Page N]` markers, but a material has no page
   model, no positions and no section identity.

### 6.3 Reader (Study-3)

- New module `ui/src/study/pdfReader.ts`: open by document id, render page to a canvas at
  device pixel ratio, text layer for selection, zoom, page navigation, keyboard support.
- New module `ui/src/study/highlights.ts` (pure): selection to normalized rectangles, colour,
  note, list and delete; unit-testable without a DOM.
- Study data gains `documents.pageCount`, `documents.fileId` and `highlights[]`; schema
  version goes to 2 with a migration that keeps existing text-only materials.
- Rust: `ui_study_document_import`, `ui_study_document_bytes`, `ui_study_document_remove`,
  each mode-gated and path-confined to the Study library folder. No general file read.
- Highlight record: document id, page, quoted text, rectangles normalized to page size, colour,
  optional note, timestamps.
- Acceptance for this step: a highlight returns at the same page and position after a restart;
  a scanned page says "no text on this page" instead of pretending to be read.

### 6.4 Explain a highlight (Study-4)

- The highlight popover gets **Explain**. It shows the exact excerpt, the document title and
  the page before anything leaves the computer.
- The request goes to a Study path, not `ui_task_start`. Payload: mode `study`, the excerpt
  (bounded), the title, the page, and nothing else — no workspace, task, terminal, skills or
  editor context.
- Rust checks the runtime mode, builds the request, and returns the answer with the citation.
  The answer is stored on the highlight.
- Local model: works offline. Cloud provider: only after the explicit action, using the shared
  provider configuration.
- Unsupported answer: when the material does not cover the question, the answer says so. The
  prompt must allow that outcome, and the UI must show it as a first-class state.
- Tests: excerpt builder, citation mapping, mode refusal in Rust, no network on view or
  highlight, honest "not in your material" result.

### 6.5 Order

Do not start this before Study-1 lands the Rust boundary and the app-data store. Building the
reader on `localStorage` would be thrown away.

## 7. Risks

1. **Quota.** A real PDF in `localStorage` will fail or evict other keys. Move Study data
   before Study-3.
2. **False confidence from dead wiring.** The unused Study slice suggests restored routes. It
   must go before a report claims route restoration.
3. **Unverified UI.** The sound page, the practice loop and the timer were not seen in the
   running app. Only builds and logic tests were run.
4. **No Rust gate for Study actions.** Today Study performs no privileged action, so the risk
   is low. Any tutoring or file command must add the gate first.
5. **Open work can be hidden by new work.** 3R-4E is partial and 3S-5/3S-6 are open. Study
   progress must not be reported as closure of those.
6. **Roadmap gap.** The brief's Phase 4, 5 and 6 have no repository record. Scheduling them
   without the owner's scope statement would invent requirements.

## 9. Cleanup results (2026-12-14)

| Cut | Result | Evidence |
| --- | --- | --- |
| C1 Study slice | Applied. `ModeSessionState` holds only `activeMode` and `coding`; the `study` prop is gone; the mode-state test now asserts the absence. | `ui/src/modeState.ts`, `StudyMode.tsx`, `App.tsx`, `ui/tests/mode-state.test.js` |
| C2 Study store | Applied. `studyStore.ts` keeps only `readStudyData` and `writeStudyData`; `StudyMode` owns the record in state; `PracticeLoop` receives `onChange`. | `ui/src/study/studyStore.ts`, `StudyMode.tsx`, `PracticeLoop.tsx` |
| C3 text caps | Applied. One 24,000-character limit for new material, 60,000 for reading older records, explicit refusal above the limit, truncation reported by the extractor, limit shown in the UI and counted in the paste field. | `studyData.ts`, `attachments.ts`, `StudyMode.tsx`, new tests |
| C4 copy | Not applied. Low value; do it with the next Study UI change. | - |

A fourth defect was found and fixed during this pass: the Sound effects page was
still broken in the real application because `themeStyles.css` overrides
`.settings-block` with an equal-specificity rule that loads later. The earlier
layout probe had no `data-style` attribute, so it could not see the collision.
The page is now a single stacked column, and its rules are scoped one element
deeper than the theme rule. Lesson for later checkpoints: probe with the
application's real attributes, or verify in the running window.

### Foundation acceptance checklist

| Requirement | State |
| --- | --- |
| Subjects, materials, cards, sessions, timer persist | Verified by test and by a native run |
| Storage backend unchanged (`localStorage`, key `neelima.study.v1`) | Verified |
| No second copy of the record | Verified: one `useState` owner |
| Material limit consistent and honest | Verified by tests |
| Coding mode unaffected | Verified by the full UI suite; Coding was opened in the native run |
| Rust Study boundary | **Not present**; belongs to Study-1 |
| App-data storage and migration | **Not present**; belongs to Study-1 |

## 8. Recommendation

1. Accept Study-0 with C1–C3 as a single small change, then re-run `npm --prefix ui run build`
   and `npm run test:ui`, and open the app to see the Study surface once.
2. Then Study-1: Rust Study boundary plus the app-data store and migration.
3. Then Study-2 (file-backed material library) and Study-3 (reader, highlighter).
4. Only then Study-4 ("explain this" on a highlight), with the mode gate and citations.
