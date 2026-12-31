// AIQ-7: repair proposal / outcome parsing (pure).
//
// Contract: the backend Controlled Repair Engine (AIQ-7 phase) appends
// transcript entries of kind "repair_proposal" and "repair_outcome" whose
// text is a JSON document. This module is the trusted border: anything that
// does not match parses to null and the transcript row renders as plain text
// rather than a card that pretends to be authorized work.
//
// The approval card must always carry the full authorization scope (files,
// tests, rollback). A proposal missing its file list is refused here — an
// approval card without an explicit scope must never exist.

import type { RepairOutcome, RepairOutcomeStatus, RepairProposal } from "./types";

const OUTCOME_STATUSES: RepairOutcomeStatus[] = [
  "fixed_verified",
  "fixed_unverified",
  "partial",
  "failed",
  "blocked",
  "needs_decision",
];

export const OUTCOME_LABELS: Record<RepairOutcomeStatus, string> = {
  fixed_verified: "Fixed · verified",
  fixed_unverified: "Fixed · not fully verified",
  partial: "Partially repaired",
  failed: "Repair failed",
  blocked: "Blocked",
  needs_decision: "Requires user decision",
};

export function outcomeLabel(status: RepairOutcomeStatus): string {
  return OUTCOME_LABELS[status] ?? "Repair outcome";
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    : [];
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Parse a `repair_proposal` entry. Null when the scope is missing/invalid. */
export function parseRepairProposal(text: string): RepairProposal | null {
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
  if (typeof r.title !== "string" || !r.title.trim()) return null;
  const files = stringArray(r.files);
  // No explicit file scope -> no approval card. The card's whole contract is
  // "approving authorizes ONLY the changes listed"; an empty list is an
  // unbounded authorization and is refused by design.
  if (!files.length) return null;
  const tests = stringArray(r.tests);
  if (!tests.length) return null;
  const state = ["awaiting", "approved", "declined"].includes(r.state as string)
    ? (r.state as RepairProposal["state"])
    : "awaiting";
  return {
    id: r.id,
    conversation_id: typeof r.conversation_id === "string" ? r.conversation_id : null,
    title: r.title,
    problem: typeof r.problem === "string" ? r.problem : "",
    root_cause: typeof r.root_cause === "string" ? r.root_cause : "",
    change: typeof r.change === "string" ? r.change : "",
    files,
    expected: typeof r.expected === "string" ? r.expected : "",
    regressions: optionalString(r.regressions),
    tests,
    rollback: optionalString(r.rollback),
    trace: optionalString(r.trace),
    state,
  };
}

/** Parse a `repair_outcome` entry. Null when the status is unrecognizable. */
export function parseRepairOutcome(text: string): RepairOutcome | null {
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
  if (!OUTCOME_STATUSES.includes(r.status as RepairOutcomeStatus)) return null;
  return {
    id: r.id,
    conversation_id: typeof r.conversation_id === "string" ? r.conversation_id : null,
    title: typeof r.title === "string" && r.title.trim() ? r.title : "Repair outcome",
    status: r.status as RepairOutcomeStatus,
    changed: stringArray(r.changed),
    tests_summary: optionalString(r.tests_summary),
    unverified: optionalString(r.unverified),
    evidence: stringArray(r.evidence),
    note: optionalString(r.note),
  };
}
