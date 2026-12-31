// Chat transcript: user bubbles, assistant replies, tool-call cards with
// status + live output, diff buttons, approval queue, relay card, "worked for"
// divider, and read-only history view (view === "task").
//
// Unified Chat Rendering Engine: assistant replies render through RichMessage
// (ui/src/rich) — the same engine Study Mode and imported conversations use —
// which provides markdown, code highlighting, math, sanitized SVG, sandboxed
// HTML previews, link cards and the shared image lightbox. Tool calls,
// approvals and verdicts stay structural cards (they are transcript events,
// not message content). Legacy ChatMarkdown remains only for the Legal pane.
import { useEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { Icon } from "./Icon";
import { BoundedPre } from "./BoundedPre";
import { CopyButton } from "./CopyButton";
import { VerdictCard } from "./VerdictCard";
import { RichMessage, openLightbox } from "../rich/RichMessage";
import { ChatCheckpoints } from "./ChatCheckpoints";
import { LiveCodingPane } from "./LiveCodingPane";
import { resetLiveSessionForChatSwitch } from "../liveCodingSession";
import { summarizeToolCall } from "../approvalSummary";
import { parseVerdict } from "../verdict";
import { parseVerificationRecord } from "../aiq/verification";
import { parseRepairOutcome, parseRepairProposal } from "../aiq/repair";
import { VerificationBlock, RepairProposalCard, RepairOutcomeCard, DeliveryTimelineCard } from "./aiq/ChatBlocks";
import { streamPreviewChars } from "../optimizations";
import type { CallRecord, TranscriptEntry } from "../types";
import { providerStateLabel } from "../providerStatus";
import { executionStatusLabel, formatExecutionDuration, formatExitCode } from "../executionHistory";
import { userImagesFor } from "../userImageEcho";

export function Chat() {
  const s = useStore();
  const bottom = useRef<HTMLDivElement>(null);
  // The embedded live-coding session belongs to THIS conversation. A switch to
  // another chat (new task, opened conversation) ends it: the session engine is
  // reset (an in-flight stream is cancelled) and the chip turns off, so no
  // staged change can ever leak into a different chat. The previous key is
  // tracked in a ref so mounting a chat does NOT reset a session that was
  // activated within it.
  const conversationKey = s.taskId ?? s.openTask?.id ?? "new";
  const lastConversationKey = useRef(conversationKey);
  useEffect(() => {
    if (lastConversationKey.current === conversationKey) return;
    lastConversationKey.current = conversationKey;
    resetLiveSessionForChatSwitch();
    setState((st) => (st.liveCodingActive ? { liveCodingActive: false } : {}));
  }, [conversationKey]);
  // Sticky-scroll heuristic: follow new output only while the reader is already
  // at (or near) the bottom. Scrolling up to read history must not be yanked
  // back down on every appended entry. Without a measurable scroll container
  // (jsdom, minimal host stubs) the guard stays on, matching old behaviour.
  const nearTranscriptBottom = () => {
    let node = bottom.current?.parentElement ?? null;
    while (node) {
      const overflowY = window.getComputedStyle(node).overflowY;
      if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) {
        return node.scrollHeight - node.scrollTop - node.clientHeight < 120;
      }
      node = node.parentElement;
    }
    return true;
  };
  useEffect(() => { if (nearTranscriptBottom()) bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [s.entries.length, s.pendingCalls.length]);

  // Approval-card lifecycle: a decision that can no longer be honoured (its
  // request timed out, was refused, or timed out while the agent moved on)
  // must not sit in the column indefinitely. Rules live in
  // ui/src/approvalLifecycle.ts (unit-tested); here we act on the store.
  const awaitingDecision =
    s.pendingCalls.length > 0 &&
    ["awaiting_approval", "executing"].includes(s.agentState);
  useEffect(() => {
    if (awaitingDecision || s.bridgeApproval) return;
    const count = s.pendingCalls.length;
    if (count === 0) return;
    const t = setTimeout(() => {
      setState((st) => (st.pendingCalls.length ? { pendingCalls: [] } : {}));
      toast(
        "warn",
        `Cleared ${count} stale approval prompt${count === 1 ? "" : "s"}: the underlying request can no longer be decided. Nothing was auto-approved.`,
      );
    }, 400);
    return () => clearTimeout(t);
  }, [awaitingDecision, s.bridgeApproval, s.pendingCalls.length, s.agentState]);


  const readOnly = s.view === "task";

  return (
    <div class={`chat${readOnly ? " is-readonly" : ""}`}>
      <div class="chat-column">
        {s.activeTaskSkills.length > 0 ? <div class="active-skills-note"><b>{t("chat.activeTaskSkills")}</b> {s.activeTaskSkills.join(", ")} <span>· untrusted guidance</span></div> : null}
        {renderEntries(s.entries, s.taskId ?? s.openTask?.id ?? "", readOnly)}

        {/* Live coding lives in the chat that requested it (v2.6.0): the card
            renders at the end of THIS transcript — status, stream, staged
            diffs, apply and its workspace checkpoints — while the chatbox
            drives the prompts. Keyed by conversation, so switching chats ends
            the session instead of carrying it over. */}
        {s.liveCodingActive ? <LiveCodingPane embedded key={`live-${conversationKey}`} /> : null}

        {/* Per-chat checkpoints sit at the end of their own transcript, next
            to the activity they snapshot: restore is available right here,
            never behind a navigation button. */}
        <ChatCheckpoints entries={s.entries} />

        {s.pendingCalls.length > 0 ? <ApprovalCard /> : null}
        {s.bridgeApproval ? <BridgeApprovalCard /> : null}
        {s.agentState === "waiting_for_ai" && s.providerSelected !== "manual" ? <ProviderWaitCard /> : null}
        {s.streamText && s.agentState === "waiting_for_ai" ? <StreamPreview text={s.streamText} /> : null}
        {s.relayOutbound && s.agentState === "waiting_for_ai" ? <RelayCard /> : null}
        {s.runtimeNotice && (s.runtimeNotice.kind === "human-verification-required" || s.runtimeNotice.kind === "session-expired") ? (
          <div class="runtime-notice" role="alert">
            <div class="runtime-notice-text">
              <b>
                {s.runtimeNotice.kind === "session-expired"
                  ? "Provider session ended — sign in again, then resume."
                  : s.runtimeNotice.noticeKind === "captcha"
                    ? "A human-verification challenge needs you — automation is paused."
                    : "A cookie-consent wall needs you — automation is paused."}
              </b>
              <span>Nothing was sent past the wall. Clear it in the provider window and resume; the prompt is preserved.</span>
            </div>
            <button type="button" class="btn-primary" onClick={() => { setState({ runtimeNotice: null }); void cmd.providerResumeVerification().catch((error) => toast("error", String(error))); }}>{t("chat.resumeTask")}</button>
          </div>
        ) : null}
      </div>
      <div ref={bottom} />
    </div>
  );
}


function toolArgsText(args: unknown): string {
  try {
    return JSON.stringify(args, null, 1) ?? String(args ?? "");
  } catch {
    return String(args ?? "");
  }
}

/**
 * Conversational Interface 2.0 (roadmap §12, CI-3/CI-4 core applied
 * 2026-12-22 by owner direction): consecutive tool-call entries render as ONE
 * collapsible activity timeline with a clean summary by default, while user
 * prompts, assistant replies, verdicts and status rows keep their own
 * presentation. Nothing is dropped: every call keeps its full detail card
 * inside the timeline, and the timeline stays inspectable after the run
 * finishes. A group that is still running is expanded; a finished group is
 * collapsed to its summary but remains openable.
 */
function renderEntries(entries: TranscriptEntry[], taskId: string, readOnly: boolean) {
  const nodes: any[] = [];
  let group: TranscriptEntry[] = [];
  const flush = () => {
    if (!group.length) return;
    const key = `activity-${group[0].id}`;
    nodes.push(<ActivityTimeline key={key} entries={group} taskId={taskId} readOnly={readOnly} />);
    group = [];
  };
  for (const e of entries) {
    if (e.kind === "tool_calls") {
      group.push(e);
      continue;
    }
    flush();
    nodes.push(<Entry key={`${e.ts}-${e.id}`} e={e} taskId={taskId} readOnly={readOnly} />);
  }
  flush();
  return nodes;
}

function activityMeta(calls: CallRecord[]): { total: number; running: number; ok: number; failed: number } {
  let running = 0, ok = 0, failed = 0;
  for (const call of calls) {
    if (call.status === "running") running += 1;
    else if (call.status === "error" || call.status === "timeout" || call.status === "cancelled") failed += 1;
    else if (call.status) ok += 1;
  }
  return { total: calls.length, running, ok, failed };
}

function ActivityTimeline({ entries, taskId, readOnly }: { entries: TranscriptEntry[]; taskId: string; readOnly: boolean }) {
  const calls = entries.flatMap((e) => e.calls ?? []);
  const meta = activityMeta(calls);
  const anyRunning = meta.running > 0;
  // Follow the execution: expanded while something runs, collapsed to the
  // summary when the group finishes. A manual toggle always wins until the
  // group identity changes (keyed remount) or another batch starts running.
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const open = manualOpen ?? anyRunning;
  const parts = [
    `${meta.total} step${meta.total === 1 ? "" : "s"}`,
    anyRunning ? `${meta.running} running` : null,
    meta.ok ? `${meta.ok} completed` : null,
    meta.failed ? `${meta.failed} failed` : null,
  ].filter(Boolean);
  const tools = [...new Set(calls.map((c) => c.tool).filter(Boolean))];
  return (
    <details
      class={`activity-timeline${anyRunning ? " is-running" : ""}`}
      open={open}
      onToggle={(event: any) => setManualOpen(!!event.currentTarget?.open)}
    >
      <summary>
        <span class={`activity-dot${anyRunning ? " pulse" : ""}`} aria-hidden="true" />
        <span class="activity-title">{anyRunning ? "Agent working…" : "Agent activity"}</span>
        <span class="activity-meta">{parts.join(" · ")}</span>
        {tools.length ? <span class="activity-tools micro" title={tools.join(", ")}>{tools.slice(0, 3).join(", ")}{tools.length > 3 ? ` +${tools.length - 3}` : ""}</span> : null}
      </summary>
      <div class="activity-body">
        {entries.map((e) => (
          <div class="activity-item" key={e.id}>
            {e.calls.map((c) => {
              const duration = formatExecutionDuration(c.duration_ms ?? null);
              const exit = formatExitCode(c.exit_code ?? null);
              return (
              <details class={`tool-card status-${c.status}`} key={c.id}>
                <summary class="tool-head">
                  <span class={`dot ${c.status}`} />
                  <span class="tool-name">{c.tool}</span>
                  <span class="tool-id">#{c.id}</span>
                  <span class={`risk risk-${c.tool === "read_file" || c.tool === "list_dir" || c.tool === "glob" || c.tool === "grep" ? "read" : c.tool === "run_command" ? "command" : "write"}`}>
                    {c.tool === "run_command" ? "command" : c.tool.startsWith("read") || ["list_dir", "glob", "grep"].includes(c.tool) ? "read" : "write"}
                  </span>
                  <span class="tool-status-label">{executionStatusLabel(c.status)}</span>
                </summary>
                <div class="tool-detail">
                  {e.diff ? (
                    readOnly || !taskId ? null : (
                      <button class="link" onClick={() => setState({ diffEntry: { taskId, entryId: e.id } })}>{t("chat.viewDiff")}</button>
                    )
                  ) : null}
                {duration || exit || c.action_id ? <div class="tool-meta">
                  {duration ? <span>{duration}</span> : null}
                  {exit ? <span>{exit}</span> : null}
                  {c.action_id ? <span title={c.action_id}>action {c.action_id.slice(0, 12)}…</span> : null}
                </div> : null}
                <BoundedPre text={toolArgsText(c.args)} limit={400} preClass="tool-args" noun="arguments" />
                {c.output ? <BoundedPre text={c.output} limit={4000} preClass="tool-out" noun="output" /> : null}
                {e.injection_warning ? <div class="inj-warn"><Icon name="alert" size={15} /> {e.injection_warning}</div> : null}
                </div>
              </details>
              );
            })}
          </div>
        ))}
      </div>
    </details>
  );
}

function Entry({ e, taskId, readOnly }: { e: TranscriptEntry; taskId: string; readOnly: boolean }) {
  if (e.kind === "user_prompt") {
    const images = userImagesFor(e.text);
    return (
      <div class="bubble-user">
        {images.length ? (
          <div class="bubble-images" aria-label={t("chat.pastedImages")}>
            {images.map((src, index) => (
              <button
                key={index}
                type="button"
                class="bubble-image-btn"
                aria-label={`Open pasted image ${index + 1}`}
                onClick={() => openLightbox(images.map((image, i) => ({ src: image, alt: `Pasted image ${i + 1}` })), index)}
              >
                <img class="bubble-image" src={src} alt={`Pasted image ${index + 1}`} loading="lazy" />
              </button>
            ))}
          </div>
        ) : null}
        <div class="bubble-text">{e.text}</div>
        <div class="msg-actions"><CopyButton text={e.text} label="Copy message" compact /></div>
      </div>
    );
  }
  if (e.kind === "assistant") {
    // Imported conversations arrive through the same engine: the transcript
    // text is identical, so nothing special-cases the rendering here.
    return (
      <div class="msg-block">
        <div class="msg-head">
          <span class="msg-avatar" aria-hidden="true">N</span>
          <span class="msg-author">{t("app.name")}</span>
          <span class="msg-kind">{t("chat.assistant")}</span>
        </div>
        <div class="msg-text">
          <RichMessage text={e.text} messageId={`e${e.id}`} conversationId={taskId} source="assistant" />
        </div>
      {e.injection_warning ? <div class="inj-warn"><Icon name="alert" size={15} /> Untrusted content warning: {e.injection_warning}</div> : null}
        <div class="msg-actions"><CopyButton text={e.text} label="Copy reply" compact /></div>
      </div>
    );
  }
  // Tool-call entries render through the activity timeline (see renderEntries);
  // this branch is kept for direct callers that bypass the grouping.
  if (e.kind === "tool_calls") {
    return <ActivityTimeline entries={[e]} taskId={taskId} readOnly={readOnly} />;
  }
  if (e.kind === "checkpoint") {
    return <div class="sys-row"><Icon name="clock" size={14} /> {e.text}</div>;
  }
  if (e.kind === "done") {
    return <div class="done-row"><Icon name="check" size={14} /> {e.text}</div>;
  }
  if (e.kind === "error") {
    return <div class="err-row"><Icon name="close" size={14} /> {e.text}</div>;
  }
  // AIQ layer (ui/src/aiq): verification reports, repair proposals/outcomes
  // and delivery timelines are structural transcript events, so they render
  // as cards, not message text. Parsing is strict: an entry this build does
  // not understand falls through to the plain system row below instead of
  // being shaped into a card that guesses.
  if (e.kind === "verification_report") {
    const record = parseVerificationRecord(e.text);
    if (record) return <VerificationBlock record={record} readOnly={readOnly} />;
  }
  if (e.kind === "repair_proposal") {
    const proposal = parseRepairProposal(e.text);
    if (proposal) return <RepairProposalCard proposal={proposal} readOnly={readOnly} />;
  }
  if (e.kind === "repair_outcome") {
    const outcome = parseRepairOutcome(e.text);
    if (outcome) return <RepairOutcomeCard outcome={outcome} />;
  }
  if (e.kind === "delivery_timeline") {
    let timeline: import("../aiq/types").DeliveryTimeline | null = null;
    try {
      const raw = JSON.parse(e.text);
      if (raw && typeof raw === "object" && !Array.isArray(raw) && Array.isArray((raw as any).stages)) {
        timeline = raw as import("../aiq/types").DeliveryTimeline;
      }
    } catch { timeline = null; }
    if (timeline) return <DeliveryTimelineCard timeline={timeline} />;
  }
  // system
  // An execution check is the product's trust signal, not chatter: render it
  // as a verdict card whose status comes from the backend's own wording.
  const verdict = parseVerdict(e.text);
  if (verdict) return <VerdictCard verdict={verdict} />;
  // Continuation headers carry the entire compressed prior transcript as one
  // wall of protocol text; collapse them to a one-line toggle (expandable for
  // the full record).
  if (e.text.startsWith("You are continuing a previous task in this workspace.")) {
    return (
      <details class="sys-continued">
        <summary>{t("chat.continuedTask")}</summary>
        <pre>{e.text}</pre>
      </details>
    );
  }
  // Internal bridge telemetry: which transport handled the send. Kept in the
  // task log, but it is not conversation content — don't paint it in chat.
  if (e.text.startsWith("protocol preamble sent to ")) return null;
  // A protocol failure is a notice the reader must see, not quiet chatter.
  if (/malformed and could not be parsed/i.test(e.text)) {
    return <div class="sys-row sys-row-danger" role="alert"><Icon name="alert" size={14} /> <span>{e.text}</span></div>;
  }
  return <div class="sys-row">{e.text}</div>;
}

function ApprovalRequestDetail({ tool, args }: { tool: string; args: unknown }) {
  const summary = summarizeToolCall(tool, args);
  return (
    <>
      <div class="approval-summary">
        <span class="approval-action">{summary.action}</span>
        {summary.target ? (
          <code class="approval-target">{summary.target}</code>
        ) : (
          <span class="dim">no target argument</span>
        )}
      </div>
      <details class="approval-json">
        <summary>{t("chat.showFullArguments")}</summary>
        <BoundedPre text={toolArgsText(args)} limit={1200} preClass="tool-args" noun="arguments" />
      </details>
    </>
  );
}

function ApprovalCard() {
  const s = useStore();
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  // A new approval batch must not inherit decisions from a previous batch.
  const batchKey = s.pendingCalls.map((c) => c.id).join("|");
  useEffect(() => { setChoices({}); setSubmitting(false); }, [batchKey]);

  const choose = (id: string, approved: boolean) => setChoices((current) => ({ ...current, [id]: approved }));
  const submit = async (decisions: { id: string; approved: boolean }[]) => {
    if (submitting || decisions.length !== s.pendingCalls.length) return;
    setSubmitting(true);
    try {
      await cmd.approve(decisions);
      setState({ pendingCalls: [] });
    } catch (e) {
      setSubmitting(false);
      console.error(e);
      toast("error", `Could not submit approval decisions: ${String(e)}`);
    }
  };
  const allChosen = s.pendingCalls.length > 0 && s.pendingCalls.every((c) => choices[c.id] !== undefined);
  const allDecisions = s.pendingCalls.map((c) => ({ id: c.id, approved: choices[c.id] === true }));
  return (
    <div class="approval-card">
      <div class="approval-head">
        <span>Approval required — {s.pendingCalls.length} tool call(s)</span>
        <span class="approval-state" role="status">{t("chat.pendingDecision")}</span>
      </div>
      <div class="approval-sub">{t("chat.approvalHint")}</div>
      {s.pendingCalls.map((c) => (
        <div class="approval-item" key={c.id}>
          <div class="approval-row-head">
            <span class={`risk risk-${c.risk}`}>{c.risk}</span>
            <span class="tool-name">{c.tool}</span>
          </div>
          <ApprovalRequestDetail tool={c.tool} args={c.args} />
          {c.diff ? <button class="link" onClick={() => setState({ diffEntry: { taskId: s.taskId ?? "", entryId: -1, preview: c.diff } as any })}>{t("chat.previewDiff")}</button> : null}
          <div class="approval-actions">
            <button class={choices[c.id] === true ? "btn-ok selected" : "btn-ok"} disabled={submitting} aria-pressed={choices[c.id] === true} onClick={() => choose(c.id, true)}>{t("chat.approve")}</button>
            <button class={choices[c.id] === false ? "btn-no selected" : "btn-no"} disabled={submitting} aria-pressed={choices[c.id] === false} onClick={() => choose(c.id, false)}>{t("chat.reject")}</button>
            {choices[c.id] !== undefined ? <span class="dim">{choices[c.id] ? "Approved" : "Rejected"} — pending submit</span> : null}
          </div>
        </div>
      ))}
      <div class="approval-actions all">
        <button class="btn-ok" disabled={submitting} onClick={() => setChoices(Object.fromEntries(s.pendingCalls.map((c) => [c.id, true])))}>{t("chat.approveAll")}</button>
        <button class="btn-no" disabled={submitting} onClick={() => setChoices(Object.fromEntries(s.pendingCalls.map((c) => [c.id, false])))}>{t("chat.rejectAll")}</button>
        <button class="btn-ok" disabled={!allChosen || submitting} onClick={() => void submit(allDecisions)}>{submitting ? "Submitting…" : "Submit decisions"}</button>
      </div>
      {!allChosen ? <div class="dim">{t("chat.approvalHint2")}</div> : null}
    </div>
  );
}

function BridgeApprovalCard() {
  const s = useStore();
  const [submitting, setSubmitting] = useState(false);
  const request = s.bridgeApproval!;
  const decide = async (approved: boolean) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await cmd.bridgeApprove(request.request_id, approved);
      setState({ bridgeApproval: null });
      toast(approved ? "success" : "info", approved ? "Browser request approved and executed by Neelima." : "Browser request rejected; nothing was executed.");
    } catch (e) {
      setSubmitting(false);
      // The request may have already timed out or been decided elsewhere.
      toast("error", `Could not submit the decision: ${String(e)}`);
    }
  };
  return (
    <div class="approval-card bridge-approval">
      <div class="approval-head">{t("chat.approvalRequired")}</div>
      <div class="approval-origin">
        <span class="origin-chip"><Icon name="arrow-up-right" size={12} /> {request.site || "unknown site"}</span>
        <span>{t("chat.approvalFromExtension")}</span>
      </div>
      <div class="approval-item">
        <div class="approval-row-head">
          <span class="risk risk-high">{request.risk === "high" ? "high" : "read"}</span>
          <span class="tool-name">{request.tool}</span>
        </div>
        <ApprovalRequestDetail tool={request.tool} args={request.args} />
        <div class="approval-actions">
          <button class="btn-ok" disabled={submitting} onClick={() => void decide(true)}>{t("chat.approve")}</button>
          <button class="btn-no" disabled={submitting} onClick={() => void decide(false)}>{t("chat.reject")}</button>
        </div>
        <div class="dim">{t("chat.nothingRuns")}</div>
      </div>
    </div>
  );
}

export function ProviderWaitCard() {
  const s = useStore();
  const requestState = s.providerRequest ? providerStateLabel(s.providerRequest.state) : "waiting";
  const [elapsed, setElapsed] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [captureNote, setCaptureNote] = useState<string | null>(null);
  useEffect(() => {
    setElapsed(0);
    const t = setInterval(() => setElapsed((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [s.taskId]);
  const isWeb = s.providerSelected.startsWith("web:");
  const isLocal = s.providerSelected === "ollama" || s.providerSelected === "lmstudio";
  const providerName = isWeb
    ? (s.providers?.web ?? []).find((p: any) => p.id === s.providerSelected.slice(4))?.name ?? "the provider"
    : s.providerSelected === "ollama" ? "Ollama"
    : s.providerSelected === "lmstudio" ? "LM Studio"
    : "the provider";
  const capture = async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      const r = await cmd.captureReply();
      setCaptureNote(r.delivered
        ? "Reply captured and delivered to the conversation."
        : (r.reason ?? "No reply is visible on the provider page yet."));
    } catch (e) {
      setCaptureNote(`Capture failed: ${String(e)}`);
    } finally {
      setCapturing(false);
    }
  };
  return (
    <div class="approval-card">
      <div class="approval-head">Waiting for {providerName}'s reply… {elapsed}s</div>
      <div class="approval-item">
        <div class="dim">The reply appears here automatically as soon as the provider finishes. The provider keeps working while you use other parts of Neelima.</div>
        <div class="dim">Request: {requestState}{s.providerRequest?.provider ? ` · ${s.providerRequest.provider}` : ""}</div>
        {s.providerEventNote ? <div class="dim">{s.providerEventNote}</div> : null}
        {isWeb ? (
          <div class="approval-actions">
            <button class="btn-ok" disabled={capturing} onClick={() => void capture()}>{capturing ? "Capturing…" : "Capture current reply"}</button>
            <button class="btn-no" onClick={() => { setState({ view: "provider", providerAuthOpen: true }); cmd.webviewMode("provider").catch(() => {}); }}>{t("chat.openProviderWindow")}</button>
          </div>
        ) : isLocal ? (
          <div class="approval-actions">
            <button class="btn-no" onClick={() => setState({ settingsOpen: true })}>{t("chat.openSettings")}</button>
          </div>
        ) : null}
        {captureNote ? <div class="dim">{captureNote}</div> : null}
      </div>
    </div>
  );
}

function StreamPreview({ text }: { text: string }) {
  const s = useStore();
  // Incremental preview of the streaming reply through the same engine as the
  // final message, so code fences / math / links appear live. The tail cap
  // keeps this cheap for long file-writing replies; the engine's stable block
  // ids prevent flicker between chunks. The cap is the Optimizations setting
  // (`stream_preview_chars`); the built-in default matches the shipped value.
  const cap = streamPreviewChars(s.settings?.stream_preview_chars);
  const tail = text.length > cap ? text.slice(-cap) : text;
  return (
    <div class="stream-block">
      <div class="stream-head">
        <span class="stream-dot" />
        <span>{t("chat.liveReply")}</span>
        <span class="dim">
          {text.length > cap
            ? `Latest ${tail.length.toLocaleString()} of ${text.length.toLocaleString()} characters`
            : `${text.length.toLocaleString()} characters`}
        </span>
      </div>
      <RichMessage text={tail} messageId="stream-preview" source="assistant" streaming />
    </div>
  );
}

function RelayCard() {
  const s = useStore();
  const [text, setText] = [s.relayOutbound, (v: string) => setState({ relayOutbound: v })];
  return (
    <div class="relay-card">
      <div class="relay-head"><Icon name="mail" size={16} />{t("chat.manualRelay")}</div>
      <pre class="relay-text">{text}</pre>
      <div class="approval-actions">
        <button class="btn-ok" onClick={() => text && navigator.clipboard.writeText(text)}>{t("chat.copyPrompt")}</button>
      </div>
      <textarea
        class="relay-input"
        placeholder={t("chat.pasteReply")}
        onKeyDown={(ev: KeyboardEvent) => {
          if ((ev.target as HTMLTextAreaElement).value.trim()) {
            if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
              const v = (ev.target as HTMLTextAreaElement).value;
              cmd.relayReply(v).catch((e) => console.error(e));
              setState({ relayOutbound: null });
            }
          }
        }}
      />
      <button
        class="btn-ok"
        onClick={(ev: any) => {
          const ta = (ev.target as HTMLElement).closest(".relay-card")!.querySelector("textarea") as HTMLTextAreaElement;
          cmd.relayReply(ta.value).catch((e) => console.error(e));
          setState({ relayOutbound: null });
        }}
      >{t("chat.submitReply")}</button>
    </div>
  );
}

export default Chat;
