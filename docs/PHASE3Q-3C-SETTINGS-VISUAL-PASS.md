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
