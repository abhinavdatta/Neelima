# Consolidated phase record

The complete source reports are preserved below.

---

## Source record: PHASE3Q-3C-SETTINGS-DIALOGS.md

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


---

## Source record: PHASE3Q-3C-SETTINGS-VISUAL-PASS.md

# Settings — Visual System Pass

Part of 3Q-3c (Settings and dialogs), delivered after the topbar repair. It
restyles the **existing** Settings surface: same tabs, same fields, same save
pipeline, same confirm dialog, no new dependencies, no behaviour change. The
only markup changes are section grouping (`settings-group`) and the connected
provider row's label cell.

## 1. What was wrong

The Settings behaviour was already correct — `settings-jsdom.test.js` (F-3, F-4,
F-6) pins one label cell and one control cell per row, grouped destructive
actions, and draft discarding. The problem was purely that the panel had never
received the Verde treatment:

1. **Fields were the OS defaults.** Only `.row-item` / `.add-form` inputs were
   themed (Providers → custom URL, Safety in older builds). The real Settings
   rows use `.field-row`, so every text/number field, select and checkbox came
   from the platform: light grey boxes with black text, a blue checkbox tick and
   a native dropdown chevron — inside a **dark** modal. This is the "basic HTML
   boxes" look.
2. **No width scale.** Single-control rows put the control in a
   `minmax(0,1fr)` grid column, so "Max iterations" was a 600 px-wide box for a
   two-digit number.
3. **No row rhythm or surface.** Rows were separated by nothing but padding, and
   the whole panel sat directly on the modal background, so the tab content was
   a loose list of controls with no container.
4. **Actions were link-like text.** `Test`, `Refresh`, `Sign in` rendered as
   coloured text rather than buttons, and the destructive provider actions were
   coloured but not shaped like a danger group.
5. **Local models was one flat list.** The two bold provider names were laid out
   as ordinary rows, so `LM Studio` read as a label for the rows that followed
   rather than the start of a new block.
6. **The connected provider row stranded its adapter name.** `ChatGPT` in the
   200 px label column, the adapter name at the start of the control column, and
   a `flex:1` spacer pushing the actions to the far right — a lone word in the
   middle of the row.
7. **Skills kept light-only colours.** The import note was `#fff4df` cream with
   brown text, and the SKILL.md preview panes were `#f8faf9` white — both
   unreadable as intended in Dark and Pure dark.
8. **About was a heading over one stranded sentence** in an otherwise empty tab.

## 2. What changed

`ui/src/verde.css` — one token-driven form system scoped to
`#app .settings-panel`, so it cannot leak into other dialogs or the composer:

- **Section surface**: `> section` becomes a real card
  (`--v-surface-2`, `--v-line`, `--v-r-md`, `max-width: 760px`), with display
  typography for the heading and a 62ch measure on the description. The Skills
  tab opts out (`.skills-settings-section`) because it owns two bordered cards.
- **Fields**: `input` / `select` / `textarea` get `--v-surface`,
  `--v-line-2`, `--v-r-sm`, 34 px height, Inter 12.5 px, an accent focus ring
  and placeholder/faint tones. Selects lose the platform chrome and get a
  two-gradient chevron tinted with `--v-muted`. Checkboxes become 16 px
  token-filled boxes with a drawn tick.
- **Width scale**: text 420, number 180 (140 inside `.field-controls`), select
  340, so a field's size now says what kind of value it takes.
- **Rows**: `200px minmax(0,1fr)`, 11 px rhythm, a `--v-line` hairline between
  rows, a real label hierarchy (`--v-ink` bold vs `--v-ink-2` 500) and a
  full-width checkbox row instead of a label squeezed into the label column.
- **Actions**: ghost buttons become compact outlined controls on the same 32 px
  rhythm as the fields; `.danger` gets a tinted danger border/background;
  `.btn-ok` gets the settings sizing. Presets reuse the theme-card language.
- **Groups**: new `settings-group` / `settings-group-head` blocks with an
  optional mono annotation (`http://localhost:11434`), separated by a hairline.
  Applied to Local models (Ollama / LM Studio), Providers (Connected / Add a
  provider), Context (Budget / Defaults) and Safety (Approvals / Execution).
- **Provider row**: the name and adapter stack in the label column
  (`.provider-name`), so the control column is purely actions.
- **Skills surfaces**: the import note uses
  `color-mix(--v-warn …)` for its surface/border/text; SKILL.md panes use
  `--v-surface-2` + `--v-mono`; installed-skill separators and metadata use
  `--v-line` / `--v-muted`.
- **About**: `N` monogram + wordmark + mono subtitle above the existing privacy
  paragraph.
- **Nav counts**: the Providers badge becomes a mono counter pill.

`ui/src/components/SettingsModal.tsx` — grouping wrappers and heads, the
provider label cell, and the About identity block. No field, handler, aria
attribute or save path changed.

## 3. Verification

| Check | Result |
| --- | --- |
| `tsc --noEmit` (ui) | pass |
| `node --test ui/tests/settings-jsdom.test.js` | 8/8 pass (A-6, F-3, F-4, F-6, save, Escape, two ConfirmDialog) |
| `npm --prefix ui run build` | pass |
| `tauri build --debug --no-bundle` (acceptance config) | pass |
| Native captures, 7 tabs × 3 themes at 1280×800 | `.tmp/topnav/after-{dark,light,pure_dark}-<tab>.png` |
| Native captures at 900×560 (Appearance, Local models, Safety, Skills) | `.tmp/topnav/after-900x560-*.png` |
| Live geometry probe | `.tmp/settings-ui/probe-geom.js` output: modal 940×485, panel 733×340, section 685×180, field 34 px |
| Before/after inventory | `.tmp/settings-ui/before-*` vs `.tmp/settings-ui/after-measure.json` |

Measured field style after the pass (dark): `rgb(22, 29, 25)` background,
`1px rgb(51, 65, 58)` border, `8px` radius, `34px` height, `12.5px Inter` —
i.e. the theme tokens, where before it was the platform field.

The acceptance run uses the disposable `com.neelima.ckptacceptance` build, a
temporary workspace and an isolated WebView2 profile; the shipping profile and
the real workspace were not used.

## 4. Remaining defects and limitations

- Toasts overlapping the footer on short windows is unchanged from 3Q-3c (the
  compact toast stack covers it); nothing was changed here.
- Skills rows beyond "no skills installed" (installed list, update diff) were
  styled by token but not captured natively, because the acceptance profile has
  no installed skills.
- The dialog is still not a full focus trap (3Q-4).
- The Windows application icon is still blue, not Verde emerald (separate
  branding task).
- The release installer predates this pass; only debug builds were produced.


---

## Source record: PHASE3Q-3C-TOPBAR-REPAIR.md

# Top Navigation Bar — Alignment & Visual Repair

A focused defect correction, not a roadmap phase. It fixes the titlebar's layout
and appearance only: no homepage, composer, agent, provider, permission,
settings-behaviour or dialog work was touched, and nothing was added to the
dependency list.

## 1. What was wrong (measured, not guessed)

The acceptance build was launched at 1280×800 and 900×560 and the header was
measured over CDP before anything was edited (`before-probe.json`).

| Element | 1280×800 | 900×560 |
| --- | --- | --- |
| Rail (`.sidebar`) | x 0 → 72 | x 0 → 72 |
| Main panel | x 72 → 1279 | x 72 → 900 |
| **Titlebar** | **x 96 → 1255** | **x 96 → 876** |

1. **24 px surface notch on both sides of the header.** `.main-panel` owns the
   shell's content gutter as `padding: 0 var(--panel-gutter)` (24 px).
   `.titlebar` is the panel's first child, so its background **and its 1 px
   bottom hairline** were painted inside that padding box: 96 → 1255 instead of
   72 → 1279. The bar read as a strip floating inside the workspace, separated
   from the rail it should join. This is the inset the screenshot showed.
2. **Three surfaces met at the top-left.** Header `--v-surface` (#161d19 dark /
   #ffffff light), rail `--v-rail` (#141a16 / #eef1ed), workspace `--v-canvas`
   (#101613 / #fcfdfc). Even where the bar did reach, it never read as the same
   chrome as the rail.
3. **The app name was a second Settings button.** The left identity was
   `<button class="assistant-select" aria-label="Open Settings">` containing the
   **Settings gear glyph** inside the emerald square plus a chevron. So the
   "logo" was the gear icon, the brand opened Settings, and the real brand mark
   (the `N` monogram) was only in the rail — two different marks in the same
   corner. That is the inconsistent branding.
4. **The workspace title was styled as a debug label.** `.topbar-context` was
   `--v-mono` 10.5 px, letter-spacing .04em, `--v-muted` — quieter than both the
   brand and the window controls, although it is the page title. It was also
   centred by a `1fr minmax(120px,1fr) 1fr` grid: centred in the panel, not in
   the space the two control groups leave (676 vs 660.5 at 1280 — 15.5 px off).
5. **The right group had no internal hierarchy.** Four 30 px controls in one
   row (terminal | min | max | close), icons 16/14/14/14, no seam between the app
   control and the window chrome, and the dark close hover still used the light
   theme's `#f7e3e3` fill — a near-white flash in Dark and Pure Dark.

## 2. What changed

**`ui/src/components/TitleBar.tsx`**

- Left group is now a static `<span class="titlebar-brand">` — `N` monogram +
  `Neelima` wordmark. Not a button, no gear, no chevron, no hover. Settings keeps
  exactly one trigger: the rail's existing `.rail-settings` button.
- Added `.topbar-separator` between the terminal toggle and the window controls.
- All four header glyphs are 15 px (were 16/14/14/14).
- `aria-pressed` on the terminal toggle is unchanged and now has a pressed style.
- The `data-tauri-drag-region` element, the three `windowAction` calls and the
  Stop button are untouched.

**`ui/src/verde.css`**

```css
#app .titlebar {
  height: 48px;
  margin: 0 calc(var(--panel-gutter) * -1);   /* surface bleeds to the panel edge */
  padding: 0 var(--panel-gutter);             /* controls keep the same 24 px gutter */
  border-bottom: 1px solid var(--v-line);
  background: var(--v-rail);                  /* same surface as the rail */
  grid-template-columns: auto minmax(0, 1fr) auto;  /* title centres between the groups */
  column-gap: 16px;
}
```

plus `.titlebar-brand` / `.titlebar-mark` / `.titlebar-wordmark` (24 px mark,
13.5 px/600 Space Grotesk wordmark), the `.topbar-context` typography change
(12.5 px/550 Inter, `--v-ink-2`, ellipsis), 15 px control icons, the pressed
toggle tint, the 1×18 px `.topbar-separator`, and
`[data-theme="dark"] #app .window-close:hover { background: #3a1f1e }`.

**`ui/src/styles.css`** — the now-dead `.assistant-select`, `.assistant-gear` and
`.assistant-chevron` rules (base, dark, custom and ≤420 px) were replaced with
their `.titlebar-brand` / `.titlebar-mark` / `.titlebar-wordmark` equivalents so
the fallback layer carries no rules for classes that no longer exist.

**`ui/tests/shell-jsdom.test.js`** — new mounted test: the header exposes no
`Open Settings` trigger while the rail keeps one, branding is a `SPAN` with no
inner button, the mark is `N`, the gear path is absent from the header, the four
window/terminal buttons are still labelled `BUTTON`s, and the separator and drag
region exist.

## 3. Before / after

Measured after the change (same build, same sizes):

| | 1280×800 | 900×560 |
| --- | --- | --- |
| Titlebar x → right | **72 → 1279** | **72 → 900** |
| Title text centre vs control-group midpoint | 638 vs 638 | 448 vs 448 |
| Header height | 48 px | 48 px |
| Header surface vs rail surface | identical | identical |

Screenshots (CDP, physical pixels at Windows 125% scaling):

- `ab-before-{dark,light,pure_dark}-{1280x800,900x560}.png`
- `ab-after-{dark,light,pure_dark}-{1280x800,900x560}.png`
- `header-{dark,light,pure_dark}-{1280,900}.png` — 2× header close-ups
- `ab-*.json`, `before-probe.json`, `after1-probe.json` — geometry dumps

## 4. Verification

| Check | Result |
| --- | --- |
| `npm run test:ui` | **323 passed, 0 failed** (322 + 1 new titlebar test) |
| `npm --prefix ui run build` (tsc `--noEmit` + vite) | exit 0 |
| `tauri build --debug --no-bundle --config .tmp/topnav/tauri.topnav.conf.json` | exit 0 |
| Native acceptance, Dark | **41/41** |
| Native acceptance, Light | **40/40** (the dark-only close-hover check is skipped) |
| Native acceptance, Pure Dark | **41/41** |
| Window controls (minimize / restore / close) | **3/3** |
| Rust tests | not run — no Rust file changed |

Geometry and appearance assertions per theme and size: header starts at the
rail's right edge; header reaches the window's right edge; header surface equals
the rail surface; header height 48; brand on the 24 px gutter; controls end on
the 24 px gutter; title centred between the groups (±1 px); every header item
vertically centred at y=24 (±1 px); four controls with close last; separator
between terminal and window chrome; no horizontal overflow; wordmark/context
contrast 15.13/12.77 (dark), 15.77/11.98 (light), 18.64/15.76 (pure dark); branding
is a `SPAN`, no gear, no settings button, Settings still in the rail; drag region
spans the bar.

Behaviour checks: a real OS-level drag moves the window (40,40 → 141,90);
maximize produces a native zoomed window with the header still aligned; restore
returns the previous size; minimize is native (`IsIconic`); close exits the
process; the terminal toggle docks/undocks the panel and reflects `aria-pressed`;
the Files view renders the same header; `Ctrl+N` (the shell's only keyboard
shortcut) still resets the task and clears the composer draft.

The A/B capture was produced from the real pre-change files: the three edited
files were reconstructed by reverting this checkpoint's exact replacements,
rebuilt, captured, then restored byte-for-byte (sha256 matched afterwards) and
rebuilt again. No git reset/clean/stash/revert/branch switch was used.

## 5. Preserved

Minimize, maximize/restore and close still call the native window; the titlebar
drag region still moves the window; the terminal visibility control works; all
navigation, rail dock/overlay behaviour and shortcuts are untouched; no
dependency was added; the Verde tokens were used rather than new colours.

## 6. Limitations

- The shipped app icon (`src-tauri/icons/icon.png`) is still a blue `N` tile, not
  Verde emerald. The header uses the in-app emerald monogram; replacing the icon
  art is a separate brand-asset task.
- The header brand mark and the rail's Home mark are now the same glyph in the
  same corner (consistent, but two marks 48 px apart). If that still reads as
  duplication, the follow-up is to drop the monogram from the rail's Home button —
  a navigation change, deliberately not made in this defect correction.
- The maximize button still shows the "maximize" glyph while the window is
  maximized (pre-existing behaviour, unchanged).
- No conversation transcript was exercised here (no provider session); the Files
  view is the non-home proof that the header is view-independent.
- Captures are physical pixels (125% DPI); the geometry numbers above are CSS
  pixels.
