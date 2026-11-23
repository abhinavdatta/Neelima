# Phase 3Q-3c — Settings and Dialogs

Checkpoint report. Branch `fix/vite-security`. Nothing was staged, committed,
pushed, reset, cleaned, stashed or branch-switched; all pre-existing work and
`.tmp/` evidence is intact and 3Q-4 was not started.

## 1. Audit findings addressed

| Finding | Requirement | Outcome |
| --- | --- | --- |
| A-6 | Settings reopen tab non-determinism | Reopens on Appearance; the reset moved out of a passive effect (a late effect could undo an early click) |
| F-3 / T-1 | Orphan labels, unexplained field rows | Rows are a label cell + one control cell; multi-control rows use `.field-controls` |
| F-4 | Danger actions looked neutral | Danger token colour, a separated `.danger-actions` group, outlined destructive confirm button |
| T-2 | Preview cards read as bright rectangles | Three-token palette strip per theme instead of a 109×42 near-white window mock |
| F-5 | Pending-draft test button silent | Already inline; unchanged (verified in the models panel) |
| F-6 | Dirty/discard flow | Footer Cancel now asks like the close button; confirm body explains the consequence |
| C-3 / G-1 | Native `window.confirm` | No native confirm remains; one `ConfirmDialog` at every call site (Settings, Composer, Sidebar, Marketplace, SkillsPanel, FileTree) |
| G-3 | Toast visual verification | Native: two stacked toasts, full-perimeter hairline, distinct success/warn tone, clear of dialog actions |
| G-4 | Empty-state consistency | Files tree (no workspace / empty) and Marketplace reuse `EmptyState` |
| G-5 | Loading-state consistency | New shared `Loading` primitive (skeleton sweep + label) in tree, editor host and marketplace |

## 2. Root causes fixed in this checkpoint

1. **Mis-gridded Settings rows (F-3).** `.field-row` is a two-column grid. Rows
   with three or more direct children auto-placed the third child back into the
   180 px label column: the Local-models model `<select>` sat under the label and
   the `Test` button stretched to 489 px (measured: select at x=384, button at
   x=580 w=489 before the fix). The same layout scrambled the Providers row.
2. **Late tab reset (A-6 weakening).** The Appearance reset lived in a passive
   effect, so it could run *after* a click and revert the tab. Moved to a layout
   effect; Escape registration moved with it so the dialog is dismissible from
   the first frame.
3. **Mount-time draft overwrite.** `useEffect(() => setDraft(s.settings), [s.settings])`
   re-applied the same object on mount, discarding a change made immediately after
   opening. It now syncs only when a *new* settings object arrives.
4. **Danger colour lost to specificity.** `#app .ghost` outranked
   `.modal .ghost.danger`, so destructive actions rendered in muted grey
   (measured `rgb(152, 167, 157)`). The tone is now stated at `#app` specificity
   with the `--v-danger` token.
5. **Clipped Settings navigation.** At 900×560 the nav was taller than the dialog
   and the modal clips overflow, so About was unreachable. The nav scrolls, and
   short windows compact it so all seven categories fit.
6. **Confirm dialog had no action styling.** `.confirm-body` / `.confirm-actions`
   had no CSS at all: buttons sat against the text and the destructive choice was
   link-like text. Added spacing and an outlined, tinted danger button.
7. **Stale left-stripe declarations.** `verde.css` still declared
   `border-left: 3px solid` on `.toast` (later overridden). Removed so the
   full-perimeter hairline cannot be reintroduced by cascade order.

Also corrected: the confirm label is now per action ("Remove", "Clear data",
"Enable full access", "Uninstall", "Delete task") instead of the generic "Remove"
for every danger prompt.

## 3. Files changed

| File | Why |
| --- | --- |
| `ui/src/components/SettingsModal.tsx` | Control-column rows, danger group, layout-effect open/reset/focus/Escape, guarded draft sync, per-action confirm label, footer Cancel asks |
| `ui/src/components/ui/ConfirmDialog.tsx` | Focus enters on Cancel, Tab trap, Escape stops at the dialog, focus restored on close, `aria-describedby` |
| `ui/src/components/ui/Loading.tsx` | New shared loading primitive (G-5) |
| `ui/src/components/ui/index.ts` | Export `Loading` |
| `ui/src/components/FileTree.tsx` | `EmptyState` for no-workspace/empty, `Loading` for tree and editor host |
| `ui/src/components/MarketplacePane.tsx` | `EmptyState` for "no installed skills match" |
| `ui/src/components/Sidebar.tsx` | Task delete uses the danger confirm with a "Delete task" label |
| `ui/src/components/SkillsPanel.tsx` | Uninstall uses the danger confirm with an "Uninstall" label |
| `ui/src/styles.css` | Field rows/control column/danger group, token previews, confirm dialog CSS, nav overflow + short-window compaction, loading/empty states |
| `ui/src/verde.css` | `#app`-specificity danger tone, outlined destructive confirm, stale toast stripe removed |
| `ui/tests/settings-jsdom.test.js` | New: 8 focused mounted tests |
| `ui/tests/fileTree-jsdom.test.js` | Selectors follow the shared loading/empty primitives; assertions strengthened (`.ft-loading`, `.ft-empty === null`) |
| `package.json` | `test:ui` runs the new suite |

No Rust, agent, provider-transport or permission-policy code was touched.

## 4. Behaviour preserved

- Tab navigation (arrow keys, Home/End) and the four-state footer indicator.
- Every setting and its persistence path (`settingsSet`, provider clear, skills).
- Dirty/clean semantics: Cancel/discard only through a confirmation; the saved
  state is never mutated by a declined discard (asserted in a test).
- Permission modes: switching to Full Access still asks first; declining restores
  the previous mode (native check E3).
- Confirmation/cancellation semantics of every `window.confirm` replacement, with
  the same messages and the same command calls behind them.
- Workspace confinement, approval flows and the destructive-command guard were not
  modified.

## 5. Verification

| Check | Result |
| --- | --- |
| `npm run test:ui` | **322 passed, 0 failed** (314 before, +8 new) |
| `npm --prefix ui run build` (tsc `--noEmit` + vite) | exit 0 |
| `tauri build --debug --no-bundle --config .tmp/3q3c/tauri.ckpt.conf.json` | exit 0 |
| `npm run test:rust` | not run — no Rust file changed in this checkpoint |
| Native acceptance (isolated build, disposable profile/workspace) | **43/43 checks**, `.tmp/3q3c/accept.json` |

Native measurements (`1280×800` unless noted):

- Appearance: 7 categories, focus on `settings-tab-appearance`, cards 84 px tall
  with three preview tokens each, no page overflow.
- Local models: every control's left edge is right of the label column; two
  `Test` buttons, both under 120 px wide.
- Providers: destructive group separated by a 1 px rule, danger colour
  `rgb(224, 132, 132)`, `Sign in` outside the group, row does not overflow.
- Discard confirm: Escape asks, focus on Cancel, `role="dialog"`,
  `aria-describedby` present; a second Escape cancels only the confirm and keeps
  the draft.
- Full Access confirm: danger styling, label "Enable full access", declining
  restores `ask_writes`.
- Toasts: two stacked, all four border widths equal (full perimeter), no overlap
  with the dialog's action row; reduced-motion emulation sets the loading sweep
  `animation-name: none`.
- 900×560: dialog `846×…` inside the viewport, Save/Cancel visible, no horizontal
  overflow, all seven categories reachable and About opens.
- Themes: Light persists and applies (`data-theme=light`), Pure Dark sets
  `data-theme-variant=pure-dark`, dark restored; closing returns focus to the
  Settings trigger and reopening lands on Appearance.

## 6. Evidence

`.tmp/3q3c/` — `A-appearance-dark-1280.png`, `B-settings-models-1280.png`,
`C-providers-dark-1280.png`, `D-discard-confirm-dark-1280.png`,
`E-full-access-confirm-dark-1280.png`, `F-toasts-dark-1280.png`,
`G-settings-light-900.png`, `G-confirm-light-900.png`,
`H-settings-light-1280.png`, `H-providers-light-1280.png`,
`H-confirm-light-1280.png`, `H-settings-pure-dark-1280.png`,
`H-settings-dark-final-1280.png`, `I-settings-dark-900.png`,
plus `baseline-*` captures of the pre-change state, `accept.json`,
`ui-tests*.log` and `build.log`.

## 7. Remaining defects and limitations

- **Home-screen vertical balance** remains outstanding, as agreed at review; it
  was deliberately not touched here.
- The Settings dialog is not a full focus trap (Tab can leave it). Focus enters,
  restores and stays logical; an app-wide trap belongs to 3Q-4.
- Toasts were verified natively for success and warning only; error/info tones are
  covered by the shared tone mapping and existing unit tests, not a native capture.
- `cargo fmt --check` remains red on pre-existing unrelated files (unchanged).
- The release installer was not rebuilt; only debug builds were produced.
- 3Q-4 (accessibility, motion, final acceptance) and icon customization were not
  started.
