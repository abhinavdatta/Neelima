# Neelima Responsive Design — RESPONSIVE_DESIGN.md

**Status:** Verified audit of the active breakpoints and platform rules (v0.8.5).
**Authority:** Refines `DESIGN.md`; it does not override it.

---

## 1. Core principles (Verified)

1. **Mobile is chosen by operating system, not window width.** `isMobilePlatform()` in
   `ui/src/platform.ts` returns true only when `platformOs()` is `android` or `ios`. The
   comment in source is explicit: "Android and iOS get the touch-first Study experience. This
   is chosen from the runtime operating system, never from a desktop window's width." Mobile
   Study styles are scoped to `.study-mobile` and `#app[data-platform="android"|"ios"]`.
   Window chrome (custom titlebar) is shown only on desktop platforms
   (`showsWindowChrome`).
2. **Desktop windows stay desktop.** Shrinking a Windows/macOS/Linux window triggers the
   CSS collapses below; it never switches to the mobile Study shell, the bottom mobile nav or
   the OS font-size/44 px target regime unless the pointer/size rules say so.
3. **Every pane owns its own scroll.** The window shell does not scroll; `chat`, `pane`,
   `tasks-page`, `settings-panel`, Study center/aside and mobile `.study-m-scroll` are the
   scroll containers. Use `overflow: clip` (not `hidden`) for decorative clipping so no
   accidental second scroll container is created.
4. **No horizontal page overflow.** Wide tabular content (Task Manager table, code, wide
   toolbars) scrolls inside its own container. `min-width: 0` is required on grid/flex
   children that contain truncating text.
5. **Touch targets grow, type does not shrink.** Coarse pointers get ≥ 44 px controls in
   Study and 16 px form text at ≤ 620 px to prevent iOS focus zoom.
6. **Safe areas and dynamic viewport** apply to the mobile Study shell and platform-scoped
   docks (`env(safe-area-inset-*)`, `100dvh`).

---

## 2. Breakpoint map (Verified, from active stylesheets)

There is no shared breakpoint token file. The shipped values and what they do:

| Width / condition | Behaviour |
|---|---|
| `max-width: 1120px` | Files card workspace hides the inspector and its toggle; status bar hides encoding and view-mode items. |
| `max-width: 1080px` | Study workspace narrows rails (`--study-sidebar-w: clamp(196px, 19vw, 220px)`, `--study-aside-w: clamp(288px, 31vw, 344px)`); Study deck thumbnails shrink to 122 px; DOCX page padding 26 px. |
| `max-width: 980px` | Settings layout rail 208 px with tighter panel/footer padding (24 px); Task Manager switches to one column and details stop being pinned. |
| `max-width: 900px` | Additional compact rules in `verde.css` and `workspace.css` (e.g. compact header/controls in dense panes). |
| `max-width: 860px` | Study workspace stacks vertically: sidebar (max-height 260 px), center (min-height 420 px), aside (min-height 460 px); resizers hidden; `.study-mode-surface` scrolls; Study stats become 2 columns and subject grid 1 column; brand suffix hidden above the Study surface. |
| `max-width: 850px` | Settings blocks collapse to one column (gap 12 px) and the settings rail narrows to 190 px. |
| `max-width: 820px` | Status bar becomes full-width and hides language and project glyph; File workspace loses side margins and radius; diagnostics header/filter row stack; harness/page compact rules. |
| `max-width: 767px` | **Phone-width desktop window:** file explorer becomes an overlay drawer (`width: min(330px, 88vw)`, right radius 14 px, shadow) with the splitter hidden and editor full-width; editor toolbar min-height 44 px and shows the 30 px Files button. Settings rail collapses to 58 px icon-only, title/local note hidden, nav labels hidden, panel padding `20px 14px 16px`, footer wraps, page title 21 px. Rail footer moves its border to the left. Platform-scoped phone docks reserve space only for real mobile OSes. Marketplace/Tools forms, source tiles and preview diff columns also collapse to one column. |
| `max-width: 720px` | Study slide deck switches from a 122 px thumbnail column to a horizontal thumbnail strip (108 px thumbs); related dense header adjustments. |
| `max-width: 700px` | About hero stacks and the version block moves below; About grid single column; Task Manager summary wraps to 2 columns, chart grid 1 column, table keeps a 720 px min-width with horizontal scroll; Settings sub-tabs/surface rules; compact Mode/Study adjustments. |
| `max-width: 620px` | Mode selection cards go single column; mode/selection header and content padding 14 px; Study shell padding `18px 14px 28px`, cards 13 px padding; Study inputs/selects/textareas 16 px; inline forms and timer fields wrap full-width. |
| `max-width: 600px` / `520px` / `420px` / `380px` | Legacy/small-window refinements: compact dialogs and toasts, composer/header simplifications, narrow mobile Study overrides at ≤ 380 px, dense About/status/footer wrapping. These are defensive rules, not primary target sizes. |
| `max-height: 720px` | Compact Settings rail/title/nav (nav rows 32 px, title 21 px, panel padding-top 20 px); compact composer/welcome spacing. |
| `max-height: 700px` | Dense pane/chat/Study shell adjustments (shorter headers/paddings). |
| `max-height: 680px` | Workspace chat/header compaction. |
| `max-height: 560px` + landscape | Mobile Study landscape adjustments. |
| `max-width: 720px` (mobile CSS) | Mobile Study wider-layout overrides (landscape/tablet widths). |

**Inconsistency:** the breakpoint set is large (15 width values) and defined ad hoc per sheet.
Do not add a new breakpoint unless no existing value works. Prefer the dominant set:
**1120 / 980 / 860 / 850 / 820 / 767 / 720 / 700 / 620 / 380** plus height **720 / 700 / 680 / 560**.

### Container queries
`ui/src/themeStyles.css` uses `@container (max-width: 620px)` for the inactive theme packs
(Material UI / Liquid Glass). The active Verde UI does not rely on container queries.

---

## 3. Desktop shell (Verified)

- `#app` is a full-height flex row: left rail + main column (titlebar + scrollable content +
  fixed 26 px status bar).
- Navigation rail: 72 px (56 px collapsed, 0 when auto-hidden via `data-nav-collapsed` /
  `data-nav-hidden` on `#app`); fixed elements follow `--nav-offset`. Auto-hide reveal is
  desktop-only behaviour (`nav_autohide_delay_ms`), and the status bar follows the offset.
- Titlebar/mode headers: 48 px; brand + mode switch on the left, window controls
  (min / max / close, 30 px buttons) on the right. Study's header is the same height.
- Composer: max-width 860 px; user bubbles ≤ 68 ch, assistant ≤ 74 ch; chat column centres
  within the pane.
- Settings modal: `min(1120px, 95vw)` × up to `min(760px, 86vh)`; at ≤ 980 px the rail
  narrows; at ≤ 767 px it becomes an icon rail (58 px). The modal stays a modal at every
  desktop width; it does not become a full-screen sheet.
- Dialogs/popovers clamp to the viewport (popover 8 px margin, dialog max-height
  `calc(100vh - 48px)`, context menu max-height `calc(100vh - 16px)` and flips at edges).
- `.main-panel` uses `overflow: clip` so the aurora layer is clipped without blocking inner
  scrolling. In Study, the three-column workspace uses 4 px resizers that are hidden when
  the layout stacks at ≤ 860 px.

---

## 4. Mobile Study shell (Verified, `ui/src/study/mobile/`)

Used only on Android/iOS (`.study-mobile`), not on narrow desktop windows.

- **Viewport:** root height `100dvh` with safe-area padding on top/right/bottom/left;
  scroll body `.study-m-scroll` is centred `max-width: 840px`, padding
  `18px 16px calc(28px + env(safe-area-inset-bottom))`.
- **App bar:** min-height 56 px, sticky/flex-none, surface
  `color-mix(in srgb, var(--v-canvas) 88%, transparent)` + `backdrop-filter: blur(16px)`,
  1 px bottom line, 30 × 30 px radius-10 brand tile, brand text Space Grotesk 600 17 px.
  Buttons are 44 × 44 px (radius 14 px, icon 18 px).
- **Bottom navigation:** 4 destinations — **Home** (`compass`), **Chats** (`chat`),
  **Library** (`folder`), **Practice** (`layers`). Bar is flex, padding
  `6px 10px calc(6px + env(safe-area-inset-bottom))`, top hairline, surface 94% + blur(20px),
  upward shadow. Items: min-height 54 px, 11 px weight 600 label, 24 px icon inside a
  48 × 28 px pill; active item uses `--v-accent-deep` with a `--v-mint` pill and
  `--v-mint-line` inset ring.
- **Controls:** minimum 44 px for buttons, list options, inputs; text inputs 16 px; cards
  13–16 px padding; primary action `.study-m-primary` 44 px tall; compact button
  `.study-m-compact` 44 px / 13 px text.
- **Results/forms:** model listbox options min-height 44 px; pickers use themed option rows,
  not native popup menus.
- Mobile destinations: Home, Chats, Library, Practice, Focus/Reader/Chat views inside
  `ui/src/study/mobile/`; links to Library/Practice are explicit buttons in empty states.
- **Platform-only spacing:** `#app[data-platform="android"|"ios"]` Study surface reserves
  `calc(96px + safe-area-bottom)` for the floating dock; platform mobile window shell
  reserves 108 px under the composer at ≤ 767 px. Desktop windows at the same width do not
  reserve this band.

---

## 5. Coarse pointer, keyboard-less and display preferences (Verified)

- `@media (pointer: coarse)`:
  - Study controls (`button`, `select`, `input`, `textarea`) min-height 44 px in the
    desktop Study surface too; close button exception 34 px.
  - Study sidebar nav rows, tree subjects/docs, aside tabs min-height 44 px; Study send
    button 40 × 40 px.
  - Editor tab close/scroll targets and file-tree rows get larger hit areas (30–40 px
    controls); long-press/right-click affordances are backed by visible buttons.
  - Message copy actions stay visible on coarse pointers/no-hover contexts.
- `@media (hover: none)`: hover-only reveals must not hide essential controls (copy, row
  actions, tab close).
- `prefers-reduced-motion: reduce`: see `DESIGN.md` §6; all motion tokens become ~0, Aurora
  freezes, hover/active transforms removed.
- `prefers-reduced-transparency`: overlay/chrome surfaces that use backdrop blur are
  handled in the stylesheets; do not add new blurred chrome without covering this case.
- `forced-colors: active`: Study cards, stats, subjects, sessions, docs and primary buttons
  receive `ButtonText` borders; focus outlines remain visible. Do not rely on background
  colours for borders in high-contrast mode.
- `data-motion-reduced="true"` on the root mirrors reduced-motion for the Motion Lab.

---

## 6. Responsive checklist for new UI

Test the touched surface at these sizes (or reason precisely from the CSS when a visual
check is not possible — see the documentation verification note in `README.md`):

| Target | Viewport | What must hold |
|---|---|---|
| Desktop wide | 1440 × 900 | Rail, titlebar, status bar aligned; panes scroll independently; aurora clipped. |
| Small desktop | 1024 × 768 | No clipped toolbars; files pane works; settings usable. |
| Narrow desktop | 900 × 700 | Header actions collapse/overflow cleanly; no horizontal page scroll; dialog fits. |
| Phone-width desktop | 767 × 700 | Explorer overlay works; settings icon rail works; no mobile-only dock appears. |
| Mode selection | 620 × 800 | Single-column mode cards; 14 px gutter; composer/action reachable. |
| Mobile Study | 390 × 844 (portrait) | 56 px app bar, 4-item bottom nav, 44 px targets, 16 px inputs, safe areas, no clipped content under nav. |
| Mobile landscape | 844 × 390 | Bottom nav still reachable; content scrolls; no overlap with app bar. |

Rules:

1. Reuse existing breakpoints; do not add per-feature pixel widths.
2. Use `min-width: 0` on flex/grid text children; use `minmax(0, 1fr)` for flexible grid
   tracks; never let an unwrapped code block or table widen the page.
3. Use `clamp()` for fluid panel widths (as Study does) instead of extra media queries.
4. Hide secondary metadata before primary actions at narrow widths; never hide the only route
   to an action (replace with an overflow/visible button).
5. Keep touch targets ≥ 44 px on coarse pointers and in mobile surfaces; inputs use 16 px
   text on mobile.
6. Mobile OS layout is gated by platform, not viewport width, unless the rule is explicitly
   a desktop-window layout collapse.
7. Any new fixed/sticky element must account for the rail offset (`--nav-offset`), the
   48 px titlebar, the 26 px status bar, mobile safe areas and the mobile bottom nav reserve.
8. Blur/transparency on chrome must degrade under reduced transparency/forced colors.
