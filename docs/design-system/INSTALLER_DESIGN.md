# Neelima Windows Installer — Design and Technical Proposal

**Status:** PROPOSAL (Stages 1–4). No installer file, asset, configuration, template, hook or
build script has been changed. Implementation is Stage 5 and starts only after this proposal
is reviewed.
**Scope:** Windows NSIS installer produced by Tauri, currently shipped in v0.8.5.
**Related:** `installer-mockup.html` (visual proposal), `DESIGN.md` (tokens),
`ICONOGRAPHY_AND_ASSETS.md` (brand mark and icon audit).

---

## Stage 1 — Current-state audit (Verified)

### Build and bundle configuration

- App framework: Tauri 2 (`tauri` 2.12.4, `tauri-build` 2.7.3), no updater plugin
  (`src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`).
- `productName`: **Neelima**; `mainBinaryName`: **neelima**; `version`: **0.8.5**;
  `identifier`: **com.neelima.app**.
- `bundle.targets`: `["nsis"]`; `bundle.active`: true.
- `bundle.resources`: `["licenses/*"]`.
- `bundle.icon`: `icons/icon.ico`, `icons/icon.png`, `icons/32x32.png`,
  `icons/128x128.png` — the blue gradient "N" icon set (see below).
- `bundle.category`: `DeveloperTool`; `shortDescription`: "Local-first agentic coding app";
  `longDescription`: local-first provider/Ollama/LM Studio description, no telemetry.
- `bundle.windows.webviewInstallMode`: `{ "type": "downloadBootstrapper" }` (downloads the
  official WebView2 bootstrapper only when the runtime is missing).
- `bundle.windows.nsis`: only `{ "installMode": "perMachine", "languages": ["English"] }`.
  **No** custom `template`, `headerImage`, `sidebarImage`, `installerIcon`,
  `uninstallerIcon`, `uninstallerHeaderImage`, `installerHooks`, `licenseFile`,
  `displayLanguageSelector` or `startMenuFolder` is configured.
- `app.security`: CSP unchanged (`default-src 'self'; script-src 'self'; style-src 'self'
  'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'
  ipc: http://ipc.localhost`), `assetProtocol` disabled, `withGlobalTauri: false`,
  `capabilities: []` in config. This work must not touch any of it.
- Release workflow (`.github/workflows/release.yml`): Windows job
  (`windows-latest`) runs `npx --prefix ui tauri build --bundles nsis`; imports the PFX
  signing certificate (secret `WINDOWS_CERTIFICATE_PFX_BASE64` /
  `WINDOWS_CERTIFICATE_PASSWORD`); signs **both** `neelima.exe` and every `.exe` under
  `**/release/bundle/nsis/**` with `signtool sign /fd SHA256 /tr
  https://timestamp.digicert.com /td SHA256`, then verifies with `signtool verify /pa /all
  /v`; packages a portable exe zip and browser extension; uploads artifacts. The installer is
  signed **after** Tauri builds it, so custom NSIS branding does not break signing as long as
  the build still produces one NSIS `.exe` in the same bundle folder.
- No update check is performed by default: `update_check_opt_in: false` in
  `Settings::default()`; no Tauri updater; release distribution is via GitHub release
  artifacts/tags.

### Current user-visible installer

- Standard Tauri NSIS wizard (MUI2, classic Windows light wizard pages), English,
  per-machine install (Program Files, UAC elevation required), default Tauri welcome →
  install location → progress → finish flow, Start Menu shortcut and uninstaller from Tauri's
  default template.
- Installer, uninstaller, executable and shortcuts all show the **blue** app icon because
  no NSIS-specific icon is set and the app icon set is blue.
- No installer branding images, no hook scripts, no custom copy, no design tokens applied.

### Brand mismatch

- In-app brand mark: emerald rounded tile with white/ink "N" (`--v-accent-fill`,
  `--v-accent-ink`, Space Grotesk 700; `TitleBar.tsx`, `Sidebar.tsx`).
- App icon assets (`src-tauri/icons/icon-source.png`, `icon.ico`, `icon.png`, …): blue
  gradient rounded square with white "N". This is the icon that appears in Explorer,
  taskbar, shortcuts and the installer today. See `ICONOGRAPHY_AND_ASSETS.md` §2.

---

## Stage 2 — Design direction (Proposed)

### Goal

Make the Windows installer feel like the first screen of Neelima, not a generic wizard,
while keeping it a familiar, fast, accessible Windows installer. Branding must be visible
at a glance, install behaviour must stay identical, and no network, telemetry or new
runtime may be added.

### Visual language applied to the installer

Use the **Dark** Verde palette because Dark is the shipped default app theme
(`Settings::default()` → `Theme::Dark`) and it carries the emerald brand most directly.
Keep the native Windows title bar/caption ("Neelima Setup" / "Neelima Uninstall") for
familiarity, window controls and assistive technology.

| Role | Token | Value |
|---|---|---|
| Window/content canvas | `--v-canvas` | `#101613` |
| Surface (fields, cards, alerts) | `--v-surface` | `#161d19` |
| Secondary surface / hover | `--v-surface-2` | `#1c2420` |
| Sidebar | `--v-rail` | `#141a16` (with a very faint emerald wash from the aurora idea) |
| Hairline border | `--v-line` | `#26312b` |
| Strong border | `--v-line-2` | `#33413a` |
| Ink text | `--v-ink` | `#e9efe9` |
| Body text | `--v-ink-2` | `#d3ded6` |
| Muted text | `--v-muted` | `#98a79d` |
| Primary accent | `--v-accent` | `#22c07d` |
| Filled action / accent text | `--v-accent-fill` | `#22c07d`, ink `#06120c`, hover `#35d495` |
| Success | `--v-ok` | `#35d495` |
| Warning | `--v-warn` | `#e5a13d` |
| Danger | `--v-danger` | `#e08484` |

Type: Space Grotesk for the screen title and wordmark; Inter for body, labels and buttons;
JetBrains Mono for eyebrow labels, version/architecture metadata and step status.
No gradients except a faint emerald radial tint in the sidebar brand panel (matching the
Aurora principle). No glass, no illustrations, no marketing hero, no carousel.

### Window and layout

- Classic installer window content area around **500 × 360 px** (MUI2 standard footprint),
  resizable: no. Standard caption bar and standard closing behaviour.
- Custom pages (Stage 5B target): **164 px brand sidebar + 336 px content**, footer action
  bar 48–52 px tall, 20–24 px content padding, 1 px hairline dividers.
- Asset-only pages (Stage 5A): MUI2 native white inner pages with the branded `164 × 314`
  sidebar on Welcome/Finish and the branded `150 × 57` header on inner pages.

### Screen 1 — Welcome

- **Sidebar (164 × 314, dark):** emerald "N" tile (44 px, radius 12 px) top-left; wordmark
  "Neelima" below in Space Grotesk 600 17 px; near the bottom, mono meta
  `v0.8.5 · WINDOWS x64` in muted 9 px and a thin hairline. A faint emerald radial tint in
  the lower corner.
- **Content:** mono eyebrow `SETUP`; H1 "Install Neelima" (Space Grotesk 600, ~26 px,
  `-.03em`); one-paragraph description: "A local-first AI workspace for coding and study.
  Your files stay in your workspace."; three short facts with 14 px emerald check/dot
  markers: "Works with your AI provider account or local models", "No telemetry or
  background network calls", "Installs for all users on this PC".
- **Footer:** primary emerald button **Continue** right-aligned; classic Windows keyboard
  navigation preserved (Enter continues, Esc cancels with confirmation).

### Screen 2 — Install options

- **Content:** title "Where should Neelima be installed?"; install-location field
  (min-height 34 px, radius 8 px, surface `#161d19`, border `#33413a`, mono path text
  11 px) with a secondary **Browse…** button and a small text action "Restore default".
  Default: `C:\Program Files\Neelima` under the existing per-machine mode.
- Optional shortcuts as real checkboxes (16 px, radius 4 px, emerald check): "Create a
  Desktop shortcut" and "Create a Start Menu shortcut" — **only if** the implementation can
  map them cleanly to NSIS sections without duplicating or breaking existing Tauri
  behaviour; otherwise keep Tauri's current defaults and show them as read-only info.
- Info note (surface, hairline, radius 12 px, 12 px text, info icon): "Neelima installs
  for all users on this PC, so Windows will ask for administrator permission before copying
  files." and "Microsoft Edge WebView2 is required. Setup downloads it only if it is
  missing."
- **Footer:** secondary **Back**, primary **Install**; no pre-checked optional offers, no
  bundled software, no telemetry opt-in, no "recommended" third-party products.

### Screen 3 — Installing

- **Content:** title "Installing Neelima"; current activity line in 12 px muted text
  (e.g. "Copying application files…"); emerald progress bar on a `#1c2420` track, 6 px tall,
  radius 999 px; percentage + stage in mono 10 px on the right, e.g. `42% · FILES`.
- Step list below (12 px, 30 px rows, 16 px status glyph): **Preparing**, **Installing
  files**, **WebView2 runtime** (shown as "Not required" when already present, or with its
  real install progress), **Shortcuts and uninstall entry**, **Finishing**. Completed steps
  show an emerald check; the active step uses emerald text and a small dot; pending steps
  are muted. Only real NSIS sections/WebView2 install events may drive these steps; no
  simulated or timed progress.
- **Footer:** no Back/Next during install (Cancel stays available until the point of no
  return, matching native installer safety).
- **Implementation note:** true in-page progress and step state need a custom NSIS
  progress page (nsDialogs + `PBM_SETBARCOLOR`/marquee and a section callback) or a
  custom page driven by `.onInstSuccess`-style callbacks. Stage 5A keeps the standard
  native progress bar and page; Stage 5B supplies the branded screen.

### Screen 4 — Finish

- **Content:** emerald check emblem (32 px circle tint 16% emerald, check glyph `#22c07d`);
  H1 "Neelima is installed" (Space Grotesk 600, ~24 px); body "You can start Neelima from
  the Start Menu or the desktop shortcut."; secondary note: "Your workspaces and settings
  stay on this PC."
- Launch option: checkbox **Launch Neelima** — follow the native Tauri finish-page behaviour
  for its presence/default; if controlled, default checked is acceptable because it is the
  primary user intent and not a side-effect offer. **Finish** primary button.
- No "next steps", newsletter or promotional content.

### Screen 5 — Uninstaller

- Same sidebar/colour system; caption "Neelima Uninstall".
- **Confirm page:** title "Remove Neelima from this PC?"; body "This removes the Neelima
  application, its shortcuts and the uninstall entry. Your workspace files and settings are
  not deleted." — only after verifying the actual NSIS uninstaller data handling during
  Stage 5; if the stock Tauri uninstaller prompts about application data, keep that prompt
  and make the copy accurate.
- Destructive **Remove Neelima** control uses the danger treatment (danger text, 12% danger
  fill, 45% danger border), not emerald; **Keep Neelima** secondary.
- **Progress:** "Removing Neelima…" with the same progress/step language.
- **Complete:** "Neelima has been removed." with **Close**. Standard native uninstall
  confirmation remains; no silent removal from the uninstaller UI.

### Motion and accessibility

- Installer is a native Windows flow; no ambient animation. Only a short (≤160 ms)
  progress-bar value transition where the page implementation allows it. Under Windows
  "Show animations" off, progress updates are immediate.
- Keyboard: Tab order follows layout; Enter triggers the default primary action; Esc cancels
  (with confirmation during install where supported); all checkboxes/buttons have visible
  focus (2 px accent outline / native focus cue in high contrast).
- High contrast / forced colors: use system colours for text/controls when Windows
  high-contrast is active; the bitmap sidebar remains decorative with text neutral.
- Text contrast: all body/muted text meets AA on dark surfaces (muted `#98a79d` on
  `#101613` and `#161d19`; primary button ink `#06120c` on `#22c07d`).
- DPI: test at 100%, 150% and 200% scaling; bitmap assets exported for crisp 1× rendering
  at the MUI2 pixel sizes; do not upscale small bitmaps to cover larger layouts.

---

## Stage 3 — Technical approach (Proposed)

### What Tauri v2 NSIS supports natively

From the Tauri v2 Windows installer configuration (verified against Tauri docs; to be
re-verified against the installed `tauri` 2.12 tooling at implementation):

| Option | Capability | Use in this proposal |
|---|---|---|
| `nsis.template` | Custom NSIS `.nsi` Handlebars template replacing Tauri's default | Copy existing Tauri template for the pinned CLI version, then edit copy/branding pages carefully |
| `nsis.headerImage` | BMP, **150 × 57 px** (24-bit, no alpha) shown on inner pages | Branded header (Stage 5A/5B) |
| `nsis.sidebarImage` | BMP, **164 × 314 px** on Welcome/Finish | Dark brand sidebar |
| `nsis.installerIcon` / `nsis.uninstallerIcon` | `.ico` for installer/uninstaller | Emerald "N" icon |
| `nsis.uninstallerHeaderImage` | BMP 150 × 57 for uninstaller | Matching header |
| `nsis.installerHooks` | `.nsh` with `NSIS_HOOK_PREINSTALL`, `NSIS_HOOK_POSTINSTALL`, `NSIS_HOOK_PREUNINSTALL`, `NSIS_HOOK_POSTUNINSTALL` | Optional: step callbacks/shortcut handling only if template needs it; no network/telemetry |
| `nsis.installMode`, `languages`, `startMenuFolder`, `displayLanguageSelector`, `customLanguageFiles`, `licenseFile` | Install scope, language and page options | Keep `perMachine` and `English`; add others only if approved |
| `nsis.compression` | NSIS compression | Keep default; no size/behaviour change |
| `webviewInstallMode` | `downloadBootstrapper` / offline installer options | Keep `downloadBootstrapper` |

**Limits to state plainly:** NSIS is a native Win32 wizard, not a web view. Stock MUI2
inner pages (install location, progress, uninstall confirm/progress) have standard Windows
light chrome; they cannot be fully darkened or animated through branding images alone.
BMP assets have no alpha channel and fixed pixel dimensions. A fully branded dark installer
needs a custom `.nsi` template with custom `nsDialogs` pages (and optionally a custom
progress dialog) — more maintenance, and it must preserve every stock Tauri template
responsibility.

Tauri does **not** provide a built-in HTML/CSS installer. A fully custom HTML installer
would require a separate bootstrapper (e.g. a small Tauri app or WiX Burn bundle), which
adds a WebView2 dependency before installation, another signed executable, download size
and an elevation handoff; that is not recommended for this product.

### Options considered

| Option | Description | Pros | Cons / risks |
|---|---|---|---|
| **5A — Asset + template branding (Recommended first)** | Keep Tauri NSIS/MUI2 flow; add emerald icon, sidebar, header images, installer copy via a copied-and-minimally-edited Tauri template, hooks only if needed | Lowest risk; preserves install/upgrade/uninstall/WebView2/elevation logic and signing; small diff; ships quickly | Standard light inner pages; dark sidebar only on Welcome/Finish; limited progress-page styling |
| **5B — Custom NSIS pages (Target visual direction)** | Custom `.nsi` template using `nsDialogs` for Welcome, Options, branded Progress and Finish/Uninstaller, dark Verde surfaces, emerald bar (`PBM_SETBARCOLOR` / themed controls where supported), step checklist driven by real install callbacks | Matches `installer-mockup.html` across screens; still native NSIS, no new runtime or engine | Must fork/pin Tauri's template (re-merge on Tauri upgrades); more custom NSIS code; needs thorough testing on Windows 10/11 (UAC cancel, silent `/S`, WebView2 present/missing, upgrade, uninstall, high contrast, DPI); dark Win32 controls may not cooperate on every Windows build |
| **WiX/MSI** | Switch/add WiX bundling with custom Burn UI | Enterprise MSI deployment | Different tech and release pipeline; overkill for current per-machine NSIS delivery; custom Burn UI is also substantial work |
| **Separate HTML bootstrapper** | Custom Tauri app or Burn bundle with HTML UI that launches the NSIS installer silently | Total visual freedom | Extra executable/signing, WebView2 before install, larger download, elevation and security complexity, duplicate installer logic; rejected for now |

**Recommendation:** implement **5A** first (safe, visible brand improvement and icon fix),
then review and implement **5B** for full dark custom pages if the team accepts the
maintenance of pinning the NSIS template. `installer-mockup.html` is the visual target for
5B; 5A is the same palette applied to the assets that native MUI2 allows.

### Proposed configuration shape (not applied)

Illustrative only; paths and option names to be confirmed against the installed Tauri v2
schema. Paths inside `nsis.*` are resolved relative to `src-tauri/` (confirm).

```jsonc
// src-tauri/tauri.conf.json (excerpt — PROPOSAL ONLY)
"bundle": {
  "icon": [/* unchanged until app icon is separately approved */],
  "windows": {
    "webviewInstallMode": { "type": "downloadBootstrapper" },
    "nsis": {
      "installMode": "perMachine",
      "languages": ["English"],
      "installerIcon": "icons/installer.ico",
      "uninstallerIcon": "icons/installer.ico",
      "headerImage": "installer/header.bmp",
      "sidebarImage": "installer/sidebar.bmp",
      "uninstallerHeaderImage": "installer/header.bmp"
      // Stage 5B only:
      // "template": "installer/installer.nsi",
      // "installerHooks": "installer/hooks.nsh"
    }
  }
}
```

### Proposed new files (Stage 5, after review)

| File | Purpose |
|---|---|
| `src-tauri/icons/installer.ico` | Emerald "N" installer/uninstaller icon, multi-size (16, 24, 32, 48, 64, 128, 256) |
| `src-tauri/installer/sidebar.bmp` | 164 × 314, 24-bit BMP; dark brand panel for Welcome/Finish |
| `src-tauri/installer/header.bmp` | 150 × 57, 24-bit BMP; stage-5A light header with wordmark for inner pages |
| `src-tauri/installer/installer.nsi` | (5B only) pinned copy of the Tauri v2 NSIS template with branded pages |
| `src-tauri/installer/hooks.nsh` | (5B only, if needed) real step callbacks; no network, no telemetry, no data deletion |
| `docs/design-system/INSTALLER_DESIGN.md` | Updated with implemented values/screenshots after Stage 6 |

Do not modify `src-tauri/icons/icon.ico`/`icon.png`/`icon-source.png` (the blue app icon)
as part of installer work unless the separate app-icon decision is approved.

### Copy deck (proposed)

| Location | Copy |
|---|---|
| Welcome title | Install Neelima |
| Welcome body | A local-first AI workspace for coding and study. Your files stay in your workspace. |
| Welcome facts | Works with your AI provider account or local models · No telemetry or background network calls · Installs for all users on this PC |
| Options title | Where should Neelima be installed? |
| Options admin note | Neelima installs for all users on this PC. Windows will ask for administrator permission before files are copied. |
| Options WebView2 note | Microsoft Edge WebView2 is required. Setup downloads it only if it is missing. |
| Progress title | Installing Neelima |
| Progress steps | Preparing · Installing files · WebView2 runtime · Shortcuts and uninstall entry · Finishing |
| Finish title | Neelima is installed |
| Finish body | Start Neelima from the Start Menu or the desktop shortcut. Your workspaces and settings stay on this PC. |
| Finish launch | Launch Neelima |
| Uninstall confirm | Remove Neelima from this PC? This removes the application, its shortcuts and the uninstall entry. |
| Uninstall complete | Neelima has been removed. |

All copy stays in English to match `languages: ["English"]`; no language-selector UI is
proposed.

---

## Constraints that must be preserved (Stage 5 hard rules)

1. **Installer engine and behaviour:** keep `bundle.targets: ["nsis"]`, `installMode:
   perMachine`, `languages: ["English"]`, `webviewInstallMode: downloadBootstrapper`,
   `productName`, `mainBinaryName`, `identifier`, `version`, `resources: ["licenses/*"]`.
   Do not add an updater, auto-start entry, scheduled task, service, firewall rule or
   background process.
2. **Elevation and UAC:** keep per-machine UAC prompt semantics; cancelling UAC must leave
   nothing installed; no elevation bypass.
3. **WebView2:** keep the official Tauri `downloadBootstrapper` path. No extra downloads,
   telemetry, custom endpoints or bundled runtime.
4. **Signing and release:** installer and app exe must still be signed by the existing
   `.github/workflows/release.yml` steps (SHA-256 Authenticode + DigiCert timestamp) and
   verified. Do not reorder or weaken the signing job, or change artifact names/paths
   (`**/release/bundle/nsis/*.exe`, portable zip, browser extension).
5. **Silent install / uninstall:** `/S` behaviour and registry/uninstall entries produced by
   Tauri must remain functional; hooks must not block or hang silent installs.
6. **User data:** do not add any deletion of workspace data, `app_data_dir` settings,
   credentials, logs or caches in installer hooks. Preserve existing uninstaller
   behaviour; if accurate uninstall copy depends on Tauri's data prompt, verify and word it
   truthfully.
7. **Security:** no scripts downloaded at install time, no execution of bundled/untrusted
   user files, no weakening of app CSP, Tauri ACLs/capabilities, filesystem scopes or
   provider isolation. No network calls beyond WebView2 bootstrap.
8. **Portable build:** the portable exe zip and browser extension packaging in the release
   workflow stay unchanged.

---

## Stage 4 — Review gate (open decisions for the user)

Please review the following before Stage 5 starts:

1. **Visual direction and scope:** approve **5A first** (native MUI2 pages + branded
   sidebar/header/icon/copy) and **5B later** for the full dark custom-page design in
   `installer-mockup.html`; or approve **5B directly**; or stop at 5A. Recommendation: 5A
   first, then 5B after checking the built installer.
2. **App icon:** should the main application icon be updated from the blue "N" to the
   emerald "N" tile as a separate reviewed change (exe/taskbar/shortcuts/installer) or only
   the installer/uninstaller icon? Recommendation: update both, separately from the NSIS
   template work; until then only `installer.ico` is used by NSIS.
3. **Install options:** should Welcome/Options show shortcut checkboxes and a restore-default
   link (custom template work), or keep Tauri's existing native options page and only brand
   it? Recommendation: 5A keeps native options; 5B adds the branded options page with
   Desktop/Start Menu shortcuts if they map 1:1 to NSIS sections.
4. **License page:** keep no separate license page (current behaviour, licenses remain in
   `licenses/*` resources) or add a `licenseFile` page? Recommendation: keep current.
5. **Installer copy:** approve the proposed copy (especially "local-first AI workspace for
   coding and study" vs the config `shortDescription` "Local-first agentic coding app").
   Installer copy can differ from bundle metadata; metadata stays unchanged unless approved.
6. **Uninstall data wording:** confirm whether the uninstaller should keep Tauri's current
   data-handling behaviour (no hook deletions). Recommendation: keep unchanged and word the
   confirmation to match verified behaviour.

No installer implementation starts until these are answered.

---

## Stage 5–6 — Implementation and validation plan (after approval)

Implementation order (5A): create icon/BMP assets → add `nsis.*` image/icon keys and
minimal template copy (if used for copy changes) → build on Windows → inspect → update
docs/screenshots.

Validation (not yet run; no installer changes exist):

1. `npx --prefix ui tauri build --bundles nsis` on Windows succeeds and produces one NSIS
   `.exe`; `cargo build` and `npm --prefix ui run build` stay passing; existing UI/adapter
   tests unaffected.
2. Verify installer icon, sidebar, header, uninstaller assets appear at 100%, 150% and 200%
   DPI; no stretching/clipping.
3. Clean Windows 10 and 11 VM tests:
   - Fresh install with and without WebView2 present (network on/off for bootstrap note).
   - Per-machine UAC: approve vs cancel; default path and custom path; shortcut creation;
     Start Menu entry; Apps & Features entry and icon; launch after finish.
   - Upgrade install over the previous v0.8.5 build; settings/workspaces preserved.
   - Silent `/S` install and uninstall.
   - Uninstall via Apps & Features and Start Menu: confirmation, progress, completion,
     shortcuts/install directory/registry cleanup, no workspace/settings deletion.
   - High contrast, keyboard-only traversal, screen reader labels, reduced animations.
4. Verify both `neelima.exe` and the installer `.exe` are Authenticode-signed and verified
   exactly as the release workflow expects; test workflow on a non-tagged run.
5. Confirm no diff to CSP, capabilities, updater settings, portable zip/extension packaging
   or app data handling.
6. Record results and final screenshots in this document; state anything unverified.

**Current verification status:** Design-only proposal. No installer build was run, no
assets were created, and no installer screenshots were captured. The mockup is an HTML
illustration of the proposed visual direction, not the built installer.
