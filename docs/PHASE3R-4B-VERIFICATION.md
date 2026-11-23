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
