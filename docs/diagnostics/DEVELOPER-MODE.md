# Developer Debug Mode, explorer rail and editor/mobile pass

Status: implemented in the working tree; not committed. All numbers below were
measured against the packaged debug binary (`target/debug/neelima.exe`) on
2026-12-10 with WebView2 `Edg/158.0.0.0`.

## Access

- `Ctrl + Shift + Alt + D` toggles the developer workspace. The three-modifier
  form is deliberate: `Ctrl+Shift+D` is a common browser/editor binding, so the
  extra Alt keeps Debug Mode out of ordinary shortcuts. The handler ignores
  repeat events, matches the physical `KeyD` code as well as the character (so
  a non-US layout or Shift's uppercase `D` cannot break it), calls
  `preventDefault`, and does not unmount the view beneath it; closing restores
  focus to the opener. It deliberately does not gate on `document.hasFocus()`:
  a background window never receives the keydown, while the native window can
  be focused with the DOM focus on its frame — the old gate made the shortcut
  silently do nothing in that state. The combination is printed in the panel
  header, in Settings → Developer, and at the bottom of Settings → About.
- Settings → Developer has the same entry points: Open Debug Mode, the shortcut
  reminder, the per-surface jump list, and the Animation Laboratory.
- The old hidden Settings click sequence for the Animation Laboratory is
  retired. The lab now has exactly one entry point, Settings → Developer.
- Debug Mode is closed by default. Nothing is mounted until one of those
  actions runs.

## Hiding and revealing the entry

Developer Mode keeps two independent states: availability (the panel and its
tools) and visibility (its Settings tab and the About shortcut card). Settings →
Developer → **Hide Developer Mode** removes both entry points while leaving the
panel, its diagnostics and its saved data intact. The exact shortcut
`Ctrl + Shift + Alt + D` is still the deliberate way back: it reveals the entry,
shows a confirmation toast and opens the panel. The hidden flag is persisted in
`localStorage` and survives a restart. The shortcut ignores auto-repeat and a
window that does not have focus.

## Main navigation auto-hide (Windows)

The main application rail — not the editor Activity Bar — auto-hides on Windows
desktop only. `usesAutoHideNavigation()` reads the runtime OS; viewport width,
display scale and window size never select it. The rail slides out with a
negative margin so the shell, titlebar and fixed status bar take the freed
column; `#app[data-nav-hidden]` is the single offset both fixed edges read.
Pointer at the window's left 8px reveals it, hover/focus/an open panel/an open
dialog keep it visible, and the delay is configurable in Application Settings →
Appearance (1/3/5/10/15/20 s or Never; default 3 s). Pin keeps it visible.
`Ctrl+B` toggles it for keyboard users. Android and iOS never get the edge
trigger, the pin control or the auto-hide timer; their floating bottom
navigation is selected by the runtime OS, not by a breakpoint.

## Architecture

| Area | Files |
| --- | --- |
| Panel | `ui/src/developer/DeveloperMode.tsx`, `developer.css`, `open.ts` |
| Collectors | `ui/src/developer/diagnostics/core.ts` — bounded rings for errors, events, interactions, IPC counts |
| Inspection | `ui/src/developer/diagnostics/inspect.ts` — element reports, layout scan, control audit, frame sampler, in-app checks |
| Menu bounds | `ui/src/developer/diagnostics/bounds.ts` and `ui/src/components/ui/Popover.tsx` |
| Shared motion | `ui/src/motion/*`, `ui/src/components/MotionLab.tsx` (developer-only) |
| IPC hook | `ui/src/tauri.ts` records invocation/failure counts; Rust stays authoritative for native work |

Collectors are installed once (`installDiagnostics`) and buffer with fixed
capacity, so a long session cannot grow unbounded. Diagnostics are read from the
live document, stylesheet scan, PerformanceObserver entries, and wrapper counts;
they are never seeded.

## Tabs and what each measures

- **Overview** — view, mode, theme, workspace, pending approvals, WebView
  version, viewport, session start, IPC calls/failures.
- **Diagnostics** — unhandled errors, rejections, console errors, failed
  resource loads, IPC failures, filterable by level and source.
- **Events** — DOM, Tauri and interaction events with pause/resume and detail.
- **UI inspector** — pick an element on the page; reports tag, classes, box,
  padding, margin, computed font and colours.
- **Buttons** — control audit over the rendered screen: accessible name, role,
  box, hover/press/focus selectors and coverage.
- **Context menus** — live menu reports: anchor, popup box, available space,
  max height, opening direction, scrollability and clipping.
- **Animations** — motion tokens, press scale, reduced-motion state, covered
  controls; opens the Animation Laboratory.
- **Performance** — real `requestAnimationFrame` sampling (FPS, mean/p95/worst
  frame, dropped frames) plus JS heap and long tasks where exposed.
- **Tests** — in-app checks grouped by layout, accessibility, menus and motion.
  A check that cannot be measured is reported `skipped`, never `pass`.
- **Security** — read-only facts the webview can verify (bridge opt-in, pending
  approvals, provider count, IPC failures, key-like localStorage names, origin).
- **Reports** — builds a JSON report (session, app, environment, diagnostics,
  layout, menus, control summary, checks) and offers copy/download.

## Context menu boundaries

`fitMenuPosition` measures the popup, compares it with the application viewport,
flips it above the anchor when there is no room below, shifts it horizontally,
and clamps its height with internal scrolling. It is shared by the workspace
file menu, tab/editor menus, composer menus, and the generic popover layer, so
the fix is not file-explorer-only.

Verified in the running app:

| Case | Result |
| --- | --- |
| Bottom-of-list file menu | inside viewport, 6/6 actions reachable |
| 300×180 viewport | popup 224×164 at 68,8; 6 actions, 3 visible, scrollable |
| Top-left / top-right / bottom-left / bottom-right anchors | all inside |
| Menu taller than the window | max height 686px, internal scroll |

A pre-fix screenshot was not preserved; the evidence is the measured geometry
above and the post-fix captures.

## Compact explorer rail

Collapsing the explorer now renders a 44px rail instead of a squeezed tree:

- expand chevron (first, always visible), hairline separator, Explorer icon;
- expanded header/title/search/tree unmounted from the collapsed state;
- editor width grows by the released width; measured 244px reclaimed;
- state preservation: selected doc, active tab, draft text (1037 chars), filter
  (`src`) and expanded folder (`src-tauri`) were identical before and after a
  collapse/expand round trip;
- the column animates its width with the shared `--motion-normal` token
  (measured `width 0.24s` on `.fw-explorer`), and the reduced-motion path sets
  the transition to `none`.

## Editor and phone layout

- CodeMirror editor adds line numbers, active-line and active-gutter states, a
  command toolbar (undo, redo, find, wrap, review-and-save) and the existing
  diff-gated save.
- Word wrap turns on by default below 720px; the toolbar can toggle it.
- The lazily-loaded view claims focus only when the editor is the obvious
  destination (`shouldClaimEditorFocus`): a dialog or control the user focused
  while CodeMirror's chunks load keeps focus, which removes the race where a
  cancelled close prompt could lose focus to the editor.
- At `390×844` the floating navigation no longer covers content: the shell
  reserves its band, so the editor footer and composer sit above it.
- Minimize / maximize / close are drawn by the operating system: the main
  window is created with native decorations, so the app renders no window
  buttons at any width and the UI webview holds no window-close/minimize/
  maximize capability. The OS close button still arrives as the same
  `CloseRequested` event the controlled shutdown already sequences.
- The composer capsule row wraps at phone width, keeping the provider chip and
  send button reachable instead of clipped at the right edge.
- Settings keeps its page/block entrance animation: measured 2 of 2 blocks
  animating on the first page and 4 after switching to Providers, with the
  reduced-motion path disabling it.

## Verification

Commands run against the final tree:

```text
cd ui && npx tsc --noEmit && npm run build      # pass
cd src-tauri && cargo build                      # pass
npm run test:ui                                  # 616 pass, 0 fail
node --test ui/tests/developer-diagnostics.test.js \
  ui/tests/context-menu-bounds.test.js \
  ui/tests/developer-access.test.js \
  ui/tests/platform.test.js                      # 20 pass, 0 fail
```

All four suites are part of `test:ui`, so a future run cannot silently skip
them. `developer-access.test.js` replaced the retired easter-egg suite and
asserts the single entry point, the three-modifier shortcut and the About hint.

Runtime drivers: `.tmp/motion-verify/drive-dev.mjs` (desktop: rail, menus,
shortcut, developer tabs, report) and `.tmp/motion-verify/drive-mobile.mjs`
(phone: home, chat, files drawer, menu, editor, settings, tasks). Evidence is in
`.tmp/motion-verify/dev-evidence.json` and `mobile-evidence.json`; screenshots
are in `.tmp/motion-verify/app-shots/`.

The 2026-12-10 navigation/developer pass used
`.tmp/nav-dev-verify-2026-12-10/nav.mjs` (auto-hide timing, delay, pin, shared
offset), `developer.mjs` (hide, About removal, shortcut reveal),
`developer-restart.mjs` (restart persistence) and `mobile-probe.mjs` (narrow
Windows, Android phone/tablet, iOS phone). Evidence is in the matching `*.json`
files and screenshots in `shots/`; the report copies live in
`docs/screenshots/`.

Latest measured results:

| Check | Result |
| --- | --- |
| Explorer rail | 44px wide, expand + Explorer controls, tree unmounted, editor gained 244px |
| File menu at the bottom of the list | box 173,457 224×239; viewport 1123×702; 6/6 actions reachable; last action hit-tests to the menu, not the status bar |
| File menu in a 300×180 window | box 68,8 224×164; 3 rows visible, 6 actions, internal scroll |
| Settings page motion | 2 of 2 blocks animating on open, 4 after switching to Providers |
| Phone editor | 23 line-number cells, `white-space: break-spaces`, no horizontal scroll, toolbar undo/redo/find/wrap/save |
| In-app checks | 6 pass, 0 fail, 1 skipped (no menu was open at that moment) |
| Old `Ctrl+Shift+D` | did not open the panel |
| Android user agent at 390px | 0 minimize/maximize/close buttons |
| WebView2 user agent at 1123px | 3 minimize/maximize/close buttons |
| About shortcut card | 4 keycaps (Ctrl, Shift, Alt, D), text names Settings → Developer |
| Retired lab sequence | 4 eyebrow clicks + storage note dispatched no unlock event |
| Windows auto-hide default | 3093 ms idle → hidden; shell 72→0, status bar 72→0 |
| Configurable delay | 10 s → 10057 ms; 1 s → 1014 ms; Never stayed visible |
| Pin | persisted `nav_pinned: true`, stayed visible past the 1 s delay |
| Hide Developer Mode | tab and About card removed; hidden flag `1`; toast shown |
| Shortcut while hidden | panel opened, flag cleared, "visible again" toast |
| Shortcut with DOM focus false | panel opened (the old `document.hasFocus()` gate blocked this) |
| Shortcut with uppercase `D` / Cyrillic `key` | both opened the panel via `event.code === "KeyD"` |
| Auto-hide delay save | 3000→10000 stored and reopened; toast "Navigation hides after 10 s."; restored 3000 |
| Restart with hidden entry | tab and About card absent; shortcut restored both |
| Narrow Windows 420px | desktop 72px rail, auto-hide/edge/pin/window chrome kept |
| Android phone | bottom navigation, no edge/pin/window chrome |
| Android tablet 1100px | navigation rail, no edge/pin/window chrome |
| iOS phone | bottom navigation, no edge/pin/window chrome |
| Errors during the 2026-12-10 drives | 0 exceptions, 0 console errors |

## Known limitations

- No Rust-side CPU/RAM or panic telemetry is surfaced. The frontend reports those
  as unavailable; adding them needs new audited Tauri commands.
- Security diagnostics are limited to what the webview can observe; capability
  files and the CSP header stay in Rust and are not read here.
- Repair proposals are not implemented as source rewrites. The panel never edits
  source; approved-repair workflow remains a design item.
- Reports download through the webview; there is no app-managed retention
  directory yet.
- `cargo` exposes no automated Rust test for the developer panel because the
  panel is frontend-only; cargo build is the compile check.
