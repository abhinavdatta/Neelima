# Stage 3 Theme, P1 Safety, and Resource Monitor Work Log

Date: 2026-12-02  
Prepared by: Abhinav Datta

## Theme implementation

The application remains on its existing Preact runtime. Three selectable style IDs are available: Material You + Soft Aero (the fallback for existing installations), Material UI, and Liquid Glass. A persisted `theme_style` setting is separate from appearance mode and custom palette settings. Settings → Appearance has Mode and Themes controls; the Themes panel uses application-like preview elements, preview/apply selection, an active marker, and a Save settings step.

Theme tokens and styles are centralized in `ui/src/themeStyle.ts` and `ui/src/themeStyles.css`. The three styles have distinct component treatments. Liquid Glass uses CSS blur and translucent layers with opaque fallbacks and reduced-motion handling. The implementation does not promise identical rendering across WebView engines.

The settings subsection controls now share a pill-shaped segmented layout: Appearance Mode/Themes, Providers/Provider sessions/API providers, and About Overview/Changelog. This is a visual-only change to existing tabs.

### React UI compatibility decision

The inspected UI dependencies contain Preact 10.25.0 and no React/ReactDOM dependencies or React aliases. `preact/compat` is part of Preact, but a MUI proof of concept covering hooks, context, portals, menus, dialogs, transitions, focus behavior, TypeScript, and production bundling was not completed in this work. No MUI or Emotion dependencies were added. The delivered themes use Neelima's Preact component architecture. This is not a finding that MUI is incompatible; the requested compatibility investigation remains unverified.

## P1 safety and recovery

The backend metadata listings now filter sensitive filenames, and refuse listing a path whose scope is itself sensitive. The sensitive-name policy includes common singular and plural credential/secret filenames. Startup recovery closes persisted tasks left in `running` as `error`; it does not replay requests or tool calls and continues past unreadable task metadata while reporting warnings.

| Operation | Path validation and confinement | Policy | Approval | Result |
|---|---|---|---|---|
| Agent read / preview | Workspace resolver and canonical-path checks | Sensitive target and content filters | Risk/mode policy for agent calls | Protected; list metadata filtering was added |
| Agent write / edit / delete | Workspace resolver; symlink and target checks in the operation path | Sensitive target checks | Risk/mode policy, including approval for protected writes | Protected by existing backend path |
| `list_dir` / `glob` | Existing workspace confinement | Sensitive scope refusal and sensitive child filtering | Read risk follows configured mode | Sensitive path metadata no longer returned |
| UI tree / file preview / text / save | UI caller-label guard and workspace confinement | Sensitive target checks; save also checks baseline and target lock | Direct user UI operation; agent approvals do not apply | Protected; tree metadata is filtered |
| UI rename | Caller-label guard, confined source/destination, symlink and overwrite refusal | Sensitive source/destination checks | Direct user UI operation | Protected by existing backend path |
| Checkpoint restore | Workspace and checkpoint ownership checks; preview before restore | Existing sensitive path and conflict checks | Existing checkpoint flow | No restore replay added |

Approval is determined by the existing risk and permission-mode policy; ordinary direct UI file operations are user initiated and are not agent approval requests. This table records the paths inspected for this work and is not a claim that every possible filesystem path has been formally verified.

Persisted task history can contain user prompts, model output, tool arguments, and tool results. Transcript redaction and retention were not changed. Pending approvals/action-ledger state remains in memory; uncertain calls are not replayed after restart. Existing log redaction and rotation were not broadened in this work.

## Resource Monitor platform boundary

The right-click navigation label is now Resource Monitor. Rust compiles and registers its module, state, and Tauri command under Tauri's `not(mobile)` cfg; the frontend only shows the route when browser platform detection identifies Windows, Linux, or macOS. Android, iOS, and touch-enabled iPadOS are excluded. The separate task-history view remains unchanged.

The desktop collector now uses target-scoped `sysinfo` 0.40.5 (MIT/Apache-2.0) for system CPU and per-core usage, CPU identity/frequency where available, physical memory, swap, mounted volume capacity, network interface rates, and read-only process name/PID/CPU/memory/executable path. The first CPU and network samples remain unknown until a baseline exists. The monitor samples every 2 seconds while open, refreshes disk volumes every 30 seconds, and caps the process snapshot at 2,000 entries. It does not collect process command lines or environment variables. Existing managed-terminal stop behavior remains the only process termination action. GPU counters and the detailed Neelima process-group attribution remain Windows-specific; GPU usage is optional and may be unavailable.

The dependency is declared only for Windows, Linux, and macOS. `cargo tree -p neelima -i sysinfo --target aarch64-linux-android` returned “nothing to print”; Rust source guards also exclude the module, state, and Tauri command on Tauri mobile builds. No mobile permissions or mobile-specific monitoring APIs were added. These checks establish exclusion at source/dependency resolution level, not a completed Android/iOS build.

Only Windows was available for runtime verification. The installed Rust target list contained `x86_64-pc-windows-msvc`; Android, iOS, Linux, and macOS compile/runtime verification was not performed. The repository already has release workflow jobs for Windows, Linux, and macOS, but those jobs were not run here. Linux/macOS runtime data, all GPU vendors, process user identity, and high-process-count performance still need platform testing.

## Exact UI mockup follow-up

The welcome screen now follows the provided mockup composition and keeps its quick actions connected to the existing New task, Files, and Recent tasks routes. The six desktop captures in `docs/screenshots/exact-ui/` record Material You, Material UI, and Liquid Glass in light and dark appearance. The Liquid Glass style loads the optional HTML web component on demand and retains its CSS fallback. In Chromium/WebView2, the selected HTML engine renders the package's lens effect; other WebView engines may render a frosted surface. The CanvasKit engine is not installed.

The `@shayxo.dev/liquidglass` package is Apache-2.0 licensed, framework-independent, and loaded dynamically; its documentation describes the HTML element as usable from any DOM framework. The MUI project is React-based, while Neelima uses Preact. No React/Emotion/MUI runtime was introduced; the Material UI theme reproduces the visual treatment in Neelima's existing Preact components rather than importing MUI components. References: https://github.com/shayann07/liquidglass/blob/main/docs/web-component.md and https://github.com/mui/material-ui.

Follow-up verification: `npm --prefix ui run build` passed; `npm run legal:check` passed; `npm run test:ui` passed 531/531; `npm run test:platform` passed 4/4. The live Windows WebView2 session verified the home screen quick actions and the Liquid Glass HTML engine. Cross-platform WebView rendering remains unverified.

## Settings and composer layout follow-up

The Liquid Glass settings dialog now keeps the mode, palette, and segmented-tab controls under the same glass styling as its outer surface. The settings page section itself remains transparent so it does not read as a large card pasted over the dialog. Heading-to-tab spacing was reduced. The message composer flex item now has an explicit responsive width; its WebView2 width measured about 610px at a 768px viewport and capped at 1,040px on wider viewports. A production UI build passed after these CSS changes; the full suites were not rerun for this final styling follow-up.

## Material UI and launch follow-up

Material UI now sets a complete blue-gray light/dark palette and applies matching compact controls, restrained elevations, Settings surfaces, selected states, and focus styling. Home and Settings screenshots are in `docs/screenshots/material-ui-touchup/`. The current workspace launched in Tauri development mode with no startup error. The previously delivered ZIP is source code only and cannot be launched by itself. The Windows NSIS installer built as `target/release/bundle/nsis/Neelima_0.5.9_x64-setup.exe`, and the release executable at `target/release/neelima.exe` launched successfully. This verifies the Windows release app opens; the installer was not installed over the user's existing application. Linux/macOS/mobile builds were not run.

## Verification

- `npm --prefix ui run build` — passed after theme tabs, platform gating, and monitor UI changes.
- `npm run test:ui` — 531 passed, 0 failed after regenerating the legal inventory and updating the right-click menu expectation.
- `npm run test:platform` — passed; desktop/mobile user-agent cases, source guards for mobile registration, and segmented settings styles.
- Focused platform, theme, Task Manager, context-menu, and Resource Monitor UI tests — passed.
- `cargo check -p neelima --lib` — passed on Windows with the new desktop dependency.
- `cargo tree -p neelima -i sysinfo --target aarch64-linux-android` — no `sysinfo` dependency in the Android target tree.
- Rust verification — `cargo check -p neelima --lib` passed; focused Resource Monitor unit tests passed 11/11; `ui_command_acl` passed 6/6 when run directly. A full Rust runner attempt after the dependency change could not launch the `ui_command_acl` test executable because the expected `.exe` was missing. A prior full run had 594 library tests and integration groups pass before that later runner issue; the complete suite was not conclusively green after the final changes.
- Actual Windows app screenshots were captured in `.tmp/stage3-theme-p1-20261202/`. The screenshots show the app home, Appearance Mode/Themes, Material UI, and Liquid Glass. Linux/macOS/mobile visuals were not captured.

## Repository preservation

Branch at start: `checkpoint/3s4b-closure`  
HEAD at start: `59cac0781a1aa856a0da6cb1992ab799997e6c5e`

No commit, push, reset, clean, stash, or branch switch was performed. Existing staged, modified, untracked, and `.tmp/` work was preserved. The theme/security/resource-monitor edits were made in the existing dirty working tree. Added one target-scoped dependency: `sysinfo` 0.40.5; `Cargo.lock` was updated for it and its platform requirements.

## Theme and wallpaper hotfix follow-up

Release follow-up: v0.6.19 fixes the settings right gutter at the outer modal
and panel levels, hides only the Settings content scrollbar while keeping its
scroll interaction, and gives Liquid Glass a matching cool light/dark surface
palette so it does not combine a blue backdrop with emerald Material You
surfaces. The settings style preview now restores the saved palette tokens
before painting a temporary theme, and wallpaper refreshes update Material You
tokens without resetting an in-progress style preview.

Material You now samples the active wallpaper locally on Windows and on GNOME
Linux (`gsettings`) while the app is open. Sampling is refreshed every 90
seconds when the UI is visible. Wallpaper images are decoded in-process with
bounded file and image allocations; only the derived color is used. A selected
image remains the fallback on desktop/mobile systems without a supported
current-wallpaper API. Automatic wallpaper lookup is therefore not universal:
other Linux desktop environments, macOS, Android and iOS still use the image
picker. The image decoder and URL parser are target-scoped to desktop Windows,
Linux and macOS, so Android/iOS builds do not include them.

`npm run build` and `cargo check --lib` passed during this follow-up. The
Windows 0.6.19 NSIS release build is recorded in the handout after packaging.
