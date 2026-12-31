// Guards for the AIQ-6 verification record parser (ui/src/aiq/verification.ts).
// The backend Verification Engine (AIQ-6 phase) will emit these payloads; the
// UI must refuse to shape anything it does not understand.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const bundled = buildSync({
  entryPoints: [join(here, "../src/aiq/verification.ts")],
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  legalComments: "none",
  logLevel: "silent",
}).outputFiles[0].text;
const mod = { exports: {} };
new Function("module", "exports", bundled)(mod, mod.exports);
const { parseVerificationRecord, summarizeStages, statusCounts, statusLabel } = mod.exports;

const VALID = JSON.stringify({
  v: 1,
  id: "vr-1",
  subject: "Conversation checkpoints",
  requirement: "REQ-142",
  state: "done",
  stages: [
    { label: "Discovering requirements", state: "done" },
    { label: "Executing tests", state: "running" },
    { label: "Reviewing evidence", state: "pending" },
  ],
  evidence: [{ kind: "file", label: "src-tauri/src/checkpoints.rs" }, { kind: "weird", label: "mystery" }],
  findings: [
    { subject: "Restore after restart", status: "verified" },
    { subject: "Retention", status: "missing" },
    { subject: "Mystery status", status: "not-a-status" },
  ],
  trace: "TRACE-a1b2c3",
});

test("a valid record parses with stages, evidence and findings", () => {
  const record = parseVerificationRecord(VALID);
  assert.ok(record);
  assert.equal(record.id, "vr-1");
  assert.equal(record.subject, "Conversation checkpoints");
  assert.equal(record.requirement, "REQ-142");
  assert.equal(record.state, "done");
  assert.equal(record.stages.length, 3);
  assert.equal(record.evidence.length, 2);
  // Unknown evidence kind stays renderable as a log label — never dropped silently.
  assert.equal(record.evidence[1].kind, "log");
  assert.equal(record.findings.length, 3);
});

test("an unknown finding status becomes inconclusive, never guessed upward", () => {
  const record = parseVerificationRecord(VALID);
  assert.equal(record.findings[2].status, "inconclusive");
  assert.equal(statusLabel("inconclusive"), "Inconclusive");
  assert.equal(statusLabel("verified"), "Implemented · verified");
});

test("malformed payloads parse to null", () => {
  assert.equal(parseVerificationRecord("not json"), null);
  assert.equal(parseVerificationRecord(JSON.stringify([1, 2, 3])), null);
  assert.equal(parseVerificationRecord(JSON.stringify({ subject: "no id" })), null);
  assert.equal(parseVerificationRecord(""), null);
});

test("unknown stage states fall back to pending", () => {
  const record = parseVerificationRecord(JSON.stringify({
    id: "vr-2", subject: "s", state: "banana",
    stages: [{ label: "x", state: "banana" }],
  }));
  assert.ok(record);
  assert.equal(record.state, "running");
  assert.equal(record.stages[0].state, "pending");
});

test("summarizeStages counts running first", () => {
  const record = parseVerificationRecord(VALID);
  const summary = summarizeStages(record.stages);
  assert.match(summary, /1 running/);
  assert.match(summary, /1 done/);
  assert.match(summary, /1 pending/);
});

test("statusCounts aggregates findings in stable order and drops zeros", () => {
  const records = [parseVerificationRecord(VALID)].filter(Boolean);
  const counts = statusCounts(records);
  assert.deepEqual(counts.map((c) => c.status), ["verified", "missing", "inconclusive"]);
  assert.deepEqual(counts.map((c) => c.count), [1, 1, 1]);
});
