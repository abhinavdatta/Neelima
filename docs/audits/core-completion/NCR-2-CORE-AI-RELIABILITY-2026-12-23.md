# NCR-2 — Core AI and Conversation Reliability

**Date:** 2026-12-23
**Repository:** `C:\Users\abhi0\Desktop\New folder\zodecpy`
**Branch / commit:** `main` @ `ac23d2d` (worktree already dirty; no commits, pushes,
resets, stashes or reverts were made)
**Scope:** NEELIMA NCR-2 brief — reliable AI interaction across Main Chat,
Coding Mode, Study Mode, local models and API providers, without visual redesign.
**Owner:** Abhinav Datta.

The worktree kept all pre-existing NCR-1 and earlier edits. Only the files listed
in §10 were touched for NCR-2. No CSS or layout was changed.

---

## 1. Root-cause report

### 1.1 Reported ~5 second Home Chat → Chats delay

**Original cause (documented 2026-12-21, re-checked in current source):**

- The Coding welcome view was shown while `entries.length === 0`. The first
  transcript entry (`user_prompt`) was emitted by the agent only after a
  synchronous baseline `git` snapshot of the whole workspace.
- On a large workspace that snapshot took about five seconds. The first reply
  therefore appeared late and the view looked stuck on Home.
- An earlier repair added an optimistic echo and the welcome yield, and tried
  to limit the baseline snapshot to first creation. That repair left two
  defects:
  1. `ui_task_start` pre-creates the task record before spawning the agent, so
     `fresh_task = !history.contains_task(task_id)` in `agent.rs` was always
     `false` for every UI new conversation. The one-time baseline snapshot
     therefore **never ran** on UI starts (BUG-0036).
  2. The optimistic echo was appended only **after** `await cmd.taskStart(...)`
     resolved. The Chat transition still depended on the whole backend start
     command round trip — history write, provider setup, context preparation —
     and a persisted transcript arriving before the invoke resolved could
     create a duplicate user message (BUG-0039).

**NCR-2 fix (actual causes, no timeout masking):**

- The optimistic echo is appended synchronously **before** `taskStart` /
  `taskContinue` is awaited. The view switch and the visible user message no
  longer depend on the backend command latency.
- The first-creation baseline snapshot is started on a blocking worker as soon
  as the task record exists, authorised by the new explicit
  `AgentInput.new_conversation` flag set only by `ui_task_start`
  (`new_conversation: false` on `ui_task_continue` and the e2e harness).
- The snapshot is awaited only before the first tool batch executes and before
  a `Done` finish. It never blocks the user prompt, provider request,
  streaming, approval card, or Chat navigation. Continuations never take a
  new baseline.
- No artificial timeout or loading animation was added.

**Remaining measured frontend dependency:** see §6.

### 1.2 Confirmed defects fixed in NCR-2

| ID | Root cause | Fix |
| --- | --- | --- |
| BUG-0036 | Baseline snapshot skipped for every UI new conversation (`fresh_task` false because record pre-created) | Explicit `AgentInput.new_conversation` flag; background baseline capture awaited only before first tool batch / Done |
| BUG-0037 | API provider redacted view omitted the per-mode `models` map; UI edits could drop the other mode or collapse both modes from a legacy single model | `api_providers::redacted` now emits `models` (and keeps legacy `model`); API pane preserves the exact map and legacy fallback writes only the current mode |
| BUG-0038 | Local provider model selects read/wrote the nonexistent legacy `model` field (Rust ignores it), so selection was not persisted; saved model was absent before Test | Selects use `modelSlug`/`withModeSlug`; saved slug is always an option; all other local fields preserve the `models` map |
| BUG-0039 | Optimistic echo appended only after backend start resolved; persisted transcript could arrive first and duplicate the user message; navigation waited for backend command | Echo appended before invoke; failure removes only that echo and restores the draft; success no longer appends a second echo; reconciler swaps pending copy exactly once |
| BUG-0040 | Study double submit passed render-state `sending` twice; New chat always created another empty record; backend `study_request.begin()` overwrote the active cancel token | Synchronous `sendingRef` lock set before first await; latest stored record used and empty chat reused; `try_begin()` refuses a concurrent request |
| BUG-0041 | Task history not refreshed on terminal completion; Tasks pane did not refresh on mount | `handleEvent` refreshes tasks on terminal foreground/background events; Tasks pane refreshes once on mount |
| BUG-0042 | Provider `DONE` reported Done even when transcript append or task meta update failed | Agent tracks first save failure; emits explicit Error instead of Done; `finish` checks `update_task`; continue update failure propagates |
| BUG-0043 | Startup recovery marked running tasks error without explaining uncertainty in the transcript | `recover_running_tasks` appends one explicit error entry (uncertain, not replayed); second recovery does not duplicate |
| BUG-0044 | Context-length failures were reported as generic provider errors | API HTTP error/probe and local error classifiers map to `context_length`; UI label “message too long for this model” |
| BUG-0045 | Opening another conversation while a task ran dropped its id; late events were ignored and the viewed conversation could stay blocked / history stayed stale | `backgroundTaskId` handoff isolates background events, resets only the viewed view to idle, refreshes history on terminal and clears ownership |

---

## 2. Conversation lifecycle architecture report

### 2.1 Coding Mode / Main Chat

- **Identity:** a new chat gets a fresh UUID task id and the same
  `conversation_id`. A message in an existing conversation uses
  `taskContinue` with the same task id and updates the record **in place**
  (no new record per message). Legacy multi-record groups still open as one
  merged history through `openConversation`.
- **Start handshake:** `ui_task_start` creates the record synchronously, emits
  `task-started` with `task_id` and `request_id`, and spawns the agent.
  `App.handleEvent` accepts the event only when it matches the pending
  `request_id` or the accepted `taskId`; events for other tasks are ignored
  (`taskEventDisposition`), and early events are buffered only during the
  pending start.
- **Optimistic echo:** Composer appends a negative-id pending `user_prompt`
  before invoking the command. `App.handleEvent` replaces the first matching
  pending echo with the persisted entry (same kind/text), then dedupes by
  `(id, ts)`. A failed start removes only that echo. This prevents duplicate
  persistence/display even when `task-started` and `transcript` arrive before
  the invoke resolves.
- **Persistence:** `push` appends through `append_once` (in-memory seen-id
  index). Completion is reported as Done only when no transcript save failed
  and `update_task` succeeded.
- **History handoff:** opening a conversation while a task is running moves
  ownership to `backgroundTaskId`. Background transcripts never enter the
  opened transcript. The background terminal event refreshes the task mirror
  and clears the background id without touching the viewed agent state.
- **History refresh:** every terminal `agent-state` (`done`, `error`,
  `cancelled`) for the current or background task calls `refreshTasks()`;
  TasksPane also refreshes on mount.
- **Recovery:** on startup, `recover_running_tasks()` marks running records
  `error`, sets `ended_ms`, appends one error transcript entry that states the
  last step is uncertain and was **not** replayed. No provider request, tool
  call or approval is replayed.

### 2.2 Study Mode

- **Conversation record:** stored in the single Study record
  (`neelima.study.v1`). `ask()` reads the latest stored record, continues the
  active conversation or reuses/creates one, never creates a second record for
  the same message, and stores the user message before calling `studyAsk`.
- **Single request:** `sendingRef` is a synchronous lock set before any await
  (PDF text extraction, payload build, conversation write). A second submit in
  the same tick is ignored. The answer is appended exactly once with the
  captured conversation id. A stopped request keeps the user question and adds
  no fake or failed answer.
- **Backend ownership:** `StudyRequestSlot::try_begin()` refuses a second
  concurrent request instead of replacing the live cancellation token.
  `finish(id)` releases only its own token. `ui_study_stop` still notifies only
  the current token and is mode-gated.
- **Toolbar:** New chat reuses an existing empty “New chat” for the same
  subject/document, so repeated clicks do not create duplicate empty records.

---

## 3. Model persistence verification report

Rust schema (unchanged as source of truth): `LocalProvider.models` and
`ApiProviderCfg.models` are `BTreeMap<String, ModelRef>` keyed `coding` /
`study`; `ModelRef` stores `slug` and optional `thinking`. Rust dispatch reads
the mode’s slug and falls back to another configured mode (`model_slug()`).

| Layer | Verified behaviour | Evidence |
| --- | --- | --- |
| API redacted view | Emits both mode slugs in `models` and keeps legacy `model`; no key material | `api_providers::tests::redacted_exposes_both_mode_models_and_keeps_legacy_model` |
| API pane (Study mode) | Shows study slug (`gpt-4o-mini`), saves a new study slug while preserving coding (`gpt-4o`), sends no legacy `model`; key rotation preserves both | `api-providers-jsdom.test.js` “NCR-2: Study Mode shows and saves its own model…” |
| API pane (new provider) | Single add form seeds both modes from one input; never sends legacy `model` | existing `api-providers-jsdom.test.js` add tests |
| Legacy payloads | Read via `modelSlug` fallback; endpoint/key/model save writes only the current mode, never copies one slug into both modes | `model-ref.test.js`; `ApiProvidersPane.tsx` |
| Local providers (Settings) | Study Mode shows saved `study` slug before discovery, Test adds live models, save preserves `coding` and updates only `study`, no legacy `model` field written | `settings-jsdom.test.js` “NCR-2: local model selection reads and writes the per-mode models map” |
| Pure helpers | Mode-specific read, configured-mode fallback, legacy fallback, empty; write preserves other mode and thinking; clears only chosen mode | `model-ref.test.js` (3 tests) |
| Settings reload | `settingsSet` receives the `models` map and the store carries the saved settings | Settings save test plus NCR-2 test |

No path silently replaces the per-mode `models` map with one global `model`.

---

## 4. Provider compatibility matrix

Status is from source review plus the automated tests listed. **No live
provider account, API key, local model runtime or browser session was used in
this run.** “Covered” means the listed automated test exists and passed; it is
not a live provider acceptance.

| Integration | Auth / invalid credentials | Disconnect / reconnect | Per-mode model IDs | Streaming / cancel / final save | Timeout / rate limit / context | Automated coverage |
| --- | --- | --- | --- | --- | --- | --- |
| Browser chats (ChatGPT, Claude, Gemini, custom adapter; Study web) | Sign-in state, challenge, logged-out, login-required categories; bridge unreachable reported | Clear sign-in data; re-check session; unconfirmed submit never auto-replayed | Study provider options use mode-aware model selection where applicable | Shared request lifecycle: partial replaces, terminal clears preview, late chunks dropped; Stop calls mode-appropriate stop | Provider timeout, page unavailable/changed, busy, closed relay, send failed categories; context-length label available when a provider returns that category | `provider-status.test.js`, `study-mobile.test.js` browser-chat test, `providers.rs` lifecycle tests, adapter suite 83/83 |
| OpenAI-compatible API (OpenAI, DeepSeek, NVIDIA, OpenRouter, custom HTTPS endpoint) | 401/403 → invalid key/forbidden; keys sealed in DPAPI store; redacted view never returns key | Key replace/remove; custom endpoint change clears old key; key rotation preserves models | `models` per mode; `model_slug()` mode fallback | SSE delta parser (`openai_sse_delta_and_errors`), line decoder order across split chunks, cancel/timeout state transitions | 402/quota billing, 429 rate/quota, 404 model not found, 5xx server, context-length detection (HTTP error and probe), network error | `api_providers::tests` 19/19; `api-providers-jsdom.test.js`; `provider-status.test.js` |
| Anthropic API | Same API key store / invalid-key path; `x-api-key` + version headers | Same API provider save/key rotation flow | Same per-mode `models` map | SSE text-only delta test; same request lifecycle/cancel | Same HTTP mapping + Anthropic prompt-too-long context detection | `anthropic_sse_delta_only_reads_text_events`, `chat_bodies_match_each_api_contract`, shared API tests |
| Google Gemini API | Same key store / invalid-key path; header auth | Same save/key flow | Same per-mode map | SSE concatenates parts and skips thought parts; same lifecycle/cancel | Same HTTP mapping; max-token wording detection | `google_sse_concatenates_parts_and_skips_thoughts`, shared API tests |
| Ollama (local) | Loopback-only endpoint gate; missing model fails as config | Local server unreachable → `unavailable`; malformed NDJSON lines skipped | Local `models` map per mode; settings select persists study/coding separately | NDJSON stream chunks; cancel emits `cancel_requested` then `cancelled`; timeout; only one terminal event | Context-length detection from local server error text; HTTP 500 → `send_failed`; timeout category | `providers::tests` 42/42 (including new context-length classification), `settings-jsdom.test.js` local models test |
| LM Studio (local) | Same loopback gate / missing model | Same unreachable / malformed stream handling | Same local per-mode `models` map | OpenAI-compatible SSE success lifecycle, cancel, timeout | Same local error classification and timeout | `local_lifecycle_success_lmstudio_sse`, `local_cancel_reports_cancel_requested_then_cancelled`, `local_timeout_reports_timed_out` |
| Attachment handling (Coding + Study) | Upload text notes/consent wording unchanged; no automatic send | Failed start keeps selected attachments for retry; removal clears row | n/a | Text travels once with prompt; row clears only after acceptance | Coding sends extracted text and image metadata note (pixels are not sent in coding text prompt); Study sends up to 4 screenshots ≤8 MB via `send_with_images` | `capsule-attachments-jsdom.test.js` (including retry test), `attachments.test.js`, Study screenshot validation in `ui_study_ask` |

Known limits recorded honestly: Coding image attachments still send metadata
only, not raw pixels; live runtime/network behaviour was not exercised here;
real provider context-length response shapes vary, so detection uses known
markers and falls back to a generic provider error.

---

## 5. Regression test results

Final gates on Windows (cargo/rustc 1.98.1, Node v24.16.0):

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` in `ui` | clean (exit 0) |
| `npm --prefix ui run build` | exit 0 (only existing chunk-size / dynamic-import warnings) |
| `npm run test:rust` | **756 passed, 0 failed** (lib 675 + integration 81; 0 doc-tests) |
| `npm run test:ui` | **804 passed, 0 failed** (NCR-1 baseline 784; +11 new NCR-2 UI tests including `model-ref.test.js`; +9 existing API-pane jsdom tests that were not in the `test:ui` list before and are now gated) |
| `npm run test:adapters` | **83 passed, 0 failed** |
| `npm run test:extension` | **25 passed, 0 failed** on rerun |
| `npm run changelog:check` | ok |
| `npm run legal:check` | ok |
| `npm run installer:legal:check` | ok |
| `git diff --check` | exit 0 |

Honest notes:

- First full `test:extension` run: 24 passed / 1 failed
  (`scan-scheduler.test.js` timing-sensitive “mutation storm” test). It passed
  in isolation and the full rerun passed 25/25. No extension files were
  changed by NCR-2.
- First full `test:rust` run after edits: 31/32 `agent_loop_e2e` passed; one
  timing-sensitive approval-race test failed. Its isolated rerun and the final
  full `test:rust` run passed completely.
- No commit was made; `git diff --check` only checks the tracked diff (the new
  test and report files are untracked until a commit is requested).

New NCR-2 regression coverage:

- `ui/tests/conversation-lifecycle-jsdom.test.js`: echo before unresolved
  `taskStart` (delay root cause), persisted transcript race without duplicate,
  continuation identity (`taskContinue`, no `taskStart`), failed start echo
  removal + retry, terminal refresh + background handoff isolation.
- `ui/tests/study-mobile.test.js`: repeated New chat reuses one empty record;
  rapid double submit sends once and persists one user/one assistant message.
- `ui/tests/settings-jsdom.test.js`: local per-mode model reading/writing.
- `ui/tests/api-providers-jsdom.test.js`: API per-mode reading/writing and key
  rotation preserving both modes.
- `ui/tests/capsule-attachments-jsdom.test.js`: failed send keeps attachment;
  retry sends it once and clears on acceptance.
- `ui/tests/provider-status.test.js`: context-length and model/invalid-key
  labels.
- `ui/tests/model-ref.test.js` (new): per-mode model helper rules.
- `src-tauri/src/api_providers.rs`: redacted per-mode map; context-length
  classification; SSE line order across chunks; existing streaming/cancel
  suites remain green.
- `src-tauri/src/study_request.rs`: concurrent request refused; stale finish
  keeps new token; stop notifies only current.
- `src-tauri/src/history.rs`: recovery marker appears once, no replay, no
  duplicate on second recovery.
- `src-tauri/src/providers.rs`: local context-length classification.

---

## 6. Performance measurements (before / after)

Method: Node v24 jsdom test, real `Composer`/store bundle, Tauri command layer
mocked. Home state with one draft message and empty transcript; Enter is
dispatched; `taskStart` returns a pending promise so backend latency is
controlled. Measurement is time from Enter to the optimistic user echo in the
store (same point that removes the Welcome gate and switches to Chat).

| Scenario | Before NCR-2 | After NCR-2 |
| --- | --- | --- |
| Backend start reply delayed 400 ms | Echo **not visible** while pending; appeared **427.21 ms** after Enter (≈ delayed reply + polling/frame) | Echo visible while reply still pending; appeared **3.54 ms** after Enter |
| Backend reply delayed indefinitely (observed 1.5 s window) | No echo (stays on Home) | Echo present; 1 entry; task still pending; acceptance later keeps 1 entry |

Interpretation: the measured frontend path no longer waits for the backend
start command. This is a micro-measurement of the UI dependency, not a live
wall-clock measurement of a real provider request or real workspace baseline
snapshot. The background baseline snapshot on a large workspace was not timed
in a running desktop app; its delay was removed from the message/navigation
path by construction and the wait points are before first tool batch / Done.

Test guard: the NCR-2 lifecycle test asserts the echo appears in under 500 ms
while `taskStart` is still unresolved (the before code would never satisfy
that condition until the promise resolves).

---

## 7. Safe recovery and uncertainty states

- **Recoverable:** failed send/start restores draft and attachments; API/local
  provider transient failures surface accurate categories and leave the
  conversation usable; Study stop leaves the user question with no fake answer.
- **Failed:** task record save failure or transcript append failure now emits
  an explicit Error instead of Done; `finish` checks the meta write; recovery
  marks interrupted records `error`.
- **Uncertain:** startup recovery appends a transcript error entry stating the
  last step is uncertain and was not replayed; unknown provider outcomes remain
  terminal `unknown` with one warning and are never auto-replayed; unconfirmed
  web submissions warn once and wait without resending.

---

## 8. Not verified / limits

- No live desktop app run, no visual inspection, no click-through screenshots.
  UI changes were checked with jsdom tests, TypeScript and production build.
- No live API keys, browser sessions, Ollama/LM Studio runtimes or network
  provider calls were used. Provider behaviour is checked by unit/jsdom tests
  and existing Rust provider suites.
- Installer build/install and non-Windows native host were not run.
- Tracking of the standalone `a_reused_call_id…` e2e and extension scheduler
  timing flake remains an environment/CI timing risk; both passed on rerun and
  in the final full runs.

---

## 9. Acceptance check

| Requirement | State | Evidence |
| --- | --- | --- |
| One conversation created once, identity retained on follow-ups | Done in code + tests | Continuation test, history/e2e suites |
| Messages persist/display exactly once | Done in code + tests | Echo reconciler race test, retry test, persistence failure guard |
| Home → Chats delay root cause fixed | Done in code + measured frontend path | §1.1, §6; live desktop wall-clock not measured |
| Per-mode models persist for API and local | Done in code + tests | §3; Rust redacted + Settings/API jsdom tests |
| Provider errors accurate, state not corrupted | Done in code + tests | §4; context-length, auth, quota, timeout, cancel tests |
| Streaming order/cancel/late isolation | Existing suites + new line-order/guard tests | §4, §5 |
| Recovery never auto-replays uncertain work and is explicit | Done in code + test | history recovery test, provider unknown/unconfirmed tests |
| Attachments retry/removal | Done in code + tests | capsule attachment tests |
| Concurrency/request ownership | Done in code + tests | Study try_begin, background handoff, request-id stream gates |
| Deliverables | Done | this report, BUG_REPORT §17, ROADMAP §16, work-done log entry |

---

## 10. Changed-file inventory (NCR-2)

**Rust source / tests**

- `src-tauri/src/agent.rs` — `new_conversation` field, async first-creation
  baseline, persistence-failure guard, finish meta-save guard.
- `src-tauri/src/api_providers.rs` — redacted `models`, context-length
  classification, tests.
- `src-tauri/src/history.rs` — recovery transcript marker + test.
- `src-tauri/src/providers.rs` — local context-length category + test.
- `src-tauri/src/study_request.rs` — `try_begin` concurrent refusal + test.
- `src-tauri/src/ui.rs` — start/continue flags, continue update error
  propagation, Study `try_begin`.
- `src-tauri/tests/agent_loop_e2e.rs` — `new_conversation: false`.

**UI source**

- `ui/src/App.tsx` — terminal history refresh, background task clearing.
- `ui/src/store.ts` — `backgroundTaskId` state.
- `ui/src/conversations.ts` — `openedHistoryPatch` background handoff.
- `ui/src/components/Composer.tsx` — echo before invoke, failure cleanup.
- `ui/src/components/StudyMode.tsx` — synchronous ask lock, latest-data
  conversation handling, empty-chat reuse, early stop handling.
- `ui/src/components/SettingsModal.tsx` — local per-mode model map.
- `ui/src/components/ApiProvidersPane.tsx` — preserve exact per-mode map on
  key/endpoint save; per-mode legacy fallback.
- `ui/src/components/Sidebar.tsx`, `SearchPane.tsx`, `CheckpointsPane.tsx`,
  `TasksPane.tsx` — shared history-open patch, Tasks mount refresh.
- `ui/src/providerStatus.ts` — context-length label.

**UI tests / tooling**

- `ui/tests/conversation-lifecycle-jsdom.test.js`
- `ui/tests/study-mobile.test.js`
- `ui/tests/settings-jsdom.test.js`
- `ui/tests/api-providers-jsdom.test.js`
- `ui/tests/provider-status.test.js`
- `ui/tests/capsule-attachments-jsdom.test.js`
- `ui/tests/model-ref.test.js` (new)
- `package.json` — added `model-ref.test.js` and the existing `api-providers-jsdom.test.js` to `test:ui`.

**Documents**

- `docs/audits/core-completion/NCR-2-CORE-AI-RELIABILITY-2026-12-23.md` (this file)
- `BUG_REPORT.md` §17 (appended)
- `NEELIMA_ROADMAP.md` §16 (appended)
- `NEELIMA_WORK_DONE_LOG.md` 2026-12-23 NCR-2 entry (prepended)
