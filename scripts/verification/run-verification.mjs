#!/usr/bin/env node
// v1.4.0 — Neelima Application Testing & Verification Engine (runner).
//
// Runs the repo's applicable verification checks, collects evidence, and
// writes a deterministic report with PASS / FAIL / SKIPPED / BLOCKED / NOT
// RUN states plus an append-only history:
//   docs/verification/latest.json   — machine-readable report
//   docs/verification/latest.md     — human-readable report
//   docs/verification/history.jsonl — one line per run (append-only)
//   --app-data <dir> also writes <dir>/verification/latest.json so the
//     in-app Testing dashboard (Settings → Developer → Verification) can
//     read the latest run via ui_verification_report.
//
// Every state is honest: a missing toolchain is BLOCKED with the reason, a
// check this platform cannot run is NOT RUN — never silently skipped.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildReport, renderReportMarkdown, historyLine, CHECK_ORDER } from "./report.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(join(here, "..", ".."));
const outDir = join(repo, "docs", "verification");

const args = process.argv.slice(2);
const appDataIdx = args.indexOf("--app-data");
const appDataDir = appDataIdx >= 0 ? resolve(args[appDataIdx + 1]) : null;
const quick = args.includes("--quick"); // skip the long UI suite (dev loop)

function toolAvailable(cmd, args = ["--version"]) {
  const result = spawnSync(cmd, args, { encoding: "utf8", timeout: 30_000 });
  return result.status === 0 || (result.error === undefined && result.stdout !== "");
}

/** Quote one argument for cmd.exe so paths with spaces (e.g. a workspace
 *  under "New folder") survive the Windows shell hop intact. */
function shellQuote(arg) {
  return /[\s"&|<>^()]/.test(arg) ? `"${String(arg).replace(/"/g, '\\"')}"` : String(arg);
}

function runStep(name, cmdArgs, { timeoutMs = 600_000, cwd = repo } = {}) {
  const started = Date.now();
  // Windows cannot spawn `npm` directly: npm is a .cmd shim, so spawnSync
  // without a shell fails with ENOENT (all 8 Windows checks failed this way
  // before). Run through the platform shell there; POSIX keeps the argv form.
  const useShell = process.platform === "win32";
  const result = useShell
    ? spawnSync(cmdArgs.map(shellQuote).join(" "), {
        cwd,
        encoding: "utf8",
        timeout: timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
        shell: true,
      })
    : spawnSync(cmdArgs[0], cmdArgs.slice(1), {
        cwd,
        encoding: "utf8",
        timeout: timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
      });
  const durationMs = Date.now() - started;
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}${result.error ? `\n${result.error.message}` : ""}`;
  const evidencePath = join(outDir, "evidence", `${name}-${Date.now()}.log`);
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(evidencePath, output || "(no output)");
  return {
    durationMs,
    exitCode: result.status,
    output,
    evidencePath,
  };
}

function tail(text, lines = 40) {
  const parts = String(text).trimEnd().split("\n");
  return parts.slice(Math.max(0, parts.length - lines)).join("\n");
}

const appVersion = (() => {
  try {
    const pkg = JSON.parse(readFileSync(join(repo, "ui", "package.json"), "utf8"));
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
})();

const startedAtMs = String(Date.now());
const environmentNote = `node ${process.version}, ${process.platform}${process.env.CI ? ", CI" : ""}`;
const checks = [];

function pass(id, title, step) {
  checks.push({
    id, title, state: "PASS", durationMs: step.durationMs,
    evidence: step.evidencePath, exitCode: step.exitCode,
  });
}
function fail(id, title, step, reason) {
  checks.push({
    id, title, state: "FAIL", durationMs: step.durationMs,
    evidence: step.evidencePath, exitCode: step.exitCode,
    detail: reason ?? tail(step.output),
  });
}
function blocked(id, title, reason) {
  checks.push({ id, title, state: "BLOCKED", detail: reason });
}
function notRun(id, title, reason) {
  checks.push({ id, title, state: "NOT RUN", detail: reason });
}

// 1. TypeScript build (frontend type-level verification).
{
  const step = runStep("build-typescript", ["npm", "run", "--prefix", "ui", "build:typecheck"]);
  if (step.exitCode === 0) pass("build-typescript", "TypeScript build (tsc --noEmit)", step);
  else fail("build-typescript", "TypeScript build (tsc --noEmit)", step);
}

// 2-4. Test suites.
const uiSkipped = quick;
if (!uiSkipped) {
  const step = runStep("tests-ui", ["npm", "run", "test:ui"], { timeoutMs: 900_000 });
  if (step.exitCode === 0) pass("tests-ui", "UI test suite (node --test, jsdom)", step);
  else fail("tests-ui", "UI test suite (node --test, jsdom)", step);
} else {
  checks.push({ id: "tests-ui", title: "UI test suite (node --test, jsdom)", state: "SKIPPED", detail: "--quick run" });
}
{
  const step = runStep("tests-adapters", ["npm", "run", "test:adapters"], { timeoutMs: 600_000 });
  if (step.exitCode === 0) pass("tests-adapters", "Adapter runtime suites", step);
  else fail("tests-adapters", "Adapter runtime suites", step);
}
{
  const step = runStep("tests-extension", ["npm", "run", "test:extension"], { timeoutMs: 300_000 });
  if (step.exitCode === 0) pass("tests-extension", "Browser extension suites", step);
  else fail("tests-extension", "Browser extension suites", step);
}

// 5. Rust tests: BLOCKED without cargo — stated, never assumed.
if (!toolAvailable("cargo", ["--version"])) {
  blocked("tests-rust", "Rust unit/integration tests (cargo test)", "the cargo toolchain is not installed in this environment; run on the Windows build machine");
} else {
  const step = runStep("tests-rust", ["cargo", "test", "--manifest-path", join(repo, "src-tauri", "Cargo.toml")], { timeoutMs: 1_800_000 });
  if (step.exitCode === 0) pass("tests-rust", "Rust unit/integration tests (cargo test)", step);
  else fail("tests-rust", "Rust unit/integration tests (cargo test)", step);
}

// 6-8. Data pipelines and legal generators.
{
  const step = runStep("changelog-data", ["npm", "run", "changelog:check"]);
  if (step.exitCode === 0) pass("changelog-data", "Generated changelog data is fresh", step);
  else fail("changelog-data", "Generated changelog data is fresh", step);
}
{
  const step = runStep("legal-installer", ["npm", "run", "installer:legal:check"]);
  if (step.exitCode === 0) pass("legal-installer", "Installer legal copies are current", step);
  else fail("legal-installer", "Installer legal copies are current", step);
}
if (!toolAvailable("cargo", ["--version"])) {
  blocked("legal-inventory", "Legal licence inventory regeneration check", "the generator shells out to `cargo metadata`; cargo is not installed here");
} else {
  const step = runStep("legal-inventory", ["npm", "run", "legal:check"]);
  if (step.exitCode === 0) pass("legal-inventory", "Legal licence inventory regeneration check", step);
  else fail("legal-inventory", "Legal licence inventory regeneration check", step);
}

// 9. Browser-level testing (Playwright) — BLOCKED when unavailable.
const hasPlaywright = toolAvailable("python3", ["-c", "import playwright"]);
if (hasPlaywright) {
  const step = runStep("browser-playwright", ["python3", join(repo, "scripts", "verification", "playwright_smoke.py")], { timeoutMs: 300_000 });
  if (step.exitCode === 0) pass("browser-playwright", "Browser smoke test (Playwright)", step);
  else if (step.exitCode === 2) blocked("browser-playwright", "Browser smoke test (Playwright)", tail(step.output, 6));
  else fail("browser-playwright", "Browser smoke test (Playwright)", step);
} else {
  blocked("browser-playwright", "Browser smoke test (Playwright)", "Playwright is not installed in this environment; the jsdom suites cover the DOM contract instead");
}

// 9b. Screenshot capture + visual regression comparison (Playwright) — the
// first run records docs/verification/screenshots/baseline.png; later runs
// FAIL when more than 0.5% of pixels differ at the fixed 1280x800 viewport.
if (hasPlaywright) {
  const step = runStep("visual-regression", ["python3", join(repo, "scripts", "verification", "playwright_smoke.py"), "--visual"], { timeoutMs: 300_000 });
  if (step.exitCode === 0) pass("visual-regression", "Screenshot capture and visual regression comparison (Playwright)", step);
  else if (step.exitCode === 2) blocked("visual-regression", "Screenshot capture and visual regression comparison (Playwright)", tail(step.output, 6));
  else fail("visual-regression", "Screenshot capture and visual regression comparison (Playwright)", step);
} else {
  blocked("visual-regression", "Screenshot capture and visual regression comparison (Playwright)", "Playwright is not installed in this environment; the jsdom suites cover the DOM contract instead");
}

// 10-11. Native desktop runtime and live providers.
if (process.platform !== "win32") {
  notRun("native-desktop", "Native desktop application testing", `this platform is ${process.platform}; the Windows app (splash, WebView2, PTY, DPAPI, installer) must be verified on Windows`);
} else {
  notRun("native-desktop", "Native desktop application testing", "manual native acceptance checklist outstanding");
}
notRun("providers-live", "Live AI provider communication", "requires credentials and connectivity; never assumed by the engine");

const finishedAtMs = String(Date.now());
const report = buildReport({ appVersion, startedAtMs, finishedAtMs, checks, environmentNote });

mkdirSync(join(outDir, "evidence"), { recursive: true });
writeFileSync(join(outDir, "latest.json"), JSON.stringify(report, null, 2) + "\n");
writeFileSync(join(outDir, "latest.md"), renderReportMarkdown(report));
appendFileSync(join(outDir, "history.jsonl"), historyLine(report) + "\n");
if (appDataDir) {
  mkdirSync(join(appDataDir, "verification"), { recursive: true });
  writeFileSync(join(appDataDir, "verification", "latest.json"), JSON.stringify(report, null, 2) + "\n");
}

console.log(`verification verdict: ${report.verdict}`);
console.log(`PASS ${report.summary.pass} · FAIL ${report.summary.fail} · SKIPPED ${report.summary.skipped} · BLOCKED ${report.summary.blocked} · NOT RUN ${report.summary.not_run}`);
console.log(`report: ${join(outDir, "latest.md")}`);
process.exit(report.verdict === "FAIL" ? 1 : 0);
