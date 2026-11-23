# Phase 3R-4B — Mode Selection UI and State Ownership

**Status:** Accepted 2026-11-18 — implementation verified; native mode-switch acceptance completed in 3R-4E; browser-bridge approval outside the boundary  
**Prerequisite:** 3R-4A architecture audit accepted  
**Scope:** Post-boot mode selection, remembered preference, session mode state, safe in-process switching  
**Excluded:** Quote service, connectivity checks/network changes, Study tools/documents, motion redesign, Phase 3S skills work, native acceptance

## Outcome

Neelima now opens the mode-selection surface after the existing successful `ui_boot` and native handoff. Coding and Study are choices inside the existing app/WebView; there is no second native window, boot request, provider client, or provider transport. First launch selects neither mode. Study is selectable but clearly says its study tools are not implemented.

The existing startup, `BootFailure`, retry, splash, and shutdown paths were left intact. The mode router is frontend-only presentation/session state; it is not represented as a security boundary.

## Mode selection and persistence

- `Settings.last_mode` is an optional `coding | study` preference, written only by the new guarded `ui_mode_set_last` command after an explicit choice.
- Rust `SettingsStore::set_last_mode` compares under its lock and skips the save for a repeated value. It returns before writing when the choice is unchanged.
- A custom tolerant deserializer maps unknown strings and other JSON value types to `None`; unrelated settings continue to load. A missing property remains backward compatible with existing settings files.
- `activeMode` is session-local frontend state and starts as `null` every launch. The persisted value never auto-enters a mode; it becomes a “Continue in …” choice beside the other mode.
- If preference persistence fails (for example, settings are read-only), the selected mode still opens for the current session and a warning explains that the preference was not saved.
- Coding's existing `view` remains in the Coding store and is copied into the mode session's `coding.lastRoute` when leaving/switching. Study has a separate state namespace (`route`, subject/document/session IDs), currently initialized to an overview with no IDs. These Study fields are not persisted and do not point at Coding workspaces.

## Surface and component ownership

`App.tsx` continues to own the single boot/event/theme shell. On successful boot it presents `ModeSelection`. Coding components are not mounted before first Coding entry. After entry, the Coding surface stays mounted but hidden while Study or selection is visible. This retains the existing Coding store, editor drafts, Chat/approval component state, terminal component, and subscriptions without migrating the large legacy Coding store in this checkpoint. Study renders its own small surface and does not mount the Coding sidebar, Composer, file explorer, chat, terminal, task history, or coding tools.

The Study surface has a Change mode control and communicates that textbook libraries, notes, question banks, and study sessions are not available. It contains no nonfunctional feature buttons. The selection and Study surfaces include native minimize/maximize/close controls because the main window is undecorated. Styling uses Verde variables so it follows saved light, dark, pure-dark, custom, and system theme tokens.

## Active Coding work and event handling

The current Rust agent task executes independently of the visible Preact surface, so a mode switch does not call stop, change workspaces, or dispose its task. Coding remains mounted after its first entry. Existing task-scoped event handling continues to update only the Coding store and validates the task ID; late events for an older/different task remain ignored. Events arriving during a Coding start handshake remain buffered until `task-started` confirms ownership.

When a task continues or has a pending approval/browser-bridge approval, both mode selection and Study show a persistent status with “Return to Coding.” The pending approval card and its decision controls remain mounted in Coding and are available immediately on return. The task can wait for a decision while Study is visible; it is not auto-approved or stopped. Provider-login events update Coding's provider route but no longer open a provider child-WebView over Study/selection. Returning to Coding activates the existing provider visibility effect. Leaving Coding hides (does not close) the provider child surface.

The terminal component remains mounted with the Coding surface and mode switching does not call `ui_terminal_kill`; native process shutdown continues to own terminal cleanup. Coding state is retained for this process lifetime. Durable transcripts continue to use the existing Coding task history; Study does not write to or read that schema.

## Security boundaries and limitations

The only new Rust command persists an enum-constrained presentation preference and still passes the existing `ui` WebView label guard. It does not execute tools, expose workspaces, or authorize task actions. No Study tool or command was added. Existing workspace confinement, task approval, command ACL, browser bridge, and native terminal controls remain unchanged.

**Limitation:** the `ui` WebView still has the app's existing Coding command grants while Study is visible. This is not a new bypass—mode is not security—but it means the application does not yet have per-mode Rust capability enforcement. Study currently exposes no Coding command UI or actions. Before any Study action is introduced, add Rust-side capability/session ownership validation and test it; never rely on route visibility alone. Current task events use Coding's existing stable task ID rather than a new backend `mode` field; this is sufficient while only Coding can start tasks, but a future shared multi-mode AI runtime must add explicit session/mode ownership at the Rust request/event boundary.

Other limitations: Study state is only a minimal in-memory namespace, not a document/session system; mode preference is last-selected, not a remembered current session; Coding `lastRoute` and all editor drafts remain process-local; switching while a task waits for approval pauses progress naturally until the user returns to Coding.

## Files changed

- `src-tauri/src/settings.rs` — tolerant `last_mode` deserialization, defaults, atomic idempotent preference persistence, focused migration/idempotence tests.
- `src-tauri/src/ui.rs`, `src-tauri/src/lib.rs`, `src-tauri/permissions/app.toml` — guarded preference command and UI capability grant; no mode authorization API.
- `ui/src/types.ts`, `ui/src/tauri.ts` — frontend preference typing and command wrapper.
- `ui/src/modeState.ts`, `ui/src/App.tsx` — session-local mode controller, state retention, task-event disposition, and deferred provider overlay effects.
- `ui/src/components/ModeSelection.tsx`, `StudyMode.tsx`, `BackgroundCodingNotice.tsx`, `ModeWindowControls.tsx` — selection, honest Study placeholder, background Coding return path, and undecorated-window controls.
- `ui/src/components/TitleBar.tsx`, `ui/src/verde.css` — discoverable mode switch and token-based surfaces.
- `ui/tests/mode-state.test.js` — deterministic mode/session/event/activity tests.

No package/dependency changes, network calls, quote content, Study tools, generated schemas, or `.tmp/` evidence were added by this checkpoint.

## Verification and remaining checks

Executed safely without writing repository build outputs:

- `node --test ui/tests/mode-state.test.js ui/tests/motion-css.test.js` — **14 passed, 0 failed** (6 mode-state and 8 existing motion-policy regressions).
- `ui/node_modules/.bin/tsc --noEmit -p ui/tsconfig.json` — **passed**.
- Existing `target/debug/deps/ui_command_acl-08af94ed29ef6241.exe --nocapture` — **2 passed, 0 failed**. This prebuilt ACL test binary reads the current Rust command registration and permission TOML; it did not compile or regenerate files.

The Rust settings tests were added but not run. Cargo/Tauri compilation was not run because its build process can regenerate schema/build artifacts in the already dirty repository; no isolated Cargo target/profile was prepared for this checkpoint. No native/WebView2 build or acceptance run was performed. Run the settings unit tests in a disposable build environment before acceptance. The focused UI tests cover pure session/task routing rules, not a mounted native end-to-end mode switch. A recursive `rustfmt --check` surfaced a pre-existing formatting-only difference in untouched `src-tauri/src/ui.rs:3873`; the targeted check with child modules skipped passed for the changed settings/lib files, and no formatter was applied.

No test, build, or code path wrote to `.tmp/`; its pre-check inventory contained 2,548 files. No files were staged, committed, or pushed.

## Deferred checkpoints

3R-4C remains gated on approval of the quote-feed owner/endpoint, content licensing/attribution, privacy disclosure, and external-network policy. 3R-4D owns motion-system refinement. 3R-4E owns native startup-to-mode-switch acceptance. Study documents, indexing, sessions, questions, exam workflows, citations, exports, and per-mode Rust capabilities remain future scope.
