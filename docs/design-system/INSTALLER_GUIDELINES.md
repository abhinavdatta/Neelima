# Neelima Windows Installer — Guidelines

**Status:** Normative installer guidelines for Neelima 0.8.5, aligned with the implemented
Stage 5A installer (2026-12-17). **Verified** where marked; runtime Windows checks remain
**Unverified** where marked.
**Authority:** Feature-specific rules under `DESIGN.md` → `COMPONENT_GUIDELINES.md` →
`DESIGN_ENFORCEMENT.md`. `INSTALLER_DESIGN.md` holds the audit, visual direction,
technical options and verification record. This file holds the rules to follow when
changing the installer.
**Scope:** the Windows NSIS installer and uninstaller built by Tauri. Linux and macOS
packaging stay separate.

---

## 1. Architecture rules (mandatory)

1. **Keep the native Tauri NSIS engine.** Use Tauri's NSIS/MUI2 pipeline. Do not add an
   HTML installer, a WebView bootstrapper, WiX, or a second runtime.
2. **Keep the bundle contract.** `bundle.targets` stays `["nsis"]`, `installMode` stays
   `perMachine`, language stays English, `webviewInstallMode` stays
   `downloadBootstrapper`, and `productName`, `mainBinaryName`, identifier, version,
   `resources` and release artifact paths do not change in installer work.
3. **Keep signing and release intact.** The release workflow signs `neelima.exe` and every
   NSIS `.exe` with SHA-256 Authenticode and a timestamp. Do not change artifact names or
   weaken verification.
4. **No installer hooks that change behaviour silently.** Stage 5A adds no hooks. Any new
   hook needs an explicit reason, must preserve silent installs and must not delete data.
5. **No network beyond the WebView2 bootstrapper.** No telemetry, update check, analytics,
   remote CSS/fonts/scripts, cloud dependency or extra download. The legal links open local
   files already inside the installer.
6. **Do not weaken security.** Do not change CSP, Tauri capabilities/ACLs, filesystem
   scopes, provider isolation, external-link handling or credential storage.
7. **Installer work is installer-only.** Do not change app UI, themes, titlebar,
   navigation, settings or the app icon. The app icon is a separate brand decision; the
   installer has its own `installer.ico`.
8. **Do not edit the version.** Version changes follow the release process and apply in one
   reviewed change across all version files.

## 2. Data safety and lifecycle rules (mandatory)

The installer must protect user data and describe only behaviour that is verified in
`src-tauri/installer/installer.nsi`.

| Action | Current behaviour (Verified in template) |
| --- | --- |
| Fresh install | Copies the app and resources into the chosen directory, writes uninstall registry data under `HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall\Neelima`, and creates the selected shortcuts. |
| Upgrade over an existing install | Detects the existing installation, keeps the existing install location unless changed, and keeps app settings, provider configuration, workspaces, conversations and project data. No user data is deleted. `/UPDATE` is preserved. |
| Shortcut creation | Desktop and Start Menu shortcuts are checkboxes on the Installation options page, both on by default. `/NS` suppresses both shortcuts. Silent and passive installs keep the default (both on). |
| Uninstall, default | Removes the app, resources, shortcuts and uninstall entry. Workspace files are never deleted. Application data is kept unless the user selects **Delete the application data**. |
| Uninstall with **Delete the application data** | Removes `$APPDATA\com.neelima.app` and `$LOCALAPPDATA\com.neelima.app` only when the checkbox (or `/DELETEAPPDATA`) is set and `/UPDATE` is not set. Workspace files are still not deleted. App skills in the app config directory are removed with application data; workspace `.neelima\skills` files are untouched. |
| Silent `/S` and passive `/P` | Run without custom pages. Shortcut defaults apply; `/NS` is honoured. |
| Downgrade | Tauri's semver guard blocks a downgrade unless the template allows one; do not bypass it. |

Rules:

- Never delete workspace files, settings, credentials, transcripts, logs or provider
  profiles during an upgrade or a default uninstall.
- Never add automatic cleanup of app directories, databases or caches.
- Any new deletion must be explicit, named in the UI, reflected in the copy and approved as
  a data-handling change. Do not hide deletion in a hook.
- Do not write installer copy that says data is always kept or always removed. Match the
  real checkbox and `/UPDATE` behaviour above.
- Keep Tauri's application-data checkbox and its `/DELETEAPPDATA` path. Do not replace it
  with a new mechanism without a reviewed design decision.

## 3. Brand and visual rules

Use the dark Verde identity from `DESIGN.md` and `ui/src/verde.css`. The installer is a
fixed dark Verde surface; it has no runtime theme picker.

| Role | Value |
| --- | --- |
| Content canvas / page background | `#101613` |
| Surface (fields, notes) | `#161d19` |
| Secondary surface | `#1c2420` |
| Sidebar rail | `#141a16` |
| Hairline / strong border | `#26312b` / `#33413a` |
| Ink / body / muted | `#e9efe9` / `#d3ded6` / `#98a79d` |
| Primary accent / link on dark | `#35d495` |
| Accent fill / accent ink | `#22c07d` / `#06120c` |
| Success / warning / danger | `#35d495` / `#e5a13d` / `#e08484` |

Rules:

- **Typography:** Space Grotesk for the wordmark and headings in bitmap assets, Inter for
  interface text, JetBrains Mono for version/architecture metadata where the asset allows
  it. MUI2 native pages keep the Windows dialog font; do not install extra fonts on the
  user's PC.
- **Shape and depth:** 8 px control radius, 12 px panel radius, 1 px hairlines, restrained
  elevation. No glass, no extra gradients, no marketing hero, no carousel, no emoji icons.
- **No other style system:** do not use Liquid Glass, Material You, Minimalistic Aero or
  the withdrawn theme packs. Do not add a second token system; reference the values above.
- **Interactive chrome is native Windows.** Keep native buttons, checkboxes, the directory
  picker, progress control and window caption. They carry keyboard focus, high-contrast
  and screen-reader behaviour. Do not paint over them or replace them with images.
- **Asset files:**
  - `src-tauri/icons/installer.ico`: emerald "N" installer/uninstaller icon, sizes 16–256.
    Do not edit the blue app icon files in installer work.
  - `src-tauri/installer/sidebar.bmp`: 164 × 314, 24-bit BMP; dark rail, emerald "N" tile,
    wordmark and `v0.8.5 · WINDOWS x64` metadata. Shown on Welcome and Finish.
  - `src-tauri/installer/header.bmp`: 150 × 57, 24-bit BMP; dark rail header with emerald
    "N" tile, wordmark and version metadata. Shown on inner pages.
  - Generated legal pages live in `src-tauri/installer/legal/` and are embedded into
    `$PLUGINSDIR\neelima-legal\` at runtime.
- **Palette application (Verified in template):**
  - `MUI_BGCOLOR "101613"` and `MUI_TEXTCOLOR "E9EFE9"` give Welcome, Finish and the
    inner-page header band a dark Verde surface with light text.
  - `MUI_INSTFILESPAGE_COLORS "E9EFE9 101613"` gives the install details area dark colours.
    Progress remains the native NSIS progress control; no fake percentages or timers.
  - The custom Installation options page uses the same dark surface and text colours.
  - Directory, upgrade/reinstall and uninstall-confirm body controls remain native MUI2
    surfaces; their header band stays dark. Do not fake a dark body by hiding controls.
  - Windows high-contrast mode remains native; never force colours over system high-contrast
    settings.

## 4. Screen and copy rules

| Screen | Required content | Actions | Forbidden |
| --- | --- | --- | --- |
| **Welcome** | Sidebar brand asset; title "Install Neelima"; short local-first description; workspace-files statement; provider/local-model capability note; "No telemetry or background network calls"; per-machine administrator note; WebView2 download note; draft-legal notice and **Privacy Policy** / **Terms and Conditions** links. | **Continue** (native Next button) and **Cancel**. Links open the complete local draft pages in the default browser. | "Fully offline", "no data ever leaves this PC", invented legal text, claiming draft documents are final, preselecting acceptance. |
| **Install location** | Native directory page; current destination and Browse; note that install is for all users and needs administrator permission; note that upgrading keeps settings, provider configuration and workspace files. | Next / Back / Cancel. | Silently changing program data locations; requiring admin when the mode does not. |
| **Installation options** | Shortcut checkboxes **Create a Desktop shortcut** and **Create a Start Menu shortcut** (default on; `/NS` suppresses both); requirement notes for per-machine install, WebView2, upgrades and uninstall data handling. | Next / Back / Cancel. | Third-party offers, telemetry opt-in, hidden shortcuts, pre-checked marketing. |
| **Installing** | Native progress page; real NSIS progress and current section text; clear errors. | Cancel while Windows allows it. | Fake progress, timer-only progress, step claims the engine cannot verify. |
| **Finish** | Sidebar brand asset; "Neelima is installed"; start-from-Start-Menu/desktop note; workspaces/settings stay on this PC; **Launch Neelima** checkbox (native default). | **Finish** launches only when the user keeps Launch checked. | Newsletter, promotion, next-steps marketing, forced launch. |
| **Uninstall confirm** | Explain that Neelima, shortcuts and uninstall entry are removed; workspace files are not deleted; application data is kept unless **Delete the application data** is selected; list what application data includes. Destructive button must be named **Remove Neelima**, not "Next" or "OK". | **Remove Neelima** and **Cancel**. | Hiding the data checkbox, claiming all data is removed, making Delete the default. |
| **Uninstall progress / finish** | Native progress; completion states removal of app, shortcuts and entry; states workspace files remain; states application data kept unless the checkbox was selected. | **Close** / Finish. | Silent removal, "everything deleted", pretending workspace files are app data. |

Copy rules: sentence case for body text, plain verbs, no vague "OK/Cancel" for destructive
actions, no unsupported claims. Keep English to match `languages: ["English"]`. Legal
wording must come from `docs/legal/PRIVACY.md` and `docs/legal/TERMS.md`, not from memory.

## 5. Legal and consent rules

- Use `docs/legal/PRIVACY.md` and `docs/legal/TERMS.md` as the only sources. They are
  `1.0-draft.2`, "Draft — pending legal review", "Not yet in force". Keep that status
  visible; do not invent missing terms or present drafts as final.
- Show **Privacy Policy** and **Terms and Conditions** on Welcome. They must open the
  complete document in the default browser from files embedded in the installer, not from
  the network.
- Generate the local pages with `npm run installer:legal` (script
  `scripts/generate-installer-legal.mjs`) and verify with
  `npm run installer:legal:check`. The generator renders Markdown; it adds no legal text.
- Opening or viewing a document is not acceptance. Do not add an acceptance checkbox unless
  the application can record acceptance. The current installer has no acceptance store, so
  it has no acceptance checkbox.
- If legal review changes the documents, regenerate, rebuild and re-inspect the embedded
  pages. If the documents are incomplete, keep the draft label and record the blocker; do
  not silently publish invented legal claims.

## 6. Accessibility and Windows rules

- Keep keyboard order, Enter as primary action, Esc cancel/back behaviour and native focus
  indicators. Custom `nsDialogs` pages use standard controls; do not set `WS_TABSTOP` off or
  remove labels.
- Keep native checkboxes for shortcut and data choices. Do not replace them with images.
- Window is `ManifestDPIAware true` and `ManifestDPIAwareness PerMonitorV2`; bitmap assets
  are exported at their native MUI2 pixel sizes. Verify at 100%, 150% and 200% scaling.
- One dark colour scheme is a scoped exception to `DESIGN_ENFORCEMENT.md` Rule 4 because the
  installer has no runtime theme switcher. High contrast must remain native.
- Test window caption controls, long paths, spaces and non-ASCII characters, WebView2
  present/missing, UAC approve/cancel, and failure/retry paths on Windows 11 first.

## 7. Working reference

### Configuration (`src-tauri/tauri.conf.json` → `bundle.windows.nsis`)

`installMode: "perMachine"`, `languages: ["English"]`, `template:
"installer/installer.nsi"`, `installerIcon`/`uninstallerIcon`: `icons/installer.ico`,
`headerImage`/`uninstallerHeaderImage`: `installer/header.bmp`, `sidebarImage`:
`installer/sidebar.bmp`. `bundle.icon` stays the existing blue app icon set.

### Template flow (`src-tauri/installer/installer.nsi`)

- `Welcome` → `Directory` → optional `Reinstall` → `Installation options` →
  `InstFiles` → `Finish`. Silent/passive modes skip the custom pages.
- `WelcomeShow` extracts the two legal HTML files into `$PLUGINSDIR\neelima-legal\`, adds
  the two accent links, and sets the primary button to **Continue**. `WelcomeLeave` restores
  the native Next label. `WelcomeOpenPrivacy` / `WelcomeOpenTerms` call
  `ExecShell "open"` on the local files.
- `NeelimaOptionsPageCreate` / `NeelimaOptionsPageLeave` implement the two shortcut
  checkboxes and requirement notes. `.onInit` defaults both checkboxes to on; `/NS` sets them
  to off and the shortcut sections also require `$NoShortcutMode <> 1`.
- Sections `Install` and `Uninstall` are inherited from the Tauri CLI 2.13.1 template with
  only the shortcut-condition, copy and colour changes described above. The uninstall button
  is renamed in `un.NeelimaUnConfirmShow` after `Call un.ConfirmShow`; Tauri's
  `DeleteAppDataCheckboxState` and uninstall deletion logic stay intact.
- No installer hooks are included.

### Build and check

```powershell
npm run installer:legal:check
npx --prefix ui tauri build --bundles nsis
```

Output: `target/release/bundle/nsis/Neelima_0.8.5_x64-setup.exe`. Inspect the built package
with 7-Zip: embedded legal HTML, `modern-wizard.bmp` (sidebar), `modern-header.bmp`
(header), x64 `neelima.exe` payload and x86 NSIS stubs are expected. Record size, SHA-256,
version resource and signature status. The local build is unsigned; signing happens in CI.

### Change checklist

- [ ] Read this file, `INSTALLER_DESIGN.md` and `DESIGN_ENFORCEMENT.md` first.
- [ ] Keep the engine, bundle contract, security boundaries, signing and data rules.
- [ ] Update copy, assets, template and matching docs together.
- [ ] Run `npm run installer:legal:check`, `npm run legal:check` and the production build.
- [ ] Build the NSIS installer; inspect the output; record what is still unverified.
- [ ] Do not claim font rendering, DPI, UX or install/uninstall checks that were not run.

## 8. Current status and gates

- **Verified locally:** template compiles; legal copies are current; embedded legal pages,
  sidebar/header bitmaps, installer icon, version resource and x64 app payload were
  inspected in the built package.
- **Unverified:** interactive install, upgrade, UAC, WebView2 bootstrap, shortcut
  creation/removal, launch, uninstall with and without application data, silent/passive
  modes, DPI, high contrast and screen-reader behaviour on Windows 11.
- **Blocked:** final legal wording awaits legal review. Do not mark the legal documents as
  final or add acceptance until that is resolved.
- **Separate gate:** fully custom MUI2 progress/step pages remain a proposal in
  `INSTALLER_DESIGN.md`. Do not replace the native progress page or invent step progress
  without a reviewed change and Windows runtime verification.
