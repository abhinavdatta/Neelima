# Browser extension integration status

## Current status

The source in [`browser-extension/`](../browser-extension/) came from the supplied `Neelima-Browser-Extension-v0.1.0.zip`. It is a plain JavaScript Manifest V3 extension with ChatGPT, Claude, Gemini, generic HTTPS, popup, options, and manual relay UI. The extension has no build/transpile step.

The Neelima side of the contract is **partially implemented** in this repository — the backend router and an in-app IPC listener exist, but the browser-facing host process does not:

- **Implemented — backend router.** [`src-tauri/src/browser_bridge.rs`](../src-tauri/src/browser_bridge.rs) validates a `tool.propose`, binds it to the workspace the user selected in Neelima (webpage-supplied task/workspace IDs are rejected), enforces the tool allowlist and the desktop permission mode, returns `awaiting_approval` when the mode requires a decision, and executes an approved call through the normal `tools::execute` path. Shell execution is not in the allowlist.
- **Implemented — in-app IPC listener.** [`src-tauri/src/native_host.rs`](../src-tauri/src/native_host.rs) runs inside the Tauri process and accepts local connections on a Windows named pipe (pipe name `neelima-native-host`, from `NATIVE_HOST_PIPE_NAME`) or a Unix domain socket at the same name in the app data directory. One frame is a 4-byte little-endian length plus JSON, capped at 256 KiB; it serves `bridge.status`, `bridge.capabilities` and `tool.propose`. `native_host::start_native_host_server` is called unconditionally during app setup ([`src-tauri/src/lib.rs`](../src-tauri/src/lib.rs)).
- **Not implemented — the Native Messaging host process.** There is no stdio host executable, no host manifest generator, no Chrome/Edge registry registration/removal script, and no pinned production extension ID. Chrome's `chrome.runtime.connectNative('com.neelima.browser_bridge')` therefore cannot reach the listener yet, and the popup reports a connection failure. The extension never touches local files itself.

Treat the router and listener as implemented-but-unreachable-from-the-browser until the host process ships.

## Extension package and install

Run `./scripts/package-browser-extension.ps1` on Windows PowerShell to create `dist/Neelima-Browser-Extension.zip` and its SHA-256 file. Extract the ZIP and load the extracted directory containing `manifest.json` using `chrome://extensions` or `edge://extensions` with Developer mode enabled.

The extension calls the Native Messaging host `com.neelima.browser_bridge` via `chrome.runtime.connectNative` ([`background.js`](../browser-extension/background.js)). The in-app listener exists, but the stdio host executable, host manifest, registry registration and pinned extension origin are still missing, so the popup reports a connection failure. The extension's permission-mode preference is not a backend setting: the desktop's mode remains the only authority.

## Sites and generic protocol

The bundled adapters recognize explicit `neelima-tool` fenced JSON or `<neelima-tool-call>` content and show a user-activated **Review in Neelima** button. Provider selectors are best-effort and may break when sites change. Generic integration requires the user to authorize one HTTPS hostname in Options and enable it on the active tab. Manual relay is available where DOM detection does not work.

Requests use protocol version 1 and these tool names: `list_dir`, `read_file`, `grep`, `glob`, `write_file`, `edit_file`, `move_file`, and `delete_file`. Request IDs must be UUIDs; the desktop, not the page, owns task and workspace identity. Example:

```json
{"version":1,"request_id":"0f8fad5b-d9cb-469f-a165-70867728950e","operation":"tool.propose","tool":"read_file","args":{"path":"README.md"}}
```

The extension adds site and origin metadata after explicit activation. Page content and the extension are untrusted; the backend independently validates schema, workspace, path, permission, approval, request idempotency, and result bounds. `docs/BROWSER-THREAT-MODEL.md` records the boundary requirements. `browser-extension/docs/NATIVE-HOST-PROTOCOL.md` separates the intended contract from measured implementation status.

## Existing Neelima facilities and missing integration

Neelima stores selected workspace folders, confines tools through `workspace.rs`, applies permission modes through `action::approval_required`, and records history/checkpoints. A proposal that reaches the in-app listener is routed through those facilities rather than a separate writer: the workspace is the one selected in Neelima, webpage-supplied task/workspace IDs are rejected, and the desktop's permission mode decides whether approval is needed before `tools::execute` runs. What remains missing is the transport hop from the browser — an authenticated stdio host, host manifest and registry registration for Chrome and Edge, a pinned production extension ID, and Windows end-to-end tests. Until those ship, the desktop workflow is the supported path.

## Security and operational limitations (current)

- **No peer authentication yet.** The named pipe / Unix socket is created with the process default security descriptor and no explicit client validation, so another local process that can reach it could connect. Do not treat the listener as an authenticated boundary until that hardening lands.
- **Starts unconditionally.** `start_native_host_server` runs at every app launch; there is no setting that disables browser integration.
- **Idempotency is in-memory only.** The decided-request ring holds 200 entries for the life of the process; a replay after an app restart is not deduplicated.
- **Approval is bounded.** A pending proposal waits 120 s for a decision, deliberately below the extension's 150 s transport budget, and is reported as a timeout rather than executed.
- **No shell tools.** The allowlist is `list_dir`, `read_file`, `grep`, `glob`, `write_file`, `edit_file`, `move_file`, `delete_file`; shell execution is never exposed by this protocol.
- **No native interoperability evidence.** The extension's tests are mocked Native Messaging tests; they do not prove Chrome/Edge registration or a real host connection.

## Build and verification

Run `node --test browser-extension/tests/*.test.js` for extension boundary validation tests. Check JavaScript syntax with `node --check` on extension `.js` files. Run Rust checks from the repository root with `cargo test --workspace`. These checks do not establish native host interoperability or Windows browser operation. See [`docs/BROWSER-TESTING.md`](BROWSER-TESTING.md) for what was and was not exercised.
