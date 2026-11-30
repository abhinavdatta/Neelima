# Phase 3R-4A — Mode Selection Architecture Audit

**Checkpoint:** Read-only architecture audit  
**Status:** Inspection complete; implementation not started  
**Decision:** Neelima can support distinct Coding and Study experiences without duplicating its AI provider infrastructure, provided the shared runtime is separated from mode-owned sessions, context, and tool capabilities. The UI mode is a navigation choice, not an authorization boundary.

## 1. Executive answer

Yes. The repository already has a single Tauri process, one Rust-managed provider/agent path, one frontend shell, shared settings, an event channel, and persistent coding task history. Those are a sound foundation for one application with multiple experiences. A mode router and mode-specific surfaces can sit above shared services; there is no architectural need for two installations, provider clients, or startup sequences.

The important caveat is that the current backend is not yet a generic multi-mode AI runtime. `ui_task_start` builds a coding `AgentInput` with a confined `Workspace`, coding context, skills, and the coding tool loop. Study Mode must not call this path with a different label and inherit its file/command capabilities. Reuse the provider selection, transport, streaming/request lifecycle, settings, and common conversation presentation where appropriate; introduce an explicit mode-scoped session/context/tool contract before adding study actions. Enforce that contract in Rust, not only in Preact.

The highest state risk is not provider duplication; it is attaching Coding Mode’s singleton workspace/task/editor/terminal state to a new global `activeMode` and then allowing a screen switch to repurpose or clear it. Keep one long-lived shell and keep each mode’s state under a separate owner. Make mode transitions explicit and safe around active work.

## 2. Inspection and repository preservation

Before source inspection, `git status --short`, tracked diff summary, staged diff summary, and `.tmp/` file count were recorded. Baseline:

- 57 tracked paths modified.
- No staged diff was reported.
- Numerous untracked paths were present, including docs, startup implementation/evidence, tests, UI files, fonts, and temporary artifacts. These belong to the pre-existing worktree and were not treated as audit output.
- `.tmp/` contained 2,548 files according to `rg --files .tmp`.
- Tracked diff summary: 10,298 insertions and 1,494 deletions across 57 files. The patch was reviewed for startup/settings/UI changes relevant to this audit; the staged diff was empty.

This audit does not claim a clean worktree. The existing changes and `.tmp/` evidence are user-owned state and must remain untouched. No builds, tests, generated-output commands, or network requests were run. Only this report is intended as a new file.

## 3. Existing application architecture

Neelima is a single Tauri v2 desktop process. `src-tauri/src/lib.rs` registers the UI command surface and manages shared Rust state: `SettingsStore`, `WorkspaceSlot`, bridge hubs, provider webview state, request registry, action ledger, `HistoryStore`, relay slot, `ActiveAgent`, checkpoint gate, terminal state, adapter state, and startup lifecycle. The main native window contains the `ui` child WebView; the browser/provider surface is a separate, separately controlled WebView.

The frontend is Preact + TypeScript. `ui/src/main.tsx` mounts a single `App`; `App.tsx` owns boot coordination and composes the sidebar, title bar, current content pane, persistent composer, terminal dock, dialogs, announcements, and toasts. Navigation is a `View` union in `ui/src/store.ts` (`chat`, `provider`, `automations`, `marketplace`, `search`, `task`, `files`) rather than a router. `store.ts` is a small process-local observable singleton; its state is in memory and is not a durable session store.

The UI/Rust boundary is a typed wrapper layer in `ui/src/tauri.ts` over Tauri commands and a shared `evt` event. Nearly all UI commands call `guard`, which only accepts the `ui` WebView. The provider WebView receives a much narrower capability surface. This is a useful baseline for application-wide command access control, but it is not per-mode authorization: both future mode surfaces would still be in the same `ui` WebView unless the backend adds mode-aware policy.

`SettingsStore` serializes `settings.json` in the app config directory, validates writes, and uses a temp-file rename. `HistoryStore` persists coding task metadata and transcript JSONL under the app data directory. Workspace roots are canonicalized and `Workspace::resolve` confines path resolution beneath the active workspace. This backend confinement and the approval/action pipeline are important shared security invariants.

## 4. Current startup lifecycle and mode-selection insertion point

Current accepted startup flow (do not redesign it in 3R-4):

1. Tauri creates the dedicated `splash` WebView before synchronous native setup.
2. Rust resolves config/data directories, initializes logging, loads settings, seeds the saved theme, and manages application state.
3. It starts the native-host IPC server and adapter file watcher, registers the emergency-stop hotkey, creates the hidden `main` window and `ui` child WebView.
4. `App` subscribes to `evt` before calling the single `ui_boot` command through `createBootController`.
5. `ui_boot` returns a coherent `BootState`, including settings, workspaces, the opened saved workspace if valid, adapters, providers, coding task list, and warnings. It does not start a provider request and does not persist the workspace on launch.
6. Preact commits the shell/recovery surface, then `ui_startup_handoff` reveals `main` and closes `splash`.

The safest 3R-4 integration point is **after the existing successful `ui_boot` and native handoff**: render a mode-selection route as the initial ready content, or a previously chosen mode according to the approved return-to-start policy. Do not add a second `ui_boot`, create a second native window, or block the handoff on quote/network work. A boot failure remains the existing `BootFailure` path; it is not a mode-selection state.

Current boot does open a saved active workspace in Rust and enumerates the adapter/provider/task state. This is relatively lightweight local state hydration but means workspace opening is currently global to startup, before mode selection. The adapter watcher, native-host server, application event infrastructure, hotkey, and managed agent/history state also start before selection. They are shared/background infrastructure today. Provider WebView creation, actual provider request execution, and terminal PTY creation are demand-oriented; `TerminalPanel` lazily imports xterm and only creates a PTY when shown. Avoid moving lifecycle-critical/security services merely to make the mode screen appear. If later profiling shows setup cost, evaluate lazy initialization separately with lifecycle and shutdown coverage.

## 5. Current state and persistence model

| State | Current owner / persistence | Audit implication |
|---|---|---|
| Theme and custom palette | `SettingsStore` JSON; theme is pre-seeded before UI paint and then applied by `App` | Shared at application level. Keep this global and available on selection and both modes. |
| Workspace catalogue + active workspace ID | `Settings.workspaces` and `active_workspace_id` | The active workspace is coding-oriented today; do not overwrite it with a Study subject/book. |
| Open workspace | Rust `WorkspaceSlot` for this process; `ui_boot` reopens saved active root | Coding-only session context; validate/open when entering Coding Mode if startup behavior is later scoped. |
| Provider profiles/configuration | `Settings.providers`, adapters, and provider WebView state | Shared configuration/runtime; a provider selection preference may be global or per mode, but do not duplicate provider clients. |
| Coding task transcripts | `HistoryStore` files under app data, task metadata includes workspace/provider | Durable coding history, not a generic study-session format. Add mode/type ownership before reusing the same store. |
| Current chat/task/editor/drafts | `ui/src/store.ts`, `App`, and pane-local Preact state; largely process-memory state | Switching views can preserve mounted state today, but app relaunch persistence is not provided for arbitrary drafts. Introduce explicit per-mode state owners. |
| Editor documents and explicit editor context | Global UI store, tagged by workspace; cleared/filtered on workspace change | Coding-specific and intentionally workspace-bound. It must not become Study source context. |
| Terminal PTYs | Rust `TermState` plus `TerminalPanel`; session bound to workspace; app close kills all | Coding-only live resources. Hide/preserve on mode switch; do not kill on ordinary mode selection. Workspace changes currently kill PTYs. |
| Previous navigation | `State.view`, in memory | No durable navigation restoration. Persist a per-mode last view only if it has clear value and validated fallback. |
| Skills | Settings/files and Rust skill/task context paths | Existing skills experience is coding task-oriented; Phase 3S remains separately planned. Do not implicitly expose coding tools/skills in Study Mode. |

`Settings` uses serde defaults for backward-compatible missing fields, but an unrecognized enum value can make the whole JSON deserialization fail; current corruption handling backs up the file and loads defaults. A new mode field must therefore be tolerant of unknown/future values (for example, deserialize to an optional validated string/known value) so a stale mode does not cause a wholesale settings reset. Persist only on a deliberate mode selection or explicit “remember” preference change; do not write on every boot/render.

## 6. Coding Mode dependency map

The existing coding experience is broader than `Chat`:

- **Application shell and navigation:** `ui/src/App.tsx`, `ui/src/store.ts`, `ui/src/components/Sidebar.tsx`, `TitleBar.tsx`, shared UI components. These are tightly coupled to a single global coding shell today.
- **Conversation and agent:** `Chat.tsx`, `Composer.tsx`, event handling in `App.tsx`; Rust `ui_task_start` builds provider/context/skill inputs and starts the `agent` loop. The agent, tools, checkpoint gate, action ledger and approvals are coding-specific.
- **Providers/models:** `ProviderPane.tsx`, `providers.rs`, `webprov.rs`, `request.rs`, `protocol.rs`, adapters and provider WebView. The transport/configuration and request lifecycle are reusable; provider login and browser-specific interactions are not Study UI.
- **Workspace/files/editor:** `FileTree.tsx`, editor helpers/components, Rust `workspace.rs`, `context.rs`, `preview.rs`, `ui_file_*`; `Workspace::resolve` is a security boundary. Reusable document reading primitives may be shared, but project context and write operations are Coding capabilities.
- **Approvals/actions:** `agent.rs`, `action.rs`, `browser_bridge.rs`, `bridge.rs`, `ui_command_acl` and file/command approval UI. Keep backend validation authoritative. Study may need its own narrower action policy rather than borrowing coding approvals wholesale.
- **Terminal:** `TerminalPanel.tsx`, `terminal.rs`, `exec.rs`, workspace-scoped PTYs. Coding-only; do not mount/start it for Study Mode.
- **History:** `history.rs` and history UI. Durable but currently task/transcript semantics are tied to coding runs. A mode discriminator or separate study session repository is needed before sharing storage/UI.

The shell-level `App` is the most tightly coupled integration point: boot, global events, global provider overlay, coding routing, theme, settings, terminal, and chat state all meet there. Keep it as the application host, but have it select mode-owned surface roots/controllers rather than growing one giant conditional component. In future work, audit each event handler for mode ownership; events are currently delivered to one global handler and several coding events update the singleton coding store.

## 7. Study Mode: reusable infrastructure versus new work

**Reusable now (with adaptation):** the configured local/web provider implementations and model settings; request registry and stream transport; generic Preact chat rendering/Markdown/copy affordances; theme tokens and controls; attachment text extraction; file-picker pattern; JSON/settings persistence pattern; common event channel; reusable tabs/panels/dialog primitives.

**Existing but limited:** `ui/src/attachments.ts` supports local extraction from PDF using the already-present `pdfjs-dist` dependency, DOCX via `mammoth`, plus common text/markdown/CSV/JSON. It is bounded by byte/character limits and explicitly does not provide OCR for scanned PDFs. This is prompt attachment extraction, not a textbook library, persistent reader, page/section citations, annotation system, or study document manager. `context.rs` is lexical local workspace context and deliberately rejects opaque PDF/DOCX/image files as project text; that is a coding-context feature, not document-grounded Study retrieval. Existing task history is coding-centric. `rg` found no subject catalogue, question bank, exam mode, study session model, formula/derivation subsystem, or document export workflow. Existing Copy buttons are not a document export system.

**New later-checkpoint capabilities:** subject/book organization; persistent study sources and reader position; indexed/extracted text with page/chunk identity and source citations; study-session records/notes; question-bank schema and authoring/import; exam/study/hybrid workflow state; answer grounding/citation validation; math rendering/derivation quality requirements; document export; and migration/retention controls. These must be explicitly scoped and designed; none should be inferred from PDF attachment support.

## 8. Recommended mode lifecycle and service split

Use one application lifecycle, one provider/model runtime, and a mode router above mode-specific controllers:

1. **Application boot (existing):** settings/theme, application state, startup event subscription, shared provider configuration, required native IPC/security services, and boot recovery. Keep it single-shot.
2. **Mode selection (new, after successful handoff):** fast local render; display Coding and Study choices, remembered-mode affordance, connectivity guidance where useful, and the quote placeholder. Never wait on quote retrieval or a remote provider.
3. **Mode entry:** create/restore the selected mode’s controller and state. Coding initializes/attaches workspace/task/editor/terminal surfaces as needed. Study initializes its own subject/document/session context as those features are implemented. Provider runtime remains shared and demand-driven.
4. **Mode switch:** commit/retain mode-owned state, change the visible surface, and preserve the other mode’s controller/session state. Shared provider requests should have explicit owning session/mode IDs so responses/events route to the owner, not whichever screen happens to be visible.
5. **Return to selection:** a clear switch control. If the current mode has an active run, pending approval, unsaved document, or other non-suspendable operation, ask the user what to do or keep the background session visibly active. Do not silently stop it or reassign its output.
6. **Application shutdown:** continue the existing centralized shutdown/terminal cleanup. Mode-local state must not bypass native cleanup.

Maintain a shared AI layer for provider selection, transport, normalized request lifecycle, streaming, cancellation and provider health. Define a mode-scoped request/session envelope (`mode`, stable session ID, provider/model, context references, allowed capability profile). Keep tool execution as separately registered capability sets: Coding can use its existing workspace-bound tools and approvals; Study starts read-only and gains narrowly designed study tools only when specified. Enforce the mode/session/capability checks in Rust at command and task boundaries; UI hiding is not sufficient.

One `ActiveAgent` currently serializes coding tasks globally. Do not assume it supports parallel tasks or safe pause/resume. Initially, a cross-mode switch can leave a coding task running in the background with its events still associated with Coding Mode, or require an explicit stop/continue decision if background execution is not acceptable. Verify and specify that behavior before implementation. Avoid unmounting stateful components if that causes implicit PTY destruction or drops local drafts.

## 9. Mode persistence and navigation recommendation

Use **both** a persisted last/preferred mode and a session-current mode, with distinct meanings:

- `last_mode` (optional, validated `coding | study`) is persisted only after the user selects a mode. Missing/invalid means no preference and safely shows the selector; invalid data must not reset the remaining settings.
- `active_mode` is session state (initially unset per new process) and controls which mode controller receives UI actions/events. It is never authorization proof.
- Each mode stores its own last route and domain identifiers separately: Coding gets workspace/project, task/conversation, editor context as appropriate; Study gets subject, document and study session when those exist. Keep those values namespaced, not as a shared `active_workspace` field.
- On later launch, present the selection screen with the saved mode clearly offered as the primary “Continue in …” choice and the other mode equally available. This both remembers the prior choice and ensures the user can change modes without digging through settings. If product later prefers automatic resume, make it an explicit policy/setting; do not infer that from the current `active_workspace_id`.
- Persist only on an actual explicit change; avoid per-render writes and same-value settings writes. Do not store ephemeral stream text, pending approvals or live PTYs as if they were recoverable durable state.

First launch should land on mode selection without silently selecting Coding. If there is no workspace, Coding remains selectable and offers the existing workspace picker/empty state. Study may eventually work without a coding project, but should not be represented as functional until its own subject/document setup exists.

## 10. Mode switching and state isolation

Mode switching should change the active surface, not mutate or repurpose the other mode’s state. Keep separate controllers/stores or clearly namespaced slices (`coding.*`, `study.*`); don't reset the global `State` to switch modes. In particular:

- preserve coding conversation/task selection, workspace, editor tabs/drafts, terminal drawer visibility and session, and pending task ownership;
- preserve study subject/document/session selection and unsaved notes separately;
- tag event/request/session ownership and ignore or route late events by stable owner, not current visible mode;
- never redirect a coding tool call to a Study-selected document/subject or vice versa;
- show active background work and pending approvals even if the user switches screens; don't strand an approval;
- require explicit confirmation when a transition would actually stop an active task or discard unsaved work.

Frontend state separation prevents accidental UI cross-contamination; Rust-side validation and workspace confinement prevent authority leakage. Both are required.

## 11. Daily quote service (planned only)

**Recommendation:** put a replaceable quote-source interface behind a small Rust service, with a remotely maintained, versioned HTTPS JSON feed as the preferred source strategy once its ownership, licensing, attribution, privacy and availability have been approved. A managed first-party feed is easier to curate and can provide stable attribution and schema than a random public quote API; it avoids API credentials but introduces an external network destination and operational responsibility. A third-party API is an alternative only after review of its terms, quote provenance, rate limits, privacy and credentials. Do not choose one by integration convenience alone.

The current Rust dependencies already include `reqwest` with Rustls/JSON support, so the implementation may not need another HTTP dependency. However, the crate-level network policy says the app only contacts local model servers and user-loaded provider pages. A quote feed changes that promise. Before any implementation/network request, approve the endpoint and disclose the outbound request; audit CSP/Tauri capabilities and privacy wording. Send no prompt, workspace, account, or identifier—only a simple feed request. No quote network call was made during this audit.

Suggested design:

- `QuoteProvider`/source interface produces a validated record (`text`, optional author, source/title or URL, optional license/attribution, stable ID); selection UI consumes a neutral `DailyQuote` result and knows no endpoint/schema.
- Fetch asynchronously after the selection UI is rendered. One process-wide in-flight request and a persisted local-day attempt marker prevent duplicate requests through rerenders/navigation. At most one scheduled attempt per device-local calendar date; a failed attempt falls back to cache and waits until the next local day (no hidden retry loop). Consider device clock/time-zone changes explicitly; use an atomic, bounded metadata record for recent attempt dates if necessary to prevent clock rollback from violating the daily cap.
- Cache the last valid quote and `last_attempt_local_date` in a small versioned JSON record under app data. Validate size, required text, URL schemes, and attribution fields; atomically replace only after successful validation. Keep the last valid quote if retrieval/parse/validation fails.
- Offline: render cached quote immediately, fetch only if that local date has not been attempted. If no valid cache and fetch fails, omit the quote region without error chrome. A connectivity notice is separate from quote availability.
- Attribution: show exactly the author/source data supplied and validated by the feed; unknown author remains “Unknown”/omitted per source policy, never inferred or invented. Preserve source/license attribution needed by the provider’s terms.
- Use bounded connect/total timeout, response-size limits, HTTPS only, no credentials by default, and sanitized logging. Since the strict daily cap conflicts with retrying after transient failures, schedule the next automatic try the following local day; an explicit refresh control, if ever added, must be product-approved and must not undermine the cap.

This is a design recommendation, not a selected endpoint or implementation decision. The roadmap must call out source/license/privacy approval before 3R-4C. The quote must not block boot, mode selection, or local model use.

## 12. Connectivity guidance

Earlier startup requirements ask the UI to explain when internet is unavailable and offer the choice to connect or use a local model. Do not make an internet test a startup gate or claim “offline” based only on a failed quote request. Prefer an unobtrusive connectivity/provider status evaluated only when relevant; distinguish “no internet” from “provider unavailable.” Keep local Ollama/LM Studio paths available and clearly label the local-model option. A mode-selection status must never disable Coding/Study choices or delay entry. Quote failure is handled by its own cache/fallback behavior.

## 13. Verde themes and screen design constraints

The theme system is already centralized: `verde.css` defines light defaults and dark, pure-dark, and custom variants; `App` applies system/light/dark/custom theme; `theme.ts` validates custom colors; Rust pre-seeds theme before first paint. Build the selection screen inside this themed UI and use Verde variables (`--v-canvas`, `--v-surface`, `--v-ink`, `--v-muted`, `--v-line`, `--v-accent`, typography/radius tokens), not hard-coded palette values. Verify all four variants, system-theme changes, focus/contrast, and narrow supported window sizes. Keep the quote typographically distinct but small, without another large card/decorative container; mode choices should remain the primary hierarchy.

The shared header/switch control should make returning to selection discoverable without becoming a security control. Make keyboard navigation and accessible names clear. The quote region should be optional and must not create empty reserved space when hidden.

## 14. Motion-system proposal

The repository already has Verde motion tokens (`--v-dur-quick: .12s`, `--v-dur-base: .16s`, `--v-ease: cubic-bezier(.2, .6, .3, 1)`) used for control and surface changes. Legacy `styles.css` and splash CSS still contain independent 120–180 ms values, other easing curves, stream/loading animations, and reduced-motion overrides. Use the Verde tokens as the baseline, then consolidate selectively—do not create an animation framework or dependency.

| Interaction | Proposed behavior |
|---|---|
| Hover/focus/pressed controls | 100–120 ms; color/border/opacity, at most a 1 px transform. Focus-visible remains immediate and high-contrast. |
| Dropdown/menu | 120–160 ms; opacity plus 2–4 px translate/scale; no delayed opening. |
| Dialog | 140–180 ms enter, 100–140 ms exit; opacity + small transform; maintain focus trap/restoration and avoid animating expensive shadows/blur. |
| Panel/navigation change | 160–220 ms, opacity and small horizontal/vertical translation only when useful; preserve layout bounds and keep current surface responsive. |
| Mode selection/transition | 180–240 ms; subtle selected-state feedback and a restrained surface crossfade/translation. Avoid full-window zoom, long waits, or delaying input until motion ends. |
| Chat message | No per-message entrance by default; if introduced, 100–140 ms opacity only, and do not animate streamed text chunks. |
| Splash-to-main | Keep the accepted native handoff behavior; no added animation that interferes with readiness, closing, or window lifecycle. |

Use the existing `prefers-reduced-motion` behavior and extend consistently: disable nonessential movement/continuous animation, keep state changes immediate, and never hide focus/selection feedback. Prefer opacity/transform on a small number of composited surfaces; do not animate layout dimensions, large shadows, filters, or `backdrop-filter`. Profile on WebView2 at target window sizes and avoid `will-change` on long-lived/full-screen layers. These are starting tokens for 3R-4D, not a code change in this audit.

## 15. Security, isolation, performance, and lifecycle risks

1. **Mode is not authorization.** Hiding Coding buttons in Study Mode does not revoke registered Tauri commands. Rust must verify a mode/session capability at action boundaries; keep existing UI-WebView label guards, workspace path confinement, approval flow, and browser bridge validation.
2. **Shared global singleton state.** `ActiveAgent`, `WorkspaceSlot`, provider WebView and event handler have global ownership today. A single visible mode can accidentally inherit task/context or receive stale events. Add stable mode/session IDs and routing; audit every event, not only UI navigation.
3. **Unintended task termination or stranded approvals.** Workspace switching currently rejects while a task is active; terminal PTYs are killed when changing workspace and on app close. A mode switch must not be implemented as a workspace switch or unmount that destroys a session. Define active-task/approval behavior before coding.
4. **Settings migration failure.** Unknown serialized mode values can make existing `Settings` deserialization fail and invoke backup/default behavior. Make the new value tolerant and test old/invalid/future settings.
5. **Shared transcript schema ambiguity.** Coding `TaskMeta` and JSONL transcript do not represent subjects, source citations, question banks, or study sessions. Avoid writing Study records as coding tasks without a versioned discriminator and clear data lifecycle.
6. **External quote traffic changes privacy contract.** Third-party destination, metadata, TLS/CSP/allowlist, licensing, source change and failure must be reviewed. Avoid user-identifying query parameters and cache only the minimal record.
7. **Boot overloading.** Fetching quotes, initializing PDF libraries, indexing a study collection, or initializing model clients in `ui_boot` would slow/block the accepted startup path. Defer these to their surface/service and keep quote non-blocking.
8. **Background resource load.** Existing watchers/native host may remain application-wide for integration/security reasons; provider webviews, PTYs, PDF workers/indexes and mode-specific controllers should be demand-loaded only when needed. Measure rather than prematurely moving lifecycle-critical setup.
9. **UI lifetime versus memory.** Keeping both mode trees mounted preserves transient UI state but increases resource use. Better to keep durable/session state in mode-owned controllers and mount only the active surface, with explicit serialization where needed; test unmounting does not kill backend resources.

## 16. Likely future integration files

These are candidates for later checkpoints, not authorization to edit them now:

- **3R-4B:** `ui/src/App.tsx`, `ui/src/store.ts` or new mode/session controller modules, `ui/src/tauri.ts`, `ui/src/types.ts`, `ui/src/components/TitleBar.tsx`, `Sidebar.tsx`, `SettingsModal.tsx`, and new mode selection / mode root components; `src-tauri/src/settings.rs`, `ui.rs`, `lib.rs` command registration and capability tests if persisted mode APIs are needed. Preserve `ui_boot`, `ui_startup_handoff`, splash and `startup.rs` contracts.
- **Coding extraction/ownership:** existing `Chat`, `Composer`, `FileTree`, `TerminalPanel`, `ProviderPane`, coding event reducer in `App.tsx`, and Rust `agent.rs`/`ui.rs`/`history.rs` may need modest boundaries or explicit owner IDs, not a redesign of the coding interface.
- **3R-4C:** new Rust quote source/service/cache module, command/wrapper and tests, plus a small mode-selection quote component. Existing `reqwest` may suffice; capability/network policy must be explicitly checked and approved first.
- **3R-4D:** `ui/src/verde.css`, `styles.css`, `splash.css` only if necessary, mode-selection styles, and `ui/tests/motion-css.test.js`/accessibility tests. Keep accepted splash lifecycle unchanged.
- **3R-4E:** Rust command ACL/ownership tests, settings migration tests, boot/handoff tests, UI route/switch tests, isolated Windows/WebView2 acceptance harness and evidence under its approved scope. Do not reuse/overwrite current `.tmp/` evidence.

Study-specific reader/session/index/export components should be separately scoped once the Study product behavior and data model are approved. No such files are identified as existing implementation.

## 17. Proposed 3R-4B through 3R-4E plan

### 3R-4B — Mode selection UI and state ownership

Implement the post-handoff selection route, first-launch and remembered-mode choices, explicit return/switch control, session-current mode, per-mode state ownership, safe fallback for invalid stored values, and active-task/approval transition behavior. Use shared provider configuration but do not add Study tools/features yet. Acceptance: mode navigation cannot change workspace, lose drafts, redirect events, or weaken Rust command checks; switching needs no restart.

### 3R-4C — Daily quote source and cache

First approve a feed owner/endpoint, content license/attribution requirements, privacy disclosure, external-network policy and failure semantics. Then add provider abstraction, schema validation, one in-flight request, once-per-local-day attempt behavior, versioned atomic app-data cache, offline/invalid-response tests, no-cache graceful hide, and no duplicate requests. Keep UI independent of feed schema and do not block mode selection.

### 3R-4D — Motion system and visual refinement

Consolidate reusable motion tokens from existing Verde values and selected legacy transitions; implement restrained selection/surface transitions; verify reduced motion, keyboard focus and WebView2 performance; validate dark/light/pure-dark/custom themes. Avoid changes to accepted splash start/handoff/shutdown semantics.

### 3R-4E — Native acceptance and regression

Exercise launch → splash → successful boot → mode selection → each mode → switch/return → relaunch preference. Cover no workspace/missing workspace, invalid settings mode, task active/pending approval, late events, offline/local-model path, quote cache/failure, theme variants, shutdown and native window behavior. Run existing targeted regression suites only in a clean, isolated output/profile setup after separately agreeing the test process will not mutate protected evidence or generated outputs.

If the quote feed’s legal/privacy approval is not ready, keep 3R-4C gated; do not put a hardcoded quote list in the meantime.

## 18. Future verification strategy

Add deterministic UI tests for route state, first-run/remembered mode, mode-specific view-state retention, explicit switch confirmation, late event ownership and no mode-specific heavy component mount before selection. Add Rust tests for tolerant settings migration, command capability enforcement, request/session owner validation, workspace isolation, and study-versus-coding tool allowlists. Quote tests should inject a fake source/clock/cache and cover one attempt per local date, single-flight behavior, invalid/unattributed response, timeout/error/offline fallback, cache retention, first-run failure hide, clock/time-zone changes, response bounds, and no-startup blocking. Add UI tests for themes/accessibility and reduced-motion behavior. Native acceptance should verify WebView2 startup/handoff/switch/shutdown without touching production settings or existing `.tmp/` artifacts.

No tests were run in this checkpoint: the request is read-only inspection, and running build/test tooling could write outputs into the heavily modified worktree or `.tmp/` evidence. No network requests were made.

## 19. Inspected files and search scope

Inspected repository status/diff summaries and relevant current diffs; repository structure; `src-tauri/src/lib.rs`, `startup.rs`, `ui.rs`, `settings.rs`, `workspace.rs`, `history.rs`, `native_host.rs`, `agent.rs` and Cargo dependencies; `ui/src/App.tsx`, `boot.ts`, `store.ts`, `tauri.ts`, `theme.ts`, `types.ts`, `attachments.ts`, `workspaceSwitch.ts`, `styles.css`, `verde.css`, `splash.css`, and core components including Sidebar, Chat, Composer, FileTree, TerminalPanel, ProviderPane and TitleBar; package/test scripts, Tauri UI capability files, UI/Rust search hits for mode/study/coding/workspace/project/session/export/PDF, and Phase 3R-1/2/3 documentation. Search confirms “mode” already appears for permission modes and Composer menus, not as a persisted application-level Coding/Study mode.

## 20. Final recommendation

Proceed to implementation planning on the basis that a modular Coding + Study Neelima is feasible with shared AI infrastructure. Keep the existing boot and startup handoff intact; add mode selection after it. Share providers, model configuration, request transport and common presentation primitives, but separate mode-owned session/context state and capability sets, with Rust-enforced authorization and explicit event ownership. Store the remembered mode separately from the session-current mode and from workspace/subject selection. Before coding the quote feature, resolve its outbound-network/privacy and content-attribution approvals. The architecture audit is complete; stop here pending review.
