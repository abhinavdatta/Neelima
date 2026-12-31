// Guards for the AIQ-7 repair parsers (ui/src/aiq/repair.ts).
// The critical rule: an approval card WITHOUT an explicit file scope or test
// list must never exist — an unbounded authorization is refused at the border.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const bundled = buildSync({
  entryPoints: [join(here, "../src/aiq/repair.ts")],
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  legalComments: "none",
  logLevel: "silent",
}).outputFiles[0].text;
const mod = { exports: {} };
new Function("module", "exports", bundled)(mod, mod.exports);
const { parseRepairProposal, parseRepairOutcome, outcomeLabel } = mod.exports;

const PROPOSAL = JSON.stringify({
  id: "rp-1",
  title: "Fix duplicate checkpoints",
  problem: "Retries create duplicate records",
  root_cause: "record() called on both paths",
  change: "idempotency key",
  files: ["src-tauri/src/checkpoints.rs"],
  expected: "Retries no longer duplicate",
  regressions: "Redo path needs an explicit flag",
  tests: ["retry_no_duplicate", "redo_allowed"],
  rollback: "scoped revert",
  state: "awaiting",
});

test("a fully scoped proposal parses", () => {
  const proposal = parseRepairProposal(PROPOSAL);
  assert.ok(proposal);
  assert.equal(proposal.id, "rp-1");
  assert.equal(proposal.files.length, 1);
  assert.equal(proposal.tests.length, 2);
  assert.equal(proposal.state, "awaiting");
});

test("a proposal without a file scope is refused — no unbounded authorization", () => {
  const noFiles = JSON.stringify({ ...JSON.parse(PROPOSAL), files: [] });
  assert.equal(parseRepairProposal(noFiles), null);
  const noFilesField = JSON.stringify({ ...JSON.parse(PROPOSAL), files: undefined });
  assert.equal(parseRepairProposal(noFilesField), null);
});

test("a proposal without tests is refused", () => {
  const noTests = JSON.stringify({ ...JSON.parse(PROPOSAL), tests: [] });
  assert.equal(parseRepairProposal(noTests), null);
});

test("malformed proposals parse to null", () => {
  assert.equal(parseRepairProposal("not json"), null);
  assert.equal(parseRepairProposal(JSON.stringify({ id: "x", title: "t" })), null);
  assert.equal(parseRepairProposal(""), null);
});

const OUTCOME = JSON.stringify({
  id: "rp-1",
  title: "Fix duplicate checkpoints",
  status: "fixed_unverified",
  changed: ["src-tauri/src/checkpoints.rs"],
  tests_summary: "14 passed / 0 failed",
  unverified: "restore-after-restart runtime check pending",
  evidence: ["TRACE-d4e5f6"],
});

test("a valid outcome parses with its honest status", () => {
  const outcome = parseRepairOutcome(OUTCOME);
  assert.ok(outcome);
  assert.equal(outcome.status, "fixed_unverified");
  assert.equal(outcomeLabel(outcome.status), "Fixed · not fully verified");
  assert.equal(outcome.unverified, "restore-after-restart runtime check pending");
});

test("an unknown outcome status is refused rather than upgraded", () => {
  const bad = JSON.stringify({ ...JSON.parse(OUTCOME), status: "fixed_definitely" });
  assert.equal(parseRepairOutcome(bad), null);
});

test("all six outcome statuses keep their labels", () => {
  for (const [status, label] of [
    ["fixed_verified", "Fixed · verified"],
    ["fixed_unverified", "Fixed · not fully verified"],
    ["partial", "Partially repaired"],
    ["failed", "Repair failed"],
    ["blocked", "Blocked"],
    ["needs_decision", "Requires user decision"],
  ]) {
    const outcome = parseRepairOutcome(JSON.stringify({ id: "x", status, changed: [] }));
    assert.ok(outcome, status);
    assert.equal(outcomeLabel(outcome.status), label);
  }
});
