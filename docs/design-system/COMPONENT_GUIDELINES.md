# Neelima Component Guidelines — COMPONENT_GUIDELINES.md

**Status:** Authoritative component rules for the active Verde UI (v0.8.5).
**Rule of reuse:** one visual treatment = one spec. If a component matches a spec below, reuse
the existing class/component rather than creating another. Source files are named for each
entry; CSS class names are the real shipped classes.

Shared primitive layer: `ui/src/components/ui/` (`Button`, `IconButton`, `Dialog`,
`ConfirmDialog`, `Panel`, `Popover`, `Menu`, `Combobox`, `SegmentedControl`, `Tabs`/`EditorTabs`,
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

### Settings performance cards (Optimizations, Verified v2.6.2)
- Files: `ui/src/components/SettingsModal.tsx` (`.optimizations-settings` markup),
  `ui/src/verde.css` (`.opt-*` rules, end of file).
- One card per performance setting: 14px padding, 1px `--v-line` border, `--v-r-md`
  radius, `--v-surface` background, 14px gaps, in a two-column grid (`.opt-grid`,
  single column under 720px). Wide cards (`opt-card-wide`) span both columns.
- Card anatomy: 28px icon chip (`opt-icon`, accent 9% tint over `--v-surface`,
  `--v-accent-deep` icon), title 13px/600 `--v-ink`, one-line description 12px
  `--v-muted`, and the control itself. Long rationale text belongs in `title`
  tooltips, not on the card.
- Controls per card: the shared `SegmentedControl` (`.opt-segmented`) for the three
  motion levels with a one-line `opt-hint` that reflects the chosen level; the app's
  standard switch anatomy (`role="switch"` + `.editor-switch` from
  `ui/src/workspace.css` — reused, not restyled) for the two boolean settings; a mono
  number stepper (`opt-stepper`) for the streaming preview length.
- State and a11y: switches expose `aria-checked` + `aria-label` + a `title`; the
  segmented control keeps its radiogroup semantics; every card's control rides the
  normal Settings draft/Save flow (no direct writes).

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

### Tools / Marketplace surface
- Files: `ui/src/components/MarketplacePane.tsx`, `ui/src/components/SkillRow.tsx`; CSS under
  `.marketplace-pane` in `ui/src/verde.css`.
- Page: `.page-pane` + `.page-head` (eyebrow, display title, subtitle, quiet actions). Tabs use
  the bordered `.settings-subtabs` strip (`role="tablist"`, `role="tab"`, `aria-selected`) and
  switch Skills / Provider adapters without losing drafts. Cards follow the page stack with a
  16px gap (`.market-stack`); each `.market-card` is a 1px `--v-line` hairline card, 18px
  padding, 12px radius, `--v-surface` background, with a card head (14px display title + muted
  subtitle + optional status chip).
- Notes: `.market-note` is the shared warning treatment (warn tint border/background,
  `--v-warn` icon, `--v-ink-2` body); `.market-note-warn` uses the danger tint for blocked
  replacements.
- Forms: `.market-form-grid` is a two-column token grid (10px row / 12px column gap);
  `.market-field` labels are 10.5px muted, inputs/selects are 36px high with `--v-line-2`
  border, `--v-r-sm` radius, `--v-surface` fill, accent focus ring and custom select chevron.
  Primary action uses the shared `Button variant="primary"`; secondary/ghost actions use
  `Button` or `.btn-quiet`/`.ghost`.
- Preview: `.market-preview` sits on `--v-surface-2` inside the card with a 1px `--v-line`
  border and `--v-r-md` radius; installed state uses `StatusChip` inside `.skill-preview`;
  metadata is a `dl.market-meta` grid; SKILL.md previews are `.market-details` disclosures
  with mono code blocks on `--v-surface`; diffs keep the two-column `.skill-diff-columns`.
- Installed rows reuse `SkillRow` (`.installed-skill`) inside `.market-skill-rows`; the filter
  bar uses `.search-field` for text filters and `.market-filter-select` for the status select.
  Empty results use the shared `EmptyState` (`.market-empty`, dashed `--v-line-2` container).
- Adapters: `.market-adapter-row` rows (icon tile, title, status chip, mono URL),
  `.market-step` inspector steps (24px numbered mint badge, copy, quiet action) and
  `.market-captured-row` selector rows. Source tiles (`.market-source-tile`) are buttons with
  a 32px mint icon tile, bold title, muted description and accent "Browse GitHub" link line.
- **Responsive:** at `max-width: 767px` the form grid, source tiles and diff columns collapse
  to one column; field actions stretch full width, metadata stacks and skill row actions
  align left.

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

### Chatbox popup boxes
- The Coding composer's project, permission-mode, Ideas and editor-context menus (`.capsule-menu`),
  the Skills and Project context panels (`.capsule-details > .task-skills-panel`), and the `/`
  skill picker (`.slash-skill-picker`) share the Study model picker listbox style:
  `--v-surface`, 1px `--v-line`, radius `--v-r-md`, `--v-shadow-lg`, 5px padding, 2px row gap.
- Rows: full width, min-height 34px, padding `6px 9px`, radius `--v-r-sm`; optional two-line
  copy with a 12px label and a 10.5px mono hint; 14px icons in `--v-faint`; hover, focus and the
  current/selected row use `--v-mint` with `--v-accent-deep`; the current row shows a check.
- Skills/context checkboxes use the shared 16px Verde checkbox; the permission-mode trigger is
  the same pill as the model picker.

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
  action list. Normal item clicks keep their existing action. Viewer AI actions send the
  selected text, page, slide, sheet or document to the Ask panel immediately through the
  existing provider path; they do not stop at a seeded composer draft.
- The Study left navigation has its own always-visible left-click trigger
  (`.study-sidebar-menu-trigger`, `More actions for Study navigation`). Its menu offers
  New chat, Home, Library, Search, Collapse/Expand all subjects, Hide navigation and
  Settings. The reader `.study-nav-toggle` sits beside the zoom group and hides or reopens
  the same sidebar; when the navigation is hidden on Home, Library or Search, a left-side
  `.study-nav-reopen` button restores it. The mode header does not hold a navigation toggle.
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

### Study header tab strip: tab groups and hover preview cards (Verified, v2.6.2)
- Files: `ui/src/components/StudyMode.tsx` (strip render, preview card component),
  `ui/src/study/tabStrip.ts` (pure strip layout + memory estimate),
  `ui/src/study/studyData.ts` (group persistence), `ui/src/study/studyMenu.ts`
  (group menus), `ui/src/study/study.css` (`.study-tab-group*`, `.study-tab-preview*`).
- The reader header strip renders Chromium-style tab groups before ungrouped tabs. A group
  is a hairline-bordered band (`.study-tab-group`, 1px `--v-line` left/right) holding a
  group head (`.study-tab-group-head`) and its member tabs. The head carries a colored
  dot (`.study-tab-group-dot`, one of the Study `SUBJECT_COLORS` — the same palette
  subjects use, so no new hues are introduced), the group name, a mono count chip
  (`.study-tab-group-count`) and a chevron; it collapses to that chip only
  (`aria-expanded` on the toggle). The head's own context menu offers collapse/expand,
  rename, recolor, close all tabs in the group, and remove group (danger, separator).
- Per-tab context menus gain group actions when rendered in the strip: Add to new group…,
  Move to group (submenu), Remove from group. Grouping is persisted in the Study record;
  the strip layout and the persistence rules are unit-tested
  (`ui/tests/study-tab-groups.test.js`).
- The hover preview card (`.study-tab-preview`) opens after a short dwell on hover or
  keyboard focus, positioned under the anchor and clamped to the viewport by the
  component. Content: format icon + title, mono meta line (format, pages/slides, file
  size), Subject/Group key-value rows, a snippet of the material text, and the memory
  line. The memory line is always an explicitly labelled estimate ("≈ 412 KB estimated")
  with a tooltip explaining the basis; the WebView does not expose real allocations, so
  no surface may present it as an exact figure. Depth: `--v-shadow-lg` (overlay level),
  z-index 90 (below menus), `pointer-events: none`, entrance fade suppressed under
  `prefers-reduced-motion` and `[data-motion-reduced="true"]`.
- **Accessibility:** the toggle exposes `aria-expanded` and an action-specific label;
  tabs keep `role="tab"`/`aria-selected`; the preview card is `role="group"` with an
  accessible name and is never the only place essential information lives (the same
  facts exist in tab titles, viewer details and the library).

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
  48×46px, radius 12px, transparent, muted icon/label; hover `--v-mint` + `--v-ink`; labels
  8.5px uppercase JetBrains Mono, letter-spacing .04em; footer separated by a top hairline
  and pinned to the bottom.
- **Rail active state (v2.6.3, sliding box):** the active fill and hairline are painted by
  the shared sliding selection rectangle (`.rail-nav > .motion-selection-box`,
  `SelectionIndicator.tsx` + `motion.css`), which `translate3d`s between rows on
  `--motion-normal`/`--motion-expressive` and re-measures on resize and class mutations.
  The `.rail-button.active` / `[aria-current="page"]` button itself stays transparent and
  carries only the text state (`--v-accent-deep`), so the row remains identifiable with
  motion reduced or off. `[aria-expanded="true"]` rows (Tools/History panel-open markers)
  are not the view selection: they keep a static mint fill and no box. Under the Refreshed
  palette the glow gradient rides the box and the glow halo (box-shadow) stays on the
  button. Every layer's role is pinned by `ui/tests/nav-selection-css.test.js`.
- Rail brand mark: 26×26px emerald tile (`--v-accent-fill`), radius 8px, display font 700
  13px, emerald shadow; titlebar mark is 24×24px radius 7px, 12.5px.
- Study sidebar/nav rows: min-height 36px, padding `0 10px`, gap 10px, radius 12px, 13px
  weight 550; hover/active `--v-mint`; tree docs 30px rows; active doc gets mint fill + inset
  accent ring; tree subjects 32px rows weight 600.
- Study sidebar header: the scope select and the always-visible navigation menu trigger sit
  in one row (`.study-sidebar-head`). The reader `.study-nav-toggle` uses the same 30px
  icon-button treatment as the reader panel toggle and exposes `aria-pressed` plus
  `aria-controls="study-navigation"`. `.study-nav-reopen` reuses the same button treatment
  with a surface background and hairline border over Home, Library and Search.
- File tree rows (`.ft-row`): radius 5px, hover `--v-surface-2`, selected `--v-mint`.
- Settings nav rows: 38px, gap 4px, radius 8px, 12px text; the active row's mint fill and
  hairline are painted by the same sliding selection rectangle as the rail
  (`.settings-nav > .motion-selection-box`, v2.6.3): choosing a category slides the bordered
  box down or up instead of repainting rows. The active button keeps only its text state
  (`--v-accent-deep` + weight 600); the box follows the material_you row radius (18px) and
  the slide collapses to near-instant under `prefers-reduced-motion` and the Optimizations
  motion levels, per the shared motion contract.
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

- Transcript column: `.chat` is a centred single-column grid (`minmax(0, 860px)`),
  gap 14px, padding `20px clamp(18px, 4vw, 48px) 18px`; every direct child fills the
  860px column so messages, checkpoints, activity and notices share one reading edge.
- User bubble: right-aligned (`justify-self: end`), max-width `min(78%, 640px)`,
  background `--v-bubble`, border 1px `--v-bubble-line`, radius `16px 16px 5px 16px`,
  padding `11px 14px 8px`, 13px Inter line-height 1.55, text `--v-ink-2`, `--v-shadow`.
- Assistant message: full-column hairline card (`--v-surface`, 1px `--v-line`,
  `--v-r-lg` radius, padding `14px 16px 12px`, `--v-shadow`). A `.msg-head` header holds a
  22px mint `.msg-avatar` tile, the Space Grotesk author name and a mono uppercase
  `.msg-kind` label. Markdown headings use Space Grotesk; code blocks surface-2 with
  hairline border, radius 8px, mono 11–12px, header label 9.5px uppercase; inline code
  surface-2 0.92em radius 4px padding `1px 4px`; links `--v-accent-deep`; blockquote 2px
  mint-line left border muted text; tables hairline borders with surface-2 header.
- System/status rows: `.sys-row` is a `--v-surface-2` note with a 3px left rule;
  protocol-failure notices use `.sys-row-danger` (danger tint rule, alert icon,
  `role="alert"`); `.done-row` uses the ok surface/line and `.err-row` the danger tint.
- Checkpoints and activity timelines inside `.chat` use `--v-surface` with `--v-line` and
  `--v-r-md` so they sit in the same column rhythm as message cards.
- Message actions (copy) reveal on hover/focus-within and stay visible on touch/coarse
  pointers; copy button is 24px pill mono 9.5px uppercase. At `max-width: 640px` the
  transcript padding drops to 12px and the user bubble widens to 88%.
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

---

## 15. Applied remakes (Verified v4.8.0)

Surfaces added by applying the approved remake mockups; each reuses the
families above with `--v-*` tokens only.

- **Task Manager (Resource Monitor) section tabs** — `.task-manager-tabs`
  follows the Data Controls nav contract (hairline container, accent 16%
  active tint), one tablist per page with `role="tab"` / `aria-selected` /
  `aria-controls`. Panels: `.task-manager-panel`; the Console tab embeds the
  diagnostics pane without re-parenting its styles. Sampler controls use
  `.task-manager-hbtn` and `.task-manager-seg`; status uses
  `.task-manager-strip` + `.task-manager-chip` (ok / warn / limited).
- **Splash boot stepper** — `.bstep` rows (done / active / pending states) in
  the standalone splash document, with the eight-petal brand flower, a
  version chip and the failure card; Verde values live in `splash.css`
  because the splash window has no `#app` shell.
- **Mode selection cards** — `.mode-choice-ttl-row` adds the 34px icon tile
  (`--v-mint` + `--v-mint-line`) and `.mode-choice-go` arrow to the existing
  `.mode-choice` family.
- **Study Mode interface choice** — Settings → Appearance
  `.study-interface-option` cards with layout previews; the "new" value adds
  `data-study-interface="new"` on the Study surface and merges the assistant
  panel tabs to Ask / Notes / Info (`.study-aside-info` stack). Classic is the
  default and keeps the five tabs.
- **Release History body structure** — `.release-note` (merged status
  blockquote lines), `.release-subhead` and inline `code` styling render the
  verbatim changelog text with Verde styling; words are never rewritten.
