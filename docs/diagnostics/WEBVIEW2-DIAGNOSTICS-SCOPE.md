# WebView2 production diagnostics — scope and design proposal

**Status:** proposed, not implemented
**Implementation authorized:** no
**Scope owner:** review required before any change to `webprov.rs`
**Target defect:** `add_child failed: … WebView2 error: WindowsError(Error { code: HRESULT(0x8007139F) … })`
and any other provider-WebView creation failure in the shipping app.

This document answers the nine requested items, in order. It contains no production
source change. Where a decision is genuinely open it is listed in §9 rather than
silently chosen.

---

## 1. Existing logging architecture

There is **no logging framework** in this project. `Cargo.toml` has no `log`,
`tracing`, `env_logger`, or `tauri-plugin-log` dependency, and `main.rs` is built with
`windows_subsystem = "windows"`, so there is no console in release *or* dev builds.
Two bespoke sinks exist:

### 1.1 `app_log` — the general file log

[`src-tauri/src/app_log.rs`](../../src-tauri/src/app_log.rs) — 50 lines, no dependencies.

| Property | Value |
|---|---|
| Path | `app_data_dir()/neelima.log`, rotated copy `neelima.log.1` |
| Format | `<unix_ms> [<area>] <message>` — one line per event |
| Concurrency | process-global `OnceLock<Mutex<File>>` |
| Rotation | **only inside `init()`**, at startup, when the active file is already > 1 MiB |
| Writes | `writeln!` on a raw `File` — unbuffered, so each line reaches the OS immediately |
| Failure model | `write()` returns `Result` and **every caller uses `let _ =`**, so a log failure never affects the operation being logged |

Initialised once during `setup` at [`lib.rs:153`](../../src-tauri/src/lib.rs#L153) with
`app_log::init(&data_dir)?` — note the `?`: a failure to create or open the log file
currently aborts application startup. That is acceptable for the one existing sink
(the app is useful without it, but the failure is a genuine environment error) and is
**not** acceptable for a diagnostic sink added to explain startup-adjacent failures
(§4.4).

Callers use a short free-form `area` tag. Existing areas: `adapters`, `agent`,
`hotkey`, `settings`, `provider-diagnose`, `capture-miss`.

`provider-diagnose` is the closest precedent to this proposal:
[`ui::log_provider_diagnostic`](../../src-tauri/src/ui.rs) serialises a *fixed, metadata-only*
summary line (`status=… login=… input=… watch_callbacks=…`), never page text, prompts,
or tool arguments, and is called from the `ui_provider_diagnose` command.

### 1.2 `BridgeHub` — the page-bridge log

[`src-tauri/src/bridge.rs`](../../src-tauri/src/bridge.rs): a 200-entry in-memory ring
(`note()`) plus `provider-bridge.log` in `app_data_dir()`, rewritten in full on every
event (`persist_log`). Its path and its write error are surfaced to the frontend through
`ui_provider_diagnose` (`bridge_log_path`, `bridge_log_write_error`, `bridge_log`), which
`ProviderPane.tsx` already renders in its diagnostic card.

This is the important precedent for **how a diagnostic is exposed**, not just stored:
the report command returns the evidence inline *and* names the file on disk.

### 1.3 What does not exist

- No `logs/` subdirectory. Every log is a sibling file in `app_data_dir()`
  (`%APPDATA%\com.neelima.app` on Windows, which is also `app_config_dir()`, so logs
  and `settings.json` share one directory).
- No command to reveal or copy a log file. `ui_workspace_open_in_explorer` only opens
  workspace paths, and `procspawn::hidden_std("explorer" | "open" | "xdg-open")` is the
  existing convention for launching an OS file manager without a console flash.
- No structured (JSON) log format anywhere.
- No logging *at all* inside `webprov.rs` — `grep` for `app_log|eprintln|println` in that
  file returns 0 matches. This is the root of the problem in §5.

### 1.4 Version facts available to a record

From [`Cargo.lock`](../../Cargo.lock) and [`tauri.conf.json`](../../src-tauri/tauri.conf.json):
`tauri` 2.12.4, `tauri-runtime-wry` 2.12.2, `wry` 0.57.0, `webview2-com` 0.39.1,
app version `0.1.0`, identifier `com.neelima.app`. At runtime, `app.package_info()`
gives the app version and identifier, `tauri::VERSION` the framework version, and the
installed WebView2 **runtime** version is obtainable from Tauri's
`webview_version()` helper (exact signature to be confirmed at implementation time,
§9). `wry`/`webview2-com` versions are compile-time facts with no runtime accessor;
they belong in build metadata, not in the event record.

---

## 2. Proposed event schema

### 2.1 Shape

One JSON object per line (JSONL), versioned, in a dedicated file (§4). JSONL rather than
the existing `timestamp [area] message` line because the reviewer's discrimination
matrix (§5.3) requires *fields* that can be counted and compared, not prose.

```json
{"v":1,"ts":"2026-11-13T09:41:02.118Z","id":"3f9c1a7e","event":"create.start","stage":"pre-create"}
{"v":1,"ts":"2026-11-13T09:41:02.536Z","id":"3f9c1a7e","event":"create.err","stage":"add_child","ms":418,"hresult":"0x8007139F","win32":"ERROR_INVALID_STATE","error":"<sanitized chain>"}
```

- `v` — schema version, integer. A reader must ignore unknown fields.
- `ts` — RFC 3339 UTC with milliseconds.
- `id` — attempt correlation id, 8 hex characters from `uuid::Uuid::new_v4()`
  (`uuid` is already a dependency with the `v4` feature).
- `event` / `stage` — see §2.2.
- Every record except `diag.start` carries the **full context snapshot** (§2.3).

### 2.2 Events

| Event | Stage | Emitted when |
|---|---|---|
| `diag.start` | `boot` | first diagnostic write of the process: versions, OS build, WebView2 runtime availability |
| `create.start` | `pre-create` | at the top of `mount`, **before any side effect that can fail** |
| `create.refused` | `guard` | `ensure_profile_ready` / pending-clear-marker / `task_active` refusal |
| `create.err` | `profile` \| `url` \| `window` \| `add_child` | each failing operation in §5.1 |
| `create.ok` | `post-create` | after `add_child` returns a webview |
| `create.recovered` | `retry` | a creation that failed earlier now succeeds for the same profile |
| `clear.start` / `clear.ok` / `clear.err` | `clear` | profile clear, correlated because a failed clear is a known creation blocker |

`create.refused` is deliberately separate from `create.err`: a refusal is the
application working as designed, and counting the two together would make every
"provider is being cleared" guard look like a creation bug.

### 2.3 Context snapshot (repeated on every record)

```jsonc
{
  "app":      {"version":"0.1.0","id":"com.neelima.app","tauri":"2.12.4",
               "webview2":"<runtime version | null>"},
  "provider": {"profile":"cf-demo","adapter":"chatgpt","kind":"web",
               "url_origin":"https://chatgpt.com","op":"login|inspector|agent|retry",
               "mount_seq":7,"prev_failed":false},
  "lifecycle":{"task_active":false,"probe_active":false,
               "clear_active":"<profile|null>","clear_incomplete":["<profile>"],
               "pending_marker":false,"prior_webview":true,"ms_since_close":12},
  "env":      {"user_data_folder":{"present":false,"path":"<sanitized|null>","exists":null},
               "browser_args":{"present":true,"remote_debugging_port":9394,
                               "disable_features":["…"],"other_count":0},
               "user_agent_override":false,"proxy":false},
  "profile":  {"dir":"<sanitized>","existed_before":true,
               "entries_before":179,"entries_after":null,"changed":null},
  "window":   {"state":"restored","visible":true,"size":[1440,900],
               "scale":1.5,"rect":[272,46,1168,780]}
}
```

The result record repeats this snapshot rather than relying on `create.start` having
survived. That is the answer to a real failure mode: a log rotated between start and
result would otherwise leave a failure with no context.

### 2.4 Error detail

- `error` — `format!("{e}")` from the failing operation, then tokenised for paths (§3.4).
- `detail` — `format!("{e:?}")` of the same error (bounded to 2 KiB) because Tauri's
  `Debug` keeps the `source()` chain that `Display` flattens.
- `hresult` / `win32` — parsed out of the error text/`raw_os_error`, normalised to
  upper-case hex, with the decoded Win32 symbol when it maps to one.
- `ms` — elapsed from `create.start` to this record.

The returned error to the frontend (§6) is **not** replaced by a generic message. The
technical chain stays in both the log and the command's `Err`.

---

## 3. Field-by-field sensitivity classification

Legend — **SAFE**: recorded verbatim. **CONTROLLED**: recorded after the named
transformation. **FLAG-ONLY**: presence/absence recorded, value never recorded.
**NEVER**: never written by this subsystem.

| Field | Class | Rule |
|---|---|---|
| app version, identifier, tauri version | SAFE | constants |
| OS name, version, build, arch | SAFE | `std::env::consts` + Windows build number |
| WebView2 runtime version | SAFE | from Tauri helper; absence is itself the signal |
| event, stage, correlation id, timestamp, elapsed ms | SAFE | generated |
| provider profile id | SAFE | `valid_profile_id` already restricts it to `[A-Za-z0-9_-]`, ≤ 64 chars |
| adapter id, adapter kind | SAFE | `[a-z0-9-]` ids from `adapters.rs` |
| URL origin | CONTROLLED | scheme + host + port only. Scheme, host and port are extracted from `tauri::Url`; **query, fragment, userinfo and path are dropped** |
| profile directory path | CONTROLLED | tokenised (§3.4) |
| user-data-folder path | CONTROLLED | tokenised; `present/absent` recorded separately because presence is the discriminating bit |
| `WEBVIEW2_USER_DATA_FOLDER` value | FLAG-ONLY + tokenised path | presence always; path only tokenised |
| `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` | CONTROLLED | parsed: `remote_debugging_port` (integer only), `disable-features` list, `other_count`. Raw string never recorded — it can carry tokens, proxy credentials, or a profile path |
| other `WEBVIEW2_*` variables | FLAG-ONLY | names from a fixed allowlist, presence only |
| window state, size, scale, rect | SAFE | geometry only |
| lifecycle booleans, `mount_seq`, `ms_since_close` | SAFE | metadata |
| profile entry counts / `changed` | SAFE | counts and mtimes only |
| error chain | CONTROLLED | tokenised; may embed a path |
| page URL, page title, page text | NEVER | |
| cookies, tokens, auth headers, browser storage | NEVER | |
| chat messages, prompts, replies, tool arguments | NEVER | |
| form contents, keystrokes, screenshots | NEVER | |
| `settings.json` contents or provider credentials | NEVER | |

### 3.4 Path tokenisation

Replace the longest matching root, case-insensitively, on the normalised path:

| Root | Token |
|---|---|
| `%USERPROFILE%` | `<HOME>` |
| `%APPDATA%` | `<APPDATA>` |
| `%LOCALAPPDATA%` | `<LOCALAPPDATA>` |
| `%TEMP%` | `<TEMP>` |
| `%PROGRAMDATA%` | `<PROGRAMDATA>` |
| `%PROGRAMFILES%`, `%PROGRAMFILES(X86)%` | `<PROGRAMFILES>` |

A path that matches no root is recorded as `<other>/<final component only>`. The
profile path is always inside `%APPDATA%`, so the normal case yields
`<APPDATA>\com.neelima.app\provider-profiles\cf-demo` — no username, no unrelated
directory structure, and still enough to tell "right folder" from "wrong folder".

### 3.5 Policy enforcement

Redaction belongs in the serialisation path, not at each call site: one `Context`
builder plus one `sanitize(&str)` that runs over **every** string value on the way out,
including values already believed safe. A single choke point is testable (§7) and
cannot be bypassed by a future call site that forgets.

Data is local-only. `lib.rs` documents that this binary talks only to localhost model
servers and pages the user loaded; diagnostics must not add a network destination, a
telemetry endpoint, or a crash reporter.

---

## 4. Proposed storage and rotation

### 4.1 Where

`app_data_dir()/webview-create.log` (+ `webview-create.log.1`), a sibling of
`neelima.log`, **not** a new `logs/` tree. This keeps the project's existing
convention ("one file per concern, flat in the app data dir") and puts the file where a
support request can name it without a path hunt.

### 4.2 Why not an area in `neelima.log`

Considered and rejected, for three reasons:

1. **Volume asymmetry.** `capture-miss` records embed DOM outlines and are the largest
   lines the app writes. `neelima.log` is capped at 1 MiB with a single rotated copy;
   a creation failure is exactly the record a user reports *after* trying a few things,
   which is when unrelated volume has accumulated.
2. **Handoff.** "Send `webview-create.log`" is a safe, narrow request. Handing over
   `neelima.log` means handing over agent activity, adapter ids and workspace paths.
3. **Budget.** The diagnostic needs a hard in-session ceiling (§4.4) that must not also
   throttle the general log.

### 4.3 Format and cost

JSONL as in §2. One `write_all` per record on an append handle, no `BufWriter`, so a
record is on disk before the function returns — this is what makes "written before
creation is attempted" meaningful rather than "queued in userspace". All calls are
`let _ = …` and the sink returns `Result`; a diagnostic failure never fails a mount.

### 4.4 Rotation and budget

The existing `app_log` rotates only at startup, which means a single long session can
grow past its cap without limit. The new sink keeps startup rotation (same policy:
rename `…log` → `…log.1`, replacing the previous `.1`) **and** adds a within-session
brake:

- `MAX_BYTES` = 1 MiB per file, two files, so the subsystem's ceiling is 2 MiB.
- After each write, if the active file exceeds `MAX_BYTES`, set an in-memory
  `disabled` flag and stop writing for the rest of the session (logged once, to
  `neelima.log`, as area `webview-diag`).
- The brake is deliberately "stop", not "rotate": rotating from inside the creation
  path would put a rename in the failure path, and a log storm means the value per
  record is already low.

Volume estimate: two records per mount (start + outcome) plus a handful of refusals.
Even a pathological retry loop is bounded by the brake.

### 4.5 Initialisation

`webview_diag::init(&data_dir)` in the same `setup` block as `app_log::init`, but with
`let _ =`, **not** `?` — a diagnostics directory that cannot be created must not stop
Neelima from starting, which is precisely the class of failure this subsystem exists to
explain. `init` is idempotent and records a `diag.disabled` reason instead of
propagating.

---

## 5. Failure-path coverage

### 5.1 The creation path as it exists today

[`webprov::mount`](../../src-tauri/src/webprov.rs) is the only creation path. Two callers:
`ui_providers_login` ([`ui.rs:1063`](../../src-tauri/src/ui.rs#L1063)) and
`ui_adapter_start_inspector` ([`ui.rs:928`](../../src-tauri/src/ui.rs#L928), profile id
`inspector`). It holds `WebviewState::lifecycle` for its whole body and runs on Tauri's
async runtime, calling `window.add_child(...)` which dispatches to the window thread.

Every branch that can end the attempt, and the record it must emit:

| # | Branch | Current code | Record |
|---|---|---|---|
| 1 | clear in progress for this profile | `ensure_profile_ready` → `profile_clearing_message` | `create.refused`, stage `guard`, `clear_active` set |
| 2 | profile partially cleared | `ensure_profile_ready` → `profile_incomplete_message` | `create.refused`, stage `guard`, `clear_incomplete` lists it |
| 3 | crash-interrupted clear | `pending_clear_marker` check | `create.refused`, stage `guard`, `pending_marker: true` |
| 4 | provider locked by a running task | `PROFILE_LOCKED` | `create.refused`, stage `guard`, `task_active: true` |
| 5 | no main window | `"main window missing"` | `create.err`, stage `window` |
| 6 | unparsable adapter URL | `"bad adapter url: {e}"` | `create.err`, stage `url` (+ origin when parse produced a host) |
| 7 | profile dir cannot be created | `data_dir_for(...)?` → `create_dir_all` | `create.err`, stage `profile`, tokenised path + io error |
| 8 | **WebView creation / `add_child`** | `"add_child failed: {e}"` | `create.err`, stage `add_child`, full chain + HRESULT + pre/post profile snapshot |
| 9 | success | after `add_child` | `create.ok`, stage `post-create`, new `mount_seq` |

`create.start` (stage `pre-create`) is written at the top of `mount`, **before branch 1**
— so an attempt that is refused, fails, or wedges the process all leave the same
opening record. That satisfies the non-negotiable requirement: the diagnostic exists
before creation is attempted, so a failure that prevents the evidence from being
written cannot also prevent the attempt from being recorded.

Branch 8 is the one that produced the reported HRESULT, and it is the only branch with
no information available anywhere today: the string reaches the frontend toast and
nothing else is retained.

### 5.2 Pre-creation facts that decide the diagnosis

Written into `create.start`, before `add_child`:

1. **WebView2 runtime present?** — `webview_version()`. If this is `None`/`Err`,
   no creation can succeed and the diagnosis is "runtime missing or unregistered",
   not "profile conflict".
2. **`WEBVIEW2_USER_DATA_FOLDER` present?** — the harness proved this variable forces
   66/66 `0x8007139F` failures, and the previous investigation's only *reproduced* cause
   was exactly this. Presence is a single boolean with a very high explanatory value.
3. **Prior provider webview still registered?** — `app.get_webview("provider").is_some()`
   plus `ms_since_close`. `mount` closes any previous webview and immediately
   `add_child`s; if the close has not completed, the label may still be taken. This is
   the strongest *lifecycle* hypothesis and it is currently unobservable.
4. **Profile directory state** — exists, entry count, newest mtime.
5. **Remote debugging port / browser arguments** — because a second process holding
   the same debugging port or user-data folder is an environment conflict, and the
   acceptance harness runs with `--remote-debugging-port` set.

### 5.3 Discrimination matrix

The reviewer's requirement is that the captured fields *distinguish* the candidate
causes. Each row is a hypothesis with the evidence that confirms or refutes it. No row
is decided by a single sample.

| Hypothesis | Confirmed by | Refuted by |
|---|---|---|
| WebView2 runtime missing/unregistered | `webview2: null`, `REGDB_E_CLASSNOTREG` (0x80040154) | runtime version present and other mounts in the same session succeeded |
| Environment conflict (user-data folder / debugging port / launch env) | `user_data_folder.present: true`, or `remote_debugging_port` set and the port already bound; failure consistent across providers in the same launch | same launch mounts a different provider fine; a clean launch with no `WEBVIEW2_*` variables fails too |
| Profile lock or sharing violation | HRESULT 0x80070020 / 0x80070005, `clear_active` set, `profile.changed: true` | HRESULT is 0x8007139F with no clear and no lock; profile untouched (`changed: false`) |
| Lifecycle collision (label still taken) | `prior_webview: true`, `ms_since_close` small, failure only after a mount→close→mount cycle | `prior_webview: false` on a first-ever mount |
| Provider-specific | same HRESULT only for one adapter id, with identical environment and lifecycle | two different providers fail identically |
| Window/geometry | failure only while minimised, or `rect` degenerate | failures across all window states |
| Path/permission | io error text from branch 7, tokenised path, `PermissionDenied` kind | branch 8 reached, so the directory was created |

`0x8007139F` is `HRESULT_FROM_WIN32(ERROR_INVALID_STATE)` — "the group or resource is
not in the correct state". It is a *state* error, so the record must carry state
(lifecycle, environment, prior webview), not just the code. The previous investigation
established that this HRESULT **can** be produced by an environment conflict introduced
by the launch harness; it did **not** establish that the user's original failure had
that cause. This design exists to settle that from a real occurrence.

### 5.4 What the record will not attempt

- No process enumeration (the `.tmp/diag-wv2/procs.ps1` tooling already covers
  post-hoc process inspection outside the app).
- No retry, repair, profile reset, or automatic recovery — this is observation only.
- No interpretation presented as fact: the UI states a cause only when a §5.3 row is
  confirmed by the record (§6.3).

---

## 6. Proposed failure UX

### 6.1 Today

`ProviderPane.openLogin` catches the rejected promise and calls
`toast("error", String(error))`. The user sees a transient toast containing, verbatim:

```
add_child failed: runtime error: failed to create webview: WebView2 error: WindowsError(Error { code: HRESULT(0x8007139F), message: "The group or resource is not in the correct state to perform the requested operation." })
```

It disappears after the toast timeout and is not copyable — which is why the original
defect arrived as an approximate description rather than a log.

### 6.2 Proposed

Reuse the existing `provider-diagnostic` card in `ProviderPane.tsx` (already used by
Test connection and the READY check), with a persistent failure state:

- **Title:** "{Provider name} could not be opened".
- **Body:** one sentence, chosen by the record's stage, never by the raw HRESULT:
  - `guard` → the existing specific message (e.g. "…is being cleared").
  - `window` / `profile` → "Neelima could not prepare the provider window."
  - `add_child` → "Windows refused to create the embedded browser." plus a
    recognised-cause line only when §5.3 confirms one, otherwise
    "The cause is not yet known."
- **Actions:** `Try again` (re-invokes login for the same profile), `Copy diagnostics`
  (writes the attempt id + last record to the clipboard), `Open log folder`
  (`procspawn::hidden_std("explorer")` on the containing directory — the existing
  no-console convention).
- **Details disclosure:** the full error chain, collapsed, selectable.
- **Attempt id** shown small, so a report can be tied to a record.

### 6.3 Wording rules

- Never suggest deleting or resetting an authenticated profile as a generic remedy.
  It is the one action that destroys data the user cannot get back, and it is not a
  supported conclusion from `0x8007139F`.
- Never claim authentication was lost; a creation failure says nothing about the
  profile's contents.
- Never present "user-data folder conflict" as *the* cause unless
  `user_data_folder.present: true` or a sharing-violation HRESULT was recorded.
- Keep `Stop`, navigation and native chat responsive: the command stays `async` and
  the diagnostic write is a bounded append under its own mutex (§8.1).

---

## 7. Test plan

Deterministic, no sleeps, no reliance on the process-global `OnceLock` for unit tests.

### 7.1 Sink unit tests (tempdir + injected path)

1. `init` on a fresh directory creates the file; a second `init` is a no-op.
2. `init` on an unwritable directory returns `Err`, disables the sink, and does **not**
   panic or create a directory.
3. Each record is a single line of valid JSON with `v`, `ts`, `id`, `event`.
4. Startup rotation renames `…log` → `…log.1` and replaces an existing `.1`.
5. In-session brake: after the active file crosses `MAX_BYTES`, further writes are
   dropped, one `webview-diag` line goes to `neelima.log`, and `write` still returns
   `Ok`/`Err` without panicking.
6. A write failure (file removed underneath, or handle closed) surfaces as `Err` and
   sets `disabled`; the caller's mount is unaffected — asserted at the call site in 7.3.

### 7.2 Schema and redaction tests

7. Golden-record test: build a `Context` with a Windows user path, a URL with query and
fragment, and browser arguments containing `--proxy-server=user:pass@host`; assert the
serialised line contains `<APPDATA>`, contains `https://host:443`, does **not** contain
the username, the query, the fragment, or `user:pass`, and does contain
`other_count: 1`.
8. Every string field is passed through `sanitize` — a property test that injects a
   sentinel secret into each field of the struct and asserts it never appears in the
   output.
9. `v` mismatch tolerance: the reader helper ignores unknown fields (forward
   compatibility for the support tooling).

### 7.3 Creation-path behavioural tests

These use the real command path with a stub-free `mount`? `mount` needs a Tauri
`AppHandle`; the existing suite already builds a test app (`tauri` dev-dependency with
`test` feature) and `webprov` unit tests exercise pure helpers. Prefer, in order:

10. **Refusal path** (branch 1/2/3/4): set the gate state, call `mount`, assert the
    returned error *and* that `create.refused` was written with the matching
    `clear_active` / `clear_incomplete` / `pending_marker` / `task_active` field. No
    webview is created, so this is host-independent.
11. **Profile path** (branch 7): place a *file* where the profile directory should be so
    `create_dir_all` fails; assert `create.err` stage `profile` with the tokenised path
    and that the error chain is preserved verbatim in the returned `Err`.
12. **URL path** (branch 6): adapter with an unparsable URL; assert stage `url`.
13. **Ordering test**: with the sink instrumented to fail, a refused mount still returns
    the *same* error string as without the sink — the diagnostic cannot change
    behaviour.
14. **Pre-creation ordering**: with a sink that records call order, assert `create.start`
    is written before the first filesystem or webview operation of the attempt.

### 7.4 Native acceptance (isolated `com.neelima.cp10acceptance` only)

15. Healthy mount → exactly one `create.start` and one `create.ok` sharing an `id`,
    `webview2` non-null, `user_data_folder.present: false`.
16. Forced environment failure: launch with `WEBVIEW2_USER_DATA_FOLDER` pointing at a
    disposable directory (the proven 66/66 lever) → `create.err` stage `add_child`,
    `user_data_folder.present: true`, HRESULT parsed. This is the acceptance test for
    "the diagnostic survives when no provider browser process starts".
17. Same launch, different provider: confirms the record distinguishes provider-specific
    from environment-wide failure.
18. Clear-in-progress refusal recorded as `create.refused`, not `create.err`.
19. Native ping loop (~60 ms) across 15–17: no hung pings, and the mount error returns
    promptly.
20. Rotation: write past the brake in a disposable directory and confirm the ceiling
    and the single `webview-diag` notice.

### 7.5 What is not tested here

macOS/Linux creation (the diagnostic is written platform-neutrally but only Windows
native evidence exists); the real production `0x8007139F` (by definition, until it
recurs); clipboard behaviour of `Copy diagnostics` (UI-level, covered by the existing
jsdom harness at most).

---

## 8. Files that would eventually need modification

| File | Change | Risk |
|---|---|---|
| `src-tauri/src/webview_diag.rs` | **new** ~120 lines: sink, rotation/brake, `Context`, `sanitize`, event constructors, unit tests | low — additive |
| `src-tauri/src/lib.rs` | `pub mod webview_diag;`, `let _ = webview_diag::init(&data_dir);` next to `app_log::init`, register the reveal command | low |
| `src-tauri/src/webprov.rs` | instrument `mount` (9 branches in §5.1), record `ms_since_close`, add `create.recovered` on the next successful mount, record `clear.*` in `clear_profile_session` | **medium** — this is the file that produced the freeze; ordering must be audited |
| `src-tauri/src/ui.rs` | one `ui_webview_diag_reveal` command (`guard` + `procspawn::hidden_std`) and, if the card needs the last record, one read command | low |
| `ui/src/tauri.ts` | two thin `invoke` wrappers | low |
| `ui/src/components/ProviderPane.tsx` | failure card, retry, copy, reveal, details disclosure | low |
| `ui/src/styles.css` | card states (reuses existing `provider-diagnostic` classes) | low |
| `docs/` + project logs | this document; append-only entries | none |

No new crate. `uuid` (v4), `serde_json`, `tauri-plugin-opener` and `procspawn` are
already used. No new network path.

---

## 9. Risks and unresolved questions

### 9.1 Risks

1. **Instrumentation in the freeze path.** `mount` holds `lifecycle`; a log append adds
   a second mutex (`webview_diag`). Lock order becomes `lifecycle → webview_diag`, and
   nothing in `webview_diag` ever takes `lifecycle`, so no inversion exists — but this
   must be asserted, not assumed, because this file has already produced one deadlock.
2. **Blocking I/O under `lifecycle`.** A 1 KiB append is sub-millisecond, but it is
   still synchronous file I/O while a lifecycle lock is held. Alternative: build the
   record under the lock and append after releasing it. Recommended for
   `create.start`… except that releasing `lifecycle` would defeat the purpose of the
   snapshot. Decision recorded in §9.2 (Q4).
3. **Diagnostics as de-facto telemetry.** The project advertises "no telemetry". The
   sink must stay local, must not add a network destination, and should be documented
   as local-only in `README.md`.
4. **Sensitive content leaking through the error chain.** WebView2 error strings can
   embed paths and, in principle, URLs. This is why `sanitize` runs over the assembled
   string, not only over structured fields.
5. **Recording a path at all.** Even tokenised, `<HOME>\…` can reveal a username in an
   unusual configuration (a profile outside the standard roots). Mitigation: unknown
   roots collapse to the final component (§3.4).
6. **False confidence from one HRESULT.** The UI must not decode 0x8007139F into a
   single cause (§6.3).
7. **Test isolation.** The sink is process-global by design; every unit test must use an
   injected path, or tests will truncate each other's file.
8. **Startup cost.** One `create_dir_all` + one `OpenOptions` open, once. Negligible.

### 9.2 Questions for review

1. **Storage:** dedicated `webview-create.log` (§4.1) or an area in `neelima.log`
   (§4.2)? This document recommends the dedicated file and states why, but the
   reviewer asked for the path and retention to be confirmed against existing
   conventions — this is the confirmation, and the recommendation is a change from the
   original `logs/webview-diagnostics/` proposal.
2. **Paths at all?** Should the record contain any directory at all, or only
   `present/exists/changed` plus `entry counts`? Dropping paths entirely is the
   strictest reading of the sensitive-information policy; it weakens "wrong folder"
   diagnosis but not "conflict" diagnosis.
3. **`Copy diagnostics` and `Open log folder`:** in this checkpoint, or a follow-up?
   They need one new command and no new dependency, but they widen the surface.
4. **Locking of the write:** append while holding `lifecycle` (simplest, one-line
   ordering story) or build-under-lock / append-after-release?
5. **Retention:** two files at 1 MiB (2 MiB total) as proposed, or a single file with
   no rotation because the record is rare?
6. **Refusals:** is it acceptable that routine "provider is being cleared" refusals
   write a line each? (One per user click; the brake bounds the worst case.)
7. **macOS:** record `data_store_identifier` presence the same way, or leave macOS out
   until it is exercised? No macOS native evidence exists for this app.
8. **`webview_version()` availability:** confirm the exact Tauri 2.12 signature
   before relying on it; if unavailable, the WebView2 runtime version comes from
   the registry `pv` value under `HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F1E7E5E4-…}`
   or is recorded as unknown — that must not silently become "runtime missing".

---

## 10. Explicit non-goals

No WebView2 creation-architecture change; no user-data-folder reassignment; no provider
lifecycle redesign; no authentication change; no automatic profile repair, reset or
deletion; no model selection; no UI redesign beyond the failure card; no remote
telemetry; no change to Clear Session behaviour, including its marker and retry policy.
