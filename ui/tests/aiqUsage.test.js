// Guards for the AIQ-5 usage accounting helpers (ui/src/aiq/usage.ts).
// The rules under test: retries never count twice, group labels take the
// LEAST precise source, missing pricing yields null cost (never a guess),
// and a malformed summary payload normalizes to null.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const bundled = buildSync({
  entryPoints: [join(here, "../src/aiq/usage.ts")],
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  legalComments: "none",
  logLevel: "silent",
}).outputFiles[0].text;
const mod = { exports: {} };
new Function("module", "exports", bundled)(mod, mod.exports);
const {
  dedupeUsageEvents,
  aggregateUsageRows,
  estimateCost,
  percentile,
  dailyBuckets,
  normalizeUsageSummary,
  filterByPeriod,
  buildSummaryFromEvents,
  budgetState,
  compactTokens,
} = mod.exports;

const evt = (over = {}) => ({
  request_id: "r1", provider: "Anthropic", model: "claude-opus", ts: 1,
  source: "reported", ...over,
});

test("duplicate request ids collapse to one event", () => {
  const events = [evt(), evt({ tokens_in: 100 })];
  assert.equal(dedupeUsageEvents(events).length, 1);
});

test("a retry_of reference to an already-counted request is dropped", () => {
  const events = [evt({ tokens_out: 50 }), evt({ request_id: "r2", retry_of: "r1", tokens_out: 50 })];
  const kept = dedupeUsageEvents(events);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].request_id, "r1");
});

test("a retry arrives BEFORE its original is still counted once (retry_of hits seen set later)", () => {
  // Contract: retries re-report the SAME request_id, so order does not matter.
  const events = [evt({ request_id: "r2", retry_of: "r1", tokens_out: 50 }), evt()];
  assert.equal(dedupeUsageEvents(events).length, 2);
});

test("rows take the least precise source present in the group", () => {
  const rows = aggregateUsageRows([
    evt({ request_id: "a", source: "reported", tokens_in: 10 }),
    evt({ request_id: "b", source: "estimated", tokens_in: 20 }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, "estimated");
  assert.equal(rows[0].tokens_in, 30);
  assert.equal(rows[0].requests, 2);
});

test("missing token fields aggregate to null, not zero-as-fact", () => {
  const rows = aggregateUsageRows([evt({ tokens_in: null, tokens_out: null })]);
  assert.equal(rows[0].tokens_in, null);
  assert.equal(rows[0].tokens_out, null);
});

test("estimateCost returns null without pricing and without usable sides", () => {
  assert.equal(estimateCost(100, 50, null), null);
  assert.equal(estimateCost(100, 50, {}), null);
  assert.equal(estimateCost(null, null, { input_per_m: 3, output_per_m: 15 }), null);
  const cost = estimateCost(1_000_000, 1_000_000, { input_per_m: 3, output_per_m: 15 });
  assert.equal(cost, 18);
});

test("percentile nearest-rank", () => {
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([100, 200, 300, 400], 50), 200);
  assert.equal(percentile([100, 200, 300, 400], 95), 400);
});

test("dailyBuckets fills empty days with zero cost and keeps estimated labels", () => {
  const points = dailyBuckets(
    [evt({ ts: Date.parse("2026-12-25T10:00:00Z"), cost: 1.5, source: "estimated" })],
    3,
    "2026-12-27",
  );
  assert.deepEqual(points.map((p) => p.day), ["2026-12-25", "2026-12-26", "2026-12-27"]);
  assert.equal(points[0].cost, 1.5);
  assert.equal(points[0].source, "estimated");
  assert.equal(points[1].cost, 0);
});

test("normalizeUsageSummary refuses malformed payloads", () => {
  assert.equal(normalizeUsageSummary("nope", "month"), null);
  assert.equal(normalizeUsageSummary(42, "month"), null);
  const ok = normalizeUsageSummary({ requests: 5, rows: [{ provider: "p", model: "m", requests: 5 }] }, "month");
  assert.ok(ok);
  assert.equal(ok.rows.length, 1);
  assert.equal(ok.currency, "USD");
});

test("budgetState flags thresholds and caps fraction", () => {
  assert.deepEqual(budgetState(null, 10), { fraction: null, at40: false, at80: false, over: false });
  const half = budgetState(6.9, 15);
  assert.equal(half.at40, true);
  assert.equal(half.at80, false);
  assert.equal(budgetState(20, 15).over, true);
  assert.equal(budgetState(20, 15).fraction, 1);
});

test("compactTokens formats k and M", () => {
  assert.equal(compactTokens(812_000), "812k");
  assert.equal(compactTokens(1_900_000), "1.9M");
  assert.equal(compactTokens(null), "—");
});


// AIQ-5 (v4.0.0): the backend returns RAW events; the summary is built with
// the SAME tested aggregation. Estimates stay estimates; missing legs stay
// unavailable; the day/month filters use UTC day keys like the backend.
test("filterByPeriod slices by UTC day and month", () => {
  const day = Date.parse("2026-12-28T12:00:00Z");
  const events = [
    { request_id: "a", provider: "p", model: "m", ts: Date.parse("2026-12-28T08:00:00Z"), source: "estimated" },
    { request_id: "b", provider: "p", model: "m", ts: Date.parse("2026-12-01T08:00:00Z"), source: "estimated" },
    { request_id: "c", provider: "p", model: "m", ts: Date.parse("2026-11-28T08:00:00Z"), source: "estimated" },
  ];
  assert.equal(filterByPeriod(events, "day", day).length, 1);
  assert.equal(filterByPeriod(events, "month", day).length, 2);
  assert.equal(filterByPeriod(events, "custom", day).length, 3);
});

test("buildSummaryFromEvents aggregates with honest sources and dedupe", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  const events = [
    { request_id: "r1", provider: "api:x", model: "m1", ts: now - 1000, tokens_in: 1000, tokens_out: 500, cost: 0.01, source: "reported" },
    // Retry of r1: collapsed, never counted twice.
    { request_id: "r2", provider: "api:x", model: "m1", ts: now - 500, tokens_in: 1000, tokens_out: 500, source: "reported", retry_of: "r1" },
    { request_id: "r3", provider: "web:chatgpt", model: "chatgpt", ts: now - 100, tokens_in: 2000, tokens_out: 800, source: "estimated" },
  ];
  const summary = buildSummaryFromEvents(events, "day", now, { soft: 20, currency: "USD" });
  assert.equal(summary.requests, 2, "retry collapsed");
  assert.equal(summary.rows.length, 2);
  const reportedRow = summary.rows.find((row) => row.provider === "api:x");
  assert.equal(reportedRow.source, "reported");
  assert.equal(reportedRow.tokens_in, 1000);
  const estimatedRow = summary.rows.find((row) => row.provider === "web:chatgpt");
  assert.equal(estimatedRow.source, "estimated");
  assert.equal(summary.tokens_in, 3000);
  assert.equal(summary.tokens_out, 1300);
  assert.equal(summary.estimated_cost, 0.01, "estimated rows carry no invented cost");
  assert.equal(summary.budget?.soft, 20);
  assert.ok(summary.daily?.length, "daily buckets present");
});
