# Neelima — DS-0 Reconciliation and Appearance-1 Completion

**Date:** 2026-12-17
**Application version:** 0.8.5
**Baseline:** `main` at `fa679369ba20b3a0c01c38007a427a2ca026576f`, clean working tree
**Scope:** Read-only documentation review and Appearance-1 architecture completion. The separately
authorized Stage 5A installer work is recorded in `docs/design-system/INSTALLER_DESIGN.md` and
`NEELIMA_WORK_DONE_LOG.md`; it changes installer packaging only, not the application UI.

**Classification labels used below:** **Verified** (read from the live tree in this pass),
**Inconsistency** (two shipped sources disagree or a record is stale), **Proposed** (not
implemented), **Unverified** (not proven in this environment), **Blocked** (cannot proceed
without an owner or security decision).

**Why this replaces the 2026-12-11 audit:** `docs/audits/appearance-1/APPEARANCE-1-AUDIT.md`
is kept as history. It reported branch `checkpoint/3s4b-closure`, HEAD `f9e173e`, version 0.6.8
and 615/616 UI tests. The current tree is `main` at `fa67936`, version 0.8.5, and the old audit
does not describe the current token, component or test state.

---

## 1. Documentation reconciliation report

### 1.1 Sources reviewed (Verified)

All seven Markdown documents plus `installer-mockup.html` in `docs/design-system/` were read.
The uploaded `docs/design-system.zip` was extracted to a temporary directory and compared with
the working tree: `diff -rq` reported no differences at the start of this checkpoint. The ZIP is
reference material and does not replace the working tree.

Also read: `NEELIMA_ROADMAP.md`, `NEELIMA_WORK_DONE_LOG.md`, `AGENTS.md`,
`src-tauri/tauri.conf.json`, `src-tauri/src/settings.rs`, `src-tauri/src/lib.rs`,
`src-tauri/src/ui.rs`, `src-tauri/src/webprov.rs`, the capability files, `ui/package.json`,
`ui/src/theme.ts`, `ui/src/themeStyle.ts`, `ui/src/themePresets.ts`, `ui/src/verde.css`,
`ui/src/themeStyles.css`, `ui/src/refreshedPalette.ts`, `ui/src/appearance.ts`,
`ui/src/platform.ts`, `ui/src/components/Icon.tsx`, `ui/src/motion/*`, `ui/src/legal/*`,
`docs/legal/*`, the release workflow and the installed NSIS/MUI2 files.

### 1.2 Conflicts with `NEELIMA_ROADMAP.md`

1. **No Adaptive Design System 2.0 initiative exists in the roadmap — Inconsistency / Unverified.**
   `NEELIMA_ROADMAP.md` (created 2026-12-14) never names Adaptive Design System 2.0, DS-0,
   Appearance-1, Verde or `docs/design-system/`. The Study-0 assessment
   (`docs/study/STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md`) explicitly records that the term
   was not found. The design documents were added later (v0.8.5) but the roadmap was not updated.
   **Recommendation:** add an explicit planning record for the design system / appearance line
   to the roadmap, or stop presenting the design documents as part of the roadmap's accepted
   sequence. Do not claim roadmap acceptance that does not exist.
2. **“No second theme or component system” — Inconsistency with the appearance proposal.**
   Study-1's UI/UX line says “no second theme or component system.” `DESIGN.md` and this
   checkpoint keep Verde as the single active foundation and treat Liquid and Expressive as
   proposed independent appearances over shared component contracts. Those are compatible only
   if Liquid/Expressive reuse the shared components and tokens rather than introducing a second
   component system. **Recommendation:** record that constraint in the future Appearance-2 scope
   and keep Verde as the base; withdraw any proposal that forks components.
3. **Mobile capability claims — Unverified.** The roadmap describes native Android/iOS Study Mode
   as future product roles. The tree contains `ui/src/study/mobile/` components, mobile CSS,
   `platform.ts` OS gating and `src-tauri/icons/android` + `src-tauri/icons/ios` icon folders,
   but no `src-tauri/gen/android`, no `src-tauri/gen/apple`, no mobile Rust targets and no
   mobile CI job. Icon folders and CSS do not establish working mobile targets. **Recommendation:**
   mark mobile appearance as implemented code with unverified runtime until a real target is
   initialised and manually accepted.
4. **Phase numbering has no design-system or installer record — Inconsistency.**
   `NEELIMA_ROADMAP.md` still records Phase 4/5/6 as unreconciled. `INSTALLER_DESIGN.md` invented
   its own Stage 1–6 naming for the installer. The two numbering schemes are unrelated.
   **Recommendation:** keep installer stages inside the installer document and reference them as
   “installer Stage 5A/5B,” not as roadmap phases.

### 1.3 Terminology conflicts

| Term in design docs | Actual code / record | Status | Recommendation |
| --- | --- | --- | --- |
| **Verde** (active visual language) | Persisted id `material_you`, UI label **Original Neelima UI**, Rust enum `ThemeStyle::MaterialYou`; `verde.css` is the stylesheet | **Inconsistency** | Keep `material_you` as the compatibility id. Define “Verde = the visual language currently shipped as Original Neelima UI (`material_you`)” in one place. Do not add a new persisted id without approval. |
| **Liquid** (proposed independent appearance) | Withdrawn style id `liquid_glass`, UI name **Minimalistic Aero**, `themeStyles.css` cool glass pack, `LiquidGlassLayer` + `@shayxo.dev/liquidglass` | **Inconsistency / Proposed** | Do not conflate the proposed “Liquid” appearance with the withdrawn `liquid_glass` pack. Do not re-enable `liquid_glass` without explicit approval. |
| **Expressive** (proposed independent appearance) | Withdrawn id `expressive_you`, UI name **Mocked Material You**, wallpaper-adaptive Material 3 code | **Inconsistency / Proposed** | Do not reuse `expressive_you` for a new appearance. A future Expressive appearance needs its own id and approval. |
| **Material You / Material UI** | `material_you` is the only picker option; `material_ui` is withdrawn; no React/MUI runtime exists | **Inconsistency / legacy** | Keep the picker frozen as shipped; treat the packs as dormant code. |
| **`--ds-*` shared design-system contract** | Defined only under `:root[data-style="material_you"]` in `themeStyles.css`; most components consume `--v-*` directly | **Inconsistency** | Describe `--ds-*` as a dormant compatibility contract, not the active source of truth. Consolidation belongs to Appearance-2. |

### 1.4 Duplicate or contradictory token specifications (Verified from CSS)

1. **Control radius contradicts itself — Inconsistency.** `COMPONENT_GUIDELINES.md` specifies
   buttons/inputs at `--v-r-sm` (8 px), while `themeStyles.css` maps
   `--ds-radius-control: var(--v-r-md)` (12 px).
2. **Body type size contradicts itself — Inconsistency.** `DESIGN.md` records app body at
   13.5 px and chat at 13–13.5 px; `themeStyles.css` sets
   `--ds-typography-size-body: 14px` and `--ds-typography-size-title: 22px`, which differ from
   the rendered title scale. The `--v-*` rendered values remain the actual UI.
3. **Spacing scales differ — Inconsistency (already documented).** Legacy `--space-*` is
   2/4/6/8/12/16/20/24/32 px; `--ds-spacing-space-*` is 4/8/12/16/24/32 px.
4. **Four token families coexist — Inconsistency (already documented).** `--v-*`, `--theme-*`,
   `--ds-*`, and legacy `--surface-*`/`--text-*`/`--space-*`. `--ds-*` also has an
   `--ds-color-focus: var(--v-accent)` while the motion layer hard-codes `#14a866`; the
   guidelines already record this focus conflict.
5. **Custom theme semantic mapping is narrow — Verified (documented limitation).**
   `[data-theme="custom"]` maps `--v-ok`, `--v-ok-surface` and `--v-ok-line` to the user's
   accent/hover/border; custom themes have no independent semantic success colour.
6. **Pure dark inherits dark semantic colours — Verified.** `[data-theme-variant="pure-dark"]`
   sets only surface/text/accent tokens; `App.tsx` sets `data-theme="dark"` for `pure_dark`, so
   `--v-ok`/`--v-warn`/`--v-danger` come from the dark block as documented.
7. **Custom theme token count — Verified.** `THEME_TOKENS` has 11 tokens (8 required roles plus
   3 optional aurora hues); the docs' list matches.

### 1.5 Missing component specifications

**Inconsistency / Proposed.** These shipped families do not yet have a complete entry in
`COMPONENT_GUIDELINES.md`:

- `SplitPane` (exported in `ui/src/components/ui/index.ts`; resizer hit area, hover/focus and
  keyboard behaviour are not specified).
- Titlebar window controls (`TitleBar.tsx`: 30 px window buttons, close hover, drag region,
  accessibility names).
- Mobile Study components (`ui/src/study/mobile/*`: app bar, bottom navigation, focus/reader
  layouts) are described only at layout level in `RESPONSIVE_DESIGN.md`, not as component
  contracts.
- Installer screens/components were only a proposal in `INSTALLER_DESIGN.md`; Stage 5A assets
  and pages are now recorded separately there.
- Toast live-region/announcement behaviour and `Panel` level 0/1/2 visual values are thinner
  than the rest of the component document.

### 1.6 Rules that conflict with existing behaviour

1. **Installer gating is now approved for Stage 5A — Verified change of state.**
   `AGENTS.md` and `DESIGN_ENFORCEMENT.md` Rule 15 say installer changes are gated on proposal
   review. The owner's 2026-12-17 task approves Stage 5A. The docs are updated with the Stage 5A
   record; Stage 5B remains gated.
2. **Installer uses fixed dark Verde only — Proposed/recorded exception.** `DESIGN_ENFORCEMENT.md`
   Rule 4 requires every visual change to hold in every theme/palette. The installer has no
   runtime theme switcher and uses the default dark Verde palette by design. This should be
   recorded as a scoped exception, not hidden.
3. **“No raw hex in new active-UI rules” vs existing active CSS — Inconsistency (known).**
   Documented exceptions exist (document paper, ANSI, developer panel). New work should not add
   more without a recorded exception.
4. **Welcome copy must not claim total offline operation — Verified constraint.** The app can
   send data to user-selected providers and downloads WebView2 when missing. Installer copy must
   say “No telemetry or background network calls” and disclose the WebView2 download, not “no
   data ever leaves this PC.”

### 1.7 Proposed features incorrectly described as implemented / stale references

- **No major proposed feature is falsely marked implemented** in the design docs; proposals are
  labelled. The exceptions are scope wording issues:
  - `RESPONSIVE_DESIGN.md` marks the mobile Study shell **Verified** from CSS, but no mobile
    target exists; runtime mobile behaviour is **Unverified**. Label the code as present and
    the target as absent.
  - `docs/design-system/README.md` was established against branch `checkpoint/3s4b-closure`,
    HEAD `aeae1b7`, uncommitted working tree. That is stale; current baseline is `main` at
    `fa67936`. Update the baseline note.
  - `INSTALLER_DESIGN.md` Stage 1 describes the pre-Stage 5A installer (no branding assets,
    no custom template). That was true at baseline and is now superseded by its Stage 5A
    implementation record.
- **Legal documents are drafts — Verified.** `docs/legal/PRIVACY.md` and `docs/legal/TERMS.md`
  are `1.0-draft.2`, `Draft — pending legal review`, `Not yet in force`. They contain
  `[lawyer review]` and `[verify]` items. The installer may link to them as drafts; it must not
  present them as final approved terms or record acceptance.

---

## 2. Repository baseline report

**Captured before the separately authorized Stage 5A installer edits.**

| Item | Value | Status |
| --- | --- | --- |
| Branch / HEAD | `main` / `fa679369ba20b3a0c01c38007a427a2ca026576f` (`origin/main` same) | Verified |
| Staged / unstaged / untracked | none / none / none | Verified |
| Working tree | clean | Verified |
| Ignored entries present | `.cloud-attachments/`, `.freebuff/`, `.neelima/`, `.tmp/`, `backups/`, `dashboard/`, `dist/`, `docs/design-system.zip`, `neelima-source-2026-12-13/14/15.zip`, `node_modules/`, `src-tauri/.run.log`, `src-tauri/.tmp/`, `src-tauri/src-tauri/`, `target/`, `ui/dist/`, `ui/node_modules/` | Verified |
| Existing `.tmp/` evidence | preserved; includes `3q1-audit/`, `3q2a/` and other earlier evidence; not modified or removed | Verified |
| Application version | `0.8.5` in `Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `ui/package.json`, `ui/package-lock.json` | Verified |
| Commits since prior delivery | `aafcbf4` cleanup, `fa67936` v0.8.5 work; both owner-authored | Verified |
| Design ZIP | `docs/design-system.zip` matches working-tree `docs/design-system/` (no diff) | Verified |
| Old audit | `docs/audits/appearance-1/APPEARANCE-1-AUDIT.md` (2026-12-11) is stale; preserved | Inconsistency |

### 2.1 Baseline checks (run 2026-12-17 before Stage 5A edits)

| Check | Result | Status |
| --- | --- | --- |
| `npm --prefix ui run build` | exit 0, built in 13.19 s | Verified |
| `npm run test:ui` | 674 tests, 674 pass, 0 fail, 25.6 s | Verified |
| `npm run test:adapters` | 81 tests, 81 pass, 0 fail | Verified |
| `cargo check --manifest-path src-tauri/Cargo.toml` | exit 0, finished in 41.69 s | Verified |
| `npm run legal:check` | exit 0 (before installer legal generator changes) | Verified |
| `npm run installer:legal:check` | exit 0 after generating local legal HTML copies | Verified |
| Packaged installer native run | not run in this checkpoint | Unverified |

No build or test wrote source files; `ui/dist/` and `target/` are ignored outputs.

---

## 3. Design-system contradiction register

| ID | Contradiction / conflict | Evidence | Class | Recommendation |
| --- | --- | --- | --- | --- |
| C1 | Adaptive Design System 2.0 is absent from the canonical roadmap | `NEELIMA_ROADMAP.md`; `STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md` | **Inconsistency / Unverified** | Add an explicit design-system / appearance planning record; do not claim roadmap acceptance. |
| C2 | “Verde” vs “Original Neelima UI” / `material_you` | `DESIGN.md`; `themeStyle.ts`; `settings.rs`; `verde.css` | **Inconsistency** | State the mapping in one place; keep `material_you` compatibility id. |
| C3 | Proposed Liquid / Expressive vs withdrawn `liquid_glass` / `expressive_you` ids | `themeStyle.ts` `UNAVAILABLE_THEME_STYLES`; `THEME_STYLE_OPTIONS` | **Inconsistency / Proposed** | Do not re-enable withdrawn ids; give future appearances new ids and an approval gate. |
| C4 | Control radius 8 px vs `--ds-radius-control` 12 px | `COMPONENT_GUIDELINES.md`; `themeStyles.css` | **Inconsistency** | Appearance-2 token consolidation: make `--v-*` and `--ds-*` agree or retire the duplicate. |
| C5 | Body/title type sizes differ between prose and `--ds-*` | `DESIGN.md` §3; `themeStyles.css` | **Inconsistency** | Treat rendered `--v-*` sizes as current truth; align or retire `--ds-typography-*`. |
| C6 | `--ds-*` called shared contract but only `material_you` populates it | `themeStyles.css`; `themeStyle.ts` `DESIGN_TOKEN_FAMILIES` | **Inconsistency** | Rename in docs as dormant compatibility; do not build new components on `--ds-*` until consolidated. |
| C7 | Four token families overlap; legacy CSS still active | `styles.css`, `verde.css`, `theme.ts`, `themeStyles.css` | **Inconsistency** | Separate Appearance-2 migration; add token/contrast contract tests first. |
| C8 | Focus ring `#14a866` (motion) vs `--v-accent` (Verde) | `motion.css`; `verde.css` | **Inconsistency** | Prefer palette-aware `--v-accent`; keep one focus colour. |
| C9 | Press feedback `scale(.97)` vs `translateY(1px)` | `motion.css`; `verde.css` | **Inconsistency** | Keep motion layer as winner on native buttons; remove or document dead Verde press rules. |
| C10 | Disabled opacity varies .38–.55 | `DESIGN.md` §7; component CSS | **Inconsistency** | Normalise per component during Appearance-2; do not add new values. |
| C11 | App icon is blue; in-app mark is emerald | `src-tauri/icons/icon-source.png`; titlebar/rail tile CSS | **Proposed** | Keep app icon unchanged until separate brand approval. Stage 5A adds a separate `installer.ico` only. |
| C12 | Design README baseline branch/HEAD is stale | `docs/design-system/README.md` | **Inconsistency** | Update baseline to `main` / `fa67936` (done in docs sync after Stage 5A). |
| C13 | Mobile Study CSS labelled Verified but no mobile target exists | `RESPONSIVE_DESIGN.md`; `src-tauri/gen/`; `ui/src/study/mobile/` | **Unverified** | Keep code; label runtime mobile appearance unverified until target/device acceptance. |
| C14 | Installer docs were proposal-gated; Stage 5A now authorized | `AGENTS.md`; `DESIGN_ENFORCEMENT.md` Rule 15; owner task | **Proposed** (resolved state) | Record Stage 5A approval and implementation; keep Stage 5B gated. |
| C15 | Legal documents are drafts, not approved | `docs/legal/PRIVACY.md`; `docs/legal/TERMS.md`; header metadata | **Blocked** for final publication | Keep installer links labelled draft; do not claim acceptance; legal review remains a release blocker. |
| C16 | No legal acceptance-recording architecture exists | no acceptance store in settings/legal code | **Blocked / Proposed** | Do not add a visual-only checkbox; acceptance design needs separate approval. |
| C17 | Missing component specs (`SplitPane`, window controls, mobile components, toast semantics) | `ui/src/components/ui/index.ts`; `COMPONENT_GUIDELINES.md` | **Inconsistency** | Add specs when those surfaces are next changed; no new component system. |
| C18 | Liquid Glass Apache-2.0 NOTICE not reproduced in `THIRD-PARTY-NOTICES.md` | `ui/node_modules/@shayxo.dev/liquidglass/NOTICE`; `src-tauri/licenses/THIRD-PARTY-NOTICES.md` | **Inconsistency** | Add NOTICE text before any build that ships/activates the element. |
| C19 | Unused Plus Jakarta Sans fonts shipped | `ui/public/fonts/`; `fonts.css`; `THIRD-PARTY-NOTICES.md` lists them | **Inconsistency** | Keep out of active UI; decide in a separate cleanup. |
| C20 | Rich remote-image card uses 🖼 emoji | `ui/src/rich/RichMessage.tsx` | **Inconsistency** | Replace with an `Icon` when rich rendering is wired into chat. |
| C21 | Old Appearance-1 audit reports 0.6.8 / 615 UI tests | `docs/audits/appearance-1/APPEARANCE-1-AUDIT.md` | **Inconsistency** | Keep as history; this report is the current baseline. |

---

## 4. Theme and appearance architecture matrix

### 4.1 Registered and persisted layers

| Layer | Values | Persisted in | Registered / parsed in | Applied by | Selectable today? | Class |
| --- | --- | --- | --- | --- | --- | --- |
| Colour mode `theme` | `light`, `dark`, `pure_dark`, `system`, `custom` (default `dark`) | `settings.json` | `ui/src/types.ts`, `src-tauri/src/settings.rs::Theme` | `App.tsx` sets `data-theme`, `data-theme-variant`, `colorScheme`; Rust `theme_bootstrap_script` seeds pre-paint | Yes (5 modes) | Verified |
| Design style `theme_style` | `material_you` (default/available), `expressive_you`, `material_ui`, `liquid_glass` (withdrawn) | `settings.json` | `themeStyle.ts`, `settings.rs::ThemeStyle` | `normalizeThemeStyle` → `data-style`; withdrawn ids resolve to `material_you` | Only `material_you` (“Original Neelima UI”) | Verified |
| Palette `appearance.palette` | `cosmic` (default), `refreshed` | `settings.json` | `refreshedPalette.ts`, `settings.rs::ColorPalette` | `App.tsx` sets `data-palette`; derives inline tokens for Refreshed | Yes | Verified |
| Refreshed combination | 8 curated + `custom` (default `tanzanite_luxe`) | `settings.json` | `refreshedPalette.ts`, `settings.rs` | `App.tsx` sets `data-combination`; inline `--v-*`/`--refreshed-*` tokens | Yes when palette=refreshed | Verified |
| Glow | `off` (default), `subtle`, `enhanced` | `settings.json` | `settings.rs::GlowIntensity`, `App.tsx` | `data-glow`; runtime `--glow-*` tokens derived from computed accent | Yes | Verified |
| Liquid material `glass_material` | `standard` (default), `reduced`, `opaque` | `settings.json` | `types.ts`, `settings.rs::GlassMaterial` | `data-glass-material`; CSS hides/adjusts Liquid layer | Persisted; Liquid style is withdrawn | Verified / dormant |
| Custom theme `custom_theme` | JSON object or CSS `:root` block of 11 `--theme-*` tokens | `settings.json` | `theme.ts` `parseCustomTheme`; `settings.rs` string | `App.tsx` writes inline `--theme-*` when `theme=custom`; `[data-theme="custom"]` maps to `--v-*` | Yes | Verified |
| Legacy presets | 22 named presets (dark/light) using the custom theme path | saved through `custom_theme` | `themePresets.ts` | same custom-theme path | Yes | Verified |
| Aurora | enabled (default true), style `waves`/`bloom`/`flower`, speed `calm`/`normal`/`lively`, brightness `dim`/`normal`/`bright` | `settings.json` (`appearance`) | `settings.rs`, `aurora.ts` | `data-aurora`, `data-aurora-style`, `--wave-speed`, `--aurora-brightness` | Yes | Verified |
| Wallpaper adaptive colour | runtime colour from Rust | not user-persisted (sampled) | `src-tauri/src/wallpaper_color.rs`; `App.tsx` | only when style is `expressive_you` or `material_ui` | Dormant (both withdrawn) | Verified / dormant |

### 4.2 Registration, persistence and application call sites (Verified)

- **Registration:** the only design-language registry is `ui/src/themeStyle.ts`
  (`THEME_STYLES` = all parseable ids; `UNAVAILABLE_THEME_STYLES`; `AVAILABLE_THEME_STYLES`;
  `DEFAULT_THEME_STYLE = "material_you"`). The Rust mirror is `ThemeStyle` in
  `src-tauri/src/settings.rs`; unknown strings deserialize to `MaterialYou`, and the frontend
  normalizes withdrawn ids to `material_you`.
- **Persistence:** `settings.json` is read from Tauri's app config directory
  (`src-tauri/src/settings.rs`; invalid JSON is renamed to a timestamped backup and defaults are
  loaded). `ui_settings_set` in `src-tauri/src/ui.rs` saves the validated `Settings` struct and
  rolls back the previous settings/hotkey if hotkey registration fails.
- **UI preview/persistence:** `ui/src/components/SettingsModal.tsx` previews candidate
  appearance values on `<html>` (`dataset.style`, theme/palette/glow tokens) and calls the save
  path; `ui/src/appearance.ts` holds pure mode/palette/glow/aurora helpers.
- **Application:** `ui/src/App.tsx` (~lines 150–246) is the single runtime applier. It sets
  `data-theme`, `data-theme-variant`, `data-style`, `data-palette`, `data-combination`,
  `data-glow`, `data-aurora`, `data-aurora-style`, `data-glass-material`, `colorScheme`; clears
  inline `--theme-*`/`--refreshed-*`/`--glow-*`/wallpaper tokens; writes the selected custom or
  Refreshed tokens inline. Inline tokens beat stylesheet rules by design.
- **Pre-paint:** `src-tauri/src/lib.rs` `theme_bootstrap_script` seeds `data-theme` before first
  paint; `data-style` is normalized in the frontend.
- **Dormant Liquid Glass call sites:** `App.tsx` imports `loadLiquidGlassElement` and only calls
  it when `theme_style === "liquid_glass"`; `Sidebar.tsx`, `TitleBar.tsx`, `StatusBar.tsx`
  mount `LiquidGlassLayer`; CSS hides the layer unless `data-style="liquid_glass"`. Because the
  style is unavailable, none of this renders in a shipped build today.

### 4.3 Appearance matrix for future work

| Appearance | Status now | Base | Persisted id | Recommendation |
| --- | --- | --- | --- | --- |
| **Verde** | Active foundation (`material_you`, “Original Neelima UI”) | `--v-*` tokens, shared components | `material_you` | Keep as the single active system and compatibility id. |
| **Liquid** (proposed) | Not registered; withdrawn old pack is `liquid_glass` | Must reuse shared components; CSS/token layer first | New id only after approval | Approve explicitly; do not reactivate `liquid_glass`; no CanvasKit/CSP change in Appearance-2. |
| **Expressive** (proposed) | Not registered; old pack is `expressive_you` | Must reuse shared components; no wallpaper dependency required | New id only after approval | Approve explicitly; do not reuse `expressive_you`; keep motion system tokens. |

---

## 5. Platform capability matrix

| Capability | Windows desktop | macOS desktop | Linux desktop | Android | iOS |
| --- | --- | --- | --- | --- | --- |
| Repo support | **Yes** — `bundle.targets: ["nsis"]`, release workflow Windows job | CI `dmg` job exists | CI `deb`/`AppImage` + Flatpak workflow | **No** — no `src-tauri/gen/android`, no CI job | **No** — no `src-tauri/gen/apple`, no CI job |
| Build target verified here | **Yes** — Tauri CLI 2.13.1 installed; baseline build and checks pass | **No** | **No** | **No** | **No** |
| WebView engine | WebView2 (Chromium) `159.0.4402.55` installed locally | WKWebView | WebKitGTK | Android System WebView (Chromium) | WKWebView |
| `backdrop-filter`, `color-mix()`, container queries | Yes (Chromium 159) | Expected in WKWebView; **Unverified** | Depends on WebKitGTK; **Unverified** | Chromium-based; **Unverified** | WKWebView; **Unverified** |
| SVG-filter lensing `backdrop-filter: url(#…)` | Chromium only; **works only in the `ui` webview** | No (frost fallback) | No (frost fallback) | Chromium-based in principle; **Unverified** | No |
| `prefers-reduced-transparency` | Yes in WebView2 159; app handles it only for Liquid Glass CSS | **Unverified** | **Unverified** | **Unverified** | **Unverified** |
| `prefers-contrast` app CSS | **Not handled** in active app CSS (grep found none; only `forced-colors` in `themeStyles.css` and `study.css`) | **Unverified** | **Unverified** | **Unverified** | **Unverified** |
| Platform-gated mobile Study CSS/components | Present | Present (desktop rules) | Present (desktop rules) | Code present; **target absent/unverified** | Code present; **target absent/unverified** |
| GPU compositing | WebView2 default; no `--disable-gpu` in source; software fallback is WebView2's own behaviour | **Unverified** | **Unverified** | **Unverified** | **Unverified** |
| Window transparency | Window is not transparent; no `background_color` override | **Unverified** | **Unverified** | n/a | n/a |
| Provider panes | Separate native webview with own data dir; not DOM | Same architecture | Same architecture | n/a | n/a |
| Native run in this pass | Installer build only; app runtime screens not re-captured | **No** | **No** | **No** | **No** |

**Mobile target verification details (Verified):** `src-tauri/gen/` contains only `schemas/`;
`src-tauri/icons/android` and `src-tauri/icons/ios` contain icon assets only. The source has
`#[cfg_attr(mobile, tauri::mobile_entry_point)]` and desktop-only `#[cfg(not(mobile))]` guards,
and `Cargo.toml` target-scopes `sysinfo`, `image` and `url` away from mobile. This is
mobile-entry-point-ready code, not a built mobile target.

---

## 6. Dependency and rendering feasibility assessment

### 6.1 `@shayxo.dev/liquidglass` (Verified from installed package and registry metadata)

| Property | Value | Class |
| --- | --- | --- |
| Installed version | `1.0.0` (`ui/package.json` declares `^1.0.0`; lockfile pins integrity `sha512-nB6efcGp…`) | Verified |
| Latest registry version | `1.0.0`; registry shows four versions, latest published 2026-10-20 | Verified at 2026-12-17 |
| Licence | Apache-2.0 (`package.json`, `LICENSE`, `NOTICE`) | Verified |
| Repository / homepage | `github.com/shayann07/liquidglass` (`ports/npm`); `liquidglass.shayxo.dev/web-component/` | Verified from package metadata |
| Runtime dependencies | none | Verified |
| Optional peer | `canvaskit-wasm@0.42.0`, **not installed** | Verified |
| Runtime files | 13 package files; 1,628 lines in 9 `.mjs`/`.mts` runtime files (prior audit count) | Verified from file sizes/count |
| Source risk review | grep found no `eval`, `new Function`, `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage` or external URL in runtime `.mjs` files | Verified in this pass (grep) |
| API used by Neelima | `loadLiquidGlassElement()` lazily imports `@shayxo.dev/liquidglass/element` and calls `define()`; `LiquidGlassLayer` renders `<liquid-glass engine="html" variant="clear" shape="rect" radius="18" lensing="auto">`; decorative `aria-hidden`, `tabindex="-1"` | Verified |
| Maintenance risk | Single-maintainer personal namespace; latest release 2026-10-20; no later release seen in registry at 2026-12-17 | **Unverified future maintenance / risk noted** |
| Licence gap | Apache-2.0 §4(d) NOTICE credits haze, AndroidLiquidGlass, Liquid-Glass-Android, liquid-glass-studio; `src-tauri/licenses/THIRD-PARTY-NOTICES.md` does not reproduce it | **Inconsistency / Blocked before shipping active element** |
| Current usage | dormant: only loads when `theme_style === "liquid_glass"`, which is in `UNAVAILABLE_THEME_STYLES` | Verified |

### 6.2 Rendering feasibility

- **HTML engine:** uses `backdrop-filter: url(#svgFilter)` with an SVG displacement map in
  Chromium; other engines fall back to frost/blur. It needs no WebAssembly. CSP currently allows
  `img-src 'self' data: blob:` (needed for `data:` map) and `style-src 'self' 'unsafe-inline'`
  (already required by inline token writes). It cannot sample the desktop or provider webviews:
  the window is not transparent and provider panes are separate native webviews. It can only
  refract the `ui` webview's own paint.
- **Canvas engine:** requires `canvaskit-wasm` (not installed) and WebAssembly. Current CSP
  `script-src 'self'` blocks WebAssembly instantiation; enabling it would require a reviewed
  CSP change (`'wasm-unsafe-eval'`, and a worker source if workers are used). That is a security
  boundary change and is **Blocked / not recommended** for Appearance-2.
- **Performance risk:** three chrome surfaces (`sidebar`, titlebar, status bar) each have a
  backdrop filter and resize observer; resizing regenerates a PNG displacement map per element.
  The 350 KB+ CSS bundle and concurrent provider webviews increase compositing pressure. Any
  optical appearance must be measured with Developer Mode frame sampling before/after on the
  same window size; no speed claim is made here.
- **Existing fallback ladder:** `data-glass-material` opaque/reduced, `prefers-reduced-transparency`,
  `@supports not (backdrop-filter)`, `liquid-glass:not(:defined)`, non-Chromium frost path,
  `prefers-reduced-motion` zeroing tokens. Reuse this; do not build a parallel fallback system.

### 6.3 Appearance-2 direction (Proposed)

1. Keep Verde as the foundation and keep `liquid_glass`/`expressive_you`/`material_ui` withdrawn.
2. Build the appearance *contract* first: consolidate tokens, add contract/contrast tests,
   generalise reduced-transparency/contrast fallbacks.
3. Treat Liquid and Expressive as future independent appearances built from shared component
   contracts, not a second component system; give them new persisted ids only after approval.
4. Do not build the optical renderer or relax CSP in Appearance-2. If pursued later, do it as a
   separately authorised security/architecture change after closing the NOTICE gap.

---

## 7. Completed Appearance-1 audit

| Required Appearance-1 item | Evidence gathered | Class |
| --- | --- | --- |
| Theme registration, persistence and application call sites | §4.1–4.2; `themeStyle.ts`, `theme.ts`, `settings.rs`, `ui.rs`, `App.tsx`, `SettingsModal.tsx`, `lib.rs` bootstrap | **Verified** |
| Existing semantic token architecture | `verde.css` tokens, `refreshedPalette.ts`, `themeStyles.css`, `styles.css`; conflicts C4–C10 | **Verified**, with **Inconsistencies** |
| Shared component inventory and implementation contracts | `ui/src/components/ui/` 15 `.tsx` files; 45 component files in `ui/src/components/`; 49 `Icon` names; contracts in `COMPONENT_GUIDELINES.md`; missing specs listed §1.5 | **Verified**, **Proposed** for missing specs |
| Existing motion system and reusable animation primitives | `motionConfig.ts` durations 100/160/240/360 ms, 5 easings, 4 presets, press 0.97, distances 3/5/8; `motionUtils.ts`, `useMotion.ts`, `spring.ts`, `audit.ts`, `motionPresets.ts`; `motion.css` 721 lines; reduced motion handled | **Verified** |
| Actual Tauri desktop and mobile target configuration | `tauri.conf.json` `targets:["nsis"]`, `installMode: perMachine`, `webviewInstallMode: downloadBootstrapper`; CI builds Windows/macOS/Linux; no `gen/android`, no `gen/apple` | **Verified** desktop; **Unverified/absent** mobile |
| WebView and GPU rendering capabilities | WebView2 `159.0.4402.55`; no `--disable-gpu`; non-transparent window; provider separate webview; backdrop-filter/color-mix available; `prefers-contrast` missing | **Verified** on Windows; other platforms **Unverified** |
| CSP and Tauri capability restrictions | CSP exact string in `tauri.conf.json`; `assetProtocol.enable:false`; `withGlobalTauri:false`; capabilities `ui.json` (app commands + limited window/events), `provider.json` (`allow-lb-bridge` only, remote https wildcard), `splash.json`; no fs/shell plugins; no wasm allowance | **Verified** |
| LiquidGlass package source, API, licence and maintenance | §6.1; Apache-2.0, 1.0.0, no runtime deps, optional CanvasKit not installed, NOTICE gap, dormant usage | **Verified**; maintenance future **Unverified** |
| Current build and test baseline | §2.1: build exit 0, UI 674/674, adapters 81/81, `cargo check` exit 0, legal check exit 0 | **Verified** |
| Coding Mode and Study Mode preserved | No application source or UI files changed in the read-only checkpoint. Stage 5A changes are limited to installer packaging, generated installer legal HTML, docs and helper scripts. | **Verified** (scope of changes inspected via `git status`/diff) |

**Independently verified in this pass:** all values in §2 and §4–§7 above, including the current
CSP/capabilities, current WebView2 version, current Liquid Glass package metadata/grep, current
tests and baseline HEAD. **Relied on previous records without re-running:** the earlier
2026-12-11 audit's detailed line-by-line Liquid Glass source review and 2026-12-16 design-doc
audit; those are consistent with the package version and files inspected here but are not
re-presented as fresh manual visual checks. **Not verified:** packaged app screenshots in
Light/Dark/Pure dark/Custom/Refreshed, macOS/Linux rendering, any mobile runtime, and Developer
Mode frame timings.

---

## 8. Prioritized recommendations for Appearance-2

### P0 — decisions and blockers

1. **Add design-system governance to `NEELIMA_ROADMAP.md`.** Record DS-0/Appearance-1 status,
   the authority split (roadmap = plan/acceptance; `DESIGN.md` = visual truth), and the mapping
   Verde ↔ `material_you`. Do not invent a roadmap acceptance that did not happen.
2. **Keep Liquid and Expressive as proposals.** Require explicit approval before adding ids or
   exposing any new appearance. Keep `expressive_you`, `material_ui`, `liquid_glass` withdrawn;
   do not reuse their ids.
3. **Close legal and installer approvals.** The installer links to draft legal documents only.
   Legal review must approve the documents before they are published as in force. Do not add a
   visual-only acceptance checkbox; design legal acceptance separately if required.
4. **Do not pursue the optical/CanvasKit path in Appearance-2.** It requires a CSP relaxation
   and a backdrop capture path that does not exist. Close the Liquid Glass NOTICE gap before
   any build ships an active glass element.

### P1 — architecture (before any new appearance implementation)

5. **Consolidate tokens with tests first.** Decide whether `--ds-*` or `--v-*` is the semantic
   layer; reconcile control radius (8 vs 12 px) and body/title sizes; add token, contrast and
   surface contract tests to `ui/tests/`. Preserve visual output in the migration.
6. **Generalise accessibility fallbacks.** Add `prefers-contrast: more` handling across active
   surfaces; verify reduced-transparency coverage outside `liquid_glass`; keep forced-colors
   and reduced-motion guards.
7. **Unify interaction states.** Make focus colour palette-aware (`--v-accent`), remove the
   `#14a866` duplicate, normalise press/disabled values, and keep the motion layer as the single
   press contract.
8. **Fill component spec gaps** (`SplitPane`, titlebar window controls, mobile Study components,
   toast live regions, Panel levels) in `COMPONENT_GUIDELINES.md`; do not add a second component
   system.
9. **Keep mobile explicit:** either initialise and manually verify Android/iOS targets in a
   separate checkpoint, or label appearance as desktop-only. CSS and icon folders are not
   target verification.

### P2 — cleanup and measurement

10. **Brand assets separately:** decide the blue app icon vs emerald brand tile as its own
    reviewed change; handle unused Plus Jakarta Sans and the rich-image emoji in separate
    scoped work.
11. **Update stale records:** design README baseline (done with the Stage 5A docs sync), old
    audit note, and any remaining `checkpoint/3s4b-closure` references in design docs.
12. **Measure before/after:** use Developer Mode frame sampling at 1280×800 and 900×560 before
    any translucent/motion change; record actual numbers, not assumptions.
13. **Stage 5B remains a separate review.** Inspect the built Stage 5A installer and verify it
    on Windows 11 first. Only then decide whether to fork the NSIS pages for Stage 5B.

### Recommended next checkpoint

**Review this reconciliation and the Stage 5A installer result, then run a Windows 11 manual
installer verification (fresh install, upgrade over an existing installation, shortcut
creation/removal, launch, uninstall with and without “Delete the application data”).** After
that, approve a documentation/governance update and an Appearance-2 contract plan; do not begin
Appearance-2, Stage 5B or any new theme id until explicitly approved.

---

## 9. Stage 5A installer verification addendum (separately authorized)

After the read-only baseline above, the owner authorized Windows installer Stage 5A. Result:

- Follow-up on 2026-12-17: added the normative `docs/design-system/INSTALLER_GUIDELINES.md`;
  completed the dark Verde MUI2 palette pass (dark header, dark custom options page, Welcome
  **Continue** primary button, accent legal links) and rebuilt. Final
  `npx --prefix ui tauri build --bundles nsis` exit 0 (release compile 11m 03s); output
  `target/release/bundle/nsis/Neelima_0.8.5_x64-setup.exe` (5,390,383 bytes, SHA-256
  `9772cdc2681dd55a71e18a07cc419aec81cf4711daca19f6183f65366d3445b7`).
- The package contains the matching `sidebar.bmp` and dark `header.bmp`, the generated draft
  legal HTML pages, the emerald installer icon and the x64 0.8.5 `neelima.exe` payload (with
  x86 NSIS stubs, expected for Tauri NSIS).
- A separate Study Mode header drag-region fix (`ui/src/verde.css`, guard test
  `ui/tests/mode-header-css.test.js`) is recorded in `NEELIMA_WORK_DONE_LOG.md`; it is outside
  installer scope.
- The local build is unsigned; the existing release workflow signs in CI.
- **Unverified:** interactive install, upgrade, UAC, shortcut creation, WebView2 bootstrap,
  uninstall and data handling, DPI/high-contrast behaviour, and native Windows 11 acceptance.
  Legal drafts remain pending review. Fully custom Stage 5B pages and Appearance-2 were not
  started.

Full record: `docs/design-system/INSTALLER_DESIGN.md` Stage 5A.
