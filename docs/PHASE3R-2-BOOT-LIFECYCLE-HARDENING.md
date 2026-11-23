# Phase 3R-2 — Boot Lifecycle Hardening

Status: implementation complete, native acceptance passed, awaiting review.
Scope: startup ordering, one boot read, no settings write on launch, theme before first
paint. **No splash screen and no workspace-selection UI** — those are 3R-3 / 3R-4.

This checkpoint implements the smallest safe subset of the findings in
`docs/PHASE3R-1-STARTUP-AUDIT.md` (F1, F2, F3, F6). F4 (synchronous setup before the
window) and F5 (first-run surface) stay out of scope.

---

## 1. Root causes

| Finding | Cause in the old startup |
| --- | --- |
| **F1** — every launch rewrote `settings.json` | `App` mount ran `settingsGet → workspaceList → workspaceUse(active.id)` unconditionally, and `ui_workspace_use` always called `patch()`, which saves. Identical bytes, new mtime, a real write on every start (including read-only or slow profiles). |
| **F2** — first paint in the light palette | `index.html` has no `data-theme`; `verde.css` defines the light palette on `:root`. The saved theme was applied only in a Preact effect after `settingsGet` resolved. A second, subtler cause was found during this checkpoint: that effect defaulted to `"dark"` (`s.settings?.theme ?? "dark"`) while settings were still `null`, so a saved **light** profile was repainted dark for the pre-boot frames — the same flash, inverted. |
| **F3** — startup events could be lost | `listen("evt")` was registered as the last step of the mount effect, after four startup RPCs. Anything the backend emitted in between (a failed hotkey registration notify, adapter reload, provider state) reached no handler. |
| **F6** — no ordering coverage | Nothing asserted the order of subscribe/load/apply, and nothing asserted that launch does not write settings. |

## 2. What changed

### 2.1 One boot read — `ui_boot` (`src-tauri/src/ui.rs`)

`ui_boot` returns everything the shell needs before its first meaningful render:

```
BootState {
  settings, workspaces,
  active:               Option<String>,   // the workspace actually opened
  active_workspace_path: Option<String>,
  adapters, providers,
  tasks,                                  // history.list_tasks(100)
  warnings: Vec<String>,                  // non-fatal startup problems
}
```

- Opens the saved workspace through `boot_open_active`, which **never persists** and only
  kills terminals when the root actually differs from the open one.
- A saved folder that can no longer be opened is not fatal: `active` is `null`, the shell
  renders, and the reason arrives in `warnings` (surface, don't swallow).
- No provider start, no network, no terminal creation: providers are returned as metadata.
- Registered in `lib.rs` and granted to the UI webview in `permissions/app.toml`.

### 2.2 Subscribe-before-initialize gate (`ui/src/boot.ts`, `ui/src/App.tsx`)

`runBoot` enforces one order: `subscribe → load → apply → flush`.

- The handler exists **before** the boot read starts (`RunBoot` awaits `subscribe` first).
- Frames that arrive while the read is in flight are queued and replayed once, in order,
  **after** the state is applied. `flush()` is idempotent.
- The queue is bounded (128 frames) and keeps the newest — a startup that never resolves
  cannot grow it without limit.
- A failed boot calls `abandon()`: queued frames are discarded rather than replayed onto a
  shell that never hydrated, and the channel stays live for later events.
- A failed subscription reports once and never loads or applies anything.
- `runBoot` returns the unsubscribe function and hands it to `onSubscribed`, so an early
  unmount disposes the listener even if boot is still in flight.

`App` now performs a single `cmd.boot()` (typed `BootState` in `ui/src/tauri.ts`) instead of
the piecewise `settingsGet / workspaceList / workspaceUse / adaptersList / providersList /
historyTasks` chain. Boot warnings become `warn` toasts; boot errors become `error` toasts.

### 2.3 Settings are read-only at startup

- `persist_active_workspace` (new) patches `active_workspace_id` **only when it differs**.
  `ui_workspace_use` keeps all of its validation, workspace opening and PTY-kill-on-root-
  change behavior; it simply no longer rewrites an unchanged value.
- The boot path (`boot_open_active`) never calls `patch`.
- A genuine, user-requested workspace change still persists (verified natively, both
  directions).

### 2.4 Theme before first paint

- Rust reads the saved theme once in `setup` (`boot_theme`) and injects
  `theme_bootstrap_script(theme)` as the UI webview's `initialization_script`, so it runs at
  WebView2 document-start, before the bundle and before the first paint.
- It sets `data-theme`, `data-theme-variant` (pure dark) and `color-scheme`. It reads the
  saved setting directly — no cache, and it never overrides the setting.
- `system` resolves through `matchMedia` inside the seed; `custom` is seeded dark because
  its `--theme-*` tokens can only be validated by the UI, which applies them after boot
  (documented limitation).
- The App theme effect now yields to the seed until settings exist (`if (!requested) return`)
  and then re-applies the same value, so the seed never fights a default.

### 2.5 Files

| File | Change |
| --- | --- |
| `src-tauri/src/ui.rs` | `ui_boot`, `BootState`, `boot_open_active`, `persist_active_workspace`; 4 unit tests (`boot_lifecycle_tests`). |
| `src-tauri/src/lib.rs` | registers `ui_boot`; reads `boot_theme` in setup; `theme_bootstrap_script` injected at document-start. |
| `src-tauri/permissions/app.toml` | grants `ui_boot` to the UI webview. |
| `ui/src/boot.ts` (new) | `createBootGate` + `runBoot`. |
| `ui/src/App.tsx` | single boot read via `runBoot`; theme effect yields to the seed pre-boot. |
| `ui/src/tauri.ts` | `BootState` type + `cmd.boot()`. |
| `ui/tests/boot-gate.test.js` (new) | 9 tests (ordering, replay, idempotence, failure, bound, source contracts). |
| `package.json` | `test:ui` includes `boot-gate.test.js` (plus the earlier 3Q test files). |

## 3. Automated verification

| Check | Command | Result |
| --- | --- | --- |
| UI suite | `npm run test:ui` | **388 / 388 pass** (379 → 388, +9) |
| TypeScript | `ui/node_modules/.bin/tsc --noEmit` | pass (`TSC_OK`) |
| Vite build | `vite build` | pass, 9.2 s |
| Tauri debug | `cargo tauri build --debug --no-bundle --config .tmp/3r2/tauri.conf.json` | pass, built `target/debug/neelima.exe` |
| Boot Rust tests | `cargo test --lib boot` | **4 / 4 pass** (`boot_lifecycle_tests`; 350 lib tests total) |

`boot-gate.test.js` covers: subscription exists before the read; in-flight frames replay
once after apply; flush is idempotent; failed boot discards and keeps the channel live; the
buffer is bounded and keeps the newest; subscription failure reports without loading; the
unsubscribe is handed to the caller; `App` declares the subscription before the boot read and
no longer runs `settingsGet`/`workspaceUse` at startup; the theme effect does not default
before settings load.

## 4. Native acceptance (`.tmp/3r2/`)

Isolated build (`identifier com.neelima.ckptacceptance`, product name "Neelima 3R2
Acceptance"), disposable WebView2 profile, disposable `alpha` / `beta` workspaces, sentinel
skill folder. The shipping profile is never the target of this identifier.

### Dark run — 8 / 8 steps

| Step | Evidence |
| --- | --- |
| isolation | sentinel present, shipping skills absent |
| boot-state | `theme=dark`, `themeSeed=dark`, context `alpha`, composer + rail + shell present, no error toasts |
| boot-does-not-write-settings | pre-launch vs post-launch: 933 B, sha `94600b6b…`, **mtime identical** |
| event-channel-delivers | Marketplace → Provider adapters listed the new adapter **158 ms** after the file was written, and dropped it **155 ms** after deletion, with no navigation or refresh |
| genuine-workspace-change-is-persisted | alpha → beta → alpha, settings sha changes at each real switch |
| coding-workspace-functional | file explorer shows `README.md`, `notes.txt`; no error toasts |
| compact-viewport-900x560 | shell, rail and explorer intact; **0 px** horizontal overflow; settings sha unchanged; screenshot |
| state-restored-after-acceptance | profile left on alpha |

The event step observes the user-visible effect (store list → Marketplace rows) rather than
instrumenting IPC. An earlier attempt to wrap `window.__TAURI_INTERNALS__.invoke` produced a
false negative: that property is defined non-writable/non-configurable, so the wrapper never
installed.

### Theme runs

| Saved theme | `data-theme` | variant | seed | canvas | settings sha/mtime |
| --- | --- | --- | --- | --- | --- |
| dark | dark | — | dark | (dark canvas) | unchanged |
| light | light | — | light | `rgb(252, 253, 252)` | unchanged |
| pure_dark | dark | `pure-dark` | dark | `rgb(0, 0, 0)` | unchanged |

### Evidence files

- `.tmp/3r2/accept-log.json`, `accept.js`, `accept-theme.js`, `cdp.js`, `setup.js`, `launch.ps1`
- `.tmp/3r2/boot-1280x800-files.png`, `boot-900x560.png`
- `.tmp/3r2/events-marketplace-listed.png`
- `.tmp/3r2/theme-light-boot.png`, `theme-pure_dark-boot.png`, `theme-light.json`, `theme-pure_dark.json`
- `.tmp/3r2/ui-tests-final.log`, `vite-build.log`, `build3.log`

## 5. Limitations

1. **First paint is measured on a reload, not the cold launch.** The document-start recorder
   (follow-up item 5) measures seed time and first-paint time in the same document, but it can
   only be installed on a document that has not started yet — i.e. after `Page.reload`. The
   cold launch's *first* paint cannot carry that instrumentation because CDP attaches after
   the document exists. The mechanism (`initialization_script` + first paint) is identical.
2. **Custom theme still seeds dark**, then applies `--theme-*` tokens after boot (measured:
   first paint 44 ms dark, `data-theme="custom"` at 64.5 ms). Its palette cannot be validated
   in Rust without duplicating the UI parser, and that parser is the security boundary for
   custom colors, so it was not copied.
3. **No splash / progress surface.** Setup still runs before the window exists (F4 untouched).
4. **Bounded buffer overflow drops the oldest frame** — deliberate for startup notices, but a
   pathological burst could lose one.
5. **ACL coverage is now automated** (`src-tauri/tests/ui_command_acl.rs`, follow-up item 2).
   It is source-text based, so it validates the files Tauri reads rather than Tauri's runtime
   resolution; a permission attached through a mechanism those files do not show would need
   the test extended.
6. **No provider/terminal work in boot.** Provider sessions are returned as metadata and still
   initialized by the provider surfaces; that is unchanged.
7. Acceptance ran on WebView2 (Windows) only; the document-start script falls back to a
   `MutationObserver` on builds that run it before `<html>` exists (implemented, not exercised
   on another engine).

## 6. Isolation and Git

- Acceptance used the isolated identifier and the existing binary guard; no default-identifier
  binary was launched against the shipping profile, and the shipping profile was not modified.
- No commit, push, reset, clean, stash or branch switch. Uncommitted work from 3Q and earlier
  remains uncommitted; all prior `.tmp/` evidence is preserved.

---

## 3R-2 follow-up verification

Five gaps raised after the first report. This section records what was measured, what was
changed, and what remains a limitation. 3R-2 is **not** marked accepted here.

### 1. Custom theme initialization

Investigated rather than "solved". Rust seeds `custom` as the dark palette because the
`--theme-*` token map is validated only by the UI's parser (`parseCustomTheme`: token
allow-list, CSS color validation, JSON/CSS forms). Applying tokens at document-start would mean
duplicating that parser — the security boundary for custom colors — in Rust, which is an
architecture change and was explicitly out of scope.

Measured cost (default custom tokens, dark):

| Event | Time |
| --- | --- |
| Seed applied (`data-theme="dark"`) | 10.5 ms |
| First paint | 44 ms |
| `data-theme="custom"` (after boot applies tokens) | 64.5 ms |

So a custom profile paints the dark palette for ~20 ms and then repaints. With the default
(`#101613`-family) tokens that is nearly invisible; a bright custom palette would flash dark.
No stale cache was introduced and the saved setting is never overridden.

### 2. Automated Tauri command ACL coverage

New `src-tauri/tests/ui_command_acl.rs` (2 tests, source-text based, no dependencies):

- Parses `tauri::generate_handler![…]` from `src-tauri/src/lib.rs`.
- Parses every `permissions/**/*.toml` into `identifier → commands.allow`.
- Resolves every `capabilities/*.json` into `webview → granted commands`.
- Asserts: every registered command is granted by at least one capability; every command the
  UI invokes from `ui/src/tauri.ts` is callable by the `ui` webview; every `ui_*` command is
  granted to `ui`; `ui_boot` is explicitly granted.
- Intentional exclusions are a named map with a reason — currently only
  `native_host_pipe_path` (the extension's stdio host reports the pipe path; no webview invokes
  it). A stale exclusion fails the test.

The test was verified to fail: removing `"ui_boot"` from `permissions/app.toml` made it report
the missing grant; the line was restored immediately (no other edit).

### 3. Event buffering and critical events

Kinds the backend can emit during boot, and how they are treated:

| Class | Kinds | Treatment |
| --- | --- | --- |
| **Critical** — loss leaves the UI unable to act | `approval-request`, `agent-state`, `transcript` | Never evicted while any non-critical frame can be dropped. |
| Coalescable display traffic | `assistant-stream`, `assistant-partial`, `command-output`, `relay-outbound`, `term-data` | Evicted oldest-first; later frames carry the newer state. |
| Recoverable notices / re-read by handler | `adapters-reloaded`, provider `*`, `notify`, `file-changed`, `bridge-approval-request` | Evicted oldest-first; the handler re-reads, or the notice is informational. |

`createBootGate` now evicts the oldest **non-critical** frame and only sheds a critical frame
when the queue is entirely critical (exposed via `dropped()`). Tests:

- 200 stream frames plus one `approval-request` and one `agent-state` in a 4-frame buffer: the
  approval request survives, keeps its position, and replay stays in order.
- all-critical overflow drops the oldest critical frame and counts it.
- display kinds are explicitly non-critical (guards against a kind being mislabelled later).

Nothing critical depends on replay for correctness any more: the only state a dropped frame
could not recover would be an approval request, and that frame is protected.

### 4. Boot failure and retry

- `ui/src/boot.ts` now exposes `createBootController`: one `subscribe`, an `attempt()` per read,
  a fresh gate per attempt, `dispose()` unsubscribing once. A failed read abandons and clears
  the queue and ignores frames until a retry starts (the retry's read is authoritative).
- New `ui/src/components/BootFailure.tsx` rendered by `App` while the first read has failed:
  `role="alert"`, the error text, and a **Retry startup** button wired to `controller.retry()`.
  The composer and welcome surface are suppressed while boot is failed.
- `ui/tests/boot-failure-jsdom.test.js` mounts the real `App` with a stubbed command boundary:
  first `boot()` rejects after a `notify` frame arrives, second resolves. It asserts one
  listener across both attempts, the error surface with the message, no stale toast from the
  failed attempt, shell/workspace after retry, and a live channel afterwards (fresh notify
  appears).
- Native injection of a `ui_boot` failure is not possible without adding a fault switch to
  production code, which was out of scope. The control surface itself is unchanged: a saved
  folder that no longer opens still boots with `active: null` + warning rather than failing.

### 5. First-paint theme verification (measured)

Instrumentation: `PerformanceObserver({type:"paint", buffered:true})` plus a subtree
`MutationObserver` on `data-theme`/`data-theme-variant`, installed with CDP
`Page.addScriptToEvaluateOnNewDocument` and a reload. The seed now also records
`__NEELIMA_THEME_SEED_AT__` (its own `performance.now()`), so seed-before-paint is measured,
not inferred.

| Saved theme | Seed at | First paint | Theme at first paint | Final | Settings sha/mtime |
| --- | --- | --- | --- | --- | --- |
| dark | 8.5 ms | 40 ms | `dark` | `dark` | unchanged |
| light | 9.5 ms | 40 ms | `light` | `light` | unchanged |
| pure_dark | 10 ms | 68 ms | `dark` + `pure-dark` | same | unchanged |
| custom | 10.5 ms | 44 ms | `dark` | `custom` at 64.5 ms | unchanged |

No `data-theme` mutation occurs between the seed and the first paint for dark, light or pure
dark. Evidence: `.tmp/3r2-followup/first-paint-*.json` and `first-paint-*.png`.

### Follow-up verification results

| Check | Result |
| --- | --- |
| `npm run test:ui` | **393 / 393** (388 → 393: +4 gate/controller tests, +1 App retry test) |
| `cargo test --lib` | 350 / 350 |
| `cargo test --lib boot` | 4 / 4 |
| `cargo test --test ui_command_acl` | 2 / 2 |
| `tsc --noEmit` | clean |
| Vite build | clean |
| `cargo tauri build --debug --no-bundle` | clean (build4) |
| Native acceptance (dark, 8 steps) | **8 / 8** on the controller implementation |
| First-paint probes (4 themes) | 4 / 4 |

Files changed by the follow-up: `ui/src/boot.ts`, `ui/src/App.tsx`,
`ui/src/components/BootFailure.tsx` (new), `ui/src/verde.css` (one surface),
`ui/tests/boot-gate.test.js` (rewritten), `ui/tests/boot-failure-jsdom.test.js` (new),
`src-tauri/tests/ui_command_acl.rs` (new), `src-tauri/src/lib.rs` (seed timestamp),
`package.json` (test list).

Still not verified: a cold-launch first paint (see limitation 1) and a native `ui_boot`
failure (no production fault switch).
