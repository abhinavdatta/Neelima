// v1.4.0 — Testing & Verification Engine: report builder contract tests.
// The runner's states, ordering, summary, verdict rules and diagnosis prompt
// are pinned here so the report stays deterministic and honest.
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReport,
  renderReportMarkdown,
  historyLine,
  CHECK_ORDER,
  VERIFICATION_STATES,
  VERIFICATION_SCHEMA,
} from "../../scripts/verification/report.mjs";

const check = (id, state, extra = {}) => ({ id, title: id, state, ...extra });

test("the report keeps the canonical check order and fills missing checks as NOT RUN", () => {
  const report = buildReport({
    appVersion: "1.0.0",
    startedAtMs: "1000",
    finishedAtMs: "2000",
    checks: [check("tests-extension", "PASS"), check("build-typescript", "PASS")],
  });
  assert.deepEqual(
    report.checks.map((c) => c.id),
    CHECK_ORDER,
    "checks come out in canonical order regardless of input order",
  );
  assert.equal(report.checks.find((c) => c.id === "tests-extension").state, "PASS");
  assert.equal(
    report.checks.find((c) => c.id === "tests-rust").state,
    "NOT RUN",
    "checks the runner did not produce are visible, not silent",
  );
  assert.match(
    report.checks.find((c) => c.id === "tests-rust").detail,
    /runner did not produce/,
  );
});

test("the summary counts every state and the verdict rules are honest", () => {
  const report = buildReport({
    appVersion: "1.0.0",
    startedAtMs: "1000",
    finishedAtMs: "2000",
    checks: [
      check("build-typescript", "PASS"),
      check("tests-ui", "FAIL", { detail: "1 test failed" }),
      check("tests-adapters", "PASS"),
      check("tests-extension", "SKIPPED"),
      check("tests-rust", "BLOCKED", { detail: "no cargo" }),
      check("changelog-data", "PASS"),
    ],
  });
  assert.deepEqual(report.summary, { pass: 3, fail: 1, skipped: 1, blocked: 1, not_run: 6 });
  assert.equal(
    report.checks.find((c) => c.id === "visual-regression").state,
    "NOT RUN",
    "the visual-regression check has its own slot in the canonical order",
  );
  assert.equal(report.verdict, "FAIL", "any FAIL fails the whole run");
  const allBlocked = buildReport({
    appVersion: "1.0.0",
    startedAtMs: "1000",
    finishedAtMs: "2000",
    checks: CHECK_ORDER.map((id) => check(id, "BLOCKED")),
  });
  assert.equal(allBlocked.verdict, "BLOCKED", "a fully blocked run says BLOCKED, never PASS");
  const allPass = buildReport({
    appVersion: "1.0.0",
    startedAtMs: "1000",
    finishedAtMs: "2000",
    checks: CHECK_ORDER.map((id) => check(id, "PASS")),
  });
  assert.equal(allPass.verdict, "PASS");
});

test("failures carry evidence and the diagnosis prompt names them", () => {
  const report = buildReport({
    appVersion: "1.0.0",
    startedAtMs: "1000",
    finishedAtMs: "2000",
    environmentNote: "test env",
    checks: [
      check("build-typescript", "PASS"),
      check("tests-ui", "FAIL", { exitCode: 1, detail: "AssertionError: 0 !== 1" }),
    ],
  });
  assert.match(report.diagnosis_prompt, /tests-ui.*FAIL/s);
  assert.match(report.diagnosis_prompt, /AssertionError: 0 !== 1/);
  assert.match(report.diagnosis_prompt, /Environment: test env/);
  assert.equal(
    buildReport({
      appVersion: "1.0.0",
      startedAtMs: "1000",
      finishedAtMs: "2000",
      checks: CHECK_ORDER.map((id) => check(id, "PASS")),
    }).diagnosis_prompt,
    null,
    "a green run needs no diagnosis prompt",
  );
});

test("bad runner output is rejected instead of written into the report", () => {
  assert.throws(
    () => buildReport({ appVersion: "x", startedAtMs: "0", finishedAtMs: "0", checks: [check("made-up-id", "PASS")] }),
    /unknown verification check id/,
  );
  assert.throws(
    () => buildReport({ appVersion: "x", startedAtMs: "0", finishedAtMs: "0", checks: [check("tests-ui", "MAYBE")] }),
    /invalid state/,
  );
  assert.throws(
    () => buildReport({
      appVersion: "x", startedAtMs: "0", finishedAtMs: "0",
      checks: [check("tests-ui", "PASS"), check("tests-ui", "PASS")],
    }),
    /duplicate verification check id/,
  );
  assert.deepEqual(VERIFICATION_STATES, ["PASS", "FAIL", "SKIPPED", "BLOCKED", "NOT RUN"]);
});

test("markdown rendering is deterministic and carries the state table", () => {
  const report = buildReport({
    appVersion: "1.0.0",
    startedAtMs: "1577836800000",
    finishedAtMs: "1577836805000",
    checks: [check("tests-ui", "FAIL", { detail: "boom", durationMs: 1234, evidence: "/evidence/ui.log" })],
  });
  const first = renderReportMarkdown(report);
  const second = renderReportMarkdown(report);
  assert.equal(first, second, "same report in, same markdown out");
  assert.match(first, /Verdict: FAIL/);
  assert.match(first, /\| tests-ui \(tests-ui\) \| FAIL \| 1234 ms \| \/evidence\/ui\.log \|/);
  assert.match(first, /## AI diagnosis prompt/);
});

test("history lines are compact JSON with the run verdict", () => {
  const report = buildReport({
    appVersion: "1.0.0",
    startedAtMs: "1000",
    finishedAtMs: "2000",
    checks: [check("build-typescript", "PASS")],
  });
  const line = JSON.parse(historyLine(report));
  assert.equal(line.schema, VERIFICATION_SCHEMA);
  assert.equal(line.verdict, "PASS");
  assert.equal(line.finished_at_ms, "2000");
  assert.ok(line.summary);
});
