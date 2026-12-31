# NCR-3 — Agent Execution, Task and Permission Reliability

**Date:** 2026-12-23
**Repository:** `C:\Users\abhi0\Desktop\New folder\zodecpy`
**Branch / commit:** `main` @ `ac23d2d` (worktree already dirty; no commits, pushes,
resets, stashes or reverts were made)
**Scope:** NEELIMA NCR-3 brief — audit and harden the agent lifecycle, task states,
tool execution, approvals, workspace safety, task/conversation association,
cancellation, cleanup, background recovery and failure tests.
**Owner:** Abhinav Datta.

Only the source files listed in §9 were edited for NCR-3. No CSS, layout, installer
or visual redesign was changed. All NCR-1/NCR-2 edits in the dirty tree were kept.

---

## 1. Agent architecture audit

### 1.1 Lifecycle walk-through

| Stage | Current implementation | Ownership / safety evidence | Finding |
| --- | --- | --- | --- |
| Task creation | `ui_task_start` / `ui_task_continue` hold the `ActiveAgent` lock inside the checkpoint gate reservation; they validate the workspace, provider, prompt, context and skill input, then create or reopen one task record | One active `AgentShared` slot; `skill_author::check_task_start` prevents authoring + task overlap; `create_task_in_conversation_with_identity` writes the record synchronously for new chats; continuation updates the existing record in place | Verified. A failure before the slot is published leaves no running record; a failed history write is returned before spawning |
| Task initialization | `agent::run` starts `AgentLifecycleGuard`, takes the `cmd_rx` router, creates the command guard, task nonce and first prompt; a new conversation starts the baseline checkpoint on a blocking worker | `AgentLifecycleGuard` records task-active state and clears it on every exit, including unwind; `new_conversation` allows the baseline only once; provider failure is reported before the first wait | Verified. Startup failure paths call `finish_error`; the guard closes ledger records and releases the slot |
| Planning / provider reply | `WaitingForAi` waits on `Provider::wait_reply(stop)` with Stop and approval-decision routing | One wait future is pinned across buffered decisions (no dropped reply); `protocol::parse_reply` strips/validates tool blocks; malformed blocks are bounded to 3 retries; non-protocol replies are bounded to 3 nudges | Verified. A provider reply alone is not completion: only a parsed `DONE:` with no unavailable-tool claim reaches the completion path |
| Tool selection and validation | Calls come from a protocol tool block; the loop assigns a unique approval key per call occurrence; every tool dispatch validates against the registry before the executor | `tools::validate_tool_args` / `validate_args` reject wrong types, missing required fields, oversized strings and unknown tools; `run_command` validates again before spawning; malformed/invalid results go back to the model as explicit tool errors | Verified. `tools::execute` is the single executor gate for file tools; no tool alias bypass found |
| Approval request | If any call needs approval, `AwaitingApproval` is emitted with `tool`, `args`, `risk`, diff for write tools and a per-batch `approval_id` ticket | Ticket is task-bound and single-use (`AgentShared::open_approval` / `take_approval`); UI must send task id + ticket; preview baselines are captured before the card is shown; Stop closes the ticket | **Fixed in NCR-3 (BUG-0046, BUG-0047)**; see §4 |
| Tool execution | Approved calls run one by one; `run_command` is dispatched by the agent with streaming/timeout/kill; file tools go through `tools::execute`; every call mints an observational action-ledger record | Action ids are Rust-minted; ledger correlates to the task's latest request id; `record.started_ms` is set only when an executor is entered; results are pushed through `append_once` whether they succeed, fail, are rejected or are refused | Verified. Tool output is not silently discarded; each call emits a persisted transcript row and result block (unless the task is cancelled) |
| Result processing | Tool results are capped for the transcript and provider; credential-shaped output can be withheld by policy; injection warning is recorded; write claims in a later DONE summary are checked against the ledger | `prepare_tool_result` separates local transcript output from provider output; withheld output never reaches the model; `summarize_write_claims` runs before the task record closes | Verified. A model claim is not proof of execution |
| Task continuation | `ui_task_continue` reuses the same task/conversation id, appends a new prompt to the existing record and updates `status=running` | `prior_entries` are read before spawn; `new_conversation=false`; activity timestamp is bumped before returning so the sidebar refresh sees the row | Verified; NCR-2 refresh/echo work remains in place |
| Completion | Only a parsed `DONE:` (unless the unavailable-tool guard rejects it) runs `finish(..., Done, summary)` | Baseline snapshot is finished first; transcript save failure is checked; `update_task` must succeed; otherwise the task ends `error`, never `done` | Verified (NCR-2 guard) |
| Failure | Provider error, malformed-call limit, nudge limit, iteration limit, circuit breaker, guard error, history error and persistence error all call `finish_error` or `finish(..., Error)` | Failure transcript is appended once; active slot is cleared; guard writes `fail_if_running` as a second layer | Verified |
| Cancellation | Stop sets `halted`, signals `Notify`, and is checked at loop top, approval wait, tool loop and after each tool batch | `run_command` kills its process tree; approval wait can stop; `ui_task_stop` now closes a pending approval ticket; cancelled batches do not run remaining calls or send results to the provider | **Fixed in NCR-3 (BUG-0048, BUG-0046)** |
| Recovery | On startup `recover_running_tasks` sees persisted `running` records, marks them `interrupted`, sets `ended_ms`, appends one uncertainty marker and does not replay work | No provider request, tool call or approval is resumed; a second recovery does not duplicate the marker; the action ledger closes open records as not executed/unknown outcome | **Fixed in NCR-3 (BUG-0050)**; see §5 |

### 1.2 Orphan, ownership and duplicate findings

- **Single-slot ownership:** `ActiveAgent` holds one `AgentShared`. `clear(task_id)`
  compares the task id before clearing, so a stale cleanup cannot release a newer
  task. `ui_task_start` / `ui_task_continue` reject a second task while the slot is
  held. `ui_task_stop` and `ui_task_approve` read the same slot.
- **Stale task events:** `taskEventDisposition` accepts only the current task id,
  buffers only during the pending start handshake, and ignores late events for
  other tasks. Background ownership is isolated by `backgroundTaskId` (NCR-2).
- **Duplicate execution:** a model can reuse a call id across replies; the loop
  keeps distinct per-occurrence approval keys, so one decision cannot carry over
  to a later unseen call. A UI approval ticket is single-use, so a double submit
  cannot send the same approval twice. `append_once` dedupes transcript entries by
  id. No automatic retry of an uncertain provider send or tool operation exists.
- **Orphan records:** a new task record is created only after all start
  preconditions pass; a failed continuation update is returned before spawning.
  A process crash can leave a `running` record, which startup recovery closes as
  `interrupted`; it is never auto-resumed.

---

## 2. Task state machine

### 2.1 Canonical states and actual backend/frontend values

| Brief state | Backend representation | Frontend representation | Notes |
| --- | --- | --- | --- |
| Submitted | New task echo + `task-started` handshake; record `status=running`; shared state `idle` until the first send | `taskStartPending` / optimistic echo; `taskId` set on `task-started` | Represented by the start handshake and record creation; no separate persisted `submitted` string (historical schema compatibility) |
| Awaiting provider | `AgentState::WaitingForAi` (`waiting_for_ai`) | `agentState="waiting_for_ai"`; provider wait card | Local, web, API and manual relay paths share this state |
| Awaiting approval | `AgentState::AwaitingApproval` (`awaiting_approval`) | `approval-request` with `pending_calls` and `approval_id` | One batch at a time; ticket required to decide |
| Running | `AgentState::Parsing` (`parsing`) and `AgentState::Executing` (`executing`) | `agentState="parsing"` / `"executing"` | Both are non-terminal and lock the composer |
| Completed | `AgentState::Done` → persisted `done` | `agentState="done"`; task label **Completed** | Requires parsed DONE, successful persistence and no unavailable-tool claim |
| Failed | `AgentState::Error` → persisted `error` | `agentState="error"`; task label **Failed** | Provider, tool guard, limits, save failures and crash-of-active-run guard |
| Cancelled | `AgentState::Cancelled` → persisted `cancelled` | `agentState="cancelled"`; task label **Cancelled** | Stop path; no remaining batch calls/results |
| Expired | `AgentState::Expired` → persisted `expired` | `agentState="expired"`; task label **Expired** | **New in NCR-3**: unanswered coding approval times out |
| Interrupted | Persisted `interrupted` from startup recovery | `taskStatusLabel("interrupted")` → **Interrupted**; task status filter | **New in NCR-3**: distinct from a user cancellation and from a failed run |

### 2.2 Transition diagram

```mermaid
stateDiagram-v2
    [*] --> Submitted: ui_task_start / ui_task_continue
    Submitted --> AwaitingProvider: task-started + first send
    AwaitingProvider --> Parsing: provider reply received
    AwaitingProvider --> Cancelled: Stop during provider wait
    AwaitingProvider --> Failed: provider error
    Parsing --> AwaitingApproval: calls need approval
    Parsing --> Executing: calls auto-approved / none
    Parsing --> Completed: valid DONE + save ok
    Parsing --> Failed: malformed/nudge/iteration limit or unavailable-tool claim
    Parsing --> Cancelled: Stop
    AwaitingApproval --> Executing: decisions received (ticket valid)
    AwaitingApproval --> Cancelled: Stop
    AwaitingApproval --> Expired: 120 s timeout
    Executing --> AwaitingProvider: result batch queued
    Executing --> Cancelled: Stop / killed command / skipped remainder
    Executing --> Failed: circuit breaker / save failure
    Executing --> Completed: baseline + DONE + save ok
    Completed --> [*]
    Failed --> [*]
    Cancelled --> [*]
    Expired --> [*]
    AwaitingProvider --> Interrupted: process dies before close (startup recovery)
    Parsing --> Interrupted: process dies before close
    Executing --> Interrupted: process dies before close
```

### 2.3 Agreement and completion guard

- `AgentState` serializes with `snake_case`; `ui/src/types.ts` lists the same
  values including `expired`. Terminal sets in `agentState.ts`, `App.tsx`,
  `modeState.ts`, `soundEffects.ts`, `statusBar.ts`, `taskStatus.ts` and
  `TasksPane.tsx` agree on `idle`, `done`, `error`, `cancelled`, `expired`.
- Startup recovery writes `interrupted`; `taskStatus.ts` maps `cancelled` to
  **Cancelled**, `interrupted` to **Interrupted**, `expired` to **Expired** and
  `error` to **Failed**.
- A provider completion marker is never enough by itself: the loop requires the
  parsed protocol result, rejects unavailable-tool claims, awaits the baseline,
  checks transcript save failures and requires `update_task` to succeed. A save
  failure becomes an explicit `error` event, not `done`.

---

## 3. Tool-by-tool verification matrix

All tools are registered in `tools::REGISTRY`; `tools::execute` validates the
schema before dispatch. File tools resolve paths through `Workspace::resolve`
(canonical deepest ancestor; `..` rejected; absolute paths outside the root
rejected; reserved Windows device names rejected; symlinks/junctions resolved
before the root check). Sensitive-file policy is checked both on the typed name
and the resolved target, and content-level secret checks run on read/diff output.
Every executed/rejected/refused call is persisted in the transcript and the
observational action ledger.

| Tool | Input validation | Risk / approval | Workspace + sensitive protection | Timeout / cancel | Result, persistence, status | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| `read_file` | `path` required string; `offset` / `limit` non-negative counts; invalid pagination rejected | Read: asks only in `AskAll` | `resolve`; sensitive name/target refused; NUL binary sniff; content secret refusal; per-line byte and result caps | Synchronous (bounded read; no mid-read interrupt) | Output capped, lossy UTF-8 note, line count; transcript + provider result; error status persisted | `read_file_caps_output`, `read_file_rejects_invalid_pagination_arguments`, sensitive-tools tests, traversal tests |
| `write_file` | `path` + `content` required; `append` optional boolean (non-boolean refused before write); write size cap | Write: asks in `AskAll`/`AskWrites`; preview diff + baseline on approved UI calls | `resolve`; sensitive name/target; old content secret refusal before diff; parents created inside resolved tree; disk read-back verifies full content or appended tail | Synchronous; cancellation checked before the call and before the loop continues | Verified write is required for success; diff attached; transcript/ledger/file-changed emitted only on verified bytes | `invalid_append_flag_does_not_overwrite_existing_file`, write roundtrip, stale-baseline e2e, verified-write e2e |
| `edit_file` | `path`, non-empty `old_string`, `new_string` strings; `replace_all` boolean | Write: same as write | `resolve`; sensitive name/target and content secret refusal; exact/unique match (LF-normalized, original CRLF preserved) | Synchronous | Disk read-back verifies full updated content; diff; failure leaves no success event | `edit_requires_exact_unique_match`, stale baseline e2e, verified edit e2e |
| `list_dir` | `path` optional string (default `.`) | Read: asks only in `AskAll` | `resolve`; sensitive directory refusal; sensitive child entries skipped; capped entries | Synchronous | Sorted listing with cap note; empty directory note | `directory_and_glob_metadata_obey_sensitive_path_policy`, traversal tests |
| `glob` | `pattern` required string; bad glob returned as error | Read: asks only in `AskAll` | Walks workspace with ignore rules; sensitive targets skipped; no `follow_links` setting | Synchronous | Sorted workspace-relative paths; capped | same policy test, grep/glob tests |
| `grep` | `pattern` required; `path` optional; `include` validated glob; regex size limit | Read: asks only in `AskAll` | `resolve` base; sensitive base/target refused or skipped; credential-like lines skipped; gitignore-aware walk | Synchronous | Line hits with file/line; caps matches and line length; no matches message | `grep_respects_gitignore`, `grep` secret tests, traversal tests |
| `delete_file` | `path` required string | Write: asks in `AskAll`/`AskWrites`; preview baseline for approved calls | `resolve`; sensitive name/target refusal; directories refused | Synchronous | Deleted confirmation or error; transcript + ledger; before-batch checkpoint when approved | sensitive-tools tests, approval baseline tests |
| `move_file` | `from` + `to` required strings | Write: asks in `AskAll`/`AskWrites` | `resolve` both ends; sensitive source and destination refused; refuses existing destination; parents created | Synchronous | Move confirmation or error; rename fallback to copy+remove; checkpoint before approved batch | workspace/tools traversal tests, policy tests; **known limit:** move has no preview-baseline diff guard (destination-exists check still prevents overwrite) |
| `run_command` | `command` required string; `cwd` optional; typed validation before spawn; empty command refused; timeout clamped | Command: asks when mode requires or `CommandGuard::needs_ask` (destructive always-ask); `CommandGuard::check` deny/allow rules after approval | `cwd` resolved inside workspace; child stdin null; hidden console; command guard checks the literal command before shell spawn | Timeout clamped to executor bounds; timeout kills process tree; Stop kills process tree and sets cancelled; output streaming capped at 200 KB live + retained tail cap | Exit code, timed-out/killed status, process-killed ledger outcome, policy-withheld flag; output persisted and queued only if not withheld | timeout e2e, cancellation e2e, denylisted command e2e, invalid args tests, `exec.rs` tests, Stop-mid-batch NCR-3 e2e |
| Shared bridge path | Bridge proposals use the same registry validator and shared risk/approval policy | Same `approval_required(risk_of_tool)` mapping; bridge timeout 120 s and `expire_approval` | Same tool executors and workspace confinement; bridge allowed-tool list excludes shell | Bridge cancellation/timeout paths | Duplicate transport ids refused; decisions expire after 120 s; no execution on refusal | `browser_bridge_test` (13 tests), `action_bridge_e2e` (13 tests), `native_host` contract tests |

**Cross-tool ownership / association checks:** every call carries a Rust-minted
action id and task id in the ledger; `action_record_execution_started` is called
only after approval/validation/guard checks; every outcome path records a settled
or refused state; transcript `append_once` prevents duplicate replay; rejected or
refused calls never receive execution timing or exit metadata. A malformed tool
call is reported back to the provider as an error result without invoking an
executor. Cancellation of synchronous filesystem calls is not pre-emptive inside
the single operation; the loop stops before subsequent calls and never sends
cancelled batch results.

---

## 4. Permission and security audit

### 4.1 Approval and permission matrix

| Mode | Read tools | Write tools | Ordinary command | Destructive command | Evidence |
| --- | --- | --- | --- | --- | --- |
| `AskAll` | Approval required | Approval required | Approval required | Approval required | `agent.rs` approval matrix test; `action.rs` policy tests |
| `AskWrites` | Automatic (no approval) | Approval required | Approval required | Approval required | same |
| `FullAccess` | Automatic | Automatic | Automatic | Approval still required (`CommandGuard::needs_ask`) | same + `full_access_trace`, `destructive_command_still_requires_ask_under_full_access` |

The same risk-to-approval mapping is used by the agent loop and browser bridge;
the ledger is observational and is never used as an authorization input.

### 4.2 Approval lifecycle findings and fixes

- **Request accuracy:** the approval payload includes the real tool name, full
  arguments, risk class, diff for write/edit/delete where available, and for
  approved write batches a preview baseline captured before display. The card
  shows an action summary and target; full arguments stay in an expander.
- **Binding:** **BUG-0046 fixed.** `ui_approve` previously accepted any decisions
  vector for whichever task occupied the active slot; it had no task or batch
  binding. Now every approval batch mints a random single-use `approval_id` in
  `AgentShared`, emitted with each pending call. `ui_approve` requires both the
  owning `task_id` and `approval_id`; a wrong task, wrong/stale/expired ticket, or
  second submit is refused before any decision enters the agent loop. The ticket
  is consumed on acceptance, cleared on decisions/Stop/finish/guard drop, and
  `ui_task_stop` closes it immediately. Chat submits the task id and pending
  `approval_id` with the decisions.
- **Expiry:** **BUG-0047 fixed.** Coding approvals previously waited forever.
  `wait_for_approval_gate` now expires after 120 s (the same
  `APPROVAL_TIMEOUT` used by the browser bridge). On expiry nothing executes,
  the ticket is closed, one system transcript entry records the expiry, the
  task finishes with `AgentState::Expired` and persisted status `expired`, and
  the UI clears pending calls. An expired approval cannot be replayed.
- **Rejection:** a mixed batch treats only explicitly approved calls as
  approved; all others are rejected (`rejected by the user`), recorded as
  `NotExecuted` in the ledger and never sent to an executor. A refused/blocked
  command is checked again after approval and still cannot run.
- **Task transfer / stale ownership:** a decision from an older task fails the
  task-id check; a decision from an older batch fails the ticket check. Within a
  run, repeated model call ids receive distinct occurrence keys, so an earlier
  round's decision cannot match a later round.
- **Destructive confirmation:** destructive/always-ask commands still open the
  approval gate in `FullAccess`; the command guard denylist is checked before
  spawning even after approval. Sensitive file mutations remain refused at the
  tool boundary even if someone approved them.
- **No frontend-only bypass:** the backend owns permission mode, risk mapping,
  command guard, sensitive-file policy, path confinement and ticket validation.
  The frontend cannot set approval state; it only submits decisions to
  `ui_approve`. The browser bridge uses the same backend policy with its own
  idempotency ring, decision-once state and 120 s expiry.

### 4.3 Workspace and filesystem safety findings

- `Workspace::resolve` rejects `..`, canonicalizes the deepest existing
  ancestor, requires the result to start with the canonical workspace root and
  rebuilds missing tail components. This blocks absolute outside paths, symlink
  and junction escapes and reserved Windows device names. Tests cover traversal,
  absolute outside paths, symlink escapes (Unix) and workspace identity aliases.
- Every file tool applies the sensitive-file policy to both the typed relative
  name and the resolved target, and content-level detection on file contents and
  diffs. `list_dir`, `glob` and `grep` also filter sensitive targets so metadata
  does not leak names. `grep` skips credential-shaped lines rather than sending
  them to the provider.
- `run_command` confines `cwd` with the same resolver, runs with null stdin and
  hidden console, enforces command guard rules before spawn, clamps timeouts,
  caps output and can withhold credential-straddling output. Cancellation kills
  the process tree on Windows and Unix.
- **Limits found but not changed:** a synchronous file operation cannot be
  interrupted mid-write; an OS-level race between resolve/check and the final
  open is inherent to path-based filesystem operations; `move_file` has no
  preview-baseline guard (destination-exists refusal and before-batch checkpoint
  remain); these are recorded as known limits, not weakened policy.

---

## 5. Task recovery report

- **Startup recovery:** `HistoryStore::recover_running_tasks` scans task
  directories. A `running` record is closed with `status="interrupted"` and an
  `ended_ms`, then one `error`-kind transcript marker states that Neelima closed
  before the task finished, the last step is uncertain and was not replayed.
  Recovery is idempotent: a second pass changes nothing and adds no marker.
- **No automatic repeat:** no provider prompt, tool call, terminal command or
  approval is replayed on startup. The action ledger closes open records through
  `fail_open_for_task`: earlier proposals become not executed and an interrupted
  execution becomes an unknown outcome rather than a fake success.
- **Live failure paths:** `AgentLifecycleGuard::drop` closes any approval ticket,
  triggers the error finish if the loop exited unexpectedly without a terminal
  state, calls `fail_if_running` as a second layer, closes ledger records, clears
  task-active state only for its owned task/session and clears `ActiveAgent` only
  if the slot still belongs to that task. `finish` reports a failed record save
  as `error`, never `done`.
- **Cancellation cleanup:** Stop is checked at the loop top, during provider
  wait, during approval wait, before each tool call, after a tool batch and
  before queuing results. A killed `run_command` is persisted as cancelled with
  its observed exit code and ledger outcome; remaining calls in the same batch
  are skipped (BUG-0048). The UI clears pending approvals and relay prompts on
  every terminal state (BUG-0049), releases composer locks through terminal
  state recognition, and keeps valid task history. NCR-2 already refreshes the
  task mirror on terminal events and refreshes Recent Tasks after successful
  start/continue.
- **Checkpoints and conversations:** baseline and before-batch checkpoints are
  written as transcript `checkpoint` entries linked to the owning task id; the
  in-chat Checkpoints section reads those ids from that conversation's
  transcript. Restore is previewed, explicitly confirmed, backed up and refused
  while a task is active or another checkpoint operation holds the gate.
  Checkpoint entries are no longer rendered as ordinary transcript rows
  (BUG-0051); they remain visible through the Checkpoints section and pane.
- **Background tasks / restart:** `backgroundTaskId` isolates a task running
  while another conversation is viewed; late background events cannot overwrite
  the viewed transcript; its terminal event clears ownership and refreshes the
  history list. Application restart follows the recovery path above.
- **Unverified live path:** a real hard process kill / power loss and real
  desktop restart were not executed in this environment; the state transition is
  covered by unit tests using persisted `running` records and by code review.

---

## 6. Regression tests (NCR-3)

New or strengthened automated checks:

| Area | Test |
| --- | --- |
| Approval ticket binding + single use | `agent::tests::approval_ticket_binds_task_batch_and_is_single_use` |
| Approval timeout vs Stop outcome | `agent::tests::approval_gate_reports_expiry_and_stop` |
| Stop mid-batch skips remaining call and sends no results | `agent_loop_e2e::stop_mid_batch_skips_remaining_calls_and_does_not_send_results` |
| Cancelling a running command (strengthened to wait for the child to start) | `agent_loop_e2e::cancelling_a_running_command_persists_cancelled_status` |
| Startup recovery status is `interrupted` | `history::tests::startup_recovery_marks_only_running_tasks_and_never_replays_them` |
| Frontend approval sends owning task + approval ticket | `ui/tests/chat-jsdom.test.js` approval card test |
| Expired task is terminal, refreshes history and clears pending UI | `ui/tests/conversation-lifecycle-jsdom.test.js` NCR-3 test |
| Persisted state labels are distinct (`Cancelled` / `Interrupted` / `Expired` / `Failed`) | `ui/tests/agent-state.test.js` NCR-3 test + expired terminal set |
| Checkpoints do not render as ordinary transcript rows | `ui/tests/chat-remake-jsdom.test.js` checkpoint section test |
| Task list cancelled label change | `ui/tests/tasks-search-jsdom.test.js` |

Existing failure/security coverage that was exercised by the full suite and
remains green includes: malformed tool arguments (`invalid_tool_args...`,
`malformed_tool_block...`, `a_missing_command_argument...`), unauthorized and
denied operations (approval matrix, denied approval, denylisted command,
sensitive-file and traversal tests), expired/rejected ledger approvals,
concurrent/duplicate requests (single active slot, duplicate transport ids,
reused call id, append dedupe, browser bridge decision-once), provider failures,
command timeout/cancel, checkpoint/save failures, startup interruption and
unexpected task cleanup. Browser extension tests cover the shared bridge path.

### 6.1 Verification results (Windows, cargo/rustc 1.98.1, Node v24.16.0)

| Check | Result |
| --- | --- |
| `npm run test:rust` | **759 passed, 0 failed** (lib 677 + integration 82; 0 doc-tests) |
| `npm run test:ui` | **806 passed, 0 failed** |
| `npm run test:adapters` | passed (83 baseline tests unchanged) |
| `npm run test:extension` | **25 passed, 0 failed** |
| `cd ui && npx tsc --noEmit` | clean |
| `npm --prefix ui run build` | exit 0 |
| `npm run changelog:check` | ok |
| `npm run legal:check` | ok |
| `npm run installer:legal:check` | ok |
| `git diff --check` | exit 0 |

Focused first run: one new UI pure test failed because of a test-harness export
access typo; fixed and the full UI suite then passed. The first Rust e2e run of
the new stop test exposed a test-timing race in an existing cancellation test
(Stop could arrive before the checkpoint snapshot finished); the existing test
was strengthened to wait for the command's own marker file before sending Stop,
then passed. No assertion was weakened to hide a product defect.

**Not tested live:** desktop visual/native run, real hosted/web/local provider
sessions, Ollama/LM Studio runtimes, installer execution, real OS crash/power
loss, non-Windows runtime. Rust e2e uses the headless Tauri manual-provider
harness; frontend tests use jsdom with stubbed Tauri commands.

---

## 7. Bug summary and changed files

### 7.1 Newly confirmed NCR-3 defects (all fixed)

- **BUG-0046** — UI approval decisions were not bound to a task or approval
  batch; stale cross-task/duplicate clicks could enter the active task's
  approval channel. Fixed with a per-batch single-use ticket + owning task id
  checked by `ui_approve`, cleared on decisions/Stop/finish/drop.
- **BUG-0047** — Coding approvals could wait forever and had no expired state.
  Fixed with the shared 120 s timeout, `AgentState::Expired`, persisted
  `expired`, explicit transcript note, and no execution on expiry.
- **BUG-0048** — Stop during a tool batch did not stop remaining calls or prevent
  cancelled tool results from being queued to the provider. Fixed with halted
  checks before the batch, before each call, after the loop and before queuing.
- **BUG-0049** — Terminal task events left pending approval/relay UI state, and
  `expired` was not treated as terminal. Fixed by clearing pending state on all
  terminal states and adding `expired` to terminal sets/UI labels/status bar.
- **BUG-0050** — State labels disagreed with persisted states: cancelled tasks
  read "Interrupted", startup-recovered tasks were persisted as `error` and read
  "Failed", and no explicit Expired state existed. Fixed with distinct
  `cancelled` / `interrupted` / `expired` labels, recovery status `interrupted`,
  and matching frontend filters/terminal lists.
- **BUG-0051** — Checkpoint transcript entries rendered both in the Checkpoints
  section and as ordinary transcript system rows. Fixed by skipping checkpoint
  entries in the transcript row renderer.

Prior BUG-0001…BUG-0045 records were not edited.

### 7.2 Changed source and test files

- **Rust:** `src-tauri/src/agent.rs`, `src-tauri/src/ui.rs`,
  `src-tauri/src/history.rs`, `src-tauri/tests/agent_loop_e2e.rs`.
- **Frontend:** `ui/src/types.ts`, `ui/src/agentState.ts`, `ui/src/tauri.ts`,
  `ui/src/App.tsx`, `ui/src/components/Chat.tsx`, `ui/src/taskStatus.ts`,
  `ui/src/components/TasksPane.tsx`, `ui/src/soundEffects.ts`,
  `ui/src/statusBar.ts`, `ui/src/modeState.ts`.
- **UI tests:** `ui/tests/agent-state.test.js`, `ui/tests/chat-jsdom.test.js`,
  `ui/tests/conversation-lifecycle-jsdom.test.js`,
  `ui/tests/tasks-search-jsdom.test.js`, `ui/tests/chat-remake-jsdom.test.js`.
- **Records:** this report, `BUG_REPORT.md` §18, `NEELIMA_ROADMAP.md` §17,
  `NEELIMA_WORK_DONE_LOG.md` NCR-3 entry.
