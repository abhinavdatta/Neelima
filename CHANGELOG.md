# Changelog

Every release records the date and time it was published, in IST. Entries kept
from earlier builds that never recorded a time carry the date of the release
that consolidated them, and say so.

## v0.6.20 — Liquid Glass Layout & Surface Refinement

**Updated:** 2026-12-02 19:13:21 IST

- Added consistent inner spacing to Liquid Glass Settings cards and kept their
  descriptions and controls within the rounded panel edges.
- Reflowed Appearance mode notes and Glow choices so they adapt to the Settings
  pane width and wrap long labels cleanly.
- Reduced nested blur on small controls and kept the larger glass surfaces
  translucent, improving contrast while preserving the refraction backdrop.
- Kept message surfaces lightly frosted and the main content canvas transparent
  so Liquid Glass reads consistently across the conversation and Settings.

## v0.6.19 — Theme & Wallpaper Fixes

**Updated:** 2026-12-02 18:50:00 IST

- Fixed Liquid Glass using the blue glass backdrop with Material You's emerald
  component colors. It now has a coordinated light/dark palette when selected
  or previewed, and changing wallpaper colors no longer resets a theme preview.
- Removed the reserved scrollbar gutter and hidden the Settings panel scrollbar
  while keeping the content scrollable, eliminating the unused right strip.
- Added automatic wallpaper color sampling on Windows and GNOME Linux, refreshed
  while Neelima is open. Sampling is local and the wallpaper file is not saved.
- Kept local image sampling as a fallback for desktop/mobile systems without a
  supported wallpaper-color API; an explicit image seed takes precedence.

## v0.6.18 — Themes, Resource Monitor & Safety

**Updated:** 2026-12-02 18:28:03 IST

- Added three selectable visual styles: Material You + Soft Aero, Material UI,
  and Liquid Glass. The design style is saved independently of the light, dark,
  pure dark, system, and custom appearance modes.
- Material You follows the current wallpaper on Windows and GNOME Linux and
  refreshes while the app is open. Other platforms can sample a selected image
  locally; the image is not saved. Its derived palette follows light/dark mode.
- Added application-like theme previews, distinct light and dark thumbnails,
  temporary preview and selection controls, and consistent segmented tabs in
  Appearance, Providers, and About.
- Refined the Material UI palette and controls, Liquid Glass settings surfaces
  and text contrast, settings scrolling, and responsive composer sizing.
- Added the desktop-only System Resource Monitor for Windows, Linux, and macOS.
  Android, iOS, and iPadOS builds omit its monitoring service and commands;
  mobile task history remains available.
- Restricted sensitive filenames and directories in filesystem listings, and
  recover persisted tasks left running after a restart as errors without
  replaying requests or tool calls.
- Updated the home screen to match the supplied reference layout and connected
  its quick actions to existing application routes.
- Consolidated current legal and open-source notices and the searchable
  distributed-package licence inventory from v0.5.9.

## v0.5.9 — Minor Update: Legal & Open Source

**Updated:** 2026-12-02 12:32:41 IST

A minor update that adds the native Legal & Open Source section, the bundled
licence inventory, and the attribution notices the installers were missing. It
also fixes licence search, which previously missed any package whose name the
user typed with spaces or different separators.

- Added **Settings → Legal & Open Source**, with four native sections: Terms,
  Privacy, Third-party and Open source. All four are generated into the bundle,
  so they work with no network access and load no remote asset.
- Added draft **Terms of Service**, **Privacy Policy** and **Third-Party
  Services & Credits** documents. Each shows its version, a
  "Draft — pending legal review" status, effective and updated dates, and a
  change history. The About page now links straight to the Privacy Policy and
  Terms of Service.
- Added **Open Source Licenses**: every distributed package with its version,
  ecosystem, resolved licence, declared licence expression and any alternative
  it offers, copyright or author, repository and the full licence text on
  demand. The first release lists 584 packages (513 Rust, 71 npm); the list is
  bounded to 60 rows at a time and can be filtered by licence.
- Fixed licence inventory **search**. It is case-insensitive over package name,
  version, licence, author, copyright and repository, and now tolerates the
  separators and word order people actually type: `serde json`, `serde-json`
  and `serde_json` all find `serde_json`, `tauri apps` finds
  `@tauri-apps/api`, and `Apache 2.0` finds the packages that declare it. When
  nothing matches, the empty state repeats the query instead of showing a blank
  page.
- Added a deterministic licence generator (`npm run legal:generate`, verified by
  `npm run legal:check`) that builds the documents and the inventory from
  `docs/legal` and the lockfiles. Development-only and build-only packages are
  excluded, so the inventory lists only software that is actually shipped.
- Corrected attribution and notices: SIL Open Font License 1.1 texts for the
  bundled fonts, MPL-2.0 notices for the MPL-licensed crates, the Unicode-3.0
  notice for the ICU4X data crates, and an Apache-2.0 attribution for the
  Material Icons-derived history glyph. All notices are installed with the
  application and removed on uninstall.
- Corrected installer metadata that claimed Neelima has no cloud model APIs or
  API keys; the app can contact hosted providers when the user configures one.
  The uninstaller removes application data only when "Delete app data" is
  selected.
- Added GitHub-to-Local skill ownership: an app-library skill installed from
  GitHub can be detached to Local from Settings or the Marketplace, after
  confirmation, without touching its files. A Local skill stays editable in
  Settings and is no longer offered GitHub updates.
- Bumped the application version to 0.5.9 in the UI, Tauri and Cargo manifests.

## v0.5.8 — Major Update

**Updated:** 2026-11-29 12:12:53 IST

This release consolidates the 0.3, 0.4 and 0.5 development line into one major update. It includes the current workspace and appearance work, Task Manager and global context-menu integration, diagnostics and crash recovery, and security hardening.

- Added Neelima Task Manager from the global right-click menu, with CPU, GPU, memory, process I/O and verified descendant-process visibility, including WebView2 processes when the operating system reports them.
- Added Console Logs to the same global context menu, with frontend console output, uncaught errors, unhandled promise rejections and native diagnostics.
- Added local JSON diagnostic reports, Rust panic capture, automatic recovery reports after an unclean prior shutdown, and clean-session tracking. Reports are not transmitted automatically.
- Added credential and common home-directory redaction, and clarified that diagnostic reports can still contain private error text or paths and should be reviewed before sharing.
- Hardened provider/API handling, process identity checks and managed process controls; kept unavailable operating-system counters explicitly unavailable.
- Retained the workspace explorer/editor/preview/inspector layout, context-aware desktop status bar, appearance modes and separated navigation/footer layout.
- Updated account responsibility and third-party AI provider terms guidance.

## v0.3.2 — Minor Security Fixes

**Updated:** 2026-11-29 12:03:20 IST

- Hardened provider/API handling with scoped outbound requests, safer confirmation paths, and stricter command authorization.
- Added a Neelima Task Manager available from the global right-click menu, with CPU, GPU, memory and process I/O graphs.
- Added Console Logs to the global right-click menu, capturing frontend console output, uncaught errors and unhandled promise rejections alongside native diagnostics.
- Added local JSON error reports, Rust panic capture and prior-session crash detection. Reports are user-created and are not transmitted automatically.
- Added credential and common home-directory redaction to diagnostic output, with a reminder to review reports before sharing.
- Expanded the tracked process list to verified Neelima descendants, including WebView2 subprocesses when Windows reports them; browser rows show the associated process IDs.
- Added process identity checks to reject reused PIDs; stop actions target only an owned terminal session through its managed session handle and require confirmation.
- WebView2 CPU and memory are grouped at the process level because shared renderer usage cannot be assigned reliably to individual pages. Missing operating-system counters remain unavailable instead of being estimated.
- Updated the in-app terms summary to explain account responsibility and the need to follow each AI provider’s terms.
- Separated the navigation rail footer from the primary navigation with a dedicated visual boundary.

## v0.3.10 — Workspace and Appearance Updates

**Updated:** 2026-11-29 12:12:53 IST (consolidated into v0.5.8; the original release time was not recorded)

- Project Files pairs a compact explorer with editor tabs, a file preview and a collapsible inspector.
- A context-aware desktop status bar reports the active project, task, provider, terminal and editor position.
- Refreshed Colors follows Light, Dark, Pure dark, System and Custom modes, with appearance controls shown only when applicable.
- The coding workspace and task history use denser, independently scrolling panels for a more consistent desktop layout.

## v0.2.53 — Settings and File Preview

**Updated:** 2026-11-29 12:12:53 IST (consolidated into v0.5.8; the original release time was not recorded)

- Settings uses a dedicated preferences layout for providers, context, skills and safety.
- Files shows the explorer and an inline on-disk preview side by side, with editor drafts kept separate.
- Automatic workspace context stays off until you explicitly choose files to share.
