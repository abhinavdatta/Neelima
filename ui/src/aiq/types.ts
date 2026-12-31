// AIQ roadmap shared types (AIQ-3/4/5/6/7 presentation layer).
//
// These types describe the contract the backend phases will fill in. The UI
// never invents values: every field that a backend has not produced yet stays
// absent/null and the components render honest "unknown / unavailable" states.
// Pure types only — no behavior here, matching the aiq module split.

/** AIQ-6: explicit verification status taxonomy. Nothing may upgrade a status:
 *  code existence is not "verified", a passing unit test is not end-to-end. */
export type VerificationStatus =
  | "verified"        // implemented and verified
  | "unverified"      // implemented but not verified
  | "partial"         // partially implemented
  | "broken"
  | "missing"
  | "blocked"
  | "inconclusive";

export type VerificationStageState = "pending" | "running" | "done" | "failed" | "cancelled";

export interface VerificationStage {
  label: string;
  detail?: string | null;
  state: VerificationStageState;
}

/** One inspectable piece of evidence: a file, a test, a log line, a trace id,
 *  a screenshot reference. Labels only — content stays in its own surface. */
export interface EvidenceRef {
  kind: "file" | "test" | "log" | "trace" | "screenshot";
  label: string;
  detail?: string | null;
}

export interface VerificationFinding {
  subject: string;
  status: VerificationStatus;
  detail?: string | null;
}

/** AIQ-6 verification record. Arrives as a transcript entry of kind
 *  `verification_report` whose text is the JSON shape produced by the
 *  backend Verification Engine (AIQ-6 phase). The UI renders it as a
 *  collapsible in-chat activity block. */
export interface VerificationRecord {
  id: string;
  conversation_id?: string | null;
  subject: string;
  requirement?: string | null;
  state: "running" | "done" | "cancelled" | "failed";
  stages: VerificationStage[];
  evidence: EvidenceRef[];
  findings: VerificationFinding[];
  summary?: string | null;
  trace?: string | null;
  started_ms?: number | null;
  updated_ms?: number | null;
}

/** AIQ-7: controlled repair workflow. A proposal card authorizes ONLY the
 *  listed changes; approval of an audit never implies approval of a repair. */
export interface RepairProposal {
  id: string;
  conversation_id?: string | null;
  title: string;
  problem: string;
  root_cause: string;
  change: string;
  files: string[];
  expected: string;
  regressions?: string | null;
  tests: string[];
  rollback?: string | null;
  trace?: string | null;
  state?: "awaiting" | "approved" | "declined";
}

/** AIQ-7 repair outcomes. A patch that applies cleanly is NOT automatically
 *  "fixed_verified" — only the backend's own classification is shown. */
export type RepairOutcomeStatus =
  | "fixed_verified"
  | "fixed_unverified"
  | "partial"
  | "failed"
  | "blocked"
  | "needs_decision";

export interface RepairOutcome {
  id: string;
  conversation_id?: string | null;
  title: string;
  status: RepairOutcomeStatus;
  changed: string[];
  tests_summary?: string | null;
  unverified?: string | null;
  evidence?: string[];
  note?: string | null;
}

/** AIQ-0/AIQ-2: one measured stage of the response-delivery pipeline.
 *  `budget_ms` is the investigation budget from the AIQ-2 prompt (completion
 *  detection ≤ 500 ms, bridge/backend ≤ 500 ms, state update ≤ 200 ms,
 *  renderer measured separately). Only `source: "measured"` timelines may
 *  claim the numbers are real. */
export interface DeliveryStage {
  label: string;
  /** Milliseconds after the timeline's t0 (provider response completion). */
  offset_ms: number;
  budget_ms?: number | null;
}

export interface DeliveryTimeline {
  id: string;
  conversation_id?: string | null;
  stages: DeliveryStage[];
  total_ms?: number | null;
  goal_ms?: number | null;
  source: "measured" | "unmeasured";
}

/** AIQ-5: source labels. Every displayed number carries one. "reported" is
 *  provider-reported usage; "estimated" is a local estimate; "unavailable"
 *  means the value is genuinely unknown and MUST be shown as such. */
export type UsageSource = "reported" | "estimated" | "unavailable" | "subscription" | "local";

export interface UsagePricing {
  /** Price per 1M tokens, in `currency`. Null when unknown — never guessed. */
  input_per_m?: number | null;
  output_per_m?: number | null;
  /** Pricing version id, e.g. "v2026-12-01". */
  version?: string | null;
  /** Effective date of this pricing version, e.g. "2026-12-01". */
  effective?: string | null;
}

export interface UsageRow {
  provider: string;
  model: string;
  requests: number;
  tokens_in?: number | null;
  tokens_out?: number | null;
  cached?: number | null;
  reasoning?: number | null;
  cost?: number | null;
  currency?: string | null;
  source: UsageSource;
  pricing?: UsagePricing | null;
  note?: string | null;
}

export interface UsagePoint {
  /** Day key "YYYY-MM-DD". */
  day: string;
  cost?: number | null;
  source: UsageSource;
}

export interface UsageSummary {
  period: "day" | "month" | "custom";
  requests: number;
  tokens_in?: number | null;
  tokens_out?: number | null;
  cached?: number | null;
  reasoning?: number | null;
  estimated_cost?: number | null;
  currency: string;
  rows: UsageRow[];
  daily?: UsagePoint[];
  budget?: { soft: number | null; currency: string } | null;
  updated_ms?: number | null;
}

/** AIQ-5 raw usage event (backend contract). `request_id` is the dedupe key;
 *  a retried request re-reports the same id or references the original via
 *  `retry_of` — both are collapsed so a retry is never counted twice. */
export interface UsageEvent {
  request_id: string;
  provider: string;
  model: string;
  ts: number;
  tokens_in?: number | null;
  tokens_out?: number | null;
  cached?: number | null;
  reasoning?: number | null;
  cost?: number | null;
  source: UsageSource;
  retry_of?: string | null;
}

/** AIQ-3A capability provenance — matches the Rust enum strings 1:1. */
export type CapabilityProvenanceBackend =
  | "provider-reported"
  | "official docs"
  | "UI-observed"
  | "user-declared"
  | "inferred"
  | "unknown";

/** AIQ-3A: one stated capability value. `value: null` + "unknown" means the
 *  registry has no evidence and MUST be displayed as unknown. */
export interface AiqStated<T> {
  value: T | null;
  provenance: CapabilityProvenanceBackend;
  retrieved_at_ms?: number | null;
  source?: string | null;
}

/** AIQ-3A: one registry record (provider, model). Every capability carries
 *  its own provenance; unknown stays visibly unknown. */
export interface AiqCapabilityRecord {
  provider_id: string;
  model: string;
  context_window_tokens: AiqStated<number>;
  max_output_tokens: AiqStated<number>;
  reasoning_levels: AiqStated<string[]>;
  streaming: AiqStated<boolean>;
  tool_calling: AiqStated<boolean>;
  vision: AiqStated<boolean>;
  file_support: AiqStated<boolean>;
  structured_output: AiqStated<boolean>;
  availability: AiqStated<string>;
  pricing_version: AiqStated<string>;
  rate_limit_note: AiqStated<string>;
  may_be_stale?: boolean;
}

/** AIQ-3B: context plan verdicts. Unknown capacity never judges fitting. */
export type ContextVerdict = "unknown" | "fits" | "needs_summary" | "overflow";

export interface ContextPlan {
  provider_id: string;
  model: string;
  conversation_id: string | null;
  capacity_known: boolean;
  capacity_tokens: number | null;
  capacity_provenance: string;
  capacity_may_be_stale: boolean;
  reserves: { system_tokens: number; output_tokens: number; reasoning_tokens: number };
  history_estimate_tokens: number;
  history_entries: number;
  available_for_history_tokens: number | null;
  verdict: ContextVerdict;
}
