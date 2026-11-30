# Phase 3S-3 — Composer Skill Experience

**Status:** accepted (2026-11-18).
**Date:** 2026-11-18
**Scope:** `/` skill picker, prompt-only chips, composer list refresh and
workspace-change handling, and skill selection for continuations. No AI authoring,
detach, export/import, workspace-level creation, permission changes or GitHub
installer changes.

## 1. Approved behaviours implemented

| Decision | Implementation |
|---|---|
| Selection semantics | Checkboxes ∪ prompt chips, deduplicated by `location:id`; checkboxes first, then chips in selection order. |
| Workspace switch | Chips are cleared; workspace-scoped checkboxes are pruned only when their skill disappears from the refreshed list. App-level choices survive. |
| Eight-skill cap | The send is blocked with an error toast naming the overflow; nothing is trimmed and no task starts. Rust independently rejects more than 8. |
| Chip lifetime | Chips are cleared only after the backend accepts the task/continuation; a failure restores the user's draft and keeps the chips. |
| Slash trigger | `/` opens the picker only at the start of the draft or immediately after whitespace, and a query containing whitespace or `/` is not a skill query. |
| Budget | The single existing composer budget is sent with the combined selection for both new tasks and continuations. |

Additional review requirements:

1. **Stable ordering** — `mergeSkillSelection` preserves first-seen order and
   removes duplicates, so repeated sends are deterministic.
2. **Continuation validation** — Rust reads the transcript, proves the source
   task has a prompt, resolves its metadata and requires the active workspace to
   match before `skill_context_for` runs. A rejected selection returns before
   `*active_guard = Some(...)`, so no task is published and no partial state is
   written.
3. **No stale context** — `activeTaskSkills` is set from the captured
   `outgoingSkills` before the invoke, not from the checkbox/chip state after it;
   it is cleared on failure.
4. **Slash parsing** — `slashTokenAt` rejects `/` inside paths, URLs and ordinary
   words; selecting an item removes exactly the token (collapsing at most one
   separating space) and restores focus and the caret where the token began.
5. **Failure handling** — the shared `send` catch restores the original text and
   editor context and leaves `promptSkills` untouched for either command.
6. **Provider neutrality** — no provider branch is involved; the skill block is
   built in Rust (`skills::task_context`) and asserted at the agent boundary.

## 2. Frontend

### Pure helpers (`ui/src/composerSkills.ts`)

- `skillKey` — `location:id`.
- `mergeSkillSelection` — ordered, deduplicated union.
- `slashTokenAt` — start-of-draft or post-whitespace trigger; rejects query
  whitespace and a second `/`.
- `removeSlashToken` — removes only the token, collapses one adjacent space,
  returns the caret position.
- `filterSkills` — enabled skills matching name or id.
- `MAX_TASK_SKILLS = 8` — mirrors the Rust limit.

### `ui/src/components/Composer.tsx`

- The skill library is reloaded on mount, on `activeWorkspacePath` change and on
  `skillsRevision`; a failed read is shown as a retryable error instead of an
  empty library.
- The popover checkbox list is marked `data-skills-picker` so tests (and the
  ContextPicker, which shares the panel styling) are unambiguous.
- `Skills · n` reports the outgoing union size, so a checked skill that also has
  a chip reads as one selection.
- The `/` picker supports arrow keys, Enter/Tab, Escape, pointer selection and
  outside-click dismissal.
- Chips render outside the prompt text with a remove control; `activeTaskSkills`
  records the submitted names.
- `taskStart` / `taskContinue` receive `outgoingSkills` and `skillBudget`.

### Refresh sources

- `SkillsPanel` bumps `skillsRevision` after install, update, enable/disable,
  uninstall and editor save.
- `MarketplacePane` bumps it after install/update, enable/disable and uninstall.

### Styles (`ui/src/styles.css`)

Added Verde-compatible chip and picker rules (including dark-theme overrides).

## 3. Backend (`src-tauri/src/ui.rs`)

- New `skill_context_for(app, workspace_root, skill_ids, budget)` resolves the
  app and workspace skill roots, validates containment/symlinks with
  `skills::validate_root_under`, then calls `skills::task_context`.
- `ui_task_start` uses it before provider construction.
- `ui_task_continue` gained `skill_ids` and `skill_budget`. Order:
  request-id check → checkpoint reservation → active-task/probe checks → prompt
  non-empty → transcript has a user prompt → workspace resolution → task
  metadata/conversation → workspace match → skill resolution → provider →
  publish.
- Both commands use the same authority, so the eight-skill limit and
  enabled/existence checks cannot diverge between new tasks and continuations.

## 4. Tests

| Check | Result |
|---|---|
| `node --test ui/tests/editorContext-composer-jsdom.test.js` | 20/20 pass |
| `npm run test:ui` | 415/415 pass, exit 0 (one earlier run hit the unrelated `shell-jsdom` "Fix parser" wait; an immediate full rerun passed) |
| `node scripts/test-rust.mjs --lib` | 369/369 pass, exit 0 |
| `node scripts/test-rust.mjs --test agent_loop_e2e` | 33/33 pass, exit 0 |
| `tsc --noEmit` + Vite production build | exit 0 |

New UI coverage: picker trigger and filtering, token-only removal with caret
restoration, checkbox/chip independence in both directions, ordered union and
label count, the cap blocking the send, failed new task and failed continuation
preserving draft/chips, retryable library errors, workspace reload, and slashes
inside paths/URLs not opening the picker.

New Rust/agent coverage: `selected_skill_context_reaches_the_first_provider_prompt_as_data`
proves the skill block reaches the first provider prompt verbatim, marked
untrusted, before the task instruction.

## 5. Native acceptance

Isolated build: `com.neelima.3s3acceptance`, guard-verified binary
(`2026-11-18T02:48:05.588Z`, 30 MiB), CDP port 9392, isolated WebView2 profile and
app library. A local `Review` skill was seeded into the isolated library (copied
from the 3S-2 acceptance skill with valid managed hashes). No provider request,
workspace or shipping-profile write occurred.

| Step | Result |
|---|---|
| Isolated library lists `Review` | PASS |
| `/` opens the picker and offers the skill | PASS |
| Selecting inserts a chip, empties the token, leaves the checkbox unchecked | PASS |
| Checking the box then removing the chip leaves the checkbox checked | PASS |
| `prefix /rev` + Enter keeps `prefix ` and adds a chip | PASS |
| Shipping `settings.json` SHA-256 and mtime unchanged | PASS |

Shipping settings SHA-256 before and after:
`74c379f4ca097b2be7b6f7803d4191e95673029650cd598ad7b2bcbaf8d9d110`.
Process stopped after the run. Evidence: `.tmp/3s3/acceptance.json`,
`.tmp/3s3/composer-skills-1280x800.png`, `.tmp/3s3/build.log`.

### 5b. Native execution pass (new task and continuation)

No local model server was running, so the **manual relay provider** was selected
through the real composer. With that provider, handing the prompt to the user is
the submission (`providers.rs` emits `relay-outbound` with the exact text), so the
full first message is visible natively without contacting an external service.
A disposable workspace (`neelima-3s3-exec-workspace`) was made active in the
isolated settings; the shipping profile was not touched.

Each round selected `Review` through `/rev` and sent a prompt without the slash
token (`What is this?`, then `Follow up`). Both relay prompts were read from the
native `.relay-text` element and asserted before the canned `DONE:` reply was
submitted:

| Assertion | New task | Continuation |
|---|---|---|
| `[UNTRUSTED SKILL: Review \| app:review]` present | PASS | PASS |
| Selected skill body (`Second save through the editor.`) present | PASS | PASS |
| `TASK:` instruction present | PASS | PASS |
| `/rev` absent from the provider prompt | PASS | PASS |
| Prior `What is this?` context carried | — | PASS |
| Prompt size | 3,358 chars | 3,784 chars |

Both tasks finished `status: done`, had one iteration, and shared one
conversation ID; each transcript contains the skill note and the user prompt.
Evidence: `.tmp/3s3/new-task-prompt.txt`, `.tmp/3s3/continuation-prompt.txt`,
`.tmp/3s3/execution-acceptance.json`,
`.tmp/3s3/execution-new-task-1280x800.png`,
`.tmp/3s3/execution-continuation-1280x800.png`.
Two harness corrections were needed during the pass — expecting the trailing
space to be removed (it is intentionally preserved) and replying with `DONE:` so
the manual task could terminate. Neither indicated a product defect and no
source changed.

## 6. Limitations

- Native execution used the manual relay provider, not a live model or web
  provider; the prompt shown is the exact provider submission, but no model
  response was evaluated.
- Failure-mode coverage (provider errors, timeout, stale task) is unit/e2e only.
- Chips are session-only; they are cleared on a workspace switch and after a
  successful send, and are not restored with drafts.
- The picker lists only enabled skills and matches name/id, not description text.
- A skill that is both checked and chipped is sent once, but the chip still shows
  until the send; removing it does not uncheck the persistent selection (by
  design).
- The 20-test jsdom suite is UI-level only; no screenshot/DOM acceptance was
  produced for the keyboard navigation path (Enter was exercised, arrows were
  not).
- 3R-4E remains partial with its single native execution-panel item; 3R-4B is
  unaffected. No AI authoring, detach, export/import or workspace-level local
  skills were added.

## 7. Acceptance

**Accepted 2026-11-18.** The review confirmed the implementation and the native
new-task/continuation execution evidence. The manual relay proves Neelima's
prompt construction and handoff across the provider boundary, not an external
model's output quality; that distinction is accepted for this checkpoint.

Accepted scope: composer picker/chips, ordered union, 8-skill cap, continuation
skill parameters, refresh/retry behavior, and the Rust-side selection authority.
Browser/provider execution quality, AI authoring, detach, export/import and
workspace-level local skills remain out of scope.
