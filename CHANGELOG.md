# Changelog

Every release records the date and time it was published, in IST. Entries kept
from earlier builds that never recorded a time carry the date of the release
that consolidated them, and say so.

## v0.8.5 — Tab grouping, hover previews, chat wrapping fixes, pasted images and the shared rich content foundation

**Updated:** 2026-12-16 IST (time not recorded)

- Editor tabs now support named groups with a fixed palette, right-click menus,
  drag grouping/ungrouping, collapse, reorder and overflow scrolling. The tab
  session restores names, colors, group membership and collapse state, and the
  group is removed when its last tab closes.
- Tab hover previews appear after a delay and are suppressed for the active
  tab; they dismiss on leave, scrolling, dragging and Escape, and are clamped to
  the viewport.
- Chat text wrapping was fixed at the root: normal prose wraps at word
  boundaries and long tokens are handled safely; code blocks, tables and
  inline code stay intact.
- Pasted images get themed previews in the composer, themed removal, paste
  support and a session-only echo in Main Chat user bubbles.
- Context menus now support nested submenus, disabled reasons and
  keyboard/pointer submenu handling.
- A versioned normalized rich-message foundation was added under
  `ui/src/rich`: safe SVG sanitization, sandboxed HTML artifact previews,
  chart/math/table/link/image handling and an image lightbox. Main Chat and
  Study still render through the existing safe Markdown subset until that
  integration lands.

## v0.8.0 — Study on mobile, real Stop, layout fixes and multi-format documents

**Updated:** 2026-12-16 IST (time not recorded)

> 0.8.0 follows 0.6.23. The Study work was versioned on its own line while in
> progress, so earlier draft labels called this 0.8.4; this release is 0.8.0.
> No 0.7 or 0.8.1+ release was published. The 0.6.23 entry below is unchanged.

- Study Mode now has a touch layout on Android and iOS: Home, Chats, Library
  and Practice along the bottom, full-screen conversations and reader with
  back buttons, 44px tap targets, and safe-area padding. The layout is chosen
  from the operating system, not the window width, so resizing a desktop
  window never flips into it. There is no native Android/iOS build yet — the
  mobile targets haven't been generated and it hasn't run on a device.
- Mobile Study is walled off from the desktop: no terminal, no project files,
  no Coding tasks, no system monitor. Settings opens from the app bar and
  hides the Coding-only categories.
- Asking a question from the mobile reader opens (or creates) that document's
  conversation with the document attached. Nothing is sent until you press
  Send, and only the attached document goes with the question.
- Drafts and scroll position survive navigating away from a mobile chat and
  back. See `ui/tests/study-mobile.test.js`.
- Study answers can now use a browser chat you signed in to (ChatGPT, Claude,
  Gemini) — before, Study only offered API providers and local models and
  refused browser profiles. The browser chat appears in Study's model list.
  A button opens its window inside Study for sign-in or checking the chat,
  and the same window opens by itself when the provider asks for a sign-in.
  The question runs with that window hidden, and a running Coding task keeps
  priority so two prompts never share the page at once.
- Both Study surfaces now have a working Stop button. It calls a new
  mode-gated `ui_study_stop` command that cancels the running request; your
  question stays in the chat and no fake or failed answer is left behind.
  The desktop Ask panel was missing that button and now shows Stop while an
  answer is running, so a slow browser answer can be cancelled from desktop
  too.
- The mobile search screen finally has a search box (compact results didn't
  render one before).
- Fixed the mobile chat clearing typed text: a draft-loading effect re-ran on
  the parent re-render that typing triggers and restored a stale empty value.
  The chat screen is now keyed by conversation, so the draft loads once.
- Fixed the reader's overflow menu closing itself on the tap that opened it.
- Study Mode's three-panel layout is corrected: a stale prose rule clipped the
  reader wrapper to 76 characters and left an empty band before the assistant
  panel. The reader now uses the full workspace, the PDF page is centred and
  scales to fit on window resize, side panels use clamped responsive widths and
  the assistant tabs wrap instead of overflowing.
- PDF text can now be selected, copied and highlighted with the pointer. A
  pdf.js text layer sits over the page canvas and stays aligned at every zoom.
- Study imports accept files up to 50 MB (previously 15 MB). Large PDFs and
  scanned PDFs without extractable text open in the viewer; the first 24,000
  characters of text are used for questions and search.
- Study Mode can open and render more document formats locally: DOCX (sanitised
  HTML with headings, lists, tables and images), PPTX and ODP (slides with
  thumbnails, navigation, zoom and fit), XLSX and ODS (sheet tabs, merged
  cells, basic formatting, number formats and a formula bar), CSV, TXT,
  Markdown, JSON, RTF, ODT and images. Legacy .doc/.ppt/.xls files show a clear
  message with the format to save as instead of an empty viewer.
- Multiple Study documents stay open in tabs; each tab keeps its own page or
  slide, zoom, selected worksheet and scroll view. Importing the same file
  twice in a subject opens the existing copy instead of adding a duplicate.
- The Study assistant receives the active document's extracted text with page,
  slide and sheet markers, plus the current PDF page or slide in view. Word,
  presentation and workbook files reuse the same Study provider path.
- Subjects can now be deleted from the subject page as well as the subject
  list, with a two-step confirmation, and all stored files for that subject
  are removed with it. Materials list format icons and badges.
- The Study model menu is now a themed listbox built from buttons instead of a
  native select, so its popup follows Neelima's colours in both themes.
- Editor tabs in Coding Mode can be renamed, coloured, grouped into named
  coloured groups, and previewed on hover; the sidebar rail can be collapsed
  to icons.
- Chat answers keep their Markdown formatting (lists, bold, headings, tables,
  code fences) when a conversation is serialized for storage and reload.
- Version bumped to 0.8.0 in the Cargo, Tauri and UI manifests.

## v0.6.23 — Study Practice Entry and Card List

**Updated:** 2026-12-14 20:48:32 IST

- Study Mode: **Practice** on a subject with nothing due now starts a full round
  instead of opening an empty “Round finished” screen with 0 cards reviewed. The
  button label says which round it will start.
- A subject with no cards is told to add one, so a round can never open empty.
- The practice screen offers **Save review session** only after at least one card
  was graded, and says when the round has been saved. A round that never had a
  card offers no session at all.
- Starting a round starts the review timer from the subject page. A paused timer
  is reused rather than reset, and a round never starts a timer on its own.
- Card and pasted-material drafts are cleared when another subject opens, so a
  draft cannot be added to the wrong subject.
- Card answers in the subject list are shown in full instead of being clipped to
  four lines.
- Version bumped in the UI, Tauri and Cargo manifests.

## v0.6.21 — Developer Mode, Activity Bar & OS-Aware Navigation

**Updated:** 2026-12-10 22:15:41 IST

> Renumbered from v0.6.8 to v0.6.21 on 2026-12-13 so the newest entry is also the
> highest number again. The shipped features did not change. The installed v0.6.20
> build stays below it, which keeps the order monotonic.

- Added **Developer Mode**, a full diagnostics workspace opened with
  `Ctrl + Shift + Alt + D` or Settings → Developer. It reports the running view,
  mode, theme, workspace, WebView version and IPC counts, and adds tabs for
  unhandled errors and failed loads, DOM/Tauri events, an element inspector, a
  control audit, live context-menu geometry, motion coverage, real frame
  sampling, in-app checks, read-only security facts and exportable JSON reports.
- Developer Mode can be hidden from normal Settings navigation and the About
  page, then revealed again with the same shortcut, following the Android
  Developer Options model. Hiding removes the entry points only; the tools,
  configuration and saved diagnostics stay intact.
- Retired the hidden Settings-click sequence for the Animation Laboratory. The
  lab now has a single documented entry point in Developer Mode.
- Rebuilt the collapsed explorer as a compact activity bar with independent
  controls: collapse/expand, Explorer, Search, Source Control, Extensions, and
  Settings pinned to the bottom. Each control has its own action, tooltip,
  focus ring and active indicator, and the selected activity survives a
  collapse/expand round trip.
- Added **Editor Settings** as a scope separate from Application Settings, so
  explorer, editor, tab, autosave and formatting preferences no longer share a
  page with account, provider and integration settings.
- Added project-wide search across file names and file contents, with results
  opening in the editor.
- Gave the editor line numbers, active-line and active-gutter highlighting, and
  a command toolbar for undo, redo, find, word wrap and review-and-save. Word
  wrap turns on by default below 720 px and remains toggleable.
- Context menus now measure the popup against the application viewport, flip
  above the anchor when there is no room below, shift horizontally and clamp
  their height with internal scrolling, so no action is clipped at a window
  edge.
- Added Windows-style auto-hide for the **main application navigation**: it
  hides after inactivity, returns when the pointer reaches the left edge of the
  window, stays visible during interaction and supports pin/unpin. The header,
  footer and content follow one shared layout offset, so hiding leaves no empty
  column and no jump on return.
- Added **Main Navigation Auto-Hide Delay** under Application Settings →
  Appearance (1, 5, 10, 15 or 20 seconds, or never; default 3 seconds). The
  choice is saved and applied immediately, and a pinned navigation ignores it.
- Added **Settings → Sound effects**: a short chime when a task completes,
  fails or is stopped, and when a permission request is waiting, with an on/off
  switch and a volume slider. Each event can use a built-in tone or a file the
  user drops into the `sound-effects` folder in app data (`.wav`, `.mp3`,
  `.ogg`, `.m4a`, `.flac`, `.aac`, `.opus`). Settings lists that folder and can
  open or rescan it. Files stay local, only direct children of that folder are
  read, and the bytes are decoded in memory, so no asset protocol or CSP change
  was needed.
- Navigation behaviour is chosen from the runtime operating system, not the
  viewport: Windows uses edge-reveal auto-hide, macOS keeps desktop navigation,
  and Android and iOS use touch navigation with no edge trigger, pin control or
  window chrome. Resizing a desktop window never switches it to mobile
  behaviour.
- Mobile layouts use a floating bottom navigation, an explorer drawer and a
  wrapping composer, and omit minimize, maximize and close because those are
  desktop window controls.
- Re-enabled the motion system, including the Settings page and block entrance
  animations, with the reduced-motion path still disabling them.
- Bumped the application version in the UI, Tauri and Cargo manifests (0.6.8 at the time; renumbered to 0.6.21 on 2026-12-13).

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
