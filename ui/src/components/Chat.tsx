// Chat transcript: user bubbles, assistant replies, tool-call cards with
// status + live output, diff buttons, approval queue, relay card, "worked for"
// divider, and read-only history view (view === "task").
import { useEffect, useRef, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { Icon } from "./Icon";
import { BoundedPre } from "./BoundedPre";
import { ChatMarkdown } from "./ChatMarkdown";
import { CopyButton } from "./CopyButton";
import { VerdictCard } from "./VerdictCard";
import { summarizeToolCall } from "../approvalSummary";
import { parseVerdict } from "../verdict";
import type { TranscriptEntry } from "../types";
import { providerStateLabel } from "../providerStatus";
import { executionStatusLabel, formatExecutionDuration, formatExitCode } from "../executionHistory";
import { userImagesFor } from "../userImageEcho";

export function Chat() {
  const s = useStore();
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [s.entries.length, s.pendingCalls.length]);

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
    <div class="chat">
      {s.activeTaskSkills.length > 0 ? <div class="active-skills-note"><b>Active task skills:</b> {s.activeTaskSkills.join(", ")} <span>· untrusted guidance</span></div> : null}
      {s.entries.map((e) => <Entry key={`${e.ts}-${e.id}`} e={e} taskId={s.taskId ?? s.openTask?.id ?? ""} readOnly={readOnly} />)}

      {s.pendingCalls.length > 0 ? <ApprovalCard /> : null}
      {s.bridgeApproval ? <BridgeApprovalCard /> : null}
      {s.agentState === "waiting_for_ai" && s.providerSelected !== "manual" ? <ProviderWaitCard /> : null}
      {s.streamText && s.agentState === "waiting_for_ai" ? <StreamPreview text={s.streamText} /> : null}
      {s.relayOutbound && s.agentState === "waiting_for_ai" ? <RelayCard /> : null}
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

function Entry({ e, taskId, readOnly }: { e: TranscriptEntry; taskId: string; readOnly: boolean }) {
  if (e.kind === "user_prompt") {
    const images = userImagesFor(e.text);
    return (
      <div class="bubble-user">
        {images.length ? (
          <div class="bubble-images" aria-label="Pasted images">
            {images.map((src, index) => <img class="bubble-image" key={index} src={src} alt={`Pasted image ${index + 1}`} loading="lazy" />)}
          </div>
        ) : null}
        <div class="bubble-text">{e.text}</div>
        <div class="msg-actions"><CopyButton text={e.text} label="Copy message" compact /></div>
      </div>
    );
  }
  if (e.kind === "assistant") {
    return (
      <div class="msg-block">
        <div class="msg-text"><ChatMarkdown text={e.text} /></div>
      {e.injection_warning ? <div class="inj-warn"><Icon name="alert" size={15} /> Untrusted content warning: {e.injection_warning}</div> : null}
        <div class="msg-actions"><CopyButton text={e.text} label="Copy reply" compact /></div>
      </div>
    );
  }
  if (e.kind === "tool_calls") {
    return (
      <div class="msg-block">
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
                  <button class="link" onClick={() => setState({ diffEntry: { taskId, entryId: e.id } })}>View diff</button>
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
    );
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
        <summary>Continued from a previous task — prior context carried over</summary>
        <pre>{e.text}</pre>
      </details>
    );
  }
  // Internal bridge telemetry: which transport handled the send. Kept in the
  // task log, but it is not conversation content — don't paint it in chat.
  if (e.text.startsWith("protocol preamble sent to ")) return null;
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
        <summary>Show full arguments</summary>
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
      <div class="approval-head">Approval required — {s.pendingCalls.length} tool call(s)</div>
      <div class="approval-sub">Approve or reject every item, then submit once. Nothing runs before you submit.</div>
      {s.pendingCalls.map((c) => (
        <div class="approval-item" key={c.id}>
          <div class="approval-row-head">
            <span class={`risk risk-${c.risk}`}>{c.risk}</span>
            <span class="tool-name">{c.tool}</span>
          </div>
          <ApprovalRequestDetail tool={c.tool} args={c.args} />
          {c.diff ? <button class="link" onClick={() => setState({ diffEntry: { taskId: s.taskId ?? "", entryId: -1, preview: c.diff } as any })}>Preview diff</button> : null}
          <div class="approval-actions">
            <button class={choices[c.id] === true ? "btn-ok selected" : "btn-ok"} disabled={submitting} aria-pressed={choices[c.id] === true} onClick={() => choose(c.id, true)}>Approve</button>
            <button class={choices[c.id] === false ? "btn-no selected" : "btn-no"} disabled={submitting} aria-pressed={choices[c.id] === false} onClick={() => choose(c.id, false)}>Reject</button>
            {choices[c.id] !== undefined ? <span class="dim">{choices[c.id] ? "Approved" : "Rejected"} — pending submit</span> : null}
          </div>
        </div>
      ))}
      <div class="approval-actions all">
        <button class="btn-ok" disabled={submitting} onClick={() => setChoices(Object.fromEntries(s.pendingCalls.map((c) => [c.id, true])))}>Approve all</button>
        <button class="btn-no" disabled={submitting} onClick={() => setChoices(Object.fromEntries(s.pendingCalls.map((c) => [c.id, false])))}>Reject all</button>
        <button class="btn-ok" disabled={!allChosen || submitting} onClick={() => void submit(allDecisions)}>{submitting ? "Submitting…" : "Submit decisions"}</button>
      </div>
      {!allChosen ? <div class="dim">Choose Approve or Reject for every item before submitting. Unselected items are never implicitly rejected.</div> : null}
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
      <div class="approval-head">Approval required — browser extension request</div>
      <div class="approval-origin">
        <span class="origin-chip"><Icon name="arrow-up-right" size={12} /> {request.site || "unknown site"}</span>
        <span>From the browser extension, not the agent. This site asked Neelima to run a tool in your workspace.</span>
      </div>
      <div class="approval-item">
        <div class="approval-row-head">
          <span class="risk risk-high">{request.risk === "high" ? "high" : "read"}</span>
          <span class="tool-name">{request.tool}</span>
        </div>
        <ApprovalRequestDetail tool={request.tool} args={request.args} />
        <div class="approval-actions">
          <button class="btn-ok" disabled={submitting} onClick={() => void decide(true)}>Approve</button>
          <button class="btn-no" disabled={submitting} onClick={() => void decide(false)}>Reject</button>
        </div>
        <div class="dim">Nothing runs until you decide. The request times out after 2 minutes.</div>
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
            <button class="btn-no" onClick={() => { setState({ view: "provider", providerAuthOpen: true }); cmd.webviewMode("provider").catch(() => {}); }}>Open provider window</button>
          </div>
        ) : isLocal ? (
          <div class="approval-actions">
            <button class="btn-no" onClick={() => setState({ settingsOpen: true })}>Open Settings</button>
          </div>
        ) : null}
        {captureNote ? <div class="dim">{captureNote}</div> : null}
      </div>
    </div>
  );
}

function StreamPreview({ text }: { text: string }) {
  // Display-only: the tail keeps this cheap for long file-writing replies.
  const tail = text.length > 2400 ? text.slice(-2400) : text;
  return (
    <div class="stream-block">
      <div class="stream-head">
        <span class="stream-dot" />
        <span>Live reply…</span>
        <span class="dim">
          {text.length > 2400
            ? `Latest ${tail.length.toLocaleString()} of ${text.length.toLocaleString()} characters`
            : `${text.length.toLocaleString()} characters`}
        </span>
      </div>
      <pre>{tail}</pre>
    </div>
  );
}

function RelayCard() {
  const s = useStore();
  const [text, setText] = [s.relayOutbound, (v: string) => setState({ relayOutbound: v })];
  return (
    <div class="relay-card">
      <div class="relay-head"><Icon name="mail" size={16} /> Manual relay — copy this into your chat, then paste the reply back</div>
      <pre class="relay-text">{text}</pre>
      <div class="approval-actions">
        <button class="btn-ok" onClick={() => text && navigator.clipboard.writeText(text)}>Copy prompt</button>
      </div>
      <textarea
        class="relay-input"
        placeholder="Paste the assistant's reply here…"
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
      >
        Submit reply (Ctrl+Enter also works)
      </button>
    </div>
  );
}

export default Chat;
