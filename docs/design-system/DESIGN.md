# Neelima Design Language — DESIGN.md

**Status:** Authoritative visual specification for the shipped application (v0.8.5, 2026-12-16).
**Audit method:** Read-only inspection of the live working tree (`ui/src` stylesheets,
tokens, components and tests), the rendered screenshots in `docs/screenshots/`, the Tauri
configuration and the release workflow. Values below are copied from source unless marked
otherwise. Nothing in this document authorises a restyle of the existing application.

**Labels used in this document set**

- **Verified** — present in the current source and rendered by the active UI.
- **Inconsistency** — two or more shipped rules conflict, or a legacy value differs from the
  active system. Recorded, not fixed, during this audit.
- **Proposed** — a recommendation for future work. Not implemented unless a separate task
  implements it.
- **Unverified** — not checked visually in this pass.

---

## 1. Design philosophy

**Verified.** Neelima's active visual language is **Verde — "Emerald on porcelain."**
The name and rules are stated at the top of `ui/src/verde.css`:

- One brand accent (emerald), used for primary actions, active navigation and focus.
- Hairline structure: 1 px borders, row dividers and subtle surface steps instead of heavy
  cards, large shadows or gradients.
- Display / UI / mono type roles: Space Grotesk for titles and brand marks, Inter for
  interface and body text, JetBrains Mono for labels, metadata, code and status.
- Solid, calm surfaces. The application is a dense desktop workspace, not a decorative
  dashboard. Surfaces stay opaque; blur and transparency are reserved for overlays and a few
  chrome elements.
- A soft ambient **Aurora** layer (violet, teal, green washes) sits behind the main panel and
  tints the titlebar and status bar. It is optional and can be turned off in Settings.
- Light is the reference palette; **Dark is the shipped default** (`Settings::default()` in
  `src-tauri/src/settings.rs` sets `theme: Theme::Dark`). Every surface must work in Light,
  Dark, Pure dark, System and Custom themes.

**Verified.** The current product identity is quiet, technical and library-like. It avoids
mascots, large illustrations, cyberpunk styling, saturated gradients and glass-card stacks.
Screenshot evidence: `docs/screenshots/v0.6.20-nav-revealed-desktop-20261210.png` shows the
dark shell with an emerald rail tile, hairline borders, centred welcome copy and a single
emerald send button.

**Proposed.** Keep "Verde" as the single active visual language. Do not enable or resurrect
the withdrawn theme packs (`expressive_you`, `material_ui`, `liquid_glass`) as part of
ordinary feature work; `ui/src/themeStyle.ts` deliberately hides them while keeping their
saved ids parseable.

### Interface personality

- Calm, precise, confident, uncluttered.
- Dense where the user works (editor, file tree, chat transcript), generous where the user
  decides (welcome, mode selection, dialogs, empty states).
- Colour carries meaning: emerald for action/active, green for success, amber for warning,
  red for danger/destructive. Decorative colour is limited to the Aurora layer.

---

## 2. Colour system

### 2.1 Token layers (Verified)

The codebase has four overlapping token names. They are listed in priority order for new UI:

1. **Verde rendered tokens — `--v-*`** (`ui/src/verde.css`). These are the canonical tokens
   for all active screens. Components consume `var(--v-...)` directly.
2. **User theme tokens — `--theme-*`** (`ui/src/theme.ts`, `THEME_TOKENS`). These are the only
   tokens a custom theme may set. `[data-theme="custom"]` maps `--v-*` onto them.
3. **Shared design-system contract — `--ds-*`** (`ui/src/themeStyles.css`, selector
   `:root[data-style="material_you"]`). Maps the design-token families in
   `ui/src/themeStyle.ts` (`DESIGN_TOKEN_FAMILIES`) onto Verde values. Useful as a naming
   reference; most shipped components use `--v-*`.
4. **Legacy tokens — `--surface-*`, `--text-*`, `--space-*`, `--radius-*`, `--dur-*`**
   (`ui/src/styles.css`). Still used by older rules and shared primitives (`Button`,
   `EmptyState`, `StatusChip`, dialogs, context menus). Do not extend them for new Verde UI;
   use `--v-*` or the shared `--motion-*` tokens.

`--theme-*` themeable tokens: `--theme-bg`, `--theme-surface`, `--theme-raised`,
`--theme-text`, `--theme-muted`, `--theme-border`, `--theme-hover`, `--theme-accent`, and
optional aurora hues `--theme-aurora-1/2/3`. Custom-theme values are validated as CSS colours
in `parseCustomTheme` (`ui/src/theme.ts`); no other token names are accepted.

### 2.2 Core Verde palette (Verified, `ui/src/verde.css`)

| Token | Light | Dark | Pure dark | Role |
|---|---|---|---|---|
| `--v-canvas` | `#fcfdfc` | `#101613` | `#000000` | App background |
| `--v-surface` | `#ffffff` | `#161d19` | `#070a08` | Cards, dialogs, panels, inputs |
| `--v-surface-2` | `#f6f9f6` | `#1c2420` | `#0e1411` | Secondary surfaces, code blocks, nested rows |
| `--v-rail` | `#eef1ed` | `#141a16` | `#050706` | Navigation rail, titlebar, Study sidebar |
| `--v-stage` | `#f1f5f1` | `#131a16` | `#060908` | Document stage / reader background |
| `--v-ink` | `#131815` | `#e9efe9` | `#f2f7f3` | Primary text |
| `--v-ink-2` | `#26302a` | `#d3ded6` | `#dbe6de` | Body text in messages/cards |
| `--v-muted` | `#5b655e` | `#98a79d` | `#a3b0a8` | Secondary text, labels |
| `--v-faint` | `#67706a` | `#85958b` | `#8b9a91` | Metadata and micro-labels (still ≥ 4.5:1) |
| `--v-line` | `#e4e9e4` | `#26312b` | `#222d27` | Hairline borders and dividers |
| `--v-line-2` | `#d7e0d8` | `#33413a` | `#2f3d35` | Stronger control borders |
| `--v-mint` | `#e7f4ec` | `#172a20` | `#102019` | Selected/hover navigation and chips |
| `--v-mint-line` | `#cde7d7` | `#2b4a39` | `#264234` | Selected borders |
| `--v-bubble` | `#e8f4ee` | `#1b3125` | `#14251c` | User message bubble |
| `--v-bubble-line` | `#d2e9db` | `#2d4c3a` | `#274435` | User bubble border |
| `--v-accent` | `#0ea968` | `#22c07d` | `#22c07d` | Brand/icon/focus accent |
| `--v-accent-fill` | `#0a8450` | `#22c07d` | `#22c07d` | Filled primary buttons (AA with ink) |
| `--v-accent-fill-hover` | `#087146` | `#35d495` | `#3fdb9b` | Filled button hover |
| `--v-accent-deep` | `#097046` | `#35d495` | `#3fdb9b` | Accent text on surfaces |
| `--v-accent-ink` | `#ffffff` | `#06120c` | `#06120c` | Text/icon on filled accent |
| `--v-ok` | `#097046` | `#35d495` | (inherits dark) | Success |
| `--v-ok-surface` | `#e7f4ec` | `#172a20` | (inherits dark) | Success background |
| `--v-ok-line` | `#cde7d7` | `#2b4a39` | (inherits dark) | Success border |
| `--v-warn` | `#a8641a` | `#e5a13d` | (inherits dark) | Warning |
| `--v-danger` | `#a62c2c` | `#e08484` | (inherits dark) | Danger/destructive |

**Semantic colour is separate from the accent.** `--v-ok` stays green even when the Refreshed
Colors palette changes the accent to Gilded or another hue. Primary text on accent fills uses
`--v-accent-ink`; white on `#0ea968` failed AA (3.05:1), which is why `--v-accent-fill` exists.

### 2.3 Custom themes (Verified)

`[data-theme="custom"]` maps every `--v-*` surface/text/accent token onto the user's
`--theme-*` values. Terminal ANSI colours are chosen by `terminalTheme.ts` from background
luminance. Because a custom theme has no separate semantic colours, `--v-ok`,
`--v-ok-surface` and `--v-ok-line` map to `--theme-accent`, `--theme-hover` and
`--theme-border`; pick an accent that still reads correctly for success. Custom themes are
edited in Settings → Appearance → Custom palette as JSON or CSS `--theme-*` declarations; `DEFAULT_CUSTOM_THEME` in `ui/src/theme.ts` holds the default
values (the same emerald dark palette as above).

### 2.4 Refreshed Colors (Verified, `ui/src/refreshedPalette.ts`, `ui/src/refreshed.css`)

The second palette family derives full dark/light token sets inline from three roles:
**dominant**, **secondary**, **accent**. Base colours:

`gilded #B07D38`, `nebula #36139C`, `galaxy #3B0D7A`, `platinum #8C8D92`,
`tanzanite #281948`, `violetta #3D097D`, `lilac #602B5B`, `juniper #496C18`,
`champagne #9B8053`.

Curated combinations: Tanzanite Luxe (default), Nebula Galaxy, Violet Spectrum, Royal Nebula,
Plum Champagne, Cosmic Juniper, Violetta Platinum, Golden Nebula, plus a three-role Custom
combination. Dark and light surfaces, text, borders, selected surfaces and focus colours are
derived with `mix`, `darken`/`lighten` and contrast checks (muted text is enforced to 4.5:1).
Refreshed success stays a Juniper-family green (`--v-ok: #3f5f14` light, `#a9d17a` dark).

### 2.5 Gradients (Verified)

- Gradients are used almost exclusively by the **Aurora** layer
  (`ui/src/aurora.css`): three radial glows — violet `#8f7bf0`, teal `#2fbfa4`, green
  `#67c46a` — with per-theme start alphas (light 0.40/0.34/0.26, dark 0.26/0.22/0.16,
  pure dark 0.16/0.13/0.10, custom 0.30/0.26/0.20), optional brightness multiplier
  (dim 0.55, normal 1, bright 1.45) and speed divisor (calm 1.8, normal 1, lively 0.6).
- Titlebar, status bar and mode headers borrow a faint tint of the same hues
  (`--aurora-bar-strength-1/2`: 16%/14% light, 11%/10% dark, 8%/7% pure dark).
- The `#app` linear-gradient background in `ui/src/styles.css` is legacy and superseded by
  `var(--v-canvas)` in `ui/src/verde.css`. **Inconsistency:** do not build new UI on it.

### 2.6 Transparency and backdrop blur (Verified)

- Active surfaces are opaque (`--v-surface`, `--v-surface-2`, `--v-rail`).
- Overlay scrims: `#app .modal-backdrop` uses `color-mix(in srgb, #000 30%, transparent)`
  (62% in dark); `.motion-dialog-backdrop` uses `rgb(8 12 10 / 0.62)` with
  `backdrop-filter: blur(3px)`; legacy modal backdrop uses `rgba(19, 24, 21, .32)` +
  `backdrop-filter: blur(2px)`.
- Mobile Study app bar: `color-mix(in srgb, var(--v-canvas) 88%, transparent)` +
  `backdrop-filter: blur(16px)`; mobile bottom navigation uses `var(--v-surface)` at 94% +
  `backdrop-filter: blur(20px)`.
- Context menus: `backdrop-filter: blur(18px)` over `--surface-1`.
- Liquid Glass is a withdrawn theme pack. Do not reintroduce glass panels into the active
  Verde UI without a reviewed design change.

---

## 3. Typography (Verified)

Bundled locally in `ui/src/fonts.css` + `ui/public/fonts/` (latin subsets, no network):

| Family | Token | Weights | Used for |
|---|---|---|---|
| **Inter** | `--v-ui` | 100–900 variable | Body, controls, messages |
| **Space Grotesk** | `--v-display` | 300–700 | Titles, headings, brand wordmark, card headings |
| **JetBrains Mono** | `--v-mono` | 100–800 | Eyebrows, labels, metadata, code, status bar |

Fallbacks: `"Inter", "Segoe UI", system-ui, -apple-system, sans-serif`;
`"Space Grotesk", "Inter", system-ui, sans-serif`;
`"JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace`.
`Plus Jakarta Sans` files exist in `ui/public/fonts/` but are not declared in `fonts.css`
(**Inconsistency:** unused asset). Do not add a new family.

### Type scale in use

| Role | Size / line-height | Family / weight | Letter spacing |
|---|---|---|---|
| App base | 13.5px | Inter / 400 | normal |
| Welcome hero | `clamp(25px, 2.5vw, 33px)` | Space Grotesk / 600 | `-.03em` |
| Mode selection h1 | `clamp(26px, 4vw, 36px)` | Space Grotesk / 500 | `-.035em` |
| Study h1 | `clamp(24px, 3.4vw, 32px)` | Space Grotesk / 500 | `-.03em` |
| Settings page title | 24px / 1.2 | Space Grotesk / 650 | `-.035em` |
| Settings dialog title | 24px / 1.2 | Space Grotesk / 650 | `-.04em` |
| Dialog heading | 15–16px | Inter / 650 | normal |
| Card heading | 12–14px | Space Grotesk / 600 | `-.01em` |
| Body / chat | 13–13.5px, line-height 1.55 | Inter / 400 | normal |
| Control label / button | 11–12.5px, weight 500–600 | Inter | normal |
| Eyebrow / section label | 8.5–10px uppercase | JetBrains Mono / 500–600 | `.04em–.11em` |
| Metadata / status bar | 9–10.5px | JetBrains Mono | `.03em–.06em` |
| Code | 10.5–12.5px, line-height 1.45–1.6 | JetBrains Mono | normal |

Legacy type tokens in `styles.css`: `--text-xs: 11px`, `--text-sm: 12px`, `--text-md: 13px`,
`--text-lg: 14px`, `--text-xl: 16px`, `--text-2xl: 20px`, `--text-3xl: 28px`.
**Inconsistency:** both token scales coexist; the table above reflects what components
actually render. Use the rendered values above.

---

## 4. Layout and spacing

### 4.1 Spacing scale (Verified)

Legacy token scale in `ui/src/styles.css`: `--space-1: 2px`, `--space-2: 4px`,
`--space-3: 6px`, `--space-4: 8px`, `--space-5: 12px`, `--space-6: 16px`,
`--space-7: 20px`, `--space-8: 24px`, `--space-9: 32px`.
`--ds-*` spacing in `themeStyles.css`: 4 / 8 / 12 / 16 / 24 / 32 px.
**Inconsistency:** the two scales differ by a 2 px step. Use the existing `--space-*` tokens
or the 4 px rhythm; do not introduce new in-between values without a reason.

Common real paddings: cards 13–16 px; dialog body 15 px; settings block `19px 0` with
`190px + 24px gap + 1fr` grid; settings panel `28px 34px 24px`; composer `8px 9px 7px`
inside an 18 px radius; toolbar rows 34–40 px high.

### 4.2 Shell dimensions (Verified)

- Left navigation rail: **72 px** wide (default), **56 px** collapsed
  (`.sidebar.rail-collapsed`), `--nav-offset: 72px` → `56px` → `0` when auto-hidden.
- Rail buttons: 48 × 46 px, radius 12 px, icon 19 px (Label 8.5 px uppercase mono).
- Titlebar: **48 px**, `padding: 0 var(--panel-gutter)`, 1 px bottom line, background
  `--v-rail`. Mode headers also 48 px (Study header matches the Coding titlebar).
- Status bar: **26 px** fixed at bottom, mono 9.5 px, starts after `--nav-offset`.
- Gutters: `--panel-gutter: 24px`, `--content-gutter: 28px`, `--app-inset: 12px`
  (`styles.css` root block).
- Composer: max-width **860 px**, centred; capsule chips 26–30 px tall.
- Main content: shell never scrolls; each page (`.content > .pane`, `.tasks-page`, `.chat`,
  `.settings-panel`) owns its scroll container.

### 4.3 Dialogs and overlays (Verified)

- Shared Settings modal: `width: min(1120px, 95vw)`, `height: auto`,
  `max-height: min(760px, 86vh)`, radius 16 px, 2-column layout
  `238px | minmax(0, 1fr)`, rail background `--v-surface-2`.
- Generic modal (legacy): 720 px max-width (92 vw), 86 vh max-height, radius 15 px.
- Shared `Dialog` primitive (motion layer): 440 px width, max-height `min(620px, calc(100vh - 48px))`,
  radius 14 px, backdrop padding 24 px.
- Popovers: min-width 190 px, max-width `min(360px, calc(100vw - 24px))`, padding 7 px,
  radius 12 px, offset 6 px from anchor, viewport clamp 8 px.
- Toasts: fixed right 14 px, top 56 px (or bottom 10 px while a modal is open),
  max-width ~360–420 px.
- Context menus: min-width 196 px, max-width `min(320px, calc(100vw - 16px))`, row min-height
  32 px, radius 12 px (Verde/legacy hybrid — see Component Guidelines).

### 4.4 Study workspace (Verified, `ui/src/study/study.css`)

- Three-column grid: `var(--study-sidebar-w) 4px minmax(0, 1fr) 4px var(--study-aside-w)`.
- `--study-sidebar-w: clamp(208px, 14.5vw, 248px)`;
  `--study-aside-w: clamp(320px, 25vw, 408px)`.
- The left navigation can be hidden from its own left-click menu. The reader toolbar
  `.study-nav-toggle` sits at the left edge of `.study-reader-bar`, beside the zoom group,
  and hides or reopens the sidebar. `.study-workspace.nav-closed` removes the sidebar and
  left resizer from the grid; on Home, Library and Search a left-side `.study-nav-reopen`
  button reopens it.
- Resizers 4 px, accent tint on hover/focus.
- Reader page: PDF sheet white, radius 2 px; document page max-widths 760–820 px.
- Settings and Study cards use the same 12 px radius and hairline borders.

### 4.5 Breakpoints (Verified, aggregated from active stylesheets)

There is no single breakpoint token file; the shipped values are:

`380px`, `420px`, `520px`, `600px`, `620px`, `700px`, `720px`, `767px`, `820px`,
`850px`, `860px`, `900px`, `980px`, `1080px`, `1120px` (max-width), plus
`max-height: 560px / 680px / 700px / 720px`, `pointer: coarse`, `hover: none`,
`prefers-reduced-motion`, `prefers-reduced-transparency`, `forced-colors: active`, and
container queries at `620px` inside the inactive theme packs.

Dominant boundaries: **767 px** (phone/desktop file workspace switch), **620 px**
(Study/Mode single column and 16 px inputs), **980 px** (compact Settings layout and Task
Manager single column). Details: `RESPONSIVE_DESIGN.md`.

---

## 5. Surfaces, shape and elevation

### 5.1 Shape language (Verified)

| Element | Radius |
|---|---|
| Small controls, buttons, inputs, menus rows | `--v-r-sm: 8px` |
| Cards, panels, dialogs in panels | `--v-r-md: 12px` |
| Composer capsule, modals | `--v-r-lg: 15px`; composer 18 px |
| Generic modal | 15–16 px |
| Pills/chips/status dots | 999 px (or 50% for circles) |
| User message bubble | `16px 16px 5px 16px` |
| Titlebar/rail brand mark | 7–8 px |
| Editor tabs | 6 px top corners (legacy `--radius-sm`) |
| Icon buttons | 28 px minimum target (`--v-target-min`); radius 8–9 px |
| Send button | circle (34 px, 32 px in capsule) |

### 5.2 Elevation and shadows (Verified)

- Light: `--v-shadow: 0 2px 12px -6px rgba(19, 24, 21, .14)`;
  `--v-shadow-lg: 0 18px 40px -18px rgba(19, 24, 21, .28)`;
  `--v-shadow-em: 0 6px 18px -8px rgba(11, 138, 84, .50)`.
- Dark: `0 2px 12px -6px rgba(0,0,0,.55)`, `0 18px 44px -18px rgba(0,0,0,.65)`,
  `0 6px 18px -10px rgba(34, 192, 125, .55)`.
- Shadows are restrained: cards at rest use the small shadow; floating popovers/menus use
  `--v-shadow-lg`; primary filled actions may carry the emerald `--v-shadow-em`.
- Hand-written large shadows appear on the Developer panel (`0 32px 90px rgb(0 0 0 / .55)`)
  and `.motion-dialog` (`0 28px 70px rgb(0 0 0 / 0.48)`); these are overlay exceptions.

### 5.3 Layering and depth (Verified)

- Every page owns its scroll; scrollbars are thin (4–10 px) and tinted `--v-line-2`.
- `overflow: clip` on `.main-panel` (not `hidden`) keeps the aurora bleed clipped without
  creating a second scroll container.
- The aurora layer is `position: absolute; inset: 0; z-index: -1` in an isolated stacking
  context behind panel content.
- Z-index bands observed: context menus 300, toasts 200, popovers/menus 1300, dialogs 1400,
  tooltips 1500, mode surfaces 80, titlebar/rail content 20–80.

---

## 6. Motion and animation (Verified)

Single source of truth: `ui/src/motion/motionConfig.ts` and `ui/src/motion/motion.css`
(imported after all other sheets in `App.tsx`).

### Tokens

| Token | Value | Use |
|---|---|---|
| `--motion-instant` | 100 ms | Press, exit |
| `--motion-fast` | 160 ms | Hover/colour, menus, small entrances |
| `--motion-normal` | 240 ms | Panels, dialogs, indicators |
| `--motion-slow` | 360 ms | Expressive preset |
| `--motion-ease` | `cubic-bezier(0.22, 1, 0.36, 1)` | Standard ease-out |
| `--motion-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Material standard |
| `--motion-expressive` | `cubic-bezier(0.34, 1.3, 0.64, 1)` | Indicators, toasts |
| `--motion-press-scale` | 0.97 | Universal press feedback |
| Legacy Verde | `--v-dur-quick: .12s`, `--v-dur-base: .16s`, `--v-ease: cubic-bezier(.2,.6,.3,1)` | Control/surface transitions |

### Rules

- **Every enabled native button, menuitem, tab and radio** gets: 160 ms colour/transform
  transitions, hover `filter: brightness(1.06)`, press `scale(0.97)` with 100 ms duration,
  and a 2 px `#14a866` focus outline with 2 px offset. Disabled controls get no transform and
  no transition.
- Rows/tabs do not lift; full-width menu rows use `scale(0.995)` instead.
- Dialogs: backdrop fade 160 ms; dialog in `translateY(7px) scale(0.985) → 0/1` over 240 ms;
  exit to `translateY(4px) scale(0.99)`.
- Popovers: fade 130 ms + 240 ms transform; origin follows placement; exit is kept mounted
  for 140 ms (`usePresence`).
- Menus/context menus: `nf-menu-in` 160 ms, exit 100 ms.
- Toasts: `nf-toast-in` (`translateY(10px) scale(0.98)`) 240 ms expressive.
- Moving indicator (segmented control, tabs): `transform`/`width` over 240 ms expressive;
  dragging disables the transition.
- Press feedback on non-button rows (`.mode-choice`, `.task-list-row`, `.ft-row`,
  `.editor-tab`, etc.) uses `translateY(1px)` over 120 ms. **Inconsistency:** `.btn-*`,
  `.ghost`, `.rail-button` and several others also declare `translateY(1px)` in `verde.css`,
  but the motion layer's `scale(0.97) !important` wins for real `<button>` elements.
- Aurora: continuous ambient loops (waves 19–28 s, bloom 7.5–10 s, flower 12–21 s), divided
  by `--wave-speed`; header tint drift 34 s. The aurora is the only continuous animation
  allowed behind content.
- Loading: skeleton sweep 1.1–1.2 s; status dot breathe 2.4 s; typing dots 1.1 s.

### Reduced motion

`@media (prefers-reduced-motion: reduce)` sets motion tokens to `0.01ms` and forces all
animation/transition durations to `0.01ms`, iteration count 1, no hover/active transform or
filter. `:root[data-motion-reduced="true"]` mirrors it for the Motion Lab simulation. Aurora
loops freeze into a static wash (bloom rests at scale 0.9 / opacity 0.8). Splash progress
travel stops and shows a static bar. Study surfaces also zero durations.

---

## 7. Interaction states (Verified)

| State | Treatment |
|---|---|
| Hover (buttons) | `filter: brightness(1.06)` via motion layer; component-specific background/colour changes for ghost/rail/nav rows |
| Hover (rail) | Background `--v-mint`, text `--v-ink`; active keeps mint fill + mint border + `--v-accent-deep` text |
| Hover (rows/cards) | Surface step `--v-surface-2` or border colour change; no lift |
| Active/pressed | Buttons scale 0.97 (motion layer) or rows translateY(1px); no bounce except expressive indicator |
| Focus | 2 px outline in accent (`#14a866` in motion layer / `--v-accent` elsewhere), offset 2 px (1 px in dense lists, inside ring for rows in scroll containers); form fields: accent border + `0 0 0 3px color-mix(accent 18%, transparent)` |
| Selected | `--v-mint` background + `--v-mint-line` border / accent text; candidate cards get 1–2 px accent ring/glow |
| Disabled | Opacity `.52` (Verde controls), `.55` (fields), `.45` (menuitems), `.38` (send), no shadow, `cursor: not-allowed`; `.btn-quiet` uses progress cursor |
| Danger | Text/outline in `--v-danger`; confirmation primary uses danger-tinted border/background (10–18%) |

**Inconsistency:** focus outline uses `#14a866` from the motion layer on buttons while Verde
uses `var(--v-accent)`; in Refreshed palettes these differ. Do not add another focus colour.

---

## 8. Theme behaviour (Verified)

- `theme`: `light`, `dark`, `pure_dark`, `system`, `custom`.
- `theme_style`: only `material_you` ("Original Neelima UI") is available; other ids are
  parseable but normalized to `material_you`.
- `appearance.palette`: `cosmic` (default, emerald) or `refreshed` (derived combinations).
- `appearance.glow`: `off` (default), `subtle`, `enhanced` — an optional glow layer; the
  Settings note states purple glow marks navigation/focus, Gilded highlights primary
  actions, Teal marks AI activity, and destructive/approval actions never receive decorative
  glow.
- `appearance.aurora_enabled` default `true`; style default `waves`; speed default `normal`;
  brightness default `normal`.
- `data-theme`, `data-theme-variant`, `data-palette`, `data-style`, `data-platform`,
  `data-aurora`, `data-aurora-style`, `data-motion-reduced` and `data-glass-material` are set
  on `<html>` / `#app` by the app shell.
- Terminal colours come from `--v-term-*` (curated ramps for light/dark; custom themes let
  `terminalTheme.ts` pick the ramp from background luminance).

---

## 9. Audit findings (summary)

**Verified strengths**

- One dominant token family (`--v-*`) covers every active desktop and mobile surface.
- Contrast is deliberately engineered: faint text clears 4.5:1, filled actions use
  `--v-accent-fill`/`--v-accent-ink`, semantic success/warn/danger are separate from the
  accent.
- Motion, focus, disabled, selected and reduced-motion behaviour are codified in CSS and
  protected by tests (`interaction-states-css.test.js`, `motion-system-css.test.js`,
  `motion-css.test.js`, `aurora-css.test.js`).
- Responsive behaviour is platform-aware, not only width-aware (mobile OS gating, touch
  targets, safe areas).

**Inconsistencies / legacy debt (recorded, not changed)**

1. Four overlapping token families (`--v-*`, `--theme-*`, `--ds-*`, legacy
   `--surface-*`/`--space-*`).
2. Legacy dark styles in `styles.css` are partially superseded by `verde.css`; some
   primitives (`Button`, `StatusChip`, `EmptyState`) still map to legacy classes/tokens.
3. Press feedback conflict: motion layer `scale(0.97)` vs Verde `translateY(1px)`.
4. Focus colour `#14a866` (motion) vs `--v-accent` (Verde, palette-aware).
5. Disabled opacity varies (`.38`–`.55`).
6. App icon assets (`src-tauri/icons/icon-source.png`, `icon.ico`, `icon.png`) are a blue
   gradient square with a white "N", while the in-app brand mark is an emerald tile with an
   "N". See `ICONOGRAPHY_AND_ASSETS.md` and `INSTALLER_DESIGN.md`.
7. `Plus Jakarta Sans` font files are shipped but undeclared.
8. Inactive theme packs (`themeStyles.css` Material UI / Liquid Glass sections, container
   queries) remain in the bundle but are unreachable from the picker.
9. Rich message renderer uses a 🖼 emoji for remote-image cards (`ui/src/rich/RichMessage.tsx`),
   against the icon convention.
10. Some Study/workbook/document rules use baked light colours (`#f1f5f3`, `#ffffff`,
    `#1c2a25`) for document paper content; these intentionally mimic document paper and are
    the exception to token-only surfaces.

No source styles were modified during this audit.
