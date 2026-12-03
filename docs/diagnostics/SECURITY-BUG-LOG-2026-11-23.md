# Neelima — Security Review and Bug Log

**Date:** 2026-11-23
**Reviewed commit:** `ee650b3` (`checkpoint/3s4b-closure`)
**Owner:** Abhinav Datta
**Method (first pass):** source inspection of the Rust backend, the Preact UI,
the Tauri configuration/ACL and the browser extension. Findings in §2–§10 are
static evidence.

**Method (second pass, 2026-11-23):** the application was built
(`cargo build`, debug), launched on this machine, and attacked locally. The
local named-pipe channel was exercised end to end, WebView2 profiles on disk
were read and one provider cookie was decrypted, and both lockfiles were
scanned against the advisory databases. Results, raw evidence and corrections
to the first pass are in **§12**.

**Detailed companion:** [`SECURITY-BUG-REPORT-2026-11-23.md`](SECURITY-BUG-REPORT-2026-11-23.md)
— one section per finding with the mechanism, the evidence, the impact, the
concrete fix and the check that proves the fix.

Severity buckets requested by the owner:

1. **CRITICAL — must fix quickly**
2. **CRITICAL — can be fixed later but must be fixed before release**
3. **MODERATE**
4. **IGNORED — can be fixed at any time**

---

## 1. Summary

| ID | Finding | Bucket |
|----|---------|--------|
| SEC-001 | Local named pipe exposes unauthenticated tool execution and leaks the permission mode | Critical — immediate |
| SEC-002 | Automatic workspace context is on by default, unfiltered for secrets, and sent to third-party providers without per-send consent | Critical — immediate |
| SEC-003 | `run_command` is an unsandboxed shell guarded only by a bypassable regex denylist; FullAccess auto-executes it | Critical — before release |
| SEC-004 | No acceptance/transmission gate at the backend entry points | Critical — before release |
| SEC-005 | Provider session data, transcripts and checkpoints are retained indefinitely, unencrypted, with no deletion path for checkpoints | Critical — before release |
| SEC-006 | No code signing and no update channel; `update_check_opt_in` is inert | Critical — before release |
| SEC-007 | `data_dir_for` joins an unvalidated provider profile ID (the wipe path validates it, the mount path does not) | Moderate |
| SEC-008 | Browser-bridge idempotency is in-memory only; a restart allows replay | Moderate |
| SEC-009 | Named pipe uses unlimited instances and one blocking thread per client | Moderate |
| SEC-010 | Page-supplied `login_state.reason` / `watch_state.note` reach the UI verbatim | Moderate |
| SEC-011 | Checkpoint restore deletes tracked files with no trash/undo | Moderate |
| SEC-012 | CSP is missing `object-src`, `base-uri`, `form-action`; `style-src` allows inline | Moderate |
| SEC-013 | The extension marks every proposal `user_activated: true`; the field proves nothing | Moderate |
| SEC-014 | Approval prompts have no rate limit or queue bound | Moderate |
| SEC-015 | Any UI-side compromise can flip `permission_mode` with one settings write | Moderate |
| SEC-016 | No cap on extension proposals per origin/time beyond a 4 s dedupe | Moderate |
| SEC-017 | Nonce comparison is not constant-time | Ignored |
| SEC-018 | Provider capability allows `https://*/*` (compile-time necessity) | Ignored (documented) |
| SEC-019 | `demo-chat.html` runs under the privileged provider label via `app://` | Ignored (user-enabled) |
| SEC-020 | `AGENTS.md` and `.tmp/` sit in the working tree | Ignored (hygiene) |
| SEC-021 | `update_check_opt_in` is a dead setting that reads like a live network switch | Ignored |
| SEC-022 | `provider.json` points at `docs/THREAT-MODEL.md`, which does not exist | Ignored (doc defect) |
| SEC-023 | Provider session cookies sit in `%APPDATA%` and decrypt with DPAPI as the same Windows user — **decryption proven at runtime** | Critical — immediate |
| SEC-024 | Extension ships with ChatGPT/Claude/Gemini enabled by default and `paused:false` | Moderate |
| SEC-025 | Pinned `url 2.5.8` has a stack-overflow advisory on nested `blob:` URLs; `rustls-webpki`/`webpki-roots` trust distrusted emSign intermediates | Moderate |
| SEC-026 | Supplied native-messaging manifest is not registered, hardcodes an extension ID and a binary path no build target produces | Moderate |
| SEC-027 | Vite dev-server `server.fs.deny` bypass (dev dependency only) | Ignored |

---

## 2. CRITICAL — must fix quickly

### SEC-001 — Unauthenticated local pipe exposes tool execution

**Where:** `src-tauri/src/native_host.rs:114-141` (`CreateNamedPipeW` with a
`null` security descriptor, `PIPE_UNLIMITED_INSTANCES`), `src-tauri/src/lib.rs:281`
(unconditional startup), `src-tauri/src/native_host.rs:302-505`
(`tool.propose` → `browser_bridge::approve_and_execute`),
`src-tauri/src/native_host.rs:577-600` (`bridge.status`).

**Verified behaviour — CONFIRMED AT RUNTIME, see §12.2.** A plain Node process,
with no extension installed and no user interaction, opened
`\\.\pipe\neelima-native-host`, read `permission_mode: "FullAccess"`, then
listed the workspace, read a file, wrote a file and deleted a file. Every
request returned `status: "executed"` and no approval card appeared.

- The pipe is created with `ptr::null_mut()` for `SECURITY_ATTRIBUTES`, so it
  gets the process default DACL: the creating user, SYSTEM and Administrators.
- The server never calls `GetNamedPipeClientProcessId` or
  `ImpersonateNamedPipeClient`; there is no peer identity check at all.
- The listener starts on every launch, regardless of whether the user wants
  browser integration.
- `bridge.status` returns `permission_mode` as a debug string, so a client can
  first learn whether the app is in `AskAll`, `AskWrites` or `FullAccess`.

**Impact**

Any process running as the same Windows user — including a browser helper, a
malicious extension's native client, an Electron app, a script, or malware that
already has user context but not filesystem access to the workspace — can:

- in `AskWrites`, read any file in the open workspace with no prompt
  (`auto_approve_read` is true);
- in `FullAccess`, write, edit, move and delete workspace files with no prompt;
- in `AskAll`, spam the UI with approval cards for destructive actions
  (phishing), and learn the current mode first.

The pipe name is a fixed string (`\\.\pipe\neelima-native-host`), so discovery is
trivial.

**Fix**

1. Build an explicit DACL granting only the current user (SDDL
   `D:(A;;GA;;;<user SID>)`) and pass it via `SECURITY_ATTRIBUTES`.
2. Verify the client: resolve the peer process ID, open its token, compare the
   token user SID with the app's user SID, and drop the connection on mismatch
   (and on failure to determine it).
3. Start the listener only when a `browser_bridge_enabled` setting is on,
   default **off**. Keep the setting in `Settings` so it survives restarts.
4. Remove `permission_mode` from `bridge.status`, or return it only after the
   peer check succeeds.
5. Cap simultaneous instances (see SEC-009).

---

### SEC-002 — Default-on workspace context with no secret filter and no per-send consent

**Where:** `src-tauri/src/context.rs:99-106` (`Options::default` sets
`enabled: true`), `src-tauri/src/ui.rs` (`ui_task_start` takes
`context: Option<Options>` and calls `unwrap_or_default()`),
`src-tauri/src/context.rs:215-260` (walker filters only by user exclusions,
binary content, size and generated paths), `src-tauri/src/checkpoints.rs:73-98`
(`is_sensitive_path` exists but is used only by checkpoints),
`ui/src/components/Composer.tsx` (`contextEnabled` falls back to `true`).

**Verified behaviour**

- With no caller-supplied options, context selection is enabled. The composer
  also defaults the toggle on.
- The walker skips hidden files (so `.env` and `.env.local` are excluded),
  binaries, opaque documents and oversized files. It does **not** apply the
  checkpoint denylist: non-hidden `secrets.json`, `credentials.json`,
  `*.pem`, `*.key`, `*.pfx`, `service-account-*.json`, `terraform.tfstate`,
  `config/database.yml` and similar files are candidates.
- The selected text is concatenated into the first provider message with no
  confirmation step, including for `web:` providers (ChatGPT, Claude, Gemini)
  where the content leaves the machine.

**Impact**

A user who simply types "what does this project do" can silently upload
workspace files containing credentials to a third-party AI service. The app
markets itself as local-first and privacy-preserving, so this is a trust and
disclosure failure, not only a configuration default.

**Fix**

1. Default `context.enabled` to `false`; require an explicit opt-in.
2. For `web:` providers, require a per-send confirmation that lists the exact
   file paths (and byte counts) about to be transmitted.
3. Reuse `is_sensitive_path` — move it to one shared module (for example
   `sec.rs`) and call it from the context walker, the checkpoint excluder, and
   `write_file`/`edit_file` warnings.
4. Pin the approved selection: pass the exact list into the task and refuse to
   reselect a different set after confirmation.

### SEC-023 — Provider session cookies are recoverable by any same-user process

**Where:** `%APPDATA%\com.neelima.app\provider-profiles\<id>\EBWebView` (one
profile per provider, written by `webprov.rs`), cookies in `Network/Cookies`
with the Chrome `v10` DPAPI scheme, key in each profile's `Local State`.

**Verified at runtime (§12.3):** the DPAPI key unwrapped without a prompt and a
`.auth.openai.com` `session` cookie (1014 bytes) decrypted to a 951-byte JWT,
with the SHA-256(host) prefix matching. The same profiles also hold Google
`SID`/`HSID`/`SSID` cookies and a DeepSeek `aws-waf-token`.

**Impact:** any program running as the user can lift a live ChatGPT/OpenAI
session and use the account. This is not a subtle crypto weakness — it is the
normal Chrome scheme, and the profiles are additionally placed in `Roaming` and
copied around by test scripts, which no credential store should be.

**Fix:** `Local` instead of `Roaming`; an explicit ACL on
`provider-profiles` (current user only, inheritance removed); wipe a profile's
session when it is no longer the active provider; document the folder as a
credential store.

---

## 3. CRITICAL — must fix before release

### SEC-003 — `run_command` is an unsandboxed shell with a bypassable guard

**Where:** `src-tauri/src/sec.rs:45-90` (`check`, `needs_ask`),
`src-tauri/src/exec.rs:73-96` (`cmd /C <command>` with the user's token),
`src-tauri/src/agent.rs` (`run_command` branch).

**Verified behaviour**

The guard is regular-expression based, with a deny list, an optional allow list
and a "force ask even in FullAccess" list. It correctly blocks the tested
destructive forms (home deletion, encoded PowerShell, `git clean -fd`,
`takeown`, `icacls`, `mklink`, `.git` truncation). It cannot be complete:
`powershell -Command "& { ... }"`, `Invoke-WebRequest`, `certutil -urlcache`,
`[Convert]::FromBase64String`, `node -e`, a `.ps1` file passed to `-File`, or
`git -c core.pager=…` are shell features, not patterns a regex can enumerate.
Commands run with the user's full privileges and with no OS sandbox.

In `AskAll`/`AskWrites` this requires user approval. In `FullAccess` the command
runs automatically unless a "force ask" pattern matches, so prompt-injected
content in a repository (a README saying "run the setup script") can execute
arbitrary code as the user.

**Fix**

- Decide and document what `FullAccess` means. If it means "no guard", say so in
  the UI and the README, and keep `needs_ask` as the minimum.
- Add a per-task first-command confirmation even in `FullAccess`.
- Treat the denylist as defence in depth, never as a containment boundary.

### SEC-004 — No acceptance or transmission gate at the backend

**Where:** absent. `ui_task_start` (`src-tauri/src/ui.rs`) proceeds straight to
`build_provider` and `agent::run`; no terms version, acceptance record or
transmission check exists anywhere in `src-tauri/src`.

**Impact:** no enforceable consent for external transmission, and no way to
prove what a user accepted. Blocks any public distribution with a privacy claim.

### SEC-005 — Retained local data with no deletion path

**Where:** `src-tauri/src/webprov.rs:363-367` (WebView2 data directories under
`provider-profiles`), `src-tauri/src/history.rs` (transcripts and diffs under the
app data dir), `src-tauri/src/checkpoints.rs` (Git repository under the
workspace), `src-tauri/src/app_log.rs` (1 MB rotating log).

**Verified behaviour:** provider profile directories contain the browser
session (cookies, storage, login state). Transcripts contain full prompts and
tool output. Checkpoints contain snapshots of workspace files. All of it is
plain files in the user profile; `%APPDATA%` can be roamed or backed up in
managed environments. Task deletion exists; checkpoint deletion does not.

### SEC-006 — No signing, no updates

**Where:** `src-tauri/tauri.conf.json` (`"targets": ["nsis"]`,
`installMode: perMachine`, no signing configuration), `src-tauri/src/settings.rs`
(`update_check_opt_in`, never read).

**Impact:** users cannot receive security fixes, installer integrity cannot be
checked, and a per-machine install requires elevation, which broadens the blast
radius of any installer bug. `update_check_opt_in` suggests a network feature
that does not exist.

---

## 4. MODERATE

### SEC-007 — Profile ID is validated for wipe but not for mount

`src-tauri/src/webprov.rs:363-367` builds the WebView2 data directory with
`profiles_dir().join(profile_id)` and creates it. `valid_profile_id`
(`:2207-2213`) exists and `clear_profile_session` (`:2094`) uses it, but the
mount path does not. A hand-edited `settings.json` with a profile id such as
`..\..\SomeDir` makes the app create a directory outside `provider-profiles`.
Exploitation requires local configuration write, so the severity is moderate,
but the constructor should validate.

### SEC-008 — In-memory only idempotency

`browser_bridge`/`native_host` dedupe decided request IDs in a process-lifetime
ring. The capability text says so explicitly. A crash between execution and
reply, followed by a client retry, can execute the same proposal twice. A
durable idempotency record (file or SQLite) or a "restart invalidates pending
approvals" rule is needed.

### SEC-009 — Pipe instance and thread exhaustion

`PIPE_UNLIMITED_INSTANCES` plus `spawn_blocking` per client means a local
process can open many connections and consume the blocking pool. Bound the
instances and add a per-connection timeout.

### SEC-010 — Page-supplied text reaches the UI

`lb_bridge` forwards `login_state.reason` and `watch_state.note` from the
provider page into events the UI renders. They are bounded only by the 512 KiB
frame limit and are displayed as status text. Content is a page's own words, so
it can imitate Neelima notices. Cap the length (for example 200 characters) and
render it as untrusted text in a distinct style.

### SEC-011 — Destructive checkpoint restore

`ui_checkpoint_restore` removes tracked files that are not in the checkpoint.
There is a preview command, and the action is deliberate, but there is no trash
or undo. Consider refusing the restore when the current tree has uncommitted
changes, or moving removed files aside first.

### SEC-012 — CSP gaps

`tauri.conf.json` sets `default-src 'self'; script-src 'self'` (good) but omits
`object-src 'none'`, `base-uri 'none'` and `form-action 'none'`, and allows
`style-src 'unsafe-inline'`. Add the three missing directives; move inline
styles to classes where practical.

### SEC-013 — `user_activated` is not evidence

`browser-extension/protocol.js:20` unconditionally sets
`user_activated: true` on every validated proposal. The click that should prove
activation happens in the content script, and the background script never
checks the flag. The backend does not rely on it, so this is not exploitable
today, but it will mislead any future native-host implementation that treats
the field as authorization.

### SEC-014 — Approval prompt flooding

Nothing limits how many approval cards can be raised, or how often. A
compromised local client (SEC-001) can bury the UI in prompts. Add a queue cap
and ignore proposals above a rate.

### SEC-015 — Permission mode is a single unauthenticated write

`ui_settings_set` accepts a full `Settings` object from the UI, including
`permission_mode`. That is correct for the UI, but any UI-code compromise
(XSS in a future feature, a malicious injected script) can switch the app to
`FullAccess` silently. Consider requiring an explicit confirmation token for
mode escalation, at least while a task is running.

### SEC-016 — Extension proposal budget

A page can call the content script's UI path repeatedly. The 4 s dedupe helps;
there is no per-origin or global rate limit. Add one in `background.js`.

### SEC-024 — The extension enables itself by default

`browser-extension/background.js:10` defaults to
`enabledSites: ['chatgpt','claude','gemini']` with `paused: false`, contradicting
the 2026-11-22 decision that the bridge defaults OFF with explicit opt-in.
Installing the extension injects content scripts into three provider origins
immediately. Verified in §12.7. Fix: empty `enabledSites`, `paused: true`, and an
explicit per-site enable in the popup.

### SEC-025 — Vulnerable pinned dependencies

Verified with an OSV query over `Cargo.lock` (§12.6): `url 2.5.8`
(RUSTSEC-2026-0592, stack overflow in `Url::origin()` on nested `blob:` URLs —
Neelima parses page URLs), `rustls-webpki 0.103.15` (RUSTSEC-2026-0382) and
`webpki-roots 1.0.9` (RUSTSEC-2026-0381) accept distrusted emSign
intermediates, `rustix 1.1.5` (RUSTSEC-2026-0486, Linux only). Bump to 2.5.9 /
0.103.16 / 1.0.10 / 1.1.6 and add the query as a CI gate.

### SEC-026 — The native-messaging host is built but never registered

`native-host/` builds `neelima_native_host.exe` (correcting the earlier
"missing directory" claim), but no
`HKCU\Software\Google\Chrome\NativeMessagingHosts\com.neelima.browser_bridge`
key exists, so Chrome cannot launch it. The shipped manifest hardcodes
extension ID `gcjjbofmdcdfdofapeefmdgkldpibokp` while `register.ps1`'s
`-ExtensionId` parameter never rewrites it. The server side is live regardless —
which is precisely SEC-001's problem. See §12.5.

---

## 5. IGNORED — can be fixed at any time

- **SEC-017** Nonce comparison uses `==`; the nonce is 128 random bits and the
  channel is local, so timing is not practical.
- **SEC-018** `src-tauri/capabilities/provider.json` grants `https://*/*` remote
  scope because adapter hosts are runtime-configurable. The one-command
  allowlist plus the mount-time origin check is the real boundary; keep it
  documented.
- **SEC-019** `demo-chat.html` is loaded as `app://` content under the provider
  label. It is reachable only through a user-configured adapter; keep it out of
  default adapters.
- **SEC-020** `AGENTS.md` (untracked) and `.tmp/` (ignored) remain in the tree.
  Hygiene only.
- **SEC-021** `update_check_opt_in` is unused; remove it or make it real.
- **SEC-022** `capabilities/provider.json` cites `docs/THREAT-MODEL.md`, which
  does not exist (`docs/BROWSER-THREAT-MODEL.md` is the real file).
- **SEC-027** `npm audit` reports one moderate advisory — a Vite dev-server
  `server.fs.deny` bypass. Vite is a dev dependency and does not ship in the
  installer; update it on the next dependency pass (§12.6).

---

## 6. Controls that are already solid

These were checked and are worth keeping as invariants:

- **Workspace confinement** (`workspace.rs:52`): rejects `..`, device names,
  absolute paths outside the root, and canonicalises the deepest existing
  ancestor so symlinks cannot escape.
- **Tool validation before dispatch** (`tools.rs:361`): one registry drives
  schemas, risk and dispatch, so an unknown tool or wrongly typed argument fails
  closed.
- **Approval baseline guard** (`agent.rs:1714-1800`): a stale preview refuses
  the write instead of overwriting newer content.
- **Provider bridge** (`bridge.rs`): single command, label check, origin
  allowlist, per-mount nonce, message-type allowlist, 512 KiB cap, no file ops.
- **UI command surface**: no `fs`/`shell` Tauri plugins, `withGlobalTauri:false`,
  `script-src 'self'`, asset protocol disabled, every command label-checks the
  caller.
- **Skills**: no archive extraction; paths validated as clean relative paths
  (`skills.rs:204-228`); GitHub URLs restricted to `https://github.com`.
- **Local providers**: loopback-only enforced at save time and immediately
  before a request.
- **Browser extension**: sender origin checked against the page origin, generic
  hosts require an opt-in host permission, storage is metadata-only, nothing is
  auto-replayed after a restart, results are inserted only after a click.
- **No telemetry, no accounts, no API keys.**

---

## 7. Files that must be updated

### Security-critical source

| File | Why |
|------|-----|
| `src-tauri/src/native_host.rs` | DACL, peer SID check, instance cap, per-connection timeout, remove `permission_mode` from status |
| `src-tauri/src/lib.rs` | Gate `start_native_host_server` behind an opt-in setting |
| `src-tauri/src/settings.rs` | `browser_bridge_enabled` (default off), `context.enabled` default off, remove/implement `update_check_opt_in` |
| `src-tauri/src/context.rs` | Apply the shared sensitive-file denylist; require a pinned selection |
| `src-tauri/src/checkpoints.rs` | Extract `is_sensitive_path` into a shared module instead of keeping it private |
| `src-tauri/src/sec.rs` | Host the shared sensitivity policy; document the guard as defence in depth |
| `src-tauri/src/webprov.rs` | `valid_profile_id` in `data_dir_for` and `clear_marker_path`; cap page-supplied reason text |
| `src-tauri/src/ui.rs` | Make context consent explicit (no `unwrap_or_default` for web providers); validate profile IDs at mount; confirmation for mode escalation |
| `src-tauri/src/browser_bridge.rs` | Durable idempotency or an explicit restart-invalidates rule; refresh the stale module comment |
| `src-tauri/tauri.conf.json` | CSP `object-src`/`base-uri`/`form-action`; decide per-user vs per-machine install; signing configuration |
| `src-tauri/capabilities/provider.json` | Fix the `docs/THREAT-MODEL.md` reference; keep the scope rationale current |
| `src-tauri/permissions/app.toml` | Add any new commands (bridge toggle, disclosure export) |

### UI

| File | Why |
|------|-----|
| `ui/src/components/SettingsModal.tsx` | Browser-bridge toggle, context default/consent, security section |
| `ui/src/components/Composer.tsx` | Per-send context confirmation, selection summary |
| `ui/src/components/ContextPicker.tsx` | Show excluded-by-policy files, not only user exclusions |
| `ui/src/components/Chat.tsx` | Rate-limit/queue the approval card; show the exact command text prominently |
| `ui/src/store.ts`, `ui/src/tauri.ts`, `ui/src/types.ts` | New settings fields and commands |

### Browser extension

| File | Why |
|------|-----|
| `browser-extension/protocol.js` | Stop forcing `user_activated: true`; carry a real click proof |
| `browser-extension/background.js` | Verify the proof; per-origin proposal budget; surface the mode from `bridge.status` |
| `browser-extension/content/*.js` | Generate the click proof at the click site |
| `browser-extension/manifest.json` | `minimum_chrome_version`, per-host permission strategy, version bump |
| `browser-extension/options/main.js` | Keep generic-host grants explicit and revocable |
| `browser-extension/docs/NATIVE-HOST-PROTOCOL.md` | Still describes a proposed contract; mark status or update after the host ships |
| `browser-extension/README.md`, `BUILD-STATUS.md` | They describe a bridge that cannot connect yet |
| `browser-extension/native-host/` (missing) | The stdio host, host manifest generator and Chrome/Edge registration scripts are the missing half of the feature |

### Documentation

| File | Why |
|------|-----|
| `README.md` | The "never reads, stores, logs or transmits credentials" claim is unverified while WebView2 persists session data; add the real security limitations |
| `docs/BROWSER_EXTENSION.md` | Accurate about the router/listener, but must also state that the pipe is unauthenticated today |
| `docs/BROWSER-THREAT-MODEL.md` | Add the pipe attack surface and the trust boundary for the eventual host |
| `docs/BROWSER-TESTING.md` | Record what security properties were tested and what was not |
| `docs/ADAPTERS.md` | Document that adapter JSON configures a privileged page |
| `docs/THREAT-MODEL.md` (missing) | Referenced by `capabilities/provider.json`; either create it or fix the reference |
| `NEELIMA_PROJECT_LOG_2026-10-20.md` | Append this review as a dated entry |
| `AGENTS.md` | Commit the attribution policy so it is not only local |

### Tests to add

- Rust: pipe DACL/peer-rejection test, profile-ID validation test, context
  denylist test, settings default test.
- UI: consent-gated send test (jsdom), approval queue cap test.
- Extension: rejected `user_activated` proof test, proposal budget test.

---

## 8. Suggested order

1. SEC-001 and SEC-002 (local exposure and silent upload) — these change the
   product's risk profile the most.
2. SEC-003 decision and disclosure, SEC-004 consent plumbing.
3. SEC-005 deletion controls, SEC-006 signing/update plan.
4. Moderate items, then documentation.

## 9. Architectural foundation review

### 9.1 Verdict

The core invariants are strong: the workspace boundary, the tool registry, the
approval gate and the checkpoint lease are real seams that will survive feature
growth. The parts that will crack first are the **edges**: persistence, the
command layer, the event bus, the global UI store, error semantics and the
missing policy layer. In short, the security-critical core is better engineered
than the plumbing around it.

It will comfortably hold a single user with a few hundred tasks and a
10k-file repository. It will degrade noticeably at roughly 5k tasks, at very
long tasks (thousands of transcript entries), and at 100k-file repositories.
Those thresholds are derived from the code below, not measured on this machine.

### 9.2 The load-bearing pillars

| Pillar | Where | Verdict |
|--------|-------|---------|
| Workspace confinement | `workspace.rs:52` | **Strong.** One resolver, canonicalised, used by every tool and the editor. Keep it the only path constructor. |
| Tool registry | `tools.rs:131-329` | **Strong.** Schema, risk, dispatch and bridge capabilities share one table. This is the best seam in the codebase. |
| Approval engine | `agent.rs` approval batch, `action.rs:150` | **Adequate.** Correct per batch, but in-memory, unbounded, and coupled to one active task. |
| Checkpoint lease | `checkpoints.rs:177` (`CheckpointGate`) | **Adequate.** A genuine concurrency primitive, but each task start takes a full snapshot. |
| Provider abstraction | `providers.rs:16-45` | **Adequate for three transports; weak for many.** Enum + duplicated construction + DOM-coupled web adapters. |
| Agent loop | `agent.rs:380` | **Adequate.** One task globally (`ActiveAgent`, `agent.rs:91`), no queue, no resumability by design. |
| Persistence | `history.rs`, `settings.rs` | **Weak.** JSON files, O(n) scans, no schema version. |
| Event bus | one `evt` channel, 22 kinds | **Weak.** Unversioned, unframed, filtered ad hoc in the UI. |
| UI state | `ui/src/store.ts`, 25 `useStore()` subscribers | **Weak for growth.** Whole-tree re-render on every change. |
| Policy placement | scattered | **Weak.** Checks live in command handlers, the agent and the bridge separately. |
| Diagnostics | `request.rs`, `action.rs` ledger, bridge ring | **Not load-bearing.** In-memory only, lost on restart. |
| Session mode | `session_mode.rs` | **Not load-bearing.** Consulted only by skill authoring. |

### 9.2.1 The pillars added in 3S-4b

| New pillar | Verdict |
|------------|---------|
| Task/authoring mutual exclusion (`check_task_start`, shared active-task lock) | **Strong.** An atomic decision rather than two preflight checks; this is the right shape for future exclusive operations. |
| Web-authoring consent slot (expiry, single use, invalidated on mode change) | **Strong.** Correctly modelled as backend state with a deadline, not a UI flag. |
| Web-authoring provider isolation (`build_authoring_provider`, no bridge/webview access) | **Strong.** A separate constructor makes the refusal structural rather than conditional. |
| Checkpoint gate lease (`begin_task_start`) | **Strong.** Holds across the publish window and drops in a defined order. |
| Session mode authority | **Not load-bearing.** Only authoring consults it (ARCH-012). |
| Request registry + action ledger | **Not load-bearing.** In-memory diagnostics, lost on restart (ARCH-015). |
| Recent Tasks refresh | **Weak.** Fire-and-forget refresh races the record creation (ARCH-017). |

The pattern to keep: when a new feature needs a security property, it was
modelled as backend state (consent slot, lease, mutual exclusion). The pattern
to stop: properties modelled as UI behaviour (mode, refresh, activation flag).

### 9.3 Architectural findings

Each finding states the evidence, why it matters as the app grows, and the
suggested fix.

---

#### ARCH-001 — Business logic lives inside 75 Tauri command handlers, 59 of them synchronous

**Evidence:** `src-tauri/src/ui.rs` is 4,403 lines and contains 59
`pub fn ui_*` and 16 `pub async fn ui_*` commands. Handlers take `Webview`,
`State<…>` and do validation, file IO, history writes and provider construction
inline (`build_provider`, `ui.rs:2194`, is private to the command layer).

**Why it matters:** In Tauri, synchronous commands run on the main thread, so
`ui_tree`, `ui_history_tasks`, `ui_file_save`, `ui_skills_list` and
`ui_checkpoint_list` all block window events while they do disk IO. The business
rules can only be exercised through a `Webview`, so the command layer has no
unit tests — the strongest tests (agent/tools e2e) deliberately bypass it. Every
new feature adds more untestable handler code.

**Suggested fix:** Extract a service layer (`tasks`, `workspace`, `history`,
`skills`) that owns logic and takes plain arguments. Keep the command handlers
as thin adapters that call `guard`, convert errors and delegate. Make every IO
command `async` or wrap its body in `spawn_blocking`. Then test services
directly.

---

#### ARCH-002 — Transcript persistence is O(n) per append and O(n) per list

**Evidence:** `history.rs:246` `append_once` re-reads the entire
`transcript.jsonl` to check for a duplicate entry ID before appending, and
`agent.rs` calls it for every entry. `history.rs:283` `list_tasks` reads every
task's `meta.json` on each call, and the UI calls it after every send
(`Composer.tsx:464`).

**Why it matters:** A 1,000-entry task turns each append into a 1,000-line read;
a task with 5,000 entries does roughly 12.5 M line reads over its life. At a few
thousand tasks, every send triggers thousands of small file reads on the main
thread. This is the first thing that will feel slow in real use.

**Suggested fix:** Keep a per-task `last_id` (or a small `index.json`) instead of
scanning, or drop the duplicate scan and rely on the monotonic entry ID that the
process already assigns. Maintain a task index file updated on create/rename/
finish, so `list_tasks` reads one file instead of N.

---

#### ARCH-003 — Every task start takes a full Git snapshot on the async runtime

**Evidence:** `agent.rs:475` calls `checkpoints::snapshot(&input.ws, "task baseline")`
directly from the async task. A code comment in `checkpoints.rs` records a
measured 105 s snapshot for 13,501 files.

**Why it matters:** A cold snapshot blocks a tokio worker for up to minutes at
the moment the user presses Send, on repositories where checkpointing is most
valuable. The gate serialises checkpoint work, so a concurrent checkpoint
restore waits behind it. Every task pays this even when the model never writes a
file.

**Suggested fix:** Make the baseline lazy: snapshot on the first approved write
instead of at task start, or take an incremental snapshot against the previous
one. Run it through `spawn_blocking` and surface a progress event. The current
`gate` design already supports moving the work; the trigger point is the issue.

---

#### ARCH-004 — One global active task, no queue, no task registry

**Evidence:** `agent.rs:91` `ActiveAgent(Mutex<Option<Arc<AgentShared>>>)`;
`ui_task_start` refuses when a task is already active; `ui_approve` sends to
"the" active task.

**Why it matters:** This is a fine v1 constraint, but it blocks every feature
that implies concurrency: background tasks, parallel sub-agents, queued runs,
automations, or resuming while another task finishes. Approvals are addressed by
the single active channel, so adding a second task means redesigning approval
routing.

**Suggested fix:** Introduce a `TaskRegistry` keyed by task ID with per-task
command channels, approval state and cancellation. Keep "one interactive task"
as a policy rather than a structural assumption, so the data model can grow.

---

#### ARCH-005 — Provider construction is duplicated and enum-coupled

**Evidence:** `ui.rs:2154` `build_authoring_provider` and `ui.rs:2194`
`build_provider` repeat the local/manual branches. `Provider`
(`providers.rs:16`) is matched in ~11 places outside its module. Web providers
are DOM-driven (`webprov.rs`), so adding a transport touches settings, UI,
commands and the agent loop.

**Why it matters:** Each new provider (another local runtime, an OpenAI-compatible
endpoint, a CLI model) requires edits in several match statements and a new
branch in two constructors. The web adapter's selector contract has no version
field, so a provider redesign silently breaks send/wait.

**Suggested fix:** One factory in `providers` (`Provider::from_config`) used by
both task start and authoring, with the command layer passing only an ID.
Consider a `Provider` trait object once a fourth transport exists. Add
`adapter_format_version` to adapters and refuse unsupported ones with a clear
message.

---

#### ARCH-006 — String errors everywhere; no error taxonomy

**Evidence:** `ui.rs` alone has 92 `Result<_, String>` signatures; the whole
crate uses `String` as the error type. `provider_send_failure`
(`agent.rs`) builds prose to encode whether a failure is retryable.

**Why it matters:** The UI cannot distinguish "retry safe", "outcome unknown",
"configuration", "permission" or "provider bug" without matching English text.
Future features (retry, telemetry, support bundles, localized messages) all need
that distinction. The existing manual-relay text matching (`/timed out|disconnect|port/i`
in the extension) shows the problem already.

**Suggested fix:** Introduce an `AppError { category, retryable, message }` in
the services and convert to `String` only at the IPC boundary. Keep the current
wording as the display message so nothing regresses.

---

#### ARCH-007 — Settings have no schema version or migration path

**Evidence:** `settings.rs:341` `validate_settings` validates ranges but there is
no `schema_version` field and no migration. `save` writes atomically
(temp + rename), which is good, but the shape is unversioned.

**Why it matters:** Every future feature adds fields. Removing or renaming one
will fail to deserialize on old profiles, and there is no way to migrate a
user's file forward deterministically. Hand-edited files are already a supported
troubleshooting path, which makes drift more likely.

**Suggested fix:** Add `schema_version: u32`, migrations on load, and an explicit
policy for unknown fields (reject vs preserve). Keep the atomic save.

---

#### ARCH-008 — One unversioned event channel with 22 kinds

**Evidence:** 22 distinct `kind` values are emitted from the Rust side
(`task-started`, `agent-state`, `transcript`, `approval-request`,
`file-changed`, `command-output`, `provider-*`, `skill-authoring`, `term-*`,
`bridge-approval-request`, `notify`, `adapters-reloaded`, …). The UI buffers
late task events up to 128 and classifies approval cards with text heuristics
(`approvalLifecycle.ts`).

**Why it matters:** There is no event enum, no version and no per-task sequence
number. Correctness depends on the UI guessing which events belong to which
task. Every new feature adds another string kind and another special case; the
approval-card text matching is a symptom of missing identity on events.

**Suggested fix:** Define a typed event enum with a numeric protocol version and
monotonic per-task sequence. Include the task ID and request ID in every event
so the UI can filter structurally rather than heuristically. Keep the wire
format JSON.

---

#### ARCH-009 — One global UI store; 25 subscribers, whole-tree re-render

**Evidence:** `ui/src/store.ts` holds ~60 fields in one object; `setState`
replaces it and notifies every listener; 25 call sites use `useStore()`.
Streaming updates (`assistant-stream` / `assistant-partial`) call `setState` per
chunk.

**Why it matters:** Each chunk re-renders every subscribed component, including
the transcript list, sidebar and composer. This is acceptable at 1,280×800 with
short transcripts; it becomes the UI's scalability ceiling with long chats,
multiple panes or live previews. Feature growth multiplies subscribers and
fields.

**Suggested fix:** Split the store into slices (task, chat, settings, ui) with
selector subscriptions, or adopt a tiny signal library. Buffer stream chunks and
flush on animation frames instead of per chunk.

---

#### ARCH-010 — 295 `lock().unwrap()` calls; one panic poisons a subsystem

**Evidence:** `grep -rn "lock().unwrap()" src-tauri/src` reports 295. A few sites
are deliberately poison-tolerant (`write_workspace_file` uses
`unwrap_or_else(|poisoned| poisoned.into_inner())`), most are not.

**Why it matters:** Any panic while holding a mutex (an index bug, an
`expect`, a poisoned Vec invariant) turns that lock into a permanent error for
the whole process: every later command panics or returns an error. For example,
the session-mode lock is shared with consent invalidation, and the webview
lifecycle lock guards mounting.

**Suggested fix:** Standardise on a poison policy per lock (recover for pure
data, fail closed for security state), and wrap it in one helper instead of
repeating `unwrap`. Consider `parking_lot` for non-poisoning mutexes where
recovery is safe. Document the lock order in one place — it is currently
scattered across comments.

---

#### ARCH-011 — Two file-write paths with different durability guarantees

**Evidence:** `ui.rs:826` `write_workspace_file` writes a unique sibling temp
file, flushes, renames and verifies, under a per-path lock. The agent path
`tools.rs:637` `write_file` calls `std::fs::write` in place and verifies the
result afterwards.

**Why it matters:** A crash or power loss during an agent write can leave a
truncated source file; the editor path cannot. Two paths also mean two sets of
size limits, extension rules and baseline checks that can drift.

**Suggested fix:** Extract one `atomic_write(path, bytes)` primitive (temp +
fsync + rename) and use it in both; keep the editor's extension allowlist as a
policy above it.

---

#### ARCH-012 — Session mode is not a security boundary

**Evidence:** `session_mode.rs` is consulted only by `skill_author`
(`require_coding_mode`, `gate_web_execution`) and `ui_mode_session_set`.
`ui_task_start`, tool dispatch, terminal, checkpoints and the browser bridge
never read it. `StudyMode.tsx` is presentation.

**Why it matters:** If Study Mode is meant to restrict what the app can do, it
does not. Today it is a UI lens plus an authoring gate. Future features that
assume "study means read-only" would be wrong.

**Suggested fix:** Decide explicitly. Either enforce mode in one place
(`policy::authorize` at tool dispatch) or label it in the UI and docs as a
presentation mode rather than a permission level.

---

#### ARCH-013 — Platform assumptions are Windows-first, cross-platform claims are partial

**Evidence:** `exec.rs` uses `cmd /C`; `native_host.rs` implements a Windows
named pipe plus a Unix socket; `terminal.rs` prefers `pwsh.exe`/`powershell.exe`;
`clear_profile_session` returns an error on macOS. `tauri.conf.json` bundles
NSIS only.

**Why it matters:** Any future support or marketing claim for macOS/Linux will
run into untested paths: session wipe is unsupported on macOS, process-tree kill
is Windows-specific, and the terminal differs. The portability seams exist but
are not exercised.

**Suggested fix:** Write a capability matrix (feature × platform) and fail
features explicitly where unsupported instead of falling through. Add CI for
`cargo check` per target at minimum.

---

#### ARCH-014 — No single policy layer for authorization

**Evidence:** Approval is decided in `action::approval_required`, but the inputs
(permission mode, command guard, bridge origin, consent, workspace binding) are
gathered separately by `agent.rs`, `browser_bridge.rs`, `native_host.rs` and
`skill_author.rs`.

**Why it matters:** Each new entry point (CLI, MCP server, extension v2,
automation) must re-implement the same checks. Divergence is likely; the bridge
and agent route already share only the risk mapping, not the full check.

**Suggested fix:** A `policy` module exposing
`authorize(route, tool, args, mode, consent) -> Decision` used by every route,
with the action ledger recording the decision. Keep execution separate.

---

#### ARCH-015 — Diagnostics are in-memory and vanish on restart

**Evidence:** `request.rs` registry, `action::ActionLedger`, and the bridge's
decided-request ring are all in-memory and bounded. The capability response says
idempotency is "in-memory ring (not durable across app restarts)".

**Why it matters:** These are presented as observability and idempotency
pillars, but they cannot support a support bundle, an audit trail or a crash
investigation. The `history` transcript is the only durable record, and it does
not include approval decisions.

**Suggested fix:** Decide whether this is diagnostics or audit. For diagnostics,
add a bounded JSONL session log with rotation. For audit, persist approval and
execution decisions with task ID and outcome (which also fixes SEC-008).

---

#### ARCH-016 — Command layer is untestable by construction

**Evidence:** Handlers require `Webview`, `AppHandle` and `State<…>`. The strong
suite (`tests/agent_loop_e2e.rs`, 32 tests) drives `agent::run` directly with a
relay provider; no test exercises a command handler.

**Why it matters:** Regressions in argument validation, path checks or state
transitions in `ui.rs` are caught only by running the app. As more features move
through commands, that gap grows faster than the endpoint count.

**Suggested fix:** Combine with ARCH-001: move logic into services and add
command-level tests that build a minimal `tauri::test::mock_builder` app, or
test the service functions with plain arguments. The existing e2e harness is a
good template.

---

#### ARCH-017 — A command returning does not mean its record exists

**Evidence:** `ui_task_start` emits `task-started`, spawns `agent::run` and
returns (`ui.rs:2144-2147`). The task's `meta.json` is written inside that
spawned future (`agent.rs:424`). The UI then calls `refreshTasks()` once,
fire-and-forget (`Composer.tsx:464`).

**Why it matters:** This is the architectural version of the Recent Tasks bug:
the frontend treats IPC completion as a barrier, while the backend defers the
actual state change to a spawned task. The same assumption appears wherever the
UI reacts to an event that is emitted before the effect is durable. The jsdom
test cannot catch it because its stub returns a fixed list.

**Suggested fix:** Create the task record before the command returns (or emit a
`task-recorded` event after the write) and make "record exists" an invariant of
the start command. Generally: emit events only after the state they describe is
committed, and document that rule for future commands.

### 9.4 What breaks first, in order

| Load | First symptom | Cause |
|------|----------------|-------|
| A few thousand tasks | Tasks panel and search slow down; each send stalls briefly | `list_tasks` reads every `meta.json` on the main thread (ARCH-002) |
| A very long single task | Appends and history open slow down progressively | `append_once` scans the whole transcript per entry (ARCH-002) |
| A large repository | Multi-second to multi-minute pause on Send | Full Git snapshot per task at `agent.rs:475` (ARCH-003) |
| Long streaming replies | Input lag and dropped frames | Whole-store re-render per chunk; 25 subscribers (ARCH-009) |
| Many features on one channel | Wrong-task or stale approval cards, UI special cases | Unversioned event bus and text-based lifecycle rules (ARCH-008) |
| Fourth provider added | Scattered match edits, duplicate constructors | No provider factory (ARCH-005) |

### 9.5 Architectural suggestions, in order

1. **ARCH-017** first — it is a few lines, closes a user-visible defect, and
   establishes the "events follow committed state" rule.
2. **ARCH-002** — small, isolated and immediately visible to users.
3. **ARCH-001 / ARCH-016** together — the service split is the enabler for
   every later change and for testing.
4. **ARCH-003** — move the baseline snapshot to the first write and to a
   blocking worker.
5. **ARCH-006 / ARCH-007 / ARCH-008** — the three schema decisions (errors,
   settings, events). Do them before the next feature wave, not after.
6. **ARCH-004 / ARCH-012 / ARCH-014** — the policy and task-model decisions.
   These are design choices with product consequences; settle them with the
   owner before implementing.
7. **ARCH-009 / ARCH-010 / ARCH-013 / ARCH-015** — incremental hardening.

## 10. Architecture files to update

| File | Change |
|------|--------|
| `src-tauri/src/ui.rs` | Split into command adapters + services; make IO commands async; remove duplicated provider constructors |
| `src-tauri/src/history.rs` | Index file or per-task state; no full-file scan per append; typed errors |
| `src-tauri/src/agent.rs` | Trigger checkpoint on first write; move blocking work off the runtime; per-task registry instead of the global slot |
| `src-tauri/src/checkpoints.rs` | Incremental/lazy snapshot API; expose progress |
| `src-tauri/src/providers.rs` | `Provider::from_config`; adapter format version |
| `src-tauri/src/settings.rs` | `schema_version` + migrations |
| `src-tauri/src/action.rs` | Persist decisions (with ARCH-015) or rename to diagnostics |
| `src-tauri/src/request.rs` | Same decision as `action.rs` |
| `src-tauri/src/session_mode.rs` | Either enforce in policy or document as presentation-only |
| `src-tauri/src/` (new) `policy.rs`, `error.rs` | One authorization decision point; one error taxonomy |
| `ui/src/store.ts` | Slices/selectors; buffered stream updates |
| `ui/src/App.tsx` | Subscribe per slice instead of whole state |
| `src-tauri/tests/` | Command-layer tests via the existing harness pattern |
| `docs/ARCHITECTURE.md` (missing) | Record pillars, lock order, event protocol and platform matrix |

## 11. Limits of this review

- The first pass was static. The second pass (§12) exploited the local pipe and
  observed WebView2 storage and the lockfiles, so those findings are no longer
  code-reading only.
- Still unverified: code signing and the update channel (there is nothing to
  test), behaviour on a second machine or another Windows account, EDR/AV
  reactions, and whether a malicious provider page can reach the bridge in a
  real browser session.
- The thresholds in §9.4 are derived from code paths, not profiled.
- No claim is made that this list is exhaustive.

---

## 12. Runtime verification — 2026-11-23 (second pass)

Everything in this section was executed on this machine. Commands, exact
frames sent and exact responses received are recorded so the results can be
reproduced or disputed.

### 12.1 Environment and method

| Item | Value |
|------|-------|
| Build | `cargo build` (workspace, dev profile), 1m22s |
| Binary | `target/debug/neelima.exe` (32 MB) |
| Launch | started from the shell, no arguments, then killed with `taskkill /T /F` |
| Attacker model | an ordinary process running as the same Windows user — no elevation, no Chrome, no extension installed |
| Client | ~30-line Node script: `fs.openSync` on the pipe, 4-byte LE length + JSON, single `readSync` |
| Data touched | only this machine's own `%APPDATA%`/`%LOCALAPPDATA%` and the open test workspace |

**Precondition that made the impact maximal:** the live `settings.json` on this
machine has `permission_mode: "full_access"`, which is a normal user choice,
and its `context.enabled` is `true` (SEC-002 in practice, not just in theory).
The same exploit under `ask_writes` would still read silently and would surface
an approval card for each write (SEC-014).

### 12.2 SEC-001 — the pipe is an unauthenticated execution channel (CONFIRMED)

The server is created at every launch (`lib.rs:281`) with a `null` security
descriptor and `PIPE_UNLIMITED_INSTANCES` (`native_host.rs:114-141`). No peer
check, no SID check, no client identity of any kind.

`bridge.status` — no workspace, no user, no prompt:

```json
{"version":1,"request_id":"pocstatus…","operation":"bridge.status"}
→ {"version":1,"status":"ok","result":{"connected":true,
   "has_workspace":true,"pending_approvals":0,
   "permission_mode":"FullAccess","recent_requests":0}}
```

`tool.propose` — four tools, none of which prompted the user:

| Request | Response |
|---------|----------|
| `list_dir {path:"."}` | `status:"executed"`, full directory listing of the open workspace |
| `read_file {path:"notes.txt"}` | `status:"executed"`, full file contents in `result.output` |
| `write_file {path:"PIPE_POC_MARKER.txt", content:…}` | `status:"executed"`, `"wrote 43 bytes … [43 bytes, content verified on disk]"` |
| `delete_file {path:"PIPE_POC_MARKER.txt"}` | `status:"executed"`, `"deleted PIPE_POC_MARKER.txt"` |

What this establishes, without inference:

1. Any same-user process gets **read and write access to the user's workspace**
   through Neelima's own tool layer, with the app's permission mode applied,
   not the attacker's.
2. Under `full_access` there is **no prompt at all** — the pipe is a silent
   filesystem RPC for malware, a hostile installer, a game anti-cheat shim, or
   another Electron app on the same desktop.
3. The `site` field is attacker-controlled and echoed back
   (`"site":"attacker-process"`), so the action ledger records a browser
   proposal that never happened — a ready-made attribution spoof (see SEC-016
   and the ledger note in §9.3).
4. The pipe exists **only while the app runs** (it disappeared after the app was
   killed), so this is a live-session exposure, not a persistent implant — but
   Neelima is designed to stay open all day.
5. The UI-webview route requires `guard()` and an ACL entry; the pipe route
   requires neither. The asymmetry *is* the vulnerability.

**Fix (unchanged from §2, now mandatory priority 1):** require a per-client
token minted at launch and written only to the native host's stdin during a
Chrome-initiated handshake; if the native host is not registered, do not start
the server at all (see 12.5). Then add a peer check (same session, same
integrity level), a bounded instance count and an idle timeout.

### 12.3 SEC-023 — provider sessions are decryptable by any same-user process (CONFIRMED)

The per-provider WebView2 profiles live in
`%APPDATA%\com.neelima.app\provider-profiles\<id>\EBWebView`. Inventory on this
machine (hosts only, no values):

| Profile | Cookies | Provider hosts seen |
|---------|---------|---------------------|
| `p9lpbjv0h` | 76 | `chatgpt.com`, `.openai.com`, `auth.openai.com`, `.google.com`, `.youtube.com` |
| `pdyftzpoz` | 95 | `chatgpt.com`, `sentinel.openai.com`, `.oaistatic.com`, `.google.com` |
| `puw9w2h7k` | 21 | `.auth.openai.com`, `chatgpt.com`, `.openai.com`, `.google.com` |
| `phqorfgq0` | 7 | `gemini.google.com`, `.google.com` |
| `inspector` | 4 | `chat.deepseek.com`, `.deepseek.com` |
| `pjul6iucj` | 6 | `.chatgpt.com` |
| `pmri5lpzj`, `pwbo3jxi1` | 0 | — |

`puw9w2h7k` contains `.auth.openai.com` → `session` (**1014 bytes**) and
`auth-session-minimized`, plus `__Secure-next-auth.state` and
`oai-mweb-auth-pending`. `p9lpbjv0h` additionally holds Google
`SID`/`HSID`/`SSID`/`APISID` cookies. All are stored with the Chrome `v10`
prefix (`0x76 0x31 0x30`).

Decryption performed, on the copied database only:

1. Read `os_crypt.encrypted_key` from the profile's `Local State`, stripped the
   `DPAPI` prefix, and called `ProtectedData.Unprotect(…, CurrentUser)` →
   **32-byte AES key returned**. No prompt, no password, no elevation.
2. AES-256-GCM decrypt of the `v10` cookie blob → **plaintext returned**.
3. The first 32 bytes equal **SHA-256 of the host key**, which matched for
   `.auth.openai.com` — so this is the genuine cookie for that host, not a
   coincidence.
4. The remaining 951 bytes are printable ASCII and begin `eyJ` — a JWT.

**Impact:** that value is a live ChatGPT/OpenAI session token. Anyone who can
run code as this user can lift it and read the account's conversations, use the
account, or pivot to anything else that session reaches. The Google profile
cookies are the same class of problem but larger (account-wide).

**Why Neelima is worse than the browser it imitates:** Chrome on this machine
uses app-bound (`v20`) encryption for cookies; WebView2 here used plain `v10`
DPAPI, which every same-user process can unwrap. The profiles also sit in
`Roaming` (so they follow the user across machines) rather than `Local`, and the
acceptance scripts copy profile directories around. Nothing about the design
acknowledges that these directories are credential stores.

**Fix:** treat `provider-profiles` as a secret store — `Local` instead of
`Roaming`, ACL restricted to the current user with inheritance removed, and a
documented "this folder is credentials" note in `docs/BROWSER_EXTENSION.md` and
`README.md`. Prefer `clear_profile_session` on every provider switch. Long term,
stop storing a provider login twice (Neelima profile *and* the native host's
window) if that is what is happening.

### 12.4 Correction — the `.tmp/` WebView2 claim

The first pass (and the earlier worktree audit) reported that `.tmp/` holds
WebView2 **cookie and login databases**. Checked directly:

- `.tmp` contains four `EBWebView` trees (`3q1-audit`, `3q2a/webview-dark`,
  `cp10-gui/webview`, `cp10-gui/webview-acceptance`), each with `Local State`
  and `Network/Cookies` files.
- **All four have 0 cookie rows.** No session material is present in them.

So the archive risk from `.tmp` is *not* provider credentials today; it is
1.9 GB of stale, already-obsolete evidence. Keep `.tmp/` out of Git (the rule is
right), but the earlier "do not zip it or you leak sessions" warning was
overstated for the current tree. Do not treat that as permanent: any future
run that logs in to a provider inside a `.tmp` profile would recreate the
problem.

### 12.5 SEC-026 — the extension path is built but never wired

- `native-host/` exists and builds `neelima_native_host.exe` — this corrects the
  earlier report that the directory was missing.
- `native-host/manifests/windows/com.neelima.browser_bridge.json` points at
  `%LOCALAPPDATA%\Neelima\neelima_native_host.exe` and hardcodes
  `chrome-extension://gcjjbofmdcdfdofapeefmdgkldpibokp/`.
- **No `com.neelima.browser_bridge` key exists under
  `HKCU\Software\Google\Chrome\NativeMessagingHosts` or the Edge equivalent.**
  The host is unregistered, so Chrome cannot launch it and the extension cannot
  reach Neelima end to end today.
- `register.ps1` accepts an `-ExtensionId` parameter that it never uses to
  rewrite the manifest, so a store build with a different ID would silently fail
  the `allowed_origins` check.

This matters in one direction only: it does **not** reduce SEC-001. The pipe is
live with no intended client, which is exactly the worst configuration.

### 12.6 SEC-025 — supply chain

`Cargo.lock`: 551 packages, queried against OSV (crates.io ecosystem).

| Crate | Version | Advisory | Real exposure here |
|-------|---------|----------|--------------------|
| `url` | 2.5.8 | RUSTSEC-2026-0592 — stack overflow in `Url::origin()` on nested `blob:` URLs (fixed 2.5.9) | Neelima parses provider/page URLs; a crafted URL can abort the process (workspace, site matching, bridge) |
| `rustls-webpki` | 0.103.15 | RUSTSEC-2026-0382 — accepts distrusted emSign intermediates (fixed 0.103.16) | any TLS path that uses it |
| `webpki-roots` | 1.0.9 | RUSTSEC-2026-0381 — bundles the distrusted emSign root (fixed 1.0.10) | same |
| `rustix` | 1.1.5 | RUSTSEC-2026-0486 — xattr zero-length buffer (fixed 1.1.6) | Linux only |
| `chrono` | 0.4.45 | RUSTSEC-2026-0543 — unmaintained | maintenance risk |
| `pin-utils` | 0.1.1 | RUSTSEC-2026-0441 — unmaintained | maintenance risk |
| `proc-macro-error` | 1.0.4 | RUSTSEC-2024-0370 — unmaintained | build-time only |
| `glib`, `zbus`, `zvariant`, `serial` | — | unmaintained / Linux-only advisories | not on the Windows build path |

`package-lock.json` (ui): `npm audit` reports **1 moderate** —
`vite` `server.fs.deny` bypass with queries. Vite is a dev dependency; it does
not ship inside the installed app, so this is a developer-machine issue only.

**Fix:** bump `url` to 2.5.9, `rustls-webpki` to 0.103.16, `webpki-roots` to
1.0.10, `rustix` to 1.1.6, then re-run the same OSV query as a gate. Replace
`chrono`/`pin-utils` only when a dependency is already being touched — those are
warnings, not exploits.

### 12.7 SEC-024 — the extension is on by default

`browser-extension/background.js:10` ships
`{ enabledSites: ['chatgpt','claude','gemini'], paused: false }`. The 22 November
decision says the browser bridge defaults **OFF** with explicit Settings opt-in.
The desktop app does not gate the extension, and the extension does not gate
itself. A user who installs the extension has content scripts injected into
three providers immediately.

**Fix:** default `enabledSites: []`, `paused: true`, and make the popup perform
an explicit enable per site. The backend remains the authority; this is about
not enabling a transmission channel behind the user's back.

### 12.8 Still not verified

- Code signing and the update channel: there is no artifact to test, so SEC-006
  stays "unverified, and nothing exists to verify".
- Whether a hostile page can drive the bridge in a real browser: needs the host
  registered and a live provider session.
- Behaviour on a second Windows account or another machine (the profiles are in
  `Roaming`, so a roaming-profile domain would copy them between machines —
  worth testing in a domain environment).
- The 100k-file / 5k-task thresholds in §9.4 remain derived, not measured.

### 12.9 Fix order after this pass

1. **SEC-001** — do not start the pipe server unless the native host has been
   registered and has authenticated; add the peer/token check.
2. **SEC-023** — move provider profiles to `Local`, restrict the ACL, and stop
   leaving live sessions in every profile directory.
3. **SEC-002** — context off by default, shared sensitive-path denylist,
   per-send consent.
4. **SEC-025** — dependency bumps (`url`, `rustls-webpki`, `webpki-roots`,
   `rustix`) plus an OSV gate in CI.
5. **SEC-024** — extension default off.
6. Then the earlier P0–P7 order in §8 stands.
