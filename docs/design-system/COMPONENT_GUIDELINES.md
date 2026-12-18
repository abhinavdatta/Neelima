# Neelima Component Guidelines — COMPONENT_GUIDELINES.md

**Status:** Authoritative component rules for the active Verde UI (v0.8.5).
**Rule of reuse:** one visual treatment = one spec. If a component matches a spec below, reuse
the existing class/component rather than creating another. Source files are named for each
entry; CSS class names are the real shipped classes.

Shared primitive layer: `ui/src/components/ui/` (`Button`, `IconButton`, `Dialog`,
`ConfirmDialog`, `Panel`, `Popover`, `Menu`, `SegmentedControl`, `Tabs`/`EditorTabs`,
`SelectionIndicator`, `SplitPane`, `EmptyState`, `Loading`, `StatusChip`). Class mapping is
centralised in `ui/src/uiPrimitives.ts`. Universal button/overlay motion lives in
`ui/src/motion/motion.css` and applies on top of every component.

Every interactive control must be a real `<button>`/native control where possible, keyboard
operable, labelled (visible text or `aria-label`), and show a visible focus indicator.

---

## 1. Buttons

**Files/classes:** `ui/src/components/ui/Button.tsx` → `.btn-yes` (primary), `.btn-no`
(secondary), `.ghost` (ghost), `.ghost.danger` (danger), `.link` (link); also `.btn-ok`
(approval primary), `.btn-quiet`, `.mode-switch-control`, `.study-primary`.

| Variant | Background | Border | Text | Radius | Min size / padding |
|---|---|---|---|---|---|
| Primary `.btn-yes` / `.btn-ok` / `.study-primary` | `--v-accent-fill` | 1px `--v-accent-fill` | `--v-accent-ink`, weight 500 | `--v-r-sm` (8px) | ~30–34px tall; `.btn-yes` padding `5px 14px`; `.study-primary` `min-height: 34px; padding: 0 14px` |
| Secondary `.btn-no` | `--v-surface` | 1px `--v-line-2` | `--v-ink-2` | 8px | same geometry as primary |
| Ghost `.ghost` | transparent | transparent | `--v-muted` | 8px (`--v-r-sm`) | inherits padding, min-height 30–34px in Settings/Study |
| Danger `.ghost.danger` | transparent; confirmation variant gets 10% danger tint + 52% danger border | 1px in confirmation | `--v-danger` | 8px | same as ghost |
| Link `.link` | none | none | `--v-accent-deep` | none | inline text |
| Quiet `.btn-quiet` | subtle | hairline | `--v-ink-2` | 8px | disabled uses `cursor: progress` |

**Typography:** Inter, 12–12.5px, weight 500–600 (primary weight 500 in `.btn-ok`, settings
ghost 12px).

**States (all variants):**
- Hover: filled controls `--v-accent-fill-hover`; ghost/secondary `--v-surface-2` + `--v-ink`;
  motion layer adds `filter: brightness(1.06)` (no transform on hover).
- Active: motion layer press `scale(0.97)` with 100ms; row-style components
  `translateY(1px)`. Primary shadow `--v-shadow-em`.
- Focus-visible: 2px accent outline, 2px offset (1px inside for dense rows).
- Disabled: opacity `.52` (`.btn-yes` legacy `.5`), no shadow, `cursor: not-allowed`, no
  press/transition.
- Selected (toggle-style buttons such as approval choices): `.selected` uses hover fill /
  stronger border, and `aria-pressed` is required.

**Accessibility:** label text or `aria-label`; icon-only controls use `IconButton`; toggle
state exposed with `aria-pressed`; submit/preferred action marked with `data-autofocus` only
inside dialogs where appropriate.

---

## 2. Icon buttons

**Files/classes:** `ui/src/components/ui/IconButton.tsx` → `.ghost.icon-button`.

- Appearance: transparent background, `--v-muted` icon; hover `--v-surface-2` +
  `--v-ink`; radius 8px (9px in composer).
- Dimensions: minimum target **28 × 28 px** (`--v-target-min: 28px`) on desktop; 30px window
  buttons (`.window-button`, icon 15px); 44px in mobile Study (`.study-m-icon-btn`).
- Default icon size 16px (window controls 15px).
- **Accessibility:** the accessible name is required by the component type and is also the
  tooltip (`title`); never rely on the glyph alone.

---

## 3. Inputs, textareas, selects, checkboxes, radios, ranges

**Files/classes:** `.settings-panel input/select/textarea`, `.study-mode-surface input/...`,
`.composer-box textarea`, `.editor-tab-options-input`, `.study-scope select`,
`.study-mobile input/select/textarea`.

**Shared look (Verified):**
- Height: `min-height: 34px` desktop (44px mobile Study); padding `6px 10px` (mobile
  `10px 12px`); text 12.5px desktop (16px mobile to prevent iOS zoom).
- Background `--v-surface`, text `--v-ink`, border 1px `--v-line-2`, radius `--v-r-sm` 8px
  (mobile 12px).
- Placeholder `--v-faint`.
- Hover: border `--v-line-2` (in practice unchanged) + surface stays.
- Focus: border `--v-accent`; box-shadow `0 0 0 3px color-mix(in srgb, var(--v-accent) 18%, transparent)`;
  `outline: none` on the field because the ring is the indicator.
- Disabled: opacity `.55`, `cursor: not-allowed`.
- Select: `appearance: none`, custom chevron drawn with two 45° `--v-muted` gradients at
  right 11–16px, 5×5px; right padding 32px. The Study model picker replaces native select
  with a themed listbox (`.study-model-option`, `role="listbox"`) where the popup must follow
  the theme.
- Checkbox: 16px box, border `--v-line-2`, radius 4px, accent fill when checked with a drawn
  tick; hover border `--v-accent`; focus-visible ring.
- Textareas: no resize in composer; `resize: vertical` in Study; line-height 1.4–1.55.
- Composer textarea: transparent, borderless, 13.5px Inter, min-height 30px, inside the
  composer capsule.

**Accessibility:** every field has an associated label or `aria-label`; placeholders are not
labels; errors are text, not colour alone; keyboard focus is always visible.

---

## 4. Segmented control and tabs

**Shared components:** `SegmentedControl.tsx`, `Tabs.tsx`, `EditorTabs.tsx`,
`SelectionIndicator.tsx`, and the Settings sub-tab strips (`.settings-subtabs`).

### Segmented control / motion tabs
- Container: inline-flex, padding 3px, gap 2px, border 1px `--line-1`/`--v-line`, radius 10px,
  background `--surface-2`/`--v-surface-2`.
- Options: min-height 30px, padding `0 12px`, radius 7px, muted text; selected text
  `--v-ink` weight 600.
- A single `.motion-indicator` moves between options: `transform`/`width` over 240ms
  expressive; dragging disables transition; geometry is measured from live DOM.
- Keyboard: Arrow keys move/select (skipping disabled), Home/End jump, roving `tabIndex`.
- Roles: `role="radiogroup"` + `role="radio"` + `aria-checked` for segmented controls;
  `role="tablist"` + `role="tab"` + `aria-selected` for tabs.

### Bordered tabs (Settings-style sub-tabs)
- `.settings-subtabs`: height 40px, gap 24px, transparent, 1px bottom border.
- Labels 11px; active `--v-accent-deep` weight 600 with a 2px `--v-accent` underline.
- Alternatives: the `.settings-nav` side rail inside the Settings dialog uses 38px rows,
  radius 8px, 12px text; active row gets `--v-mint` + `--v-mint-line` + `--v-accent-deep`.

### Editor tabs (Coding Mode)
- `.editor-tabs` strip with 2px gaps, bottom hairline, horizontal scroll; overflow controls
  `.editor-tabs-scroll` are 20×24px bordered buttons.
- Tab: inline-flex, max-width 240px, padding `6px 8px 6px 10px`, radius 6px top corners,
  12.5px text; active: `--v-surface-2` background, 1px border, bottom border transparent,
  weight 600; idle transparent; hover `--v-surface-2` tint; dirty dot uses accent; close
  button 18px with 28px hit target in rail contexts.
- Extras (v0.8.5): renamed/coloured tabs via 20px round swatches (2px transparent border,
  active border `--v-ink`), grouped tabs shown as 22px pills (mono 9px uppercase, 999px
  radius, tab colour tint 12% fill / 38% border), hover preview card 320px wide (radius 12px,
  `--v-surface`, `--v-shadow-lg`, body surface-2 radius 8px) and options popover 280px wide.
- Keyboard: focus-visible 2px `--v-accent`; preview dismisses on Escape.
- Grouped tabs keep their colour through `--tab-color` (fixed palette in
  `ui/src/editorTabs.ts`).

---

## 5. Cards and panels

**Files/classes:** `ui/src/components/ui/Panel.tsx` (`.panel`, `.panel-0/1/2`), `.study-card`,
`.task-manager-summary-card`, `.task-manager-section`, `.api-provider`, `.approval-card`,
`.tool-card`, `.verdict-card`, `.settings-block`, `.mode-choice`, `.skill-*` cards.

- Appearance: background `--v-surface` (or `--v-surface-2` for nested/secondary), 1px
  `--v-line` border, radius `--v-r-md` 12px, shadow `--v-shadow` (restrained).
- Padding: 13–16px typical (`study-card` 16px, subject 14px, task summary 13px 15px,
  api provider 14px 15px, approval card 14–16px).
- Accent-edged cards (subject cards, practice card, notice): 3px left border in
  `--study-subject` / `--v-accent` (warning notices use `--v-warn`).
- Settings blocks are **not cards**: separator list rows inside a transparent page section —
  grid `190px minmax(0, 1fr)`, column gap 24px, padding `19px 0`, 1px top border;
  `.settings-copy h4` is 12px weight 600, copy 10.5px `--v-muted` line-height 1.55.
- **Do not nest cards by default.** One background per region; use `Panel` levels 0
  (transparent), 1 (surface), 2 (raised).
- Empty/dashed cards (`.study-empty`, `.combination-custom`): 1px dashed `--v-line-2`.

**Accessibility:** clickable cards must be buttons/links or contain one clear control; avoid
click handlers on generic containers without keyboard semantics; cards are never solely
colour-coded (subject colour is echoed by text labels).

---

## 6. Dialogs and confirmation dialogs

**Files/classes:** `ui/src/components/ui/Dialog.tsx` (`.motion-dialog-backdrop`,
`.motion-dialog`), `ConfirmDialog.tsx`, `.modal-backdrop` / `.modal` (legacy dialogs such as
Settings), `.developer-mode` overlay.

- **Shared Dialog primitive:** width `min(440px, 100%)`, max-height
  `min(620px, calc(100vh - 48px))`, radius 14px, background `--surface-1`/`--v-surface`,
  border 1px `--line-1`, shadow `0 28px 70px rgb(0 0 0 / 0.48)`; backdrop
  `rgb(8 12 10 / 0.62)` + blur(3px), padding 24px.
- Anatomy: header `13px 15px` with 15px title (weight 650) and close `×` icon-button; body
  15px padding; footer `12px 15px`, right-aligned, gap 8px, top hairline.
- Entry animation 240ms; exit is kept mounted for 160ms (`usePresence`), disable pointer
  events while closing.
- Settings modal is a specialized large dialog: `min(1120px, 95vw)` wide, radius 16px,
  auto height up to `min(760px, 86vh)`, 238px rail + main column, 48px topline, footer
  `12px 34px` with Save/Cancel right-aligned and status note left.
- Confirmations: body explains the consequence; destructive choice is the tinted danger
  button, not a link; button labels name the action ("Delete task", "Remove subject").
- **Accessibility:** `role="dialog"`, `aria-modal="true"`, labelled by title/`aria-label`;
  focus moves inside on open (preferred `[data-autofocus]`), Tab is trapped, Escape closes
  the topmost surface, focus returns to the opener.

---

## 7. Popovers, menus, context menus, tooltips

**Files/classes:** `ui/src/components/ui/Popover.tsx` (`.motion-popover`), `Menu.tsx`
(`.motion-menu`, `.motion-menu-item`, `.motion-menu-separator`), `ContextMenu.tsx`,
`GlobalContextMenu.tsx` (`.context-menu`), `.rail-popover`, `.capsule-details > .task-skills-panel`.

### Popover
- Fixed positioning from the anchor rect, preferred side `bottom`, flips when it does not
  fit, clamps 8px inside the viewport, offset 6px (default).
- Width min 190px, max `min(360px, calc(100vw - 24px))`; padding 7px; radius 12px; surface
  `--surface-1`; border `--line-1`; shadow `0 18px 44px rgb(0 0 0 / 0.38)`.
- Opens with fade 130ms + transform 240ms from placement origin; closes with a kept-mounted
  exit (140ms).
- Outside pointer closes the top surface; Escape stack closes only the topmost popover;
  focus moves to the first focusable child on open and returns to the opener on close.

### Menu items
- Row: full width, min-height 31px, padding `0 10px`, gap 9px, radius 7px, text 12–13px
  inherited; icon 14px muted; hover `--surface-hover`; danger item `--danger`; disabled
  opacity `.45`; separators 1px `--line-1` with 5px 6px margins.
- Keyboard: ArrowUp/Down wraps, Home/End, Enter/Space activates, Escape closes.

### Context menu
- Surface: fixed, min-width 196px (file tree 224px), max-width `min(320px, calc(100vw - 16px))`,
  max-height `calc(100vh - 16px)`, padding 4px, radius 12px, `--surface-1`, 1px `--line-1`,
  shadow `--shadow-2`, `backdrop-filter: blur(18px)`.
- Row: min-height 32px, padding `6px 9px`, gap 9px, radius 6px, 12px text; section labels
  11px uppercase weight 600; danger row tinted 12% danger on hover.
- Submenus: `.context-submenu` opens at `left: calc(100% + 4px)`, min-width 190px, max-height
  `min(70vh, 420px)`, flips left when needed (`.submenu-left`), chevron on the right;
  disabled items carry a reason via `aria-description` and are not activatable.
- Positioning is clamped/flipped to the viewport (`context-menu-bounds.test.js`).

### Study context menus
- Files: `ui/src/study/StudyContextMenu.tsx` (provider, trigger, prompt/details/card dialogs),
  `ui/src/study/studyMenu.ts` (shared action registry), `ui/src/study/study.css` and
  `ui/src/study/mobile/study-mobile.css`.
- Every Study item uses the shared `ContextMenu` surface. The dedicated ellipsis trigger
  (`.study-menu-trigger`, 28px desktop, 44px mobile) is hidden until hover/focus on desktop,
  always visible on touch layouts, and keeps its layout slot so rows do not shift. It opens
  the menu on left-click; right-click and the Context Menu key / Shift+F10 open the same
  action list. Normal item clicks keep their existing action.
- Menu rows follow the shared context-menu geometry with Verde tokens: `--v-surface`,
  `--v-line`, `--v-ink`, `--v-surface-2` hover, `--v-danger` destructive rows, 14px radius,
  and a 1px separator before destructive actions. Submenus are inline inside the mobile sheet.
- Mobile presentation is adaptive: a compact anchored popover when the touch viewport has
  room on both sides, otherwise a bottom sheet (`.context-menu.is-sheet`) with a scrim, item
  title, 48px action rows, safe-area bottom padding, and a 78dvh scroll cap. Both
  presentations reuse the same action definitions and confirmation dialogs.
- Destructive actions always open the shared `ConfirmDialog`; rename uses the shared `Dialog`
  with a text field; details and card editing use the same dialog primitive. Menus close on
  action, outside pointer, Escape, navigation, or when the anchored item leaves the DOM.
- **Accessibility:** `role="menu"`/`menuitem`, `aria-haspopup`, `aria-expanded`, accessible
  trigger names (`More actions for …`), disabled reasons, ArrowUp/Down/Home/End/Enter/Space/
  Escape keyboard support, focus return to the trigger, and status notices for failures.

### Tooltip
- `.motion-tooltip`: absolute, padding `5px 8px`, radius 6px, background `#101714`, text
  `#eef5f1` 11px, border `#3c4a44`; fade 100ms / transform 160ms. Tooltips complement, never
  replace, accessible names. Follow WCAG 1.4.13 where feasible; no essential information only
  in a tooltip.

---

## 8. Navigation items (rail, Study nav, settings nav, tree rows)

**Files/classes:** `ui/src/components/Sidebar.tsx` (`.sidebar`, `.rail-column`, `.rail-button`,
`.rail-logo`, `.rail-footer`, `.rail-label`), Study `.study-nav-item`, `.study-tree-*`,
`.study-doc-tab`, `.settings-nav button`, `.ft-row`, `.task-item`/`.project-item`.

- Rail: 72px column (56px collapsed), background `--v-rail`, 1px right border; buttons
  48×46px, radius 12px, transparent, muted icon/label; hover `--v-mint` + `--v-ink`; active
  `--v-mint` + 1px `--v-mint-line` + `--v-accent-deep`; labels 8.5px uppercase JetBrains Mono,
  letter-spacing .04em; footer separated by a top hairline and pinned to the bottom.
- Rail brand mark: 26×26px emerald tile (`--v-accent-fill`), radius 8px, display font 700
  13px, emerald shadow; titlebar mark is 24×24px radius 7px, 12.5px.
- Study sidebar/nav rows: min-height 36px, padding `0 10px`, gap 10px, radius 12px, 13px
  weight 550; hover/active `--v-mint`; tree docs 30px rows; active doc gets mint fill + inset
  accent ring; tree subjects 32px rows weight 600.
- File tree rows (`.ft-row`): radius 5px, hover `--v-surface-2`, selected `--v-mint`.
- Settings nav rows: 38px, gap 4px, radius 8px, 12px text, active mint fill.
- **Accessibility:** navigation uses `<nav>`/landmark roles; `aria-current="page"` marks the
  current destination; icon+label pairs keep the label readable; collapsed rail hides labels
  visually but keeps accessible names.

---

## 9. Chips, badges and status indicators

**Files/classes:** `ui/src/components/ui/StatusChip.tsx` (`.chip`, `.chip-ok`, `.chip-warn`,
`.chip-danger`, `.chip-muted`), `.risk`, `.status-pill`, `.study-doc-badge`,
`.capsule-chip`, `.legal-chip`, `.copy-button`, `.status-item`, `.status-dot`, `.origin-chip`.

- Chip/base: inline-flex, gap 2–5px, padding `1px 7px` (capsule chips height 26px, padding
  `0 9px`), radius 999px, 11px text (mono 9–10px for metadata), 1px `--v-line` border,
  `--v-muted` text.
- Tones: ok `--v-ok`; warn `--v-warn`; danger `--v-danger` (borders are `color-mix` 40% tone
  with transparent or line); muted neutral. Never use accent colour for success.
- Risk labels: mono 8.5px uppercase, 2px 6px padding, radius 5px; read mint, write warn tint,
  command danger tint.
- Status dots: 6px circle `--v-accent`; warning states `--v-warn`; error `--v-danger`; waiting
  states pulse over 2.4s.
- **Accessibility:** colour is paired with text/icon; do not encode state by colour alone.

---

## 10. Notifications and toasts

**Files/classes:** `.toasts`, `.toast`, `.toast-success/info/warn/error`, `.toast-icon`,
`.toast-text`; toast helper `toast(level, message)` in `ui/src/store.ts`.

- Fixed stack right 14px, top 56px (below titlebar) or bottom 10px while a modal is open;
  max-width `min(420px, calc(100vw - 40px))`; gap 8px.
- Toast: flex row, align flex-start, gap 9px, padding `9px 12px`, background `--v-surface`,
  1px `--v-line` border, radius 12px, shadow `--v-shadow-lg`, 12.5px text line-height 1.45.
- Icon: 18px circle, 11px glyph, neutral by default; tone only tints border (30–34% tone
  mix) and icon background/text. No left stripe.
- Enter animation 240ms expressive; no auto-dismiss trap: do not rely on colour only.
- Success tone is reserved for completed actions; informational states stay neutral.

---

## 11. Loading indicators

**Files/classes:** `ui/src/components/ui/Loading.tsx` → `.loading-row`, `.loading-bar`,
`.loading-label`; `.motion-skeleton`; `.stream-pulse`, `.status-breathe`, Study typing dots.

- Loading row: flex, gap 8px, padding `8px 10px`, 12px `--text-2` text; a 34×3px skeleton bar
  with a 40%-wide accent sweep over 1.1s, plus a short present-participle label
  ("Loading workspace…").
- Labels are real text; `role="status"`, `aria-busy="true"`, `aria-live="polite"`.
- Reduced motion stops the sweep and shows a static 100% bar at opacity .5.
- Typing indicator (Study): three 5px dots, opacity pulse 1.1s with 0.15s stagger.
- Skeleton surfaces use surface-2 radius 6px; sweep gradient white 7%.

---

## 12. Empty and error states

**Files/classes:** `ui/src/components/ui/EmptyState.tsx` → `.empty-state`, variants
`.ft-empty-state`, `.market-empty`; `.study-empty`, `.study-reader-empty`,
`.study-reader-state`, `.study-reader-error`, `.dev-empty`, `.boot-failure`.

- Empty state: centred column, gap 6px, padding `20px 16px`, 13px title weight 600
  `--text-1`, 12px description `--text-2` max-width 46ch; compact variant left-aligned,
  padding `10px 12px`, 12px weight 500. Pattern: one line says what happened, one line says
  what to do next, optional icon (20px) and one action.
- Error state: text + tone, never bare red. Inline reader errors use a 3px `--v-danger` left
  border; fatal boot failure is its own full-window surface with a clear Close/Retry action
  and readable error detail.
- `role="status"` for empty/loading, `role="alert"` for errors that need attention.
- No illustration or mascot; no decorative SVG beyond the standard icon set.

---

## 13. Message bubbles, markdown, code and document surfaces

**Files/classes:** `.bubble-user`, `.msg-block`, `.md-*`, `.rich-*`
(`ui/src/rich/rich.css`), `.tool-card`, `.approval-card`, `.stream-block`.

- User bubble: max-width `min(86%, 68ch)`, background `--v-bubble`, border 1px
  `--v-bubble-line`, radius `16px 16px 5px 16px`, padding `11px 14px`, 13px Inter line-height
  1.55, text `--v-ink-2`.
- Assistant message: max-width `min(92%, 74ch)`, no card background at rest; markdown
  headings use Space Grotesk; code blocks surface-2 with hairline border, radius 8px, mono
  11–12px, header label 9.5px uppercase; inline code surface-2 0.92em radius 4px padding
  `1px 4px`; links `--v-accent-deep`; blockquote 2px mint-line left border muted text;
  tables hairline borders with surface-2 header.
- Message actions (copy) reveal on hover/focus-within and stay visible on touch/coarse
  pointers; copy button is 24px pill mono 9.5px uppercase.
- Tool/approval cards: surface + hairline + 12px radius; approval choices are real buttons
  with `aria-pressed` and a submit gate; destructive/approval actions never get glow.
- Document paper surfaces intentionally stay white/light (PDF sheet `#ffffff`, DOCX page,
  slide canvas) so document content looks like paper; they sit on `--v-stage` with a small
  document shadow. This is the documented exception to token-only backgrounds.
- Rich foundation (`ui/src/rich/`): normalized blocks; text is always Preact text nodes;
  HTML artifacts only in a sandboxed iframe with its own CSP; SVG sanitized; remote images
  blocked by CSP and shown as a link card. Not yet wired into Main Chat/Study (v0.8.5).

---

## 14. Component inventory cross-check (Verified)

| Visual family | Reuse these |
|---|---|
| Buttons | `.btn-yes` / `.btn-ok` / `.study-primary`, `.btn-no`, `.ghost`, `.ghost.danger`, `.link`, `.mode-switch-control` |
| Icon buttons | `.icon-button` via `IconButton`, `.window-button`, `.study-m-icon-btn` (44px mobile) |
| Fields | `.settings-panel input/select/textarea`, `.study-mode-surface input/select/textarea`, `.composer-box textarea` |
| Tabs | `SegmentedControl`, `Tabs`/`EditorTabs`, `.settings-subtabs`, `.settings-nav` |
| Cards | `.study-card`, `.task-manager-summary-card`, `.api-provider`, `.approval-card`, `.tool-card`, `.verdict-card`, `.mode-choice` |
| Dialogs | `Dialog`, `ConfirmDialog`, `.settings-modal`, `.developer-mode` |
| Menus | `Popover`, `Menu`, `.context-menu`, `.rail-popover`, `.capsule-details > .task-skills-panel` |
| Chips | `StatusChip`, `.risk`, `.copy-button`, `.study-doc-badge`, `.capsule-chip` |
| Loading | `Loading` (`.loading-row`), `.motion-skeleton`, `.study-typing` |
| Empty/error | `EmptyState`, `.study-empty`, `.study-reader-state`, `.boot-failure` |
| Toasts | `.toast` via `toast(...)` |

If a new component is needed, first check that it does not duplicate one of these families.
