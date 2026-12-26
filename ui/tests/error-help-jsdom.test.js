// Better error handling: the classifier (errorHelp.ts), the toast/dialog
// routing in the store, and the CriticalErrorDialog actions.
//
// Covers the three user-facing contract points:
//   1. Every error gets a plain-language explanation; common errors also get
//      fix steps (wrong key, full disk, locked file, offline, stopped task).
//   2. Critical errors (unknown or bug-shaped) never surface as a six-second
//      toast — the store routes them to the CriticalErrorDialog, which offers
//      "Copy error log" (local diagnostics to the clipboard) and
//      "Report on GitHub" (ui_issue_reporter_open with a prefilled report).
//   3. The copy payload is the local log with a review warning; the GitHub
//      prefill carries only the error text — the log is never auto-sent.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { transformSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "logs", "error-help-test");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const roots = [];

// ---------- Part 1: the classifier, unit-tested directly ----------

const errorHelpSource = readFileSync(join(here, "..", "src", "errorHelp.ts"), "utf8");
const stripped = transformSync(errorHelpSource, { loader: "ts", format: "cjs", legalComments: "none" }).code;
const helpMod = { exports: {} };
new Function("module", "exports", stripped)(helpMod, helpMod.exports);
const { classifyError, errorHeadline, errorDetailForReport, logCopyText, ISSUE_TRACKER_URL } = helpMod.exports;

test("a provider credential error explains itself and names the fix", () => {
  const help = classifyError("the provider reported an error: 401 Unauthorized");
  assert.equal(help.severity, "recoverable");
  assert.equal(help.category, "auth");
  assert.match(help.friendly, /provider rejected/i);
  assert.ok(help.fix.length >= 1);
  assert.match(help.fix.join(" "), /API key|sign-in/i);
});

test("a full disk error explains itself with the disk fix", () => {
  const help = classifyError("Could not write file: main.rs (os error 112)");
  assert.equal(help.severity, "recoverable");
  assert.equal(help.category, "disk-full");
  assert.match(help.friendly, /disk is full/i);
});

test("a locked file, a denied file and an offline machine each map to their own fix", () => {
  const locked = classifyError("Could not replace file: notes.txt (os error 32)");
  assert.equal(locked.category, "file-in-use");
  assert.match(locked.friendly, /another program/i);

  const denied = classifyError("Could not write file: C:/ws/x (os error 5)");
  assert.equal(denied.category, "permissions");
  assert.match(denied.friendly, /did not allow|did not permit|writ/i);

  const offline = classifyError("request failed: connection refused");
  assert.equal(offline.category, "network");
  assert.match(offline.friendly, /could not reach/i);
});

test("a running task blocking a checkpoint restore is explained as such", () => {
  const help = classifyError("a task is already running — stop it first");
  assert.equal(help.category, "task-running");
  assert.equal(help.severity, "recoverable");
  assert.match(help.fix.join(" "), /Stop/i);
});

test("rate limits, sign-in timeouts and missing files get their own explanations", () => {
  assert.equal(classifyError("the provider returned HTTP 429").category, "rate-limit");
  const signin = classifyError("the sign-in timed out; the provider never called back");
  assert.equal(signin.category, "provider-signin");
  assert.match(signin.friendly, /sign-in state/i);
  const missing = classifyError("Could not read file: a.rs (os error 2)");
  assert.equal(missing.category, "missing-file");
  assert.match(missing.friendly, /not where it was expected/i);
});

test("composer, save-conflict and skill-origin refusals stay small, explained errors", () => {
  const skills = classifyError("Select at most 8 skills per task. Remove 1 first.");
  assert.equal(skills.category, "validation");
  assert.equal(skills.severity, "recoverable");

  const providerDown = classifyError("provider unavailable");
  assert.equal(providerDown.category, "network");
  assert.equal(providerDown.severity, "recoverable");

  const conflict = classifyError("notes.md changed on disk since review started. The diff now shows your draft against the latest file.");
  assert.equal(conflict.category, "file-conflict");
  assert.equal(conflict.severity, "recoverable");
  assert.match(conflict.fix.join(" "), /diff/i);

  const moved = classifyError("Could not inspect file: the file was moved or deleted");
  assert.equal(moved.category, "missing-file");

  const detach = classifyError("Cannot detach this skill: its manifest has no trustworthy GitHub source.");
  assert.equal(detach.category, "skill-origin");
  assert.equal(detach.severity, "recoverable");
});

test("bug-shaped and unknown errors are critical with no invented fix", () => {
  const panic = classifyError("thread 'main' panicked at 'unexpected state'");
  assert.equal(panic.severity, "critical");
  assert.equal(panic.fix.length, 0);

  const unknown = classifyError("something entirely new happened");
  assert.equal(unknown.severity, "critical");
  assert.equal(unknown.category, "unknown");
  assert.match(unknown.friendly, /does not recognise|defect/i);

  const empty = classifyError("");
  assert.equal(empty.severity, "critical");
});

test("the report headline collapses whitespace and stays bounded", () => {
  const headline = errorHeadline("Could not write file:   very/long/path.rs\nbecause (os error 5). Second sentence ignored.");
  assert.doesNotMatch(headline, /\s{2,}|\n/);
  assert.ok(headline.length <= 90);
  const bounded = errorHeadline("x".repeat(300));
  assert.ok(bounded.length <= 90);
  assert.equal(errorHeadline(""), "Neelima reported an unspecified error");
});

test("the report detail keeps the raw error but is bounded", () => {
  const raw = "a".repeat(2000);
  const detail = errorDetailForReport(raw);
  assert.ok(detail.length <= 1500);
  assert.equal(errorDetailForReport("short"), "short");
});

test("the copy payload is the local log with a review warning, not a transmission", () => {
  const text = logCopyText({ log_path: "C:/AppData/neelima.log", logs: ["1737 [frontend-console] [error] boom"] });
  assert.match(text, /Review before sharing/);
  assert.match(text, /C:\/AppData\/neelima\.log/);
  assert.match(text, /\[error\] boom/);
});

test("the issue tracker is the official Neelima repository", () => {
  assert.equal(ISSUE_TRACKER_URL, "https://github.com/abhinavdatta/Neelima/issues");
});

// ---------- Part 2: the store routing and the dialog, mounted headlessly ----------

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__errorStub = g.__errorStub ?? { calls: [], responses: {} };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__errorStub.calls.push({ name, args });
    const respond = g.__errorStub.responses[name];
    if (respond) return Promise.resolve(respond(...args));
    return Promise.resolve(null);
  },
});
export const listen = () => Promise.resolve(() => {});
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
import { useStore } from "./src/store.ts";
import { toast, dismissCriticalError, getState, setState } from "./src/store.ts";
import { CriticalErrorDialog } from "./src/components/CriticalErrorDialog.tsx";
import { toastToneClass, toastIconName } from "./src/uiPrimitives.ts";
import { h, render } from "preact";

// The same toast markup App.tsx renders (App.tsx stays out of the bundle; its
// boot wiring is not under test here). The dialog mounts alongside it, exactly
// as App does, so both surfaces are observable in one tree.
function Harness() {
  const s = useStore();
  return h("div", {},
    h("div", { class: "toasts" }, s.toasts.map((t) =>
      h("div", { class: toastToneClass(t.level, t.help ? "toast-with-help" : undefined), key: t.id },
        h("span", { class: "toast-text" },
          h("span", { class: "toast-text-main" }, t.text),
          t.help ? h("span", { class: "toast-help-friendly" }, t.help.friendly) : null,
          t.help?.fix?.length ? h("span", { class: "toast-help-fix" }, "Try: " + t.help.fix.join(" ")) : null)))),
    h(CriticalErrorDialog, {}));
}

export { Harness, toast, dismissCriticalError, getState, setState, h, render };
`;

async function loadBundle() {
  if (bundleMod) return bundleMod;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: { contents: entry, loader: "js", resolveDir: uiDir },
    absWorkingDir: uiDir,
    tsconfig: join(uiDir, "tsconfig.json"),
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    loader: { ".css": "empty" },
    plugins: [tauriStub],
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const nextFrame = () =>
  new Promise((resolve) => {
    const raf = globalThis.window?.requestAnimationFrame;
    if (raf) raf(() => resolve());
    else setTimeout(resolve, 0);
  });

async function until(desc, cond, timeoutMs = 2500) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      await cond();
      return;
    } catch (error) {
      last = error;
    }
    await sleep(20);
  }
  throw new Error(`condition not met within ${timeoutMs}ms: ${desc}${last ? ` — ${String(last)}` : ""}`);
}

const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => [...globalThis.document.querySelectorAll(selector)];
const buttonByText = (root, label) =>
  [...root.querySelectorAll("button")].find((el) => (el.textContent || "").trim() === label);
const click = (element) => {
  assert.ok(element, "target element exists");
  element.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
};

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const previous = {};
  for (const name of ["document", "window", "localStorage", "CustomEvent", "Event", "MouseEvent", "Node", "Element", "HTMLElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    try {
      previous[name] = globalThis[name];
      globalThis[name] = dom.window[name];
    } catch {
      previous[name] = undefined;
    }
  }
  globalThis.window = dom.window;
  // The bundle reads `navigator.clipboard` — that is Node's own global
  // navigator (withDom does not replace it), not the JSDOM one. Stub it there
  // and restore whatever was there before.
  const hadClipboard = typeof globalThis.navigator?.clipboard !== "undefined";
  const previousClipboard = hadClipboard ? globalThis.navigator.clipboard : undefined;
  let clipboardWrites = [];
  Object.defineProperty(globalThis.navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (value) => { clipboardWrites.push(value); } },
  });
  try {
    await run(dom, () => clipboardWrites);
  } finally {
    for (const root of roots.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* already detached */ }
      root.remove();
    }
    await sleep(30);
    globalThis.document.body.innerHTML = "";
    clipboardWrites = [];
    if (hadClipboard) {
      Object.defineProperty(globalThis.navigator, "clipboard", { configurable: true, value: previousClipboard });
    } else {
      delete globalThis.navigator.clipboard;
    }
    if (previousNavigator) Object.defineProperty(globalThis, "navigator", previousNavigator);
    else delete globalThis.navigator;
    for (const name of Object.keys(previous)) {
      if (previous[name] === undefined) delete globalThis[name];
      else globalThis[name] = previous[name];
    }
  }
};

async function mountDialog(bundle) {
  bundle.setState({ criticalError: null, toasts: [] });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.Harness, {}), root);
  // Two settles: Preact registers store listeners inside useEffect, which runs
  // after the first frame — a state change fired before that would be missed
  // by the mounted surface. The data-logs suite needs the same two settles.
  await nextFrame();
  await sleep(30);
  return root;
}

test("a critical error opens the dialog with the explanation and both actions", async () => {
  await loadBundle();
  await withDom(async () => {
    const bundle = bundleMod;
    const root = await mountDialog(bundle);
    bundle.toast("error", "thread 'main' panicked at 'unexpected state'");
    await until("dialog appears", () =>
      assert.ok(q('[role="alertdialog"]'), "the critical-error dialog is open"));
    assert.match(q('[aria-labelledby="critical-error-title"]').textContent, /could not fix on its own/i);
    assert.match(q(".critical-error-friendly").textContent, /defect|Neelima/i);
    assert.ok(buttonByText(root, "Copy error log"), "copy action exists");
    assert.ok(buttonByText(root, "Report on GitHub"), "report action exists");
    assert.ok(buttonByText(root, "Dismiss"), "dismiss action exists");
    // The raw error stays reachable in the collapsed details block.
    assert.match(q(".critical-error-raw pre").textContent, /panicked/);
    // No toast for a critical error — the dialog replaces it.
    assert.equal(qa(".toast").length, 0);
  });
});

test("copy error log reads the local log and puts it on the clipboard", async () => {
  await loadBundle();
  await withDom(async (dom, writes) => {
    const bundle = bundleMod;
    globalThis.__errorStub.responses.diagnosticsRead = () => ({
      log_path: "C:/AppData/neelima.log",
      logs: ["1737 [frontend-console] [error] boom", "1738 [native] ready"],
      previous_session_ended_uncleanly: false,
    });
    const root = await mountDialog(bundle);
    bundle.setState({
      criticalError: { text: "internal error: state corrupted", help: { friendly: "This looks like a defect inside Neelima itself, not something you did.", fix: [], severity: "critical", category: "internal" }, at: 1 },
    });
    await until("dialog appears", () => assert.ok(q('[role="alertdialog"]'), "open"));
    click(buttonByText(root, "Copy error log"));
    await until("status confirms the copy", () =>
      assert.match(q(".critical-error-status").textContent, /Copied 2 log lines/));
    assert.equal(writes().length, 1);
    assert.match(writes()[0], /Review before sharing/);
    assert.match(writes()[0], /\[error\] boom/);
    // Exactly one diagnostics read happened, locally.
    const reads = globalThis.__errorStub.calls.filter((c) => c.name === "diagnosticsRead");
    assert.equal(reads.length, 1);
  });
});

test("report on GitHub calls the Rust command with a bounded prefill and no log content", async () => {
  await loadBundle();
  await withDom(async () => {
    const bundle = bundleMod;
    globalThis.__errorStub.responses.issueReporterOpen = (title, detail) => {
      return "https://github.com/abhinavdatta/Neelima/issues/new?title=x&body=y";
    };
    const root = await mountDialog(bundle);
    const longError = "Could not inspect the destination: ".concat("d".repeat(400));
    bundle.setState({
      criticalError: { text: longError, help: { friendly: "Neelima hit an error it does not recognise — this is likely a defect rather than something you did.", fix: [], severity: "critical", category: "unknown" }, at: 2 },
    });
    await until("dialog appears", () => assert.ok(q('[role="alertdialog"]'), "open"));
    click(buttonByText(root, "Report on GitHub"));
    await until("status confirms the handoff", () =>
      assert.match(q(".critical-error-status").textContent, /GitHub issue form opened/i));
    const calls = globalThis.__errorStub.calls.filter((c) => c.name === "issueReporterOpen");
    assert.equal(calls.length, 1);
    const [title, detail] = calls[0].args;
    assert.ok(title.length <= 120, "title is bounded");
    assert.ok(detail.length <= 1800, "detail is bounded");
    assert.match(detail, /Could not inspect the destination/);
    // The environment template and the fixed tracker live in the Rust command:
    // the JS side never assembles the URL, so the version header cannot be
    // asserted here — assert the Rust source that builds it instead.
    const rust = readFileSync(join(repoDir, "src-tauri", "src", "ui.rs"), "utf8");
    assert.match(rust, /pub fn ui_issue_reporter_open/, "the Rust command exists");
    assert.match(rust, /https:\/\/github\.com\/abhinavdatta\/Neelima\/issues/, "the tracker is the official Neelima repository");
    assert.match(rust, /Neelima: v\{\}/, "the prefill carries the app version");
    assert.match(rust, /Steps to reproduce/, "the prefill asks for reproduction steps");
    assert.match(rust, /percent_encode/, "user text is percent-encoded into the query");
  });
});

test("dismiss closes the dialog and clears the store state", async () => {
  await loadBundle();
  await withDom(async () => {
    const bundle = bundleMod;
    const root = await mountDialog(bundle);
    bundle.toast("error", "acl: command not allowed from webview 'provider'");
    await until("dialog appears", () => assert.ok(q('[role="alertdialog"]'), "open"));
    click(buttonByText(root, "Dismiss"));
    await until("dialog removed", () => assert.equal(q('[role="alertdialog"]'), null));
    assert.equal(bundle.getState().criticalError, null);
  });
});

test("a recognised common error stays a toast with the explanation and the fix", async () => {
  await loadBundle();
  await withDom(async () => {
    const bundle = bundleMod;
    const root = await mountDialog(bundle);
    bundle.toast("error", "Could not write file: out.txt (os error 112)");
    await until("toast appears", () => assert.ok(q(".toast.toast-error"), "error toast rendered"));
    assert.match(q(".toast-help-friendly").textContent, /disk is full/i);
    assert.match(q(".toast-help-fix").textContent, /Free up space/i);
    // No dialog for a common error.
    assert.equal(q('[role="alertdialog"]'), null);
  });
});

test("non-error toasts render without help sections, unchanged", async () => {
  await loadBundle();
  await withDom(async () => {
    const bundle = bundleMod;
    await mountDialog(bundle);
    bundle.toast("success", "Saved.");
    await until("toast appears", () => assert.ok(q(".toast"), "toast rendered"));
    assert.equal(q(".toast-help-friendly"), null);
    assert.equal(q(".toast-help-fix"), null);
  });
});

test("App renders the dialog and the toast help markup; the dialog uses the typed command", () => {
  const app = readFileSync(join(here, "..", "src", "App.tsx"), "utf8");
  assert.match(app, /<CriticalErrorDialog \/>/, "App must render the critical-error dialog");
  assert.match(app, /toast-help-friendly/, "error toasts must render the explanation line");
  const dialog = readFileSync(join(here, "..", "src", "components", "CriticalErrorDialog.tsx"), "utf8");
  assert.match(dialog, /issueReporterOpen/, "the dialog reports through the Rust command");
  assert.match(dialog, /readDiagnostics/, "the dialog copies the local log through the classifier helper");
  const errorHelp = readFileSync(join(here, "..", "src", "errorHelp.ts"), "utf8");
  assert.match(errorHelp, /diagnosticsRead/, "the classifier helper reads the local log");
  const tauri = readFileSync(join(here, "..", "src", "tauri.ts"), "utf8");
  assert.match(tauri, /ui_issue_reporter_open/, "the command wrapper targets the registered command");
});
