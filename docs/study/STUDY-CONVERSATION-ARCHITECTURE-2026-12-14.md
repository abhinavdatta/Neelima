# Study Mode — Conversation-First Architecture Proposal

> **Where this landed (added 2026-12-15, v0.8.4):** the conversation-first
> direction below is what got built on desktop — Study has a persistent chat
> per document, a mode-gated Rust request path (`ui_study_ask`), and one
> shared Settings dialog. A browser chat signed in with your own account
> (ChatGPT, Claude, Gemini) now answers Study questions too, through the same
> adapter runtime Coding uses; the manual relay is still refused. The mobile
> touch layout also exists now, but there is still no native Android/iOS
> target, so mobile acceptance (Study-9) is **not** done.
> Highlights/annotations, Exam/Study/Hybrid modes and quizzes are still
> unbuilt by design. This is a status note, not a rewrite: the proposal below
> is kept as it was written.

**Date:** 2026-12-14
**Owner:** Abhinav Datta
**Type:** read-only audit and design proposal. No application source changed.
**Branch / HEAD:** `checkpoint/3s4b-closure` / `f9e173e`
**Status:** awaiting owner review. Implementation checkpoints are not authorized by this document.

Companion records: [`NEELIMA_ROADMAP.md`](../../NEELIMA_ROADMAP.md),
[`NEELIMA_WORK_DONE_LOG.md`](../../NEELIMA_WORK_DONE_LOG.md),
[`STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md`](STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md).

---

## 1. Why this proposal exists

The owner's direction is clear: Study Mode must be a persistent, conversational learning
workspace, not a timer-and-subject dashboard. The existing Study foundation (subjects,
materials, timer, cards, sessions) stays, but it becomes supporting workspace around a
conversation.

The prompt asks for an audit and design proposal first, then checkpoint-by-checkpoint
implementation. This document is that audit and proposal. It does not change the app.

## 2. Audit result — what actually exists

"Verified" means the source was read. "Missing" means no implementation was found.

### 2.1 Coding Mode conversation (reusable patterns, not a reusable engine)

| Part | Finding |
| --- | --- |
| Entry point | `ui_task_start` (`src-tauri/src/ui.rs:2744`) → `agent::run` (`src-tauri/src/agent.rs:387`). |
| Coding coupling | The input requires a `Workspace`, project context selection, skills, a checkpoint snapshot, a workspace tree summary, a tool-call nonce, approval rounds and `HistoryStore` task records. |
| Call sites | Exactly two `crate::agent::run(input)` calls (`ui_task_start`, `ui_task_continue`), pinned by a Rust test in `checkpoints.rs`. |
| Provider layer | `Provider` enum (`providers.rs:19`): Web, Local, Api, Manual. One `send(task_id, conversation_id, text, first_of_task, kind)` surface for all four. |
| Request lifecycle | `RequestRegistry` (`request.rs`): one correlation id per send, state transitions, stream chunks keyed to the id. |
| Streaming to UI | Events on `agent::EVT`; the agent loop assembles chunks and emits transcript/stream updates. Assembly lives inside the coding loop. |
| UI | `Chat.tsx` (coding transcript, tool cards, approvals), `Composer.tsx` (887 lines, bound to the coding store and project context), coding `store.ts`. |
| Persistence | `HistoryStore` (`history.rs`): task directories with metadata + transcript JSONL, keyed by task/conversation. Coding semantics. |

**Conclusion:** there is no provider-only "ask and stream a reply" path. Study cannot reuse
`ui_task_start` without inheriting workspace tools, checkpoints, skills and approvals, which
the Phase 3R-4A audit explicitly forbids.

### 2.2 Message rendering

`ChatMarkdown` + `chatMarkdown` parse paragraphs, headings, lists, quotes, tables, code and
inline code. Verified limits:

- Links are not anchors. The destination is plain text. No external navigation.
- Images are deliberately disabled: an image node renders `[image: alt]` with **no `src`**, so
  no network request. This is a security decision, not a bug.
- No LaTeX, no SVG, no galleries, no image preview.

So "inline images, SVG and equations" is missing infrastructure, not a CSS gap. It belongs to
a shared rendering initiative used by both modes.

### 2.3 Settings

- One global `SettingsModal`, 10 tabs: Appearance, Sound effects, Providers, Local models,
  Context, Skills, Safety, Developer, Legal & Open Source, About.
- Rendered only in Coding mode: `App` mounts it for `activeMode === "coding"` (or boot
  failure). **Study Mode has no Settings entry point at all.**
- Settings are global and stored by Rust `SettingsStore`. There is no mode-scoped settings
  section and no concept of a tab being coding-only.

### 2.4 Study Mode today

- Routes: overview, subject, document, practice. Route state is local to `StudyMode`.
- Data: one JSON record in WebView `localStorage` under `neelima.study.v1` (subjects,
  materials text, cards, sessions, timer). No conversation, no messages, no provider use.
- No Rust command surface for Study. No capability or mode gate, because Study performs no
  privileged action.
- UI: `StudyMode.tsx` (about 680 lines) and `PracticeLoop.tsx`, `study.css`.

### 2.5 Platform

- `tauri.conf.json` bundles `["nsis"]` only. `src-tauri/gen` contains `schemas` and no
  `android` or `apple` project. The mobile product boundary exists in CSS and product rules,
  but **no mobile target is generated or tested in this repository**.
- No claim of mobile acceptance is possible until a mobile target exists.

## 3. Architectural decisions proposed

1. **One application, one provider runtime, one request lifecycle.** Study calls the same
   provider implementations and the same `RequestRegistry`. It does not construct a second
   HTTP client.
2. **A separate, mode-gated Study request path.** New Rust command(s) assemble a Study request
   from Study context only. No workspace, no tools, no skills, no approvals, no checkpoints.
   Rust rejects the call unless the runtime mode is `study` and the caller is the `ui` WebView.
3. **Study owns its conversations and domain data.** New Rust `StudyStore` in app data. Coding
   history is not reused and not written.
4. **The conversation is the primary surface.** Study Home, reader, practice and settings are
   destinations that keep the conversation alive; leaving a practice round returns to the
   same conversation.
5. **Shared rendering foundation, extended once.** Rich content (images, SVG, math) is built
   for both modes, not duplicated for Study.
6. **Settings stay one system.** Add a Study tab and a tab visibility rule by mode; do not
   build a second modal.

## 4. Proposed information architecture

```
Study Mode
├── Study Home            subjects, recent conversations, recent documents, progress, quick starts
├── Conversation          PRIMARY: sidebar + transcript + composer (+ optional context panel)
├── Library               subjects and materials (the current subject pages move here)
├── Reader                document reading, highlights, notes, citations (Study-3)
├── Practice              flashcards, quizzes, revision rounds (dedicated sub-workspace)
└── Settings              the shared modal, opened with Study tab set
```

### 4.1 Desktop layout

```
┌───────────────┬──────────────────────────────────────────────┬────────────────┐
│ New chat      │  Conversation title · subject · document      │ Context panel  │
│ Search        │  ────────────────────────────────────────────  │ (optional)     │
│ Conversations │  user bubble                                  │ Document /     │
│  Today        │  assistant answer (markdown, citations)       │ sources /      │
│  Earlier      │  ...                                          │ timer / notes  │
│ ─────────     │                                               │                │
│ Subjects      │                                               │                │
│ Materials     │  ┌─────────────────────────────────────────┐  │                │
│ Practice      │  │ composer: text, attach, mode, model     │  │                │
│ Revision      │  └─────────────────────────────────────────┘  │                │
│ ─────────     │                                               │                │
│ Study Home    │                                               │                │
│ Settings      │                                               │                │
└───────────────┴──────────────────────────────────────────────┴────────────────┘
```

- The left rail is collapsible (icon-only when collapsed), matching the Coding rail.
- The context panel is collapsible and closed by default, so the conversation has room.
- No terminal, no file explorer, no editor, no resource monitor in Study.
- Entering Study Mode opens the last conversation, or a new empty conversation.

### 4.2 Conversation surface

- Header: title (editable), subject chip, document chip, learning-mode switch, model chip,
  timer chip (opens the session tool).
- Transcript: user bubbles, assistant blocks rendered by the shared markdown renderer,
  message actions (copy, regenerate on the last answer), citations as clickable source
  references, streaming caret, stop control.
- Composer: multiline input, Enter to send, Shift+Enter newline, attach (document/image),
  subject/document context, mode, model, send/stop. Disabled with a clear reason when no
  provider is configured.
- Empty state: greeting, the selected subject, three example prompts, quick actions.

### 4.3 Study Home / Practice / Reader

- Study Home keeps the statistics, timer and session list that exist today, plus recent
  conversations and recent documents.
- Practice keeps the current card loop and gains quiz/revision sections. A round ends with
  "Back to conversation" and "Practice again", not a dead-end screen.
- The reader opens beside or instead of the transcript; the conversation stays mounted.

### 4.4 Mobile

- One column: conversation first, navigation in a drawer, composer pinned above the safe
  area, 44 px targets.
- Practice and reader open as full-screen sub-routes with a back control.
- This is a design target only. No mobile target exists to verify it (§2.5).

## 5. Settings mapping

| Tab | Study | Coding | Reason |
| --- | --- | --- | --- |
| Appearance | show | show | Shared presentation |
| Sound effects | show | show | Shared feedback |
| Providers | show | show | Shared provider configuration |
| Local models | show | show | Shared model infrastructure |
| **Study** (new) | show | show | Default learning mode, default subject, citation display, session defaults, practice preferences |
| Context | hide | show | Project context is coding-only |
| Skills | hide | show | Coding task guidance |
| Safety | show | show | Shared approval policy |
| Developer | hide | show | Coding diagnostics |
| Legal & Open Source | show | show | Shared |
| About | show | show | Shared |

Rules:

- One `SettingsModal`. A mode-aware tab list, not a second implementation.
- One settings record. The Study tab stores into the same `Settings` struct with a `study`
  group and serde defaults.
- Study opens Settings from the same bottom-left rail position as Coding.
- No coding-only control may render in Study; the tab is not listed.

## 6. Data ownership and persistence

| Data | Owner | Proposed storage |
| --- | --- | --- |
| Study conversations and messages | Study | `study/conversations/<id>.jsonl` under app data, index in `study/study.json` |
| Subjects, materials metadata, cards, sessions, timer, highlights, notes | Study | `study/study.json` (versioned) |
| Document bytes and extracted text | Study | `study/documents/<id>`, `study/text/<id>.txt` |
| Study preferences | Settings | `settings.json` → `study` group |
| Coding tasks, transcripts, workspace | Coding | Existing `HistoryStore` and `Settings`; untouched |

- **Migration:** on first run of the new store, read `neelima.study.v1` from `localStorage`,
  write it into `study.json` once, and record `migrated_from_localstorage: true`. The old key
  is left in place for one release as a fallback; a later checkpoint removes it.
- **Caps:** 200 conversations per space, 2,000 messages per conversation, 20,000 characters per
  message, 60 documents, 24,000 characters of extracted text per document (the current limit).
- **Writes:** one write per change, never per streamed token. The last answer is written when
  the stream completes or stops.

## 7. Security

1. Study commands are refused unless `SessionMode::Study` and the caller is the `ui` WebView.
2. Study requests carry only: conversation messages, the selected subject name, the selected
   document excerpts with page numbers, and the learning mode. No workspace path, no task,
   no terminal, no skills, no editor context.
3. Document reads resolve inside the Study data folder only. No arbitrary path is accepted.
4. Nothing is sent without an explicit Send. Opening a conversation, a document or a practice
   round never calls a provider.
5. Cloud providers require the same explicit send; the exact excerpts are shown before it.
   Local models stay local.
6. Markdown stays sanitized. Images and SVG need a scoped renderer with an allow-list, no
   scripts, no event handlers, no external references, and CSP unchanged.
7. Provider keys and existing ACL surfaces are untouched. No new permission is widened; the
   new commands are added to the same `allow-app-commands` set with a mode check.
8. One Study request at a time. Coding `ActiveAgent` is not used, so a Coding task and a
   Study answer cannot interleave.

## 8. Missing infrastructure (new work, in order)

1. **Rust Study request path** — mode gate, provider assembly, stream assembly with stop,
   events, error mapping. Reuses `Provider::send` and `RequestRegistry`.
2. **Rust Study store** — app-data files, migration, document bytes, validation.
3. **Study conversation model** — pure functions for create/rename/delete/append/title/
   normalize, with tests.
4. **Conversation UI** — sidebar, transcript, composer, streaming, actions.
5. **Shared renderer extension** — inline images, SVG, math (separate initiative shared with
   Coding).
6. **Settings parity** — Study tab, mode-aware tab list, Study settings group.

## 9. Dependency graph

```
Study-1A audit (this) ──► Study-1B design approval
        │
        ├─► Study-1C Rust study request path ──► Study-1D conversation model ──► 1E conversation UI
        │                                                                    └─► 1F settings parity
        └─► Study-1G Study store + migration ──► Study-2 material library ──► Study-3 reader
                                                     │
                                                     └─► Study-4 grounded tutoring ──► Study-5 modes
RICH-1 renderer audit ──► RICH-2 images ──► RICH-3 SVG ──► RICH-4 math ──► Study-7 technical learning
Study-6 notes/assessment ──► Study-8 revision/analytics ──► Study-9 platform acceptance
```

## 10. Checkpoint reconciliation

The recorded initiative is Study-0 … Study-9 (see the roadmap). The master prompt proposes a
different 8-step split. To avoid rewriting history, the recorded checkpoints stay, and the
conversation-first work is added as sub-checkpoints inside Study-1, with the recorded order
changed explicitly:

| Recorded | What changes | New sub-checkpoints |
| --- | --- | --- |
| Study-0 | assessment already done; cuts applied | — |
| Study-1 Architecture and Isolation | now runs first, and includes the conversation path and store | 1A audit (done), 1B design approval, 1C Rust request path, 1D conversation model + store/migration, 1E conversation UI, 1F settings parity |
| Study-2 Material management | delayed until 1E works; becomes the library behind the chat | — |
| Study-3 Reader | unchanged, follows Study-2 | — |
| Study-4 AI tutoring | grounding, citations, learning modes; its UI arrives in 1E | — |
| Study-5 Learning modes | verified behaviour and citation rules for Exam/Study/Hybrid | — |
| Study-6 Notes and assessment | unchanged | — |
| Study-7 Technical learning | depends on the shared RICH initiative | — |
| Study-8 Revision and analytics | unchanged | — |
| Study-9 Cross-platform acceptance | unchanged; needs a real mobile target first | — |

The order change is recorded, not hidden: Study-2 now follows the conversational foundation
instead of preceding it. Historical entries are untouched.

## 11. Acceptance tests mapped to checkpoints

| # | Test | Checkpoint |
| --- | --- | --- |
| 1 | Entering Study opens a conversation | 1E |
| 2 | Conversation is the primary surface | 1E |
| 3 | Answers stream from the shared provider runtime | 1C + 1E |
| 4 | Study conversations persist after restart | 1D |
| 5 | Coding conversations are unaffected | 1C + regression |
| 6 | One Settings system for both modes | 1F |
| 7 | Shared preferences consistent across modes | 1F |
| 8 | Study-only settings exist and persist | 1F |
| 9 | Coding-only settings absent in Study | 1F |
| 10 | No terminal or developer tools in Study | 1E |
| 11 | Documents import, store and reopen | Study-2 |
| 12 | Answers are grounded in selected material | Study-4 |
| 13 | Citations point at real pages | Study-3 + Study-4 |
| 14 | Images, SVG and equations render inline | RICH-2..4 |
| 15 | Flashcards and quizzes still work | Study-6 |
| 16 | Sessions and revision persist | Study-8 |
| 17 | Desktop layout works | 1E |
| 18 | Mobile works on a real target | Study-9 |
| 19 | Coding Mode regressions none | every checkpoint |
| 20 | Rust enforces mode, workspace and document boundaries | 1C + 1D |

## 12. Risks and open decisions

1. **Engine size.** The Study request path is new Rust: provider assembly, stream assembly,
   stop, error mapping, events. It is the largest single risk and must land before any chat UI.
2. **Provider coverage.** Web provider sessions are driven by browser automation, not HTTP.
   Proposed scope for 1C: API and local providers first; web-session Study support is a
   separate decision.
3. **No mobile target.** Mobile remains a design and CSS contract until a target is generated.
4. **Rendering gap.** Images are disabled by design today. Rich content needs its own
   sanctioned renderer; do not relax it for Study alone.
5. **Storage move.** Until `StudyStore` exists, `localStorage` cannot hold documents or
   conversations safely (quota, no file bytes).
6. **Single-request concurrency.** One Study answer at a time, like `ActiveAgent` for Coding.
7. **Open:** default model per conversation or a global default; whether Exam Mode blocks
   sending without a document; whether Study conversations can attach whole documents or
   excerpts only; math/SVG library licensing.

## 13. What this document does not do

- It does not modify the application, the dependencies or the version.
- It does not build the chat UI. A composer without a working engine would be the exact
  nonfunctional prototype the prompt forbids.
- It does not claim mobile support, streaming, or citations that do not exist.

## 14. Recommended first checkpoint

**Study-1C — Rust Study request path**, then **1D** (conversation model and store), then
**1E** (the conversation surface). Approval of this proposal authorizes 1C only; the UI follows
when a real answer streams end to end.
