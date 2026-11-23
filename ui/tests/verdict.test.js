// Guards for the execution-check verdict parser (ui/src/verdict.ts).
// The strings are the exact shapes agent.rs `summarize_write_claims` emits.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { transformSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "../src/verdict.ts"), "utf8");
const stripped = transformSync(source, { loader: "ts", format: "cjs", legalComments: "none" }).code;
const mod = { exports: {} };
new Function("module", "exports", stripped)(mod, mod.exports);
const { parseVerdict } = mod.exports;

test("a fully verified claim list becomes Verified with each path", () => {
  const v = parseVerdict("Execution check: verified against recorded file operations — delta.txt, notes.txt");
  assert.equal(v.status, "verified");
  assert.deepEqual(v.claims, [
    { path: "delta.txt", state: "verified" },
    { path: "notes.txt", state: "verified" },
  ]);
  assert.match(v.detail, /2 claimed paths matched/);
  assert.equal(v.raw, "Execution check: verified against recorded file operations — delta.txt, notes.txt");
});

test("a single verified path uses singular wording", () => {
  const v = parseVerdict("Execution check: verified against recorded file operations — src/app.ts");
  assert.equal(v.status, "verified");
  assert.match(v.detail, /1 claimed path matched/);
});

test("no successful write becomes Unverified", () => {
  const v = parseVerdict("Execution check: no successful write recorded for example.py — claim(s) unverified.");
  assert.equal(v.status, "unverified");
  assert.deepEqual(v.claims, [{ path: "example.py", state: "unverified" }]);
  assert.match(v.detail, /No successful file operation/);
});

test("a failed recorded write is tagged failed and keeps its path", () => {
  const v = parseVerdict(
    "Execution check: no successful write recorded for notes.txt (recorded as failed) — claim(s) unverified.",
  );
  assert.equal(v.status, "unverified");
  assert.deepEqual(v.claims, [{ path: "notes.txt", state: "failed" }]);
});

test("mixed claims become Partial with both lists preserved", () => {
  const v = parseVerdict(
    "Execution check: verified — delta.txt; unverified (no successful write recorded) — example.py.",
  );
  assert.equal(v.status, "partial");
  assert.deepEqual(v.claims, [
    { path: "delta.txt", state: "verified" },
    { path: "example.py", state: "unverified" },
  ]);
  assert.match(v.detail, /Some claimed paths matched/);
});

test("mixed claims keep a failed entry inside the unverified list", () => {
  const v = parseVerdict(
    "Execution check: verified — a.txt; unverified (no successful write recorded) — b.txt (recorded as failed).",
  );
  assert.equal(v.status, "partial");
  assert.deepEqual(v.claims, [
    { path: "a.txt", state: "verified" },
    { path: "b.txt", state: "failed" },
  ]);
});

test("mentions with no recorded operations become Unverified", () => {
  const v = parseVerdict(
    "Execution check: the summary mentions 2 path(s) (one.txt, two.txt), but no file operations were recorded for this task — these claims are unverified.",
  );
  assert.equal(v.status, "unverified");
  assert.deepEqual(v.claims, [
    { path: "one.txt", state: "unverified" },
    { path: "two.txt", state: "unverified" },
  ]);
  assert.match(v.detail, /No file operations were recorded/);
});

test("ordinary system text is not a verdict", () => {
  assert.equal(parseVerdict("Checkpoint created"), null);
  assert.equal(parseVerdict("Execution check: something new this build does not know"), null);
});

test("duplicate claims are de-duplicated without changing order", () => {
  const v = parseVerdict("Execution check: verified against recorded file operations — a.txt, a.txt, b.txt");
  assert.deepEqual(v.claims, [
    { path: "a.txt", state: "verified" },
    { path: "b.txt", state: "verified" },
  ]);
});

test("a near-miss prefix is not accepted", () => {
  assert.equal(parseVerdict("Execution check:verified against recorded file operations — a.txt"), null);
});
