# CI-2 initiative — Existing Chat UI Architecture Audit (Gate B, read-only)

**Date:** 2026-12-22
**Initiative:** Neelima Conversational Interface 2.0 — Unified Hybrid Chat Experience
(`NEELIMA_ROADMAP.md` §12)
**Status:** read-only architecture audit produced for Gate B. It authorizes nothing and
starts no milestone. Line numbers refer to the uncommitted working tree as inspected on
2026-12-22 and will drift as the tree changes.

**Method.** Static inspection of `ui/src/**` and the relevant `src-tauri/src/**` modules
(chat surfaces, rendering engine, event and authorization contracts, motion/theme system,
tests). Before publishing, the following key claims were re-verified by hand against the
sources: `TranscriptEntry` (`ui/src/types.ts:143`, `kind: string`), `AgentEvent`
(`src-tauri/src/agent.rs`, `kind: String` envelope), `UNAVAILABLE_THEME_STYLES`
(`ui/src/themeStyle.ts:15`), the `Entry` dispatcher and the `ApprovalCard` (L238),
`BridgeApprovalCard` (L290), `ProviderWaitCard` (L330) and `StreamPreview` (L385)
components in `ui/src/components/Chat.tsx`, the consumers of `ChatMarkdown.tsx`
(only `LegalPane.tsx` in production), and the absence of component-level `memo()` in
`ui/src`. No build or test run was made because no application file was changed; test
suites are cited as they exist in the tree, not re-run.

---

## 1. Chat surfaces inventory

| Component | Size | Role | Duplicate rendering? |
| --- | --- | --- | --- |
| `ui/src/components/Chat.tsx` | 444 L | Main transcript: `Entry` dispatcher (L111–216) renders `user_prompt` bubbles, `assistant` via RichMessage (L142), `tool_calls` as `<details>` cards (L149–186), `checkpoint`/`done`/`error`/`system` rows, `VerdictCard` (L200), continuation-preamble collapse (L204), plus `ApprovalCard` (L238), `BridgeApprovalCard` (L290), `ProviderWaitCard` (L330), `StreamPreview` (L385), `RelayCard` (L407). Also hosts the read-only history view (`view === "task"`, L68). | Owns all *structural* cards; message content delegated to the rich engine. |
| `ui/src/components/ChatMarkdown.tsx` | 114 L | Legacy block renderer over the same parser (`parseMarkdown`, L98). | **Yes — second renderer.** Only production consumer is `LegalPane.tsx:75`; the header comment in Chat.tsx (L10) confirms "Legacy ChatMarkdown remains only for the Legal pane." |
| `ui/src/components/Composer.tsx` | 1020 L | Input capsule: menus (project/mode/ideas/provider/editor), slash skills, attachments, editor context, optimistic echo, send lock. See §5. | Own composer; Study has an independent one. |
| `ui/src/components/VerdictCard.tsx` | 59 L | Execution-check verdict card fed by `ui/src/verdict.ts` parsing of `system` transcript text ("Execution check: " prefix, `verdict.ts:29`). | Unique. |
| `ui/src/rich/RichMessage.tsx` | 1101 L | Shared rich renderer: markdown/AST, code highlight, math (`MathView` L457), sanitized SVG (L582), sandboxed HTML artifacts (`SafeHtmlFrame` L513), link cards (L831), tables/charts (L888, L909–1079), image galleries + shared lightbox (`openLightbox` L632, `ImageLightboxHost` L637), attachments (L1081). | Single engine; consumed by 5 surfaces. |
| `ui/src/components/StudyMode.tsx` | 1928 L | Study Mode orchestrator (desktop + mobile routes, provider plumbing, `ask()` at L912 → `cmd.studyAsk` L996; listens to the shared `evt` channel at L647). Delegates chat rendering. | Orchestration only. |
| `ui/src/study/StudyAside.tsx` | 563 L | Desktop Study chat transcript; user bubbles plain text, assistant via `RichMessage` (L270, `source:"assistant"`). | Duplicates bubble/card CSS conventions of Chat.tsx. |
| `ui/src/study/mobile/StudyMobileChat.tsx` | 412 L | Full-screen mobile conversation: transcript log, draft/scroll memory, its own composer (textarea, model picker, stop/send, document sheet). Assistant via `RichMessage` (L199). | **Yes — reimplements composer + transcript scrolling independently** (sticky-bottom logic L84–111 duplicates Chat.tsx:33–43). |
| `ui/src/study/StudyDocumentView.tsx` | 915 L | Document pages rendered through `RichMessage` `source:"document"` (L681). | Uses the shared engine. |
| `ui/src/components/LiveCodingPane.tsx` | 288 L | Coding-mode streaming pane (separate `live-code` event, own state machine); stream rendered via `RichMessage` (L251); staged-file diffs rendered as its own `<pre>` diff list (L274–280). | Own diff rendering, distinct from `DiffModal`. |
| `ui/src/components/ExecutionHistory.tsx` | 136 L | Tool-call history rows derived from `s.entries` via `collectExecutions` — reuses transcript `tool_calls` records. | Reuses data, own row UI. |
| `ui/src/components/DiffModal.tsx` | 190 L | Diff review (CodeMirror `@codemirror/merge`, lazily imported L60–63); also the apply-confirmation for native editor saves. | Unique. |
| `ui/src/components/ContextPicker.tsx` | 77 L | Project-context inspector in the composer (backend metadata + per-file veto). | Unique. |
| `ui/src/components/BoundedPre.tsx` | 44 L | Output/args capping used by Chat + approval cards. | Shared helper. |
| Lightbox | — | `ImageLightboxHost` mounted once at app root (`App.tsx:14`). | Shared. |

Other conversation-adjacent views: `Sidebar.tsx` (603 L, recent conversations list, opens
via `openConversation` L37–40), `TasksPane.tsx` (322 L), `SearchPane.tsx`,
`CheckpointsPane.tsx`.

## 2. Shared rendering engine

**One parser, one rich engine, plus one legacy renderer.**

- Parser: `ui/src/chatMarkdown.ts` (359 L) — deliberate subset, `MARKDOWN_MAX_CHARS = 200_000`, returns `MarkdownBlock[]` AST with a `tooLarge` flag; "no HTML parsing and no innerHTML anywhere" (header L1–11).
- Engine: `ui/src/rich/` — `types.ts` (361 L, `RICH_SCHEMA_VERSION=1`, `RichBlock` union L88–100, `NormalizedMessage` L102, `normalizeAssistantMessage` L252, `normalizeUserMessage` L317, `normalizeStoredMessage` L339, deterministic `blockId` L150), `RichMessage.tsx` (renderer), `highlight.ts` (139 L, dependency-free tokenizer, cap 100k), `sanitize.ts` (144 L, SVG allow-list rebuild, caps 200k chars / 2500 nodes / depth 48), `rich.css`.
- Pipeline for one assistant message: raw text → `parseMarkdown(text,{media:true})` (`types.ts:255`) → special code-fence promotion (`svg` → sanitized SVG block L265; `html-artifact` L269; `chart`/`chart-json` → `parseChartSpec` L273; `math`/`latex`/`tex` L280; `$$…$$` display-math paragraphs L289; lone-URL → link card L296) → `RichBlockView` per block (`RichMessage.tsx:141`) → Preact DOM. HTML artifacts render in a sandboxed iframe with a generated CSP (`artifactDocument` L504–510, `sandbox` L519).

Paths per surface:

- **(a) Main chat:** `Chat.tsx:142` renders `<RichMessage text={e.text} …/>`; user bubbles are plain text nodes (`bubble-text` L131) with session-only pasted images (`userImageEcho.ts`, keyed by exact prompt text).
- **(b) Coding mode chat:** `LiveCodingPane.tsx:251` — same engine with the `streaming` prop; staged diffs use its own hand-rolled diff renderer (L274–280), not shared with `DiffModal`.
- **(c) Study mode:** desktop `StudyAside.tsx:270` and mobile `StudyMobileChat.tsx:199` — same engine, distinct message models (§3). Documents: `StudyDocumentView.tsx:681` with `source:"document"`.
- **(d) History views:** `view === "task"` renders the same `Chat` component read-only (`Chat.tsx:68`); `ExecutionHistory`/`TasksPane` derive from the same `TranscriptEntry[]`. Sidebar/Tasks/Search load merged histories via `conversations.ts:openConversation` → `cmd.historyConversation` (`ui_history_open_conversation`, `history.rs:147 ConversationTranscript`).

**Divergences/duplication.** (1) `ChatMarkdown.tsx` is a complete second block renderer kept only for the Legal pane. (2) User-bubble rendering (plain text + images) is implemented separately in Chat.tsx and both Study surfaces. (3) Backend-side text normalization exists independently in `src-tauri/src/adapter_runtime.js` (`restoreFlattenedToolFences` L873, applied at L934) — the UI never sees it. (4) Three different streaming presentations: `StreamPreview` (Chat), typing-dots (StudyMobileChat L205–210), inline `streaming` prop (LiveCoding/StudyAside).

## 3. Message and event data model

**Frontend types** (`ui/src/types.ts`):

- `TranscriptEntry` (L143): `{ id, ts, kind: string, text, calls: CallRecord[], diff?, injection_warning?, pending? }` — **`kind` is a free `string`**, not a discriminated union. `pending` is a frontend-only optimistic-echo marker (L146–150).
- `CallRecord` (L127), `PendingCall` (L152, adds `risk` + `diff`), `TaskMeta` (L157), `DiffInfo` (L134), `AgentState` union (L169): `idle | waiting_for_ai | parsing | awaiting_approval | executing | done | error | cancelled`.
- Store `State` (`ui/src/store.ts:35`): `entries`, `agentState`, `streamText`, `pendingCalls`, `commandChunks`, `relayOutbound`, `bridgeApproval`, `providerRequest`, `runtimeNotice` — a single flat observable store (no external library; `setState` L193, `useStore` L215 forces re-render of every subscriber).

**Rust payloads** — single Tauri event channel `"evt"` (`agent.rs:27 pub const EVT`):

- `AgentEvent` struct (`agent.rs:55`): `{ kind, state?, task_id?, entry?, pending_calls?, text? }` — one untyped envelope for everything.
- Kinds emitted by `agent.rs`: `transcript` (L533, L1799), `agent-state` (L698, L1822, L1849), `approval-request` (L1028, bundled with `AgentState::AwaitingApproval` and `pending_calls` JSON objects `{id, tool, args, risk, diff?}` L1017–1023), `command-output` (L1200), `error` (L1789). `task-started` is emitted in `ui.rs` (handled `App.tsx:644`). Transcript entry kinds persisted in `history.rs TranscriptEntry` (L70–82): `user_prompt`, `assistant`, `tool_calls`, `checkpoint`, `done`, `error`, `system` (constructed in `agent.rs`/`history.rs`, e.g. `history.rs:698`).
- Other channels: `providers.rs`/`webprov.rs` emit `assistant-stream` / `assistant-partial` / `provider-request-state` / `provider-login-*` / `human-verification-required` / `session-expired` (all consumed in `App.handleEvent` L714–896); `browser_bridge.rs:503` emits `bridge-approval-request`; `live_coding.rs` emits `live-code` (own listener in LiveCodingPane); `terminal.rs:143/152` `term-data`/`term-exit`; `skill_author.rs:1014` `skill-authoring`; splash `startup-status` (`ui.rs:288`).
- Frontend dispatch: one loosely typed dispatcher `handleEvent(p: any)` (`App.tsx:635–902`) with task-scoped gating and an `earlyTaskEvents` buffer (L663–683).

**Thinking/agent-activity vs messages.** There are **no thinking/reasoning events** (only a model-config hint `ModelRef.thinking`, `settings.rs:416`). Agent activity is conveyed as (i) `agentState` transitions driving separate cards (`ProviderWaitCard`, stop pill), (ii) `tool_calls` transcript entries rendered as structural cards, (iii) `system` entries (checkpoints, verdicts). Streaming text lives in `streamText` and is merged into the transcript only when the final `assistant` entry arrives (`App.tsx:787` clears `streamText`). Cards and bubbles are sibling DOM elements in `Chat`, not one typed message stream.

**Study Mode has a separate data model:** `ui/src/study/studyData.ts` (`StudyConversation`, messages `{role, text, failed}`) persisted via `studyStore.ts` (readStudyData/writeStudyData), not via `history.rs`; the Rust side is `ui_study_ask` (`ui.rs:3247`) with `StudyAskDocument/StudyAskScreenshot/StudyAskTurn` and character caps (L3179–3182). `ui/src/study/studyChat.ts` builds `StudyTurn[]` history (max 20 turns; Rust `STUDY_HISTORY_TURNS` `ui.rs:3182`).

## 4. Permission / approval flow

- **Request path.** Rust decides via `tool_needs_approval` (`agent.rs:237` — `CommandGuard.needs_ask` for commands plus `action::approval_required(risk_of_tool(tool), permission_mode)`), sets `AwaitingApproval`, emits `approval-request` with `pending_calls` (`agent.rs:1025–1035`). Preview baselines are snapshotted per call for CP6 write verification (L993–1016).
- **UI element.** `App.tsx:790` gates acceptance with the pure rule `shouldAcceptApprovalEvent` (`approvalLifecycle.ts:84` — a queue is accepted only bundled with `awaiting_approval` or while state is `awaiting_approval/executing`) → `store.pendingCalls` → `ApprovalCard` (`Chat.tsx:238`).
- **Actions.** Per-item Approve/Reject (local `choices` state), Approve all / Reject all, then a single **Submit decisions** → `cmd.approve(decisions)` (`tauri.ts:257`) → `ui_approve` (`ui.rs:3643`) → `AgentCommand::Approve` over an mpsc channel into the agent loop (`agent.rs:448`, consumed L1036–1064; unapproved defaults to *false*). **No "allow once / always" per call exists.** Persistent policy is only `settings.permission_mode` (`ask_all | ask_writes | full_access`, `types.ts:90`) plus `command_allow`/`command_deny` lists (no UI editor found in `SettingsModal.tsx`).
- **Persistence across restart.** None for individual approvals — `pendingCalls` is session store state, cleared by `resetTask` (`store.ts:251`); transcripts record decisions only as outcomes.
- **Stale lifecycle.** `Chat.tsx:53–65` runs a 400 ms sweep that clears `pendingCalls` when no longer decidable; classification rules in `approvalLifecycle.ts` (`classifyApprovalElement` L48, `pruneApprovalCards` L98 — DOM-level removal keyed on `textContent` markers, `TERMINAL_TEXT_MARKERS` L20). Late-queue events produce a warning toast (`App.tsx:800–805`).
- **Bridge approvals** are a deliberately separate lifecycle: `bridge-approval-request` → `BridgeApprovalCard` (`Chat.tsx:290`) → `browser_bridge_decide` (`tauri.ts:258`), 2-minute timeout (UI copy L324).
- **Accessibility.** `ApprovalAnnouncer.tsx` (hidden twin `aria-live` regions, dedupe by call id) + `approvalAnnouncements.ts` (bounded, argument-free sentences).
- **Round-trip.** Yes — approvals always go through `ui_approve` (permission `allow-ui-approve` in `src-tauri/permissions/autogenerated/ui_approve.toml`); the UI never executes tools. Diffs: "View diff"/"Preview diff" open `DiffModal` via `ui_diff_get` (`tauri.ts:296`) or an in-card preview with an `apply` callback (`Chat.tsx:272`, `DiffModal.tsx:43–47`). Native OS dialogs in `confirm.rs` are the *context-consent* path (`compose(Report)` L204, `wait_for_native` timeout L391–413), separate from tool approvals.

## 5. Composer capabilities (`ui/src/components/Composer.tsx`, 1020 L)

- Provider selection: `capsule-provider` chip (L856), `loadProviderMenu` (L913), `ProviderMenu` (L990).
- Permission-mode menu: `ModeMenu` (L980), `applyMode` → `cmd.settingsSet` (L900–908).
- Prompt starters: `IdeasMenu` (L939).
- Skills: slash picker `slashTokenAt`/`slash-skill-picker` listbox (L742) + `prompt-skill-chips` (L766); `MAX_TASK_SKILLS = 8` (`composerSkills.ts:11`); keyboard nav in `onComposerKeyDown` (Escape/arrows/Enter-Tab).
- Attachments: file input accept list (L837), `validateAttachment`/`extractAttachmentText` (`attachments.ts`), stored via `cmd.attachmentStore` (L441), inline previews/removal (L809–817).
- Editor context: `EditorContextMenu` (L959), `MAX_EDITOR_CONTEXT_ITEMS`, one-shot attachments cleared after send (`store.ts:105–108`).
- Project context: `ContextPicker` + consent flow `cmd.contextPreview` → `cmd.contextConfirm` (L561–568).
- Send/Stop: `send-btn` (L873) / stop button calling `cmd.taskStop` (L867); Enter submits with an IME guard (`isComposing || keyCode 229`); Ctrl+Enter also submits.
- Continuation: `taskContinue` vs `taskStart` (L591–592) with a request-id handshake (`taskStartPending`/`taskStartRequestId`), continuation placeholder (L802).
- Optimistic echo with negative ids (L28–31); external-provider consent dialogs for skills/attachments/editor-context (L578–590); re-entrancy `sendLock` (L556+).

## 6. Lifecycle and state

- **Switching.** One-conversation-one-record model (`ui/src/conversations.ts` header; `groupConversations` L43 collapses legacy multi-record groups). All history surfaces route through `openConversation` → `cmd.historyConversation` (`conversations.ts:77–97`; `history.rs:147 ConversationTranscript`). `Sidebar.tsx:40` sets `entries`/`openTask` read-only (`view:"chat"` with `taskId:null`).
- **Restart.** Transcripts are append-only JSONL per task dir (`history.rs:359 transcript.jsonl`; `meta.json` L176/252); `next_id` recovered via `last_transcript_entry_id` (L157); `append_once` dedupe (L354).
- **Streaming/interruption.** `assistant-stream` appends (cap 12 000 chars, `App.tsx:721`), `assistant-partial` replaces the tail; both are validated against `providerRequest.requestId` (`reduceStreamEvent`, `providerStatus.ts`). Stop: `ui_task_stop` (`ui.rs:3470`); stop during approval is handled in the agent `select!` (`agent.rs:1038–1043`).
- **Dedup/reconciliation.** Transcript events are deduped by `id+ts` (`App.tsx:782,785`); the optimistic echo (`pending:true`, negative ids) is swapped for the persisted entry by exact `kind+text` match (L773–781). Task-scoped events are buffered in `earlyTaskEvents` (max 128, L680) until `task-started` confirms the request id (L644–661).
- **"Flattened tool fences"** are restored on the **Rust side** inside `adapter_runtime.js` (`restoreFlattenedToolFences` L873 → serialized assistant text L934); test `src-tauri/tests/restore-flattened-tool-fences.test.js` extracts and exercises the shipped functions (L27–48). The UI has no equivalent logic.
- Mounted contract tests: `ui/tests/conversation-lifecycle-jsdom.test.js` (echo, continue-vs-start, double-Enter guard, reconciliation, legacy grouping — header L1–15).

## 7. Motion / animation / theme system

- **Motion contract:** `ui/src/motion/motionConfig.ts` — single source of durations (`instant/fast/normal/slow`), easings, springs; `motionPresets.ts`, `spring.ts`, `motionUtils.ts` (enter/exit/cancel, `reducedMotionEnabled` L27), `useMotion.ts` (`useReducedMotion` L15 listens to `prefers-reduced-motion` **and** a `data-motion-reduced` root attribute via MutationObserver L29–35; `usePresence` L67; `useSelectionIndicator` L105), `motion.css` (721 L universal contract; kill-switch `@media (prefers-reduced-motion: reduce)` L674 and `:root[data-motion-reduced="true"]` L700–718). Dev-only lab: `MotionLab.tsx` (801 L, "not a product surface", L1–5) + `labUnlock.ts` + `motion/audit.ts`; the lab can simulate reduced motion (`MotionLab.tsx:743`).
- **Scattered reduced-motion CSS:** `styles.css:1671/1981/2009`, `themeStyles.css:183/439/933/1271` — outside the motion module.
- **Themes/tokens:** `themeStyle.ts` — `THEME_STYLES` (material_you, expressive_you, material_ui, liquid_glass); **expressive_you / material_ui / liquid_glass are withdrawn** (`UNAVAILABLE_THEME_STYLES` L15; only `material_you` renders). `DESIGN_TOKEN_FAMILIES` (L68–79) names the CSS custom-property families (color/typography/spacing/radius/elevation/blur/…); actual values live in `themeStyles.css`/`verde.css` (Verde "Emerald on porcelain", `docs/design-system/DESIGN.md` §1). Theme modes: `light | dark | pure_dark | system | custom` (`types.ts:15`). Palette: `refreshedPalette.ts` (622 L, nine fixed colours, curated combos, light/dark derivation).
- **Liquid Glass primitives:** `LiquidGlassLayer.tsx` (10 L decorative `<liquid-glass>` custom element) + `liquidGlass.ts` lazy `import("@shayxo.dev/liquidglass/element")`; `glass_material` dataset applied in `SettingsModal.tsx:218`. Inactive since the style is withdrawn.
- **Toggles in Settings:** glow `off/subtle/enhanced`, aurora on/off + speed/style/brightness (`SettingsModal.tsx:334–338, 864–891`). **No global "disable animations" setting exists** — only OS `prefers-reduced-motion` (plus the lab's simulation attribute).

## 8. Performance patterns

**Exists:** `useMemo` in `ChatMarkdown.tsx:98` (parse), `RichMessage.tsx:41` (normalize message), L459 (TeX), L482 (highlight tokens), L514 (artifact doc), L583 (SVG sanitize). Input caps everywhere: markdown 200k (`chatMarkdown.ts:16`), highlighter 100k (`highlight.ts:14`), SVG 200k/2500 nodes (`sanitize.ts:6–8`), `BoundedPre` limits (400/1200/4000 in Chat.tsx), stream preview tail 6 000 (`Chat.tsx:390`) and store cap 12 000 (`App.tsx:721`). Sticky-scroll heuristic avoiding forced scroll (`Chat.tsx:33–43`). Stable streaming block ids via `blockId` (`rich/types.ts:150`) prevent DOM flicker.

**Does not exist:** component-level `memo()` anywhere in `ui/src` (verified — zero hits); no list virtualization (no react-window or equivalent); no incremental/streaming parser — each chunk re-normalizes the whole 6k tail (`RichMessage` memo keyed on full `text`); no idle-time chunked rendering. The whole app re-renders on every store change (`useStore` forces update, `store.ts:215–223`; `setState` notifies all listeners L193–197).

## 9. Existing tests (chat / conversation / approval / composer / markdown / motion)

`ui/tests/`: `chat-jsdom.test.js` (mounted Chat/ChatMarkdown/CopyButton/BoundedPre DOM contract) · `chatMarkdown.test.js` (parser subset + security: never loads resources or executes markup) · `chatText.test.js` (clipboard copy helper) · `rich-engine-jsdom.test.js` (normalization of every content type, SVG sanitize, sandboxed artifacts, highlighter, link cards, streaming stability, lightbox) · `verdict.test.js` (verdict parser vs exact Rust strings) · `approval-lifecycle.test.js` (classification/accept/prune rules) · `approval-announcements.test.js` (announcement content + mounted announcer) · `approvalSummary.test.js` (tool-call summaries read-only) · `composer-menu-keyboard-jsdom.test.js` (Escape/arrows/focus contract) · `capsule-attachments-jsdom.test.js` (attachment list inside composer) · `attachments.test.js` · `context-picker.test.js` (selection display + veto) · `agent-state.test.js` (`isAgentRunning` covers `cancelled`) · `conversation-lifecycle-jsdom.test.js` (echo/continue/double-Enter/reconcile/grouping) · `workspace-switch.test.js` · `motion-system-jsdom.test.js` (mounted primitives) · `motion-css.test.js` (stylesheet motion contract, reduced-motion rules) · `themeStyle.test.js`, `refreshedPalette.test.js` · `study-mobile.test.js`, `study-data.test.js`, `study-formats.test.js`, `study-document-fixes.test.js`, `study-workspace.test.js`, `study-context-menu.test.js` · `editorContext-composer-jsdom.test.js` · `live-coding.test.js` · `tasks-search-jsdom.test.js` · `uiPrimitives.test.js`, `focus-trap.test.js`.

`src-tauri/tests/`: `restore-flattened-tool-fences.test.js` · `adapter-runtime.test.js` / `adapter-runtime-jsdom.test.js` / `adapter-content.test.js` · `agent_loop_e2e.rs` (2 590 L — full loop including the approval flow) · `ui_command_acl.rs`, `acl_coverage.rs`, `full_access_trace.rs`, `full_access_ui_smoke.rs` (command ACL/permission enforcement) · `browser_bridge_test.rs` (bridge approvals) · `action_bridge_e2e.rs` · `emit_probe.rs` (event emission).

## 10. Architectural risks for the Conversational Interface 2.0 redesign

1. **Two markdown renderers.** `ChatMarkdown.tsx` (114 L, full block renderer) coexists with the rich engine; kept alive only by `LegalPane.tsx:75` and `chat-jsdom.test.js` — divergence risk if restyled.
2. **Untyped event envelope.** `AgentEvent.kind: String` (`agent.rs:55`) and `handleEvent(p: any)` (`App.tsx:635`) — no TS/Rust shared schema for ~20 event kinds; payload drift is caught only by mounted tests.
3. **`TranscriptEntry.kind` is a free string** (`types.ts:144`, `history.rs:73`) — no discriminated union; new entry kinds require hunting through both languages.
4. **Three chat data models:** history transcripts (`history.rs`), Study conversations (`studyData.ts`/`studyStore.ts`), and provider streaming previews (`streamText`/`providerRequest`) — a unified conversation layer must reconcile all three.
5. **Fragile optimistic-echo reconciliation** by exact `kind+text` match (`App.tsx:773–781`) and pasted-image echo keyed by exact prompt text (`userImageEcho.ts`) — both break on text mutation/whitespace.
6. **Text-prefix APIs across the boundary:** "Execution check: " (`verdict.ts:29`), the continuation preamble prefix (`Chat.tsx:204`), `"protocol preamble sent to "` (`Chat.tsx:214`), terminal markers (`approvalLifecycle.ts:20–24`) — copy edits silently change behaviour.
7. **No memoization/virtualization of the transcript:** every entry re-renders on any store change (`store.ts:215`); long conversations and fast tool-output streams will degrade. `Chat.tsx:44` scrolls on every `entries.length` change.
8. **Streaming re-parses the whole tail per chunk** (`Chat.tsx:390` + `RichMessage` memo on `text`) — O(n²) work on long replies; three different streaming UIs (StreamPreview, Study typing dots, LiveCoding inline).
9. **Approval UX split across three surfaces** (`ApprovalCard`, `BridgeApprovalCard`, native `confirm.rs` dialogs) with different lifecycles; part of the pruning logic operates on DOM `textContent` (`approvalLifecycle.ts:98–108`) instead of state.
10. **Composer monolith + duplicated mobile composer:** `Composer.tsx` (1 020 L) with its own echo/send-lock/consent flows; `StudyMobileChat.tsx` reimplements composer, sticky-scroll and transcript independently — four sticky-scroll implementations total (Chat, StudyMobileChat, StudyAside, LiveCoding).
11. **Theme system half-withdrawn:** `liquid_glass`/`material_ui`/`expressive_you` removed from the picker (`themeStyle.ts:15`) while `LiquidGlassLayer`, `liquidGlass.ts` and `MotionLab` remain shipped code; token families are documented (`themeStyle.ts:68`) but enforced by tests, not by construction.
12. **Live-coding bypasses the conversation model entirely:** its own event channel (`live-code`, `live_coding.rs:46`), own state machine, own diff renderer (`LiveCodingPane.tsx:274–280`), and applies files via the editor save pipeline — a redesign must decide whether it becomes a conversation surface or stays a side tool.

**Not found (relevant to the brief):** virtualized lists; component `memo()`; per-approval "always allow" persistence; thinking/reasoning events surfaced to chat; a settings toggle to disable all animations; any UI-side equivalent of `restoreFlattenedToolFences`.

---

*This audit is planning evidence for `NEELIMA_ROADMAP.md` §12 (Gate B). It does not
implement anything, does not accept any milestone, and does not authorize Gate D.*
