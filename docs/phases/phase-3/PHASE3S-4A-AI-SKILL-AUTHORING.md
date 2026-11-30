# Phase 3S-4a — AI Skill Authoring with Strict Isolation

**Status:** **accepted (2026-11-19)** on the implementation report and supplied
evidence. The reviewer did not independently re-execute the tests. The
limitations in §8 are accepted, not waived.
**Date:** 2026-11-18/19
**Scope:** a dedicated, Rust-owned authoring operation that turns a bounded
description into a memory-only local-skill draft. Local and manual providers
only. No web provider, no AI editing of installed skills, no export/import or
detach, no slash-picker change, no workspace authoring.

## 1. What changed

| File | Change |
|---|---|
| `src-tauri/src/skill_author.rs` (new) | `AuthoringSlot` single-flight state, provider allow-list, prompt builder, strict draft parser/validator, posting events, the exclusion policy helpers, 18 unit tests. |
| `src-tauri/src/ui.rs` | Three authoring commands; dedicated `build_authoring_provider`; task start/continue now refuse while authoring is active; authoring start refuses while a task runs. |
| `src-tauri/src/lib.rs` | Registers the module, the three commands and the managed `AuthoringSlot`. |
| `src-tauri/src/providers.rs` | `LocalProvider::new_authoring` (private request registry) and `ManualProvider::new_authoring` (silent), so an authoring exchange never enters the normal request log or Chat relay. |
| `src-tauri/permissions/app.toml` | Grants `ui_skill_author_start`, `ui_skill_author_cancel`, `ui_skill_author_reply` inside the existing main-UI permission set. |
| `ui/src/components/SkillAuthorDialog.tsx` (new) | Dedicated describe → generate → relay → review → explicit-create dialog. |
| `ui/src/components/SkillsPanel.tsx` | **Draft with AI** entry point and the local/manual provider list (Manual relay always available). |
| `ui/src/tauri.ts` | Typed wrappers for the three authoring commands. |
| `ui/src/verde.css` | Authoring dialog/relay/review styles. |
| `ui/tests/skill-author-jsdom.test.js` (new) | Five dialog tests with a stubbed command layer. |
| `package.json` | The new UI test file is part of `test:ui`. |
| `src-tauri/tests/agent_loop_e2e.rs` | Removed a duplicated `#[test]` attribute on the 3S-3 skill-context test; it had registered the same test twice. No test code changed. |

Pre-existing uncommitted work from earlier checkpoints is preserved; the large
diffs in `ui.rs`, `skill_author`-adjacent files and the UI were already in the
worktree before this checkpoint.

## 2. Isolation architecture

The authoring path never constructs `AgentInput`, a `Workspace`/`WorkspaceSlot`,
a checkpoint, a project-context selection, a history task, an active task, an
approval channel, a protocol parser or an action-ledger entry. It reuses only
provider construction, the settings snapshot, cancellation, provider/webview
teardown and the existing local-skill validator/writer.

`AuthoringSlot` owns the whole operation:

- `begin(request_id)` reserves the single slot; a second start is refused.
- `Preparing` → `AwaitingReply`; completion/cancel/error clears the slot.
- `finish(request_id)` only succeeds for the current request, so a late reply
  after cancellation cannot publish a draft.
- `cancel(request_id)` is idempotent for an unknown/stale ID.

Commands (fixed signatures; no frontend mode, tool flag, workspace, output path
or save parameter):

```text
ui_skill_author_start(description, provider_id, request_id) -> { request_id }
ui_skill_author_cancel(request_id)
ui_skill_author_reply(request_id, text)        // manual relay only
```

Events are `evt` payloads with `kind: "skill-authoring"`: `preparing`, `relay`
(prompt), `done` (draft), `error` (message), `cancelled`.

### Serialization with normal tasks

Both directions use one policy, tested once:

- `check_task_start(task_active, authoring)` — a running task wins over the
  authoring message; otherwise an active authoring request refuses task start
  and continuation.
- `check_authoring_start(task_active)` — refuses authoring while a task runs.

The commands call these while holding the active-task lock, and authoring
reserves its slot before releasing that lock, so “task or authoring, never both”
is one atomic decision rather than two preflight checks.

## 3. Provider handling

`build_authoring_provider` accepts only `manual`, `ollama` and `lmstudio`.
Anything else, including every `web:` ID, is refused in Rust before a provider
is constructed. The UI hides web choices, but that is not the boundary.

- Local providers use `LocalProvider::new_authoring` with a private request
  registry, so no ordinary provider request-log entry is created.
- Manual relay uses a silent `ManualProvider`; the exact prompt appears in the
  authoring dialog, and the pasted reply goes through the same parser as every
  other provider.
- No provider-specific structured-output mode is requested. A provider that
  returns prose, an unsupported shape or a fence other than `json` fails the
  contract with an explicit retry error.
- The prompt contains only the drafting rules and the delimited user request; it
  has no workspace path, tree, project context, skills, task history or tool
  names. Native acceptance measured 905 characters and asserted none of those
  leaked.

## 4. Reply contract and validation

The only accepted shape is strict, bounded JSON:

```json
{ "files": { "SKILL.md": "---\nname: …\n---\n…", "references/x.md": "…" } }
```

Validation order:

1. Raw UTF-8 reply > 128 KiB is refused **before** JSON allocation/parsing.
2. A whole-reply fenced `tool` block, or a top-level JSON object shaped like a
   tool message (`tool`/`tool_name`/`tool_use`, no `files`), is refused as a tool
   call. No stripping-and-continuing and no execution.
3. At most one outer ```json fence is stripped; an unterminated fence or any
   other fence language is an error.
4. Strict deserialization: only `files`; exact duplicate keys rejected by a
   custom map visitor; every value must be a string.
5. The shared `skills::validate_local_bundle` runs on the whole map: traversal,
   absolute paths, backslashes, `:` ADS paths, reserved device names (including
   with extensions), trailing dot/space, case-only duplicate paths, reserved
   manifest name, text-only extensions, 50-file / 48 KiB / 256 KiB / 512 KiB
   limits.
6. `SKILL.md` is required and must carry a non-empty frontmatter `name:`.
7. The draft is returned to the UI with `name`/`description` derived from the
   frontmatter. Nothing is written.

A valid draft whose `SKILL.md` merely **documents** tools or includes a fenced
example remains valid: file contents are never keyword-scanned. Native and unit
tests cover both the refusal and the allowed-documentation case.

## 5. Draft lifecycle and explicit save

`Describe → Generate → Review files → Edit → Create skill`.

The draft exists only in the dialog's memory. Closing, cancelling, provider
failure, malformed output, timeout or application restart discards it; no draft
file is written. The only write in the flow is the explicit **Create skill**
action, which calls the existing `ui_skill_local_create` with the complete
reviewed file map. That command re-runs `validate_local_bundle` and uses the
existing atomic writer, so an authoring save is exactly as strict as a manual
one. A failed save leaves the library unchanged and the dialog open.

The dialog shows per-file byte counts, supports editing every generated file,
displays Rust refusals verbatim, requires a discard confirmation for a reviewed
draft, and traps/restores focus like the other Verde dialogs.

## 6. Verification

Commands ran from the repository root on the final source.

| Check | Command | Result |
|---|---|---|
| Focused authoring tests | `node scripts/test-rust.mjs --lib skill_author::` | **18/18 pass**, exit 0 |
| Full Rust suite (sanctioned runner) | `npm run test:rust` | **464 passed, 0 failed**, exit 0: lib 387, `acl_coverage` 2, `action_bridge_e2e` 13, `agent_loop_e2e` 32, `browser_bridge_test` 13, `emit_probe` 1, `full_access_trace` 5, `full_access_ui_smoke` 1, `native_host_contract_doc` 8, `ui_command_acl` 2 |
| Full UI suite | `npm run test:ui` | **420/420 pass**, exit 0 |
| TypeScript | `npx tsc --noEmit` | exit 0 |
| Production build | `npx vite build` | exit 0 |
| Isolated Tauri debug build | `cargo tauri build --debug --no-bundle --config .tmp/3s4a/tauri.conf.json` | exit 0, `guard-binary.js`: **GUARD OK**, 30 MiB |

The 3S-3 test count drops from 33 to 32 because the duplicated `#[test]` had
been registering `selected_skill_context_reaches_the_first_provider_prompt_as_data`
twice; the test itself still runs and passes. This is a test-registration fix,
not a lost assertion.

Coverage includes: valid draft, `json` fence, malformed JSON, unknown fields,
exact duplicate keys, case-only duplicate paths, tool fence, top-level tool
message, ordinary tool documentation, oversized reply, missing `SKILL.md`, empty
`name:`, traversal/absolute/ADS/device/unsupported files, description bounds,
`web:` refusal, single-flight/stale completion, task refusal in both directions.

## 7. Native acceptance

Isolated identifier `com.neelima.3s4aacceptance`, guard-verified binary
(`2026-11-19T14:38:22.800Z`, 30 MiB), disposable WebView2 profile, app library
and Git workspace. The real dialog and real Rust commands were used; the manual
relay supplied the reply, so no model server was required and no mock replaced a
product path.

| Step | Result |
|---|---|
| Open authoring from Settings → Skills | PASS |
| Manual prompt bounded, no workspace/profile path, no tool names | PASS (905 chars) |
| Tool-shaped reply refused; no create | PASS — `provider returned a tool call instead of a skill draft` |
| Valid reply reviewed; library unchanged before Create | PASS — `SKILL.md`, `references/checklist.md`, `data.json` |
| Explicit Create writes exactly one validated local skill | PASS — `native-review`, four files including `.neelima-skill.json`, reviewed edit preserved |
| Cancel discards a memory-only draft | PASS — library and task count unchanged |
| Workspace/Git/settings/request-log side effects | PASS — all hashes/counts unchanged |
| Clean shutdown | PASS — window close signal exited the process; CDP gone |

Evidence: `.tmp/3s4a/acceptance.json`,
`.tmp/3s4a/acceptance-summary.md`, `.tmp/3s4a/review-1280x800.png`,
`.tmp/3s4a/created-skill-1280x800.png`,
`.tmp/3s4a/after-create-settings-1280x800.png`, plus the test/build logs in the
same directory.

### Isolation evidence (real environment)

`isolation-before.json` and `isolation-after.json` were taken around the native
run, and `isolation-result.json` compares them:

- shipping `settings.json`: SHA-256
  `74c379f4ca097b2be7b6f7803d4191e95673029650cd598ad7b2bcbaf8d9d110`,
  same mtime and size before and after;
- shipping app `skills/` remained absent (no skill library was created);
- shipping task history: 113 task metadata hashes unchanged;
- repository worktree: 163 status lines, same status hash;
- comparison result: `{"unchanged": true, "differences": []}`.

Note: the pre-implementation preflight recorded 102 shipping tasks; the count is
113 now. That drift happened before this acceptance run (earlier checkpoints /
real app use), and the before/after snapshot above is the evidence for this
checkpoint. No test in this checkpoint wrote to the shipping profile.

The acceptance harness needed one correction: after reopening the dialog,
`Generate draft` is disabled for a tick while the event listener attaches, and
the first run clicked into that gap. The harness now waits for the control to be
enabled. This was a test race, not a product defect; the complete pass was rerun
from a clean isolated profile afterwards.

## 8. Limitations

- Only local (Ollama/LM Studio) and manual relay providers are supported. Web
  authoring remains deferred to 3S-4b with consent/privacy review.
- Native acceptance used manual relay. The local providers are wired and
  compile, but no live local model was available to exercise them end to end.
- Manual relay shares the 600-second request timeout; a slower paste loses the
  draft and must be restarted.
- Drafts are memory-only by design: closing the dialog or restarting the app
  discards them, and there is no draft recovery.
- Review/editing is bounded to the approved local-bundle limits; the dialog
  loads all generated files at once (bounded by those limits).
- Tool refusal is protocol-shape based, not semantic: a prose reply that
  *describes* a tool without using a tool fence or tool-shaped object is treated
  as an invalid draft, while valid skill documentation discussing tools is
  accepted.
- No export/import, GitHub detach, AI editing of installed skills, workspace
  authoring or slash-picker changes.
- Native timeout/crash no-file behavior is covered by the slot/unit tests and
  the cancel step; no separate native timeout test was run.
- An unrelated intermittent `agent_loop_e2e::stop_command_cancels_a_running_task`
  failure seen in earlier checkpoints did not reproduce here.

## 9. Preserved state

No reset, clean, stash, revert, branch switch, staging, commit or push. All
pre-existing modified/untracked files and every `.tmp/` directory were left in
place. 3R-4B remains accepted; 3R-4E remains partial with its single native
execution-panel item, untouched by this checkpoint.

## 10. Acceptance

3S-4a was **accepted on 2026-11-19** after review of this report and the
supplied evidence. The reviewer confirmed the dedicated-operation architecture,
the Rust-enforced provider allow-list, strict JSON and duplicate-key rejection,
tool-protocol refusal without keyword false positives, memory-only drafts,
explicit creation through the existing validated writer, the no-side-effect
isolation evidence and the regression results. The duplicated E2E test
registration fix was accepted as removal of duplicate execution rather than
reduced coverage. The §8 limitations remain documented and are not acceptance
blockers. No 3S-4b implementation is authorized by this acceptance.
