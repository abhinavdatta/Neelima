# Phase 3R-3 — Complete startup experience and splash screen

**Status: Accepted (2026-11-17).** Final review confirmed shutdown behavior, with the
documented limitation that splash HTML controls are unavailable until synchronous
native setup yields to the WebView event loop.

## Outcome

Startup now has a dedicated native splash window while Neelima initializes. The main
window is created hidden only after synchronous native initialization; it is shown after
the frontend has rendered either the ready shell or its actionable boot-failure screen.
The splash then closes. Its status is driven by native lifecycle state and the existing
frontend boot boundary, not an invented percentage.

## Lifecycle

`src-tauri/src/startup.rs` owns the sequence-numbered lifecycle: initializing, native
ready, main loading, booting, ready, failed, and shutting down. Status snapshots and
events let the splash recover if it subscribes after an update. Stale sequence numbers
are ignored. The UI reports boot completion after its first render commit; retry is
still available through the existing boot-failure screen. Handoff is idempotent and
label-checked so only the intended windows can report or request it.

The splash is a 440×300 undecorated, non-resizable window with an indeterminate
progress indicator, close action, persisted theme, reduced-motion support, and a
long-startup message after 45 seconds. Native initialization errors remain visible
with close/relaunch guidance. Closing the splash before handoff exits the app; closing
the main window after handoff also exits and terminates the terminal session.

## Files of interest

- `src-tauri/src/startup.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/ui.rs`: native
  lifecycle, early splash creation, readiness/handoff commands.
- `src-tauri/capabilities/splash.json`, `src-tauri/permissions/app.toml`,
  `src-tauri/capabilities/ui.json`: narrow command access; splash status reporting is
  restricted to the `splash` label.
- `ui/splash.html`, `ui/src/splash.ts`, `ui/src/splash.css`,
  `ui/src/splashState.ts`, `ui/vite.config.ts`: splash UI, theme, event ordering, and
  multipage build.
- `ui/src/App.tsx`, `ui/src/tauri.ts`: frontend-rendered handoff.
- `ui/tests/splash-state.test.js`, `ui/tests/boot-failure-jsdom.test.js`: splash state
  sequencing and failure/retry handoff coverage.
- `.tmp/3r3-splash/`: isolated acceptance config, harness, screenshots, and results.

## Verification

- `npm run test:ui`: 397 passed, 0 failed (includes splash-state and boot failure/retry
  coverage). Some existing jsdom/CodeMirror diagnostics were printed but did not fail
  tests.
- `npm run test:rust -- --workspace`: 429 passed, 0 failed (353 library tests and 76
  integration tests).
- `npm --prefix ui run build`: passed; emits `splash.html` and the main UI.
- `cargo tauri build --debug --no-bundle --config .tmp/3r3-splash/tauri.conf.json`:
  passed, followed by the isolated-identifier guard.
- Native Windows run: splash and main WebView targets both present at first inspection;
  splash visible while main top-level window hidden; subsequent inspection showed main
  shell ready, no horizontal overflow, and settings bytes/hash/mtime unchanged.
  First CDP inspection was 0.69 seconds after process launch (instrumentation latency,
  not a claim about first pixel). See `inspection.json`,
  `targets-at-first-cdp.json`, `windows-at-first-cdp.json`, `splash-native.png`, and
  `main-native.png` under `.tmp/3r3-splash/`.

The acceptance build uses `com.neelima.splash3r3acceptance` and a disposable workspace
to avoid touching normal settings or workspace data. The harness retains its evidence
and isolated profile for review.

## Limitations

- The frontend reports only the meaningful startup stages available today; native
  initialization has one broad initializing phase rather than per-service progress.
- If native setup fails before the UI is created, recovery is close/relaunch rather
  than retry in place.
- Theme variants that require frontend-only custom tokens may remain on the dark
  splash palette until the main UI is shown.
- This is a 3R-3 implementation and acceptance record only; no 3R-4 work was started.

## Follow-on startup/mode-selection requirements (planned, not implemented in 3R-3)

The upcoming mode-selection checkpoint should show one daily motivational or
inspirational quote on the screen where users choose Coding Mode or Study Mode. Use
one shared quote per local calendar day across both modes. Retrieve it dynamically from
an external quote source or managed remote feed; do not ship a hardcoded quote
collection. Keep retrieval behind a source abstraction, separate from the selection UI,
and cache the quote locally. Refresh no more than once per local day and deduplicate
requests across rerenders/navigation. Quote retrieval must not block startup or mode
selection. On refresh failure use the previous cached quote; with no cache, hide the
quote area. Show author and source attribution when available; never fabricate a quote
or attribution. Avoid new dependencies and API credentials unless separately approved.
The design must be minimal and distinct from the two mode choices, work in dark, light,
pure-dark, and custom themes, and fit the Verde system without a large card.

At startup/mode selection, check connectivity and, when no internet is available,
clearly tell the user to connect to the internet first or choose/use a local model.
This notice must not prevent access to a local-model path. Keep quote retrieval and
connectivity UX out of the 3R-3 splash implementation; quote source, refresh, cache,
attribution, offline and failure behavior must be decided/documented in the appropriate
mode-selection checkpoint. The splash eyebrow was changed from “LOCAL-FIRST AI
WORKSPACE” to “AI WORKSPACE”; no “local first” claim remains in its visible message.

## Worktree safety

The worktree was already dirty before this phase. Existing changes and prior `.tmp/`
evidence were preserved. Nothing was staged, committed, pushed, reset, cleaned, stashed,
or branch-switched. The isolated acceptance process/profile and evidence are retained.

## Shutdown verification and final review (2026-11-17)

Shutdown is now an idempotent terminal lifecycle transition. The first close/destroy
handler to call `StartupLifecycle::begin_shutdown` owns cleanup and app exit; later
handlers do nothing. It invalidates pending handoff, so late boot/readiness updates
cannot reveal the main window. Terminal sessions are killed before exit. There is no
tray or configured background-running mode. App exit terminates the adapter watcher
thread and native-host async task with the process.

| Native scenario | Result |
| --- | --- |
| Splash close at “Opening Neelima” (native setup completed; main WebView being prepared) | Real splash button click exited the isolated PID; zero remaining CDP targets; settings unchanged. |
| Splash close during `ui_boot` at “Loading application state” (4,000 isolated history fixtures to hold the phase open) | Real splash button click exited the isolated PID; zero remaining CDP targets; settings unchanged. |
| Close races the readiness handoff | In one run the handoff won before the close click was processed; the visible main UI remained, rather than a hidden process. The main Close control then exited it. |
| Main Close after handoff | Real titlebar Close button exited the isolated PID; zero remaining CDP targets; settings unchanged. |
| Single native `WM_CLOSE` to the main “Neelima” HWND after readiness | Process exited. |

Evidence is retained in `.tmp/3r3-clean-shutdown/`: isolated profile manifest and
identifier guard, startup-phase screenshots/JSON, main screenshot/JSON, settings
hash/mtime checks, single-window `WM_CLOSE` target list, and process-exit records. The
separate profile identifier is `com.neelima.splash3r3shutdown`; the older 20,000-entry
fixture under `.tmp/3r3-splash/` was left untouched.

The earlier `windows.ps1 -CloseVisible` probe broadcast `WM_CLOSE` to every visible
process-owned HWND, including WebView2 helper/child windows, and produced a hidden
process. That broadcast was not a single app-window close and was not equivalent to
the actual UI close control. Repeating against only the titled Neelima main HWND exited
cleanly. No tray behavior or intentional hide-to-background setting was found.

Focused verification after the shutdown change: `cargo test --manifest-path
src-tauri/Cargo.toml --lib startup::tests` (4/4),
`cargo test --manifest-path src-tauri/Cargo.toml --test ui_command_acl` (2/2),
`node --test ui/tests/boot-failure-jsdom.test.js ui/tests/splash-state.test.js
ui/tests/boot-gate.test.js` (18/18), isolated debug Tauri build and identifier guard
passed. The focused UI rerun includes existing boot retry and splash projection tests;
the earlier full 397-test UI suite and 429-test Rust suite remain documented above.

The splash button cannot be clicked while synchronous native setup has blocked the
WebView event loop; “Opening Neelima” is the earliest rendered/clickable stage observed.
Final review accepted 3R-3 on 2026-11-17 with this limitation documented.
