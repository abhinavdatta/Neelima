# Conversational Interface 2.0 — Unified Conversation Architecture Proposal (Gate C draft)

**Date:** 2026-12-22
**Initiative:** Neelima Conversational Interface 2.0 — Unified Hybrid Chat Experience
(`NEELIMA_ROADMAP.md` §12)
**Status:** DRAFT for owner review (Gate C). This document **authorizes nothing**: no
source-code work may start until the owner grants Gate D. Everything below is a proposal
to be approved, amended or rejected. It is grounded in the read-only audit
[`docs/audits/ci2/CI2-CHAT-UI-ARCHITECTURE-AUDIT-2026-12-22.md`](../audits/ci2/CI2-CHAT-UI-ARCHITECTURE-AUDIT-2026-12-22.md)
("the audit"; §N below refers to its sections).

---

## 1. Design intent

A hybrid conversational interface with three visually distinct presentation systems —
normal conversation, thinking/activity timeline, permission cards — on top of the
existing Neelima identity (Verde palette, design tokens, Liquid Glass and Material 3
Expressive principles, existing motion system). One conversation rendering architecture
across Main Chat, Coding Mode, Study Mode (desktop + mobile), history and imported
conversations. The user can tell at a glance what Neelima says, what it is doing, and
what it needs permission to do.

Non-goals: no ChatGPT-style clone, no second design-token system, no re-enabled
withdrawn themes, no breaking transcript migration, no weakening of authorization.

## 2. Presentation model (CI-2 core)

**New module `ui/src/conversation/`** with a strongly typed, discriminated presentation
model:

```ts
type ConversationItem =
  | { type: "user-message"; id; ts; text; attachments; images? }
  | { type: "assistant-message"; id; ts; text; streaming?; actions }
  | { type: "activity-group"; id; from; to; items: ActivityItem[] }   // tool_calls, command output, file ops
  | { type: "system-item"; id; ts; kind: "checkpoint" | "verdict" | "notice" | "error" }
  | { type: "permission-request"; id; source: "agent" | "bridge"; state; payload }
  | { type: "tool-result"; id; ts; call; summary; details }
```

- `ActivityItem` carries the audited activity states (queued, running, waiting,
  completed, failed, cancelled) with type, short description, timestamp, progress and
  expandable details.
- `PermissionRequest` carries what/why/affected resource/consequences/reversibility and
  the state machine: pending → approved | denied | expired | cancelled, then execution
  completed | failed.
- **Adapters, not a new store of truth.** Pure functions build `ConversationItem[]`
  from the three existing sources identified by the audit (§3, risk 4):
  1. coding transcripts (`TranscriptEntry[]` from `history.rs` / `evt` events),
  2. Study conversations (`studyData.ts` messages),
  3. live state (`streamText`, `pendingCalls`, `agentState`, `providerRequest`).
- **Persistence is untouched.** `TranscriptEntry` kinds, the append-once JSONL files and
  the Study record stay exactly as they are. The presentation layer is derived state; no
  transcript migration, no second persistence format. This directly satisfies the
  roadmap rule "no breaking transcript migration without an approved plan".
- The adapters are the single place where the audited text-prefix contracts
  ("Execution check: ", continuation preamble, terminal markers — audit risk 6) are
  parsed, so they become testable in one module instead of being scattered across
  components.

## 3. Component architecture

```
ConversationTimeline          // replaces the Chat.tsx Entry dispatcher internals
├── UserMessageView           // shared by Chat + StudyAside + StudyMobileChat (today: 3 copies)
├── AssistantMessageView      // wraps ui/src/rich/RichMessage (the single content engine, unchanged)
├── ActivityTimeline          // collapsible groups; default collapsed summary, expandable details
│   └── ActivityItemView      // BoundedPre-backed expandable details
├── PermissionCard            // one visual family (see §5)
├── SystemItemView            // checkpoints, verdicts, notices, errors
└── StreamPreview             // unified streaming presentation (one, not three)
MessageToolbar                // contextual message actions (hover/keyboard reveal, CI-6)
ComposerShell                 // decomposition boundary of the existing Composer.tsx
```

- **`ui/src/rich/` is extended, never replaced** (roadmap §12.3). `ChatMarkdown.tsx`
  stays only for the Legal pane — its role is recorded and deliberate (audit §2); it is
  not deleted in this initiative.
- **`ConversationTimeline` and every item renderer are `memo`-ized** with stable keys
  (existing entry `id`s; deterministic `blockId` for streaming), fixing audit risk 7 at
  the component level.
- **One shared `useStickyScroll`** primitive replaces the four sticky-scroll
  implementations (audit risk 10) — Chat, StudyAside, StudyMobileChat and LiveCodingPane
  adopt it in CI-7.
- **`MessageToolbar` actions** (copy, edit, regenerate, retry, share, branch, delete)
  are wired only to existing backend contracts; copy exists today; the rest require new
  backend commands and are explicitly **not simulated** (roadmap CI-6 rule). The toolbar
  ships with only the actions that have a real contract; the others appear after their
  backend work is separately approved.
- **Live Coding decision point (owner):** LiveCodingPane keeps its `live-code` channel
  but renders its stream through the shared timeline components. Whether its staged
  diffs become `tool-result` items in the conversation (or stay a side panel) is open
  question Q2.

## 4. Conversation state and lifecycle

Derived `ConversationPhase` computed in one place from existing signals — `agentState`,
`pendingCalls`, `providerRequest`, `streamText` — never invented:

`idle | generating | thinking | executing | waiting_permission | waiting_provider |
completed | failed | cancelled`

- Model-response completion (stream finished, `assistant` entry appended) is
  distinguished from agent-task state (`agentState` still `executing`): the phase
  machine tracks both axes instead of one blurred indicator (audit §3).
- The `earlyTaskEvents` buffer, `id+ts` dedupe and optimistic-echo reconciliation are
  preserved as-is. The echo's exact `kind+text` matching (audit risk 5) is **not**
  changed silently: CI-2 adds a request-id echo contract as a separate, test-covered
  change with its own owner approval if pursued.

## 5. Permission and approval integration

- **One `PermissionCard` component family**, three data sources:
  1. Agent tool approvals (`pendingCalls` → `ui_approve` round-trip; the card renders
     what/why/resource/risk/diff and Approve / Deny; approve-all remains).
  2. Bridge approvals (`bridge-approval-request` → `browser_bridge_decide`, 2-minute
     timeout) — same visual family, its own adapter.
  3. Native `confirm.rs` dialogs remain the **context-consent** path. They are OS
     dialogs by design and are documented as such, not restyled (deviation from a
     literal "everything is a card" reading — flagged for owner review, Q3).
- **No frontend bypass:** every decision still round-trips to Rust exactly as today.
  The card is presentation only; `shouldAcceptApprovalEvent`, the mpsc
  `AgentCommand::Approve` path and the ACL permission checks are untouched.
- **State handling:** pending from the live queue; approved/denied derived from
  transcript outcomes when a conversation is reopened; expired/cancelled derived from
  the existing `approvalLifecycle` rules — the DOM-`textContent` pruning
  (`pruneApprovalCards`, audit §4) is replaced by the state-based model in CI-5.
- **Approve once / approve for scope:** the backend has no such contract today (audit
  §4). The UI will not fake it. If wanted, it is a separate Rust authorization design
  (scope tokens, persistence, revocation) with its own security review — Q4.
- **Accessibility:** the existing `ApprovalAnnouncer` twin live regions and
  `approvalAnnouncements` copy are reused; permission states are distinguished by icon
  + text + colour (never colour alone).

## 6. Motion, glass and visual specification direction

- All durations/easings/springs come from `ui/src/motion/motionConfig.ts`; new presets
  are added there, not as stray CSS (the audited scattered reduced-motion rules are
  consolidated in CI-8).
- Motion set: activity expand/collapse (height + fade), message enter (fast, once),
  streaming caret (existing), permission-card enter (emphasis scale + fade),
  approval/denial state crossfade, toolbar reveal. Continuous animations only where
  they communicate state (running activity indicator), all disabled under
  `prefers-reduced-motion` / `data-motion-reduced`.
- Liquid Glass: used sparingly on permission cards and the composer shell via the
  existing `LiquidGlassLayer` primitive with graceful fallback — and only if/when the
  withdrawn `liquid_glass` theme question is separately settled (Q5). Default surface
  treatment stays Verde tokens; no blur per message.
- Theme compatibility validated by the existing `themeStyle.test.js` /
  `refreshedPalette.test.js` suites plus new snapshot tests per milestone.

## 7. Performance plan

1. `memo()` on all item renderers; stable item keys; `blockId` streaming stability kept.
2. Scoped store subscriptions: surfaces subscribe to slices they render instead of the
   whole `useStore` force-update (audit §8) — the single largest win; introduced
   incrementally behind the existing test suites.
3. Transcript virtualization for long conversations (windowed rendering above a
   threshold), preserving scroll anchors and the sticky-scroll contract.
4. Streaming: incremental normalization of the tail (parse only the delta region) so
   per-chunk cost stops scaling with reply length (audit risk 8).
5. No new npm dependencies for the timeline (the engine is already dependency-free);
   any virtualization helper is evaluated against the no-new-dependency rule first.

## 8. Accessibility

Keyboard-navigable timeline (roving focus for toolbars, existing focus-trap utilities
for cards), visible focus indicators, semantic roles (`log`/`article` for messages,
`region` + labels for activity groups, `alertdialog` semantics only for real modal
decisions), announcements via the existing announcer pattern, contrast per Verde tokens,
44 px touch targets on mobile surfaces (CI-7).

## 9. Migration strategy (staged, test-first)

| Stage | Milestone | Change | Guard |
| --- | --- | --- | --- |
| 1 | CI-2 | `ui/src/conversation/` contracts + adapters land alongside existing code; adapters unit-tested against real transcript fixtures | new adapter tests; existing suites untouched |
| 2 | CI-3 | Chat.tsx `Entry` dispatcher swaps to `ConversationTimeline`; RichMessage rendering unchanged | `chat-jsdom`, `rich-engine-jsdom`, `conversation-lifecycle-jsdom` green |
| 3 | CI-4 | `ActivityTimeline` replaces `<details>` tool cards; system rows become `system-item` | new activity tests; verdict suite green |
| 4 | CI-5 | `PermissionCard` unifies ApprovalCard/BridgeApprovalCard; state-based pruning | approval suites + `agent_loop_e2e.rs` green |
| 5 | CI-6 | MessageToolbar with contract-backed actions | new toolbar tests |
| 6 | CI-7 | Study surfaces + LiveCoding adopt the shared timeline; `useStickyScroll` unified; mobile layout | study suites, live-coding suite |
| 7 | CI-8 | Motion presets + glass integration; scattered reduced-motion CSS consolidated | motion suites |
| 8 | CI-9 | Performance pass (virtualization, scoped subscriptions, streaming delta) | benchmarks recorded before/after |
| 9 | CI-10 | Full regression + native acceptance per §9 | owner acceptance |

CI-11 export builds on stage 1+: exporters consume the same `ConversationItem` model and
the rich engine's block types (PDF/DOCX/HTML generators render from normalized blocks,
not raw text; JSON/CSV/MD/TXT are direct serializations). Export generation design
(frontend vs Rust-side PDF engine) is a CI-2/CI-11 decision point — Q6.

## 10. What will not change

- Authorization: `ui_approve` / `browser_bridge_decide` / `confirm.rs` contracts, ACL
  checks, risk levels, `permission_mode`.
- Persistence: transcript JSONL, `append_once`, dedupe, Study record format.
- The shared rich engine's security properties (sanitization, sandboxed artifacts,
  allow-lists, input caps).
- Platform boundaries (§2/§7 of the roadmap): mobile never gains desktop capabilities.
- Existing uncommitted work; no resets, no deletions of "redundant" components.

## 11. Open questions for the owner (decide with Gate C/D)

- **Q1** Event typing: add a TS-side typed union for the ~20 `evt` kinds now, or defer
  Rust-side serde tagging to a later initiative? (Proposal: TS union in CI-2; Rust
  tagging optional.)
- **Q2** Live Coding: fold staged diffs into the conversation as `tool-result` items, or
  keep LiveCodingPane as a side tool that merely shares components?
- **Q3** Native `confirm.rs` context-consent dialogs: keep as native OS dialogs
  (proposal) or redesign into in-app permission cards?
- **Q4** Approve-once/approve-scope: authorize a Rust authorization design now, or defer
  CI-5 to per-call approve only?
- **Q5** Liquid Glass on permission cards/composer: apply via existing primitives now,
  or hold until the withdrawn-theme question is settled?
- **Q6** CI-11 PDF engine: Rust-side generation (headless layout, consistent with
  offline-first) vs frontend print pipeline of the rendered engine? (Both local; no
  cloud services.)
- **Q7** Thinking presentation: providers currently expose no reasoning events in this
  codebase (audit §3). Confirm that "Thinking" means activity/progress presentation of
  permitted data only — no invented reasoning UI.

## 12. Milestone mapping

| Milestone | Proposal section | Audit evidence |
| --- | --- | --- |
| CI-1 Existing Chat UI audit | §2–§10 of the audit; formal CI-1 pass re-verifies after Gate D | audit §1–§10 |
| CI-2 Unified conversation architecture | §2, §4, §9 stage 1 | audit §3, §6, risk 3–6 |
| CI-3 Normal message experience | §3, §6 | audit §2, §8 |
| CI-4 Thinking and activity timeline | §2, §3, §6 | audit §3, risk 6–8 |
| CI-5 Permission and approval interface | §5 | audit §4, risk 9 |
| CI-6 Message actions and interactions | §3 (MessageToolbar) | audit §5 |
| CI-7 Adaptive desktop and mobile layout | §3, §8, §9 stage 6 | audit §1, risk 10 |
| CI-8 Motion, glass and visual integration | §6 | audit §7, risk 11 |
| CI-9 Accessibility and performance | §7, §8, §9 stage 8 | audit §8 |
| CI-10 Application-wide testing and acceptance | §9 stage 9 + roadmap §12.7 | audit §9 |
| CI-11 Conversation export and document generation | §9 (CI-11 note) + roadmap §12.5 CI-11 | audit §2, §9 |

---

*Approving this proposal does not grant Gate D. Implementation starts only when the
owner explicitly approves the implementation scope (roadmap §12.6).*
