// AIQ-6: in-chat verification activity block + AIQ-7 repair cards +
// AIQ-0/2 delivery timeline. One module for the three chat transcript blocks
// so they share the status-chip vocabulary and collapse behavior.
//
// Rendering rules:
//   - the block is collapsible (details/summary) like ActivityTimeline; a
//     running block starts expanded, a finished one starts collapsed
//   - evidence chips are labels only (kind + label + optional detail)
//   - statuses come from the parsed record only; nothing is upgraded
//   - repair approval buttons feature-detect the backend commands (AIQ-7
//     phase) and stay disabled with an honest tooltip while absent
import { useState } from "preact/hooks";
import { Icon, type IconName } from "../Icon";
import { statusLabel, summarizeStages } from "../../aiq/verification";
import { outcomeLabel } from "../../aiq/repair";
import { aiqCommandAvailable, cancelVerification, decideRepair } from "../../aiq/store";
import type { DeliveryTimeline, RepairOutcome, RepairProposal, VerificationRecord, VerificationStageState, VerificationStatus } from "../../aiq/types";

const STATUS_CLASS: Record<VerificationStatus, string> = {
  verified: "ok",
  unverified: "unv",
  partial: "part",
  broken: "broken",
  missing: "missing",
  blocked: "blocked",
  inconclusive: "inconcl",
};

function StatusChip({ status }: { status: VerificationStatus }) {
  return <span class={`aiq-status ${STATUS_CLASS[status]}`}>{statusLabel(status)}</span>;
}

const STAGE_ICON: Record<VerificationStageState, { name: IconName; spin?: boolean }> = {
  pending: { name: "circle" },
  running: { name: "refresh", spin: true },
  done: { name: "check" },
  failed: { name: "close" },
  cancelled: { name: "minus" },
};

export function VerificationBlock({ record, readOnly }: { record: VerificationRecord; readOnly?: boolean }) {
  const [cancelState, setCancelState] = useState<"idle" | "unsupported" | "cancelled" | "failed">("idle");
  const running = record.state === "running";
  const cancelSupported = aiqCommandAvailable("aiq_verification_cancel");
  const onToggle = (event: any) => {
    // A running verification stays visually alive when collapsed; the dot in
    // the summary keeps its pulse either way.
    event.currentTarget?.setAttribute("data-user-opened", event.currentTarget?.open ? "1" : "0");
  };
  const requestCancel = async () => {
    if (readOnly || !running) return;
    if (!cancelSupported) {
      setCancelState("unsupported");
      return;
    }
    const ok = await cancelVerification(record.id);
    setCancelState(ok ? "cancelled" : "failed");
  };
  return (
    <details class={`aiq-verify${running ? " is-running" : ""}`} open={running} onToggle={onToggle}>
      <summary class="aiq-verify-head">
        <span class={`aiq-dot${running ? " pulse" : ""}`} aria-hidden="true" />
        <span class="aiq-verify-title">
          Verifying: {record.subject}
          {record.requirement ? <span class="aiq-verify-req"> ({record.requirement})</span> : null}
        </span>
        <span class="aiq-verify-meta">
          {running ? (
            <span class="aiq-status part">Running</span>
          ) : (
            <span class={`aiq-status ${record.state === "failed" ? "broken" : record.state === "cancelled" ? "missing" : "ok"}`}>
              {record.state === "failed" ? "Failed" : record.state === "cancelled" ? "Cancelled" : "Complete"}
            </span>
          )}
          {record.stages.length ? <span class="aiq-verify-count">{summarizeStages(record.stages)}</span> : null}
          {running && !readOnly ? (
            <button
              type="button"
              class="ghost"
              disabled={cancelState === "cancelled" || cancelState === "unsupported"}
              title={cancelState === "unsupported" || !cancelSupported ? "Cancellation needs the AIQ-6 backend command, which this build does not expose yet." : "Cancel this verification. Partial results are kept."}
              onClick={(event: any) => {
                event.preventDefault();
                event.stopPropagation();
                void requestCancel();
              }}
            >
              {cancelState === "cancelled" ? "Cancelling" : "Cancel"}
            </button>
          ) : null}
        </span>
        <Icon name="chevron" size={14} class="aiq-chev" />
      </summary>
      <div class="aiq-verify-body">
        {record.stages.length ? (
          <div class="aiq-stages">
            {record.stages.map((stage, index) => {
              const icon = STAGE_ICON[stage.state];
              return (
                <div key={index} class={`aiq-stage is-${stage.state}`}>
                  <span class="aiq-stage-ic">
                    <Icon name={icon.name} size={11} />
                  </span>
                  <span class="aiq-stage-label">
                    {stage.label}
                    {stage.detail ? <span class="aiq-stage-detail"> — {stage.detail}</span> : null}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}
        {record.evidence.length ? (
          <div class="aiq-evidence">
            <div class="aiq-section-label">Evidence</div>
            <div class="aiq-evidence-row">
              {record.evidence.map((item, index) => (
                <span key={index} class="aiq-evi" title={`${item.kind}${item.detail ? ` — ${item.detail}` : ""}`}>
                  <Icon name={item.kind === "file" ? "file" : item.kind === "test" ? "check" : item.kind === "trace" ? "activity" : item.kind === "screenshot" ? "image" : "text"} size={11} />
                  {item.label}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {record.findings.length ? (
          <div class="aiq-findings">
            <div class="aiq-section-label">Findings</div>
            {record.findings.map((finding, index) => (
              <div key={index} class="aiq-finding">
                <StatusChip status={finding.status} />
                <span class="aiq-finding-subject">
                  {finding.subject}
                  {finding.detail ? <span class="aiq-finding-detail"> — {finding.detail}</span> : null}
                </span>
              </div>
            ))}
            <div class="aiq-taxonomy" title="Verification status taxonomy — statuses are produced by the Verification Engine, never guessed by the UI">
              <span class="aiq-section-label">Taxonomy</span>
              {(["verified", "unverified", "partial", "broken", "missing", "blocked", "inconclusive"] as VerificationStatus[]).map((status) => (
                <span key={status} class={`aiq-status mini ${STATUS_CLASS[status]}`}>{status}</span>
              ))}
            </div>
          </div>
        ) : null}
        {record.summary ? <div class="aiq-verify-summary">{record.summary}</div> : null}
        {record.trace ? <div class="aiq-trace">trace · {record.trace}</div> : null}
      </div>
    </details>
  );
}

export function RepairProposalCard({ proposal, readOnly }: { proposal: RepairProposal; readOnly?: boolean }) {
  const repairSupported = aiqCommandAvailable("aiq_repair_approve");
  const [state, setState] = useState<"idle" | "unsupported" | "sent">(proposal.state && proposal.state !== "awaiting" ? "sent" : "idle");
  const decide = async (decision: "approved" | "declined") => {
    if (readOnly || state !== "idle") return;
    if (!repairSupported) {
      setState("unsupported");
      return;
    }
    const ok = await decideRepair(proposal.id, decision);
    setState(ok ? "sent" : "unsupported");
  };
  const awaiting = state === "idle";
  const unsupported = state === "unsupported";
  const locked = readOnly || !awaiting || unsupported;
  return (
    <details class="aiq-repair" open>
      <summary class="aiq-repair-head">
        <Icon name="shield" size={14} />
        <span class="aiq-verify-title">Repair proposal — approval required</span>
        <span class="aiq-status part">{awaiting ? "Awaiting approval" : proposal.state === "approved" ? "Approved" : "Declined"}</span>
        <Icon name="chevron" size={14} class="aiq-chev" />
      </summary>
      <div class="aiq-repair-body">
        <dl class="aiq-kv">
          <dt>Problem</dt><dd>{proposal.problem}</dd>
          <dt>Root cause</dt><dd>{proposal.root_cause}</dd>
          <dt>Proposed change</dt><dd>{proposal.change}</dd>
          <dt>Files</dt>
          <dd>
            <span class="aiq-files">
              {proposal.files.map((file) => <span key={file} class="aiq-evi">{file}</span>)}
            </span>
          </dd>
          <dt>Expected behavior</dt><dd>{proposal.expected}</dd>
          {proposal.regressions ? <><dt>Potential regressions</dt><dd>{proposal.regressions}</dd></> : null}
          <dt>Tests to run</dt>
          <dd>
            <span class="aiq-files">
              {proposal.tests.map((test) => <span key={test} class="aiq-evi">{test}</span>)}
            </span>
          </dd>
          {proposal.rollback ? <><dt>Rollback</dt><dd>{proposal.rollback}</dd></> : null}
          {proposal.trace ? <><dt>Trace</dt><dd class="aiq-trace-inline">{proposal.trace}</dd></> : null}
        </dl>
        <div class="aiq-repair-actions">
          <button
            type="button"
            class="btn-primary"
            disabled={locked}
            title={unsupported || !repairSupported ? "The AIQ-7 repair commands are not exposed by this build's backend yet — nothing can be approved until they exist." : "Approve ONLY the changes listed above"}
            onClick={() => void decide("approved")}
          >
            Approve repair
          </button>
          <button
            type="button"
            class="ghost"
            disabled={locked}
            title={unsupported || !repairSupported ? "The AIQ-7 repair commands are not exposed by this build's backend yet." : "Decline this proposal"}
            onClick={() => void decide("declined")}
          >
            Decline
          </button>
          {unsupported ? <span class="aiq-unsupported">Repair commands are not connected in this build — the card stays read-only instead of pretending.</span> : null}
        </div>
        <p class="aiq-fine">Approving this card authorizes only the changes listed above. Reviewing an audit never authorizes a repair; nothing has been modified by this card alone.</p>
      </div>
    </details>
  );
}

const OUTCOME_CLASS: Record<RepairOutcome["status"], string> = {
  fixed_verified: "ok",
  fixed_unverified: "unv",
  partial: "part",
  failed: "broken",
  blocked: "blocked",
  needs_decision: "part",
};

export function RepairOutcomeCard({ outcome }: { outcome: RepairOutcome }) {
  return (
    <details class="aiq-repair aiq-repair-outcome" open>
      <summary class="aiq-repair-head">
        <Icon name="edit" size={14} />
        <span class="aiq-verify-title">{outcome.title}</span>
        <span class={`aiq-status ${OUTCOME_CLASS[outcome.status]}`}>{outcomeLabel(outcome.status)}</span>
        <Icon name="chevron" size={14} class="aiq-chev" />
      </summary>
      <div class="aiq-repair-body">
        <dl class="aiq-kv">
          <dt>Changed</dt>
          <dd>
            {outcome.changed.length ? (
              <span class="aiq-files">
                {outcome.changed.map((file) => <span key={file} class="aiq-evi">{file}</span>)}
              </span>
            ) : "—"}
          </dd>
          {outcome.tests_summary ? <><dt>Tests</dt><dd>{outcome.tests_summary}</dd></> : null}
          {outcome.unverified ? <><dt>Not yet verified</dt><dd>{outcome.unverified}</dd></> : null}
          {outcome.evidence && outcome.evidence.length ? (
            <>
              <dt>Evidence</dt>
              <dd>
                <span class="aiq-files">
                  {outcome.evidence.map((item) => <span key={item} class="aiq-evi">{item}</span>)}
                </span>
              </dd>
            </>
          ) : null}
          {outcome.note ? <><dt>Note</dt><dd>{outcome.note}</dd></> : null}
        </dl>
        <p class="aiq-fine">A patch that applies cleanly is not proof of correct behavior — the status above comes from the repair engine's own verification, never from the patch application.</p>
      </div>
    </details>
  );
}

const OVER_BUDGET_FACTOR = 1.0;

export function DeliveryTimelineCard({ timeline }: { timeline: DeliveryTimeline }) {
  const stages = Array.isArray(timeline.stages) ? timeline.stages : [];
  let previous = 0;
  const total = typeof timeline.total_ms === "number"
    ? timeline.total_ms
    : stages.length
      ? stages[stages.length - 1].offset_ms
      : null;
  return (
    <details class="aiq-timeline">
      <summary class="aiq-verify-head">
        <Icon name="activity" size={14} />
        <span class="aiq-verify-title">Delivery timeline</span>
        <span class="aiq-verify-meta">
          {timeline.source === "measured"
            ? <span class="aiq-status ok">measured</span>
            : <span class="aiq-status missing">unverified timings</span>}
          {total != null ? <span class="aiq-verify-count">{(total / 1000).toFixed(2)} s{timeline.goal_ms ? ` / goal ${(timeline.goal_ms / 1000).toFixed(1)} s` : ""}</span> : null}
        </span>
        <Icon name="chevron" size={14} class="aiq-chev" />
      </summary>
      <div class="aiq-verify-body">
        <div class="aiq-tl">
          {stages.map((stage, index) => {
            const stepMs = stage.offset_ms - previous;
            const budget = typeof stage.budget_ms === "number" ? stage.budget_ms : null;
            const over = budget != null && stepMs > budget * (1 + OVER_BUDGET_FACTOR * 0);
            previous = stage.offset_ms;
            return (
              <div key={index} class={`aiq-tl-row${over ? " over" : ""}`}>
                <span class="aiq-tl-label">{stage.label}</span>
                <span class="aiq-tl-ms">+{(stage.offset_ms / 1000).toFixed(2)} s</span>
                <span class="aiq-tl-budget">
                  {budget != null ? `budget ≤ ${(budget / 1000).toFixed(2)} s${over ? " — over" : ""}` : "measured"}
                </span>
              </div>
            );
          })}
        </div>
        <p class="aiq-fine">
          {timeline.source === "measured"
            ? "Stage timings come from the delivery instrumentation (AIQ-0/2). Budgets are investigation targets, not guarantees."
            : "These timings are NOT measured values — the delivery instrumentation phase has not run. They must never be quoted as performance results."}
        </p>
      </div>
    </details>
  );
}
