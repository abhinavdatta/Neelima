# Phase 3R-4E — Execution-Panel Retest Procedure

**Status:** Prepared, not run. 3R-4E remains partial until this produces native evidence.
**Purpose:** confirm one thing only — that a successfully written **hyphenated** filename is
reported as verified by the execution-check panel, rather than being tokenized into a shorter
name and reported `UNVERIFIED`.

This procedure deliberately does **not** repeat approval, mode-switch, provider-visibility,
terminal or any other 3R-4E scenario, and it does not change product code.

## Prerequisites

1. **A fresh, responding provider chat.** The embedded ChatGPT page must be on a normal
   conversation that has answered recently — not a Search results page, an error state, or a
   chat with a pending turn. Do not warm it up by sending more messages through Neelima; that
   adds to normal provider history. The retest itself is the probe, and a non-answer is
   **inconclusive**, not a product failure.
2. **The already-authorized normal profile.** The normal WebView2 profile carries the provider
   session. No `WEBVIEW2_USER_DATA_FOLDER` override, no credential or cookie copying.
3. **Current build.** `cargo build` in `src-tauri/` from the current source (the tokenizer fix is
   in `agent.rs`). The debug binary serves the embedded UI from `ui/dist`; no Vite server is
   needed unless the build is configured differently.
4. **Quiet machine.** No Neelima process running, no CDP listener on `127.0.0.1:9223`, and
   `full_access` permission mode (the check must not depend on an approval).
5. **Disposable workspace.** An empty directory under `%LOCALAPPDATA%\Temp`, with no unrelated
   files. The script refuses a non-empty workspace other than `.neelima/`.

## Steps

Run from the repository root. `setup.js` refuses to overwrite a previous baseline unless
`--force` is passed, so archive old evidence first.

```bash
# 1. New disposable workspace and exact settings backup
ws="$LOCALAPPDATA/Temp/neelima-3r4e-panel-retest-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$ws"
node .tmp/3r4e-panel-check/setup.js "$ws"
# records settings-before.json, settings-before.sha256 and workspace.json

# 2. Build if the binary predates the fix
(cd src-tauri && cargo build)

# 3. Launch the normal profile with CDP (no permission change)
powershell -NoProfile -ExecutionPolicy Bypass -File .tmp/3r4e-panel-check/launch.ps1

# 4. Preflight: mode, workspace, permission, no running task. Sends nothing.
node .tmp/3r4e-panel-check/retest.js preflight

# 5. The actual check: click Coding, type the prompt, send once, wait up to 8 minutes
node .tmp/3r4e-panel-check/retest.js
# optional: RETEST_TIMEOUT_MS=600000 node .tmp/3r4e-panel-check/retest.js

# 6. Close the app through its window, then restore settings and verify the hash
node .tmp/3r4e-panel-check/restore.js
```

Do not click **Capture current reply** repeatedly while waiting; the runner polls the transcript
itself. If the run is inconclusive, stop and wait for another fresh provider conversation rather
than resending immediately.

## Exact pass / fail criteria

The prompt asks for one file, `hyphen-panel-check.txt`, containing exactly
`neelima execution panel check.` and nothing else. The runner records
`.tmp/3r4e-panel-check/retest-result.json` and a screenshot.

| Outcome | Exit | Conditions (all must hold) |
|---|---|---|
| **PASS** | 0 | One write to `hyphen-panel-check.txt`; the execution-check row reads `Execution check: verified against recorded file operations — hyphen-panel-check.txt`; the row contains no `unverified`; the workspace file exists with exactly the requested bytes |
| **FAIL** | 1 | An execution-check row exists but reports the hyphenated file as unverified, or names a truncated token (e.g. `panel-check.txt`), or the file is missing / not byte-exact. This means the fix is ineffective or incomplete |
| **INCONCLUSIVE** | 2 | No execution-check row before timeout, task stopped/failed, or the provider produced no assistant turn. No native pass may be claimed |
| **REFUSED** | 3 | Workspace not empty, not the active workspace, not `full_access`, a task already running, or the UI is unreachable. Nothing was sent |

The truncated-name check is `(^|[^-\w/])panel-check\.txt`, so the full name
`hyphen-panel-check.txt` is not mistaken for a truncation.

## Evidence to retain

- `retest-result.json` (outcome, execution-check line, file size and SHA-256, elapsed time)
- `retest-pass.png` or `retest-fail.png`
- the disposable workspace file and `.neelima/` metadata
- `settings-before.sha256` and the restored settings hash
- the app log's `[capture-miss]` / provider lines if the result is inconclusive

## Cleanup and isolation

- Close the app through its native control; confirm no `neelima` process and no CDP listener.
- Stop any dev server started for the run, using its recorded PID.
- Restore settings from `settings-before.json` and confirm the SHA-256 matches. Never edit the
  shipping profile by hand.
- Retain the disposable workspace and all `.tmp/` evidence; do not clean it.
- No staging, commit, push, reset, clean, stash or branch switch.

## Scope boundaries

This retest verifies only the corrected panel output for a hyphenated filename. It is not a
re-run of 3R-4E, not approval acceptance, not mode-selection acceptance, and not browser-bridge
acceptance (the bridge has no transport and remains deferred to its own checkpoint). A FAIL is a
concrete defect in the claim tokenizer path and should be reviewed before any code change; an
INCONCLUSIVE result is a provider-availability problem and does not justify a code change.
