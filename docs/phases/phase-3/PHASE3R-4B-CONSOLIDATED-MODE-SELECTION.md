# Consolidated phase record

The complete source reports are preserved below.

---

## Source record: PHASE3R-4B-MODE-SELECTION.md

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


---

## Source record: PHASE3R-4B-VERIFICATION.md

# Phase 3R-4B — Focused Code Review and Verification

**Status:** Accepted 2026-11-18 — implementation verified; native transition evidence supplied by 3R-4E  
**Scope:** Review and focused verification of the existing 3R-4B implementation only. No production code was changed.

## Preservation baseline and result

Before inspection, `git status --short` showed 57 modified tracked files and the existing set of untracked files, including `.tmp/`; `git diff --stat` reported 57 tracked files changed (10,528 insertions, 1,515 deletions), and `git diff --cached --stat` was empty. `.tmp/` contained **3,257 files**. These were treated as pre-existing user work and evidence.

After verification, the original worktree still has no staged changes, the same 57 tracked-file diff summary, and `.tmp/` still contains **3,257 files**. No files were staged, committed, pushed, reset, cleaned, or reverted. The Rust build/test was performed in a disposable copy under `%TEMP%`, excluding `.git/`, `.tmp/`, existing `target/`, and `node_modules/`; the copy included the changed and untracked source files needed by Cargo/Tauri. Cargo's generated schemas and test manifest sidecars therefore did not touch the original repository.

## Code-review findings

### No blocking code defect found in the reviewed mode-selection paths

- **Preference decoding and migration:** `src-tauri/src/settings.rs:29` deserializes `last_mode` through a JSON value and accepts only the strings parsed by `AppMode::parse`; missing values use the `Settings` default (`:175-176`, `:214`). Unknown strings, numbers, and objects become `None`, rather than failing deserialization of the `Settings` struct. The focused test confirms unrelated `theme` and `custom_theme` values survive these malformed preference values (`:518-534`).
- **Preference persistence:** `SettingsStore::set_last_mode` compares under the mutex and returns without saving an unchanged selection (`src-tauri/src/settings.rs:303-315`). For a changed value it clones the settings, saves first, and publishes the clone to in-memory state only after save succeeds. The general settings persistence failure test verifies this save-before-publish invariant (`:636-653`). The UI catches a failed preference command, reports that the preference was not saved, and still enters the requested mode (`ui/src/App.tsx:199-216`).
- **Coding state and mount ownership:** `App` leaves `activeMode` initially null and mounts `CodingExperience` only after `coding.mounted` becomes true. Thereafter it hides the existing root using `mode-surface-hidden`; it does not conditionally recreate the Coding component tree (`ui/src/App.tsx:232-255`, `ui/src/verde.css:1483-1492`). The mode switch records the existing `view` as `coding.lastRoute`; it does not call workspace-switch, task-stop, or terminal-kill commands (`ui/src/App.tsx:213-230`).
- **Task events and approvals:** the app keeps one boot/event controller at the shell level (`ui/src/App.tsx:112-170`). Task-scoped events still pass through task-ID validation and buffer only during the current start handshake (`:340-380`). Chat/approval UI remains in the hidden Coding subtree, and `ApprovalAnnouncer` remains mounted at the shell (`:239-260`). Both the selection and Study surfaces expose “Return to Coding” when activity or approval is present (`ui/src/components/ModeSelection.tsx:24-31`, `StudyMode.tsx:29`). The decision controls are therefore available on return; the hidden subtree itself is not interactable while hidden.
- **Provider overlay:** leaving Coding explicitly requests the existing provider child surface to return to chat visibility without closing its session (`ui/src/App.tsx:217-221`). The provider visibility effect is gated on Coding being active and derives provider visibility from the existing route/auth state (`:176-181`). Provider-login events update that state without opening the overlay directly (`:473-478`). This is coherent by inspection, but transition timing is not covered by a mounted test; see the integration gap below.
- **Terminal:** `TerminalPanel` is rendered unconditionally within `CodingExperience` and receives visibility as a prop (`ui/src/App.tsx:274-305`). The existing component documents and implements visibility separately from terminal/session ownership; mode switching does not call `ui_terminal_kill`. No terminal recreation was observed in the reviewed switch path.
- **Study authority and window controls:** Study exposes only local mode-navigation and window-control handlers (`ui/src/components/StudyMode.tsx:7-29`, `ModeWindowControls.tsx:3-23`); no Study tool action or command is present. Selection and Study both include native minimize/maximize/close controls. The `Change mode` actions in those surfaces are local callbacks.
- **Boot and shutdown:** mode selection is rendered only after the existing boot state is loaded and absent a boot error (`ui/src/App.tsx:232-255`). The changes do not replace the startup controller, boot retry path, startup handoff, or native shutdown handler. Full lifecycle behavior remains for native acceptance in 3R-4E.

### Low-severity test coverage limitations

1. The settings suite directly tests valid `study` deserialization and persists `AppMode::Coding`, but does not explicitly deserialize the JSON string `"coding"` (`src-tauri/src/settings.rs:518-547`). The implementation's parser accepts it, and persistence uses the same enum, but a direct serialization round-trip assertion would make the stated compatibility check more complete.
2. The failed-save test exercises `SettingsStore::set`, not an injected failure through `set_last_mode` itself (`src-tauri/src/settings.rs:636-653`). The setter's code uses the same save-before-publish ordering; direct failure coverage for that method is absent.
3. The frontend tests cover pure session/event/activity helpers, not a mounted `App` or transition among the actual mode surfaces. Thus the combined claims around one-time Coding mount, Preact subscription retention, active approval controls, provider WebView timing, terminal instance retention, and restored Coding view are supported by code inspection but not end-to-end UI evidence.

No production behavior issue requiring a code change was identified. The integration limitations are acceptance gaps, not proof of a defect.

## Rust settings tests

Build side effects were inspected first. `src-tauri/build.rs` runs `tauri_build::try_build`, which can generate Tauri artifacts; the repository's `scripts/test-rust.mjs` also writes Windows sidecar manifests next to compiled test binaries. For that reason, the focused suite ran only in the disposable copy with a separate Cargo target directory.

Exact command, run from the copied `src-tauri/` directory:

```powershell
$env:CARGO_TARGET_DIR = '<disposable-copy>\isolated-cargo-target'
node ..\scripts\test-rust.mjs --lib settings::tests
```

Result: **12 passed, 0 failed, 0 ignored; 344 filtered out.** This includes `invalid_last_mode_is_ignored_without_losing_other_settings`, `repeated_last_mode_selection_does_not_save_again`, `failed_save_does_not_publish_new_settings_in_memory`, and the existing settings migration/validation cases. The `coding` JSON deserialization and direct `set_last_mode` failure assertions noted above are not separately present in the current tests.

## Frontend verification

Exact commands run against the original source; these tests/typechecking do not write repository build outputs:

```powershell
node --test ui/tests/mode-state.test.js ui/tests/motion-css.test.js
ui/node_modules/.bin/tsc --noEmit -p ui/tsconfig.json
```

Results: **14 tests passed, 0 failed**; TypeScript check **passed**. The six mode-state cases cover initial selection state, normalization, separate state and route retention, stale task-event rejection, start-handshake buffering, and background activity classification. They do not mount Preact components or exercise Tauri WebView behavior.

## Security boundary review

`ui_mode_set_last` label-checks the caller, parses only `coding` or `study`, and persists only the presentation preference (`src-tauri/src/ui.rs:1031-1043`). It exposes no workspace, task, filesystem, provider, terminal, or approval authority. The command is registered in `src-tauri/src/lib.rs:111` and added to the UI permission list in `src-tauri/permissions/app.toml:23`.

No Study action or command was added. Existing UI command guards and ACLs remain in place. The implementation report correctly records that the main `ui` WebView retains its existing Coding command grants while Study is visible; this is not mode-based authorization. **Before Study gains any action, add and test Rust-side capability/session ownership validation.**

## Behavior deferred to 3R-4E native acceptance

The full native/WebView2 suite was not run here. 3R-4E must exercise:

1. Successful boot/handoff lands on mode selection, with neither mode auto-entered; window controls work on selection.
2. Coding → Study → Coding preserves the Coding route, editor/draft state, and does not remount Coding or duplicate event subscriptions.
3. While a Coding task runs in the background, task events continue updating; selection and Study show a return path.
4. While an approval is pending in the background, it is not approved or dropped, and its existing decision UI is actionable after returning to Coding.
5. An open terminal remains the same live PTY across Coding → Study/selection → Coding; verify it is not killed or recreated.
6. Provider login/session visibility is hidden over Study/selection and restored correctly on return to Coding, including transitions during a login-required event.
7. Minimize, maximize/restore, close, and normal native shutdown work from selection and Study; startup failure/retry and shutdown behavior remain unchanged.

## Disposition

At review time, no blocking defect was found by code review. Focused Rust settings tests passed 12/12, focused frontend tests passed 14/14, TypeScript passed, and the command ACL binary had previously passed 2/2. **3R-4B was left unaccepted** because mounted/native mode-switch transitions were still unverified; the required coverage was assigned to 3R-4E. Retain the documented per-mode authorization prerequisite before any Study action is introduced.

## Acceptance record — 2026-11-18

3R-4B is **accepted**. 3R-4E exercised the native transitions this review deferred: selection on boot with neither mode auto-entered, Coding ↔ Study/selection switching while a provider task ran, task and pending-approval retention across the switch, provider WebView visibility (visible in Coding, hidden — not destroyed — in selection, visible on return), restored Coding state, and native window controls. The execution-check panel's native confirmation and browser-bridge approval were explicitly kept outside this checkpoint: bridge approval has no shipped transport and was moved to its own future integration checkpoint, and the panel is an execution-check item tracked under 3R-4E. The per-mode authorization prerequisite stands before Study gains any action.

No production code changed for this acceptance. Status: **Accepted**; 3R-4E remains **partial** solely because the corrected execution-check panel has not been observed natively.
