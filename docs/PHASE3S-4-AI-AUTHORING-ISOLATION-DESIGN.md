# Phase 3S-4 — AI Skill Authoring Isolation Design

**Status:** approved design; implemented in 3S-4a (2026-11-18/19) and awaiting
review. Section 10 records the small places where the implementation differs
from the wording below.
**Date:** 2026-11-18 (implementation notes added 2026-11-19)
**Scope:** a dedicated Rust operation that turns a bounded natural-language
description into a reviewable local skill draft. It cannot execute tools, write
the workspace, create an agent task, or install a skill until the user clicks
Create.

## 1. Approved decisions

| # | Decision | Approved resolution |
|---|---|---|
| 1 | Execution path | Dedicated authoring operation. Do not add a mode flag to `AgentInput` or `agent::run`. |
| 2 | Provider scope | Local and manual providers in 3S-4a. Web providers are rejected in Rust and deferred to 3S-4b with consent/privacy review. |
| 3 | Output contract | Strict, bounded JSON with a `files` map; supports `SKILL.md` and supporting text files. |
| 4 | Draft persistence | Memory only. Cancellation, failure, timeout or restart leaves no partial files or persisted draft. |
| 5 | Concurrency | Serialize authoring against ordinary agent tasks and against a second authoring run. |
| 6 | Limits | 8 KiB description and 128 KiB raw provider reply, plus the existing local bundle limits. |
| 7 | Relay UI | A dedicated authoring relay panel, never the Chat relay card. |
| 8 | Tool responses | Hard refusal of protocol-shaped tool messages. Never strip and continue; never execute. |

Web authoring, export/import, slash-picker changes, AI editing of installed
skills and workspace-level authoring are outside this checkpoint.

## 2. Additional requirements and how this design meets them

| Requirement | Design response |
|---|---|
| Enforce isolation at the Rust boundary | Fixed command signatures and a Rust-owned `AuthoringSlot` state machine. There is no frontend `mode`, `allow_tools`, workspace, or save parameter to flip. Local/manual provider scope is checked in Rust, not just hidden in the UI. |
| Validate the complete output | Strict deserialization with unknown-field and duplicate-key rejection, raw-size check before JSON allocation, `SKILL.md`/`name:` requirement, existing local bundle validator, and revalidation on explicit save. |
| No implicit saving | Generation returns an in-memory draft. Only the explicit **Create skill** action calls `ui_skill_local_create`; closing/cancelling discards the draft. |
| Comprehensive tool refusal without keyword false positives | Reject protocol-shaped replies (top-level tool message or a fenced ```tool block that is not inside a valid draft). Do **not** scan the contents of a valid `SKILL.md` for tool words; documentation may discuss tools. |
| Provider neutrality | No provider-specific structured-output mode or provider-name branching in the parser. Every provider, including manual relay, passes through the same bounded JSON contract and parser. A provider that returns prose fails the contract with an explicit retry error. |

## 3. Why the normal agent path is unsuitable

The audit found that a `no_tools` flag on `agent::run` cannot satisfy the
isolation requirements even if every tool block is rejected:

| Current behaviour | Location | Consequence |
|---|---|---|
| Every task takes a workspace checkpoint before the first send | `src-tauri/src/agent.rs:475` → `checkpoints::snapshot` (`checkpoints.rs:554`: `ensure_repo`, `git add`, commit) | A no-tools task still writes `.neelima` state into the workspace. |
| The task builds a workspace tree and runs project-context selection | `agent.rs:509–548`; `context::select_for` (`context.rs:148`) | Workspace contents can enter the authoring prompt. |
| Every task creates a history record and publishes active-task state | `agent.rs:424`; `ui_task_start` (`ui.rs:2016`) | Authoring becomes a task and participates in stop/task state. |
| A tool call creates an action-ledger record before approval/refusal | `agent.rs:978` → `record_action_begin` (`agent.rs:240`) | Rejecting later still leaves an action entry and can enter approval state. |
| The protocol preamble advertises tools and the workspace tree | `protocol::preamble` (`protocol.rs:452`) | A “no tools” prompt still describes the tool surface. |

A separate operation avoids constructing any of those objects or side effects.
It reuses only `build_provider`, the settings snapshot, cancellation, the managed
provider/webview lifecycle, and the existing local-skill validator/writer.

## 4. Architecture

### 4.1 Rust module and state machine

New module `src-tauri/src/skill_author.rs` owns:

- `AuthoringSlot` — single-flight state and cancellation.
- `AuthoringPhase` — `Idle`, `Preparing`, `AwaitingReply`, `Done` (the last is
  transient until the event is emitted).
- `AuthoringPrompt` — builds the exact provider text.
- `parse_authoring_draft(reply: &str) -> Result<SkillDraft, String>` — pure, no
  I/O, no execution.
- `run_authoring(...)` — one send/wait/parse cycle; clears the slot on every
  exit path.

`SkillDraft`:

```rust
struct SkillDraft {
    name: String,        // parsed from SKILL.md frontmatter
    description: String, // parsed from SKILL.md frontmatter
    files: BTreeMap<String, String>,
}
```

No manifest, timestamp, staging directory, task, transcript, checkpoint or
ledger entry is created before an explicit save.

### 4.2 Commands and events

Commands are registered in `lib.rs` and granted in `permissions/app.toml`;
`ui_command_acl` catches drift.

```text
ui_skill_author_start(provider_id, description, request_id) -> Result<(), String>
ui_skill_author_cancel(request_id) -> Result<(), String>
ui_skill_author_reply(request_id, reply) -> Result<(), String>  // manual only
```

Fixed signatures are the Rust boundary: the frontend cannot pass a mode,
workspace, tool permission, output path, or “save” flag. `AuthoringSlot` rejects
a second start, a reply outside `AwaitingReply`, a reply for a stale request ID,
and cancel after a terminal phase.

Events on `evt`:

```json
{"kind":"skill-authoring","request_id":"…","status":"preparing"}
{"kind":"skill-authoring","request_id":"…","status":"relay","prompt":"…"}
{"kind":"skill-authoring","request_id":"…","status":"done","draft":{…}}
{"kind":"skill-authoring","request_id":"…","status":"error","message":"…"}
{"kind":"skill-authoring","request_id":"…","status":"cancelled"}
```

The UI matches the request ID. Late replies after cancel/error are rejected by
the state machine, not merely hidden.

### 4.3 Provider handling

- Reuse `build_provider` (`ui.rs:2113`) with the settings snapshot and managed
  adapter/webview/relay state.
- **3S-4a accepts only local and manual providers.** A `web:` provider ID is
  rejected in Rust with an explicit “web authoring is not enabled in this
  checkpoint” error. The UI also hides web choices, but Rust is authoritative.
- Local: `send` then `wait_reply` with the authoring cancel `Notify`.
- Manual: `send` emits the exact prompt; the authoring dialog shows it and
  accepts a pasted reply through `ui_skill_author_reply`. The reply is bounded
  and then passed through the same parser as every other provider.
- No provider-specific structured-output option is requested. If a provider
  returns prose, markdown without a JSON object, or an unsupported shape, the
  result is a contract error with a retry message. This is identical for all
  providers and for manual relay.
- On completion, cancellation or error, hide the provider page if it was
  mounted. Authoring does not set the agent task-active flag.

### 4.4 Provider prompt

The exact prompt contains only:

1. A short instruction to draft one Neelima skill.
2. The allowed file rules: Markdown/TXT/JSON/YAML/CSV only; no scripts,
   binaries, manifests, or executable content; `SKILL.md` required with a
   non-empty `name:` frontmatter; existing file/size limits.
3. The user's description, delimited as untrusted data that cannot change the
   output format.
4. The required single JSON object shape.

It contains no workspace tree, file contents, selected skills, tool list, tool
names, approval explanation, project context, or task history. The prompt does
not claim the provider has tools.

### 4.5 Reply contract and validation

Accepted shape:

```json
{
  "files": {
    "SKILL.md": "---\nname: Example\ndescription: …\n---\n…",
    "references/checklist.md": "…"
  }
}
```

Validation order:

1. Reject if the raw UTF-8 reply exceeds 128 KiB **before** any JSON tree or
   file-map allocation.
2. Tool-protocol detection before draft parsing:
   - A trimmed reply that is a fenced ```tool block, or a top-level JSON object
     shaped like a tool message (`tool`/`args`, no `files`), is refused.
   - A reply that is neither a single JSON object nor one outer fenced JSON
     object is a format error; no prose is executed.
   - A valid draft's file **contents are not keyword-scanned**. A `SKILL.md`
     that documents a tool or includes a fenced example remains valid, because
     it is text saved as a skill, not a tool message.
3. Strip at most one outer ```json/``` fence that encloses the entire reply.
4. Deserialize strictly:
   - only the `files` field is allowed;
   - object keys must be unique, including exact duplicates (custom
     duplicate-rejecting map visitor);
   - `files` must be non-empty;
   - every value must be a string.
5. Run the existing `validate_local_bundle` (`skills.rs:933`) on the map:
   traversal, absolute paths, backslashes, `:` ADS paths, Windows device names
   (including with extensions), trailing dot/space, case-only duplicates, the
   reserved manifest name, text-only extensions, 50-file/48 KiB/256 KiB/512 KiB
   limits.
6. Require `SKILL.md` and a non-empty frontmatter `name:`.
7. Derive `name`/`description` from the frontmatter and return `SkillDraft`.
   No directory, manifest, stage, task, transcript or ledger entry is created.

Unknown fields, duplicate keys/paths, malformed JSON, invalid content, and
oversize all fail closed with an actionable error and leave the previous draft
untouched. The same validator runs again on explicit save.

### 4.6 UI flow and no implicit save

Settings → Skills → **New local skill** gains **Draft with AI…**:

1. Describe the skill; choose only a local model or Manual relay.
2. Generate; the dialog shows progress and Cancel. Manual relay shows the exact
   outbound prompt and a reply box in the authoring dialog.
3. On success, open the existing skill editor in a **preview** state with the
   generated name, description and all files. Every file is editable.
4. **Create skill** sends the reviewed file map to the existing
   `ui_skill_local_create` (atomic, validated, no overwrite).
5. Closing or cancelling discards the draft (with a discard confirmation if a
   draft is already visible). Restarting the app also leaves no draft.

There is no generation-time call to `ui_skill_local_create`, no auto-save, no
app-data draft file, and no path from the authoring dialog to `ui_task_start`.

### 4.7 Serialization with ordinary tasks

- Authoring start refuses while `ActiveAgent` has a running task.
- `ui_task_start` and `ui_task_continue` refuse while an authoring request is
  active, with a “finish or cancel the skill draft first” message.
- Only one authoring request may be active at a time.
- This avoids competing for the webview/provider session or a local model while
  preserving the existing task and approval behavior unchanged.

## 5. Security invariants

| Invariant | Enforcement | Failure behaviour |
|---|---|---|
| No workspace write | No `Workspace`/`WorkspaceSlot`, checkpoint or context code in the authoring module. A no-side-effect test hashes the workspace and `.git` before/after success, failure, cancellation and tool refusal. | Error; workspace and Git state unchanged. |
| No task/history | No `AgentInput` or `HistoryStore` use. Task directory count unchanged. | Error; no task record. |
| No tool execution or approval | No `protocol::parse_reply`, `tools::execute`, approval channel or `record_action_begin`; protocol-shaped replies are refused as text. | Refusal; ledger and approval counts unchanged. |
| Rust owns authoring state | Fixed commands, `AuthoringSlot` phase checks, request-ID matching; no frontend mode/permission/output-path parameter. | Stale or illegal transition rejected. |
| No permission/settings change | No `SettingsStore::patch`; provider selection is read-only. | Error only. |
| No implicit install | Draft is memory-only; explicit create only. | No directory appears. |
| Path safety | Existing `valid_relative_path` and `validate_local_bundle` at draft and save. | Refusal; draft remains editable. |
| Bounded work | 8 KiB description, 128 KiB reply checked before JSON allocation; existing bundle caps; provider timeout. | Bound error; no draft. |
| Data minimization | No workspace/tree/context/skills in the prompt; manual prompt is shown verbatim before sending. | User sees exactly what is sent. |
| Cancellation/restart | `Notify` cancels wait; slot cleared; late replies rejected; no draft persistence. | No files; draft lost by design. |

### Threat model

| Threat | Result |
|---|---|
| Model emits a ```tool block, shell command, or “write this file” | If it is the reply shape, refused before parsing; if it is text inside a valid skill file, it is stored as untrusted documentation and cannot execute. |
| Model returns a tool-shaped JSON object | Rejected by strict top-level schema; no executor exists. |
| Model outputs traversal/absolute/ADS/device/case-colliding paths | Rejected by the shared local validator; nothing is written. |
| User description contains prompt injection | It is delimited data; there is no workspace handle or tool surface to abuse. |
| Skill content discusses tools | Allowed as documentation; no keyword-based false positive. |
| Provider returns unsupported prose | Contract error; no fallback concatenation or execution. |
| Web provider would receive the description | Blocked entirely in 3S-4a; deferred to a consent-reviewed 3S-4b. |
| Concurrent task/authoring | Both directions refuse; one provider/session owner at a time. |
| Late reply after cancel | Request-ID and phase checks reject it. |
| Crash mid-generation | Nothing was written; draft is lost. |

## 6. Testing strategy

### Rust unit tests (`skill_author`)

- Valid JSON draft with `SKILL.md` and a supporting reference file.
- One outer fenced JSON accepted; malformed/multiple/embedded prose rejected.
- Top-level tool-shaped JSON and a whole-reply ```tool fence rejected.
- A valid draft whose `SKILL.md` documents tools/fences is accepted.
- Oversize description and oversize reply rejected before JSON parsing.
- Unknown top-level fields, duplicate exact keys, duplicate paths and
  case-only duplicate paths rejected.
- Missing/empty `files`, missing `SKILL.md`, missing frontmatter `name:`.
- Traversal, absolute path, backslash, `:`, `CON.txt`, trailing dot/space,
  non-text extension rejected.
- 51 files and over-cap content rejected.
- Every rejection returns no draft and performs no I/O.

### Rust integration / no-side-effect tests

- Headless Tauri app with temp workspace and history, manual provider:
  - success → workspace recursive hash, Git status/log, action-ledger snapshot
    and history task count unchanged; no `.neelima` checkpoint; no approval
    event; exactly one draft returned.
  - tool-shaped reply → same invariants plus explicit refusal.
  - cancel and timeout → no draft, no files, slot cleared, late reply rejected.
  - explicit save → exactly one local skill, exact bytes, `origin=local`, and
    the existing validator accepted the reviewed map.
  - authoring while a task is active and task start while authoring is active
    both refuse.
- `ui_command_acl` covers registration and capability grants.
- Prompt snapshot contains no tool names, workspace root, tree, selected skills
  or context block.

### UI tests (jsdom, stubbed command layer)

- Generate → preview → no `skillLocalCreate` call until **Create skill**.
- Create sends the exact reviewed file map; cancel/close never calls it.
- Manual relay panel shows the prompt and accepts a reply; same parser errors.
- Web providers are absent/disabled in the picker.
- Contract/tool-refusal errors are shown verbatim; the draft remains editable.
- Existing manual create, editor save, and skill list behavior unchanged.

### Native isolated acceptance

Reuse the existing isolated identifier, guard-verified binary, disposable
workspace and manual relay:

1. Request a skill; inspect the exact outbound prompt.
2. Paste a valid JSON draft; preview; verify the skill library is still empty
   and the workspace/Git/ledger/task counts are unchanged.
3. Save; verify exact files, manifest hash and one new skill.
4. Repeat with a tool-shaped reply and a traversal path; verify refusal, no
   library/workspace change, no task and no approval.
5. Cancel a generation; verify no draft/files and a late reply is ignored.
6. Confirm shipping profile untouched and stop the isolated process.

## 7. Implementation stages

| Stage | Content |
|---|---|
| 3S-4a (this checkpoint) | `skill_author` module, strict parser/validator, commands and state machine, local + manual providers, dedicated editor UI/preview, explicit create, no-side-effect tests, isolated native acceptance. |
| 3S-4b (deferred) | Web provider consent and lifecycle; not part of 3S-4a. |
| 3S-5+ | Detach, export/import and other roadmap work, unchanged. |

No web provider, AI editing, workspace authoring, export/import, slash-picker
changes or dependency additions are part of 3S-4a.

## 8. Open questions

None at the architecture level. Remaining choices are presentation details
(dialog copy, file-tab layout, provider label) that do not change the isolation
boundary and can be settled during implementation review.

## 9. Acceptance criteria

- A valid draft can be generated, reviewed and edited entirely in memory.
- No workspace file, `.neelima` checkpoint, Git state, history task,
  action-ledger record, approval prompt, permission value or installed skill
  changes during generation, failure, timeout, cancellation or tool refusal.
- A tool-shaped reply is refused; ordinary tool documentation inside a valid
  `SKILL.md` is accepted.
- The same parser/validator is used for local and manual providers, and web
  authoring is refused in Rust.
- The user must click **Create skill** for any file to appear; exactly one
  validated local skill is created and no existing skill is overwritten.
- Existing local create/edit/save, GitHub update preservation, composer skills,
  task start/continue and the ACL suite remain green.
- Native manual-relay acceptance demonstrates success, tool refusal,
  cancellation and unchanged workspace/ledger/task state.

## 10. Implementation notes (3S-4a)

- Provider construction uses a dedicated `build_authoring_provider`, not the
  normal `build_provider`: it has no web branch, adapter state, bridge hub or
  webview handle. Local providers use a private request registry and the manual
  provider is silent, so an authoring exchange never appears in
  `ui_request_log` or the Chat relay card.
- `AuthoringPhase` stores only `Preparing` and `AwaitingReply`; idle is the
  absence of a request and completion is one terminal event. No transient
  terminal state is retained.
- `ui_skill_author_start` returns `{ "request_id": … }`.
- Review happens in the dedicated authoring dialog described in §4.6, not in
  the manual local-skill editor. Every generated file is editable there, and
  only **Create skill** calls the existing `ui_skill_local_create`.
- The task/authoring exclusion policy lives in `check_task_start` and
  `check_authoring_start`, so both directions are unit-tested rather than only
  checked inline at the command sites.
- An authoring request times out after 600 s; manual relay shares that bound.
