# Phase 3S-4b — Web-Provider Skill Authoring: Design Review

**Current status (2026-11-22):** 3S-4b-1 through 3S-4b-5 are complete.
3S-4b-4 and 3S-4b-5 closed PASS WITH OBSERVATIONS; the remaining items are
listed in `docs/PHASE3S-4B5-CLOSURE.md` §7. No further phase is authorized.
Project-wide status is maintained in the [phase index](../README.md), which is
the canonical current-status record; this file states only where 3S-4b ended.
The paragraph below records the design revision history unchanged.

**Status:** third revision 2026-11-19; incorporates the six review corrections
and the SessionMode trust-boundary clarification.
**3S-4b-0 implemented and accepted on review 2026-11-19.** **3S-4b-1
implemented 2026-11-19, concurrency-corrected and accepted 2026-11-20, and
post-acceptance-hardened 2026-11-20** under decisions 1A (authorization-only
`confirm`, no web transmission) and 2A (Coding-only for web authoring;
local/manual authoring remains available in every mode). **3S-4b-2 implemented
2026-11-20** under explicit user authorization, replacing the 3S-4b-1
authorization-only receipt with a gated execution path; its implementation note
is in §11. **3S-4b-2 audited, corrected and formally accepted 2026-11-20** with five
recorded observations, two of which are deferred to a micro-cleanup follow-up
(§11). **3S-4b-3 (consent UI) was the next phase at the time of this revision
and needed its own authorization brief; 3S-4b-4 and later required separate
approval.** *(Written 2026-11-19 and retained as history: 3S-4b-3 was
implemented on 2026-11-21, and 3S-4b-4 and 3S-4b-5 closed PASS WITH
OBSERVATIONS — see [PHASE3S-4B5-CLOSURE.md](PHASE3S-4B5-CLOSURE.md). Current
project status is the [phase index](../README.md).)*
**Date:** 2026-11-19
**Predecessor:** 3S-4a, accepted 2026-11-19. Web authoring was deliberately
refused in Rust there, not merely hidden in the UI.
**Scope:** add explicit-consent, external-web-provider authoring for the
existing dedicated skill-authoring operation, reusing the 3S-4a parser, tool
refusal, memory-only draft and explicit-save boundary. Nothing else changes.

## 1. What exists today (grounding)

| Area | Current behaviour | Reference |
|---|---|---|
| Dedicated authoring | `skill_author::run` sends one bounded prompt, waits for one reply, parses it, emits a memory-only draft. It never builds a task, workspace, checkpoint, history record, ledger entry or approval. | `src-tauri/src/skill_author.rs` |
| Provider allow-list | `provider_allowed` accepts only `manual`, `ollama`, `lmstudio`; every `web:` ID is refused before a provider is constructed. | `skill_author.rs`, `ui_skill_author_start` |
| Mode authority | There is **no Rust-owned current mode**. `ui_mode_set_last` persists a presentation preference and explicitly does not authorize commands; the frontend `modeSession` is UI state, and `settings.last_mode` can be stale. | `ui.rs:1040`, `settings.rs:175`, `ui/src/modeState.ts` |
| Web provider construction | `build_provider` resolves `web:<profile>` from the settings profile list, loads its adapter, validates the profile URL against the adapter's allowed domain, and builds a `WebProvider`. | `src-tauri/src/ui.rs:2168` |
| Web send | Mounts/reuses the single provider webview, waits for the page, checks login and composer state, optionally starts a new provider chat, injects the prompt, then captures the assistant message keyed to a request ID. | `src-tauri/src/webprov.rs:480`, `send_inner`, `wait_reply` |
| Web lifecycle | One shared `WebviewState`; `task_active` keeps the page alive and blocks provider close; idle cleanup/destroy uses mount generations. | `webprov.rs:143`, `:1438`, `:1991` |
| Request log | `WebProvider` emits normal `created/streaming/...` request events into the shared request registry and UI request log. | `webprov.rs:88`, `:467` |
| Sign-in | The provider pane is a user-opened sign-in surface; `ui_providers_login` mounts and reveals it. Sends keep the page hidden unless login is required. | `ui.rs:1231`, `ui/src/components/ProviderPane.tsx` |
| Configured providers | Built-in adapters are ChatGPT, Claude, Gemini, a bundled Demo page and a Generic template. Profiles are user-created with HTTPS URL + adapter. | `src-tauri/assets/adapter-*.json`, `SettingsModal.tsx` |
| Existing privacy posture | `THREAT-MODEL.md` already states that embedded cloud AI websites receive prompts (and tool results) under the provider's own retention/training policies, and that there is no per-provider content-consent gate today. `STEP3-PLAN.md` calls the provider panel the consent surface. | `docs/THREAT-MODEL.md:28`, `docs/STEP3-PLAN.md:125` |

That last row matters: 3S-4b would be the **first** place Neelima asks for
content-level consent before sending user-authored text to an external site.
Normal Chat already sends prompts to web providers under a broader, documented
warning; this design does not change that existing surface.

## 2. Why web authoring is not just “another provider”

Local and manual authoring are data-local: the description never leaves the
machine (manual is user-mediated copy/paste). A web provider changes the
privacy contract:

1. The user's description and the fixed authoring prompt are transmitted to a
   third-party service under the user's logged-in account.
2. The provider may store the conversation, use it for training or memory,
   attach its own browsing/tools, and generate a conversation title. Neelima
   cannot delete or recall provider-side data.
3. The provider's page is a shared, single webview with its own login,
   challenge/captcha and session lifecycle.
4. Reusing the normal web-send path would create a normal request-registry
   entry, publish provider status, and potentially collide with tasks or the
   READY probe.
5. A “new chat” control exists for ChatGPT but **not** for Claude or Gemini in
   the shipped adapters, so the prompt can land in whatever provider
   conversation is currently open.

The 3S-4a isolation boundary (no workspace, tasks, history, ledger, approvals)
must remain intact. Web authoring adds a network egress, not agent capability.

## 3. Data flow and disclosure

### 3.1 Exactly what leaves the device after consent

- The fixed authoring instruction (file rules, limits, required JSON shape).
- The user's description, delimited in `<USER_REQUEST>`, up to 8 KiB.
- Ordinary web metadata: the user's provider account/session cookies, IP
  address, user agent, and whatever the provider otherwise collects on a page
  load.
- Provider-generated artefacts such as a conversation title.

### 3.2 Explicitly excluded (and tested)

- No workspace path, tree, file contents or project-context selection.
- No selected skills, skill bodies or the local skill library.
- No task history, transcript, prior prompts, task/conversation IDs.
- No Neelima settings, provider credentials, adapter paths or logs.
- No tool list, tool schema, approval state or action ledger.
- No automatic inclusion of the user's current editor selection or attachments.

The prompt is the same 3S-4a prompt, byte-for-byte. A snapshot test should
assert that the web-authoring prompt equals `authoring_prompt(description)` and
contains no workspace/profile path or tool names (the 3S-4a native test already
checks the manual form at 905 characters).

### 3.3 What the user must be told

The consent screen must state, in plain language:

- the provider name and profile URL that will receive the data;
- that the **description leaves Neelima and is sent to that external service**;
- that the provider's own privacy/retention/training terms apply, and that the
  text may appear in the provider account's conversation history;
- that provider-side features (memory, browsing, apps) may also apply;
- what is **not** sent (workspace files, task history, existing skills);
- whether a new provider chat will be started, or the prompt will use the
  currently open conversation when the adapter has no new-chat control.

No consent is persisted in 3S-4b. It is requested per authoring request; a
retry after failure is a new external transmission and asks again.

## 4. Consent architecture

### 4.1 Command contract and consent snapshot

Split the current start into prepare/acknowledge/confirm for web providers:

```text
ui_skill_author_start(description, provider_id)
    -> { request_id, status, provider, prompt, new_chat, consent_expires_in_ms }

ui_skill_author_acknowledge(request_id)   // when no new chat, or new-chat failed
ui_skill_author_confirm(request_id)
ui_skill_author_cancel(request_id)
ui_skill_author_reply(request_id, text)   // manual relay only
```

- **Rust generates every request ID.** `start` takes no ID and returns a fresh
  32-hex ID. Acknowledge/confirm/cancel/reply accept only that ID and reject
  unknown, reused, expired or already-terminal IDs. The frontend cannot choose
  the identity of a consent slot.
- For local/manual providers, `start` runs immediately as in 3S-4a (no consent
  screen) and still returns the server-issued ID used for cancel/reply.
- **Consent snapshot at `start`.** For a `web:` provider, `start` stores:
  profile ID, adapter ID and name, effective provider URL (profile override or
  adapter URL), the adapter's `allowed_domain` and `auth_domains`, a fingerprint
  (hash) of the full adapter configuration relevant to sending, whether a
  verified `new_chat` control exists, and the exact server-generated prompt. No
  provider object, mount or network request happens.
- **Confirmation compares the current configuration against that snapshot.**
  `confirm(request_id)` re-reads settings and adapters and compares every
  snapshotted field. A changed/removed profile, adapter, URL, domain/auth list
  or adapter fingerprint is refused with `provider_configuration_changed`;
  nothing is sent and the consent is invalidated (a new `start` is required).
  Consent for one provider never authorizes another.
- **Current-conversation acknowledgement is a separate, one-shot command.**
  The user must check the acknowledgement when the snapshot says there is no
  new-chat control, or when a new-chat attempt failed before submission and the
  request returned to `AwaitingConsent` with `new_chat_failed`. The UI calls
  `ui_skill_author_acknowledge(request_id)`; Rust records it on that consent
  slot only. `confirm` requires the recorded acknowledgement in those cases.
  The command is refused when a new chat is available and no failure occurred,
  is never read from settings, is never persisted, and is cleared with the slot
  on cancel, expiry or any terminal outcome. Missing acknowledgement leaves the
  request in `AwaitingConsent` with no transmission.
- **Only available providers are offered.** Availability means the settings
  profile exists, its adapter exists, the URL passes the adapter allow-list,
  and the profile is configured. Unavailable profiles are omitted or shown
  disabled with a reason, and `start` re-checks in Rust.
- This is a UI-trust boundary, not an anti-malware boundary: a compromised
  frontend could invoke acknowledge/confirm directly, exactly as it could click
  an approval button. The guarantees are: `start` alone never transmits; the
  exact prompt and provider/configuration are recorded in Rust; there is no
  reusable “send” flag.
- **3S-4a migration.** The frontend-supplied `request_id` on
  `ui_skill_author_start` is removed, not kept as a fallback. The dialog and
  3S-4a tests move to the returned ID. `ui_skill_author_acknowledge` is a new
  command registered/granted in the same permission set and covered by the
  `ui_command_acl` test.

### 4.2 Exact phase and cancellation transitions

`AuthoringPhase` gains `AwaitingConsent`. One `AuthoringSlot` entry exists from
`start` until a terminal outcome; there is no second request in any phase.

| From | Trigger | To | Network/send | Notes |
|---|---|---|---|---|
| absent | `start` with local/manual | `Preparing` | provider send starts | Same as 3S-4a; no consent step. |
| absent | `start` with available `web:` | `AwaitingConsent` | **none** — no provider object, mount or request | Stores the configuration snapshot, prompt and 300 s deadline. |
| absent | `start` with unavailable/stale provider | absent | none | Refused before any state is stored. |
| `AwaitingConsent` | `acknowledge(current)` when required | unchanged (flag set) | none | One-shot, bound to this slot; refused when a new chat exists and no failure occurred. |
| `AwaitingConsent` | `confirm(current)` without the required acknowledgement | unchanged | none | Refused; the user must acknowledge current-conversation use. |
| `AwaitingConsent` | `confirm(current)`, snapshot still matches | `Preparing` | build provider, mount, send | Re-reads settings/adapters and rejects any snapshot difference. |
| `Preparing` | new-chat attempt fails before submission | back to `AwaitingConsent` with `new_chat_failed` | none — prompt not sent | Provider page hidden, busy ownership released, fresh 300 s consent window and a new 600 s deadline on the next confirm; user must acknowledge current conversation before it. |
| `AwaitingConsent` | configuration changed | terminal `invalidated`, slot cleared | none | No transmission; a new `start`/consent is required. |
| `AwaitingConsent` | 300 s consent TTL elapsed | terminal `expired`, slot cleared | none | Timer or lazy check; never transmits. |
| `AwaitingConsent` | mode leaves Coding | terminal `invalidated`, slot cleared | none | Consent is Coding-only. |
| `AwaitingConsent` | `cancel` or dialog close | terminal `cancelled`, slot cleared | none | Nothing was transmitted. |
| `Preparing` | send accepted | `AwaitingReply` | prompt transmitted | Login-required/challenge becomes a terminal `login_required` error; nothing sent. |
| `Preparing` | `cancel` before submission | terminal `cancelled` | best effort | If submission may have happened, report unknown outcome, never resend. |
| `AwaitingReply` | reply + valid parse | terminal `done`, slot cleared | — | Draft is returned to the dialog only. |
| `AwaitingReply` | reply + parse/tool refusal | terminal `error`, slot cleared | — | No files; retry needs a new request and new consent. |
| `AwaitingReply` | `cancel` | terminal `cancelled`, slot cleared | best effort `cancel_response` | Late reply is rejected by request ID; provider may still finish generating. |
| `AwaitingReply` | 600 s deadline (from confirm) | terminal `error` | — | “Outcome unknown, check the provider page”; no automatic resend. |
| any | provider error / unconfirmed submission | terminal `error` | — | No partial files; retry is a fresh consent. |
| any | unknown, reused, expired or terminal request ID | unchanged/refused | none | IDs are server-issued and single-use. |

`AuthoringSlot` stores the configuration snapshot and server-generated prompt at
`start`. At `confirm` it takes the full settings snapshot and constructs the
provider only after every snapshotted field matches. A pending consent holds
the single authoring slot, so task start and continuation are refused until the
user confirms, cancels or the consent expires.

**Consent expiry.** A consent is valid for **300 s** from `start`, visible as a
countdown. Expiry is checked lazily by every authoring command and by task
start/continue (which first clear a stale consent and then proceed), and by one
server-side timer that emits `skill-authoring/expired`. Expiry clears only the
slot — no provider, webview or network resource exists yet — and is idempotent.
A lost frontend, crashed dialog or missed cancel command therefore cannot block
future authoring or task starts beyond the TTL.

A stranded `AwaitingConsent` is the only state that can outlive the dialog;
`Preparing`/`AwaitingReply` are cancelled or timed out per the table. Nothing is
persisted across an app restart.

### 4.3 Backend mode authority (prerequisite)

Coding-only is a backend rule, not a UI rule. Today Rust has **no current-mode
state**: `ui_mode_set_last` persists a presentation preference and its own
documentation says it “neither authorizes nor changes any coding
command/session”; `settings.last_mode` can be stale (for example when the save
failed) and must not be used as authorization. The frontend `modeSession` is
UI-only.

3S-4b therefore needs a minimal Rust-owned `SessionMode` (`None`, `Coding`,
`Study`) as a prerequisite. `SessionMode` **initializes to `None` on every
startup** and only changes through the actual mode-transition path. The
persisted `last_mode` preference must never establish an active Coding session;
startup does not read it into `SessionMode`. A narrow `ui_mode_session_set(mode)`
command, called from the same UI action that enters Coding/Study or returns to
selection, updates managed state only; it persists nothing and does not replace
`ui_mode_set_last`. The state is read **only** by the authoring commands in
this checkpoint, and does not authorize any other coding command or change
`ui_mode_set_last`'s presentation-only contract.

- `start` and `confirm` require `SessionMode::Coding`; `Study`, `None` and
  unknown states are refused with `skill_authoring_requires_coding_mode`.
- Entering Study or mode selection while `AwaitingConsent` invalidates the
  pending consent without transmitting anything.
- An already-transmitted `Preparing`/`AwaitingReply` request is not cancelled by
  a later mode change, but no new authoring request can start until Coding is
  active again.
- Direct command invocation is tested for Coding, Study and None. Like every
  Tauri command, this remains a UI-trust boundary; the point is that the check
  lives in Rust rather than only in the dialog.
- `SessionMode` is a runtime coordination signal, not proof of user intent or
  an unforgeable capability. The frontend can invoke `ui_mode_session_set`
  directly. Future authorization checks must not treat this state alone as
  evidence that the user genuinely entered a mode.

### 4.4 Login is never automatic

- Consent comes first; no provider page is loaded merely to ask for consent.
- After confirm, if the provider reports logged out/challenge, the command
  emits `login_required` (provider, URL) and sends nothing. The dialog offers
  **Sign in to <provider>**, which calls the existing `ui_providers_login`
  (the user explicitly reveals the provider pane) and returns.
- Signing in is followed by a fresh authoring request and consent; 3S-4b does
  not silently resume a previously prepared prompt after login.
- Captcha/SSO/challenge is shown as an actionable provider error. No credential
  capture, automation or bypass.

## 5. Web send lifecycle

Reuse the adapter runtime for injection and capture, but add a dedicated
`WebProvider::new_authoring` mode (analogous to the silent local/manual
authoring constructors):

- **No normal request-registry entries.** Authoring must not appear in
  `ui_request_log`, provider request status, Chat streaming, or task history.
  The silent mode suppresses global request events while keeping the internal
  correlation ID, stream state and reply capture. The existing `evt` payloads
  are the dedicated `skill-authoring` events only.
- **Dedicated identity.** Use the authoring request ID as both the provider
  send identity and conversation ID; do not reuse a task ID.
- **Busy ownership.** The authoring run claims `WebviewState.task_active` (the
  existing “webview is in use” flag) for its whole lifetime and releases it on
  every exit path. This keeps the page alive, blocks `ui_providers_close`, and
  feeds idle-cleanup correctly.
- **Shared-provider exclusion.** A task cannot start (existing 3S-4a guard).
  The READY probe must also refuse while authoring owns the webview; today it
  checks only the agent task and its own probe flag, so implementation needs an
  explicit authoring check (or a shared “webview busy” guard) there. Profile
  clear/close commands must refuse while authoring is active.
- **Same settings snapshot.** Provider/adapter/profile resolution and URL
  validation are identical to `build_provider`; no new URL policy.
- **New-chat policy.** If the adapter has a `new_chat` selector, attempt a new
  provider chat and disclose that. If it does not (Claude, Gemini, Demo), the
  consent screen must state that the prompt will be sent in the currently open
  conversation and require the one-shot
  `ui_skill_author_acknowledge(request_id)` action defined in §4.1 (checkbox off
  by default). `confirm` refuses without that recorded acknowledgement. If the
  new-chat attempt fails or cannot be verified before submission, do **not**
  silently fall back: hide the provider page, release busy ownership, return the
  request to `AwaitingConsent` with `new_chat_failed`, and make the UI show the
  current-conversation warning again. A new confirm then requires the
  acknowledgement and sends into the current conversation; a prompt that was
  never submitted is not retried automatically.
- **One 600 s deadline starting at confirm.** The clock starts when
  `confirm(request_id)` is accepted for a web provider, before provider
  construction or mount. It covers mounting, login/composer checks, submission
  and reply capture. The slot stores a single absolute deadline; every wait uses
  the remaining time, and the adapter's own response timeout is overridden to
  that deadline for this operation so no second timer can preempt or extend it.
  A login-required/challenge outcome before submission is terminal and sends
  nothing. On expiry the UI says the prompt may already be with the provider and
  offers no automatic resend. The dialog shows elapsed/remaining time.
- **Unconfirmed submission.** `webprov` already distinguishes “submission
  unconfirmed” from a confirmed prompt with no reply. Authoring must surface
  that honestly and **never resend**: the user checks the provider page, then
  starts a new (consented) request.
- **Cancellation.** Before confirm: nothing sent. While waiting: send
  `cancel_response`, discard any late reply, hide the provider page, leave the
  provider-side conversation as-is. A provider may keep generating after
  Neelima stops waiting; disclose that.
- **Provider error / malformed reply / tool reply.** Leave no files, keep the
  dialog usable, and require a new consent for a retry.

## 6. Output contract, draft and save (unchanged)

- Same 128 KiB raw reply limit before parsing.
- Same strict JSON `files` map, duplicate-key/path rejection, `SKILL.md` and
  non-empty `name:` requirement.
- Same tool refusal: a whole-reply fenced `tool` block or tool-shaped top-level
  object is refused; documentation discussing tools remains valid.
- Same `validate_local_bundle` on the complete reviewed map.
- Memory-only draft; explicit **Create skill** through the existing
  `ui_skill_local_create`; no generation-time write; no second writer.
- Web authoring adds no new file-write path.

## 7. Failure matrix

| Situation | What was sent | User-visible result | Retry |
|---|---|---|---|
| Cancel before confirm | Nothing | Dialog closes, no request | New request |
| Provider logged out/challenge | Nothing (page load only) | `Sign in to …` action, no draft | Sign in, then new consent |
| Mount/URL/profile failure | Nothing | Provider error, no draft | New request |
| Send fails before submission confirmed | Possibly nothing | Error; if unconfirmed, “check the provider page” | New consented request |
| Reply timeout | Prompt was sent | “Outcome unknown — check the provider page”, no draft | New consented request |
| Cancelled while waiting | Prompt was sent | Cancelled; late reply discarded | New consented request |
| Tool-shaped reply | Prompt was sent; reply refused | Refusal, no files | New consented request |
| Malformed/oversized reply | Prompt was sent; reply refused | Contract error, no files | New consented request |
| Valid draft | Prompt was sent; draft in memory | Review/edit; nothing saved | Explicit Create |
| Create fails | — | Library unchanged, dialog open | Retry Create |
| Provider removed mid-request | Already snapshotted | In-flight continues; next request revalidates settings | — |

## 8. UI

Settings → Skills → **Draft with AI** gains a grouped provider picker:

- **On this device:** Ollama, LM Studio, Manual relay (existing behaviour).
- **External websites:** each configured `web:` profile, labelled
  `Sends your description to <name>`.

Selecting an external provider and pressing Generate opens the consent step
instead of the progress step:

1. Provider profile name and URL (the exact consent target).
2. The exact outbound prompt, read-only, scrollable, with **Copy prompt**.
3. “What leaves this device” / “What stays here” lists.
4. Provider retention/training/history warning, provider-side-features note,
   and a clear statement that **cancelling after sending stops Neelima from
   waiting but cannot retract data already transmitted**.
5. New-chat statement; if no new-chat control, the current-conversation
   acknowledgement checkbox (off by default).
6. **Cancel** / **Send to <provider>**.

Only providers that pass Rust availability checks appear in the external group;
unavailable profiles are absent or disabled with the reason. After confirm, the
progress step shows elapsed/remaining time against the 600 s bound. The review,
edit and explicit-create steps are otherwise unchanged. Errors are shown
verbatim and identify the provider where relevant. There is no automatic
fallback to a local provider and no persistent “don't ask again” in this
checkpoint.

## 9. Security and privacy invariants

| Invariant | Enforcement |
|---|---|
| No transmission before consent | `start(web)` only reserves an `AwaitingConsent` slot; no provider object, mount or network. Only `confirm(request_id)` sends. |
| Consent is provider-bound | `start` snapshots profile, adapter, URL, domains, adapter fingerprint and new-chat capability; `confirm` re-reads and refuses any difference. |
| IDs are server-issued | `start` returns the only ID accepted by acknowledge/confirm/cancel/reply; unknown, reused, expired and terminal IDs are refused. |
| Acknowledgement is one-shot | A separate command records it on one consent slot only; required when no new chat exists or a new-chat attempt failed; cleared with the slot and never persisted. |
| Coding-only is backend-enforced | Rust `SessionMode` must be `Coding` at both `start` and `confirm`; `Study`/`None` are refused. |
| Pending consent expires | 300 s TTL checked lazily and by one timer; expiry clears the slot and emits `expired` without transmitting. |
| Timeout has one boundary | One 600 s deadline starts at `confirm` and covers mount, login check, submission and reply capture; the adapter timer cannot preempt or extend it. |
| Consent shows the real prompt | Prompt is generated and stored in Rust; the UI receives exactly that string; confirm accepts no replacement. |
| Cancellation is not deletion | The UI states before send and on cancel that stopping Neelima cannot retract data already sent; Neelima never claims the provider deleted it. |
| No conversation contamination | Without a verified new chat or the explicit current-conversation acknowledgement, nothing is sent. |
| No workspace/task/skill data | The authoring prompt builder is unchanged; tests assert no workspace/profile paths, no tool names, no skill/context/history fields. |
| No normal request log | Silent authoring web provider suppresses request-registry events; `ui_request_log` count must not change. |
| No agent capability | No `AgentInput`, tools, approvals, ledger, checkpoint or history; the same 3S-4a module boundaries. |
| No resend on unknown outcome | Web provider's unconfirmed/wait timeout path is surfaced; no automatic retry. |
| Login is user-driven | Only `ui_providers_login` reveals the provider page; authoring never types credentials or bypasses challenge. |
| One owner of the webview | Authoring claims the existing busy flag; task start/continue, READY probe, provider close/clear refuse while it is active. |
| No new write path | The only save remains `ui_skill_local_create` with full revalidation. |
| No new dependencies or network policy | Reuse the existing adapter/webview/allow-list machinery; no direct HTTP client, API key or extra destination. |

Threat notes: the provider can still use its own browsing/memory/apps on the
text it receives. That is outside Neelima's control and must be disclosed. The
adapter injection remains confined to the allowed domain and auth domains
already enforced by `mount`.

## 10. Testing strategy

### Rust unit/integration

- `start(web)` performs no provider construction/mount/send; `confirm` is
  required and accepts only the server-issued current request ID. The frontend
  cannot supply a request ID.
- Acknowledge/confirm/cancel/reply refuse unknown, reused, expired and
  already-terminal IDs.
- Confirmation compares the current profile, adapter, URL, domain/auth list and
  adapter fingerprint against the `start` snapshot; each changed field is
  refused without a send and invalidates the consent.
- Acknowledgement is accepted only when the snapshot has no new chat or a
  new-chat attempt failed, is required by confirm, is bound to one request and
  is cleared with the slot.
- A failed new-chat attempt returns to `AwaitingConsent` with `new_chat_failed`,
  sends nothing, releases the webview, and the next confirm sends only after a
  fresh acknowledgement.
- `start` and `confirm` refuse when Rust `SessionMode` is Study or None;
  entering Study invalidates a pending consent.
- `SessionMode` initializes to `None` at startup even when the persisted
  `last_mode` preference reads `coding`; authoring is refused until the user
  actually enters Coding through the mode-transition path.
- A 300 s consent TTL expires lazily and by timer, emits `expired`, never
  transmits, and no longer blocks task start/continuation.
- The 600 s web deadline starts at confirm; simulated mount time consumes it
  and the adapter timeout cannot fire earlier or extend it.
- `provider_allowed` keeps rejecting `web:` outside the consent flow.
- Silent web provider creates no request-registry entry and emits only
  `skill-authoring` events.
- Busy ownership: task start/continue, READY probe, provider close/clear refuse
  while authoring is active; all are released on success, error, cancel and
  timeout.
- Login-required/challenge maps to `login_required` with no prompt sent.
- New-chat-required vs current-conversation acknowledgement is enforced.
- Timeout/cancel/unconfirmed paths produce no draft and no files.
- Prompt snapshot equals the 3S-4a prompt and contains no workspace, profile,
  tool, skill or history data.
- `ui_command_acl` covers the new `ui_skill_author_acknowledge` and
  `ui_mode_session_set` grants and the changed start signature; no
  client-supplied request ID remains accepted.

### Deterministic web fixture (no external network)

The bundled Demo adapter currently replies with a tool block or `DONE:`, so it
can prove tool refusal and cancellation but not a valid draft. A deterministic
`app://` fixture that can return a valid JSON draft is approved (decision 9).
Recommended placement: extend the bundled Demo page with an authoring branch
(recognising the authoring prompt and returning a fixed valid draft), or add a
test-only bundled adapter page; either is acceptable provided the fixture is not
offered as a normal external provider choice. This lets native acceptance
exercise mount → consent → send → capture → parse → review → explicit create
with **zero external traffic**. The fixture proves the application workflow
only; it is not evidence that a real external-provider transmission works.

### UI (jsdom)

- External provider selection shows consent, not progress.
- Generate never calls confirm automatically; Cancel/close sends nothing.
- The displayed prompt equals the returned Rust prompt; provider and warnings
  are visible.
- Confirm is called exactly once; failure leaves the dialog and draft state
  correct.
- Login-required shows the sign-in action without retry loops.
- Web choices are absent from local-only flows and no fallback occurs.

### Native acceptance

Isolated identifier, guard-verified build, disposable profile/library/workspace
and a `web:` profile pointing at the `app://` fixture:

1. Consent screen names the provider and shows the exact prompt.
2. Cancel before confirm produces no provider request and no library change.
3. Confirm produces a memory-only draft, review/edit works, library still empty.
4. Explicit Create writes exactly one validated local skill.
5. A tool-shaped fixture reply is refused with no create.
6. Cancel/timeout leaves no files.
7. Workspace/Git/task history/request log unchanged; shipping profile untouched.
8. Normal Chat web-provider behavior is unchanged (regression smoke).

A live external-provider pass (real ChatGPT/Claude/Gemini account) is **not**
part of automated acceptance. If desired, it should be a separate,
user-authorized manual check with a disposable description, documented as
sending real data to the provider; it must not be mocked into a “pass”.

## 11. Implementation phases

| Phase | Content | Dependency |
|---|---|---|
| 3S-4b-0 | Minimal Rust `SessionMode` authority (`None`/`Coding`/`Study`) set by the mode-entry path, read only by authoring, with direct-invocation tests. | 3R-4B |
| 3S-4b-1 | Server-issued request IDs; consent snapshot at `start` and comparison at `confirm`; one-shot acknowledge command; 300 s consent expiry; `start`/`confirm` split; server-generated prompt reuse. Implemented 2026-11-19; `confirm` is authorization-only (decision 1A) and returns `transmitted:false`. The post-review mode/consent race was fixed 2026-11-20 by placing the Coding check + consent reservation and the mode transition + invalidation in one shared critical section. Post-acceptance hardening on 2026-11-20 placed the Coding check, settings/adapter validation, deadline check and consent consumption in one ordered critical section (`mode -> settings -> adapters -> slot`) and moved deadline enforcement into the slot operation. **Accepted and closed 2026-11-20.** | 3S-4a, 3S-4b-0 |
| 3S-4b-2 | Silent `WebProvider::new_authoring`; request-registry suppression; busy ownership and probe/close guards; login/error mapping; one 600 s deadline from confirm; unknown-outcome handling. Must revalidate the exact provider configuration, prompt, mode and request identity immediately before the first possible submission; 3S-4b-1's confirmation receipt is not a reusable token. **Implemented, audited, corrected and accepted 2026-11-20** (see implementation note below). Ownership is an explicit execution lease rather than a bare busy flag, and the mode/identity decision is taken inside `send_inner` immediately before the page submit RPC. Observations recorded in §11. | 3S-4b-1 |
| 3S-4b-3 | Consent UI, external provider group, prompt preview, sign-in handoff, new-chat/current-conversation acknowledgement. | 3S-4b-2 |
| 3S-4b-4 | Deterministic `app://` fixture; Rust/UI tests; native isolated acceptance. | 3S-4b-3 |
| 3S-4b-5 | Documentation, optional user-authorized external check, limitations. | 3S-4b-4 |

No phase may modify normal web task execution except shared busy/guard checks
and the silent authoring constructor.

**3S-4b-2 transmission invariant.** The confirmation performed in 3S-4b-1 is
an authorization receipt, not a capability and not a reusable token. Immediately
before the first possible submission, 3S-4b-2 must revalidate the selected
profile, adapter, effective URL, allowed and authentication domains, adapter
selectors and relevant configuration, the exact approved prompt, the current
session mode, the request identity and the consent/authorization lifecycle
state. Any change must refuse transmission; the phase must never silently
substitute a different provider or prompt. The earlier confirmation snapshot
alone is insufficient.

### 3S-4b-2 implementation note (2026-11-20)

**Entry.** `ui_skill_author_confirm` performs the 3S-4b-1 atomic authorization
(mode → settings → adapters → slot) and, on `Approved`, hands the slot to the
execution phase (`Preparing`) instead of emptying it. A second `confirm` now
sees `Preparing` and is refused; cancel and the task/authoring single-flight
exclusion keep working for the authorized run. The provider is built with
`WebProvider::new_authoring` from the approved snapshot and the adapter captured
inside the same critical section, with `adapter.url` set to the snapshot's
effective URL. Nothing else can choose the profile, adapter, URL or prompt.

**Gate.** `gate_web_execution` revalidates Coding mode, the whole consent
snapshot (`validate_consent`: profile, adapter, effective URL, allowed and auth
domains, adapter fingerprint/selectors, new-chat capability) and the
acknowledgement. It runs once before any page interaction and again immediately
before `provider.send`; either gate can end the request without a submission.

**New chat and acknowledgement.** `WebProvider::start_new_chat` mounts the
approved page, checks login, and calls the adapter's `new_chat` RPC, reporting
whether a real control was clicked. A declared control that is absent returns
the slot to `AwaitingConsent` with `new_chat_failed`, a fresh 300 s window and a
cleared acknowledgement (`consent_required` event, timer re-armed, nothing
sent). The user must acknowledge current-conversation use; a later `confirm`
then skips the new-chat attempt and submits. Adapters that declare no new-chat
control always require the acknowledgement.

**Lifecycle events.** `authorized`, `preparing`, `submitting`,
`submitted {confirmed}`, `consent_required {reason:new_chat_failed}`,
`login_required`, `invalidated {reason}`, `done`, `error`, `timed_out`, and the
command-level `cancelled`/`expired`. One 600 s `EXECUTION_TIMEOUT` starts at
confirmation and covers setup, login wait, submission and the reply wait. An
unconfirmed submission and a timeout are reported as unknown outcomes and are
never resent.

**Isolation.** The silent provider creates no normal request-registry, task,
checkpoint, approval or ledger entry; `emit_state` is a no-op and the read-only
backstop does not emit a registry transition. Page-level generic notifications
(`provider-waiting` suppressed; login/partial/completed events may still be
emitted by the pre-existing page push handlers) are not entries and remain for
3S-4b-3 to consume or filter.

**Busy ownership.** The run claims an explicit execution lease
(`WebviewState::authoring_lease`, keyed by the server-issued request ID) and
`task_active` for its duration. Terminal cleanup goes through
`webprov::release_webview`, which performs the whole shared cleanup — clearing
`task_active`, aborting the page-side reply watch and hiding the pane — **only
while that request still holds the lease**. `ui_skill_author_cancel` revokes the
lease synchronously, so a runner still blocked in a page RPC can neither submit
nor clean up a newer request's window.

**Limitations recorded.** Cancellation is best-effort: once the page-side send
RPC has started, the prompt may have reached the provider and cannot be
retracted; the phase never retries. Login handoff, prompt preview and the
consent UI remain 3S-4b-3. Normal Chat web execution is unchanged
(`silent:false`).

### 3S-4b-2 post-audit corrections (2026-11-20)

The independent source audit produced two Medium findings, both corrected
without changing the phase's architecture.

**1. Request-owned webview cleanup.** Cleanup used to be unconditional, so a
runner that had been cancelled could clear a newer request's `task_active`,
abort its reply watch and hide its pane. `ExecutionLease` now records which
execution owns the shared provider webview. `claim_webview` takes it (a newer
request displaces the old owner), `release_webview` runs the complete cleanup
inside the lease critical section and only for the current owner, and cancel
revokes it immediately. A stale runner therefore finds itself without the lease
and performs no shared cleanup.

**2. Submission-start linearization point.** The second gate ran before
`provider.send`, but `send_inner` then performed readiness checks, login waits,
composer checks and a reply baseline capture before the page click, so a mode
transition during that window did not stop the submission. The provider now
carries a `SubmitGuard` whose decision — `skill_author::begin_submission` — is
taken inside `send_inner` immediately before the `send_message` RPC, under the
session-mode lock, with the lease and the slot checked in the documented order
(mode → lease → slot). `begin_submission` requires Coding mode, the same
request still owning the window and the slot phase `Preparing`, then moves the
request to the new `Submitting` phase exactly once.

Semantics from that point:

| Ordering | Result |
|---|---|
| Mode leaves Coding before submission-start | `begin_submission` refuses; no page submission; the run ends `invalidated {reason: mode_changed}` |
| Cancel before submission-start | The slot is gone and the lease revoked; the guard refuses |
| A newer request owns the window | The guard refuses (`submission_refused`) |
| Submission-start commits first | The prompt may reach the provider. A later cancel or mode change is best-effort: `cancelled` carries `committed: true` and must not be read as proof that nothing was sent |

A duplicate submission-start cannot produce a second send: `begin_submission`
accepts only `Preparing`, so a second call is refused after the first commits.
The residual window is the page-side chain after the `send_message` eval, which
is the committed case above and is reported honestly rather than narrowed
further.

**Event leakage assessment (documented, not refactored).** These notifications
reach the normal `evt` bus during a silent authoring run because they predate
the phase: `provider-login-required` and `provider-login-unverified` (adapter
name + reason), `provider-bridge-unreachable` (adapter name + message),
`provider-page-ready` (no payload), `provider-unmounted` (no payload) and
`assistant-captured` (`at_ms`, reply length only). None carries the prompt, the
draft, file content, credentials or provider storage, so nothing
authoring-specific leaks. They can still drive normal Chat provider surfaces
(login card, unreachable banner) while an authoring run is in flight. The
recommended 3S-4b-3 change is to route the silent provider's generic
notifications through the authoring event stream (or suppress the login/bridge
ones and map them onto `login_required`), rather than refactor the shared
event system now. Login handoff must keep working while doing so.

**Contract correction.** `ui_skill_author_confirm` returns
`{request_id, status: "started", provider, prompt}`; the obsolete 3S-4b-1
receipt (`status: "authorized"`, `transmitted: false`) is gone from both the
command and `AuthoringConfirmResult`, and a UI source-contract test plus an ACL
assertion now fail if the two drift apart again.

**Verification added.** Thirteen new tests (eight in `consent_tests`, four in
`webprov::tests`, one UI source-contract test) plus extended ACL source-shape
assertions: webview ownership (stale runner, old timeout, current owner,
displacement), submission-start (commit-once, Study refusal, cancel
before/after, superseded request, lease requirement), and the page-boundary
shape (a refused decision never evaluates the submit call). The remaining
evidence gap is unchanged and explicit: no test drives a real page, so the
guard's placement is proven by unit and source-ordering tests, not by an
external transmission attempt.

### 3S-4b-2 formal acceptance (2026-11-20)

3S-4b-2 — Authorized Web-Provider Execution — is **accepted and closed** on the
implementation report, the independent source audit, the post-audit corrections
and the follow-up read-only verification. Accepted scope: the one-shot
server-issued authorization handoff into `Preparing`; the silent
`WebProvider::new_authoring` bound to the approved snapshot; the two
configuration/mode gates; the new-chat attempt with `consent_required`
re-entry; the execution lease gating all shared-webview cleanup and the
submission-start decision; the single 600 s deadline; and the honest
unknown-outcome reporting with no retry. The reviewer confirmed that the two
Medium findings are closed and explicitly declined to reopen the execution
architecture for the remaining observations.

Observations accepted with the phase (none blocks the consent UI):

| # | Observation | Disposition |
|---|---|---|
| A | Two unconditional `hide_if_any` calls remained in `run_web` (the cancelled-before-execution return and the redundant call after a new-chat re-entry release). Hide-only; could neither clear `task_active` nor abort a reply watch. | **Applied 2026-11-20** in the micro-cleanup follow-up: both removed; `run_web` now hides only through `release_webview`. |
| B | A cancel landing inside `start_new_chat` did not abort that attempt; only the following ownership check stopped the run. Nothing was submitted and cleanup stayed ownership-safe. | **Applied 2026-11-20**: `may_attempt_new_chat` re-checks the slot and the webview lease immediately before the attempt and returns without mounting when either was lost. |
| C | Generic provider notifications (`provider-login-*`, `provider-bridge-unreachable`, `provider-page-ready`, `provider-unmounted`, `assistant-captured`) still reach the normal event bus during silent authoring; payloads carry no prompt, draft or credentials. | **Applied 2026-11-21** in 3S-4b-3: every generic notice emitted while a silent authoring page owns the provider window now carries `silent: true`, and the Chat surface drops those frames (`ui/src/authoring.ts`, `App.tsx`). |
| D | No test drives a real page; the submission boundary is proven by unit control-flow tests and source ordering. | 3S-4b-4 fixture plus native acceptance. |
| E | `start_new_chat` cannot distinguish a missing control from an ambiguous click. | 3S-4b-3 must present the fallback conservatively and never assume the conversation is unchanged. |

3S-4b-3 acceptance criteria, recorded here so the UI phase is written against
the execution contract rather than around it: provider selection limited to
available profiles; exact server-generated prompt preview and explicit consent;
user-driven login handoff and return; new-chat failure with current-conversation
acknowledgement; `cancelled {committed:true}` presented as possibly transmitted,
not as a clean cancel; `submitted {confirmed:false}` presented as an unknown
outcome, not success; `timed_out`, `consent_required`, `expired` and
`invalidated` as distinct states; and suppression or re-routing of the generic
provider notifications listed in observation C.

3S-4b-3 awaits its own authorization brief. Nothing in this acceptance step
changed source, tests, settings, permissions or dependencies.

### 3S-4b-3 implementation record (2026-11-21)

3S-4b-3 — Consent and Provider UI — is **implemented and awaiting review**. It
is built against the accepted execution contract; no execution, authorization
or consent semantic was changed.

Scope delivered:

| Area | Implementation |
|---|---|
| Provider selection | `SkillAuthorDialog` lists local/manual providers always, and configured web profiles only while Rust reports Coding. Availability is computed by the same rule the backend applies (profile + adapter + HTTPS URL inside the adapter's allowed domain) in `webProviderOptions`; unavailable profiles are explained, never offered. |
| Mode authority | The dialog reads the mode the backend accepted (`store.sessionMode`, written only after `ui_mode_session_set` resolves). Nothing is inferred from the persisted `last_mode`. |
| Exact prompt | The `awaiting_consent` response's `prompt` is rendered read-only and is the only text the dialog can send; the frontend never builds or edits it. |
| Explicit consent | `Approve and send` is the only path to `ui_skill_author_confirm`; a current-conversation acknowledgement (`ui_skill_author_acknowledge`, one checkbox) is mandatory when `requires_acknowledgement` is set. |
| Login handoff | `login_required` terms the request and offers `Open provider sign-in` for the consented profile id; sign-in is user-triggered and the dialog never resumes a finished request automatically. |
| New-chat fallback | `consent_required { reason: new_chat_failed }` returns to the consent panel with the acknowledgement reset and the same request id/prompt; approval is disabled until the user opts into the current conversation. |
| Request correlation | Frames are applied only to the current, unsettled request (`authoringEventDisposition`); unknown-owner frames are buffered and replayed once after the start response, late frames for a settled request are ignored. |
| Duplicate protection | `confirming`/`cancelling` guards plus backend one-shot consent; a second approve click cannot issue a second confirm. |
| Outcome honesty | `describeAuthoringOutcome` is the single wording source: `cancelled {committed:true}` reads as possibly transmitted, `submitted {confirmed:false}` as unconfirmed (not success), `timed_out` as unknown and not resent, `expired`/`invalidated` as nothing sent, `error` after a send as possibly received. |
| Closing while running | Closing or `Cancel request` during execution asks for confirmation, states that a prompt already sent cannot be retracted, then calls `ui_skill_author_cancel`. |
| Notification isolation | `webprov::provider_notice` marks generic notices with `silent`; the six audited kinds plus `provider-mounted` are dropped by the Chat event handler when `silent: true`. The authoring dialog subscribes to the same `evt` bus directly, so login/bridge information still reaches the request that produced it. Review then found two unlisted page-push paths that still reported to Chat during authoring: `on_assistant_partial` emitted `assistant-partial` **with the reply text** plus a `REQUEST_STREAMING` registry transition, and `on_assistant_message` emitted `assistant-stream-complete`, a `REQUEST_COMPLETED` transition and `provider-login-state`. Both now keep their state updates (`stream`, `last_message`, `message_notify`, login posture) but gate every bus/registry emission on `!authoring_page_active(&st)`, so the authoring waiter still receives the reply while the text never enters the Chat surfaces. `on_login_state` now suppresses its `provider-login-state` emission while the authoring lease is held, keeping the state write and `login_changed.notify_waiters()` so the authoring login wait still wakes; `provider-waiting` was already gated by the provider's `silent` flag; `provider-page-ready`/`provider-mounted`/`provider-unmounted` carry `silent`; the `*-rejected` diagnostics are metadata-only and were left alone. |

Backend changes are limited to the `silent` flag on those generic notices (a
payload addition; no branch, lock, authorization or lifecycle logic changed).
No settings, permission, capability or dependency change was needed.

Runtime validation trace for the primary button (reviewed because the earlier
contract separates authorization from transmission): `Approve and send` calls
only `ui_skill_author_confirm`; that command consumes the one-shot consent
under the mode → settings → adapters → slot locks, hands the slot to
`Preparing`, builds the silent provider from the approved snapshot and spawns
`run_web`, then returns `status: "started"`. The dialog never treats that
response as a send: it shows a neutral "Starting the approved request" state,
and only the backend's `submitting` / `submitted{confirmed}` / terminal frames
change it. Transmission itself happens asynchronously inside
`run_web` → `provider.send` → `send_inner`, after the two configuration gates
and at the single `commit_submission` point immediately before the page submit
RPC (`webprov.rs:904`). `started` therefore means "authorized and spawned",
never "provider received the prompt".

Tests added: `ui/tests/authoring-web.test.js` (policy, provider availability,
frame correlation, silent-notice classification, outcome wording) and
`ui/tests/skill-author-web-jsdom.test.js` (mode gating, exact prompt, mandatory
acknowledgement, re-entry after new-chat failure, expiry, committed
cancellation, unconfirmed submission, login handoff, duplicate approval,
close-while-running, parent-surface unmount releasing the request, and a frame arriving during confirm not being overwritten by the command response). Both
are in `npm run test:ui`. Rust: `webprov::tests` 52/52, including a new
source-shape assertion that both page-push handlers gate their Chat reporting on
the authoring lease.

Remaining limitations: no test drives a real page, so the dialog is exercised
against mocked commands and emitted frames rather than a live provider (3S-4b-4);
an ambiguous `start_new_chat` is handled only by requiring fresh acknowledgement;
the consent panel states the 5-minute window but does not tick a live countdown
(the backend owns expiry and its `expired` frame is authoritative); and a
terminal frame that arrives after the parent Settings surface has closed is
handled by the backend slot, not by this dialog.

## 12. Decisions recorded (2026-11-19)

The reviewer settled all ten defaults. These are binding for 3S-4b.

| # | Decision | Recorded resolution |
|---|---|---|
| 1 | Consent lifetime | Per request; never persisted. Any retry after an external send asks again. |
| 2 | Prompt disclosure | Show the exact prompt and the description before sending. |
| 3 | Provider conversation | Prefer a new chat; require explicit acknowledgement when only the current conversation is available. |
| 4 | Login | User-initiated only; never automate login, credentials or challenge handling. |
| 5 | Retry | Never automatically resend after a timeout or uncertain submission. |
| 6 | Provider availability | Offer only providers that are actually available (profile + adapter + URL validation); no dead choices. |
| 7 | Application mode | **Coding mode only** initially. Skills remain shared for later Study work. |
| 8 | Timeout | Keep 600 s initially, and make it visible in the dialog. No stacked timers. |
| 9 | Demo fixture | Add a deterministic valid-draft `app://` fixture for isolated native acceptance. It proves the application workflow only; it is not external-provider evidence. |
| 10 | External verification | Separate, explicitly authorized live test. It cannot be replaced by the fixture or a mock. |

Three requirements are stricter than the default text elsewhere in this
document and must be treated as acceptance criteria:

1. **Consent identifies exactly one provider.** The prompt/profile seen by the
   user is stored in Rust; `confirm` cannot target a different provider, and a
   changed profile invalidates the pending consent.
2. **Cancellation after transmission is best-effort, not retraction.** Both the
   consent screen and the cancel/error copy must say that data already sent may
   remain with the provider.
3. **No conversation contamination.** If a separate conversation cannot be
   guaranteed, the user must explicitly acknowledge current-conversation use;
   absent that acknowledgement, refuse.

### Review corrections incorporated (2026-11-19)

1. **Configuration is bound at preparation.** `start` snapshots profile,
   adapter, URL, domains, adapter fingerprint and new-chat capability; `confirm`
   compares current settings/adapters and refuses any difference (§4.1, §4.2).
2. **Acknowledgement has a real command path.**
   `ui_skill_author_acknowledge(request_id)` records a one-shot, slot-bound
   acknowledgement, required when no new chat exists or a new-chat attempt
   failed; no settings flag or default-true path (§4.1, §5, §9).
3. **Coding-only is backend-enforced.** A minimal Rust `SessionMode` is a
   prerequisite; it starts as `None` and is never seeded from the persisted
   `last_mode`, `start` and `confirm` refuse Study/None, and entering Study
   invalidates a pending consent (§4.3, §10, §11).
4. **Pending consent expires.** 300 s server-side TTL with lazy checks and a
   timer; expiry clears the slot, emits `expired`, transmits nothing and stops
   blocking tasks; no persistence across restart (§4.2, §9).
5. **Request IDs are server-generated.** `start` returns a fresh 32-hex ID;
   acknowledge/confirm/cancel/reply accept only it and reject stale/reused/
   terminal IDs (§4.1, §9).
6. **The 600 s boundary is exact.** One deadline starts when `confirm` is
   accepted, before mount; it covers mount, login/composer checks, submission
   and reply capture, with the adapter timeout overridden and no stacked timer
   (§5, §9).

Remaining presentation details, with proposed defaults (not blockers):

- Consent target display: profile name + URL; provider account identity only if
  the page already exposes it reliably, never by extra scraping.
- Fixture visibility: available only through the acceptance path, not as a
  normal Settings provider choice.
- Cancelled-but-sent logging: metadata-only app log entry (provider, outcome,
  no prompt/reply text), if added at all.
- Credential warning: static “do not include secrets” text, not a keyword
  scanner.

## 13. Non-scope

- No change to normal Chat web-provider prompts, streaming, approvals or tools.
- No automatic local→web fallback, no silent provider switch.
- No persistent consent, no “always allow” setting.
- No workspace files, task history, existing skills or context in the prompt.
- No API keys, new HTTP client, new destination or new dependency.
- No browser-bridge protocol change; the existing adapter runtime is reused.
- No export/import, detach, AI editing of installed skills or workspace-level
  authoring.
- No implementation in 3S-4b until this design is approved.

## 14. Acceptance criteria (for the later implementation)

- `start(web)` alone never constructs a provider, mounts a page or sends data;
  only an explicit confirm does.
- Request IDs are generated by Rust; the frontend cannot choose or reuse one,
  and stale/terminal IDs are refused.
- Consent is bound to the shown provider/configuration; any change to profile,
  adapter, URL, domains or adapter fingerprint invalidates it, and confirm
  cannot target another provider.
- Current-conversation acknowledgement is a separate one-shot command, required
  when no new chat exists or a new-chat attempt failed, never persisted and
  never defaulted true.
- Rust `SessionMode` starts as `None`, is not established by the persisted
  `last_mode`, and must be Coding at both preparation and confirmation;
  Study/None is refused even under direct command invocation.
- Pending consent expires after 300 s without transmitting, and expiry releases
  the authoring slot.
- The 600 s deadline starts at confirm and covers mount, login check, submission
  and reply capture; it is visible and never triggers an automatic resend.
- Consent names the provider, shows the exact server-generated prompt, states
  what leaves/stays, the provider's retention caveat and that cancellation
  cannot retract data already sent; one-off only.
- The prompt is byte-identical to the 3S-4a authoring prompt and contains no
  workspace/profile/skill/task/tool data.
- Login-required and challenge states send nothing and offer user-driven
  sign-in.
- New-chat vs current-conversation behavior is disclosed and enforced.
- Tool refusal, strict JSON, memory-only drafts and explicit save behave
  exactly as in 3S-4a.
- Timeout/cancel/unconfirmed-submission never resends; no files are written.
- Authoring owns the webview exclusively; task start/continue, READY probe and
  provider close/clear refuse while it is active, and release on every exit.
- No normal request-log entry, task, history record, checkpoint, ledger entry or
  approval is created.
- Native isolated acceptance passes with the deterministic `app://` fixture;
  shipping profile, workspace, skill library and task history remain unchanged.

## 15. 3S-4b-4 controlled real-page acceptance (2026-11-21)

**Status: PASS WITH OBSERVATIONS.** Full record in
`docs/PHASE3S-4B4-NATIVE-ACCEPTANCE.md`; evidence in `.tmp/3s4b4/`.

3S-4b-4 used a controlled HTTPS WebView2 page
(`https://localhost/?scenario=...`) configured through a normal profile and
adapter (`allowed_domain: "localhost"`, no authentication domains), not the
`app://` fixture named above. That choice exercises the shipping allowed-domain,
origin, navigation and ACL path with a real page and real click; the
self-signed certificate is trusted only through a test-only browser flag, and no
application validation was bypassed. The `app://` fixture remains an option for
a later smoke test but was not required here.

15/15 scenarios passed in one isolated run: exact 998-byte prompt matched the
page submission and was sent once; a second confirm was refused; consent
rejection, mode change, adapter change, login-required and pre-submission cancel
produced zero page submissions; a committed cancel produced `committed:true`
with one click; provider error, adapter timeout and an ambiguous submission each
produced one attempt with honest wording and no retry; a missing new-chat
control required fresh acknowledgement before exactly one submission; a stale
frame was ignored; and the lease was released for a normal mount afterwards. No
scenario created a request-registry entry.

The isolation scenario is runtime evidence, not source shape: the page pushed an
`assistant_partial` containing `PARTIAL SECRET` and a login-state push, and the
all-event window contained only `skill-authoring` frames plus silent
`provider-mounted`/`provider-page-ready` notices. The first harness version
filtered events by the authoring request id; a leaked page frame instead carries
the page-send correlation id, so that check could not have seen it. The harness
now inspects every event since the scenario started, and the whole suite was
rerun from a fresh launch.

Unverified natively: the 600 s application deadline (the adapter response
timeout was exercised instead), the 300 s consent expiry (five-minute wait),
a frame arriving during `confirm` (jsdom only), and any external provider
service. `start_new_chat` still cannot distinguish a missing control from an
ambiguous click. Observation for 3S-4b-5: a second
authoring request with a different profile while the finished pane is mounted is
refused safely ("cannot change provider profile while an agent task is active")
with zero submissions, but the wording and the requirement to close the pane
first should be reviewed.

The acceptance changed no source, test, settings, permission or dependency.
Suites: UI 451/451; Rust 449 library plus 81 integration tests, 0 failed;
`tsc --noEmit` and the Vite build exit 0. Worktree: 171 status entries (60
tracked modifications, 111 untracked), 0 staged. The acceptance-identifier binary
was replaced afterwards by a shipping build (`com.neelima.app`) so
`target/debug/neelima.exe` is no longer the test build. No reset, clean, stash,
revert, branch switch, stage, commit or push. 3S-4b-5 was not started.

## 16. 3S-4b-5 closure (2026-11-22)

**Status: PASS WITH OBSERVATIONS.** Full record in
`docs/PHASE3S-4B5-CLOSURE.md`; this section records only the deltas from §15.

- The profile-switching observation is resolved. The finished pane holds no
  lease; the refusal comes from the new authoring request's own busy claim in
  `run_web` meeting `webprov::mount`'s different-profile guard. The refusal is
  retained (no silent profile substitution mid-authoring) and explicit closure
  of the provider window stays required, but the diagnostic for silent authoring
  is now actionable: `ProviderError::ProfileNeedsClose` keeps the `busy`
  category and says that nothing was sent and to close the provider window in
  Settings → Providers. Normal Chat's `ProfileLocked` wording and unrelated
  `PageChanged` classification are unchanged.
- Shipping-build isolation was verified: `com.neelima.app` restored, the
  acceptance identifier absent from the binary, the test-only browser flags
  confined to the `.tmp/3s4b4` launch script, and no fixture URL or adapter in
  the shipping profile.
- Final regression: UI 451/451; Rust 451 library plus 81 integration tests,
  0 failed; `tsc --noEmit` and the Vite build exit 0; focused `webprov::tests`
  54/54, `consent_tests` 51/51, `session_mode` 5/5, `ui_command_acl` 6/6;
  rustfmt clean on `webprov.rs`.
- Still open and unchanged: native 600 s deadline, native 300 s consent expiry,
  native frame-during-confirm, `start_new_chat` ambiguity, hidden-pane latency,
  and external-provider acceptance (a separate decision).
