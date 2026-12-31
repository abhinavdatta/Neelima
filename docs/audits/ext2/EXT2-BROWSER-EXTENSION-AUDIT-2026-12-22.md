# EXT2 — Browser Extension Phase 0 Audit (2026-12-22)

**Initiative:** Neelima Browser Extension 2.0 — Unified Browser Companion (roadmap §13)
**Audit type:** read-only source inspection, recorded-state reconciliation, test re-run.
**Gate:** this report is Gate B material for §13. It accepts nothing and changes no
application file.

---

## 1. Method and limits

What was inspected (every file read in full unless noted):

- `browser-extension/`: `manifest.json`, `background.js`, `protocol.js`,
  `content/scan-scheduler.js`, `content/result-relay.js`, `content/chatgpt.js`,
  `content/claude.js`, `content/gemini.js`, `content/generic.js`, `popup/main.js`,
  `popup/index.html` (structure), `options/main.js`, `README.md`, `BUILD-STATUS.md`,
  `docs/NATIVE-HOST-PROTOCOL.md`, `docs/BROWSER-THREAT-MODEL.md`, `docs/BROWSER-TESTING.md`.
- `native-host/`: `src/main.rs`, `Cargo.toml`, manifests for Windows/Linux/macOS.
- `src-tauri/`: `src/browser_bridge.rs` (920 lines), `src/native_host.rs` (1,149 lines),
  `tests/browser_bridge_test.rs`, `tests/native_host_contract_doc.rs` (referenced through
  BUILD-STATUS results).
- `scripts/`: `install-bridge.ps1`, `install-bridge.bat`, `install-bridge.sh`,
  `package-browser-extension.ps1`.
- Records: `BUG_REPORT.md` (BUG-0026, BUG-0027 and the 2026-12-21 audit tables),
  `docs/audits/FEATURE-VERIFICATION-2026-12-18.md`, `NEELIMA_WORK_DONE_LOG.md`.

What was executed in this sandbox (Linux, no Windows, no browser):

- `npm install --no-save` (sandbox `node_modules` was empty — the two initial suite
  failures below were caused by the missing `jsdom` module, not by application code).
- `npm run test:extension` → **25/25 pass** (background, protocol, scan-scheduler,
  provider content-script, extension-id suites; mocked Native Messaging, not Chrome/Edge).
- Extension-ID derivation re-computed: SHA-256 of the manifest `key` DER bytes →
  `gcjjbofmdcdfdofapeefmdgkldpibokp`; equals the origin pinned in
  `native-host/manifests/windows/com.neelima.browser_bridge.json`. **Match.**

What could NOT be verified here, and is therefore not claimed:

- A live Windows native-messaging round trip (real Chrome/Edge, real registry entries,
  real `CallNamedPipeW` against the running app). No Windows host is available.
- Rust-side builds/tests were **not re-run** (`cargo` is not installed in this sandbox);
  the 124-pass `cargo test` result in `browser-extension/BUILD-STATUS.md` and
  `BUG_REPORT.md` is treated as **reported**, not re-verified.
- Live provider websites (ChatGPT, Claude, Gemini), MV3 service-worker suspension under
  real usage, and performance on real large pages.

---

## 2. Verified architecture (what actually exists)

```
AI website (ChatGPT / Claude / Gemini / authorized generic)
  │  user clicks "Review in Neelima" on a ```neelima-tool / <neelima-tool-call> block
  ▼
content/<provider>.js  (guard key, scan-scheduler, no auto-forward)
  │  chrome.runtime.sendMessage NEELIMA_PROPOSE_TOOL
  ▼
background.js (MV3 service worker)
  │  sender validation (HTTPS origin, enabled site, tab identity),
  │  protocol.js schema validation (v1, tool allowlist, 256 KiB, fresh request_id),
  │  4 s duplicate-proposal window, metadata-only request/activity history
  ▼  chrome.runtime.connectNative (port, 150 s propose budget / 3.5 s status probe)
native-host/src/main.rs (com.neelima.browser_bridge, stdio, length-prefixed JSON)
  │  CallNamedPipeW (Windows) / Unix socket, 150 s transaction budget
  ▼
src-tauri/src/native_host.rs (pipe server inside the Tauri app)
  │  SEC-001: bridge_enabled gate re-checked per request; peer image check
  │  (%LOCALAPPDATA%\Neelima\neelima_native_host.exe) before first byte;
  │  message-mode framing with ERROR_MORE_DATA handling
  ▼
src-tauri/src/browser_bridge.rs — approve_and_execute (ONE shared path)
  │  shared proposal validation, tool allowlist (8 file tools, no run_command),
  │  typed args validation (tools::validate_tool_args), workspace binding,
  │  risk→approval mapping shared with the agent route (action::approval_required),
  │  120 s approval window, waiter registered before event emit,
  │  unified action-ledger records, idempotency ring (200, in-memory)
  ▼
tools::execute → real result / diff → reply {status, result} → relay to the page
(result-relay.js: status panel, capped 4 KiB, insertion only on explicit user click)
```

Key invariants confirmed in source:

- **Backend is the sole authority.** The extension's `permissionMode` preference is
  display-only (`background.js` NEELIMA_SAVE_SETTINGS comment; backend reads
  `settings.get().permission_mode` only; `bridge.capabilities` states this; tests pin it).
- **Webpage-supplied identity is rejected.** `task_id`/`workspace_id` in a proposal →
  `FORBIDDEN` on both intake routes; request IDs are minted by the extension
  (`crypto.randomUUID()`), never taken from the page.
- **No shell execution through the bridge.** `ALLOWED_TOOLS` = 8 file tools;
  `run_command` excluded and pinned by tests on both sides; capabilities report marks it
  `bridge_allowed: false`.
- **Approval correctness.** Waiter registered before the event emit; rejection, timeout
  and channel-closure all clear the pending entry and never execute; a second decision
  for a resolved request is refused (tests).
- **Fail-closed defaults.** `browser_bridge_enabled` ships OFF; pre-existing settings
  load as OFF; with the bridge off every operation — including `bridge.status` — returns
  `BRIDGE_DISABLED` (tests, including a no-file-created assertion).
- **Timing coherence.** 120 s backend approval window < 150 s host pipe budget =
  150 s extension propose budget, so the real decision reaches the page.
- **Installer integrity.** `install-bridge.ps1` derives the extension ID from the
  manifest key, writes a BOM-less UTF-8 manifest pinned to that exact ID (verified above),
  registers HKCU (HKLM optional) for Chrome and Edge, refuses to edit `settings.json`
  while the app runs, and ships `-Doctor` / `-Unregister` modes.

---

## 3. Previously reported concerns — current verdicts

The §13 brief lists concerns from earlier rounds and requires each to be re-checked, not
assumed. Verdicts against today's source:

| # | Concern | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Missing/incomplete native host registration | **Not observed.** Registration is complete in source (HKCU/HKLM for Chrome+Edge, BOM-less manifest, doctor checks). A live Windows registration run remains unverified | `scripts/install-bridge.ps1`, `native-host/manifests/*` |
| 2 | Incomplete Windows IPC integration | **Not observed in source.** Named pipe with message-mode framing, `ERROR_MORE_DATA` handling, peer-image gate, and a regression test that creates a real pipe with the production flags (Windows-only test; not runnable here) | `native_host.rs:120-348, 1096-1136` |
| 3 | Extension/desktop protocol incompatibility | **Not observed.** Same v1 schema, same 256 KiB cap, same LE framing, same operations on both sides; extension maps unknown statuses to a defensive `accepted_by_backend`. One documented divergence: the UI route validates uuid-like transport IDs, the pipe route accepts any opaque ID (used only as a dedupe key) | `protocol.js`, `browser_bridge.rs:229-241`, `NATIVE-HOST-PROTOCOL.md` Part 2 |
| 4 | No complete AI result-return cycle | **Not observed in code; round trip unverified on Windows.** `result-relay.js` shows status and inserts a capped result block only on an explicit click | `background.js:123-136`, `result-relay.js` |
| 5 | Approval batching problems | **Not observed.** One waiter per `request_id`; no batching mechanism exists | `browser_bridge.rs:496-558` |
| 6 | Task-ID and prompt persistence problems | **Resolved by design, differently.** The extension persists status metadata only — prompt text, file contents and tool args are excluded by explicit code comments and bounded stores; the desktop action ledger (not the extension) records the validated args | `background.js:30-73` |
| 7 | Provider URL handling defects | **Not observed.** HTTPS-only origin checks with site↔origin coherence; legacy `chat.openai.com` included; manual relay re-verifies the active tab and URL | `background.js:189-231` |
| 8 | History-ID validation | **N/A for the extension** (it keeps no history IDs); the backend rejects webpage-supplied task/workspace IDs outright | `browser_bridge.rs:249-254` |
| 9 | Command-guard gaps | **Not observed.** `run_command` absent from the bridge allowlist on both sides; ACL coverage tests pin the command surface | `protocol.js:6`, `browser_bridge.rs:54-63`, `BUG_REPORT.md` §8 |
| 10 | Checkpoint blocking | **Not applicable.** Bridge tools do not create or restore checkpoints; no interaction exists in source | `tools::execute` path |
| 11 | Browser permission settings treated as trusted authorization | **Not observed — explicitly prevented.** The extension mode is display-only; the backend's permission mode is the only authority (capability report + tests) | `background.js:294-298`, `native_host.rs:686-690` |
| 12 | Missing explicit consent for external disclosure of local file contents | **Open requirement.** Today a result goes back only to the page that made the request, capped and click-gated. There is **no** dedicated disclosure-consent flow for sending local file content to a cloud AI provider. §13 (EXT-2) requires it; nothing implements it yet | this audit; roadmap §13.7 |
| 13 | Stale security documentation | **Not observed.** `NATIVE-HOST-PROTOCOL.md` Parts 2–3 match source; a doc-drift test (`native_host_contract_doc.rs`) pins documented bounds to constants | docs + BUILD-STATUS |
| 14 | Duplicate submissions and unreliable task state | **Not observed.** 4 s dedupe window, in-memory idempotency ring, `duplicate` status, `outcome_unknown` on interrupted transport, never auto-retried | `background.js:74-150`, `native_host.rs:530-541` |

---

## 4. Recorded defects that affect this initiative

- **BUG-0026 (Medium, Windows-first mitigated)** — the Unix socket path has no peer
  credential check; the Windows pipe has an image-path check that is explicitly *not*
  authentication. Any same-user local process can open the pipe on either platform.
  Consequence for §13: EXT-1/EXT-2 must define what "authenticated local IPC" means
  concretely (e.g. per-connection token issued to the registered host, or documented
  acceptance of the session boundary), and EXT-10 must gate any non-Windows packaging on
  it.
- **BUG-0027 (Low)** — approval cards show the extension-supplied `site` token, not a
  browser-verified origin; the pipe route never carries one. Display must not be read as
  authorization. §13 work should carry an authenticated origin through the host where
  feasible and otherwise keep the trust boundary in copy.
- **Durable idempotency is absent by design** — the decided-request ring is in-memory
  (200) and documented as not-durable; a replayed ID after an app restart may execute
  again. EXT-3 (unified task engine) must either add durable protection or keep the
  documented limit visible in every surface that claims reliability.

---

## 5. New findings from this audit

| ID | Severity | Finding |
| --- | --- | --- |
| EXT2-F1 | Info | Environment-only: with an empty sandbox `node_modules`, two test suites fail with `Cannot find module 'jsdom'`. After install, 25/25 pass. No code change required; CI images must install dev dependencies before `test:extension`. |
| EXT2-F2 | Low | `content/result-relay.js` uses the deprecated `document.execCommand('insertText')` for contenteditable composers. Works in current Chrome/Edge; flag for replacement during EXT-4/EXT-8 rather than as a drive-by fix. |
| EXT2-F3 | Low | Provider adapters are three near-identical scripts differing only in `SITE_ID` and selectors (verified by diff). The shared-scheduler architecture is good; the plan's adapter registry (EXT-4) should extract the common body into one module plus per-site descriptors so a site change cannot require three edits. |
| EXT2-F4 | Medium | **No side panel exists.** The manifest has popup + options only. The brief's unified side-panel workspace (assistant, research, developer, activity) is greenfield and must not be begun before EXT-1..EXT-3 pass their release gate. |
| EXT2-F5 | Medium | **No live end-to-end browser verification exists anywhere in the records.** The protocol doc says so explicitly, and `BUG_REPORT.md` lists the pipe round trip as not tested. This is the single largest gap between "implemented" and "verified" and is exactly what the plan's Phase 13 E2E script + release gate target. |
| EXT2-F6 | Low | `background.js` sends `NEELIMA_RESULT` to `extension.tabId` even when the proposal came from the popup manual relay (`relay: 'manual'`, no tabId) — in that case no result panel appears in any tab; the user sees only the popup status. Acceptable today; EXT-3 should define where manual-relay results surface. |
| EXT2-F7 | Info | Scan-scheduler coalescing, own-UI mutation filtering, hidden-tab quiescence and SPA container re-attach are all present and tested — the duplicate-button/observer class of defects from the brief is structurally addressed. |
| EXT2-F8 | Info | Storage is bounded (40 activity entries, 40 request records, metadata only) and diagnostics export contains operational metadata only. No secrets, prompts or file contents are stored client-side. |

---

## 6. Gap analysis versus the 2.0 brief

Already present and verified (do **not** rebuild):

- Manifest V3, service worker, provider + generic content scripts, popup, options.
- Native messaging host binary + registration manifests + turnkey installer/doctor.
- Length-prefixed v1 protocol, version gating, size caps, validation on every boundary.
- Pipe/socket IPC with fail-closed bridge setting and peer-image check (Windows).
- One shared approval/execution path for both intake routes; risk-based approval shared
  with the agent route; bounded truthful capability report; unified action ledger.
- Idempotency, duplicate suppression, honest unknown-outcome handling, metadata-only logs.

Required by the brief but **not implemented** (becomes EXT-2..EXT-9 scope):

- Scoped Session Approval (Mode B) with explicit scope, expiry and immediate revocation —
  today's modes are `ask_all` / `ask_writes` / `full_access` with no session concept.
- Explicit external-provider disclosure consent before local content reaches a cloud AI
  website (brief §5; audit concern 12).
- Per-operation approval cards *in the extension* (approvals currently live only in the
  desktop UI; the extension shows status text only).
- Task lifecycle beyond propose/decide (no task.cancel/task.status — deliberately
  unsupported and unadvertised), durable task state, progress.
- Side panel, browser assistant (page understanding, research collections, multi-tab
  context), developer companion (diff review, GitHub, project linking), workspace/file
  selector in the extension, research export.
- Durable idempotency; authenticated origin end to end (BUG-0027); peer-credential check
  on non-Windows transports (BUG-0026).

---

## 7. Test evidence

| Suite | Result | Status |
| --- | --- | --- |
| `npm run test:extension` (5 files: background, protocol, scan-scheduler, provider content-script, extension-id) | **25 pass / 0 fail** | Re-run in this audit, 2026-12-22, mocked transports |
| `cargo test --workspace` (111 unit + 8 e2e + 4 browser_bridge + 1 emit_probe) | 124 pass / 0 fail | **Reported** (`BUILD-STATUS.md`); not re-run here — no `cargo` in sandbox |
| `npm run test:ui`, `test:adapters`, `tsc --noEmit` | pass | Reported from the 2026-12-21 audit round; not re-run here |
| Windows native-messaging E2E (registry → host → pipe → approval → result) | — | **Never verified** in any record; EXT-0/EXT-1 acceptance requirement |

## 8. Verdict for Gate B

The proposed target pipeline in the brief (extension → Rust native host → authenticated
current-user IPC → backend as final authority) **matches what the repository already
contains**; the brief's requirement to treat it as "proposed, verify against the
repository" is satisfied with the divergences listed in §6. The foundation is real,
hardened and tested at the unit/contract level. What is missing is exactly what the brief
suspected: **no live registered-browser verification exists**, session-scoped approvals
and disclosure consent do not exist, and everything from the side panel outward is
greenfield. Phases 1–3 (EXT-1..EXT-3) are the correct first release gate, and the
Windows E2E demonstration is the acceptance artifact they must produce.
