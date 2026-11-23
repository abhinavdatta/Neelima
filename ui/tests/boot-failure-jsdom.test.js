// 3R-2 follow-up — boot failure, error surface and retry, mounted App.
//
// A native `ui_boot` failure cannot be injected into the acceptance binary
// without adding a production fault switch, so this test owns that path: the
// real App mounts with a stubbed command boundary, the first boot read rejects,
// and the second succeeds. It asserts the state a native run cannot reach:
// one listener for both attempts, no replayed frames from the failed attempt,
// and a live channel after the retry applies.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const testOutputDir = process.env.NEELIMA_TEST_OUTPUT_DIR || join(repoDir, ".tmp", "3r2-followup");
const outfile = join(testOutputDir, "boot-failure-bundle.cjs");

let bundleMod = null;
const roots = [];

const stubPlugin = {
  name: "boot-failure-stubs",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__bootStub = g.__bootStub || {
  calls: [], handoffs: [], listens: 0, boots: 0, handler: null,
  nextBoot: null, resolveBoot: null, rejectBoot: null,
};
const stub = () => g.__bootStub;
export const cmd = new Proxy({}, {
  get: (_target, prop) => (...args) => {
    const s = stub();
    s.calls.push(String(prop));
    if (String(prop) === "startupHandoff") s.handoffs.push(args[0]);
    if (String(prop) === "boot") {
      s.boots += 1;
      return s.nextBoot ? s.nextBoot() : Promise.resolve(null);
    }
    return Promise.resolve(null);
  },
});
export const listen = (_event, handler) => {
  const s = stub();
  s.listens += 1;
  s.handler = handler;
  return Promise.resolve(() => { s.listens -= 1; });
};
`,
    }));
    build.onLoad({ filter: /[\\/]@tauri-apps[\\/]api[\\/]window(\.js)?$/ }, () => ({
      loader: "js",
      contents: `
export function getCurrentWindow() {
  return {
    minimize: async () => {},
    toggleMaximize: async () => {},
    close: async () => {},
    startDragging: async () => {},
    onResized: async () => () => {},
    isMaximized: async () => false,
  };
}
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { App } from "./src/App.tsx";
export { h, render } from "preact";
export { getState, setState } from "./src/store.ts";
`;

async function loadBundle() {
  if (bundleMod) return bundleMod;
  mkdirSync(testOutputDir, { recursive: true });
  await esbuild.build({
    stdin: { contents: entry, loader: "js", resolveDir: uiDir },
    absWorkingDir: uiDir,
    tsconfig: join(uiDir, "tsconfig.json"),
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    loader: { ".css": "empty" },
    plugins: [stubPlugin],
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(description, condition, timeoutMs = 2000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      await condition();
      return;
    } catch (error) {
      last = error;
    }
    await sleep(10);
  }
  throw new Error(`condition not met within ${timeoutMs}ms: ${description}${last ? ` — ${String(last)}` : ""}`);
}

const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => [...globalThis.document.querySelectorAll(selector)];
const toasts = () => qa(".toasts .toast-text").map((el) => el.textContent);

const BOOT_STATE = {
  settings: {
    theme: "dark",
    hotkey: "Ctrl+Alt+Shift+X",
    explorer_width: 300,
    terminal_height: 220,
    permission_mode: "ask_writes",
    workspaces: [{ id: "ws", name: "alpha", path: "C:\\work\\alpha" }],
    active_workspace_id: "ws",
    providers: {
      web: [],
      ollama: { url: "http://localhost:11434", model: null, num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
      lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
    },
    custom_theme: "",
  },
  workspaces: [{ id: "ws", name: "alpha", path: "C:\\work\\alpha" }],
  active: "ws",
  active_workspace_path: "C:\\work\\alpha",
  adapters: [],
  providers: { web: [], ollama: { url: "http://localhost:11434" }, lmstudio: { url: "http://localhost:1234" } },
  tasks: [],
  warnings: [],
};

async function withDom(run) {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  // Chat scrolls its transcript; jsdom does not implement scrolling.
  dom.window.Element.prototype.scrollIntoView = () => {};
  const keys = [
    "document", "window", "CustomEvent", "Event", "MouseEvent", "KeyboardEvent",
    "Node", "Element", "HTMLElement", "getComputedStyle", "requestAnimationFrame",
    "cancelAnimationFrame",
  ];
  const previous = {};
  for (const key of keys) {
    previous[key] = globalThis[key];
    if (key in dom.window) globalThis[key] = dom.window[key];
  }
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  try {
    await run();
  } finally {
    for (const root of roots.splice(0)) {
      try {
        bundleMod?.render(null, root);
      } catch { /* detached */ }
      root.remove();
    }
    dom.window.document.body.innerHTML = "";
    // Let queued animation frames (TerminalPanel schedules one) run while the
    // jsdom globals are still installed; a callback that fires after the
    // restore would resolve `cancelAnimationFrame` against node.
    await sleep(120);
    dom.window.close();
    for (const key of keys) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
}

function mount(bundle) {
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.App), root);
  return root;
}

test("a failed boot shows a retryable error, keeps one listener, and discards the failed attempt's frames", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const stub = globalThis.__bootStub;
    stub.listens = 0;
    stub.boots = 0;
    stub.calls = [];
    let rejectFirst;
    stub.nextBoot = () =>
      new Promise((_resolve, reject) => {
        rejectFirst = reject;
      });

    mount(bundle);
    await until("listener registered before the read", () => assert.equal(stub.listens, 1));
    await until("boot read started", () => assert.equal(stub.boots, 1));

    // A frame emitted during the failing attempt must not be replayed later.
    stub.handler({ payload: { kind: "notify", level: "warn", text: "stale-boot-frame" } });
    rejectFirst(new Error("ui_boot was denied"));

    await until("failure surface appears", () => assert.ok(q(".boot-failure")));
    assert.equal(q(".boot-failure").getAttribute("role"), "alert");
    assert.match(q(".boot-failure").textContent, /could not finish starting/);
    assert.match(q(".boot-failure").textContent, /ui_boot was denied/);
    assert.equal(toasts().includes("stale-boot-frame"), false, "failed-attempt frames are not applied");
    assert.equal(q(".composer"), null, "the composer is not offered over empty state");
    await until("failure handoff", () => assert.deepEqual(stub.handoffs, [false]));

    // Retry: same listener, a fresh read, and a live channel afterwards.
    stub.nextBoot = () => Promise.resolve(BOOT_STATE);
    const retry = qa("button").find((button) => button.textContent.trim() === "Retry startup");
    assert.ok(retry, "retry control missing");
    retry.click();

    await until("shell after retry", () => assert.equal(q(".boot-failure"), null));
    // Successful boot now lands on mode selection rather than mounting the
    // Coding titlebar. Assert the boot-applied workspace state directly.
    await until("workspace applied", () => assert.equal(bundle.getState().activeWorkspacePath, "C:\\work\\alpha"));
    assert.ok(q(".mode-selection"), "successful retry returns to mode selection");
    await until("ready handoff", () => assert.deepEqual(stub.handoffs, [false, true]));
    assert.equal(stub.listens, 1, "retry must not register a second listener");
    assert.equal(stub.boots, 2);

    stub.handler({ payload: { kind: "notify", level: "warn", text: "live-after-retry" } });
    await until("live channel after retry", () => assert.ok(toasts().includes("live-after-retry")));
    assert.equal(toasts().includes("stale-boot-frame"), false, "stale frame stays gone");
  });
});
