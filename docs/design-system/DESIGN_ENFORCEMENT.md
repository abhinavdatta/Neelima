# Neelima Design Enforcement — DESIGN_ENFORCEMENT.md

**Status:** Mandatory rules for every future UI change (v0.8.5).
**Authority:** Sits below `DESIGN.md` and `COMPONENT_GUIDELINES.md`; if this file conflicts
with `DESIGN.md`, `DESIGN.md` wins and this file must be updated.

These rules apply to everyone who contributes to this repository. "Must" means a change should
not merge without it. Do not weaken tests, CSP, Tauri permissions or security boundaries to
satisfy a visual change.

---

## 1. The 15 rules

### Rule 1 — Reuse the system before creating anything
Check `COMPONENT_GUIDELINES.md` and `ui/src/components/ui/*` first. Use the shared
`Button`, `IconButton`, `Dialog`, `ConfirmDialog`, `Popover`, `Menu`, `SegmentedControl`,
`Tabs`, `Panel`, `EmptyState`, `Loading`, `StatusChip` components or their existing CSS
classes. Do not add a new button style, card style, modal implementation or icon library.
Use the existing inline `Icon` component; do not add Lucide, Heroicons or another icon
package.

### Rule 2 — Use design tokens, never ad-hoc visual values
Use rendered Verde tokens (`--v-*` from `ui/src/verde.css`), motion tokens (`--motion-*`
from `ui/src/motion/motion.css`) and the existing spacing/type scale. No raw hex, rgb(),
px shadow or invented radius in new active-UI rules. Tints use
`color-mix(in srgb, var(--v-token) N%, transparent/var(--v-surface))`. New tokens belong in
the token source and `DESIGN.md`, together in the same change.

*Documented exceptions:* document paper surfaces (PDF/DOCX/PPTX/slide canvases, terminal
ANSI ramps, the Developer diagnostics panel and print-like content) may keep their
intentional colours. Do not copy those exceptions into ordinary chrome.

### Rule 3 — One accent and semantic colour discipline
Emerald/accent is for primary action, selection, focus and active navigation. Use
`--v-accent-fill` + `--v-accent-ink` for filled primary actions. Success uses `--v-ok`,
warning `--v-warn`, danger `--v-danger`; never use the accent as a success colour or
`--v-ok` as decoration. Destructive and approval-confirmation actions never receive
decorative glow. One clear primary action per view or dialog.

### Rule 4 — Work in every theme and palette
Any visual change must hold in: Light, Dark, Pure dark, System and Custom themes, and with
the Refreshed Colors palettes (accent may be non-emerald). No baked light-only or
dark-only colours, no `#fff` text on a token surface without checking contrast, no colours
that assume the accent is green. Text contrast must meet WCAG AA (4.5:1 normal, 3:1 large);
check muted/faint text and disabled-adjacent content. Tints and shadows must be derived
from tokens (dark shadows differ from light).

### Rule 5 — Hairlines, solid surfaces, restrained depth
Structure comes from 1 px `--v-line`/`--v-line-2` borders, surface steps
(`--v-canvas` → `--v-surface` → `--v-surface-2`) and spacing. Do not add glass panels,
large gradients, image backgrounds, heavy drop shadows or stacked cards. Cards use
`--v-shadow` at rest; only overlays use `--v-shadow-lg`/`--v-shadow-em`. Blur is reserved
for overlay scrims and the existing mobile chrome. Do not re-enable the withdrawn Liquid
Glass/Material UI/Expressive theme packs.

### Rule 6 — Typography roles only
Use the three bundled families: Inter for UI/body, Space Grotesk for titles/headings/brand
marks, JetBrains Mono for labels, metadata and code. Do not add a font or reference the
undeclared Plus Jakarta Sans files. Do not use Space Grotesk for body paragraphs or
JetBrains Mono for long prose. Labels are short and uppercase mono only where the existing
eyebrow/label role applies. Follow the sizes in `DESIGN.md` §3 rather than inventing a new
scale.

### Rule 7 — Use the motion system
Use `--motion-*` tokens (or Verde `--v-dur-*` for simple colour transitions). Durations
stay within 100–360 ms; press feedback is the shared 0.97 scale (or 1 px row press); hover
never lifts or scales. No continuous animation except the Aurora layer, the approved loading
indicators and the status-dot breathe. Every animation/transition must be suppressed by
`prefers-reduced-motion: reduce` and `[data-motion-reduced="true"]`. Do not add entrance
animations that block input or delay focus.

### Rule 8 — Accessibility is part of the component
- Semantic HTML first (`button`, `a`, `input`, `select`, `nav`, `dialog` semantics/roles).
- Every control has an accessible name; icon-only buttons use `IconButton`/`aria-label`.
- Visible focus: 2 px accent outline, 2 px offset (1 px for dense rows; fields use the accent
  border + 3 px 18% ring). Never remove focus outlines.
- Keyboard support: Tab order logical; Escape closes the topmost dialog/popover/menu; menus
  support ArrowUp/Down/Home/End; dialogs trap focus and restore it to the opener.
- Targets: ≥ 28 px on desktop; ≥ 44 px on coarse pointers and mobile Study.
- State exposed with `aria-pressed`, `aria-selected`, `aria-checked`, `aria-current`,
  `aria-expanded`; status/errors use `role="status"` / `role="alert"`.
- Never encode meaning by colour alone (pair status dots/chips with text or icon).
- Respect `forced-colors`, `prefers-reduced-transparency` and mobile safe areas.

### Rule 9 — Design for the real responsive matrix
Do not use viewport width to decide whether the app is mobile; mobile Study is gated by
platform (`data-platform="android"|"ios"`). Reuse the documented breakpoints and test (or
reason from CSS for) the sizes in `RESPONSIVE_DESIGN.md` §6. Ensure no horizontal page
scroll, panes own their scroll, text truncates with ellipsis plus a title/tooltip where
content matters, and fixed elements account for rail offset, titlebar, status bar and
mobile dock/safe areas. Use 16 px form text on small/mobile surfaces.

### Rule 10 — Icons and brand assets follow their own spec
Use `ui/src/components/Icon.tsx` on the 24 grid, 1.7 stroke, round caps/joins,
`currentColor`, decorative `aria-hidden`. Do not use emoji as UI icons (only cosmetic
easter eggs). The brand mark is the emerald rounded tile with "N" in Space Grotesk 700 at
the documented sizes; do not redraw it. New assets follow `ICONOGRAPHY_AND_ASSETS.md`
naming/format rules. Do not replace the existing blue app icon files without a reviewed
brand/distribution change.

### Rule 11 — Use the shared overlay stack
Use `Dialog`, `ConfirmDialog`, `Popover`, `Menu` or the context-menu implementation; do not
use `window.alert/confirm/prompt` for product UI. Overlays must be positioned/clamped to
the viewport, close on outside click where appropriate, participate in the Escape stack and
focus trap, and remain reachable on narrow/short viewports. Destructive confirmations use
the danger-tinted confirmation treatment and name the action in the button label.

### Rule 12 — Copy and states are designed
Every view defines its default, loading, empty, error and disabled states. Empty states say
what happened and what to do next, and offer at most one clear next action. Errors are
written as text with a recovery path; do not show raw stack traces or bare codes to users.
Use sentence case, plain verbs and action-specific button labels ("Save changes", "Delete
task"), not "OK/Cancel" or vague "Submit". No placeholder/lorem text in shipped UI.

### Rule 13 — Never weaken security or isolation for UI
Do not loosen CSP, Tauri capabilities/ACLs, filesystem scope, external-link handling,
provider isolation or the no-network promise to make a UI idea work. Render untrusted
content as text; rich HTML artifacts are allowed only in the sandboxed iframe with its own
CSP; SVG is sanitized; remote images stay blocked by CSP and use a link card. Do not load
remote fonts, styles, scripts or images. Do not add analytics or pings. The installer and
updater behaviour (no Tauri updater; `update_check_opt_in` default false) stays as
configured unless a separate reviewed change alters it.

### Rule 14 — Scope discipline
Make only the requested visual change. Do not restyle unrelated screens, titlebar,
navigation, themes, Study, Settings or the installer as a side effect. Do not rename or
delete existing tokens, legacy classes or theme pack code unless the task explicitly
retires them. Do not change test expectations to hide a regression; preserve existing tests
and add a focused CSS/unit guard when a rule is likely to regress. Do not commit, push,
reset or revert unrelated uncommitted work.

### Rule 15 — Documentation stays in sync
A change that adds/changes a component, token, breakpoint, icon, brand asset or installer
screen must update the matching document in `docs/design-system/` in the same change.
Mark new rules **Verified**, **Inconsistency**, **Proposed** or **Unverified**. Installer
changes must follow `INSTALLER_GUIDELINES.md` and need explicit owner approval. Stage 5A
(assets, dark Verde palette, template, legal links, shortcut options, uninstall wording) is
implemented. Fully custom progress/step pages and any app-icon change still need a separate
reviewed design decision; do not edit NSIS configuration, templates, hooks, installer assets
or the app icon beyond the approved scope.

---

## 2. Pre-change checklist

Before starting a UI change:

- [ ] Read `DESIGN.md` and the relevant section of `COMPONENT_GUIDELINES.md`.
- [ ] Identify the existing component/classes/tokens to reuse; confirm the visual result
      already has a spec.
- [ ] List which themes/palettes, responsive widths and input modes (mouse/touch/keyboard/
      reduced-motion/forced-colors) the surface can appear in.
- [ ] Check whether the change touches a security boundary, the installer, legal
      inventory or version strings.

Before finishing:

- [ ] No raw colours/shadows/radii/easings in new active-UI rules; tokens only.
- [ ] All states covered: hover, focus-visible, active/press, disabled, selected, loading,
      empty, error.
- [ ] Keyboard and screen-reader semantics verified in code (labels, roles, focus
      management, Escape).
- [ ] Contrast and theme coverage checked (Light, Dark, Pure dark, Custom, Refreshed).
- [ ] Narrow/short window and mobile rules checked; no horizontal overflow; scroll
      owners correct.
- [ ] Reduced-motion/transparency/forced-colors unaffected negatively.
- [ ] Tests/build run (see §4); no existing assertion weakened.
- [ ] Matching docs updated; proposed items labelled as proposals.
- [ ] Unrelated uncommitted work left untouched.

---

## 3. Known exceptions and open findings

These are recorded so future work can distinguish intentional exceptions from accidental
inconsistencies. They are not permission to add more of the same.

| Finding | Status | Rule / owner |
|---|---|---|
| Document paper surfaces keep white/light colours (PDF, DOCX, PPTX, slides) | Intentional exception (Verified) | Rule 2 exception; `study.css`, `rich.css` |
| Legacy token families (`--theme-*`, `--ds-*`, `--surface-*`, `--space-*`) coexist with `--v-*` | **Inconsistency**, documented; do not extend legacy for new UI | Rule 2; migration is a separate task |
| Press conflict: motion layer `scale(0.97)` vs Verde `translateY(1px)` | **Inconsistency**, documented | `motion.css` wins on native buttons; do not introduce a third press style |
| Focus accent `#14a866` in motion layer vs `--v-accent` in Verde | **Inconsistency**, documented | Rule 4/8; palette-aware focus is the desired direction |
| Disabled opacity varies .38–.55 | **Inconsistency**, documented | Prefer component-specified value; do not add new opacities |
| Application icon is blue while in-app brand mark is emerald | **Proposed brand decision**, documented in `ICONOGRAPHY_AND_ASSETS.md` | Rule 10/15; requires review before touching app icon files; Stage 5A changed only `installer.ico` |
| Installer uses a fixed dark Verde MUI2 palette; directory, reinstall and uninstall-confirm body controls stay native Windows surfaces | Scoped exception (Verified), Stage 5A | Rule 4/8; the installer has no runtime theme switcher and keeps native controls for accessibility; see `INSTALLER_GUIDELINES.md` and `INSTALLER_DESIGN.md` |
| Installer legal links open draft documents; no acceptance checkbox exists | **Blocked** pending legal review and a separate acceptance design | Rule 12/15; `docs/legal/*` are `1.0-draft.2` |
| Mobile Study CSS/components exist but no Android/iOS target is initialised | **Unverified** runtime; CSS contract only | Rule 9; desktop-only build today |
| `Plus Jakarta Sans` files unused | **Inconsistency**, documented | Do not reference without review |
| Inactive theme packs remain in `themeStyles.css` | **Inconsistency / legacy**; hidden in `themeStyle.ts` | Rule 5/14; do not enable or extend |
| Rich remote-image card uses 🖼 emoji | **Inconsistency**, documented | Rule 10; replace with an `Icon` when the rich renderer is wired into chat |
| Developer panel and legacy/motion dialogs have larger hand-written shadows | Overlay exception, documented | `developer.css`, `motion.css`; not a template for cards |
| Motion Lab simulation (`data-motion-reduced`, expressive preset) is part of Developer tools | Intentional dev tool | Keep out of normal navigation |
| Python/browser bridge and Study mobile are platform-gated | Intentional architecture | Do not convert to width-based gating |

---

## 4. Verification commands

Run the smallest check that covers the change:

- UI touched: `npm --prefix ui run build` (TypeScript + Vite build).
- CSS/component/theme guard tests: `npm run test:ui` (full UI suite), or a focused file:
  `node --test ui/tests/<name>.test.js`. Existing design guards include
  `interaction-states-css.test.js`, `motion-css.test.js`, `motion-system-css.test.js`,
  `aurora-css.test.js`, `refreshedPalette.test.js`, `themeStyle.test.js`,
  `study-mobile.test.js`, `study-workspace.test.js`, `context-menu-bounds.test.js`.
- Adapter/backend changes (not expected for design work): `npm run test:adapters`.
- Rust/Tauri config or installer changes: `cargo build --manifest-path src-tauri/Cargo.toml`
  and, on Windows, `npx --prefix ui tauri build --bundles nsis`; do not run these for
  Markdown-only changes.
- Legal/version inventory changes only: `npm run legal:check` (or
  `npm run legal:generate` when dependency/version metadata changed).
- Installer legal page sync: `npm run installer:legal:check` (or `npm run installer:legal`
  after changing `docs/legal/PRIVACY.md` or `docs/legal/TERMS.md`).

A UI change is not "verified visually" because the build passes. If the screen was not
viewed, say so and name what the reviewer should inspect.

---

## 5. When a rule conflicts with existing code

1. Fix the surface you are changing; do not carry the old pattern into new code.
2. If the conflict is widespread (e.g. legacy tokens, focus colour, app icon), record it in
   `DESIGN.md` §9 and this table, and leave the broad migration to a separate reviewed
   change.
3. If a requirement cannot be met without breaking a rule, update `DESIGN.md` with the
   rationale first (proposal), get review, then implement. Do not silently create a local
   exception.
