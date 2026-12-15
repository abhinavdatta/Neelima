# Neelima — Appearance-1 Completion Audit

**Date:** 2026-12-11
**Scope:** Appearance-1 only. Read-only inspection of the live working tree.
**Status:** Complete. Appearance-2 not started.

This audit records what the repository actually contains today. It does not
propose code changes and does not modify any source file. The only file written
by this pass is this report.

---

## 1. Method and preservation

Every finding below was read from the live checkout, not from an archive. The
ZIP files in the repository root (`neelima-source-*.zip`) were not opened.

Commands used were read-only inspection (`git status`, `git diff`, `git ls-files`,
`grep`, `sed`, `cat`, `ls`) plus the baseline checks the brief asks for
(`tsc --noEmit`, `vite build`, the UI and extension test suites, `cargo check`).
The build wrote only `ui/dist/`, which is ignored build output.

No file was staged, committed, pushed, reset, cleaned, stashed or reverted. No
branch was switched. No dependency was installed. No theme was changed. No asset
was generated.

---

## 2. Repository state

| Item | Value |
|---|---|
| Branch | `checkpoint/3s4b-closure` |
| HEAD | `f9e173e5c6edcb65546888a18579ba39e70f2ea8` |
| HEAD subject | Merge remote main into the 0.6.20 line |
| HEAD date | 2026-12-03 20:14:48 +0530 |
| Upstream | none configured |
| Staged | none |
| Unstaged | 41 files, +2240 / −239 |
| Untracked | 52 files in 38 entries |
| Ignored | 78,911 files (dominated by `node_modules/`, `target/`, `src-tauri/target/`) |
| Declared version | 0.6.8 in `Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `ui/package.json`, `ui/package-lock.json`, `Cargo.lock` |

The uncommitted work is substantial and is the current appearance/editor line:
Developer Mode (`ui/src/developer/`), the motion system (`ui/src/motion/`),
the activity rail and project search, editor settings, navigation auto-hide,
plus the new UI primitives (`Dialog`, `Menu`, `Popover`, `SegmentedControl`,
`SelectionIndicator`). All of it is untracked or unstaged; nothing is committed.

**Preservation note:** the working tree is the only copy of this work. It must
not be reset, cleaned or stashed before it is committed.

---

## 3. Platform capability matrix

Verified from build configuration, runtime code and the local toolchain. Nothing
in this table was inferred from viewport width or CSS breakpoints.

| Capability | Windows desktop | macOS desktop | Linux desktop | Android | iOS |
|---|---|---|---|---|---|
| Build target in repo | **Yes** (`nsis`) | **Yes** (`dmg` in CI) | **Yes** (`deb`, `AppImage`, Flatpak in CI) | **No** | **No** |
| Tauri project scaffold | n/a | n/a | n/a | **Absent** (`src-tauri/gen/android` missing) | **Absent** (`src-tauri/gen/apple` missing) |
| WebView engine | WebView2 (Chromium) | WKWebView (WebKit) | WebKitGTK | Android System WebView (Chromium) | WKWebView |
| `backdrop-filter` | Yes | Yes | Yes | Yes | Yes |
| SVG-filter lensing (`backdrop-filter: url(#…)`) | **Yes** | No | No | Yes (Chromium) | No |
| `prefers-reduced-transparency` | Yes (Chromium 118+) | Yes | Depends on WebKitGTK version | Yes | Yes |
| `prefers-contrast` | Yes | Yes | Yes | Yes | Yes |
| `color-mix()` | Yes | Yes | Yes | Yes | Yes |
| `@container` queries | Yes | Yes | Yes | Yes | Yes |
| Window chrome drawn by app | Yes | Yes | Yes | No (by design) | No (by design) |
| Navigation auto-hide | Yes (edge reveal + pin) | No (always visible) | No | No | No |
| Verified in this audit | Partly — build + tests only, no packaged run | **No** | **No** | **No** | **No** |

Local runtime measured: **WebView2 158.0.4370.61**. That is recent enough for
every CSS feature the appearance layer uses.

### 3.1 Mobile target verification

The crate is *mobile-entry-point ready* but no mobile project exists:

- `src-tauri/src/lib.rs:50` carries `#[cfg_attr(mobile, tauri::mobile_entry_point)]`.
- `src-tauri/src/lib.rs:325` guards desktop-only state with `#[cfg(not(mobile))]`.
- `src-tauri/Cargo.toml` target-scopes `sysinfo`, `image` and `url` to
  `windows|linux|macos`, with a comment stating this is to keep Android/iOS
  builds from resolving the monitor crate.
- `src-tauri/gen/` contains **only** `schemas/` (`acl-manifests.json`,
  `capabilities.json`, `desktop-schema.json`, `windows-schema.json`). There is no
  `gen/android` and no `gen/apple`.
- `src-tauri/tauri.conf.json` declares `bundle.targets: ["nsis"]` and no mobile
  section.
- `.github/workflows/release.yml` builds Windows, macOS and Linux only. There is
  no Android or iOS job.

Toolchain availability on this machine:

| Requirement | State |
|---|---|
| Tauri CLI | 2.12.3 (`tauri android init/dev/build/run` available) |
| Rust targets installed | `x86_64-pc-windows-msvc` **only** |
| Java | 17.0.12 LTS |
| Android SDK | present at `%LOCALAPPDATA%\Android\Sdk` (build-tools, cmake, cmdline-tools, emulator, extras) |
| Android NDK | 27.1.12297006 present |
| Android platforms | android-34, android-36, android-36.1 |
| `ANDROID_HOME` / `ANDROID_SDK_ROOT` / `NDK_HOME` | **unset** |
| iOS toolchain | unavailable (Windows host, no Xcode) |

**Conclusion:** Android is *provisionable* — SDK, NDK, Java and CLI are present —
but it is not initialised: no `gen/android`, no Android Rust targets, no NDK
environment variables. iOS cannot be built or verified on this host at all.
Any appearance work that claims mobile support is currently unverified.

---

## 4. Dependency and licensing assessment — `@shayxo.dev/liquidglass`

| Property | Value |
|---|---|
| Version | 1.0.0 (declared `^1.0.0`) |
| Licence | Apache-2.0 |
| Repository | `github.com/shayann07/liquidglass` (`ports/npm`) |
| Homepage | `liquidglass.shayxo.dev/web-component/` |
| Runtime deps | none |
| Peer dep | `canvaskit-wasm@0.42.0`, **optional**, **not installed** |
| Source size | 1,628 lines across 9 `.mjs`/`.mts` files |
| Integrity | pinned in `ui/package-lock.json` (`sha512-nB6efcGp…`) |

### 4.1 Source review

- No `eval`, no `new Function`, no `fetch`, no `XMLHttpRequest`, no WebSocket,
  no `localStorage`, no external URLs in the runtime.
- `innerHTML` appears twice (`element.mjs:93`, `:315`) and both write the
  element's **own** shadow-root `<style>` and SVG `<filter>` markup from
  internal constants. No user or page input reaches those strings.
- The element attaches an **open** shadow root, keeps slotted children as normal
  DOM above the glass, and sets `pointer-events: none` on the material layer.
- It observes `prefers-color-scheme`, `prefers-reduced-motion`,
  `prefers-contrast` and `prefers-reduced-transparency` via `matchMedia`, and
  disconnects its `ResizeObserver`, listeners and rAF on `disconnectedCallback`.

### 4.2 Engines and API

| Engine | What it does | Requirement |
|---|---|---|
| `engine="html"` (default) | `backdrop-filter: url(#svgFilter)` with an SVG displacement map in Chromium; frosted blur + tint elsewhere | Chromium for lensing |
| `engine="canvas"` | Production shaders through CanvasKit over a caller-supplied `source` | `canvaskit-wasm` peer **and** a controlled backdrop source |

`detectLensing()` requires both `CSS.supports("backdrop-filter", "url(#a)")`
**and** Chromium `userAgentData.brands`. A browser that hides its brands gets the
frosted path — a safe failure.

`selectEngine()` returns an explicit `renderState` with `optics` of
`shader | lens | frost | flat` and a `reason` (`canvas-no-source`,
`canvas-unavailable`, `canvas-variant`). This is a usable fallback contract.

### 4.3 How the app uses it today

- `ui/src/liquidGlass.ts` lazily imports `@shayxo.dev/liquidglass/element` and
  calls `define()` only when `data-style="liquid_glass"` (`App.tsx:151`).
- `ui/src/components/LiquidGlassLayer.tsx` renders one decorative element with
  `engine="html" variant="clear" shape="rect" radius="18" lensing="auto"`,
  `aria-hidden="true"`, `tabindex="-1"`.
- It is mounted in exactly three places: `Sidebar.tsx:339`, `TitleBar.tsx:24`,
  `StatusBar.tsx:31`.
- `themeStyles.css` hides it (`display: none`) unless
  `:root[data-style="liquid_glass"]`, and again for `data-glass-material="reduced"`
  and `"opaque"`, for `prefers-reduced-transparency`, and when
  `backdrop-filter` is unsupported.
- Because `liquid_glass` is currently in `UNAVAILABLE_THEME_STYLES`, **none of
  this renders in a shipped build today.** It is dormant code.

### 4.4 Maintenance and supply-chain risk

- Version 1.0.0 is the package's first release, published under a personal
  namespace (`@shayxo.dev`) with a single named copyright holder.
- No runtime dependencies is a strong point; the optional CanvasKit peer is not
  installed, so the shader path is inert.
- The package is not abandoned-looking (recent, documented, tested upstream), but
  it is a single-maintainer dependency. Treat it as a bounded enhancement, not a
  foundation: the CSS fallback must remain the readable default.

### 4.5 Licensing gap (actionable)

Apache-2.0 §4(d) requires the package's **NOTICE** file to travel with a
distribution that includes the work. The package ships a NOTICE that credits
`chrisbanes/haze` (Apache-2.0), `Kyant0/AndroidLiquidGlass` (Apache-2.0),
`QWEA0/Liquid-Glass-Android` (MIT) and `iyinchao/liquid-glass-studio` (MIT), and
states it is not affiliated with Apple.

Current state:

- `ui/src/legal/licenses.generated.ts:8159` correctly lists
  `@shayxo.dev/liquidglass` 1.0.0 as Apache-2.0 with its repository.
- `src-tauri/licenses/THIRD-PARTY-NOTICES.md` does **not** mention liquidglass,
  haze, AndroidLiquidGlass, Liquid-Glass-Android or liquid-glass-studio, and its
  own scope note says it covers fonts, MPL-2.0 crates, Unicode-3.0 crates and the
  Material Icons glyph only.

So the licence *identifier* is inventoried but the **NOTICE text is not
reproduced** anywhere the user can read it. That must be closed before any build
that actually ships the element. Apache-2.0 is compatible with the app's MIT
licence; the obligation is attribution, not copyleft.

---

## 5. Existing theme and component map

### 5.1 Theme identifiers (persisted)

| Layer | Values | Where |
|---|---|---|
| `theme` (mode) | `light`, `dark`, `pure_dark`, `system`, `custom` | `ui/src/types.ts`, `settings.rs` |
| `theme_style` (design language) | `material_you`, `expressive_you`, `material_ui`, `liquid_glass` | `ui/src/themeStyle.ts` |
| `palette` | `cosmic`, `refreshed` | `ui/src/types.ts` |
| `combination` | 17 curated Refreshed combinations + `custom` | `ui/src/refreshedPalette.ts` |
| `glow` | `off`, `subtle`, `enhanced` | `ui/src/types.ts` |
| `glass_material` | `standard`, `reduced`, `opaque` | `ui/src/types.ts`, `settings.rs` |
| Legacy presets | 16 named palettes (`emerald` … `violet`) applied through the `custom` theme path | `ui/src/themePresets.ts` |

**Frozen-theme contract, verified in code:** `UNAVAILABLE_THEME_STYLES` in
`ui/src/themeStyle.ts` lists `expressive_you`, `material_ui` and `liquid_glass`.
`THEME_STYLE_OPTIONS` filters them out, so Settings offers **only**
`material_you` ("Original Neelima UI"). `normalizeThemeStyle()` resolves any
saved-but-withdrawn id to `material_you`, and `storedThemeStyleIsUnavailable()`
lets Settings explain the substitution. Re-enabling a style is a one-line change
to that array — by design.

### 5.2 CSS token layers (three, overlapping)

| Layer | Prefix | Defined in | Purpose |
|---|---|---|---|
| Primitive palette | `--v-*` | `ui/src/verde.css:7` (light) and its dark block | Raw colours, radii, shadows, focus metrics (`--v-focus-width`, `--v-focus-offset`, `--v-target-min: 28px`) |
| Semantic design system | `--ds-*` | `ui/src/themeStyles.css:8` per `data-style` | `color`, `typography`, `spacing`, `radius`, `elevation`, `surface`, `blur`, `transparency`, `focus`, `interaction` families |
| Legacy custom theme | `--theme-*` | `ui/src/theme.ts` (8 tokens) | User/preset palettes written inline by `App.tsx` |
| Motion | `--motion-*` | `ui/src/motion/motion.css:7` | Durations, easings, press scale |
| Glass internals | `--lg-*`, `--liquid-glass-saturation` | element + `themeStyles.css` | Press-glow origin and saturation |

`DESIGN_TOKEN_FAMILIES` in `themeStyle.ts` documents the `--ds-*` contract, but
only `material_you` populates the full set; `material_ui` and `liquid_glass`
populate a subset and then override `--v-*` wholesale.

### 5.3 Runtime application pipeline

`App.tsx` (the settings effect, ~line 134) is the single place appearance is
applied. It sets, on `document.documentElement`:

`data-theme`, `data-theme-variant` (`pure-dark`), `data-style`, `data-palette`,
`data-combination`, `data-glow`, `data-glass-material`, `style.colorScheme`.

It then **clears** every `--theme-*`, `--refreshed-*`, `--glow-*` and
wallpaper token, and writes the active palette back as **inline** custom
properties. Consequences that matter for Appearance-2:

1. Inline styles beat any stylesheet rule, so a new renderer cannot override
   palette values from CSS.
2. Glow is derived at runtime from `getComputedStyle(root).getPropertyValue("--v-accent")`,
   so it depends on the style switch having already landed.
3. `pure_dark` and `custom` both resolve to the dark derivation for palettes.
4. A Rust `initialization_script` (`theme_bootstrap_script`, `lib.rs:498`) seeds
   `data-theme` before first paint and records `__NEELIMA_THEME_SEED__`; the UI
   must not repaint a different theme on boot.

### 5.4 Component architecture

- Preact 10.25, no router. Navigation is `store.view` (`chat`, `project`, …)
  plus `modeSession` for Coding/Study/selection.
- 44 components in `ui/src/components/`, 20 primitives exported from
  `ui/src/components/ui/index.ts` (`Button`, `IconButton`, `Panel`,
  `EmptyState`, `Loading`, `StatusChip`, `Tabs`/`MotionTabs`/`TabPanels`,
  `SegmentedControl`, `Popover`, `Dialog`, `Menu`, `SelectionIndicator`,
  `SplitPane`, `ConfirmDialog`).
- CSS is imported once in `App.tsx:61-67` in a fixed order: `fonts`, `styles`,
  `verde`, `refreshed`, `workspace`, `themeStyles`, `motion/motion`. Later files
  win ties, so `themeStyles.css` and `motion.css` are the override layers.
- 10,406 lines of CSS in `ui/src/*.css` (`verde.css` 4,353; `workspace.css`
  2,097; `styles.css` ~2,096; `themeStyles.css` 1,468; `motion.css` 536;
  `refreshed.css` 258) plus `developer.css`, `motion-lab.css`, `splash.css`,
  `fonts.css`. The production build emits a **350 KB** minified `main-*.css`.

### 5.5 Motion utilities

| Module | Contract |
|---|---|
| `motionConfig.ts` | Durations 100/160/240/360 ms; 5 easings; 4 presets (`instant`, `snappy`, `smooth`, `expressive`); `PRESS_SCALE = 0.97`; distance budgets 3/5/8 px |
| `motionPresets.ts` | Presets → CSS variables (`MOTION_ROOT_VARIABLES`, `presetVariables`, `tuningVariables`) |
| `motionUtils.ts` | `animateElement`, `enterElement`, `exitElement`, `measureIndicator`, `prefersReducedMotion`, `reducedMotionEnabled`, `nextFrame`, `focusableWithin` |
| `useMotion.ts` | `useMotion`, `usePresence`, `useReducedMotion`, `useSelectionIndicator` |
| `spring.ts` | Bounded damped-spring sampler (6–120 samples, 60–2000 ms) |
| `audit.ts` | `auditInteractiveElements` / `summarizeAudit` — the Developer Mode control audit |
| `motion.css` | Timing tokens, one universal button/menuitem/tab/radio interaction contract, moving indicator, popover/dialog surfaces, and a `prefers-reduced-motion` block that zeroes all four durations |

Six modules import the motion system. The system is centralised and testable —
this is the strongest part of the current foundation.

---

## 6. CSP, WebView capabilities and GPU

### 6.1 Content Security Policy (`src-tauri/tauri.conf.json`)

```
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self' data:;
connect-src 'self' ipc: http://ipc.localhost
```

`assetProtocol` is disabled with an empty scope. `app.capabilities` is empty in
the config; the three capability files in `src-tauri/capabilities/` are the real
grants.

**Consequences for an optical renderer:**

- `script-src 'self'` **blocks WebAssembly compilation**. CanvasKit cannot
  instantiate without adding `'wasm-unsafe-eval'` (and, for a worker-based path,
  `worker-src blob:`). That is a security-boundary change and needs its own
  review, not a side effect of a visual feature.
- `img-src` allows `data:` and `blob:`, which is what the SVG `feImage`
  displacement map needs (`canvas.toDataURL()`), but this has never been
  exercised in a shipped build because the style is withdrawn. It must be
  verified, not assumed.
- `style-src 'unsafe-inline'` is already required by the inline token writes in
  `App.tsx`; a renderer that injects `<style>` would not add a new allowance.

### 6.2 Capabilities

| File | Webview | Grants |
|---|---|---|
| `ui.json` | `ui` | `core:event:default`, `allow-startup-status`, window drag/minimize/maximize/is-maximized/close, `allow-app-commands` |
| `provider.json` | `provider` | `allow-lb-bridge` only, remote `https://*/*` |
| `splash.json` | `splash` | `core:event:default`, `core:window:allow-close`, `allow-startup-status` |

No `fs` or `shell` plugin exists in the app at all.

### 6.3 Window and webview topology (critical constraint)

`lib.rs` builds a **bare window** with `decorations(false)`, 1280×800, minimum
900×560, `visible(false)`, and then adds **child webviews**:

- `ui` — `WebviewUrl::App("index.html")` with the theme bootstrap script.
- `provider` — created later by `webprov.rs`, positioned over the provider pane,
  with its own `data_directory` per profile and
  `additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows")`.

Two consequences that bound any "optical" design:

1. **The window is not transparent.** There is no `transparent(true)` and no
   `background_color` override, so glass can only sample pixels the `ui` webview
   itself painted — never the desktop wallpaper or anything behind the window.
2. **Provider panes are separate native webviews, not DOM.** `backdrop-filter`
   cannot sample them. Glass over a provider pane is impossible without a
   capture path that does not exist.

### 6.4 GPU

- No `--disable-gpu` and no software-rendering flag anywhere in the Rust sources.
- WebView2 therefore composites on the GPU by default, with a software fallback
  when the driver is blocklisted.
- The provider webviews explicitly disable background throttling, so more than
  one webview can be compositing at once.

---

## 7. Baseline test and build results

Run on 2026-12-11 against the live working tree.

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` (in `ui/`) | **Pass**, exit 0 |
| Production build | `npm --prefix ui run build` | **Pass**, exit 0, built in 12.79 s |
| UI suite | `npm run test:ui` | **615 / 616 pass**, 1 fail (43.3 s) |
| Extension suite | `npm run test:extension` | **21 / 21 pass** on re-run; first run failed 1 |
| Rust | `cargo check -p neelima --lib` | **Pass**, exit 0, 48.48 s |

Build output of note: `main-*.js` 448 KB (137 KB gzip), `main-*.css` 350 KB,
`xterm` 290 KB, `pdf` 495 KB, `LegalPane` 243 KB, and a lazy
`canvas-engine-*.js` 137 KB (the liquidglass CanvasKit path, already chunked).

### 7.1 The two failures, diagnosed

1. `ui/tests/editorContext-composer-jsdom.test.js:691` —
   *"chips and checkboxes stay independent; continuation carries both"* failed
   with `checkbox row for Alpha exists`. The test file and `Composer.tsx` are
   both **unmodified** in the working tree. Run alone, the file passes
   **25 / 25**. This is cross-file interference in the full suite (the test
   bundles the real `Composer` into a shared `.tmp/cp9-editor-context-composer`
   output), not a regression from appearance work.
2. `browser-extension/tests/scan-scheduler.test.js:59` failed once with
   `actual: 0, expected: 30`; two subsequent runs passed 21 / 21. Timing-sensitive
   scheduler test, flaky under load.

Neither failure touches theming, tokens or rendering.

### 7.2 Test coverage gap

This tree has **77** test files. It does **not** contain
`design-tokens.test.js`, `contrast-contract.test.js`, `surface-contract.test.js`
or `motion-contract.test.js` — those names appeared in an earlier branch state
and are absent here. The `--ds-*` token contract and the contrast rules are
therefore **not guarded by any automated test** in the current checkout, even
though `refreshedPalette.ts` exports `contrastRatio()` and `ensureContrast()`.

---

## 8. Conflicts between the current implementation and the proposed architecture

The brief describes an "Adaptive Appearance" rebuild with an optional optical
renderer. No written Appearance-2 specification exists in the repository; the
nearest artefacts are
`docs/handouts/NEELIMA_LIQUID_GLASS_HANDOVER_2026-12-02.md` and the prompt
itself. Conflicts are assessed against those.

| # | Conflict | Evidence | Severity |
|---|---|---|---|
| 1 | The style picker is frozen to one style | `UNAVAILABLE_THEME_STYLES` in `themeStyle.ts`; `THEME_STYLE_OPTIONS` filters three of four | Blocking for any multi-style appearance work |
| 2 | CSP forbids WebAssembly | `script-src 'self'` in `tauri.conf.json` | Blocking for CanvasKit/WebGL2 optical path |
| 3 | No controlled backdrop source exists | Window is not transparent; provider panes are separate webviews (`lib.rs`, `webprov.rs`) | Blocking for "refract the page behind" beyond the ui webview's own paint |
| 4 | Lensing is Chromium-only | `detectLensing()` requires `userAgentData.brands` | Scope limit: Windows only; macOS/Linux get frost |
| 5 | Three overlapping token layers | `--v-*`, `--ds-*`, `--theme-*`; `App.tsx` writes inline vars | High — a new layer would be a fourth |
| 6 | `liquid_glass` overrides the whole `--v-*` palette | `themeStyles.css` ~line 110-120 | High — breaks palette × style orthogonality |
| 7 | Glow depends on computed `--v-accent` at runtime | `App.tsx` settings effect | Medium — ordering hazard on style switch |
| 8 | Glass is applied to chrome only, content is opaque | `themeStyles.css` glass selectors; handover §"Session implementation" | Consistent with the spec — preserve, do not regress |
| 9 | `prefers-reduced-transparency` handled only for `liquid_glass` | `themeStyles.css:1243` | Medium — must generalise |
| 10 | No `prefers-contrast` handling in app CSS | zero matches in `ui/src/**/*.css` | Medium — accessibility gap |
| 11 | No mobile targets | `src-tauri/gen/` has only `schemas/` | Blocking for any mobile appearance claim |
| 12 | Token/contrast contracts untested in this tree | missing test files (§7.2) | Medium — regressions would be silent |

---

## 9. Performance risks

1. **`backdrop-filter` over large chrome surfaces.** Three full-width/height
   elements (sidebar, title bar, status bar) each create a composited layer that
   must re-sample the backdrop. On integrated GPUs and on the WebView2 software
   path this is the dominant cost, and it scales with window size.
2. **Per-resize PNG encode.** The HTML engine regenerates its displacement map
   with `canvas.toDataURL("image/png")` and rebuilds the SVG filter markup on
   size change. Dragging a window edge therefore encodes a PNG per resize frame,
   per element.
3. **Padded filter region.** `PAD = 32` CSS px expands the sampled area beyond
   the element on every side, so the backdrop read is larger than the surface.
4. **Three observers.** Each element owns a `ResizeObserver`, a window `resize`
   listener and a rAF-scheduled render.
5. **CSS weight.** 350 KB of minified CSS is parsed on every boot before first
   paint; a fourth token layer or more scoped selectors grows that.
6. **Canvas path cost if enabled.** The CanvasKit chunk is already 137 KB; the
   wasm runtime is roughly an order of magnitude larger, plus a WebGL2 context
   and a texture upload per frame.
7. **Concurrent webviews.** Provider webviews run with background throttling
   disabled, so compositing work can overlap with the main UI.
8. **Motion.** rAF-driven indicator measurement is bounded and cheap; the spring
   sampler is capped at 120 samples. Low risk.

**Measurement requirement:** any appearance change must be measured with
Developer Mode's frame sampling before and after, on the same window size. No
speedup or regression claim should be made without it.

---

## 10. Accessibility requirements

| Requirement | Current state | Action for Appearance-2 |
|---|---|---|
| Text contrast ≥ 4.5:1 | `--v-faint` is documented as clearing 4.5:1 on white/surface/rail; `ensureContrast()` and `contrastRatio()` exist in `refreshedPalette.ts` | Keep; add the missing automated contrast test |
| Visible focus | Global `#app *:focus-visible` rule (`verde.css:248`), `--v-focus-width: 2px`, `--v-focus-offset: 2px` | Preserve through any new surface |
| Focus containment | `ui/src/focusTrap.ts` used by dialogs | Preserve |
| Reduced motion | `motion.css:490` zeroes all durations; element respects the media query | Preserve; JS renderer must check `prefersReducedMotion()` |
| Reduced transparency | Only `liquid_glass` responds (`themeStyles.css:1243`) | Generalise to every translucent surface |
| Increased contrast | **Not handled** | Add `prefers-contrast: more` rules that drop translucency and raise borders |
| Target size | `--v-target-min: 28px` | Preserve |
| Semantic controls | Glass layers are `aria-hidden`; controls stay real DOM | Preserve — never move interaction into a canvas |
| Keyboard reachability | Activity rail, tabs and menus are buttons with labels | Preserve |

---

## 11. Fallback strategies already present (reuse, do not reinvent)

1. `data-glass-material="opaque"` — removes blur and transparency, solid fills.
2. `data-glass-material="reduced"` — hides the element, keeps a light blur.
3. `@media (prefers-reduced-transparency: reduce)` — solid fills, no blur.
4. `@supports not (backdrop-filter: …)` — solid fills.
5. `liquid-glass:not(:defined)` — tinted surface with a CSS blur while the
   element loads, or if it never loads.
6. `engine="html"` frost path on non-Chromium webviews.
7. `selectEngine()` reasons (`canvas-no-source`, `canvas-unavailable`,
   `canvas-variant`) — the canvas path degrades to HTML by itself.
8. `prefers-reduced-motion` — motion tokens collapse to 0.01 ms.

This ladder is the reason the dormant glass code is safe. Appearance-2 should
extend it rather than add a parallel one.

---

## 12. Outstanding risks and implementation dependencies

| Risk / dependency | Impact | Owner decision needed |
|---|---|---|
| Uncommitted work is the only copy | A reset or clean would destroy Developer Mode, motion, rail and editor work | Commit before Appearance-2 |
| No mobile targets | Mobile appearance cannot be built or verified | Decide whether Appearance-2 is desktop-only |
| macOS/Linux unverified | Frost path, WebKitGTK performance and `prefers-reduced-transparency` support unknown | Needs hardware or CI evidence |
| CSP change for wasm | Security boundary | Separate review if the optical path is pursued |
| liquidglass NOTICE not reproduced | Apache-2.0 §4(d) obligation | Add to `THIRD-PARTY-NOTICES.md` before shipping the element |
| Single-maintainer dependency | Supply chain | Keep CSS as the default; pin the version |
| Flaky tests | Baseline noise | Fix separately; do not treat as appearance regressions |
| Missing token/contrast tests | Silent regressions | Add before changing tokens |
| Frozen style picker | Any multi-style work is blocked | Explicit decision to unfreeze |

---

## 13. Recommendation for Appearance-2

**Recommendation: do not build the optical renderer in Appearance-2.** Build the
appearance *contract* first, and treat optics as a later, separately authorised
phase.

Rationale, in order of weight:

1. The CSP blocks WebAssembly today, and the only backdrop the app can legally
   sample is its own `ui` webview. A "true" optical renderer would need both a
   policy change and a capture path that does not exist. That is a security and
   architecture decision, not a visual one.
2. The style picker is deliberately frozen to Original Neelima UI. Any
   multi-style appearance work begins by reversing an explicit product decision.
3. Three token layers already overlap, and the palette is written inline at
   runtime. Adding a fourth layer before consolidating would make the system
   harder to reason about, not more adaptive.
4. The existing fallback ladder is good. The cheapest real improvement is to
   make it universal (contrast, reduced transparency) rather than to add a
   renderer that needs its own fallbacks.

### Suggested Appearance-2 scope

1. **Consolidate tokens.** Make `--ds-*` the only semantic layer, with `--v-*`
   as primitives and `--theme-*` as a compatibility shim. No visual change
   intended; verify with screenshots at fixed sizes.
2. **Restore the contract tests.** Add the missing token, contrast and surface
   tests so the consolidation is provably behaviour-preserving.
3. **Generalise the fallbacks.** `prefers-contrast: more` and
   `prefers-reduced-transparency` for every translucent surface, not just
   `liquid_glass`.
4. **Unfreeze one style at a time, behind an explicit opt-in**, starting with
   `liquid_glass` in `standard` material only, with the opaque fallback as the
   default on non-Chromium webviews.
5. **Measure before and after** with Developer Mode frame sampling at 1280×800
   and at the 900×560 minimum, and record the numbers in the phase report.
6. **Close the NOTICE gap** before any build that ships the element.
7. **Decide the mobile story explicitly.** Either initialise Android
   (`tauri android init`, Android Rust targets, `ANDROID_HOME`/`NDK_HOME`) and
   verify on a device, or state that appearance is desktop-only.

### Explicitly out of scope until separately authorised

- CanvasKit / WebGL2 optical rendering.
- Any CSP relaxation.
- Any change to the frozen theme contract.
- Any mobile appearance claim.

---

## 14. Preservation statement

No source file was modified by this audit. No dependency was installed. No theme
was changed. No asset was generated. Nothing was staged, committed, pushed,
reset, cleaned, stashed or reverted, and no branch was switched. The 41 modified
and 52 untracked files listed in §2 are exactly as they were found, and the
archives in the repository root were not touched.

The only file written is this report.
