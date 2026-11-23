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
