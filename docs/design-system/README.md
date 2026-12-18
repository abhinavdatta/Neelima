# Neelima Design System — Reference Index

**Established:** 2026-12-16, against app version 0.8.5 (uncommitted working tree on branch
`checkpoint/3s4b-closure`, HEAD `aeae1b7`).
**Re-baselined:** 2026-12-17 against `main` at `fa679369ba20b3a0c01c38007a427a2ca026576f`
(version 0.8.5). See `docs/audits/appearance-1/DS-0-APPEARANCE-1-RECONCILIATION-2026-12-17.md`.
**Basis:** Read-only audit of the live application source, stylesheets, tests, Tauri
configuration, release workflow and existing screenshots. No visual identity was invented;
proposed items are labelled as proposals.

---

## Documents and authority order

The intended hierarchy for any UI decision is:

1. **`DESIGN.md` — authoritative visual identity and design principles.**
   Colour, typography, spacing, surfaces, shape, motion and interaction states. If another
   document or a mockup disagrees with `DESIGN.md`, `DESIGN.md` wins unless it is explicitly
   updated through review.
2. **`COMPONENT_GUIDELINES.md` — component implementation rules.**
   Per-component anatomy, dimensions, states and accessibility for the existing shared
   primitives (buttons, icon buttons, inputs, cards, dialogs, popovers, menus, tabs, toasts,
   chips, loading and empty states).
3. **`DESIGN_ENFORCEMENT.md` — mandatory constraints for every change.**
   The checklist and hard "never" rules for human and AI contributors.
4. **Feature-specific design documentation.**
   `ICONOGRAPHY_AND_ASSETS.md`, `RESPONSIVE_DESIGN.md`, `INSTALLER_DESIGN.md`,
   `INSTALLER_GUIDELINES.md`, and any future feature spec. These refine the system for one
   area; they cannot override `DESIGN.md`.

---

## What each file contains

| File | Contents |
|---|---|
| `DESIGN.md` | Design philosophy ("Verde — Emerald on porcelain"), colour tokens and palettes, typography, layout/gutters/shell dimensions, surfaces, shape, elevation, motion, interaction states, theme behaviour, and the list of verified inconsistencies. |
| `COMPONENT_GUIDELINES.md` | Reusable component specifications mapped to the real components and CSS classes. Groups visually identical controls so there is one spec per look, not per call site. |
| `ICONOGRAPHY_AND_ASSETS.md` | The inline SVG icon set (`ui/src/components/Icon.tsx`), grid/stroke/alignment rules, brand mark and wordmark usage, logo/icon asset audit, image and asset naming conventions. |
| `RESPONSIVE_DESIGN.md` | Desktop, narrow desktop, tablet and mobile behaviour; platform gating; Study mobile shell; breakpoints; touch targets; overflow and safe areas. |
| `DESIGN_ENFORCEMENT.md` | 15 mandatory rules and a pre-change checklist for future development. |
| `INSTALLER_DESIGN.md` | Audit of the Windows installer (Tauri NSIS), supported customization capabilities, limitations, Stage 5A implemented record (assets, dark Verde palette, template, legal links, shortcut options, uninstall wording), Stage 5B visual proposal, preservation constraints, and validation plan. Stage 5A is implemented; custom progress/step pages remain a proposal. |
| `INSTALLER_GUIDELINES.md` | Normative installer rules: architecture, data safety, dark Verde palette, screen and copy rules, legal/consent handling, accessibility, working reference and change checklist. |
| `installer-mockup.html` | Self-contained visual proposal for the installer screens (welcome, options, progress, completion, uninstaller) using the documented tokens. Not part of the shipped app. |

---

## How to use these documents

Before changing any visual UI:

1. Read `DESIGN.md` for the visual rules and `DESIGN_ENFORCEMENT.md` for the hard rules.
2. Find the closest existing component in `COMPONENT_GUIDELINES.md` and reuse the component
   or its classes (`ui/src/components/ui/*`, `ui/src/uiPrimitives.ts`).
3. Use the rendered Verde tokens (`--v-*`) from `ui/src/verde.css` and the motion tokens
   (`--motion-*`) from `ui/src/motion/motion.css`. Do not add a new colour, radius, shadow or
   easing for one feature.
4. Check the responsive rules in `RESPONSIVE_DESIGN.md` if the surface can render in narrow
   windows or on mobile OSes.
5. Run the checks named in `DESIGN_ENFORCEMENT.md` before finishing.

### Where the important code lives

- Palette tokens: `ui/src/verde.css` (`:root`, `[data-theme="dark"]`,
  `[data-theme-variant="pure-dark"]`, `[data-theme="custom"]`).
- User theme tokens and parsing: `ui/src/theme.ts`.
- Refreshed Colors derivation and combinations: `ui/src/refreshedPalette.ts`,
  `ui/src/refreshed.css`.
- Shared design-token contract (`--ds-*`): `ui/src/themeStyles.css`,
  `ui/src/themeStyle.ts` (`DESIGN_TOKEN_FAMILIES`).
- Typography: `ui/src/fonts.css`, `ui/src/fonts` in `ui/public/fonts/`.
- Motion: `ui/src/motion/motionConfig.ts`, `ui/src/motion/motion.css`.
- Aurora background: `ui/src/aurora.css`, `ui/src/aurora.ts`, `ui/src/App.tsx`.
- Shell/layout: `ui/src/workspace.css`, `ui/src/verde.css`, `ui/src/styles.css` (legacy
  base), `ui/src/App.tsx`.
- Study Mode: `ui/src/study/study.css`, `ui/src/study/mobile/study-mobile.css`.
- Shared primitives: `ui/src/components/ui/*.tsx` and `ui/src/uiPrimitives.ts`.
- Icons: `ui/src/components/Icon.tsx`.
- Splash window: `ui/splash.html`, `ui/src/splash.css`, `ui/src/splash.ts`.
- CSS import order (layer order matters): `ui/src/App.tsx` imports `fonts.css`, `styles.css`,
  `verde.css`, `refreshed.css`, `workspace.css`, `rich/rich.css`, `themeStyles.css`,
  `aurora.css`, `motion/motion.css`, `study/study.css`, `study/mobile/study-mobile.css`.
- Installer: `docs/design-system/INSTALLER_GUIDELINES.md` (rules and working map),
  `src-tauri/tauri.conf.json` (`bundle.windows.nsis`), `src-tauri/icons/` (`installer.ico`
  separate from the app icon), `src-tauri/installer/` (assets, template, generated legal
  pages), `scripts/generate-installer-legal.mjs`, `.github/workflows/release.yml`.
- Design guard tests: `ui/tests/aurora-css.test.js`, `interaction-states-css.test.js`,
  `motion-css.test.js`, `motion-system-css.test.js`, `refreshedPalette.test.js`,
  `themeStyle.test.js`, `study-mobile.test.js`, `study-workspace.test.js`,
  `ui/tests/themeStyle.test.js`, `ui/tests/study-mobile.test.js`.

---

## How new components should be documented

1. Reuse an existing component first. If the visual result is identical to a documented
   component, use that spec — do not add a duplicate entry.
2. If a genuinely new component is needed, add it to `COMPONENT_GUIDELINES.md` with:
   appearance, dimensions, padding/spacing, typography, border/radius, background,
   hover/active/focus/disabled states, responsive behaviour, accessibility requirements, and
   the implementing file and classes.
3. If it introduces a new token (colour role, size, radius, duration, easing), add it to the
   token source in code first (`ui/src/verde.css`, `motion/motion.css` or `theme.ts` if it is
   user-themeable), then reference it in `DESIGN.md`. Do not document tokens that do not
   exist.
4. Mark each rule **Verified**, **Inconsistency**, **Proposed** or **Unverified**, matching the
   convention in `DESIGN.md`.
5. Add or update a focused CSS/unit guard test when a rule is likely to regress (for example
   `interaction-states-css.test.js` style assertions).

## How the design system should evolve

- Small, reviewed changes: update the code and the matching document in the same change.
- Visual identity changes (brand colour, typefaces, radii, shell geometry, motion
  character) are design decisions: record the conflict, the proposal, and the files affected
  before implementation.
- The inactive theme packs (`Material UI`, `Expressive You`, `Liquid Glass`) are not part of
  the active system. Do not document or expand them as active rules.
- `docs/design-system/` is versioned with the app. When the app version changes, update the
  "Established" line only if the design system actually changed; do not rewrite history.

## Verification status of this documentation pass

- **Verified from source:** colours, tokens, typography, spacing, shell dimensions,
  component rules, motion values, breakpoints, installer configuration, release/signing
  configuration.
- **Verified from existing screenshots:** dark shell appearance, rail/nav, welcome/composer
  layout, Study screens in `docs/screenshots/` (files captured by earlier passes).
- **Not re-captured in this pass:** fresh screenshots of every screen/theme; no browser or
  packaged app was launched during this documentation pass. Values that depend on runtime
  rendering (font metrics, focus ring visibility on every surface) are documented from CSS,
  not freshly observed.
- **Installer:** Stage 5A and the dark Verde MUI2 palette pass are implemented (2026-12-17)
  and the local NSIS build succeeded (`Neelima_0.8.5_x64-setup.exe`). Native Windows
  install/upgrade/uninstall checks remain **Unverified**. `INSTALLER_GUIDELINES.md` is the
  normative rule set; `installer-mockup.html` is the visual reference. Fully custom
  progress/step pages remain a proposal. The app icon is unchanged.
- **2026-12-17 reconciliation:** see
  `docs/audits/appearance-1/DS-0-APPEARANCE-1-RECONCILIATION-2026-12-17.md` for the current
  baseline, contradictions and Appearance-2 recommendations.
