// BUG-0009 — Study reader highlighter setting persistence (frontend).
//
// Mounts the real StudyMode and DeveloperMode with only the Tauri command
// layer stubbed. The stub behaves like ui_settings_set: it returns the saved
// settings object (including the highlighter field). The tests cover:
//   - the Study reader toolbar toggle saves through settingsSet and updates
//     the shared store setting;
//   - the saved setting survives a remount (reload);
//   - a failed save rolls the toggle back;
//   - Debug Mode reads and writes the same persisted setting and the saved
//     state survives a remount.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const outdir = join(uiDir, "..", ".tmp", "highlighter-setting-test");
const outfile = join(outdir, "bundle.cjs");

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__hlStub = g.__hlStub ?? { calls: [], saved: null, fail: false };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__hlStub.calls.push({ name, args });
    if (name === "settingsSet") {
      if (g.__hlStub.fail) return Promise.reject(new Error("settings save failed"));
      const next = JSON.parse(JSON.stringify(args[0]));
      g.__hlStub.saved = next;
      return Promise.resolve(next);
    }
    if (name === "providersList") {
      return Promise.resolve(g.__hlStub.providers ?? {
        api: [],
        ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
        lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
      });
    }
    if (name === "skillsList") return Promise.resolve([]);
    return Promise.resolve(null);
  },
});
export const listen = () => Promise.resolve(() => {});
`.trim(),
    }));
    build.onLoad({ filter: /[\\/]study[\\/]PdfReader\.tsx$/ }, () => ({
      loader: "tsx",
      contents: `
import { useEffect } from "preact/hooks";
export function PdfReader({ page, onPages, onPageText }: any) {
  useEffect(() => {
    onPages?.(1);
    if (onPageText) onPageText(1, "PDF page text");
  }, []);
  return <div data-testid="pdf-page">page {page}</div>;
}`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { StudyMode } from "./src/components/StudyMode.tsx";
export { DeveloperMode } from "./src/developer/DeveloperMode.tsx";
export { openDeveloper } from "./src/developer/open.ts";
export { getState, setState } from "./src/store.ts";
export { h, render } from "preact";
`.trim();

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  pretendToBeVisual: true,
  url: "http://localhost/",
});
const previous = {};
for (const name of [
  "document", "window", "localStorage", "CustomEvent", "Event", "KeyboardEvent", "MouseEvent",
  "Node", "Element", "HTMLElement", "HTMLButtonElement", "HTMLInputElement", "HTMLTextAreaElement",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "navigator", "MutationObserver",
  "matchMedia",
]) {
  try {
    previous[name] = globalThis[name];
    globalThis[name] = dom.window[name];
  } catch {
    previous[name] = undefined;
  }
}
globalThis.window = dom.window;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (desc, cond, timeoutMs = 5000) => {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      await cond();
      return;
    } catch (error) {
      last = error;
    }
    await sleep(10);
  }
  throw new Error(`condition not met: ${desc}${last ? ` — ${String(last)}` : ""}`);
};
const q = (selector, root = globalThis.document) => root.querySelector(selector);
const qa = (selector, root = globalThis.document) => [...root.querySelectorAll(selector)];
const click = (element) => {
  assert.ok(element, "target element exists");
  element.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
};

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
const bundle = createRequire(import.meta.url)(outfile);
const roots = [];

test.after(() => {
  for (const root of roots.splice(0)) {
    try { bundle.render(null, root); } catch { /* already gone */ }
    root.remove();
  }
  try { dom.window.close(); } catch { /* already closed */ }
});

const baseSettings = (highlighter = false) => ({
  theme: "dark",
  custom_theme: "",
  permission_mode: "ask_writes",
  max_iterations: 25,
  result_cap_bytes: 30720,
  command_timeout_secs: 120,
  shell: null,
  hotkey: "CmdOrCtrl+Alt+Shift+X",
  workspaces: [],
  active_workspace_id: null,
  providers: {
    web: [],
    ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
    lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
  },
  context: { enabled: false, confirmed: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 },
  command_allow: [],
  command_deny: [],
  update_check_opt_in: false,
  highlighter,
});

function seedStudy() {
  const now = Date.now();
  return {
    version: 1,
    subjects: [{ id: "s1", name: "Anatomy", color: "#14a866", createdAt: now - 9000 }],
    documents: [{
      id: "d1", subjectId: "s1", title: "Heart Notes",
      text: "The heart has four chambers. Blood flows through the valves.",
      addedAt: now - 7000, kind: "text", pages: 0, notes: "",
    }],
    cards: [],
    sessions: [],
    conversations: [],
    timer: { startedAt: null, accumulatedSeconds: 0, subjectId: null, kind: "focus" },
  };
}

function resetStub(highlighter = false) {
  globalThis.__hlStub = {
    calls: [],
    saved: null,
    fail: false,
    providers: {
      api: [],
      ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
      lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
    },
  };
  globalThis.localStorage.clear();
  globalThis.localStorage.setItem("neelima.study.v1", JSON.stringify(seedStudy()));
  bundle.setState({ settings: baseSettings(highlighter), settingsOpen: false, sessionMode: "study" });
}

function unmount(root) {
  try { bundle.render(null, root); } catch { /* already gone */ }
  const index = roots.indexOf(root);
  if (index >= 0) roots.splice(index, 1);
  root.remove();
  globalThis.document.body.innerHTML = "";
}

async function mountStudy() {
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(
    bundle.h(bundle.StudyMode, { onChangeMode() {}, onReturnToCoding() {}, codingActivity: null, mobile: false }),
    root,
  );
  await until("desktop study workspace", () => assert.ok(q(".study-workspace", root)));
  const doc = qa(".study-tree-doc", root).find((el) => (el.textContent || "").includes("Heart Notes"));
  assert.ok(doc, "seeded Study document appears in the sidebar");
  click(doc);
  await until("reader toolbar highlighter button", () => assert.ok(highlighterButton(root)));
  await sleep(20);
  return root;
}

const highlighterButton = (root) =>
  qa("button.study-reader-highlighter", root).find((el) => (el.getAttribute("aria-label") || "").startsWith("Highlighter"));

test("Study reader highlighter toggle saves the shared setting and survives reload", async () => {
  resetStub(false);
  const root = await mountStudy();
  const button = highlighterButton(root);
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.equal(button.getAttribute("aria-label"), "Highlighter off");

  click(button);
  await until("highlighter saved and store updated", () => {
    assert.equal(bundle.getState().settings.highlighter, true);
    assert.equal(highlighterButton(root).getAttribute("aria-pressed"), "true");
    assert.equal(highlighterButton(root).getAttribute("aria-label"), "Highlighter on");
  });
  const saves = globalThis.__hlStub.calls.filter((call) => call.name === "settingsSet");
  assert.equal(saves.length, 1, "one settings save per toggle");
  assert.equal(saves[0].args[0].highlighter, true);
  assert.equal(saves[0].args[0].permission_mode, "ask_writes", "unrelated settings are preserved");

  // Reload: drop the component and re-prime the store from the saved reply.
  unmount(root);
  bundle.setState({ settings: globalThis.__hlStub.saved, settingsOpen: false });
  const reloaded = await mountStudy();
  const afterReload = highlighterButton(reloaded);
  assert.equal(afterReload.getAttribute("aria-pressed"), "true", "saved highlighter state reloads on");
  assert.equal(afterReload.getAttribute("aria-label"), "Highlighter on");
  assert.equal(globalThis.__hlStub.calls.filter((call) => call.name === "settingsSet").length, 1,
    "reloading does not write settings");
  unmount(reloaded);
});

test("a failed highlighter save rolls the Study reader toggle back", async () => {
  resetStub(false);
  const root = await mountStudy();
  globalThis.__hlStub.fail = true;
  click(highlighterButton(root));
  await until("failed save rolls the toggle back off", () => {
    assert.equal(highlighterButton(root).getAttribute("aria-pressed"), "false");
    assert.equal(bundle.getState().settings.highlighter, false);
  });
  assert.equal(globalThis.__hlStub.saved, null, "nothing was persisted");
  unmount(root);
});

async function mountDeveloper(highlighter) {
  resetStub(highlighter);
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.DeveloperMode, null), root);
  await sleep(20);
  bundle.openDeveloper("features");
  await until("Debug Mode features view", () => {
    assert.ok(q(".developer-mode", root));
    assert.ok(findHighlighterButton(root, "Turn highlighter on") || findHighlighterButton(root, "Turn highlighter off"));
  });
  return root;
}

const findHighlighterButton = (root, text) =>
  qa("button", root).find((el) => (el.textContent || "").replace(/\s+/g, " ").includes(text));

test("Debug Mode highlighter button saves and reloads the same persisted setting", async () => {
  const root = await mountDeveloper(false);
  assert.ok(findHighlighterButton(root, "Turn highlighter on"), "starts off");
  assert.match(q(".dev-body", root).textContent, /Saved setting\s*off/);

  click(findHighlighterButton(root, "Turn highlighter on"));
  await until("Debug Mode saves highlighter on", () => {
    assert.equal(bundle.getState().settings.highlighter, true);
    assert.ok(findHighlighterButton(root, "Turn highlighter off"));
    assert.match(q(".dev-body", root).textContent, /Saved setting\s*on/);
  });
  const saves = globalThis.__hlStub.calls.filter((call) => call.name === "settingsSet");
  assert.equal(saves.length, 1);
  assert.equal(saves[0].args[0].highlighter, true);
  assert.equal(saves[0].args[0].permission_mode, "ask_writes", "unrelated settings are preserved");

  // Reload with the saved settings: Debug Mode reads on from the store.
  const saved = globalThis.__hlStub.saved;
  assert.equal(saved.highlighter, true, "the saved reply carries the new value");
  unmount(root);
  bundle.setState({ settings: saved, settingsOpen: false });
  const reloaded = await mountDeveloper(true);
  await until("Debug Mode shows the reloaded saved setting", () => {
    assert.ok(findHighlighterButton(reloaded, "Turn highlighter off"));
    assert.match(q(".dev-body", reloaded).textContent, /Saved setting\s*on/);
  });
  unmount(reloaded);
});

test("Study reader and Debug Mode read the same store setting after a reload", async () => {
  resetStub(true);
  const studyRoot = await mountStudy();
  assert.equal(highlighterButton(studyRoot).getAttribute("aria-pressed"), "true",
    "Study reader reflects the shared saved setting");
  unmount(studyRoot);

  const devRoot = await mountDeveloper(true);
  assert.ok(findHighlighterButton(devRoot, "Turn highlighter off"),
    "Debug Mode sees the same saved setting");
  assert.match(q(".dev-body", devRoot).textContent, /Saved setting\s*on/);
  unmount(devRoot);
});
