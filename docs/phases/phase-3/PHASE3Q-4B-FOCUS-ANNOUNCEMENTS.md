# Phase 3Q-4B — Focus restoration and approval announcements

Checkpoint: 3Q-4B (second of the 3Q-4 phase). Scope: the two accessibility items 3Q-4A found and
explicitly deferred — dialog focus restoration, and a screen-reader announcement for an arriving approval
request. No motion work (3Q-4C), no toast/skill verification (3Q-4D), no palette or layout redesign, no
change to approval execution, permissions, providers or Rust.

Branch `fix/vite-security`. Nothing committed, pushed, reset or stashed.

---

## 1. Root causes

| # | Finding | Cause |
|---|---|---|
| B-1 | The diff review never returned focus. Closing it left focus on `document.body`, so the next Tab started at the top of the application. | `DiffModal` focuses its own dialog on open and had no counterpart on close. Nothing captured the opener, so there was nothing to return to. |
| B-2 | The diff opener is often gone by the time the review closes — an execution-history row re-renders, a `Preview diff` button inside an approval card is replaced when that card is submitted, the reviewed tab is closed. A naive `opener.focus()` on such a node is a silent no-op that still leaves focus on `body`. | No distinction existed between "the opener" and "a valid focus target". |
| B-3 | The unsaved-close prompt had the same gap, with a harder case: the *primary* path destroys the element that opened it (the tab being closed). | The prompt's handlers only mutated state; nothing owned "where focus goes next". |
| B-4 | Nothing announced an arriving approval request. The card is visible and keyboard reachable, but a screen-reader user waiting on the agent had no cue that input was required. | The transcript is not a live region, and the card cannot be one: it would re-announce on every Approve/Reject press and every expanded argument block. No dedicated announcement surface existed. |
| B-5 | *(found while testing 3Q-4B, pre-existing from 3Q-4A)* Enter or Space on a tab's `×` did nothing: the tab's own key handler ran first, called `preventDefault()` and activated the tab, swallowing the button's click. A keyboard user could not close a tab at all. | The 3Q-4A keyboard contract was added to the `role="tab"` element without the standard composite-widget guard `event.target !== event.currentTarget`, so keys aimed at the nested close button were treated as keys aimed at the tab. |

B-5 is the one that could not have been found from a screenshot or a unit test written against the handler
alone — it only surfaced when a real key event was sent to a real close button in the acceptance build.

---

## 2. Files changed

| File | Change |
|---|---|
| `ui/src/focusRestore.ts` | **New.** `isUsableFocusTarget(el)` (connected, not `disabled`, not `body`, not inside `[hidden]`/`aria-hidden="true"`; deliberately no layout test, because `getClientRects()` is empty in jsdom and a geometry gate would be untestable and would reject valid targets mid-resize) and `restoreFocus(opener, fallbacks)` which tries the opener then each fallback and returns the element actually focused, or `null` when every candidate was unusable. |
| `ui/src/components/DiffModal.tsx` | Captures the opener in a **layout** effect (before the existing effect focuses the dialog); on close the cleanup restores focus with fallbacks tied to the file under review: the file-tree row for that path (compared in JS so a path with quotes cannot break a selector) → the selected editor tab → the editor pane. |
| `ui/src/components/FileTree.tsx` | Records the control that asked to close a tab (`requestCloseDocument`, Close all); adds a deterministically applied post-render focus request (an effect that only acts when a close asked for it, cleared on use — no timers); Cancel/Review restore to the opener or the active tab; Discard focuses the nearest surviving tab, or the empty state when the last tab goes. `.fw-editor` and a new `.fw-empty-target` wrapper are programmatic focus targets. |
| `ui/src/components/ui/Tabs.tsx` | **B-5 fix:** the tab's Enter/Space/arrow handling ignores events whose target is the nested close button, so the button keeps its own activation. |
| `ui/src/approvalAnnouncements.ts` | **New.** Announcement-safe wording: `describeApproval` (action + bounded 64-char target), `commandProgram` (the program only — leading `VAR=value` assignments are dropped, arguments never announced), `approvalAnnouncementText` (one sentence; a batch lists every request in order). |
| `ui/src/components/ApprovalAnnouncer.tsx` | **New.** Two alternating, visually hidden `role="status"` `aria-live="polite"` `aria-atomic="true"` regions. Each newly pending id (`call:<id>` / `bridge:<request id>`) is announced once; the sentence is written into the region that is currently idle. |
| `ui/src/App.tsx` | Mounts `<ApprovalAnnouncer />` once in the app shell, next to (not inside) the approval card. |
| `ui/src/verde.css` | `.sr-only` (clipped, not `display:none` — a `display:none` node is not announced) and an inset focus ring for the editor pane / empty state so a programmatic focus target reads as a deliberate region boundary. |
| `package.json` | Registered `approval-announcements.test.js` and `focus-restore-jsdom.test.js` in `test:ui`. |

Tests added/extended:

| File | Coverage |
|---|---|
| `ui/tests/focus-restore-jsdom.test.js` (new, 6) | Review restores its opener; review whose opener was removed falls back to the reviewed file's editor tab; cancelling the close prompt restores the tab's `×`; discarding focuses the surviving tab; closing the last tab focuses the empty state (never `body`); the prompt keeps its Tab trap and Escape never discards the draft. |
| `ui/tests/approval-announcements.test.js` (new, 10) | Wording (single, batch order, unknown tool, no target); a command is named by program with no arguments or inline secrets; no payload and no unbounded target reaches the announcement; a new request is announced once into a polite atomic status region; choice changes and unrelated renders never re-announce; two identical-looking batches are both announced via the other region; a bridge approval is announced once per request id; a restored transcript announces nothing. |
| `ui/tests/tabs-jsdom.test.js` (+1) | Keys aimed at the close control are not intercepted by the tab. |

---

## 3. Focus-restoration behaviour and fallback rules

**Diff review** (`DiffModal`)
1. On open: the element focused at that moment is captured (layout effect, before the dialog takes focus).
2. On close — Cancel, Close, backdrop, Escape, or a completed Apply:
   - opener, if usable;
   - else the file-tree row whose `data-path` equals the reviewed path;
   - else the selected editor tab (`[role="tab"][aria-selected="true"]`);
   - else the editor pane;
   - else focus is left untouched (never forcibly moved to `body`).

**Unsaved-close prompt** (`CloseConfirm`)
1. On open: the control that asked (`×`, the tab, "Close all", or Escape-from-editor) is captured.
2. **Cancel** → the opener if usable, else the active tab. The draft and every tab survive.
3. **Review & save first** → the diff gate opens and owns focus; its own restoration then applies.
4. **Discard** → the nearest surviving tab (the newly selected one), else the empty state when the last tab
   closes. A removed tab is never focused.

Nested behaviour is unchanged: the prompt keeps the 3Q-4A Tab trap, Escape does not bypass it (it neither
discards nor closes — the prompt's pre-existing semantics), and no global document-level Escape handler was
added.

---

## 4. Announcement behaviour and live-region semantics

- **Surface:** two `div.sr-only` regions in the app shell, `role="status"`, `aria-live="polite"`,
  `aria-atomic="true"`. `role="status"` already implies politeness; `aria-live` is stated explicitly so the
  behaviour does not depend on implicit-role support, and `aria-atomic` makes the whole sentence read as one
  unit.
- **Why two regions:** a live region only speaks when its content *changes*. Two batches can be worded
  identically (two writes to the same path), so the second batch is written into the region that is idle and
  the first is cleared. No timer, no key, no audible counter.
- **Why not on the card:** the card would re-announce on every Approve/Reject press and every expanded
  argument block; the card is also re-rendered by unrelated state.
- **One sentence per batch:** `Approval requested: Write hello.html. Focus the approval card to approve or
  reject.` / `3 approvals requested: Write hello.html · Write hello.md · Read README.md. …` A batch is
  everything that becomes pending together, so three parallel calls produce one announcement, in document
  order.
- **What is never said:** raw arguments, file contents, or a full command line. A command is announced by
  program only, with leading `VAR=value` assignments stripped. Targets are bounded to 64 chars with an
  ellipsis.
- **Silence:** no announcement on choice changes, expansions, unrelated re-renders, or historical approval
  entries restored with a past task (only live `pendingCalls` / `bridgeApproval` are considered).
- **No side effects:** the announcer reads state and writes only its own hidden text. It cannot approve,
  reject, delay or alter execution, and it does not change the approval state machine.

---

## 5. Test and build results

| Check | Command | Result |
|---|---|---|
| TypeScript | `ui/node_modules/.bin/tsc --noEmit` | pass (`TSC_OK`) |
| UI tests | `npm run test:ui` | **357 / 357 pass**, 0 fail (was 340 at 3Q-4A: +6 focus-restore, +10 announcements, +1 tab-close keys) |
| UI production build | `npm --prefix ui run build` | exit 0 |
| Tauri debug build | `tauri build --debug --no-bundle --config .tmp/topnav/tauri.topnav.conf.json` | exit 0 |
| Rust tests | — | not run: no Rust file changed |
| Extension tests | — | not run: no browser-extension file changed |

The first native acceptance run failed at "timed out waiting for close prompt" and exposed **B-5**; the fix
and its regression test above were added, and the whole acceptance was re-run from a rebuilt binary. The
final run is the one reported below.

---

## 6. Native acceptance evidence

Isolated build `com.neelima.ckptacceptance`, disposable WebView2 profile and temp workspace
(`%TEMP%\neelima-topnav-*`), `target/debug/neelima.exe`, real `Input.dispatchKeyEvent` /
`Input.insertText`. No provider is configured in this profile, so a *real* approval request cannot be
produced natively — see limitations.

`.tmp/3q4b/accept-log.json`:

| Step | 1280×800 | 900×560 |
|---|---|---|
| Review opened from the keyboard (`Review & save`, Enter) | focus inside `div.modal.diff-modal`, `role="dialog"` | same |
| Escape closes the review | `document.activeElement` = `button.btn-yes` ("Review & save") — `restoredToReviewButton: true` | same |
| Dirty tab `×` + Enter opens the prompt | focus on `button.btn-no` ("Cancel") | — |
| Cancel | focus back on `button.editor-tab-close` (`Close README.md (unsaved changes)`) — `cancelRestoredToCloseControl: true`; draft still dirty | — |
| Tab ×2 → "Discard changes" + Enter | `tabsAfterDiscard: 0`; focus on `div.fw-empty-target`, `isBody: false` — `emptyStateFocused: true` | — |

Live region in the real WebView (idle page): two regions, `role=status`, `aria-live=polite`,
`aria-atomic=true`, `1×1` px, `position: absolute`, `clip-path: inset(50%)`, text empty
(`silentWhenIdle: true`); CDP `Accessibility.getFullAXTree` reports them as non-ignored `status` nodes with
`live: polite`, `atomic: true` (`axHasApprovalRegion: true`).

Screenshots: `.tmp/3q4b/3q4b-1280-focus-restored.png`, `3q4b-1280-close-prompt.png`,
`3q4b-1280-empty-focus.png`, `3q4b-900x560-focus-restored.png`.

Supporting scripts: `.tmp/3q4b/accept.js`, `.tmp/3q4b/probe.js` (the diagnostic used after the first
failure), `.tmp/3q4b/probe.json`.

---

## 7. Remaining limitations

1. **No real screen reader was run.** The announcement contract is verified by DOM/ARIA assertions, by the
   mounted announcer tests, and by the native accessibility tree (`live: polite`, `atomic: true`). No NVDA,
   JAWS or Narrator session was performed, so "announced exactly once" is an ARIA-contract result, not an
   observed spoken result. Windows Narrator was not automated here.
2. **No native approval arrival.** The isolated profile has no provider (an approval requires the agent to
   request a tool). Native evidence therefore covers the live regions' presence, clipping and accessibility
   exposure — not a spoken arrival. The arrival wording and de-duplication are covered in jsdom only.
3. **Multiple distinct batches in one session** are verified in jsdom (the alternating-region test), not
   natively.
4. **Escape on the unsaved-close prompt still does nothing** (pre-existing; it neither discards nor closes).
   Changing that would change established dialog semantics, which this checkpoint was told to preserve. It is
   a candidate for the 3Q-4D review rather than a silent fix.
5. **An opener removed with no related control leaves focus where it is.** `restoreFocus` deliberately
   refuses to move focus to `body`; when every fallback is absent the outcome is "unchanged", not "guessed".

---

## 8. Follow-up: rail scrim carryover (closed after review)

3Q-4A deferred "the rail scrim is pointer-only" to 3Q-4B, and the first 3Q-4B report did not close
it. This section closes it.

**Inspection result: nothing was broken.** The scrim does not need to become a control, and no
second dismissal mechanism was added.

| Behaviour | Implementation | Verified |
|---|---|---|
| Escape closes the overlay | `Sidebar` attaches a document `keydown` while a panel is open (`preventDefault` + `stopPropagation`), and there is exactly one such handler | native, 900×560 and 1280×800 |
| The Close control is keyboard operable | `<button class="rail-close" aria-label="Close panel">` is a real button, so Enter/Space synthesise a click; it receives focus when the panel opens | native (Enter), jsdom |
| Focus returns to the correct trigger | `togglePanel` records `event.currentTarget`; `closePanel(true)` refocuses that exact node | native: focus lands on the `Projects and recent tasks` rail button, and its `aria-expanded` returns to `false` |
| Scrim dismisses by pointer | `.rail-scrim` is `aria-hidden="true"`, has no `role` and no `tabindex`, and lives *inside* the `<aside>` as a sibling of `#rail-panel`; it closes on its own `click` (the document-level outside-press handler ignores anything inside the aside) | native click at the scrim centre → overlay closed, focus back on the trigger |
| The scrim never traps or steals keyboard interaction | not focusable, so it cannot take focus or appear in the tab order; eight real Tab steps through the panel never reached it and the panel stayed open | native + jsdom |

**One robustness change:** `closePanel` restored focus through `requestAnimationFrame`. The rail
trigger is never unmounted with the panel, so nothing needs a frame boundary — and a backgrounded
window throttles rAF, which could drop the restoration entirely. It now uses `queueMicrotask`, the
same mechanism the dialogs use.

**Tests added** (`ui/tests/shell-jsdom.test.js`, +3):

- the overlay's Close control is a real button that closes the overlay and restores focus to the trigger;
- the scrim dismisses by pointer only, is never a stop in the tab order, and has no role or `tabindex`;
- a pointer press inside the panel never dismisses it.

**Native evidence:** `.tmp/3q4b-followup/accept-log.json`, four `3q4b-followup-*.png`, `accept.js`.
UI suite at this point: **360 / 360**.

**Remaining limitation:** the rail panel is not a focus trap (by design — it is a popover, not a
dialog). Tabbing past its last control leaves the panel open and moves focus into the page behind
it; Escape, the Close button and the scrim all still dismiss it from there. Recorded, not changed.
