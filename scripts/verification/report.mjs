// v1.4.0 — deterministic verification report builder.
//
// Pure logic: turns a list of check results into the canonical report shape
// (JSON + Markdown) with the exact states the roadmap requires — PASS, FAIL,
// SKIPPED, BLOCKED, NOT RUN — in a fixed order, with evidence paths and an
// AI-assisted diagnosis prompt for failures. Unit tested by
// ui/tests/verification-report.test.js.

export const VERIFICATION_SCHEMA = "neelima-verification-report";
export const VERIFICATION_STATES = ["PASS", "FAIL", "SKIPPED", "BLOCKED", "NOT RUN"];

/** The canonical check order — the report never reorders by outcome so a
 *  diff between two runs is meaningful. */
export const CHECK_ORDER = [
  "build-typescript",
  "tests-ui",
  "tests-adapters",
  "tests-extension",
  "tests-rust",
  "changelog-data",
  "legal-installer",
  "legal-inventory",
  "browser-playwright",
  "visual-regression",
  "native-desktop",
  "providers-live",
];

/**
 * @param {object} input
 * @param {string} input.appVersion
 * @param {string} input.startedAtMs
 * @param {string} input.finishedAtMs
 * @param {Array<{id: string, title: string, state: string, durationMs?: number,
 *   exitCode?: number|null, evidence?: string, detail?: string}>} checks
 * @param {string} [input.environmentNote]
 */
export function buildReport(input) {
  const seen = new Set();
  // Unknown check ids are a programming error in the runner: surface them
  // instead of silently writing a report the dashboard cannot place.
  for (const check of input.checks) {
    if (!CHECK_ORDER.includes(check.id)) {
      throw new Error(`unknown verification check id: ${check.id}`);
    }
    if (seen.has(check.id)) {
      throw new Error(`duplicate verification check id: ${check.id}`);
    }
    if (!VERIFICATION_STATES.includes(check.state)) {
      throw new Error(`check '${check.id}' has invalid state: ${check.state}`);
    }
    seen.add(check.id);
  }
  // One pass in canonical order: found checks keep their slot; checks the
  // runner never produced become NOT RUN in place — a missing check is
  // information at the right position, not silence and not a tail dump.
  const checks = CHECK_ORDER.map((id) => {
    const found = input.checks.find((c) => c.id === id);
    return found ?? { id, title: id, state: "NOT RUN", detail: "the runner did not produce this check" };
  });

  const summary = {
    pass: checks.filter((c) => c.state === "PASS").length,
    fail: checks.filter((c) => c.state === "FAIL").length,
    skipped: checks.filter((c) => c.state === "SKIPPED").length,
    blocked: checks.filter((c) => c.state === "BLOCKED").length,
    not_run: checks.filter((c) => c.state === "NOT RUN").length,
  };
  const failures = checks.filter((c) => c.state === "FAIL");
  const blocked = checks.filter((c) => c.state === "BLOCKED" || c.state === "NOT RUN" || c.state === "SKIPPED");
  const verdict = failures.length > 0
    ? "FAIL"
    : blocked.length === checks.length
      ? "BLOCKED"
      : "PASS";

  const report = {
    schema: VERIFICATION_SCHEMA,
    app_version: input.appVersion,
    started_at_ms: input.startedAtMs,
    finished_at_ms: input.finishedAtMs,
    environment_note: input.environmentNote ?? "",
    verdict,
    summary,
    checks,
  };
  report.diagnosis_prompt = buildDiagnosisPrompt(report);
  return report;
}

/** AI-assisted failure diagnosis (v1.4.0): a ready-to-paste prompt that asks
 *  the connected model to reason over the failing evidence. The engine never
 *  calls the model itself — the owner stays in control. */
function buildDiagnosisPrompt(report) {
  const failures = report.checks.filter((c) => c.state === "FAIL");
  if (!failures.length) return null;
  const lines = [
    "You are diagnosing a Neelima verification run. For each failing check below,",
    "identify the most likely root cause from the evidence, name the affected files",
    "if the evidence points at them, and propose the smallest reliable fix.",
    report.environment_note ? `Environment: ${report.environment_note}.` : "",
    "",
    ...failures.map((check) =>
      [
        `## ${check.title} (${check.id}) — FAIL`,
        check.exitCode !== undefined && check.exitCode !== null ? `Exit code: ${check.exitCode}` : "",
        check.detail ? `Output tail:\n\`\`\`\n${check.detail}\n\`\`\`` : "No captured output.",
      ].filter(Boolean).join("\n"),
    ),
  ];
  return lines.filter((line) => line !== "").join("\n");
}

/** Deterministic Markdown rendering of the report. */
export function renderReportMarkdown(report) {
  const lines = [];
  lines.push(`# Neelima verification report — ${new Date(Number(report.finished_at_ms)).toISOString()}`);
  lines.push("");
  lines.push(`**Verdict: ${report.verdict}** · app version ${report.app_version}`);
  lines.push("");
  lines.push(`PASS ${report.summary.pass} · FAIL ${report.summary.fail} · SKIPPED ${report.summary.skipped} · BLOCKED ${report.summary.blocked} · NOT RUN ${report.summary.not_run}`);
  if (report.environment_note) {
    lines.push("");
    lines.push(`Environment: ${report.environment_note}`);
  }
  lines.push("");
  lines.push("| Check | State | Duration | Evidence |");
  lines.push("|---|---|---|---|");
  for (const check of report.checks) {
    const duration = check.durationMs !== undefined ? `${check.durationMs} ms` : "—";
    lines.push(`| ${check.title} (${check.id}) | ${check.state} | ${duration} | ${check.evidence ?? "—"} |`);
  }
  for (const check of report.checks) {
    if (check.detail) {
      lines.push("");
      lines.push(`## ${check.title} (${check.id}) — ${check.state}`);
      lines.push("");
      lines.push("```");
      lines.push(check.detail);
      lines.push("```");
    }
  }
  if (report.diagnosis_prompt) {
    lines.push("");
    lines.push("## AI diagnosis prompt (paste into the connected model)");
    lines.push("");
    lines.push("```");
    lines.push(report.diagnosis_prompt);
    lines.push("```");
  }
  return lines.join("\n") + "\n";
}

/** One history line for history.jsonl (compact, newest-first file). */
export function historyLine(report) {
  return JSON.stringify({
    schema: VERIFICATION_SCHEMA,
    finished_at_ms: report.finished_at_ms,
    verdict: report.verdict,
    summary: report.summary,
    app_version: report.app_version,
  });
}
