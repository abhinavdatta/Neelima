# Neelima — Detailed Security Bug Report

**Date:** 2026-11-23
**Owner:** Abhinav Datta
**Reviewed commit:** `ee650b3` (`checkpoint/3s4b-closure`)
**Companion document:** [`SECURITY-BUG-LOG-2026-11-23.md`](SECURITY-BUG-LOG-2026-11-23.md) — the triage log.
This report expands every entry in that log into a standalone explanation.

**Method.** Static inspection of the Rust backend, the Preact UI, the Tauri
configuration and ACL, the browser extension and the native-messaging host.
Three findings (SEC-001, SEC-023, SEC-026) were additionally verified by running
the built application on this machine and exercising the components directly.
Where a section says "confirmed at runtime", that was executed here; where it
says "static", it is code-reading evidence only. Nothing in this report is a
guess dressed as a fact: assumptions are marked **Assumption**.

**Severity buckets.**

| Bucket | Meaning |
|--------|---------|
| CRITICAL — immediate | Exploitable or trust-breaking now, on a normal install, with no unusual preconditions. Fix before any further feature work. |
| CRITICAL — before release | Not a remote emergency, but shipping without it is indefensible. Fix before distribution. |
| MODERATE | Real weakness with a meaningful precondition, or a missing hardening layer that becomes important as features grow. |
| IGNORED | Worth recording, not worth blocking on. Fix opportunistically. |

---

## Table of contents

1. [How to read a finding](#1-how-to-read-a-finding)
2. [Summary table](#2-summary-table)
3. [CRITICAL — must fix quickly](#3-critical--must-fix-quickly)
4. [CRITICAL — must fix before release](#4-critical--must-fix-before-release)
5. [MODERATE](#5-moderate)
6. [IGNORED](#6-ignored)
7. [Architectural findings (foundations)](#7-architectural-findings-foundations)
8. [Consolidated fix sequence](#8-consolidated-fix-sequence)
9. [Files that must be updated](#9-files-that-must-be-updated)
10. [Verification matrix](#10-verification-matrix)
11. [Limits of this report](#11-limits-of-this-report)

---

## 1. How to read a finding

Every finding uses the same shape:

- **Where** — the exact file and line that creates the behaviour.
- **How it works** — the mechanism, step by step, as the code actually runs.
  This is the part that matters for judging the fix: a fix that does not break
  the mechanism is not a fix.
- **Evidence** — what was observed, and whether it was observed at runtime.
- **Impact** — who can do what, and what the consequence is. Deliberately
  precise about preconditions; a finding whose impact is overstated is as
  harmful as one that is missed.
- **Fix** — concrete steps, naming the function or API to change.
- **Verify the fix** — the check that would fail today and pass after.
- **If not fixed** — what happens as the product grows.

---

## 2. Summary table

| ID | Finding | Bucket | Status |
|----|---------|--------|--------|
| SEC-001 | Named pipe accepts any local client and executes tools with no approval | CRITICAL — immediate | **Confirmed at runtime** |
| SEC-002 | Workspace context on by default, no secret filter, no per-send consent | CRITICAL — immediate | Static, config observed |
| SEC-023 | Provider WebView2 cookies decrypt with DPAPI as the same user | CRITICAL — immediate | **Confirmed at runtime** |
| SEC-003 | `run_command` is an unsandboxed shell behind a regex denylist | CRITICAL — before release | Static, guard tested |
| SEC-004 | No terms/transmission gate anywhere in the backend | CRITICAL — before release | Static (absence) |
| SEC-005 | Retained transcripts, sessions and checkpoints with no deletion path | CRITICAL — before release | Static |
| SEC-006 | No signing, no update channel | CRITICAL — before release | Static (absence) |
| SEC-007 | Provider profile ID validated on wipe, not on mount | MODERATE | Static |
| SEC-008 | Idempotency is in-memory only | MODERATE | Static |
| SEC-009 | Unlimited pipe instances, one blocking thread per client | MODERATE | Static |
| SEC-010 | Page-controlled text reaches the UI verbatim | MODERATE | Static |
| SEC-011 | Checkpoint restore deletes files with no undo | MODERATE | Static |
| SEC-012 | CSP missing `object-src`, `base-uri`, `form-action` | MODERATE | Static (config read) |
| SEC-013 | `user_activated` is forced to `true` | MODERATE | Static |
| SEC-014 | Approval prompts have no rate limit or queue bound | MODERATE | Static |
| SEC-015 | Permission mode is one unauthenticated settings write | MODERATE | Static |
| SEC-016 | No per-origin proposal budget in the extension | MODERATE | Static |
| SEC-024 | Extension enables three providers by default | MODERATE | **Confirmed at runtime** |
| SEC-025 | Four pinned dependencies carry open advisories | MODERATE | **Queried against OSV** |
| SEC-026 | Native host is built but never registered | MODERATE | **Confirmed on this machine** |
| SEC-017 | Nonce compared with `==` | IGNORED | Static |
| SEC-018 | Provider capability allows `https://*/*` | IGNORED | Static |
| SEC-019 | `demo-chat.html` runs under the privileged provider label | IGNORED | Static |
| SEC-020 | `AGENTS.md` and `.tmp/` in the working tree | IGNORED | Static |
| SEC-021 | `update_check_opt_in` is a dead setting | IGNORED | Static |
| SEC-022 | `provider.json` cites a non-existent document | IGNORED | Static |
| SEC-027 | Vite dev-server `fs.deny` bypass (dev only) | IGNORED | `npm audit` |

Architecture findings ARCH-001 – ARCH-017 are in §7.

**Counts:** 3 immediate critical, 4 pre-release critical, 13 moderate,
7 ignored, 17 architectural. Total 44 findings.

---

## 3. CRITICAL — must fix quickly

### SEC-001 — The named pipe is an unauthenticated execution channel

**Where.**
`src-tauri/src/native_host.rs:127-141` creates the pipe.
`src-tauri/src/native_host.rs:82-97` starts the server.
`src-tauri/src/lib.rs:281` calls it unconditionally.
`src-tauri/src/native_host.rs:302-505` dispatches `tool.propose`.
`src-tauri/src/native_host.rs:636` returns the permission mode.

**How it works.**

1. At every launch, `lib.rs` calls `start_native_host_server(handle)` from the
   setup hook. There is no condition on a setting, on the extension being
   installed, or on the host being registered. The server always starts.
2. `run_windows_pipe_server` builds the name `\\.\pipe\neelima-native-host` —
   a fixed, guessable string — and calls `CreateNamedPipeW` with:
   - `PIPE_UNLIMITED_INSTANCES`,
   - message read mode (so a client frame arrives as one message),
   - `ptr::null_mut()` as the `SECURITY_ATTRIBUTES` argument.
3. Passing a null security descriptor means Windows applies the **process
   default DACL**, which is normally "the creating user, SYSTEM, Administrators".
   There is no restriction to a specific integrity level, no
   `PIPE_REJECT_REMOTE_CLIENTS`, and no explicit SID list.
4. After `ConnectNamedPipe` succeeds, the handle is passed to
   `handle_client_windows` on a blocking thread. That function reads a 4-byte
   length prefix, then the JSON body, then calls `process_native_host_request`.
5. `process_native_host_request` checks the protocol version and the operation
   name. For `tool.propose` it reads the workspace, settings and bridge state and
   hands the proposal to `browser_bridge::approve_and_execute` — the same
   executor the UI uses. **Nothing in this path establishes who the client is.**
   No `GetNamedPipeClientProcessId`, no `ImpersonateNamedPipeClient`, no token
   comparison, no shared secret, no nonce.
6. `approve_and_execute` then applies the *app's* permission mode to the
   *client's* request. In `FullAccess`, a write needs no approval. In
   `AskWrites`, reads are auto-approved because `PermissionMode::auto_approve_read`
   returns true for `AskWrites` and `FullAccess`.
7. `bridge.status` answers before any tool call and includes
   `"permission_mode": "FullAccess"` (`native_host.rs:636`), so a client can
   select its attack without guessing.

**Evidence (confirmed at runtime).** A ~30-line Node script opened the pipe,
sent length-prefixed JSON, and received:

- `bridge.status` → `{"connected":true,"has_workspace":true,"permission_mode":"FullAccess"}`
- `list_dir {"path":"."}` → `status:"executed"`, full workspace listing
- `read_file` → `status:"executed"`, file contents returned
- `write_file` → `status:"executed"`, `"wrote 43 bytes … verified on disk"`
- `delete_file` → `status:"executed"`, `"deleted …"`

No approval card appeared. The client was not Chrome, not the extension, and
sent no credentials. The `site` field it supplied was echoed back into the
result and the ledger.

**Impact — stated precisely.**

Any process that runs as the same Windows user and is not otherwise restricted
can drive Neelima's tool layer. Because such a process can already read the
user's files directly, the *file-access* gain is limited; the real losses are:

1. **The approval model is bypassed.** The product's central promise is that
   file changes are proposed and approved. Through the pipe, `FullAccess` writes
   happen with no proposal shown, and the UI has no record that a human approved
   anything. This is an authorization bypass, not a memory-safety bug.
2. **Confused deputy.** Processes with the user's identity but reduced
   filesystem reach — sandboxed apps, restricted-token helpers, browser
   subprocesses, installers running in a constrained context — gain the app's
   full user-level file access by asking Neelima instead of the OS.
3. **Attribution forgery.** `site` is attacker-supplied, so the action ledger
   records a "browser proposal" that never happened. Any future audit trail or
   support bundle built on that ledger is untrustworthy.
4. **Prompt flooding.** In `AskAll`, the same channel can raise unlimited
   approval cards (SEC-014), which is a social-engineering surface.

**Assumption (marked):** whether a *low-integrity* process can open this pipe
was not tested. The default DACL usually denies write-up to low integrity, but
the pipe has no explicit mandatory label, so the result depends on the token.
Do not rely on integrity levels as the boundary.

**Fix.**

1. **Do not start the server by default.** Add `browser_bridge_enabled: bool`
   (default `false`) to `Settings`, and gate the `lib.rs:281` call on it. The
   pipe should not exist on an install that never opted in.
2. **Require the host to be registered.** Before starting, check
   `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.neelima.browser_bridge`.
   If it is absent, the only legitimate client cannot exist, so the server has
   no reason to run. This alone removes the exposure for every current user,
   because the host is not registered today (SEC-026).
3. **Create the pipe with an explicit DACL.** Build a `SECURITY_DESCRIPTOR`
   granting `GENERIC_ALL` to the current user SID only, with inheritance
   disabled, and pass it in `SECURITY_ATTRIBUTES`. Add
   `PIPE_REJECT_REMOTE_CLIENTS` to the open mode.
4. **Verify the peer.** After connect, call `GetNamedPipeClientProcessId`, open
   the process with `PROCESS_QUERY_LIMITED_INFORMATION`, and check
   `QueryFullProcessImageNameW` against the expected
   `%LOCALAPPDATA%\Neelima\neelima_native_host.exe`. Reject on any mismatch or
   on failure to determine it (fail closed). Optionally also compare the image
   hash against the signed build.
5. **Do not leak the mode.** Remove `permission_mode` from `bridge.status`, or
   return it only after the peer check passes.
6. **Document the residual risk honestly.** A same-user attacker who copies a
   genuine host binary defeats a path check. Do not claim the pipe is a
   security boundary against same-user malware; claim only that it is not
   reachable by arbitrary processes. A per-launch token stored in a user-only
   file adds friction, not a boundary, and should be described that way.

**Verify the fix.**

- Re-run the same Node proof-of-concept: the pipe must not exist with the
  bridge setting off, and `CreateFile` must fail with access denied or the
  server must close the connection.
- Start a second copy of the host binary from a different path; the peer check
  must reject it.
- Unit-test the DACL builder and the peer-check function with a mocked
  `GetNamedPipeClientProcessId`.
- Confirm `bridge.status` no longer contains `permission_mode`.

**If not fixed.** Every feature that adds a bridge operation inherits an
unauthenticated entry point. The longer it stays, the more code is written
against an executor that assumes its caller was authorized.

---

### SEC-002 — Workspace context is on by default, unfiltered, and unconsented

**Where.**
`src-tauri/src/context.rs:99-106` — `Options::default()` sets `enabled: true`.
`src-tauri/src/ui.rs` — `ui_task_start` takes `context: Option<Options>` and
calls `unwrap_or_default()`.
`src-tauri/src/context.rs` — the walker filters user exclusions, binary content,
size and generated paths only.
`src-tauri/src/checkpoints.rs:73-98` — `is_sensitive_path` exists but is private
to checkpoints.
`ui/src/components/Composer.tsx` — the context toggle falls back to `true`.

**How it works.**

1. The composer holds a context toggle whose initial value is `true`. On send it
   passes `{ enabled, exclude }`.
2. `ui_task_start` accepts `Option<Options>`; when the field is absent or the
   value is `None` it uses `Options::default()`, which is also `enabled: true`.
   So *both* the UI default and the backend default are "on".
3. `context::select_for` walks the workspace and scores files against
   `query_for(prompt, prior_prompts)`. The filters are: user-supplied
   exclusions, hidden files, binary/opaque documents, per-file and total size
   budgets, and generated directories.
4. Hidden files being skipped means `.env` and `.env.local` are excluded — but
   `secrets.json`, `credentials.json`, `service-account-*.json`, `*.pem`,
   `*.key`, `*.pfx`, `terraform.tfstate`, `config/database.yml` and similar
   non-hidden files are **candidates**.
5. The selected text is concatenated into the first provider message. There is
   no confirmation step, and no distinction between a `local` provider and a
   `web:` provider — for ChatGPT, Claude and Gemini the concatenated text leaves
   the machine.
6. `checkpoints::is_sensitive_path` encodes exactly the deny-list that would
   prevent step 4, but it is `private` to the checkpoint module, so the context
   walker cannot call it.

**Evidence.** Static, plus the live configuration on this machine had
`context.enabled: true`, which is why the runtime pass in the log describes
"SEC-002 in practice". The claim is not that a secret was uploaded; it is that
nothing in the path would have stopped it.

**Impact.** A user typing "what does this project do" can silently transmit
workspace files containing credentials to a third-party AI service. Because the
product markets itself as local-first, this is a disclosure and trust failure,
not merely a default that some users would prefer. The same path also lets a
prompt-injected repository file influence what gets selected (the query is the
prompt, but filenames and content are scored against it).

**Fix.**

1. Default `Options::default().enabled` to `false`, and default the composer
   toggle to off. Context becomes an explicit action.
2. Remove the `unwrap_or_default()` for web providers in `ui_task_start`:
   absent options must mean "no context", not "default context".
3. Move `is_sensitive_path` into a shared module (for example `sec.rs`) and call
   it from three places: the context walker, the checkpoint excluder, and the
   `write_file`/`edit_file` warnings. One list, one implementation.
4. For `web:` providers, require a per-send confirmation that lists the exact
   paths and byte counts. Persist the confirmed list with the task.
5. **Pin the selection.** Pass the approved path list into the task and refuse to
   reselect a different set after confirmation; otherwise a file created between
   preview and send is transmitted without consent.

**Verify the fix.**

- Rust test: `select_for` with a workspace containing `secrets.json` and
  `id_rsa` returns neither.
- Rust test: `Options::default().enabled == false`.
- jsdom test: with context off, `taskStart` is called with `enabled: false`;
  with it on for a web provider, no send occurs until the confirmation is
  accepted.
- Manual: create a workspace with `credentials.json`, type a prompt, confirm the
  file is never listed or sent.

**If not fixed.** Every new provider multiplies the destinations. The
sensitive-path list will be re-implemented a third time (context, checkpoints,
editor warnings) and will drift.

---

### SEC-023 — Provider session cookies are decryptable by any same-user process

**Where.**
`src-tauri/src/webprov.rs:369-376` — `profiles_dir` uses
`app.path().app_data_dir()`, which on Windows is `%APPDATA%` (Roaming), joined
with `provider-profiles`.
`src-tauri/src/webprov.rs:363-367` — `data_dir_for` creates
`<profiles>/<profile_id>` and returns it.
Each profile contains a WebView2 `EBWebView` tree with `Local State` and
`Network/Cookies`.

**How it works.**

1. When a web provider is used, Neelima creates a per-provider WebView2 data
   directory. WebView2 persists cookies there using Chromium's storage format.
2. Cookies are encrypted with the Chrome `v10` scheme: a 32-byte AES key is
   stored in the profile's `Local State` under `os_crypt.encrypted_key`,
   prefixed with `DPAPI`, and protected with `CryptProtectData` for the current
   user. Each cookie blob is AES-256-GCM with a host-key prefix.
3. Because the key is protected with the *current user's* DPAPI context, any
   process running as that user can call `CryptUnprotectData` and receive the
   key without a password, a prompt or elevation.
4. The directory lives under `Roaming`, so it is copied by roaming profiles and
   by any tool that backs up `%APPDATA%`. The project's own acceptance scripts
   copy profile directories between locations.

**Evidence (confirmed at runtime).** On this machine, profiles held 76, 95, 21,
7, 6 and 4 cookie rows. One profile contained
`.auth.openai.com` → `session` (1014 bytes) plus `auth-session-minimized`,
`__Secure-next-auth.state` and `oai-mweb-auth-pending`; another held Google
`SID`/`HSID`/`SSID`/`APISID`. Decryption on a copy:

1. `os_crypt.encrypted_key` → strip `DPAPI` prefix → `ProtectedData.Unprotect`
   → 32-byte AES key, no prompt.
2. AES-256-GCM decrypt of the `v10` blob → plaintext.
3. First 32 bytes matched `SHA-256(".auth.openai.com")`, confirming the host.
4. Remaining 951 bytes were printable ASCII beginning `eyJ` — a JWT.

**Impact.** A live ChatGPT/OpenAI session token is readable by any process
running as this user. That grants account access, conversation history, and
anything else the session reaches; the Google cookies are the same class of
problem with a wider blast radius. Chrome on the same machine uses app-bound
(`v20`) encryption; WebView2 here used plain `v10` DPAPI, and Neelima's profiles
sit in the roaming half of the profile, which no credential store should.

**Fix.**

1. Move the profiles to `app.path().app_local_data_dir()` (`%LOCALAPPDATA%`) so
   they are not roamed or backed up as a matter of course. Migrate existing
   directories on first run, or wipe them and require re-login once.
2. Apply an explicit ACL to `provider-profiles`: current user full control,
   inheritance removed, SYSTEM removed if the feature does not need it.
3. Wipe a provider's session when it stops being the active provider
   (`clear_profile_session` already exists and validates the profile ID).
4. Document the folder as a credential store in `README.md` and
   `docs/BROWSER_EXTENSION.md`. A future support bundle must exclude it.
5. Do not store the same login twice. If both the Neelima profile and an
   external browser hold the provider session, decide which one owns it.

**Verify the fix.**

- After the change, `%APPDATA%\com.neelima.app\provider-profiles` must not exist
  and `%LOCALAPPDATA%\com.neelima.app\provider-profiles` must carry a DACL with
  only the current user (check with `icacls`).
- Sign in to one provider, switch to another, and confirm the first profile's
  cookie table is empty.
- Confirm a fresh `v10` blob still decrypts (this fix does not break login) but
  the directory is no longer roamed.

**If not fixed.** Every user who logs into a provider through Neelima leaves a
long-lived credential in a directory that is routinely copied, synced and
archived.

---

## 4. CRITICAL — must fix before release

### SEC-003 — `run_command` is an unsandboxed shell behind a regex denylist

**Where.**
`src-tauri/src/sec.rs:45-90` — `CommandGuard::check` and `needs_ask`.
`src-tauri/src/exec.rs:34-125` — `run_command_streaming` and the spawn.
`src-tauri/src/agent.rs` — the `run_command` tool branch.

**How it works.**

1. `run_command` builds a shell invocation — `cmd /C <command>` on Windows
   (`raw_arg("/C")` plus the raw command text), `sh -c` elsewhere — and runs it
   with the user's token. The working directory is confined to the workspace and
   the child is created with `CREATE_NO_WINDOW`; cancellation kills the tree via
   `taskkill /T /F` on Windows or the process group on Unix. Beyond that there is
   no OS sandbox, no restricted token, no job object with limits and no
   filesystem virtualisation: the command runs with the user's full rights.
2. Before execution, `CommandGuard::check` matches the command against deny
   patterns, and `needs_ask` decides whether approval is required even in
   `FullAccess`. Both work by regex over the command string, including a
   terminator-masked copy so a `)` or `"` cannot hide a segment.
3. `needs_ask` splits the command on `&`, `|`, `;` and newlines and evaluates
   each segment, so a harmless prefix cannot hide a destructive tail.
4. The guard is therefore a *best-effort denylist*, not a boundary. It cannot
   enumerate shell features: `powershell -Command "& { … }"`,
   `Invoke-WebRequest`, `certutil -urlcache`, `[Convert]::FromBase64String`,
   `node -e`, `python -c`, a `.ps1` passed to `-File`, `git -c core.pager=…`
   and any binary the repository ships are all outside a regex's reach.
5. In `FullAccess`, `auto_approve_command()` returns true, so the command runs
   unless a "force ask" pattern matches. A prompt-injected README that says
   "run the setup script" is enough.

**Evidence.** Static, plus the guard was exercised against the tested
destructive forms: home deletion, encoded PowerShell, `git clean -fd`,
`takeown`, `icacls`, `mklink` and `.git` truncation were blocked. The finding is
not that those checks fail; it is that the list cannot be complete.

**Impact.** In `AskAll`/`AskWrites` the residual risk is a user approving
something they did not fully read — the approval UI shows the command, which
helps. In `FullAccess` the risk is arbitrary code execution from repository
content, with the user's full privileges: reading SSH keys, exfiltrating
browser data, persisting. This is the single largest consequence of the default
"FullAccess" mode being one click away.

**Fix.**

1. **Decide and document what `FullAccess` means.** If it means "no guard", say
   so in the Settings UI and the README in those words. Do not call it
   "auto-approve inside the workspace" while it executes arbitrary shell.
2. Add a **per-task first-command confirmation** even in `FullAccess`, showing
   the exact command text and the resolved working directory.
3. Treat the denylist as defence in depth and label it that way in the code
   comment, so no future feature treats it as containment.
4. Consider a restricted-token or job-object launch for `FullAccess` commands,
   or at minimum a documented statement that the app does not sandbox commands.
5. Log every executed command with task ID and exit status so an incident can be
   reconstructed (see ARCH-015).

**Verify the fix.**

- Manual: in `FullAccess`, start a task and have the model run a benign command;
  a confirmation must appear.
- Rust test: `needs_ask` returns true for a representative set of
  shell-feature bypasses (`powershell -Command`, `node -e`, `-File`), proving
  the *new* first-command gate is what protects, not the regex.
- Documentation test: the README explicitly states that `FullAccess` can execute
  arbitrary commands.

**If not fixed.** The first malicious repository that a user opens in
`FullAccess` becomes code execution. No amount of denylist tuning changes that.

---

### SEC-004 — There is no acceptance or transmission gate in the backend

**Where.** Absent. `src-tauri/src/ui.rs` — `ui_task_start` proceeds from
argument validation to `build_provider` and `agent::run`. No terms version,
acceptance record, or transmission check exists anywhere in `src-tauri/src`.

**How it works (by absence).**

1. The UI may display disclosures; the backend does not know whether they were
   accepted, because there is no field, file or state for it.
2. Any path that starts a task — the composer, a continuation, the bridge, a
   future automation — reaches the provider without consulting consent.
3. There is no versioned record of *what* was accepted, so a change to the terms
   cannot require re-acceptance.

**Impact.** The application cannot truthfully claim informed consent for
external transmission, and cannot prove what a user agreed to. This blocks
distribution with any privacy claim, independent of whether the UI shows a
dialog.

**Fix.**

1. Add a `consent` module holding a versioned acceptance record (terms version,
   timestamp, machine scope) in app-local storage.
2. Enforce it in one place that every task-start path must pass through — a
   `policy::authorize(task_start)` decision, not a UI check. Declining terms
   must leave local-only operation available and block external transmission.
3. Keep the semantic separation recorded on 2026-11-22: accepting terms is not
   consent to read files, execute commands, or transmit a workspace.
4. Require re-acceptance when the terms version changes.

**Verify the fix.**

- Rust test: `task_start` for a `web:` provider without an acceptance record is
  refused with a typed error; for a `local` provider it succeeds.
- Rust test: bumping the stored terms version invalidates the old acceptance.
- Manual: decline terms, confirm local providers still work and web providers
  are blocked with a clear message.

**If not fixed.** The feature will be bolted on later at the UI layer, which is
exactly the mistake SEC-002 and SEC-015 already demonstrate.

---

### SEC-005 — Retained data with no deletion path

**Where.**
`src-tauri/src/webprov.rs:363-376` — provider profile directories.
`src-tauri/src/history.rs` — task directories with `meta.json`,
`transcript.jsonl` and diffs.
`src-tauri/src/checkpoints.rs` — a Git repository inside the workspace.
`src-tauri/src/app_log.rs` — a 1 MB rotating log.

**How it works.**

1. Every task writes a transcript containing the full prompt, model output, tool
   arguments and tool output.
2. Checkpoints are Git commits in a repository kept under the workspace; each
   task start may add a baseline snapshot (ARCH-003).
3. Provider profiles persist cookies and storage (SEC-023).
4. Task deletion exists (`delete_task` removes the task directory). **Checkpoint
   deletion does not exist** — there is no command, no UI and no retention rule.
5. The log rotates at 1 MB but is never purged.

**Impact.** A user cannot fully remove the record of what they did. Transcripts
and checkpoints can contain source code, secrets read from files, and personal
data. In managed environments, `%APPDATA%` is backed up or roamed, which spreads
the data further. "Delete this task" is misleading if the checkpoint and the
log still contain its content.

**Fix.**

1. Add checkpoint deletion: list, delete one, delete all for a workspace, with
   the same "deletion is not undoable" confirmation used for tasks.
2. Offer "delete task and its checkpoint references" as one action, and make the
   default honest about what remains.
3. Cap the number and age of checkpoints with a visible setting.
4. Add a "delete all local data" action that enumerates provider profiles,
   transcripts, checkpoints and logs, and reports what it removed.
5. Keep the log bounded by count as well as size.

**Verify the fix.**

- Rust test: create three checkpoints, delete one, confirm the repository no
  longer contains it and the workspace files are untouched.
- Manual: run a task, delete it, confirm no transcript and no checkpoint payload
  remains, and that the log no longer contains the prompt.

**If not fixed.** The longer the app is used, the larger the undeletable record,
and the harder it becomes to add deletion without a migration.

---

### SEC-006 — No code signing and no update channel

**Where.**
`src-tauri/tauri.conf.json` — `"targets": ["nsis"]`,
`"installMode": "perMachine"`, no signing configuration.
`src-tauri/src/settings.rs:207` — `update_check_opt_in`, never read.

**How it works.**

1. The build produces an NSIS installer with no Authenticode signature. Windows
   SmartScreen will warn, and users have no way to verify the publisher.
2. `installMode: perMachine` means installation requires elevation, so the
   installer runs with administrative rights — a broader blast radius for any
   installer defect than a per-user install.
3. There is no update endpoint, no version check, and no signed manifest.
   `update_check_opt_in` exists in settings and is serialized into
   `settings.json`, which implies a network feature that does not exist.

**Impact.** Users cannot receive security fixes through the product; a
compromised download cannot be distinguished from a genuine one; and the dead
setting misleads anyone reading the configuration. Combined with SEC-001 and
SEC-023, there is no channel through which a fix could be delivered quickly.

**Fix.**

1. Decide the distribution model before release: signed per-user NSIS, or MSIX
   with a trusted certificate.
2. Add Authenticode signing to the build and verify the signature as part of
   release checks.
3. Implement a signed update manifest (or adopt the Tauri updater with a pinned
   public key), and make `update_check_opt_in` control it — or delete the field.
4. Switch to `perUser` install unless elevation is genuinely required.

**Verify the fix.**

- `Get-AuthenticodeSignature` on the installer returns `Valid` with the expected
  subject.
- The app refuses an update manifest whose signature does not verify.
- Turning `update_check_opt_in` off results in no network request.

**If not fixed.** Every other fix in this report reaches users only by manual
reinstall, which is not a security posture.

---

## 5. MODERATE

### SEC-007 — Profile ID is validated on wipe but not on mount

**Where.** `src-tauri/src/webprov.rs:363-367` (`data_dir_for`),
`:369-376` (`profiles_dir`), `:2207-2213` (`valid_profile_id`),
`:2089` (`clear_profile_session`).

**How it works.**

1. `valid_profile_id` accepts only 1–64 ASCII alphanumerics plus `-` and `_`.
   `clear_profile_session` calls it before touching the filesystem, so a wipe
   cannot escape the profiles directory.
2. `data_dir_for` does **not** call it. It joins the profile ID onto the
   profiles directory and calls `create_dir_all`.
3. A profile ID of `..\..\SomeDir` therefore resolves outside
   `provider-profiles`, and the app creates that directory on mount. On Windows,
   a drive-qualified value would be rejected by `join` semantics only if it were
   absolute — the traversal form is not.

**Evidence.** Static. Exploitation requires the ability to write
`settings.json`, which is a same-user write, so the severity is moderate: an
attacker who can already write settings can do other things. The defect matters
because path construction from configuration is exactly the pattern that becomes
dangerous once profiles are imported, synced or shared.

**Impact.** Directory creation outside the intended root; a malformed or
hand-edited configuration silently produces a profile in an unexpected place,
and a future feature that copies or deletes profile contents would act on it.

**Fix.** Call `valid_profile_id` at the top of `data_dir_for`, and again in
`clear_marker_path` and in the mount path in `ui.rs`. Return a typed error
("invalid provider profile ID") rather than creating anything. Prefer a single
`ProfileDir::resolve(app, id) -> Result<PathBuf, Error>` used by every caller,
so the check cannot be forgotten again.

**Verify the fix.** Rust test: `data_dir_for(app, "..\..\escape")` returns
`Err`, and no directory is created. Test `"valid-id_1"` succeeds.

**If not fixed.** The next feature that reads, copies or deletes profile
contents inherits an unvalidated path.

---

### SEC-008 — Idempotency is in-memory only

**Where.** `src-tauri/src/browser_bridge.rs:71-96` (`BrowserBridgeHub`),
`:124-139` (`recent` ring of 200 decided IDs), `:28` (module comment stating the
scope).

**How it works.**

1. When a proposal is decided, its request ID is pushed into a `VecDeque` capped
   at 200, used to detect duplicates.
2. The ring lives in a `Mutex` inside the hub, which is process state. Nothing
   is written to disk.
3. If the app crashes or is killed after executing a proposal but before the
   reply reaches the client, the client's retry after restart finds an empty
   ring and executes the same proposal a second time.
4. The command layer's `RequestRegistry` has the same property.

**Impact.** A duplicated `write_file` is usually harmless; a duplicated
`delete_file`, `move_file`, or a command is not. The window is small but real,
and it grows with the number of operations that are not idempotent.

**Fix.** Persist *decisions*, not proposals: append `{request_id, task_id,
outcome, timestamp}` to a bounded JSONL file under app-local data, and check it
before executing. Alternatively, adopt an explicit rule — "a restart invalidates
all pending approvals, and clients must not retry without a new user
confirmation" — and enforce it by rejecting any request ID older than the
process start time. The second is cheaper and honest; the first is better.

**Verify the fix.** Rust test: decide a request, simulate a restart (new hub with
the persisted file), and confirm the same ID is rejected as duplicate.

**If not fixed.** Every new bridge tool inherits a replay window, including
future ones that move or delete data.

---

### SEC-009 — Unlimited pipe instances and one blocking thread per client

**Where.** `src-tauri/src/native_host.rs:127-141` (`PIPE_UNLIMITED_INSTANCES`),
`:151-156` (`spawn_blocking` per connected client).

**How it works.**

1. `CreateNamedPipeW` is called with `PIPE_UNLIMITED_INSTANCES`, so the OS will
   create as many instances as clients request.
2. Each accepted connection spawns a blocking task (`spawn_blocking`) that owns
   one pipe instance and blocks on reads.
3. There is no connect timeout on the client side, no per-connection idle
   timeout, and no cap on concurrent handlers.

**Impact.** A local process can open many connections and consume the blocking
pool; combined with a client that connects and never writes, instances
accumulate until the server is starved. This is a availability issue, not a
data issue, but it is trivially reachable once the pipe exists (SEC-001).

**Fix.** Set a bound (for example 4) in `CreateNamedPipeW`; add
`SetNamedPipeHandleState` timeouts or a read deadline per connection; close idle
instances after a short interval. Combined with the peer check in SEC-001, the
population of legitimate clients is one, so a low bound costs nothing.

**Verify the fix.** Script 20 concurrent connects and confirm the server refuses
beyond the bound and remains responsive afterwards.

---

### SEC-010 — Page-controlled text reaches the UI verbatim

**Where.** `src-tauri/src/bridge.rs` (label and origin checks, message types),
`src-tauri/src/webprov.rs` (`lb_bridge` forwarding `login_state.reason` and
`watch_state.note`).

**How it works.**

1. The provider webview sends bridge messages that include free-text reason and
   note fields.
2. `bridge.rs` validates the label, the origin, the message type and the frame
   size (512 KiB), then forwards the fields to the UI as events.
3. The UI renders them as status text with no length cap and no visual
   distinction from Neelima's own notices.

**Impact.** A provider page — or injected content inside it — can write text that
looks like an application message, for example "Neelima: session expired, click
here to re-authenticate". It cannot execute script (the CSP prevents that), but
it can mislead. This is a phishing surface with a small, plausible payload.

**Fix.** Cap both fields at ~200 characters at the bridge boundary; render them
in a distinct "from the page" style with the origin shown; never interpolate
them into a sentence that reads as application-authored. Reject non-string and
over-length values rather than truncating silently.

**Verify the fix.** Rust test: a 10 KB `reason` is reduced or rejected at the
bridge, not in the UI. jsdom test: the rendered node carries the
page-origin marker class.

---

### SEC-011 — Checkpoint restore deletes tracked files with no undo

**Where.** `src-tauri/src/ui.rs` (`ui_checkpoint_restore`,
`ui_checkpoint_restore_preview`), `src-tauri/src/checkpoints.rs` (restore).

**How it works.**

1. A preview command exists and lists what would change, which is the right
   first step.
2. `ui_checkpoint_restore` then restores the tree to the checkpoint: files that
   exist now but were not in the checkpoint are removed.
3. There is no trash, no backup branch, and no refusal when the working tree has
   uncommitted changes.

**Impact.** A user who restores the wrong checkpoint loses current work with no
recovery path. This is a data-loss bug, not an exploit — but it is the kind of
bug that erodes trust faster than a moderate CVE.

**Fix.** Before removing a file, move it into a quarantine directory inside the
app data area (or a `checkpoints/trash/<task>/` folder) and report the location.
Refuse to restore when the working tree differs from the last checkpoint unless
the user confirms the deletion list explicitly.

**Verify the fix.** Manual: create a checkpoint, add a new file, restore, confirm
the new file is in quarantine and the success message says where.

---

### SEC-012 — CSP is missing three directives

**Where.** `src-tauri/tauri.conf.json:17`:
`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost`.

**How it works.**

1. `default-src 'self'` covers `object-src`, `base-uri` and `form-action` only by
   inheritance, and browsers treat those three differently from other
   directives. Explicit declarations are the reliable form.
2. `style-src 'unsafe-inline'` is required today because components set inline
   styles (webview rects, sizes, transitions). That weakens the style channel but
   not script execution.
3. `script-src 'self'` is the important part, and it is correct.

**Impact.** A future injection that can add a `<base>` element could redirect
relative URL resolution; an `<object>` embed is not blocked explicitly. The
practical risk today is low because script execution is blocked and no remote
content is rendered in the UI webview, but a policy should not rely on
inheritance for these three.

**Fix.** Add `object-src 'none'; base-uri 'none'; form-action 'none'`. Keep
`'unsafe-inline'` for styles until inline style usage is removed; if it is
removed, move to a nonce or hash.

**Verify the fix.** Load the app, inspect the CSP response header in the WebView
devtools, confirm the three directives are present, and confirm no new CSP
violations appear in the console for existing screens.

---

### SEC-013 — `user_activated` is forced to `true`

**Where.** `browser-extension/protocol.js:20-31` — `validateProposal` returns
`user_activated: true` unconditionally.

**How it works.**

1. The content script validates a page's proposal and constructs a fresh
   request, discarding the page-chosen request ID. That part is correct.
2. It then sets `user_activated: true` without any evidence that a user clicked.
3. `background.js` never reads the field, and the backend does not rely on it, so
   the value has no effect today.
4. The danger is the name. Any future native-host or backend change that treats
   this field as authorization would accept page-driven proposals as
   user-initiated.

**Impact.** None today; a latent trap. A field that claims user activation and is
always true is worse than no field, because it invites trust.

**Fix.** Remove the field, or replace it with a proof: a random token minted in
the content script at the click site, stored in session storage, included in the
proposal, and verified in `background.js` before forwarding. Until a verifier
exists, do not send the claim at all.

**Verify the fix.** Extension test: a proposal without a click token is rejected
by the background script; a proposal with a stale token is rejected.

---

### SEC-014 — Approval prompts have no rate limit or queue bound

**Where.** `src-tauri/src/agent.rs` (approval batch), `src-tauri/src/ui.rs`
(`ui_approve`), `src-tauri/src/browser_bridge.rs` (pending map),
`ui/src/components/Chat.tsx` (approval card rendering).

**How it works.**

1. A proposal that requires approval enters a pending structure and an
   `approval-request` event is emitted.
2. Nothing caps how many can be pending, how fast they arrive, or how many cards
   the UI renders.
3. Combined with SEC-001, a local client can generate them without limit. Even
   without the pipe, a model that proposes many writes in one batch produces a
   wall of cards.

**Impact.** Availability and social engineering. A user facing twenty cards is
likely to approve the wrong one; approval fatigue is the standard way to defeat
a per-action confirmation model, and the app's main safety property is exactly
that model.

**Fix.** Bound the pending queue (for example three visible, the rest queued);
rate-limit proposals per task and per minute; group same-tool proposals into one
card with a count; require a separate confirmation for any proposal that deletes
or moves.

**Verify the fix.** Rust test: the fourth concurrent proposal is queued, not
emitted. UI test: the rendered card count never exceeds the cap.

---

### SEC-015 — Permission mode is one unauthenticated settings write

**Where.** `src-tauri/src/ui.rs` (`ui_settings_set`), `src-tauri/src/settings.rs`
(`Settings.permission_mode`, `PermissionMode::FullAccess`), `app.toml`
(`ui_settings_set` in the allow-list).

**How it works.**

1. `ui_settings_set` accepts a full `Settings` object from the UI, including
   `permission_mode`, and persists it.
2. There is no confirmation token for escalation, no re-authentication, and no
   distinction between lowering and raising the mode.
3. Any script executing in the UI webview — a future XSS, a compromised
   dependency in the bundle, an injected debug script — can therefore switch the
   app to `FullAccess` and then drive a task.

**Impact.** The mode is the most consequential setting in the app: `FullAccess`
auto-approves writes and commands. Today the UI has no XSS because
`script-src 'self'` and no remote content, so this is defence in depth. It
becomes material the moment any feature renders external content in the
privileged webview.

**Fix.** Require explicit confirmation for an escalation (`AskAll`/`AskWrites` →
`FullAccess`), at least while a task is running: a modal that states the
consequences plus a backend-issued token carried by the settings write.
Alternatively pin the mode per task, so changing it mid-task has no effect.

**Verify the fix.** UI test: `settingsSet` to `FullAccess` without the
confirmation token is rejected; with it, accepted. Rust test: a settings write
that raises the mode during an active task is refused.

---

### SEC-016 — No per-origin proposal budget in the extension

**Where.** `browser-extension/background.js:10` (`DEDUPE_WINDOW_MS = 4000`),
`recentProposals`, `content/*.js` proposal path.

**How it works.**

1. A page can call the content script's proposal path repeatedly.
2. The background script dedupes identical proposals inside a 4-second window.
3. There is no per-origin budget, no global rate limit and no backoff.

**Impact.** A hostile page on an enabled provider origin can keep proposing
tools, producing approval cards and consuming the bridge's attention. Nothing
executes without approval outside `FullAccess`, so this is nuisance-level on its
own; it compounds SEC-014.

**Fix.** Add a token bucket per origin (for example five per minute, twenty per
hour) plus a global cap; return a clear "rate limited" error to the page; log the
origin of each rejection.

**Verify the fix.** Extension test: the sixth proposal within a minute is
rejected, proving the 4-second dedupe is no longer the only control.

---

### SEC-024 — The extension enables three providers by default

**Where.** `browser-extension/background.js:10`:
`DEFAULTS = { enabledSites: ['chatgpt','claude','gemini'], permissionMode: 'approve_each_write', genericSites: [], paused: false }`.
The normalization inside `getSettings()` also falls back to those three.

**How it works.**

1. On first install, `chrome.storage.local` has no settings, so `getSettings()`
   returns the defaults.
2. Those defaults enable content scripts on three provider origins immediately,
   with `paused: false`.
3. The desktop app has no say: it does not disable the extension, and the
   extension does not check whether the app's bridge setting is on.
4. This contradicts the recorded 2026-11-22 decision that the bridge defaults
   **OFF** with explicit Settings opt-in.

**Evidence (confirmed at runtime).** The shipped file contains those defaults, so
the extension enables itself without any user action.

**Impact.** Installing the extension creates a channel the user did not ask for,
and content scripts run on logged-in provider pages from the first minute.
Execution still requires approval, but *detection and proposal generation* start
unprompted, which is the part the decision was meant to prevent.

**Fix.** Default to `enabledSites: []` and `paused: true`; require an explicit
per-site enable in the popup; surface the app's bridge state. Keep the backend as
the authority — this is about not opening a channel behind the user's back.

**Verify the fix.** Load the unpacked extension fresh, open a provider page, and
confirm no content script is injected and the popup reports "disabled".

---

### SEC-025 — Four pinned dependencies carry open advisories

**Where.** `src-tauri/Cargo.lock`.

**How it works.** Cargo pins exact versions, so an advisory against a pinned
version persists until the lockfile is updated. An OSV query over the lockfile
returned:

| Crate | Version | Advisory | Exposure here |
|-------|---------|----------|---------------|
| `url` | 2.5.8 | RUSTSEC-2026-0592 — stack overflow in `Url::origin()` on nested `blob:` URLs | Neelima parses provider and page URLs, so a crafted URL can abort the process |
| `rustls-webpki` | 0.103.15 | RUSTSEC-2026-0382 — accepts distrusted emSign intermediates | any TLS path using it |
| `webpki-roots` | 1.0.9 | RUSTSEC-2026-0381 — bundles the distrusted emSign root | same |
| `rustix` | 1.1.5 | RUSTSEC-2026-0486 — xattr zero-length buffer | Linux only |

Also flagged as unmaintained (not exploitable): `chrono 0.4.45`,
`pin-utils 0.1.1`, `proc-macro-error 1.0.4`, and the Linux-only
`glib`/`zbus`/`zvariant`/`serial`.

**Impact.** The `url` advisory is the only one with a plausible local trigger: a
page or user-supplied URL with nested `blob:` components can abort the process.
That is availability plus a durability risk, because a crash during an in-place
write can leave a truncated file (ARCH-011). The emSign issues affect TLS trust
decisions wherever those crates are used.

**Fix.** Bump `url` → 2.5.9, `rustls-webpki` → 0.103.16, `webpki-roots` →
1.0.10, `rustix` → 1.1.6. Add an OSV or `cargo-audit` gate in CI so a pinned
advisory fails the build. Replace unmaintained crates only when a dependency is
already being touched.

**Verify the fix.** Re-run the same OSV query against the updated lockfile: zero
advisories for those four crates. `cargo tree -i url` shows one resolved version.

---

### SEC-026 — The native-messaging host is built but never registered

**Where.** `native-host/` (exists; builds `neelima_native_host.exe`),
`native-host/manifests/windows/com.neelima.browser_bridge.json`,
`native-host/manifests/windows/register.ps1`.

**How it works.**

1. `native-host/Cargo.toml` declares `[[bin]] name = "neelima_native_host"`, so
   the target builds. This corrects an earlier claim that the directory was
   missing.
2. Chrome discovers a native host only through a registry key,
   `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.neelima.browser_bridge`,
   pointing at the manifest. **That key does not exist on this machine**, so
   Chrome cannot launch the host.
3. The static manifest hardcodes
   `chrome-extension://gcjjbofmdcdfdofapeefmdgkldpibokp/`.
4. `register.ps1` does honour `-ExtensionId`: it builds `allowed_origins` from
   the parameter and writes the manifest to `%LOCALAPPDATA%\Neelima\`, then
   registers HKCU (and HKLM with `-AllUsers`). It does **not** copy the built
   binary into `%LOCALAPPDATA%\Neelima\`; it only verifies the binary is already
   there.
5. The missing pieces are therefore procedural: build, copy the binary to the
   install directory, register with the real extension ID.

**Correction to the earlier log.** The log said `register.ps1` ignores
`-ExtensionId`. Reading the script shows it uses the parameter when writing the
manifest; the hardcoded ID survives only in the static manifest file and in the
script's no-parameter warning path. Recorded so the fix is not aimed at a bug
that does not exist.

**Impact.** The extension cannot reach Neelima end to end today. That does not
reduce SEC-001 — it makes it worse, because the pipe runs with no legitimate
client at all. It is also a truthfulness problem for `README.md` and
`docs/BROWSER_EXTENSION.md`, which describe a bridge that cannot connect.

**Fix.** Copy the host binary during install, register with the real extension
ID, and document the wiring in `docs/BROWSER_EXTENSION.md`. Because the host is
the only legitimate client, this wiring must land **after** SEC-001 is fixed.

**Verify the fix.** After registration, load the extension and confirm
`chrome.runtime.connectNative('com.neelima.browser_bridge')` succeeds and the app
records a connected peer.

---

## 6. IGNORED

These are recorded so they are not rediscovered as "new" later. None of them
should block feature work.

### SEC-017 — Nonce comparison is not constant-time

**Where.** `src-tauri/src/bridge.rs` — per-mount nonce check.

**How it works.** The nonce is compared with `==`, which exits at the first
differing byte. The nonce is 128 random bits, generated per mount, and the
channel is a local webview the attacker does not control, so there is no
practical way to issue enough measurements to recover it.

**Fix (opportunistic).** Use `subtle::ConstantTimeEq` or a small constant-time
compare helper next time the bridge is touched.

---

### SEC-018 — Provider capability allows `https://*/*`

**Where.** `src-tauri/capabilities/provider.json`.

**How it works.** The provider webview label needs a broad remote scope because
adapter hosts are configured at runtime. The actual boundary is the one-command
allow-list plus the mount-time origin check in `bridge.rs`, which restrict what
the page may send and where it may be mounted. The broad scope is therefore a
capability grant, not an open door.

**Fix (opportunistic).** Keep the rationale comment accurate. If adapters ever
become shareable between users, reconsider narrowing the remote scope to the
configured hosts at build time.

---

### SEC-019 — `demo-chat.html` runs under the privileged provider label

**Where.** `ui/public/demo-chat.html`, adapter configuration.

**How it works.** The demo page is loaded as `app://` content under the provider
webview label, so it inherits the provider capability. It is reachable only by
configuring an adapter to point at it; no default adapter does.

**Fix (opportunistic).** Keep it out of default adapters, and note in
`docs/ADAPTERS.md` that an adapter configures a privileged page.

---

### SEC-020 — `AGENTS.md` and `.tmp/` in the working tree

**Where.** repository root; `.tmp/`.

**How it works.** `AGENTS.md` is untracked and `.tmp/` is ignored. `.tmp/` holds
about 1.9 GB of acceptance evidence and four `EBWebView` trees whose cookie
tables are empty (checked directly). The earlier warning that `.tmp/` contains
provider sessions was overstated for the current tree; the rule to keep it out
of Git remains correct.

**Fix (opportunistic).** Commit the attribution policy so it is not only local,
and archive the evidence worth keeping outside the repository. Never archive
`.tmp` wholesale: any future run that logs in to a provider inside a `.tmp`
profile recreates the credential exposure.

---

### SEC-021 — `update_check_opt_in` is a dead setting

**Where.** `src-tauri/src/settings.rs:207`; never read elsewhere.

**How it works.** The field is serialized into `settings.json` and shown as a
preference, but no code consults it. It reads like a network switch that does not
exist, which is misleading in a privacy review.

**Fix (opportunistic).** Fold into SEC-006: implement the update check and read
the field, or remove the field and its UI.

---

### SEC-022 — `provider.json` cites a non-existent document

**Where.** `src-tauri/capabilities/provider.json` references
`docs/THREAT-MODEL.md`; the real file is `docs/BROWSER-THREAT-MODEL.md`.

**Fix (opportunistic).** Fix the reference, or create the missing document as
part of the SEC-001 documentation work.

---

### SEC-027 — Vite dev-server `fs.deny` bypass

**Where.** `ui/package-lock.json`; one moderate `npm audit` advisory.

**How it works.** The advisory affects the dev server's file-serving deny list.
Vite is a dev dependency and is not bundled into the installer, so exposure is
limited to a developer machine running the dev server while visiting a hostile
page.

**Fix (opportunistic).** Update Vite on the next dependency pass and confirm
`npm audit` is clean.

---

## 7. Architectural findings (foundations)

These are not vulnerabilities. They are the structural decisions that determine
whether the codebase can absorb the feature list it is being aimed at, and
whether the security properties above can be enforced once instead of
re-implemented per feature.

**Overall verdict.** The security-critical core is better engineered than the
plumbing around it. The workspace resolver, the tool registry, the approval gate
and the checkpoint lease are real seams and will survive feature growth. The
parts that crack first are the **edges**: persistence, the command layer, the
event bus, the global UI store, error semantics, and the absence of a single
policy layer.

**Capacity estimate.** A single user with a few hundred tasks and a repository of
tens of thousands of files is comfortable. Degradation begins at roughly 5,000
tasks, at tasks with thousands of transcript entries, and at 100k-file
repositories. Those numbers are derived from the code paths below, not profiled
on this machine — treat them as ordering, not measurement.

### The load-bearing pillars

| Pillar | Where | Verdict |
|--------|-------|---------|
| Workspace confinement | `workspace.rs:52` | **Strong.** One resolver, canonicalised, used by every tool and the editor. Keep it the only path constructor. |
| Tool registry | `tools.rs:131-329` | **Strong.** Schema, risk, dispatch and bridge capabilities share one table. The best seam in the codebase. |
| Approval engine | `agent.rs` approval batch, `action.rs:150` | **Adequate.** Correct per batch, but in-memory, unbounded, coupled to one active task. |
| Checkpoint lease | `checkpoints.rs:177` (`CheckpointGate`) | **Adequate.** A genuine concurrency primitive, but every task start takes a full snapshot. |
| Provider abstraction | `providers.rs:16-45` | **Adequate for three transports, weak for many.** Enum plus duplicated construction plus DOM-coupled adapters. |
| Agent loop | `agent.rs:380` | **Adequate.** One task globally (`ActiveAgent`, `agent.rs:91`), no queue, no resumability by design. |
| Persistence | `history.rs`, `settings.rs` | **Weak.** JSON files, O(n) scans, no schema version. |
| Event bus | one `evt` channel, 22 kinds | **Weak.** Unversioned, unframed, filtered ad hoc in the UI. |
| UI state | `ui/src/store.ts`, 25 `useStore()` subscribers | **Weak for growth.** Whole-tree re-render on every change. |
| Policy placement | scattered | **Weak.** Checks live in command handlers, the agent and the bridge separately. |
| Diagnostics | `request.rs`, `action.rs` ledger, bridge ring | **Not load-bearing.** In-memory only, lost on restart. |
| Session mode | `session_mode.rs` | **Not load-bearing.** Consulted only by skill authoring. |

### The pillars added in 3S-4b

| New pillar | Verdict |
|------------|---------|
| Task/authoring mutual exclusion (`check_task_start`, shared active-task lock) | **Strong.** An atomic decision instead of two preflight checks — the right shape for future exclusive operations. |
| Web-authoring consent slot (expiry, single use, invalidated on mode change) | **Strong.** Correctly modelled as backend state with a deadline, not a UI flag. |
| Web-authoring provider isolation (`build_authoring_provider`, no bridge/webview access) | **Strong.** A separate constructor makes the refusal structural rather than conditional. |
| Checkpoint gate lease (`begin_task_start`) | **Strong.** Held across the publish window, dropped in a defined order. |
| Session mode authority | **Not load-bearing.** Only authoring consults it (ARCH-012). |
| Request registry and action ledger | **Not load-bearing.** In-memory diagnostics, lost on restart (ARCH-015). |
| Recent Tasks refresh | **Weak.** Fire-and-forget refresh races the record creation (ARCH-017). |

**The pattern to keep:** every 3S-4b security property that works is modelled as
backend state — a consent slot, a lease, an atomic exclusion. **The pattern to
stop:** properties modelled as UI behaviour — mode, refresh, activation flag.
Every one of those has produced a finding in this report.

---

### ARCH-001 — Business logic lives inside Tauri command handlers

**Where.** `src-tauri/src/ui.rs` — 4,403 lines, 59 synchronous `pub fn ui_*`
commands and 16 `pub async fn ui_*` commands.

**How it works.** Each handler takes `Webview`, `State<…>` and `AppHandle`, then
performs validation, disk IO, history writes and provider construction inline.
`build_provider` (`ui.rs:2194`) is private to that layer.

**Why it matters.** Tauri runs synchronous commands on the main thread, so
`ui_tree`, `ui_history_tasks`, `ui_file_save`, `ui_skills_list` and
`ui_checkpoint_list` block window events while they touch disk. Handlers cannot
be constructed without a webview, so the strongest tests bypass the command layer
entirely — meaning argument validation and state transitions in `ui.rs` are
covered only by running the application.

**Fix.** Extract services (`tasks`, `workspace`, `history`, `skills`) that take
plain arguments and own the rules; keep handlers as thin adapters that call
`guard`, convert errors and delegate. Make IO commands `async` or wrap their
bodies in `spawn_blocking`. Test services directly.

**Verify.** The existing e2e harness pattern (`tests/agent_loop_e2e.rs`) applied
to a service function: no webview required, assertions on returned state.

---

### ARCH-002 — Transcript persistence is O(n) per append and per list

**Where.** `src-tauri/src/history.rs` — `append_once` (whole-file scan for a
duplicate entry ID), `list_tasks` (reads every `meta.json`), `read_transcript`
(reads and parses the whole file then drains).

**How it works.** `append_once` opens `transcript.jsonl`, parses every line and
compares IDs before appending. `agent.rs` calls it for every entry. `list_tasks`
walks every task directory and deserializes every `meta.json`; the composer calls
it after each send.

**Why it matters.** A 1,000-entry task turns each append into a 1,000-line read;
a 5,000-entry task performs roughly 12.5 million line reads over its life. At a
few thousand tasks, every send triggers thousands of small file reads, on the
main thread (ARCH-001).

**Fix.** Store a per-task `last_id` (or a small `index.json`) instead of scanning,
or rely on the monotonic entry ID the process already assigns and drop the
duplicate scan. Maintain one task index updated on create/rename/finish so
`list_tasks` reads one file.

**Verify.** A benchmark that appends 5,000 entries and measures the last append's
duration; it must not grow with entry count.

---

### ARCH-003 — Every task start takes a full Git snapshot on the async runtime

**Where.** `src-tauri/src/agent.rs:475` — `checkpoints::snapshot(&input.ws, "task baseline")`
called directly from the async task; also `agent.rs:956` before a tool batch.

**How it works.** Task start synchronously walks the workspace and commits a
baseline snapshot. A code comment in `checkpoints.rs` records a measured 105 s
snapshot for 13,501 files. The gate serialises checkpoint work, so a concurrent
restore waits behind it.

**Why it matters.** The user presses Send and a tokio worker is occupied for up
to minutes, on exactly the repositories where checkpointing is most valuable.
Every task pays it even when the model never writes a file.

**Fix.** Make the baseline lazy: snapshot on the first approved write. Or take an
incremental snapshot against the previous one. Run it through `spawn_blocking`
and emit a progress event. The gate already supports moving the work; the
trigger point is the problem.

**Verify.** Time Send on a 10k-file repository before and after; the command must
return in under a second and the snapshot must complete in the background.

---

### ARCH-004 — One global active task, no queue, no task registry

**Where.** `src-tauri/src/agent.rs:91` — `ActiveAgent(Mutex<Option<Arc<AgentShared>>>)`;
`ui_task_start` refuses when a task is active; `ui_approve` addresses "the"
active task.

**How it works.** There is exactly one slot. Approval routing is implicitly "the
current task's channel". Cancellation and continuation operate on that slot.

**Why it matters.** It is a fine v1 constraint, but it structurally blocks
background tasks, parallel sub-agents, queued runs, automations, and resuming
while another task finishes. Adding a second task today means redesigning
approval routing, not just adding a slot.

**Fix.** Introduce a `TaskRegistry` keyed by task ID, with per-task command
channels, approval state and cancellation. Keep "one interactive task" as a
policy decision, not a structural assumption.

**Verify.** A test that starts two tasks in registry terms, routes an approval to
the second, and confirms the first is unaffected.

---

### ARCH-005 — Provider construction is duplicated and enum-coupled

**Where.** `src-tauri/src/ui.rs:2154` (`build_authoring_provider`) and `:2194`
(`build_provider`); `src-tauri/src/providers.rs:16` (`Provider`); ~11 match sites
outside the module.

**How it works.** `Provider` is an enum matched across settings, UI, commands and
the agent loop. The two constructors repeat the local/manual branches. Web
providers are DOM-driven, so `webprov.rs` carries selector contracts with no
version field.

**Why it matters.** Each new transport requires edits in several match statements
and a new branch in two constructors. A provider redesign silently breaks
send/wait because the adapter contract is unversioned.

**Fix.** One `Provider::from_config` used by both task start and authoring, with
the command layer passing only an ID. Add `adapter_format_version` and refuse
unsupported adapters with a clear message. Move to a trait object once a fourth
transport exists.

**Verify.** Adding a stub provider requires changes in one file; the compiler
enumerates nothing else.

---

### ARCH-006 — String errors everywhere; no error taxonomy

**Where.** `ui.rs` alone has 92 `Result<_, String>` signatures; the crate uses
`String` as its error type.

**How it works.** Failures are formatted prose. `provider_send_failure` builds
sentences that encode whether a failure is retryable, and the extension matches
English text (`/timed out|disconnect|port/i`) to decide behaviour.

**Why it matters.** The UI cannot distinguish "retry safe", "outcome unknown",
"configuration", "permission" or "provider bug" without parsing English. Retry,
telemetry, support bundles, localized messages and honest interrupted-state
handling (P1d) all need that distinction.

**Fix.** Introduce `AppError { category, retryable, message }` in the service
layer, converting to `String` only at the IPC boundary. Keep the current wording
as the display message so nothing regresses.

**Verify.** A unit test maps one representative failure per category and asserts
the category and retryable flag; the extension stops text-matching.

---

### ARCH-007 — Settings have no schema version or migration path

**Where.** `src-tauri/src/settings.rs:341` — `validate_settings` validates ranges;
no `schema_version`, no migration. `save` is atomic (temp + rename), which is
good.

**How it works.** Loading deserializes the JSON into the current struct. Unknown
fields are tolerated or rejected according to serde defaults; removed fields
simply fail to appear.

**Why it matters.** Every feature adds fields. Removing or renaming one breaks
old profiles, and hand-edited settings are an explicitly supported
troubleshooting path, so drift is likely.

**Fix.** Add `schema_version: u32`, migrate on load, and document the unknown-field
policy. Keep the atomic save.

**Verify.** A fixture file at version 1 loads, migrates, and re-saves at the
current version without losing unrelated fields.

---

### ARCH-008 — One unversioned event channel with 22 kinds

**Where.** 22 `kind` values emitted from Rust (`task-started`, `agent-state`,
`transcript`, `approval-request`, `file-changed`, `command-output`,
`provider-*`, `skill-authoring`, `term-*`, `bridge-approval-request`, `notify`,
`adapters-reloaded`, …); `ui/src/approvalLifecycle.ts` classifies cards with text
heuristics.

**How it works.** Events are JSON objects on one channel with no enum, no protocol
version and no per-task sequence number. The UI buffers late task events up to 128
and guesses which task an event belongs to.

**Why it matters.** Correctness depends on heuristics. Every new feature adds a
string kind and a special case; the text-matching in `approvalLifecycle.ts` is the
symptom of events lacking identity.

**Fix.** Define a typed event enum with a numeric protocol version and a
monotonic per-task sequence number. Include `task_id` and `request_id` in every
event so the UI filters structurally.

**Verify.** A schema test that round-trips every variant; an approval card test
that routes by `task_id` with no text matching.

---

### ARCH-009 — One global UI store; whole-tree re-render per chunk

**Where.** `ui/src/store.ts` — ~60 fields in one object, `setState` replaces it
and notifies every listener; 25 `useStore()` call sites; streaming updates call
`setState` per chunk.

**How it works.** Every chunk re-renders every subscribed component, including the
transcript list, sidebar and composer.

**Why it matters.** Acceptable at 1,280×800 with short transcripts; it becomes the
UI's scaling ceiling with long chats, multiple panes or live previews. Feature
growth multiplies both subscribers and fields.

**Fix.** Split the store into slices (task, chat, settings, ui) with selector
subscriptions, or adopt a small signal library. Buffer stream chunks and flush on
animation frames instead of per chunk.

**Verify.** A render-count test: 100 stream chunks produce at most a handful of
transcript re-renders.

---

### ARCH-010 — 295 `lock().unwrap()` calls; one panic poisons a subsystem

**Where.** `grep -rn "lock().unwrap()" src-tauri/src` → 295. A few sites are
deliberately poison-tolerant (`write_workspace_file` uses
`unwrap_or_else(|poisoned| poisoned.into_inner())`); most are not.

**How it works.** A panic while holding a mutex marks it poisoned; every later
`lock().unwrap()` panics in turn. The session-mode lock is shared with consent
invalidation; the webview lifecycle lock guards mounting.

**Why it matters.** One index bug or `expect` can permanently disable a subsystem
for the rest of the process — with no recovery path short of a restart.

**Fix.** Standardise a poison policy per lock (recover for pure data, fail closed
for security state) behind one helper. Consider `parking_lot` where recovery is
safe. Document lock order in one place instead of scattered comments.

**Verify.** A test that poisons a representative lock and confirms the documented
policy is applied rather than a blanket panic.

---

### ARCH-011 — Two file-write paths with different durability guarantees

**Where.** `src-tauri/src/ui.rs:826` — `write_workspace_file` writes a unique
sibling temp file, flushes, renames, verifies, under a per-path lock.
`src-tauri/src/tools.rs:637` — agent `write_file` uses `std::fs::write` in place
and verifies afterwards.

**How it works.** The editor path is atomic. The agent path is not: a crash or
power loss mid-write leaves a truncated source file.

**Why it matters.** The agent path is the one the product is built around, and it
is the weaker of the two. Two paths also mean two sets of size limits, extension
rules and baseline checks that will drift.

**Fix.** Extract one `atomic_write(path, bytes)` (temp + fsync + rename) and use it
in both. Keep the editor's extension allow-list as a policy above it.

**Verify.** Kill the process during a large agent write; the original file must be
intact and no partial file present.

---

### ARCH-012 — Session mode is not a security boundary

**Where.** `src-tauri/src/session_mode.rs` consulted only by `skill_author`
(`require_coding_mode`, `gate_web_execution`) and `ui_mode_session_set`.
`ui/src/components/StudyMode.tsx` is presentation.

**How it works.** `ui_task_start`, tool dispatch, terminal, checkpoints and the
browser bridge never read the mode.

**Why it matters.** If Study Mode is meant to restrict what the app can do, it
does not. Future features that assume "study means read-only" would be wrong.

**Fix.** Decide explicitly: enforce the mode in one place (`policy::authorize` at
tool dispatch) or label it in the UI and docs as a presentation mode. Do not leave
it ambiguous.

**Verify.** Whichever decision is taken, a test asserts it: either a tool is
refused in study mode, or the docs and UI say it is a lens.

---

### ARCH-013 — Windows-first assumptions behind partial cross-platform claims

**Where.** `exec.rs` uses `cmd /C`; `native_host.rs` implements a Windows pipe plus
a Unix socket; `terminal.rs` prefers `pwsh.exe`/`powershell.exe`;
`clear_profile_session` returns an error on macOS; `tauri.conf.json` bundles NSIS
only.

**How it works.** Platform-specific branches exist, but only the Windows path is
exercised.

**Why it matters.** Any macOS/Linux support claim meets untested paths: session
wipe is unsupported on macOS, process-tree kill is Windows-specific, the terminal
differs. The seams exist but are unproven.

**Fix.** Write a capability matrix (feature × platform) and fail explicitly where
unsupported rather than falling through. Add at least `cargo check` per target in
CI.

**Verify.** The matrix is in the docs, and CI compiles each listed target.

---

### ARCH-014 — No single policy layer for authorization

**Where.** Approval is decided in `action::approval_required`, but the inputs
(permission mode, command guard, bridge origin, consent, workspace binding) are
gathered separately by `agent.rs`, `browser_bridge.rs`, `native_host.rs` and
`skill_author.rs`.

**How it works.** Each entry point assembles its own view of what is allowed. The
bridge and the agent route share the risk mapping but not the full check — which
is exactly how SEC-001 became possible: the pipe path never assembled the inputs
the UI path does.

**Why it matters.** Every new entry point (CLI, MCP server, extension v2,
automation) must re-implement the same checks, and divergence is not a
possibility but a certainty.

**Fix.** A `policy` module exposing
`authorize(route, tool, args, mode, consent) -> Decision`, used by every route,
with the action ledger recording the decision. Keep execution separate. This is
the single highest-leverage structural change in the codebase.

**Verify.** A table-driven test that runs the same proposal through every route
and asserts identical decisions; a new route cannot compile without calling
`authorize`.

---

### ARCH-015 — Diagnostics are in-memory and vanish on restart

**Where.** `request.rs` registry, `action::ActionLedger`, the bridge's
decided-request ring. The capability response itself says idempotency is
"in-memory ring (not durable across app restarts)".

**How it works.** All three are bounded, in-memory structures. The only durable
record is the transcript, which does not include approval decisions.

**Why it matters.** These are presented as observability and idempotency pillars
but cannot support a support bundle, an audit trail, or a crash investigation.
They also cannot answer "did the user approve this write?" after a restart.

**Fix.** Decide whether this is diagnostics or audit. For diagnostics, add a
bounded rotating JSONL session log. For audit, persist approval and execution
decisions with task ID and outcome — which also closes SEC-008.

**Verify.** Restart the app after a series of approvals; the decisions are still
queryable, and a duplicated request ID is rejected.

---

### ARCH-016 — The command layer is untestable by construction

**Where.** Handlers require `Webview`, `AppHandle` and `State<…>`. The strong
suite (`tests/agent_loop_e2e.rs`, 32 tests) drives `agent::run` directly with a
relay provider; no test exercises a command handler.

**How it works.** Because the handler is the unit that validates arguments, the
tests that exist begin below it. Everything between the IPC boundary and
`agent::run` is verified only by launching the app.

**Why it matters.** Regressions in argument validation, path checks or state
transitions in `ui.rs` are invisible to CI, and that gap grows with every command
added.

**Fix.** Combine with ARCH-001: move logic into services, then test them. For the
remaining adapters, use `tauri::test::mock_builder` for a small number of
command-level tests.

**Verify.** CI covers at least one test per service and one per command family.

---

### ARCH-017 — A command returning does not mean its record exists

**Where.** `src-tauri/src/ui.rs:2144-2147` — `ui_task_start` emits
`task-started`, spawns `agent::run` and returns. `src-tauri/src/agent.rs:424`
writes the task's `meta.json` inside that spawned future.
`ui/src/components/Composer.tsx:464` then calls `refreshTasks()` once,
fire-and-forget.

**How it works.** The frontend treats IPC completion as a barrier: it refreshes
the task list immediately after `taskStart` resolves. The backend has not yet
written the record, so the refresh can legitimately return without the new task.
The jsdom test cannot catch this because its stub returns a fixed list.

**Why it matters.** This is the architectural version of the Recent Tasks defect:
the UI reacts to an event emitted before the effect is durable. The same
assumption will appear wherever a command emits before committing.

**Fix.** Create the task record before the command returns, or emit a
`task-recorded` event after the write, and make "record exists" an invariant of
the start command. State the rule for all future commands: **emit only after the
state the event describes is committed.**

**Verify.** A test that starts a task and reads the task list in the same tick
must see the new record, with no retry or delay.

---

## 8. Consolidated fix sequence

The order below is driven by dependencies, not by severity alone. Several
moderate items must precede a critical one because they are its prerequisite.

**Phase 0 — remove the exposure (days, not weeks).**
1. SEC-001 steps 1–4: gate the pipe behind a setting, require host registration,
   explicit DACL, peer image check. This is the only finding that lets a local
   process act without a human.
2. SEC-023: move profiles to Local, restrict the ACL, wipe on switch.
3. SEC-024: extension defaults to empty and paused.
4. SEC-025: four dependency bumps plus a CI advisory gate.

Rationale: these four can be done without touching the product's feature model,
and they remove the risk that makes every other item harder to reason about.
SEC-026 (registering the host) must wait until SEC-001 is closed, or the fix
registers a client for an unauthenticated channel.

**Phase 1 — make consent real.**
5. SEC-002: context off by default, shared denylist, per-send confirmation,
   pinned selection.
6. SEC-004: versioned acceptance enforced at task start, separate from file or
   execution consent.
7. SEC-015: escalation requires confirmation; consider per-task mode pinning.
8. SEC-014 / SEC-016: bound the approval queue and the extension's proposal rate.

**Phase 2 — bound the damage.**
9. SEC-003: decide and document what `FullAccess` means; add a first-command
   confirmation; label the denylist as defence in depth.
10. SEC-005: checkpoint deletion, retention cap, "delete all local data".
11. SEC-011: quarantine instead of delete on restore.
12. SEC-007 / SEC-008 / SEC-009 / SEC-010 / SEC-012 / SEC-013: the isolated
    moderate fixes, each independently reviewable.

**Phase 3 — structure, before the next feature wave.**
13. ARCH-014 (policy layer) and ARCH-001/ARCH-016 (service split and tests)
    together — they enable everything else.
14. ARCH-017 then ARCH-002 (small, visible, and they establish the durability
    rule).
15. ARCH-006 / ARCH-007 / ARCH-008 (errors, settings version, event schema).
16. ARCH-003 (lazy checkpoint), then ARCH-004 / ARCH-012 / ARCH-015 (task registry,
    mode decision, durable audit).

**Phase 4 — release.**
17. SEC-006: signing, per-user install, signed update manifest.
18. ARCH-013: capability matrix and per-target checks.
19. Full verification per §10, plus native runtime acceptance.

**What not to do.** Do not register the native host, enable the extension by
default, or document the bridge as working until Phase 0 is complete. Do not
implement Terms acceptance before SEC-005 settles what deletion actually removes,
or the disclosure will describe behaviour that does not exist.

---

## 9. Files that must be updated

Grouped by the reason they need touching. A file appears once, with all its
reasons, so this can be used as a work list.

### Backend (Rust)

| File | Why |
|------|-----|
| `src-tauri/src/native_host.rs` | Explicit DACL, peer image check, instance cap, idle timeout, remove `permission_mode` from `bridge.status` (SEC-001, SEC-009) |
| `src-tauri/src/lib.rs` | Gate `start_native_host_server` behind setting + registration check (SEC-001) |
| `src-tauri/src/settings.rs` | `browser_bridge_enabled` default off; add `schema_version` and migrations; decide `update_check_opt_in` (SEC-001, ARCH-007, SEC-021) |
| `src-tauri/src/context.rs` | `Options::default().enabled = false`; apply shared denylist; pin the approved selection (SEC-002) |
| `src-tauri/src/sec.rs` | Host the shared sensitive-path policy; add the first-command gate helper; label the denylist as defence in depth (SEC-002, SEC-003) |
| `src-tauri/src/checkpoints.rs` | Public `is_sensitive_path`; lazy/incremental snapshot; checkpoint deletion; quarantine on restore (SEC-002, SEC-005, SEC-011, ARCH-003) |
| `src-tauri/src/webprov.rs` | `valid_profile_id` in `data_dir_for`/`clear_marker_path`; move profiles to Local; ACL; wipe on switch; cap page text (SEC-007, SEC-023, SEC-010) |
| `src-tauri/src/ui.rs` | Split into services; no `unwrap_or_default()` for web-provider context; validate profile IDs at mount; confirmation for mode escalation (SEC-002, SEC-015, ARCH-001) |
| `src-tauri/src/agent.rs` | First-command confirmation; lazy baseline; approval queue bound (SEC-003, SEC-014, ARCH-003) |
| `src-tauri/src/tools.rs` | Use the shared atomic write; sensitive-path warnings (ARCH-011, SEC-002) |
| `src-tauri/src/browser_bridge.rs` | Durable idempotency or restart-invalidates rule; refresh stale module comment (SEC-008) |
| `src-tauri/src/bridge.rs` | Length caps and origin marking for page text (SEC-010) |
| `src-tauri/src/history.rs` | Index instead of full scans; typed errors (ARCH-002, ARCH-006) |
| `src-tauri/src/providers.rs` | `Provider::from_config`; adapter format version (ARCH-005) |
| `src-tauri/src/action.rs`, `request.rs` | Persist decisions or rename to diagnostics (ARCH-015, SEC-008) |
| `src-tauri/src/session_mode.rs` | Enforce in policy or document as presentation-only (ARCH-012) |
| `src-tauri/src/` (new) `policy.rs`, `error.rs` | One authorization decision point; one error taxonomy (ARCH-014, ARCH-006) |
| `src-tauri/tauri.conf.json` | CSP directives; per-user install; signing (SEC-012, SEC-006) |
| `src-tauri/capabilities/provider.json` | Fix `docs/THREAT-MODEL.md` reference; keep scope rationale (SEC-022) |
| `src-tauri/permissions/app.toml` | New commands: bridge toggle, checkpoint delete, consent record (SEC-005, SEC-004) |
| `src-tauri/Cargo.toml` / `Cargo.lock` | Dependency bumps (SEC-025) |

### UI (Preact/TypeScript)

| File | Why |
|------|-----|
| `ui/src/components/Composer.tsx` | Context off by default; per-send confirmation with exact paths; refresh after `task-recorded` (SEC-002, ARCH-017) |
| `ui/src/components/SettingsModal.tsx` | Browser-bridge toggle default off; context defaults; escalation confirmation (SEC-001, SEC-002, SEC-015) |
| `ui/src/components/ContextPicker.tsx` | Show policy-excluded files, not only user exclusions (SEC-002) |
| `ui/src/components/Chat.tsx` | Approval queue cap; prominent command text; page-text styling (SEC-014, SEC-010) |
| `ui/src/store.ts` | Slices/selectors; buffered stream updates (ARCH-009) |
| `ui/src/App.tsx` | Subscribe per slice (ARCH-009) |
| `ui/src/tauri.ts`, `ui/src/types.ts` | New settings fields and commands |
| `ui/src/approvalLifecycle.ts` | Route by `task_id`/`request_id`, not text heuristics (ARCH-008) |

### Browser extension

| File | Why |
|------|-----|
| `browser-extension/protocol.js` | Remove or prove `user_activated` (SEC-013) |
| `browser-extension/background.js` | Defaults off; verify click proof; per-origin budget (SEC-024, SEC-013, SEC-016) |
| `browser-extension/content/*.js` | Mint the click proof at the click site (SEC-013) |
| `browser-extension/manifest.json` | `minimum_chrome_version`; per-host permission strategy; version bump |
| `browser-extension/options/main.js` | Explicit, revocable generic-host grants |
| `native-host/manifests/windows/register.ps1` | Copy the binary to the install directory; keep the parameterised origin (SEC-026) |
| `native-host/manifests/windows/com.neelima.browser_bridge.json` | Keep as a template, not a shipped artifact with a fixed ID (SEC-026) |
| `native-host/src/main.rs` | Any peer/token handshake required by the SEC-001 fix |
| `browser-extension/docs/NATIVE-HOST-PROTOCOL.md` | Mark status; update once the host is wired |
| `browser-extension/README.md`, `BUILD-STATUS.md` | They describe a bridge that cannot connect yet |

### Documentation

| File | Why |
|------|-----|
| `README.md` | Replace the "never reads, stores, logs or transmits credentials" claim with the real WebView2 persistence behaviour and the security limitations |
| `docs/BROWSER_EXTENSION.md` | State that the pipe is unauthenticated today; describe the host registration steps accurately; mark the feature as not end-to-end |
| `docs/BROWSER-THREAT-MODEL.md` | Add the pipe attack surface and the host trust boundary |
| `docs/BROWSER-TESTING.md` | Record what was tested and what was not |
| `docs/ADAPTERS.md` | Document that an adapter configures a privileged page |
| `docs/THREAT-MODEL.md` | Create it or fix the reference in `provider.json` (SEC-022) |
| `docs/ARCHITECTURE.md` | Missing. Record pillars, lock order, event protocol, platform matrix (ARCH-010, ARCH-008, ARCH-013) |
| `NEELIMA_ROADMAP.md`, `NEELIMA_WORK_DONE_LOG.md` | Record this review, the checkpoint state, and the P0–P7 sequence |
| `AGENTS.md` | Commit the attribution policy so it is not only local |

### Tests to add

- Rust: pipe DACL and peer rejection; profile-ID validation; context denylist;
  settings defaults; `needs_ask` first-command gate; duplicate request after
  restart; checkpoint deletion; atomic write under interruption.
- UI (jsdom): consent-gated send; approval queue cap; settings escalation
  confirmation; task list contains the record on the same tick.
- Extension: rejected click proof; per-origin budget; fresh-install defaults.
- CI: OSV/`cargo-audit` gate; `cargo check` per supported target.

---

## 10. Verification matrix

Each fix needs a check that fails before and passes after. "Manual" means it
cannot be established by an automated test in the current harness.

| Finding | Check | Evidence to produce |
|---------|-------|---------------------|
| SEC-001 | Re-run the Node PoC with the bridge setting off; second host binary from a foreign path | `CreateFile` denied / connection closed; peer check rejection logged |
| SEC-002 | Rust denylist test + jsdom consent test | `secrets.json` never selected; send blocked until confirmation |
| SEC-023 | `icacls` on the profiles directory; cookie table empty after provider switch | ACL listing; 0 rows |
| SEC-003 | `FullAccess` first-command prompt | Screenshot or event log showing the prompt with exact command |
| SEC-004 | Rust: web provider without acceptance refused, local provider allowed | Test output; typed error code |
| SEC-005 | Delete one checkpoint; delete all local data | Repository listing; app-data listing before/after |
| SEC-006 | `Get-AuthenticodeSignature`; tampered manifest rejected | Valid signature; rejection message |
| SEC-007 | `data_dir_for("..\\..\\x")` returns `Err` | Test output; no directory created |
| SEC-008 | Duplicate request ID after simulated restart | Rejection with `DUPLICATE` |
| SEC-009 | 20 concurrent connects | Bound reached; server still responsive |
| SEC-010 | 10 KB `reason` rejected at bridge | Test output; UI node marked as page text |
| SEC-011 | Restore with a new file present | File in quarantine; message names the path |
| SEC-012 | CSP header inspection | Header contains the three directives; no console violations |
| SEC-013 | Proposal without click proof rejected | Extension test output |
| SEC-014 | Fourth concurrent proposal queued | Test output; card cap honoured |
| SEC-015 | Escalation write without token refused | Test output |
| SEC-016 | Sixth proposal in a minute rejected | Test output |
| SEC-024 | Fresh unpacked extension on a provider page | No content script; popup shows disabled |
| SEC-025 | OSV query over updated lockfile | Zero advisories for the four crates |
| SEC-026 | `connectNative` after registration | Success; app logs the peer |
| ARCH-001/016 | Service tests without a webview | New tests in `src-tauri/tests/` |
| ARCH-002 | Append benchmark at 5,000 entries | Flat timing |
| ARCH-003 | Send timing on a 10k-file repository | Sub-second command return; background completion |
| ARCH-017 | Task visible in the same tick as start | Test asserting no retry |

**Verification that cannot be done in CI today:** code signing and update
delivery (nothing exists to test), a second Windows account, roaming-profile
behaviour in a domain, and EDR/AV reactions. Report these as unverified rather
than passing.

---

## 11. Limits of this report

- Findings marked static are code-reading evidence. Three were exploited or
  observed directly (SEC-001, SEC-023, SEC-026); the rest were not.
- No claim is made that this list is exhaustive. The review covered the Rust
  backend, the UI, the Tauri config and ACL, the extension, the native host and
  both lockfiles; it did not cover the NSIS installer internals, the Git
  implementation used by checkpoints, or third-party adapter pages.
- The capacity thresholds in §7 are derived from code paths, not profiled. The
  only measured figures in the codebase are the 105 s / 13,501-file snapshot
  comment and the runtime inventory in the companion log.
- Severity is assigned on preconditions and blast radius, not on a CVSS
  calculation. Where severity depends on a product decision (for example what
  `FullAccess` means), the report says so.
- Corrections to earlier reports are stated explicitly rather than silently
  fixed: the native-host directory exists; `register.ps1` honours
  `-ExtensionId`; `.tmp/` currently holds no cookie rows.

