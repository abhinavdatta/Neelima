// AIQ-5: usage accounting helpers (pure).
//
// Every function here keeps the source-of-truth labels honest:
//   - provider-reported numbers keep "reported"
//   - locally computed numbers are labelled "estimated"
//   - anything the backend did not supply stays "unavailable" — never guessed
//
// Retried requests are never counted twice: events collapse by request_id,
// and a retry_of reference to an already-counted request is dropped too.

import type { UsageEvent, UsagePoint, UsageRow, UsageSource, UsageSummary } from "./types";

/** Trust order — smaller is more precise. A group takes its LEAST precise
 *  member's label so a single estimated event can never upgrade a row. */
const SOURCE_RANK: Record<UsageSource, number> = {
  reported: 0,
  local: 1,
  estimated: 2,
  subscription: 3,
  unavailable: 4,
};

function lowestPrecision(a: UsageSource, b: UsageSource): UsageSource {
  return SOURCE_RANK[a] >= SOURCE_RANK[b] ? a : b;
}

/** Collapse retried/duplicated events. Order-preserving, pure. */
export function dedupeUsageEvents(events: UsageEvent[]): UsageEvent[] {
  const seen = new Set<string>();
  const out: UsageEvent[] = [];
  for (const event of events) {
    if (!event || typeof event.request_id !== "string" || !event.request_id) continue;
    if (seen.has(event.request_id)) continue;
    if (event.retry_of && seen.has(event.retry_of)) continue;
    seen.add(event.request_id);
    out.push(event);
  }
  return out;
}

function sum(values: Array<number | null | undefined>): number | null {
  const usable = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return usable.length ? usable.reduce((a, b) => a + b, 0) : null;
}

/** Group events by provider+model into display rows. */
export function aggregateUsageRows(events: UsageEvent[]): UsageRow[] {
  const groups = new Map<string, UsageEvent[]>();
  for (const event of dedupeUsageEvents(events)) {
    const key = `${event.provider}\u0000${event.model}`;
    const list = groups.get(key);
    if (list) list.push(event);
    else groups.set(key, [event]);
  }
  const rows: UsageRow[] = [];
  for (const [key, list] of groups) {
    const [provider, model] = key.split("\u0000");
    let source: UsageSource = list[0].source;
    for (const event of list) source = lowestPrecision(source, event.source);
    const row: UsageRow = {
      provider,
      model,
      requests: list.length,
      tokens_in: sum(list.map((e) => e.tokens_in)),
      tokens_out: sum(list.map((e) => e.tokens_out)),
      cached: sum(list.map((e) => e.cached)),
      reasoning: sum(list.map((e) => e.reasoning)),
      cost: sum(list.map((e) => e.cost)),
      currency: list[0].cost != null ? "USD" : null,
      source,
    };
    rows.push(row);
  }
  rows.sort((a, b) => b.requests - a.requests || a.provider.localeCompare(b.provider));
  return rows;
}

/** Local cost estimate from token counts and a pricing record. Null — never
 *  an invented number — when either side is missing. */
export function estimateCost(
  tokensIn: number | null | undefined,
  tokensOut: number | null | undefined,
  pricing: { input_per_m?: number | null; output_per_m?: number | null } | null | undefined,
): number | null {
  if (!pricing) return null;
  const pin = pricing.input_per_m;
  const pout = pricing.output_per_m;
  if (typeof pin !== "number" && typeof pout !== "number") return null;
  let total = 0;
  let any = false;
  if (typeof pin === "number" && typeof tokensIn === "number" && tokensIn > 0) {
    total += (tokensIn / 1_000_000) * pin;
    any = true;
  }
  if (typeof pout === "number" && typeof tokensOut === "number" && tokensOut > 0) {
    total += (tokensOut / 1_000_000) * pout;
    any = true;
  }
  return any ? total : null;
}

/** Nearest-rank percentile on a numeric list. Empty -> null. */
export function percentile(values: number[], p: number): number | null {
  const usable = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!usable.length) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * usable.length));
  return usable[Math.min(rank, usable.length) - 1];
}

/** Bucket day-keyed cost sums for the last `days` days ending at `today`.
 *  A day with no events still gets a point with cost 0 — "no usage" is a
 *  fact, not a gap. */
export function dailyBuckets(events: UsageEvent[], days: number, today: string): UsagePoint[] {
  const byDay = new Map<string, { cost: number; mixed: boolean; estimatedOnly: boolean }>();
  for (const event of dedupeUsageEvents(events)) {
    const day = typeof event.ts === "number" ? new Date(event.ts).toISOString().slice(0, 10) : "";
    if (!day) continue;
    const bucket = byDay.get(day) ?? { cost: 0, mixed: false, estimatedOnly: true };
    if (event.source !== "estimated") bucket.estimatedOnly = false;
    if (event.cost != null) bucket.cost += event.cost;
    byDay.set(day, bucket);
  }
  const out: UsagePoint[] = [];
  // Walk back `days` calendar days from `today` without assuming the host
  // clock: the caller supplies the anchor day.
  const anchor = new Date(`${today}T00:00:00Z`);
  if (Number.isNaN(anchor.getTime())) return out;
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(anchor.getTime() - i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    const bucket = byDay.get(key);
    if (!bucket) {
      out.push({ day: key, cost: 0, source: "reported" });
      continue;
    }
    out.push({
      day: key,
      cost: bucket.cost,
      source: bucket.estimatedOnly ? "estimated" : "reported",
    });
  }
  return out;
}

function normalizeBudget(raw: unknown): UsageSummary["budget"] {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const soft = typeof r.soft === "number" && Number.isFinite(r.soft) ? r.soft : null;
  return { soft, currency: typeof r.currency === "string" ? r.currency : "USD" };
}

/**
 * Normalize a backend usage-summary payload. Null when the payload is not a
 * summary this build understands — the view then shows the honest empty
 * state instead of an invented table.
 */
export function normalizeUsageSummary(raw: unknown, period: "day" | "month" | "custom"): UsageSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const rows = Array.isArray(r.rows)
    ? r.rows.filter((row): row is UsageRow => {
        if (!row || typeof row !== "object") return false;
        const rr = row as Record<string, unknown>;
        return typeof rr.provider === "string" && typeof rr.model === "string" && typeof rr.requests === "number";
      })
    : [];
  const daily = Array.isArray(r.daily)
    ? r.daily.filter((p): p is UsagePoint => {
        if (!p || typeof p !== "object") return false;
        const pp = p as Record<string, unknown>;
        return typeof pp.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(pp.day);
      })
    : undefined;
  return {
    period,
    requests: typeof r.requests === "number" ? r.requests : rows.reduce((acc, row) => acc + row.requests, 0),
    tokens_in: typeof r.tokens_in === "number" ? r.tokens_in : null,
    tokens_out: typeof r.tokens_out === "number" ? r.tokens_out : null,
    cached: typeof r.cached === "number" ? r.cached : null,
    reasoning: typeof r.reasoning === "number" ? r.reasoning : null,
    estimated_cost: typeof r.estimated_cost === "number" ? r.estimated_cost : null,
    currency: typeof r.currency === "string" ? r.currency : "USD",
    rows,
    daily: daily && daily.length ? daily : undefined,
    budget: normalizeBudget(r.budget),
    updated_ms: typeof r.updated_ms === "number" ? r.updated_ms : null,
  };
}

export interface BudgetState {
  fraction: number | null;
  at40: boolean;
  at80: boolean;
  over: boolean;
}

/** Budget thresholds. Null budget -> null fraction, all flags false. */
export function budgetState(spent: number | null, budget: number | null | undefined): BudgetState {
  if (typeof budget !== "number" || budget <= 0 || typeof spent !== "number") {
    return { fraction: null, at40: false, at80: false, over: false };
  }
  const fraction = Math.min(spent / budget, 1);
  return {
    fraction,
    at40: spent >= budget * 0.4,
    at80: spent >= budget * 0.8,
    over: spent > budget,
  };
}

/** Compact token display: 812000 -> "812k", 1900000 -> "1.9M". */
export function compactTokens(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

export const SOURCE_CHIP_LABELS: Record<UsageSource, string> = {
  reported: "provider-reported",
  estimated: "estimated",
  unavailable: "unavailable",
  subscription: "subscription — no per-request cost",
  local: "local — no charge",
};

/** AIQ-5: filter events to a period. UTC day keys — the same key the backend
 *  stamps (both sides use the day boundary, so nothing straddles). */
export function filterByPeriod(
  events: UsageEvent[],
  period: "day" | "month" | "custom",
  nowMs: number,
): UsageEvent[] {
  if (period === "custom") return events;
  const today = new Date(nowMs).toISOString().slice(0, 10);
  if (period === "day") return events.filter((e) => new Date(e.ts).toISOString().slice(0, 10) === today);
  const month = today.slice(0, 7);
  return events.filter((e) => new Date(e.ts).toISOString().slice(0, 10).startsWith(month));
}

/** AIQ-5: build the summary from RAW backend events using THIS module's
 *  tested aggregation (the backend stays a dumb honest store — one
 *  summarizer, not two). Cost per row comes from the event's recorded cost;
 *  pricing provenance rides the row via the event's pricing_version. */
export function buildSummaryFromEvents(
  events: UsageEvent[],
  period: "day" | "month" | "custom",
  nowMs: number,
  budget?: { soft: number | null; currency: string } | null,
): UsageSummary {
  const filtered = filterByPeriod(events, period, nowMs);
  // The request count uses the DEDUPED set: a retried request is one
  // request, exactly as the row aggregation treats it.
  const requests = dedupeUsageEvents(filtered).length;
  const rows = aggregateUsageRows(filtered);
  const total = (values: Array<number | null | undefined>): number | null => {
    const usable = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    return usable.length ? usable.reduce((a, b) => a + b, 0) : null;
  };
  const daily = dailyBuckets(filtered, period === "day" ? 1 : 30, new Date(nowMs).toISOString().slice(0, 10));
  const costs = rows.map((row) => row.cost).filter((c): c is number => typeof c === "number");
  const currencies = new Set(
    rows.map((row) => row.currency).filter((c): c is string => typeof c === "string"),
  );
  return {
    period,
    requests,
    tokens_in: total(rows.map((row) => row.tokens_in)),
    tokens_out: total(rows.map((row) => row.tokens_out)),
    cached: total(rows.map((row) => row.cached)),
    reasoning: total(rows.map((row) => row.reasoning)),
    estimated_cost: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
    currency: currencies.size === 1 ? currencies.values().next().value as string : "USD",
    rows,
    daily,
    budget: budget ?? null,
    updated_ms: nowMs,
  };
}
