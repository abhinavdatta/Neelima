# Phase 3R-1 Audit — Startup Architecture and Initialization Lifecycle

Date: 2026-11-17
Status: audit only. **No source file was changed.**
Method: read the actual startup path in both layers, then verify the one behaviour that
can be proved natively (see §3.1). Nothing below is inferred from a screenshot.

---

## 1. Current startup sequence

### Rust — `run()` setup (`src-tauri/src/lib.rs`), before any window exists

1. Plugins: single-instance (first, so it wins the hotkey race), dialog, opener,
   global-shortcut with the emergency-stop handler.
2. Resolve config/data dirs and create them; `app_log::init(data_dir)`.
3. `SettingsStore::load(config_dir)` — **synchronous disk read**, and on invalid JSON it
   renames the file to `settings.corrupt-<uuid>.json`, logs, and loads defaults
   (`settings.rs::load`). No write on the happy path.
4. `app.manage(...)` for ~12 state objects (settings, workspace slot, bridge hubs,
   request registry, action ledger, history store, relay slot, active agent, checkpoint
   gate, terminal state).
5. `native_host::start_native_host_server(handle)` — IPC server for the browser
   extension.
6. Adapters: `load_all(&adapter_dir)` then `spawn_watcher(...)` (filesystem watcher).
7. `WindowBuilder::new("main")` — 1280×800, min 900×560, `decorations(false)`,
   **no `visible(false)`**, so the empty window appears as soon as it is built.
8. `window.add_child(WebviewBuilder::new("ui", WebviewUrl::App("index.html")))` at a
   fixed `LogicalSize(1280, 800)`.
9. Register the emergency-stop hotkey; on failure write `app_log` and emit
   `agent::EVT` `{"kind":"notify"}` — **at this point the UI has not loaded.**
10. Window events: `Destroyed` → kill terminals; `Resized` → resize/reposition the `ui`
    webview to the new window size.

### UI — `ui/src/main.tsx` → `App` mount effect (`ui/src/App.tsx`)

`render(<App/>, …)` runs immediately; there is no boot gate, splash or placeholder.

The mount effect (`useEffect(..., [])`) does, in order:

1. `cmd.settingsGet()`
2. `cmd.workspaceList()` → picks `active`
3. `cmd.workspaceUse(active.id)` — on failure it clears the active workspace and toasts
   `Saved project folder is unavailable`
4. `Promise.all([adaptersList, providersList, historyTasks])`
5. `inferPreferredProvider`
6. **`await listen("evt", handleEvent)`** — the event channel is subscribed *last*
7. `cmd.syncViewport()`; `window.onResized` → `syncViewport`

Theme is applied by a separate effect keyed on `s.settings?.theme`. Until step 1
resolves, `settings` is `null`, so `document.documentElement.dataset.theme` is never set.

## 2. What the UI looks like during that window

`ui/index.html` is bare — `<div id="root">`, one module script, no inline background, no
`data-theme`. `ui/src/verde.css` defines the **light** palette on `:root` and switches on
`[data-theme="dark"]`. So before step 1 resolves, the shell is mounted using the light
token set regardless of the saved theme, then flips.

## 3. Findings

### F1 — Every launch rewrites `settings.json` (measured, reproducible)

`ui_workspace_use` (`src-tauri/src/ui.rs:129`) always ends with
`settings.patch(|st| st.active_workspace_id = Some(id))?`, and `SettingsStore::patch`
(`settings.rs`) unconditionally calls `save()` → temp file + rename. The UI calls
`workspaceUse(active.id)` on **every** start, even when it is already the active project.

Measured on the isolated acceptance profile (`com.neelima.ckptacceptance`), two launches
with no settings change in between:

| | bytes | sha256 (prefix) | mtime |
|---|---|---|---|
| launch 1 | 1251 | `95a3ceb8363d1b45` | `08:30:46.443Z` |
| launch 2 | 1251 | `95a3ceb8363d1b45` | `08:31:21.555Z` |

Same bytes, new mtime: the file was rewritten. Impact: any "settings file is read-only /
locked / on a slow profile" environment produces a startup error or a pointless write;
backup and sync tools see a change on every launch; and it explains the earlier
acceptance incident's 13:14 rewrite of the shipping `settings.json` — same value written
back, content inspected and unchanged, but bytes/mtime rewritten.

### F2 — The first paint uses the light palette, then flips to the saved theme

No `data-theme` until `settingsGet` resolves (step 1), and the window is visible from
creation. On a dark or pure-dark installation the user sees a light shell for the
duration of at least one IPC round trip plus Preact's first render.

Not measured: an injected pre-document observer was attempted
(`.tmp/3q4d-final-verification/boot-measure.js`) but did not run; first-paint values were
collected (`~96–120 ms`) without a theme timestamp. The exposure window is therefore
**unquantified**, and measuring it belongs to the 3R-1 implementation, not to this audit.

### F3 — Event subscription depends on four startup RPCs completing

`listen("evt", handleEvent)` is step 6. Anything emitted before it is dropped. Two
concrete cases:

- A hotkey registration failure is emitted in Rust setup (step 9 above), long before the
  listener exists. The user only ever sees it in `neelima.log`.
- If any of `settingsGet` / `workspaceList` / `workspaceUse` / the `Promise.all` trio is
  slow or hangs (a large history index, a network-mapped workspace), the channel stays
  unsubscribed for that whole time — approvals and transcript events in that period are
  lost, not queued. `earlyTaskEvents` in `App.tsx` buffers *task-scoped* events between
  `taskStart` and `task-started`; it does not cover startup.

### F4 — Initialization is synchronous before the window is built

Settings load, adapter enumeration and the native-host server all run in `setup` before
`WindowBuilder`. On a cold or slow disk there is no window at all — not even an empty
one — and no progress surface. This is the natural place a splash has to live, and it
also means a slow adapter directory delays first window.

### F5 — First-run and no-workspace states have no dedicated surface

With zero workspaces the normal shell renders and the home view is shown; there is no
explicit "choose a folder" gate, no distinction between "first run" and "user removed
every workspace", and no startup state for "saved workspace path no longer exists"
beyond a warning toast from step 3. Window geometry (size/position) is not persisted
either — every launch opens 1280×800.

### F6 — Startup ordering has no test coverage

No test asserts that settings load before the theme is applied, or that the event
listener exists before any event can be emitted. The only startup-adjacent test stubs are
`settingsGet → null` in two composer tests. Any 3R refactor of this path is currently
unprotected.

## 4. Smallest useful 3R-1 scope (proposal)

Ordered by risk reduction per line changed:

1. **Subscribe first, then initialize.** Register `listen("evt")` before the startup
   RPCs and buffer events until state is hydrated — removes F3 entirely.
2. **One boot command.** Replace the four-call chain with a single `ui_boot` returning
   settings, workspaces, active id, adapters, providers and tasks. One round trip, one
   deterministic order, no partial state.
3. **Remove the unconditional settings write.** Patch only when
   `active_workspace_id` actually differs (F1). This is also the only finding here that
   touches persistent user data, so it should be its own reviewed change.
4. **Theme before first paint.** Either seed `data-theme` from a value available before
   the RPC (a small boot marker written at shutdown/last save) or hold the window/overlay
   until `ui_boot` returns. Decide which, because (a) and (b) differ in user-visible
   behaviour.
5. **Splash / ready gate + workspace selection.** `visible(false)` at build, show when
   boot resolves or when a bounded timeout expires with an explicit error state; first-run
   and missing-path states become explicit surfaces.
6. **Regression tests** for 1–4 (ordering, no-write-on-unchanged, theme pre-seed).

## 5. Out of scope for 3R-1

Rail/settings/composer visuals, provider architecture, approval semantics, checkpoint
system, terminal lifecycle, motion policy, new dependencies.

## 6. Open questions before implementation

- Should the window stay hidden until boot resolves (splash as window) or appear
  immediately with an in-app splash overlay? The former avoids any light flash, the
  latter avoids a blank desktop for slow starts.
- Is removing the unconditional `settings.json` write acceptable in this checkpoint, or
  should it be split out as its own change?
- Does 3R-1 include the workspace-selection surface, or is that 3R-2? The two share the
  boot state, so doing them together is cheaper but larger.
- Should window geometry be persisted as part of 3R-1? It affects where a splash appears.

## 7. Evidence

- Code: `src-tauri/src/lib.rs` (`run` setup), `src-tauri/src/settings.rs` (`load`,
  `patch`, `save`), `src-tauri/src/ui.rs:129` (`ui_workspace_use`), `ui/src/main.tsx`,
  `ui/index.html`, `ui/src/App.tsx` (mount effect, theme effect), `ui/src/verde.css`
  (`:root` light palette, `[data-theme="dark"]`).
- Measured: `.tmp/3q4d-final-verification/` — two-launch `settings.json` bytes/mtime
  comparison, `boot-measure.json` (partial: first paint only),
  `setup-boot.log` (isolated build + guard + launch).
- Not measured, stated as such: theme-flash duration, cold-boot time to first window,
  behavior with a network-mapped workspace, and a hung `historyTasks`.
