# Browser Extension 2.0 — Unified Browser Companion Architecture Proposal (Gate C draft)

**Date:** 2026-12-22
**Initiative:** Neelima Browser Extension 2.0 — Unified Browser Companion
(`NEELIMA_ROADMAP.md` §13)
**Status:** DRAFT for owner review (Gate C). This document **authorizes nothing**: no
source-code work may start until the owner grants Gate D. Everything below is a proposal
to be approved, amended or rejected. It is grounded in the read-only audit
[`docs/audits/ext2/EXT2-BROWSER-EXTENSION-AUDIT-2026-12-22.md`](../audits/ext2/EXT2-BROWSER-EXTENSION-AUDIT-2026-12-22.md)
("the audit"; §N below refers to its sections, F-numbers to its findings, and
BUG-xxxx to `BUG_REPORT.md`).

---

## 1. Design intent

One browser extension with three capabilities — AI-to-desktop bridge, browser
assistant, developer companion — on top of the pipeline the repository already
contains and the audit verified (§2, §6): content scripts → MV3 service worker →
Rust native host → named-pipe IPC → the desktop backend as the **only** authority for
filesystem access, command execution, permissions, agent operations and security
decisions. The strategy for EXT-1..EXT-3 is **extend and prove, do not rebuild**:
the release gate demonstrates the existing hardened foundation end to end on real
Windows browsers before any feature surface is added.

Non-goals: no second agent/execution architecture inside the extension, no second
filesystem/terminal/Git engine, no self-authorization by the extension, no new
protocol breaking change, no cloud-mandatory dependency, no side-panel feature work
before the release gate passes, no weakening of the fail-closed bridge default.

## 2. Layered architecture (kept vs. added)

```
AI website / popup / (EXT-8: side panel)
  │  content/<provider>.js — guard key, scan-scheduler, no auto-forward (kept)
  ▼
background.js — MV3 service worker (kept; extended in EXT-1/EXT-3)
  │  sender validation, protocol.js schema validation, 4 s dedupe,
  │  metadata-only bounded storage — all kept
  ▼  chrome.runtime.connectNative (propose budget 150 s / status probe 3.5 s)
native-host/src/main.rs — length-prefixed JSON over stdio (kept)
  │  CallNamedPipeW / Unix socket, 150 s transaction budget
  ▼
src-tauri/src/native_host.rs — pipe router (kept; auth check added, Q1)
  │  SEC-001 bridge_enabled re-check per request; peer image check
  ▼
src-tauri/src/browser_bridge.rs — approve_and_execute (kept as the ONLY path)
  │  allowlist (8 file tools, no run_command), typed args, workspace binding,
  │  risk→approval mapping shared with the agent route, 120 s approval window,
  │  action ledger, 200-entry idempotency ring (durability: Q2)
  ▼
tools::execute → result/diff → reply → result-relay.js (capped, click-gated)
```

| Layer | Today (audit-verified) | EXT-1..EXT-3 change |
| --- | --- | --- |
| Content scripts | Provider + generic, scheduler solid (F7) | Untouched in EXT-1..3; registry refactor deferred to EXT-4 |
| `background.js` / `protocol.js` | v1 schema, 256 KiB cap, allowlist, dedupe | Versioned capability consumption, connection state model, task lifecycle client (EXT-1/EXT-3), `origin` field (EXT-2) |
| Native host + manifests | Complete installer/doctor flow | Auth token pass-through only if Q1 = Option A |
| `native_host.rs` | Pipe router, SEC-001 gates | Auth validation before first protocol byte (Q1); task routing |
| `browser_bridge.rs` | One shared approval/execution path | Session grants (Mode B), disclosure consent, task status/cancel — same file, same path, additive |
| Desktop UI approval | Bridge approval cards in desktop UI | Stays the decision surface through EXT-3 (Q7); in-extension cards are EXT-8 |

**Principle preserved:** every new capability lands in `browser_bridge.rs`'s existing
`approve_and_execute` pipeline or is refused. The extension gains interfaces, never
authority. `bridge.capabilities` remains the single honest capability report; any
operation an old host does not advertise is invisible to the extension, which is the
compatibility mechanism for additive evolution.

## 3. EXT-1 — Native messaging and connection

### 3.1 Protocol evolution policy

- `version: 1` stays. New operations are **additive** and advertised through
  `bridge.capabilities` (which already lists operations, tools, schemas and bounds —
  protocol doc Part 2). The extension treats any operation absent from capabilities as
  unsupported and degrades with a truthful message; it never guesses.
- Currently reserved operations are activated deliberately, not exploratorily:
  `task.status` / `task.cancel` in EXT-3 (§5), `workspace.list` stays reserved until
  EXT-7. `bridge.status` remains liveness-only (SEC-001): no mode, no counters.
- One additive-optional schema field in EXT-2: `origin` on `tool.propose` (§4.6).
  Old hosts ignore unknown fields; new hosts validate the field is a well-formed
  HTTPS origin or reject the proposal — no silent acceptance.

### 3.2 Connection health model (background.js)

- The 3.5 s status probe and 150 s propose budget stay (timing coherence 120 s
  approval < 150 s host ≤ 150 s extension is a pinned property; audit §2).
- New: an explicit connection state machine — `disconnected → connecting → connected
  (version, capabilities cached) → degraded (host present, backend bridge disabled)`.
  Reconnect uses bounded exponential backoff (e.g. 1 s → 2 s → 4 s → cap 30 s) so a
  stopped desktop never produces a retry storm.
- Desktop restart: the native port closes; in-flight proposals surface
  `outcome_unknown` (existing honest semantics, audit concern 14); UI copy states the
  request did not reach a decision rather than implying success.
- Duplicate initialization prevention is kept: one native port per service-worker
  lifetime; service-worker suspension (MV3) re-establishes state from
  `chrome.storage` metadata only (F8 bounds) — no task state is reconstructed from
  storage beyond what the backend confirms via `task.status`.

### 3.3 Authenticated local IPC (BUG-0026 — owner decision Q1)

The audit recorded that any same-user local process can open the pipe; the Windows
peer-image check is explicitly *not* authentication. EXT-1 must make "authenticated
local IPC" concrete. Options:

- **Option A (recommended): installer-issued shared token.** `install-bridge.ps1`
  generates a 256-bit random token; it is written (a) as an argument in the native
  messaging manifest registered in HKCU/HKLM and (b) to
  `%LOCALAPPDATA%\Neelima\bridge-auth.token` with user-only ACL. The host forwards it
  on connect; the desktop validates it **before the first protocol byte**, keeping the
  peer-image check as defense in depth. Raises the bar from "any same-user process" to
  "any same-user process that can read the invoking user's manifest/token" and marks
  intent; the residual same-user boundary is documented rather than hidden.
- **Option B: documented acceptance.** Keep the session boundary as-is and state it in
  the threat model, installer UI and security docs.

Either way, non-Windows packaging stays gated on the BUG-0026 non-Windows story
(EXT-10); no Linux/macOS release claims are made in EXT-1..3.

### 3.4 Identity and installer

Extension-ID pinning is kept exactly as verified (manifest-key SHA-256 →
`gcjjbofmdcdfdofapeefmdgkldpibokp`, matching the Windows manifest; audit §1). The
installer's BOM-less manifest, HKCU/HKLM registration, refuse-while-running and
`-Doctor`/`-Unregister` modes are reused unchanged; only the optional token step
(Q1 Option A) is added.

### 3.5 EXT-1 acceptance artifact

The single largest recorded gap is that **no live end-to-end verification exists
anywhere** (F5). EXT-1 acceptance is the brief's Phase 13 script executed on real
Windows Chrome and Edge: install → register → connect → submit → desktop approval →
result → disconnect/reconnect → desktop restart mid-request. Delivered as a repeatable
script plus a recorded run log checked into `docs/ext2/`; a passing unit suite alone is
explicitly not acceptance (roadmap §13.8).

## 4. EXT-2 — Security and permission system

### 4.1 Mode A — Ask Every Time

Maps onto what exists: `permission_mode` default `AskAll` in `settings.rs`, per-proposal
approval cards in the desktop UI, 120 s window, rejection/timeout never execute. Mode A
adds no new authority; it is the documented name for today's behavior plus the
disclosure-consent card (§4.5).

### 4.2 Mode B — Scoped Session Approval (new, backend-enforced)

A `SessionGrant` record owned entirely by the desktop backend:

- Fields: grant id, workspace binding (the single bound workspace), permitted
  operation classes (subset of read / create / edit / delete — §4.3), created-at,
  expiry. Proposed defaults: 15 minutes default expiry, 8 hours hard cap, one active
  grant per workspace (exact numbers are Q3).
- Issued **only** by the desktop UI. The extension may *request* that the user be
  offered a grant; a webpage may not request anything. No blanket approval: the grant
  never covers execute (§4.3), never crosses workspaces, and every operation is still
  revalidated against the existing risk→approval mapping — a grant is an approval
  shortcut for in-scope low-risk operations, not an ACL change.
- Revalidation per operation: `approve_and_execute` checks grant validity, scope match
  and risk level on every proposal; anything outside scope falls back to Mode A cards.
- Revocation is backend state: deleting the grant invalidates it immediately for
  in-flight and subsequent proposals; the extension learns via the next
  status/capability exchange. `bridge.capabilities` reports only grant existence and
  expiry — never scope contents — so an unauthenticated caller learns nothing (SEC-001
  discipline).
- Grants die with the bridge switch: `bridge_enabled` OFF returns `BRIDGE_DISABLED`
  for everything, grants included (fail-closed default kept).

### 4.3 Capability separation

| Class | Tools (today's allowlist) |
| --- | --- |
| read | `list_dir`, `read_file`, `grep`, `glob` |
| create/edit | `write_file`, `edit_file` |
| delete | `delete_file`; `move_file` is treated as delete+create for grant checking |
| execute | **excluded from the bridge entirely** — unchanged; `run_command` stays out of the allowlist on both sides, pinned by tests (audit concern 9) |

### 4.4 Path confinement

Workspace binding and typed-args validation exist. EXT-2 adds an explicit threat-test
matrix — canonical-path resolution, `..` traversal, symlink/junction escape, absolute
paths outside the workspace, UNC paths — pinning the tools' behavior; any gap found is
fixed in the existing `tools::validate_tool_args` layer, never in the extension.

### 4.5 External disclosure consent (audit concern 12)

New backend flow: when a browser-initiated task would send local file content to the
AI website the user is on, the desktop shows a dedicated consent card stating **what**
content (file names/sizes or exact bytes), **where** it will appear (the site origin),
and **why** (the requested operation). Rejection is final for that operation and never
silently retried through another provider or tab. Consent decisions are recorded in the
unified action ledger. This is deliberately desktop-side, because only the desktop can
verify what would actually be sent (the extension must not make disclosure decisions).

### 4.6 Approval surface and BUG-0027

- The desktop remains the decision surface through EXT-3; the extension displays
  truthful status states only (`submitted / waiting_approval / approved / denied /
  expired / unknown`) — no in-extension approval cards until EXT-8 (Q7).
- BUG-0027 mitigation: the additive `origin` field (§3.1) carries the origin that
  `background.js` already verified against the sender (HTTPS-only checks with
  site↔origin coherence, audit concern 7) through the host to the approval card, which
  displays it qualified as "reported by the browser extension". Pipe-route proposals
  without origin display accordingly. The card copy never presents a website as an
  authority.

## 5. EXT-3 — Unified task engine

### 5.1 Lifecycle

| State | Source of truth |
| --- | --- |
| created | extension minted a request id (page-supplied ids remain `FORBIDDEN`) |
| submitted | accepted by host; dedupe window + idempotency ring applied |
| queued / running | backend events from the existing execution path |
| waiting-for-approval | approval waiter registered (before event emit — kept) |
| completed / failed | backend result/diff, relayed |
| cancelled | via `task.cancel`, only before execution begins; a cancel arriving after completion is answered truthfully, never rewritten |
| expired | approval window elapsed (existing 120 s semantics) |
| paused | **deferred** — no backend contract exists today and none will be invented |

### 5.2 task.status / task.cancel (activating the reserved operations)

Implemented backend-side in the same pipe router; the extension uses explicit
`task.status` calls (native messaging has no push channel; polling is on demand and
rate-bounded) to reconcile lifecycle after service-worker suspension, reconnect or
desktop restart. `task.cancel` is coordinated with the existing approval waiter and
execution path; it never fabricates a terminal state the backend did not confirm.

### 5.3 Durable idempotency (audit §4 — owner decision Q2)

Recommendation: persist decided-request outcomes (bounded store, e.g. 10 000 entries
with timestamps, app-data file) so an app restart cannot replay an executed request.
Alternative: keep the 200-entry in-memory ring and carry the documented limitation
into every surface that claims reliability. Either choice is pinned by tests and the
doc-drift test is updated with the decision.

### 5.4 Honesty rules (binding)

The extension never invents progress or reports success before the backend confirms
it: progress rows render only backend events; after transport interruption state is
`unknown`; the action ledger (backend) remains the only record of validated args and
outcomes; extension storage stays metadata-only within today's bounds (40 + 40
records, F8). Manual-relay results surface in the popup activity list until a side
panel exists (F6 interim).

## 6. EXT-4 and beyond — outlook only

No design commitments here; all gated on EXT-1..3 acceptance (roadmap release gate):

- **EXT-4:** registry-driven adapters — extract the three near-identical provider
  scripts into one module + per-site descriptors (F3); per-provider isolation so a
  site update breaks one adapter, not three; capability reporting per site.
- **EXT-5/EXT-6/EXT-7:** browser assistant, developer companion, workspace selectors —
  all through the existing backend; `workspace.list` activation belongs to EXT-7.
- **EXT-8:** side panel (greenfield today, F4) with the Neelima emerald identity,
  shared Verde tokens, existing SVG icon set, restrained Liquid Glass; approval cards
  in-extension arrive here, still backed by the same backend decisions.

## 7. Testing plan for the release gate (EXT-1..EXT-3)

| Layer | Content |
| --- | --- |
| Unit (kept) | `npm run test:extension` 25 suites extended for connection state, task client, origin field; CI note F1: dev dependencies must install before the suite in CI images |
| Contract | doc-drift tests extended: new ops, bounds, (Q2) durability claim, token flow documented in `NATIVE-HOST-PROTOCOL.md` |
| Integration | mocked-host tests: malformed/oversized/truncated frames, disconnect mid-proposal, restart, concurrent proposals, duplicate submissions |
| Threat | replay after app restart (Q2-dependent), forged website request (wrong origin, disabled site, webpage-supplied ids), path traversal/symlink/junction matrix (§4.4), approval timeout/rejection/double-decide (existing suites kept green), `BRIDGE_DISABLED` for every new operation |
| E2E (acceptance) | real Windows Chrome + Edge run of the Phase 13 script (§3.5), recorded log |
| Performance | service-worker suspension/restart mid-request, large-page content scripts untouched but regression-checked |

## 8. What will not change

- The desktop backend as final authority; extension preferences display-only; no
  website or provider approves anything.
- One execution path (`approve_and_execute`), one action ledger, one risk→approval
  mapping shared with the agent route.
- The 8-tool allowlist with no execute; fail-closed `bridge_enabled` OFF default.
- Metadata-only, bounded extension storage; no secrets, prompts or file contents
  client-side; diagnostics export stays operational-metadata-only.
- Timing coherence (120 s < 150 s host ≤ 150 s extension); SEC-001 liveness-only
  status.
- The installer's verified behaviors; Original UI, withdrawn themes stay withdrawn;
  no resets, stashes or deletions of existing uncommitted work.

## 9. Open questions for the owner (decide with Gate C/D)

- **Q1** Authenticated local IPC (BUG-0026): Option A installer-issued shared token
  validated before first protocol byte (recommended), or Option B documented
  acceptance of the session boundary?
- **Q2** Durable idempotency: persist decided-request outcomes across restarts
  (recommended), or keep the in-memory 200-entry ring with the limitation documented
  in every reliability claim?
- **Q3** Mode B bounds: accept the proposed defaults (15 min default expiry, 8 h hard
  cap, one active grant per workspace, no execute ever) or set different numbers?
- **Q4** Confirm `execute` stays excluded from the browser bridge in EXT-1..3 (and,
  absent a separate future decision, indefinitely).
- **Q5** Disclosure consent granularity: per-operation consent (recommended) vs.
  per-site session consent after one explicit approval.
- **Q6** Confirm activating the reserved `task.status` / `task.cancel` operations in
  EXT-3 as additive capabilities (recommended), leaving `workspace.list` reserved for
  EXT-7.
- **Q7** Sequencing: desktop UI remains the only approval decision surface through
  EXT-3; in-extension approval cards arrive with the EXT-8 side panel. Confirm, or
  pull cards earlier (would extend EXT-2 scope).

## 10. Milestone mapping

| Milestone | Proposal sections | Audit evidence |
| --- | --- | --- |
| EXT-0 Existing extension audit | — (done; Gate B) | audit §1–§8 |
| EXT-1 Native messaging and connection | §3 (policy, health, Q1, installer, E2E) | audit §2, §3 rows 1–3, F1, F5; BUG-0026 |
| EXT-2 Security and permission system | §4 (modes, grants, classes, disclosure, BUG-0027) | audit §3 rows 11–12, §4, §6; BUG-0027 |
| EXT-3 Unified task engine | §5 (lifecycle, reserved ops, durability, honesty) | audit §3 rows 5–6, 14, §4, F6, F8 |
| EXT-4+ | §6 outlook only | audit F2, F3, F4 |

---

*Approving this proposal does not grant Gate D. Implementation starts only when the
owner explicitly authorizes the EXT-1..EXT-3 release-gate scope (roadmap §13.6), and
each milestone delivers its own tests plus the Windows end-to-end demonstration before
EXT-4+ feature work may begin.*
