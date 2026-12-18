# Neelima Windows Installer — Design and Technical Record

**Status:** Stage 5A **implemented** on 2026-12-17, including the dark Verde MUI2 palette
pass (owner-approved asset, copy and template branding). Fully custom progress/step pages
remain **proposed and not started**. Stages 1–4 below are preserved as the pre-approval
audit and proposal; see the Stage 5A record for the current configuration and verification
state.
**Scope:** Windows NSIS installer produced by Tauri, version 0.8.5.
**Related:** `INSTALLER_GUIDELINES.md` (normative rules and working map),
`installer-mockup.html` (visual reference), `DESIGN.md` (tokens),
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

**Baseline note:** Stage 1 records the state before the owner-approved Stage 5A work on
2026-12-17. The current configuration is in the Stage 5A record below.

---

## Stage 5A — Implemented record (2026-12-17)

**Authorization:** the owner approved Windows installer Stage 5A on 2026-12-17. The scope was
installer branding assets, installer copy, legal links to the existing draft documents,
upgrade/data-safety wording and the dark Verde MUI2 palette pass. Fully custom progress/step
pages remain a separate proposal. No application UI, CSP, Tauri capability/permission,
version, or app icon file was changed.

### Current configuration (Verified)

`src-tauri/tauri.conf.json` → `bundle.windows.nsis` now contains:

- `installMode: "perMachine"` and `languages: ["English"]` (unchanged);
- `template: "installer/installer.nsi"` (custom copy of the Tauri CLI 2.13.1 template);
- `installerIcon` and `uninstallerIcon`: `icons/installer.ico`;
- `headerImage` and `uninstallerHeaderImage`: `installer/header.bmp`;
- `sidebarImage`: `installer/sidebar.bmp`.

Unchanged: `bundle.targets: ["nsis"]`, `webviewInstallMode: downloadBootstrapper`,
`bundle.icon` (blue app icon set), CSP, capabilities, `productName`, `mainBinaryName`,
`identifier`, `version`, `resources`, and release artifact paths.

### Files added

| File | Purpose |
| --- | --- |
| `src-tauri/icons/installer.ico` | Emerald "N" installer/uninstaller icon, 7 sizes (16–256 px) |
| `src-tauri/installer/sidebar.bmp` | 164 × 314, 24-bit BMP; dark Verde brand panel on Welcome/Finish |
| `src-tauri/installer/header.bmp` | 150 × 57, 24-bit BMP; dark Verde header with brand mark for inner pages |
| `src-tauri/installer/installer.nsi` | Tauri CLI 2.13.1 NSIS template with Stage 5A copy, palette and page changes |
| `docs/design-system/INSTALLER_GUIDELINES.md` | Normative installer rules, design rules, data safety and working reference |
| `src-tauri/installer/legal/privacy.html` | Local rendering of `docs/legal/PRIVACY.md` for the installer |
| `src-tauri/installer/legal/terms.html` | Local rendering of `docs/legal/TERMS.md` for the installer |
| `scripts/generate-installer-legal.mjs` | Renders the two legal drafts to local HTML; `--check` verifies sync |
| `package.json` scripts | `installer:legal` and `installer:legal:check` |

### Implemented behaviour (Verified from `installer.nsi`)

- **Welcome page:** title "Install Neelima"; copy describes a local-first AI workspace for
  coding and study, notes that workspace files stay on the PC, notes provider/local-model
  use, states "No telemetry or background network calls", states that installation is for all
  users and needs administrator permission, and discloses that Setup downloads WebView2 from
  Microsoft only if it is missing. The page states that the legal documents are drafts pending
  legal review and adds **Privacy Policy** and **Terms and Conditions** links. The native
  primary button reads **Continue** on this page and is restored to **Next >** on leave;
  **Cancel** remains native.
- **Dark Verde palette pass:** `MUI_BGCOLOR "101613"` and `MUI_TEXTCOLOR "E9EFE9"` give the
  Welcome/Finish pages and inner-page header band a dark Verde surface; the options page is a
  dark custom `nsDialogs` page with token text colours; `MUI_INSTFILESPAGE_COLORS "E9EFE9
  101613"` colours the install details area. Welcome legal links use `#35D495` on the dark
  background. Native Buttons, checkboxes, directory picker, progress and outer dialogs stay
  native Windows controls. Directory, reinstall and uninstall-confirm body controls remain
  native MUI2 light surfaces with a dark header band. `INSTALLER_GUIDELINES.md` records the
  full rule set.
- **Legal links:** `WelcomeShow` extracts the two local HTML files into
  `$PLUGINSDIR\neelima-legal\` and opens them in the default browser with `ExecShell "open"`.
  This needs no network connection and does not change the app's CSP. The generated pages
  show the draft version/status from `docs/legal/*.md` and add no legal terms. There is **no
  acceptance checkbox**, because the existing architecture cannot record legal acceptance.
  The two link labels use the accent colour `#35D495` and sit below the draft notice.
- **Directory page:** the top note states the per-machine administrator requirement and that
  an upgrade keeps settings, provider configuration and workspace files.
- **Installation options page (custom `nsDialogs` page):** checkboxes **Create a Desktop
  shortcut** and **Create a Start Menu shortcut**, both on by default; requirement notes
  cover per-machine install, WebView2 download, upgrade data safety, and the uninstall
  data-handling rule. The page is skipped in passive mode. Silent and passive installs keep
  the default shortcut behaviour (both on). `/NS` continues to suppress both shortcuts; the
  shortcut sections also require that `/NS` was not passed.
- **Finish page:** title "Neelima is installed"; text says Neelima was installed on this PC and
  that workspaces and settings stay on this PC; **Launch Neelima** remains the native run
  checkbox and launches the app as the invoking user.
- **Uninstall confirmation:** the top text states that Neelima, its shortcuts and the
  uninstall entry are removed; workspace files are not deleted; application data (settings,
  credentials, transcripts, logs, provider profiles and the app skill library) is kept unless
  the user selects Tauri's **Delete the application data** checkbox. Tauri's confirm-page
  checkbox and data deletion logic are unchanged. The primary button text is changed to
  **Remove Neelima** after `un.ConfirmShow` sets up the native page.
- **Uninstall completion:** states that Neelima, its shortcuts and the uninstall entry were
  removed, workspace files were not deleted, and application data was kept unless the
  checkbox was selected.
- **Unchanged Tauri behaviour:** per-machine UAC/elevation, upgrade detection and `/UPDATE`,
  running-app check, WebView2 bootstrap, registry/uninstall entries, Start Menu folder,
  shortcut cleanup, `/S` and `/P` handling, `/DELETEAPPDATA`, app-data removal only when the
  checkbox (or flag) is selected and not `/UPDATE`, and the rule that workspace files are
  never deleted. No installer hooks were added. No new network, telemetry, fake progress or
  background process was added. The progress page is still the native MUI2 page driven by
  real NSIS sections.

### Build validation (Verified locally)

- Command: `npx --prefix ui tauri build --bundles nsis` → exit **0**.
- Output: `target/release/bundle/nsis/Neelima_0.8.5_x64-setup.exe`, 5,390,383 bytes
  (5.14 MiB), SHA-256
  `9772cdc2681dd55a71e18a07cc419aec81cf4711daca19f6183f65366d3445b7`.
- Build log: `.tmp/installer-build/build3.log`; release compile 11m 03s; no NSIS warnings or
  errors. The only warning is the pre-existing Cargo workspace-profile warning for
  `native-host/Cargo.toml`.
- Quick NSIS-only bundle check after the palette pass: `.tmp/installer-build/bundle-check.log`
  exit 0.
- Package content inspected with 7-Zip: NSIS-3 Unicode, LZMA solid; x86 NSIS
  installer/uninstaller stubs (0x14c) and x64 application payload (0x8664), as expected for
  Tauri NSIS. The embedded `neelima.exe` is 13,066,240 bytes, version 0.8.5, x64; its hash
  differs from `target/release/neelima.exe` because Tauri patches bundle-type metadata into
  the bundled copy (expected).
- Embedded legal HTML files match `src-tauri/installer/legal/privacy.html` and `terms.html`
  byte for byte (SHA-256 `840de8d4…` and `e0814588…`).
- Embedded `modern-wizard.bmp` and `modern-header.bmp` match `sidebar.bmp` and dark
  `header.bmp` (SHA-256 `d5ffe613…` and `2ef52f69…`).
- Version resource: FileVersion 0.8.5, ProductVersion 0.8.5, ProductName Neelima,
  FileDescription Neelima.
- Installer icon extracted from the built `.exe` shows the emerald "N" tile.
- Signature: **NotSigned** for this local build. The release workflow still signs the app and
  installer in CI; local signing was not tested.

### Not verified / blockers

- The built installer was **not executed**. Fresh install, upgrade over an existing
  installation, UAC approve/cancel, WebView2 present/missing, shortcut creation/removal,
  launch after finish, uninstall with and without **Delete the application data**, silent
  `/S`, high contrast, screen reader and DPI 100/150/200% remain **Unverified**.
- The legal documents remain `1.0-draft.2`, "Draft — pending legal review", "Not yet in
  force". Final publication and any acceptance mechanism are **Blocked** on legal review and a
  separate design decision.
- Fully custom progress/step pages and a custom reinstall/confirm body remain **not
  implemented**; the native MUI2 pages and dark palette are the working implementation.
- The app icon remains the existing blue icon set; `installer.ico` is used only by the NSIS
  installer/uninstaller.

---

## Stage 2 — Design direction (Proposed, preserved for Stage 5B)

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
  sidebar on Welcome/Finish and the branded `150 × 57` header on inner pages. **Historical
  proposal note:** the implemented installer now uses the dark Verde MUI2 palette and dark
  header described in the Stage 5A record and `INSTALLER_GUIDELINES.md`.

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

### Original proposed configuration shape (partly applied in Stage 5A)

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
      "uninstallerHeaderImage": "installer/header.bmp",
      "template": "installer/installer.nsi"
      // Stage 5B only:
      // "installerHooks": "installer/hooks.nsh"
    }
  }
}
```

### Proposed new files (Stage 5, after review)

| File | Purpose |
|---|---|
| `src-tauri/icons/installer.ico` | **Implemented in Stage 5A.** Emerald "N" installer/uninstaller icon, multi-size (16, 24, 32, 48, 64, 128, 256). |
| `src-tauri/installer/sidebar.bmp` | **Implemented in Stage 5A.** 164 × 314, 24-bit BMP; dark brand panel for Welcome/Finish. |
| `src-tauri/installer/header.bmp` | **Implemented in Stage 5A.** 150 × 57, 24-bit BMP; dark Verde header with brand mark for inner pages. |
| `src-tauri/installer/installer.nsi` | **Implemented in Stage 5A.** Pinned Tauri CLI 2.13.1 template with Welcome legal links, shortcut options page and uninstall wording. Stage 5B would add full custom branded pages. |
| `src-tauri/installer/hooks.nsh` | (5B only, if needed) real step callbacks; no network, no telemetry, no data deletion. |
| `docs/design-system/INSTALLER_DESIGN.md` | **Updated in Stage 5A** with the implemented values and verification state; final screenshots wait for native validation. |

Do not modify `src-tauri/icons/icon.ico`/`icon.png`/`icon-source.png` (the blue app icon)
as part of installer work unless the separate app-icon decision is approved.

### Copy deck (original proposal; Stage 5A actual text is in `installer.nsi` and above)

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

## Stage 4 — Review gate (original open decisions; Stage 5A resolved on 2026-12-17)

**Outcome:** the owner approved **Stage 5A** on 2026-12-17, including the dark Verde MUI2
palette pass. Fully custom progress/step pages remain a separate reviewed change. The app
icon stays unchanged. Legal links point to the current drafts only; no acceptance checkbox
was added. The original questions are preserved below as proposal history.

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

## Stage 5–6 — Implementation and validation plan (original plan; Stage 5A result above)

**Stage 5A status:** implementation and local build validation are recorded above. The
native Windows VM checks below remain **Unverified**. **Stage 5B** is not started.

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

**Current status:** Stage 5A assets were created and the NSIS installer built successfully
on 2026-12-17 (see the Stage 5A record). No installer screenshots were captured. The mockup
is an HTML illustration of the proposed visual direction, not the built installer. Stage 5B
is not started.
