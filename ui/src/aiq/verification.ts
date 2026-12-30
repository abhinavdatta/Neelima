// AIQ-6: verification record parsing and taxonomy helpers (pure).
//
// The backend Verification Engine (AIQ-6 phase) will append transcript entries
// of kind "verification_report" whose text is a JSON document matching
// VerificationRecord. This module is the single trusted border between that
// payload and the UI:
//   - malformed or non-JSON text  -> null (the entry renders as a plain row)
//   - unknown status              -> "inconclusive" (never guessed upward)
//   - unknown stage state         -> "pending"
//   - missing arrays              -> empty arrays, never fabricated content
//
// It also provides the taxonomy labels used by the chat block and the Quality
// Center so both surfaces can never disagree.

import type {
  EvidenceRef,
  VerificationFinding,
  VerificationRecord,
  VerificationStage,
  VerificationStageState,
  VerificationStatus,
} from "./types";

/** Stable display order for the status taxonomy (worst last for scanning). */
export const STATUS_ORDER: VerificationStatus[] = [
  "verified",
  "unverified",
  "partial",
  "broken",
  "missing",
  "blocked",
  "inconclusive",
];

const STATUS_LABELS: Record<VerificationStatus, string> = {
  verified: "Implemented · verified",
  unverified: "Implemented · not verified",
  partial: "Partially implemented",
  broken: "Broken",
  missing: "Missing",
  blocked: "Blocked",
  inconclusive: "Inconclusive",
};

export function statusLabel(status: VerificationStatus): string {
  return STATUS_LABELS[status] ?? STATUS_LABELS.inconclusive;
}

const STAGE_STATES: VerificationStageState[] = ["pending", "running", "done", "failed", "cancelled"];

function parseStage(raw: unknown): VerificationStage | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.label !== "string" || !r.label.trim()) return null;
  const state = STAGE_STATES.includes(r.state as VerificationStageState)
    ? (r.state as VerificationStageState)
    : "pending";
  return {
    label: r.label,
    detail: typeof r.detail === "string" ? r.detail : null,
    state,
  };
}

const EVIDENCE_KINDS = new Set(["file", "test", "log", "trace", "screenshot"]);

function parseEvidence(raw: unknown): EvidenceRef | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.label !== "string" || !r.label.trim()) return null;
  const kind = EVIDENCE_KINDS.has(r.kind as string) ? (r.kind as EvidenceRef["kind"]) : "log";
  return {
    kind,
    label: r.label,
    detail: typeof r.detail === "string" ? r.detail : null,
  };
}

function parseFinding(raw: unknown): VerificationFinding | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.subject !== "string" || !r.subject.trim()) return null;
  const status: VerificationStatus = STATUS_ORDER.includes(r.status as VerificationStatus)
    ? (r.status as VerificationStatus)
    : "inconclusive";
  return {
    subject: r.subject,
    status,
    detail: typeof r.detail === "string" ? r.detail : null,
  };
}

/**
 * Parse one `verification_report` transcript entry. Returns null when the
 * text is not a record this build understands — the caller then renders the
 * raw text as an ordinary system row instead of guessing a structure.
 */
export function parseVerificationRecord(text: string): VerificationRecord | null {
  if (typeof text !== "string" || !text.trim()) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id.trim()) return null;
  if (typeof r.subject !== "string" || !r.subject.trim()) return null;
  const state = ["running", "done", "cancelled", "failed"].includes(r.state as string)
    ? (r.state as VerificationRecord["state"])
    : "running";
  const stages = Array.isArray(r.stages)
    ? r.stages.map(parseStage).filter((s): s is VerificationStage => s !== null)
    : [];
  const evidence = Array.isArray(r.evidence)
    ? r.evidence.map(parseEvidence).filter((e): e is EvidenceRef => e !== null)
    : [];
  const findings = Array.isArray(r.findings)
    ? r.findings.map(parseFinding).filter((f): f is VerificationFinding => f !== null)
    : [];
  return {
    id: r.id,
    conversation_id: typeof r.conversation_id === "string" ? r.conversation_id : null,
    subject: r.subject,
    requirement: typeof r.requirement === "string" ? r.requirement : null,
    state,
    stages,
    evidence,
    findings,
    summary: typeof r.summary === "string" ? r.summary : null,
    trace: typeof r.trace === "string" ? r.trace : null,
    started_ms: typeof r.started_ms === "number" ? r.started_ms : null,
    updated_ms: typeof r.updated_ms === "number" ? r.updated_ms : null,
  };
}

/** Compact stage summary for the block header: "4 done · 1 running". */
export function summarizeStages(stages: VerificationStage[]): string {
  const counts = new Map<VerificationStageState, number>();
  for (const stage of stages) counts.set(stage.state, (counts.get(stage.state) ?? 0) + 1);
  const parts: string[] = [];
  const order: VerificationStageState[] = ["running", "failed", "done", "cancelled", "pending"];
  for (const key of order) {
    const n = counts.get(key) ?? 0;
    if (n) parts.push(`${n} ${key}`);
  }
  return parts.join(" · ");
}

/** Status counts across records, ordered by STATUS_ORDER, zero entries dropped. */
export function statusCounts(records: VerificationRecord[]): Array<{ status: VerificationStatus; count: number }> {
  const counts = new Map<VerificationStatus, number>();
  for (const record of records) {
    for (const finding of record.findings) {
      counts.set(finding.status, (counts.get(finding.status) ?? 0) + 1);
    }
  }
  return STATUS_ORDER.map((status) => ({ status, count: counts.get(status) ?? 0 })).filter((c) => c.count > 0);
}
