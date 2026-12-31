// AIQ registry slice: keeps verification records and repair cards for the
// Quality Center view, plus the guarded usage-summary loader.
//
// Relationship to the transcript: chat renders AIQ blocks from TRANSCRIPT
// ENTRIES (persisted, replay-safe). This registry is a session view over the
// same entries so the Quality Center can read them without leaving chat.
// Nothing here fabricates data: every loader feature-detects the backend
// command and keeps the honest "not connected yet" state when absent.

import { getState, setState } from "../store";
import { cmd } from "../tauri";
import { parseRepairOutcome, parseRepairProposal } from "./repair";
import { buildSummaryFromEvents, normalizeUsageSummary } from "./usage";
import { parseVerificationRecord } from "./verification";
import type { RepairOutcome, RepairProposal, UsageSummary, VerificationRecord } from "./types";

export type AiqRepairCard =
  | { kind: "proposal"; proposal: RepairProposal; at: number }
  | { kind: "outcome"; outcome: RepairOutcome; at: number };

const MAX_RECORDS = 200;
const MAX_REPAIRS = 200;

/** Transcript entry kinds owned by the AIQ layer (parsed defensively). */
export const AIQ_ENTRY_KINDS = new Set([
  "verification_report",
  "repair_proposal",
  "repair_outcome",
  "delivery_timeline",
]);

function upsertRecord(record: VerificationRecord) {
  setState((s) => {
    const rest = s.aiqRecords.filter((r) => r.id !== record.id);
    const next = [...rest, { ...record, updated_ms: record.updated_ms ?? Date.now() }];
    // Newest last; bounded so a long session cannot grow the store forever.
    return { aiqRecords: next.slice(-MAX_RECORDS) };
  });
}

function upsertRepair(card: AiqRepairCard) {
  setState((s) => {
    const id = card.kind === "proposal" ? card.proposal.id : card.outcome.id;
    const rest = s.aiqRepairs.filter((c) => {
      const otherId = c.kind === "proposal" ? c.proposal.id : c.outcome.id;
      // A proposal and its outcome share an id by contract: the outcome
      // replaces the proposal in the registry (chat keeps both entries).
      return otherId !== id;
    });
    return { aiqRepairs: [...rest, card].slice(-MAX_REPAIRS) };
  });
}

/** Register one transcript entry into the registry. Safe on any entry: only
 *  AIQ kinds are parsed, everything else is ignored. */
export function registerFromEntry(entry: { kind?: unknown; text?: unknown; id?: unknown; ts?: unknown }): void {
  if (!entry || typeof entry.kind !== "string") return;
  if (!AIQ_ENTRY_KINDS.has(entry.kind)) return;
  const text = typeof entry.text === "string" ? entry.text : "";
  const conversation = getState().taskId ?? getState().openTask?.id ?? null;
  if (entry.kind === "verification_report") {
    const record = parseVerificationRecord(text);
    if (record) {
      upsertRecord({ ...record, conversation_id: record.conversation_id ?? conversation });
    }
    return;
  }
  if (entry.kind === "repair_proposal") {
    const proposal = parseRepairProposal(text);
    if (proposal) {
      upsertRepair({ kind: "proposal", proposal: { ...proposal, conversation_id: proposal.conversation_id ?? conversation }, at: Date.now() });
    }
    return;
  }
  if (entry.kind === "repair_outcome") {
    const outcome = parseRepairOutcome(text);
    if (outcome) {
      upsertRepair({ kind: "outcome", outcome: { ...outcome, conversation_id: outcome.conversation_id ?? conversation }, at: Date.now() });
    }
  }
  // delivery_timeline renders inline in chat only; no registry copy needed.
}

/**
 * Load the usage summary for a period. The backend command is feature-
 * detected: when this build's Rust core does not expose `usage_summary` yet
 * the summary stays null and the Usage view shows its honest "not connected"
 * state. The backend returns RAW events + pricing + budget; the summary is
 * built HERE from this module's tested aggregation (one summarizer, not
 * two). A failed or malformed read keeps null — a broken payload never
 * renders as numbers.
 */
export async function loadUsageSummary(period: "day" | "month" | "custom" = "month"): Promise<void> {
  const anyCmd = cmd as unknown as Record<string, unknown>;
  if (typeof anyCmd.usage_summary !== "function") {
    setState({ usageSummary: null });
    return;
  }
  try {
    const raw = await (anyCmd.usage_summary as (p: string) => Promise<unknown>)(period);
    // New contract: { events, pricing, budget, updated_ms }.
    const r = raw as Record<string, unknown>;
    if (r && typeof r === "object" && Array.isArray(r.events)) {
      const events = (r.events as unknown[]).filter(
        (event): event is import("./types").UsageEvent =>
          !!event && typeof event === "object" && typeof (event as Record<string, unknown>).request_id === "string",
      );
      const budgetRaw = r.budget as { soft?: unknown; currency?: unknown } | undefined;
      const budget =
        budgetRaw && typeof budgetRaw === "object"
          ? {
              soft: typeof budgetRaw.soft === "number" && Number.isFinite(budgetRaw.soft) ? budgetRaw.soft : null,
              currency: typeof budgetRaw.currency === "string" ? budgetRaw.currency : "USD",
            }
          : null;
      const summary = buildSummaryFromEvents(
        events,
        period,
        typeof r.updated_ms === "number" ? r.updated_ms : Date.now(),
        budget,
      );
      setState({ usageSummary: summary });
      return;
    }
    // Legacy/direct summary shape (kept for compatibility).
    setState({ usageSummary: normalizeUsageSummary(raw, period) });
  } catch {
    setState({ usageSummary: null });
  }
}

/** AIQ-7 repair decisions. The backend commands are feature-detected; when a
 *  decision cannot be honoured the button stays disabled rather than
 *  pretending to act. Returns true when a command actually ran. */
export async function decideRepair(id: string, decision: "approved" | "declined"): Promise<boolean> {
  const anyCmd = cmd as unknown as Record<string, unknown>;
  const fn = decision === "approved" ? anyCmd.aiq_repair_approve : anyCmd.aiq_repair_decline;
  if (typeof fn !== "function") return false;
  try {
    const state = getState();
    const card = state.aiqRepairs.find((c) => c.kind === "proposal" && c.proposal.id === id);
    const conversationId =
      (card && card.kind === "proposal" ? card.proposal.conversation_id : null) ??
      state.taskId ?? state.openTask?.id ?? null;
    if (!conversationId) return false;
    await (fn as (id: string, conversationId: string) => Promise<unknown>)(id, conversationId);
    setState((s) => ({
      aiqRepairs: s.aiqRepairs.map((card) =>
        card.kind === "proposal" && card.proposal.id === id
          ? { ...card, proposal: { ...card.proposal, state: decision } }
          : card,
      ),
    }));
    return true;
  } catch {
    return false;
  }
}

/** AIQ-6: load stored verification records (cross-session history) into the
 *  session registry used by the Quality Center. Feature-detected; a missing
 *  or failed read leaves the current registry untouched. */
export async function loadVerificationHistory(): Promise<void> {
  const anyCmd = cmd as unknown as Record<string, unknown>;
  if (typeof anyCmd.aiq_verification_history !== "function") return;
  try {
    const raw = await (anyCmd.aiq_verification_history as () => Promise<unknown>)();
    const records = (raw as { records?: unknown })?.records;
    if (!Array.isArray(records)) return;
    for (const record of records) {
      if (record && typeof record === "object" && typeof (record as VerificationRecord).id === "string") {
        upsertRecord(record as VerificationRecord);
      }
    }
  } catch {
    // Keep the current registry; never invent records.
  }
}

/** Feature-detect an optional AIQ backend command by name. Components use
 *  this to keep buttons honest: a missing AIQ phase disables the action and
 *  says so instead of pretending to act. */
export function aiqCommandAvailable(name: string): boolean {
  const anyCmd = cmd as unknown as Record<string, unknown>;
  return typeof anyCmd[name] === "function";
}

/** AIQ-6: start a verification run in a conversation. Feature-detected:
 *  returns the run id, or null when this build has no verification backend
 *  (the caller keeps the honest "not connected" behavior). */
export async function startVerification(subject: string, conversationId: string): Promise<string | null> {
  const anyCmd = cmd as unknown as Record<string, unknown>;
  if (typeof anyCmd.aiq_verification_start !== "function") return null;
  try {
    const id = await (anyCmd.aiq_verification_start as (p: { subject: string; conversationId: string }) => Promise<string>)({ subject, conversationId });
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

/** AIQ-6 cancellation, feature-detected like the repair decisions. */
export async function cancelVerification(id: string): Promise<boolean> {
  const anyCmd = cmd as unknown as Record<string, unknown>;
  if (typeof anyCmd.aiq_verification_cancel !== "function") return false;
  try {
    await (anyCmd.aiq_verification_cancel as (id: string) => Promise<unknown>)(id);
    setState((s) => ({
      aiqRecords: s.aiqRecords.map((r) => (r.id === id ? { ...r, state: "cancelled" } : r)),
    }));
    return true;
  } catch {
    return false;
  }
}
