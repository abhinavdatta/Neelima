# Phase 0 — Baseline audit, architecture mapping and latency investigation (static part)

**Date:** 2026-12-27 · **Tree:** `work/neelima-300` (v3.0.0 manifests, BUG-0050 repair applied)
**Scope status:** this is the STATIC half of Phase 0 — architecture mapping, boundary anchoring,
bottleneck hypotheses and the measurement plan. No latency was measured: the reporting
environment has no Windows runtime, no browser, no provider sessions. Every timing claim
below is a static-analysis hypothesis awaiting measurement. No source changes were made
for Phase 0 itself (the BUG-0050 ACL grant repair and the 3.0.0 manifest bump were separate,
owner-directed changes delivered alongside — see BUG_REPORT.md BUG-0050 and CHANGELOG v3.0.0).

---

## 1. Reported regression (not yet reproduced)

Owner report: a response generated through browser-based AI takes **nearly 20 seconds** to
appear inside Neelima's native chat; previously the reported delay was approximately
**5 seconds**. These are user-reported observations. Nothing in this document should be read
as a measured root cause.

## 2. Which path actually carries AI replies (path truth)

- **Path A — embedded provider webview (THE browser-AI reply path).** Neelima hosts the
  provider's own chat page in a `provider` webview (`webprov.rs`), drives it with
  `adapter_runtime.js`, and the reply returns via `lb_bridge` → `webprov.rs` → `agent.rs` →
  `evt "transcript"` → `App.tsx` → `RichMessage`. Everything the owner experiences as
  "browser AI in native chat" is this path (`ui/src/aiq/browserAi.ts:59`,
  `BrowserAiSection.tsx:90-92`).
- **Path B — user's real browser via extension.** Traced end-to-end
  (`browser-extension/content/*.js` → `background.js` → `native-host/src/main.rs` →
  `native_host.rs` → `browser_bridge.rs` → `result-relay.js`): it transports **tool
  proposals/results only**, never assistant replies into native chat. The `result-relay.js`
  panel asks the user to click an explicit insert into the provider composer. Path B cannot
  produce the reported 20 s chat-delivery regression.

## 3. Stage map, Path A, with the Phase 0 boundaries anchored

| Phase 0 boundary | Code anchor | Notes |
|---|---|---|
| 2. Extension/page completion detection | `adapter_runtime.js:1306-1554` `waitResponse` — one `MutationObserver` on `document.body` (childList+subtree+characterData, attributes excluded `:1528-1530`); phase machine `waiting_start → generating → done` | No polling in the primary path |
| Completion decision | `armQuiet` `:1458-1516`: quiet timer vs content snapshot at arm time; re-armed on every content change `:1495-1500`; a **second** quiet window is required when the adapter has no stop control or `sawStop` never became true `:1501-1511` | effective completion = `quiet_ms` after the last content change |
| 3-4. Extraction start/complete | `extractedLast`/`extractNow` `:1233-1277` → `assistantTurnNodes` → `contentTarget` → `restoreFlattenedToolFences(serializedAssistantText(node))` `:592-935` | DOM walk + markdown re-serialization inside the page |
| 5-6. Serialize + send to host | `reportPush` → `invoke("lb_bridge", {t:"assistant_message", seq, text, request_id, nonce})` `:1359-1362` | single IPC push, ≤512 KiB (`bridge.rs:21`) |
| 7. Rust receipt + validation | `bridge.rs` `lb_bridge`: type allowlist `:31-40`, provider-label gate `:320-322`, primary-origin gate `:354-368`, nonce gate `:436-442` → `webprov::on_assistant_message` | bridge log lines carry timestamps (`bridge.rs:125-146`) |
| 8. Correlation + state | `webprov.rs:1611-1724` `accept_assistant_push` (live runtime ∧ `seq > last` ∧ request match `:1754-1764`) → `last_message` set, `notify_one`, event `assistant-stream-complete` | rejections diagnosed as `assistant-push-rejected` `:1650-1674` |
| 9-10. Agent wake + state | `agent.rs:810-873` `wait_reply` (`wait_for_reply_state` checks stored state first, `webprov.rs:1260-1288`) → `parse_reply`/`display_reply` → `TranscriptEntry` → `history.append_once` → `evt {kind:"transcript"}` | |
| 11. Frontend listener receipt | `App.tsx:320` single `listen("evt", …)`; `case "transcript"` `:799-822` with id+ts dedupe `:815-820` | boot-gate buffer only before `task-started` (`:702-715`) |
| 12-13. Rich render + visible | `Chat.tsx:96,292` → `RichMessage.tsx:41-58` `useMemo(normalizeAssistantMessage)` → `chatMarkdown.ts` + `highlight.ts`, synchronous main thread | StreamPreview re-parses a capped tail on every partial (700 ms throttle) |

Backup delivery channel: a read-only backstop poller (5 s cadence, 8 s `capture_reply` RPC,
**two agreeing reads**, `webprov.rs:1078-1154`) delivers into `last_message` when the primary
push never arrived.

## 4. Timing constants inventory (delivery-path relevant)

Page runtime: `quiet_ms` 2000 default (`adapter_runtime.js:1308`); chatgpt 2000
(`adapter-chatgpt.json:16`), claude 3000, gemini 2500 (`stop_button: null` ⇒ **always two
windows = 5 s**), generic 2000; `response_timeout_ms` 300000/420000; `budget_ms` 23000
pre-click shared budget (`webprov.rs:1041` sends `SEND_CALL_TIMEOUT_MS-2000`); stage caps
`waitForComposerIdle` ≤15000, `pageSettle` ≤5000 (+4000 stale-recovery), uploads ≤15000,
`waitForSendButton` ≤8000 ×2, `WAIT_SUBMISSION_MS` 8000.
Rust: `CALL_TIMEOUT_MS` 10000, `SEND_CALL_TIMEOUT_MS` 25000 (`webprov.rs:37-42`),
`UNCONFIRMED_REPLY_WAIT_MS` 90000, `wait_ready(20_000)` first-send gate `:810`, baseline
`capture_reply` 3000 `:981`, backstop 5 s cadence / 8 s RPC `:1090-1104`, reply wait =
adapter timeout (unconfirmed → min(90 s, …)) `:1164-1169`. History: `append_once` re-reads
the whole JSONL per event under lock (`history.rs:354-372`; BUG-0016, documented not fixed).

## 5. Existing safeguards that must be preserved (Phase 2 constraint list)

Completion correctness: quiet-window + stop-control confirmation + second-window rule;
partial-response protection: push-vs-partial split (`assistant_partial` is display-only,
`bridge.rs:451-452`) and the backstop's two-agreeing-reads anti-partial rule
(`webprov.rs:1293-1298`); duplicate prevention: per-page `nonce` (`adapter_runtime.js:29`),
monotonic `seq` (`:460`), request_id binding (`:1937-1941`), `ACTIVE_WATCH` supersede
(`:1311-1318`), `accept_assistant_push` seq gate (`webprov.rs:1754-1764`), page-reload seq
reset (`:1446-1454`), frontend id+ts dedupe (`App.tsx:815-820`); size cap 512 KiB
(`bridge.rs:21`). None of these may be weakened to hit a latency target.

## 6. Bottleneck hypotheses, ranked by static impact (UNVERIFIED)

1. **Backstop-only delivery (~10-15 s flat after completion).** If the primary
   `assistant_message` push is rejected or never fires (request-id mismatch after a mid-wait
   page reload, stale seq, selector drift), the reply arrives only through the 5 s-cadence
   two-agreeing-reads poller. Discriminator: the persisted bridge log
   (`<app data dir>/provider-bridge.log`, also surfaced as `bridge_log_path` in diagnostics,
   `ui.rs:2117`) — presence of the push line vs `backstop delivered reply after …ms` vs
   `assistant-push-rejected`.
2. **Pre-click stage caps stacking toward the 23 s budget.** A flat ≤15 s
   `waitForComposerIdle` occurs when `stopVisible()` is true at send time — including false
   matches from fallback selectors (`adapter_runtime.js:1282-1304, 1695-1714`). The BUG-0002
   era-probe shows this stage at 15 ms historically. Discriminator: `sendPhase` milestone
   lines in the same bridge log ("idle after Xms" etc.) + Rust submit-trace notes.
3. **Double quiet window from stop-selector drift** (+2-3 s on chatgpt/claude; gemini always
   +2.5 s by configuration). Discriminator: `page_info.markers.stop_button_configured` vs
   live visibility, and the `watch_state` "confirming once more" note.
4. **Quiet-window semantics vs streaming gaps** (re-arms on every gap > `quiet_ms`);
   inherent, contributes seconds, not 15.
5. **`waitSubmission` full 8 s expiry → `send_unconfirmed`** — flips the reply-wait cap to
   90 s and amplifies hypothesis 1 when the push is also lost.
6. **`history.append_once` O(n²) growth** on long conversations (BUG-0016).
7. **Cold-start extras** (first send of a conversation: `wait_ready(20 s)` gate, two 10 s
   `page_info` RPCs, 3 s baseline capture).
8. **`pageSettle` bug-class re-probe** on the hidden-page rAF path (BUG-0002 fixed the
   one-shot `load` listener; the class merits a re-probe, current code looks sound).

Note: hypotheses 1+2 together can plausibly compose to the reported ~20 s; both are
log-discriminable with data the app already records.

## 7. Measurement plan (owner-side, no code changes needed for step 1)

1. **Zero-change measurement:** reproduce one slow reply, then collect
   `provider-bridge.log` (path printed in the diagnostics view as `bridge_log_path`) for the
   round. The log's timestamped lines split the 20 s into: pre-click stage costs (hypothesis
   2), quiet/double-quiet detection cost (3/4), push acceptance vs backstop delivery (1/5),
   and Rust→frontend hop (compare push line vs `transcript` event timing; the frontend
   `providerEvents` trail at `App.tsx:894` keeps the last 20 lifecycle events).
2. **If the bridge log cannot discriminate the frontend tail** (Rust→visible render), the
   proposed instrumentation below adds the missing boundaries.

## 8. Proposed instrumentation (Phase 0 phase output — NOT applied; requires authorization)

A correlation-ID chain (reuse existing `request_id`), monotonic clocks only:
B1 page completion decision time (`waitResponse` done transition) → B2 extraction start/end
→ B3 push enqueue → B4 `lb_bridge` receipt (already logged) → B5
`accept_assistant_push` accept/reject (already noted) → B6 `transcript` event emit → B7
frontend `evt` receipt → B8 state append → B9 `normalizeAssistantMessage` start/end → B10
paint-adjacent timestamp (`requestAnimationFrame` after render). One new diagnostics command
returns the latest round's boundary table (p50/p95/max over retained rounds, ring buffer in
Rust, redacted text-free). Payload: request_id, boundary, delta-ms, seq. No behavior change;
all existing retries/quiet windows/backstops untouched. Provider comparison (chatgpt/claude/
gemini/local) comes free from per-adapter tagging.

## 9. Regression test plan (post-fix, owner machine)

Per Phase 2: short/long/streaming replies, code blocks, markdown, LaTeX, images, browser
navigation (reload mid-wait), provider reconnect, multiple conversations, rapid consecutive
requests, cancellation, browser/webview closure, app restart, duplicate completion events,
delayed/missing acknowledgements — plus the two backstop paths (push lost → backstop
delivery; push rejected → diagnosed). Acceptance: no partial-as-complete, no duplicates, no
lost replies, no cross-conversation contamination; identical event boundaries before/after;
p50/p95/max reported against the Phase 0 baseline.

## 10. Acceptance-criteria self-check (Phase 0)

- No speculative root-cause claims: every bottleneck item above is labeled a static
  hypothesis with its discriminating measurement. — OK
- No source changes during this audit: none made for Phase 0 (BUG-0050 + manifests were
  separate owner-directed changes). — OK
- Every measurement has defined start/end events: boundary table in §3; measurement plan §7-8.
- Provider generation time vs Neelima delivery time are separate: boundaries B1 (provider
  page content complete) and B10 (visible) define the split; the plan reports both.
- Existing safeguards documented: §5.
- Next phase can act on measured evidence: §7 step 1 is actionable today with zero code
  changes; §8 awaits authorization.
