# Phase 3Q-4A — Accessibility audit and keyboard navigation

Checkpoint: 3Q-4A (first of the 3Q-4 phase). Scope: audit + implementation of accessibility and
keyboard-interaction defects only. No redesign, no motion/transition work (that is 3Q-4C), no changes to
agent execution, permissions, providers, file-operation security or the accepted 3Q-3 titlebar/Settings
styling.

Branch `fix/vite-security`. Nothing committed, pushed, reset or stashed; all pre-existing uncommitted work
and `.tmp/` evidence preserved.

---

## 1. Findings

### 1.1 Defects found and fixed

| # | Finding | Where it was | Root cause |
|---|---|---|---|
| A-1 | Three modals declared `aria-modal="true"` but did not contain Tab: Settings, the diff review and the unsaved-close prompt. Focus walked out into the rail and the page behind the dialog. | `SettingsModal.tsx`, `DiffModal.tsx`, `FileTree.tsx` (`CloseConfirm`) | Each dialog was written independently. A Tab trap existed only inside `ConfirmDialog` (3Q-3c), as inline code, so nothing else could reuse it. |
| A-2 | Composer menus (editor context, permission mode, ideas, provider, project) could not be closed or navigated from the keyboard: no Escape, no arrow keys, no outside dismissal. The only exit was clicking the trigger again. Focus was never returned to the trigger. | `Composer.tsx` | Menus were built as pointer-only popovers; `aria-haspopup`/`aria-expanded` were already correct, which made them *look* accessible — but the behaviour behind the attributes was missing. That is why screenshots could not show the defect. |
| A-3 | The editor tab strip had `role="tablist"`/`role="tab"`, `aria-selected` and `aria-controls`, but every tab was a Tab stop and arrow keys did nothing. | `ui/src/components/ui/Tabs.tsx` | The Tabs primitive was extracted in 3Q-2a with the WAI-ARIA *roles* but deliberately without the keyboard contract; the contract was never added afterwards. |
| A-4 | The sidebar project-folder options popover was three plain buttons with no menu semantics and no keyboard exit. Worse, a document-level Escape handler would have been swallowed by the rail panel's own Escape handler (which closes the whole overlay), so "fix it on document" would have closed the panel instead. | `Sidebar.tsx` (`ProjectItem`) | The popover predates the menu patterns used by the composer; it only ever closed by choosing an item. |
| A-5 | No visible focus indicator on Settings checkboxes or on execution-history summary rows. | `verde.css` | The global `#app *:focus-visible` rule sets an outline, but both controls suppress it (browser checkbox rendering / `summary` with a custom marker), so the ring never became visible. |

### 1.2 Verified as already correct (no change)

- **Rail navigation**: all seven controls carry `aria-label` + `title` + `aria-current="page"`; the rail
  panel takes focus on its Close control, closes on Escape and on an outside press, and returns focus to the
  triggering button.
- **Approval card**: Approve/Reject are real `<button>`s with `aria-pressed`, each item names its tool and
  risk, "Submit decisions" stays disabled until every item is decided, and nothing executes before submit.
- **Live regions**: the toast stack is `role="status" aria-live="polite"`; provider diagnostics,
  file-tree notices/errors, the verdict card and the terminal status line all use `status`/`alert`
  appropriately.
- **Headings**: dialogs are `h2` (from `aria-labelledby`), Settings sections are `h3`; no skipped levels.
- **Labels**: Settings controls, icon-only buttons and the attachment input all have accessible names
  (covered by `G-1`).
- **Contrast**: 8 token pairs across Light, Dark and Pure Dark all pass (`.tmp/3q4a/contrast.json`,
  `ALL PAIRS PASS`). Body text 17.96 / 14.70 / 17.57; muted text 6.06 / 7.41 / 7.92; focus ring 3.05 in
  light (>= 3.0 for non-text). Tightest pairs: light focus ring 3.05 and light primary button 4.74.
- **Reduced motion**: app-wide `prefers-reduced-motion` handling already exists (unchanged; 3Q-4C owns the
  motion pass).

---

## 2. Files changed

| File | Change |
|---|---|
| `ui/src/focusTrap.ts` | **New.** One shared trap: `FOCUSABLE_SELECTOR`, `focusables(root)` and `trapTab(event, root, active)`. Tab-only by design — Escape stays with each dialog because its meaning differs (cancel / discard / close) and dialogs nest. A focus that escaped the dialog is pulled back to the first (or last, for Shift+Tab) control. |
| `ui/src/components/ui/ConfirmDialog.tsx` | Replaced its inline trap with `trapTab`; behaviour unchanged (focus starts on Cancel, Escape cancels and stops propagation, focus returns to the opener). |
| `ui/src/components/SettingsModal.tsx` | `trapTab` on the dialog element. Category nav keeps roving tabindex + arrows/Home/End; the tabpanel keeps `tabIndex={0}` so a keyboard user can scroll the active panel. |
| `ui/src/components/DiffModal.tsx` | `trapTab` on the dialog. Escape still closes without touching the file. |
| `ui/src/components/FileTree.tsx` | `trapTab` on the unsaved-close prompt, with focus entering on the safe choice (`Cancel`). |
| `ui/src/components/ui/Tabs.tsx` | Roving tabindex (the selected tab is the only Tab stop), ArrowLeft/ArrowRight/Home/End move focus *and* selection, Enter/Space still activate. |
| `ui/src/components/Composer.tsx` | Menu keyboard contract: Escape closes and returns focus to the trigger (stopping propagation), ArrowUp/ArrowDown/Home/End move through `[role="menuitem"]`, an outside `pointerdown` dismisses, and picking an item refocuses the surface that owned the menu. |
| `ui/src/components/Sidebar.tsx` | Folder options popover: `role="menu"` + `aria-label` + `aria-haspopup`/`aria-expanded` on the trigger, `role="menuitem"` items, focus enters on the first item, arrows/Home/End move, Escape closes **and stops propagation** (so the rail panel stays open) and returns focus to the trigger, outside press dismisses. Keys are handled on the popover element, not on `document`, because the rail panel already owns a document-level Escape. |
| `ui/src/verde.css` | Focus-ring coverage for the two controls that suppressed it: Settings checkboxes get an accent ring via `box-shadow` (outline would be clipped by the control's radius) and execution-history `summary` rows get an accent outline drawn inside the row. |
| `package.json` | Registered the two new test files in `test:ui`. |

Tests added/extended:

| File | Coverage |
|---|---|
| `ui/tests/focus-trap.test.js` (new, 6 tests) | Control collection order, wrap forward/backward, mid-list left to the browser, escaped focus pulled back, non-Tab keys and empty dialogs never intercepted. |
| `ui/tests/composer-menu-keyboard-jsdom.test.js` (new, 5 tests) | Trigger advertises menu + expanded state, Escape closes and refocuses, arrows/Home/End, outside press dismisses (inside does not), one menu open at a time. |
| `ui/tests/settings-jsdom.test.js` (+2) | `G-1` every Settings control has an accessible name; `G-2` Tab cycles inside the Settings dialog instead of leaving it. |
| `ui/tests/tabs-jsdom.test.js` (+2) | Selected tab is the only Tab stop; ArrowRight/ArrowLeft/Home/End move focus and selection. |
| `ui/tests/chat-jsdom.test.js` (+1) | Approval decisions are keyboard-native buttons: no `role="button"` or off-button click handlers, `aria-pressed` reflects each choice exclusively, submit stays gated until every item is decided, nothing executes before submit. |
| `ui/tests/shell-jsdom.test.js` (+1) | Folder options is a real menu: roles/labels, focus enters on the first item, arrows/Home/End, Escape closes without closing the rail panel and returns focus, outside press dismisses. |

---

## 3. Keyboard behaviour verified

Native acceptance used an isolated build: identifier `com.neelima.ckptacceptance`, disposable WebView2
profile and a disposable workspace under `%TEMP%`, `target/debug/neelima.exe` (33 MB debug, `--no-bundle`
with `tauri.topnav.conf.json`). The shipping profile and the user's workspace were not touched, and the
app was stopped afterwards (PID file verified at 0 processes).

Evidence: `.tmp/3q4a/keyboard-log.json`, `.tmp/3q4a/folder-menu-log.json` (real `Input.dispatchKeyEvent`
events, no programmatic `.click()` for navigation).

| Surface | Verified | Result |
|---|---|---|
| Shell tab order (1280×800) | 12 stops from Home → project button → provider → Search → Tools → Tasks → Settings → terminal toggle → minimise/maximise/close → composer project chip → composer | all reachable, every stop shows `outline solid rgb(34,192,125)` |
| Rail navigation | Enter on focused Search sets `aria-current="page"`, focus stays on the activated button | pass |
| Settings dialog | Opens with focus on the active category; 10 recorded Tab steps never leave the dialog; ArrowDown moves to Providers and Enter activates it; Escape closes; focus returns to the rail Settings button | pass (`stayedInside: true`) |
| Settings at 900×560 | same cycle, panel scrolls, dialog stays inside the viewport | pass |
| Composer permission menu | Enter opens (`expanded: true`, 3 items), ArrowDown/ArrowDown/End/Home land on Ask every time → Auto-approve reads → Full access → Ask every time, Escape closes and refocuses the trigger | pass |
| Ideas menu | opens, 8 items, Escape closes, focus returns to its trigger | pass |
| File explorer | Tools panel opens with focus on Close, "Browse project files" reachable, view switches to `files`, first row "Expand src", ArrowDown selects `README.md` and opens its tab | pass |
| Folder options menu (new) | `role="menu"` + label, 3 menuitems, focus on "Rename" after Enter, ArrowDown → "Open in Explorer", End → "Remove from list", Home → "Rename", Escape closes, rail panel survives, focus returns to the trigger, outside press dismisses — at both 1280×800 and 900×560 | pass |
| Approval workflow | covered by mounted jsdom tests (controls are buttons, `aria-pressed`, submit gate); not re-driven natively in this checkpoint | jsdom only |

Screenshots: `.tmp/topnav/3q4a-1280-tab-traversal.png`, `3q4a-1280-rail-focus-ring.png`,
`3q4a-1280-settings-tab-cycle.png`, `3q4a-1280-settings-focus-light.png`,
`3q4a-1280-settings-focus-pure_dark.png`, `3q4a-1280-composer-menu-arrows.png`,
`3q4a-1280-explorer-arrow-nav.png`, `3q4a-900x560-settings-tab-cycle.png`,
`3q4a-900x560-composer-menu.png`, `3q4a-1280-folder-menu.png`, `3q4a-900x560-folder-menu.png`.

---

## 4. Test and build results

| Check | Command | Result |
|---|---|---|
| TypeScript | `ui/node_modules/.bin/tsc --noEmit` | pass (`TSC_OK`) |
| UI tests | `npm run test:ui` | **340 / 340 pass**, 0 fail (was 323 before this checkpoint: +6 focus-trap, +5 composer-menu, +2 Settings, +2 Tabs, +1 approval, +1 folder options) |
| UI production build | `npm --prefix ui run build` | pass, largest chunk `xterm` 289.68 kB / `pdf` 494.58 kB |
| Native acceptance build | `tauri build --debug --no-bundle --config .tmp/topnav/tauri.topnav.conf.json` | pass (1m 18s) |
| Rust tests | — | not run: no Rust file changed in 3Q-4A |
| Extension tests | — | not run: no browser-extension file changed |

---

## 5. Deferred to later checkpoints (documented, not silently fixed)

1. **Focus restoration for two dialogs** — `DiffModal` and the unsaved-close prompt do not return focus to
   their opener on close (Settings and ConfirmDialog do). The diff can be opened from several places, and
   the close prompt's opener is often a tab that is being removed, so "restore to opener" needs a designed
   target rather than a blind `element.focus()`. → **3Q-4B**.
2. **Approval arrival is not announced** — the approval card has no live region, so a screen-reader user
   waiting on the agent gets no cue that input is required. Putting `aria-live` on the card itself would
   re-announce on every choice toggle, so this needs a dedicated announcement element. → **3Q-4B**.
3. **Rail scrim is pointer-only** — `.rail-scrim` dismisses on click and is `aria-hidden`; keyboard users
   close the overlay with Escape or the panel's Close button, so this is not a blocker. → **3Q-4B**.
4. **Terminal body** — xterm.js owns focus inside the terminal; the ring lives on the panel's header
   controls. No change made; a terminal-specific focus treatment belongs with the 3Q-4C motion pass.
5. **Carried from 3Q-3c and still untested**: installed-skill verification and update-diff native
   verification. Short-window toast stacking is covered by jsdom only; native capture is owed at 3Q-4D.
6. **Tight contrast margins** — light focus ring 3.05 against a 3.0 floor and light primary-button text
   4.74 against 4.5 leave little headroom for any future palette tweak. Recorded, not changed.
