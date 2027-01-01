// Task C1: the Resource Monitor (TaskManagerPane) must survive a partial
// snapshot. The Rust payload always supplies `system`, `processes`,
// `browser_tabs` and `limitations`, but a view that crashes on a missing
// section is a defect in itself — the pane renders honest placeholders
// instead. Mounts the real pane with esbuild + jsdom (Tauri stubbed to a
// minimal snapshot) and walks every tab.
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
const outdir = join(uiDir, "..", ".tmp", "task-manager-pane");
const outfile = join(outdir, "bundle.cjs");

/** The minimal snapshot: tracked processes with no system metrics, no
 * browser tabs, no limitations — every optional section missing or empty. */
const minimalSnapshot = () => ({
  sampled_at_ms: Date.now(),
  processes: [
    {
      id: "process:4200:7",
      pid: 4200,
      parent_pid: null,
      name: "neelima.exe",
      kind: "Neelima core",
      cpu_percent: null,
      gpu_percent: null,
      working_set_bytes: 120_000_000,
      private_bytes: 100_000_000,
      disk_read_bytes_per_sec: null,
      disk_write_bytes_per_sec: null,
      status: "Running",
      can_terminate: false,
      terminal_session_id: null,
      metrics_note: null,
    },
  ],
  resources: {
    cpu_percent: null,
    gpu_percent: null,
    memory_bytes: 120_000_000,
    disk_read_bytes_per_sec: null,
    disk_write_bytes_per_sec: null,
  },
  // Deliberately absent: system, browser_tabs, limitations, metrics fields.
  metrics_available: false,
  active_agent_tasks: 0,
});

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const snapshot = ${JSON.stringify(minimalSnapshot())};
export const cmd = new Proxy({}, { get: (_t, prop) => () => Promise.resolve(prop === "taskManagerSnapshot" ? snapshot : null) });
export const listen = () => Promise.resolve(() => {});
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
options.requestAnimationFrame = (fn) => fn();
export { default as TaskManagerPane } from "./src/components/TaskManagerPane.tsx";
export { getState, setState } from "./src/store.ts";
export { h, render } from "preact";
`;

let bundle = null;
async function load() {
  if (bundle) return bundle;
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
  bundle = createRequire(import.meta.url)(outfile);
  return bundle;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
  const previous = {};
  for (const key of ["document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "localStorage", "DOMParser", "XMLSerializer"]) {
    try {
      previous[key] = globalThis[key];
      globalThis[key] = dom.window[key];
    } catch {
      previous[key] = undefined;
    }
  }
  globalThis.window = dom.window;
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
  const roots = [];
  try {
    await run({
      dom,
      mount: (element) => {
        const root = dom.window.document.createElement("div");
        dom.window.document.body.appendChild(root);
        roots.push(root);
        bundle.render(element, root);
        return root;
      },
      doc: () => dom.window.document,
    });
  } finally {
    for (const root of roots) {
      try { bundle.render(null, root); } catch { /* detached */ }
      root.remove();
    }
    // The visual jsdom window keeps an animation-frame timer alive; close the
    // window or `node --test` never drains the event loop after the file.
    try { dom.window.close(); } catch { /* already closed */ }
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

test("the Resource Monitor renders a minimal snapshot without crashing and keeps honest placeholders", async () => {
  const engine = await load();
  await withDom(async ({ mount, doc }) => {
    let root;
    let threw = null;
    try {
      root = mount(engine.h(engine.TaskManagerPane, {}));
    } catch (error) {
      threw = error;
    }
    assert.equal(threw, null, "mounting with a partial snapshot must not throw");
    await sleep(60);
    // The tracked process row from the minimal payload renders.
    assert.ok(root.querySelector(".task-manager-page"), "the pane renders");
    const overview = doc().querySelector("#task-panel-overview");
    assert.ok(overview, "the overview tab exists");
    assert.match(overview.textContent, /Measuring…|Not available/, "missing system metrics show placeholders, not crashes");
    assert.match(overview.textContent, /114\.4 MB/, "the tracked working set from the minimal payload is shown");
    // Walk every tab: each panel renders from the same partial snapshot.
    const tabs = [...root.querySelectorAll(".task-manager-tabs button")];
    assert.ok(tabs.length >= 6, "the section tabs render");
    for (const tab of tabs) {
      tab.click();
      await sleep(10);
      const panelId = tab.getAttribute("aria-controls");
      const panel = root.querySelector(`#${panelId}`);
      assert.ok(panel, `${tab.textContent} panel exists`);
      // The selected panel is visible; no tab throws on the partial snapshot.
      assert.equal(panel.getAttribute("hidden"), null, `${tab.textContent} panel is shown when selected`);
    }
    // The storage/system tabs degrade to zero counts, not NaN or a crash.
    const storage = root.querySelector("#task-panel-storage");
    assert.match(storage.textContent, /0 volumes/, "missing disks report zero volumes");
    assert.match(storage.textContent, /0 interfaces/, "missing network interfaces report zero interfaces");
    const system = root.querySelector("#task-panel-system");
    assert.match(system.textContent, /0 shown \/ 0/, "missing system processes report zero");
  });
});
