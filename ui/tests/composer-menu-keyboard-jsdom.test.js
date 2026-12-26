// Phase 3Q-4A — composer menus, keyboard contract.
//
// Mounts the real Composer with only the Tauri command layer stubbed. The audit
// finding (C-2) was that a menu could only be closed by clicking its trigger
// again: no Escape, no outside dismiss, no arrow navigation. This pins the
// contract now: Escape closes and returns focus, arrows/Home/End move through
// items, and a pointer press outside the anchors dismisses.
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
const outdir = join(uiDir, "..", ".tmp", "3q4a-composer-menu");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const mounted = [];

globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__menuStub = g.__menuStub ?? { calls: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    g.__menuStub.calls.push({ name: String(prop), args });
    if (String(prop) === "skillsList") return Promise.resolve([]);
    if (String(prop) === "settingsGet") return Promise.resolve(null);
    return Promise.resolve(null);
  },
});
export const listen = () => Promise.resolve(() => {});
`.trim(),
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { Composer } from "./src/components/Composer.tsx";
export { setState } from "./src/store.ts";
export { h, render } from "preact";
`.trim();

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
    plugins: [tauriStub],
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(desc, cond, timeoutMs = 3000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    try { await cond(); return; } catch (error) { last = error; }
    await sleep(25);
  }
  throw new Error(`condition not met within ${timeoutMs}ms: ${desc}${last ? ` — ${String(last)}` : ""}`);
}

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const previous = {};
  for (const key of ["document", "window", "Node", "Element", "HTMLElement", "getComputedStyle", "Event", "CustomEvent", "KeyboardEvent", "MouseEvent"]) {
    try {
      previous[key] = globalThis[key];
      globalThis[key] = dom.window[key];
    } catch { previous[key] = undefined; }
  }
  globalThis.window = dom.window;
  try {
    await run(dom);
  } finally {
    for (const root of mounted.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* detached */ }
      root.remove();
    }
    await sleep(40);
    dom.window.document.body.innerHTML = "";
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => [...globalThis.document.querySelectorAll(selector)];

const reset = () => {
  bundleMod.setState({
    view: "chat",
    entries: [],
    agentState: "idle",
    agentText: null,
    streamText: "",
    taskId: null,
    taskStartPending: false,
    pendingCalls: [],
    settings: {
      permission_mode: "ask_writes",
      providers: { ollama: { url: "http://localhost:11434", model: "llama3" } },
    },
    activeWorkspace: "ws-1",
    activeWorkspacePath: "C:/ws",
    workspaces: [],
    openTask: null,
    tasks: [],
    toasts: [],
    composerText: "",
    editorDocs: [],
    editorContexts: [],
    diffEntry: null,
    providerSelected: "ollama",
    providerRequest: null,
  });
};

const mountComposer = async () => {
  const { Composer, h, render } = bundleMod;
  const root = q("#root");
  root.innerHTML = "";
  render(h(Composer, null), root);
  mounted.push(root);
  await until("composer mounted", () => assert.ok(q(".composer-box")));
  await sleep(40);
};

const modeTrigger = () => q('.composer-menu-anchor button[title="Change permission mode"]');
const ideasTrigger = () => q('.composer-menu-anchor button[title="Prompt starters and templates"]');
const openMenu = () => q('.composer-menu-anchor [role="menu"]');
const items = () => qa('.composer-menu-anchor [role="menuitem"]');
const key = (target, name, extra = {}) =>
  target.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...extra }));

async function openModeMenu() {
  const trigger = modeTrigger();
  assert.ok(trigger, "permission-mode trigger exists");
  trigger.click();
  await until("mode menu open", () => assert.ok(openMenu()));
  return trigger;
}

test("a trigger advertises its menu and its expanded state", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    await mountComposer();
    const trigger = modeTrigger();
    assert.equal(trigger.getAttribute("aria-haspopup"), "menu");
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    trigger.click();
    await until("menu open", () => assert.ok(openMenu()));
    assert.equal(modeTrigger().getAttribute("aria-expanded"), "true");
    assert.equal(openMenu().getAttribute("role"), "menu");
    assert.ok(items().length >= 3, "permission modes are menu items");
  });
});

test("Escape closes the menu and returns focus to its trigger", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    await mountComposer();
    const trigger = await openModeMenu();
    items()[0].focus();
    key(globalThis.document.activeElement, "Escape");
    await until("menu closed", () => assert.equal(openMenu(), null));
    await sleep(10);
    assert.equal(globalThis.document.activeElement, modeTrigger(), "focus returns to the trigger");
    assert.equal(modeTrigger().getAttribute("aria-expanded"), "false");
    assert.equal(items().length, 0);
    assert.equal(trigger.isConnected, true);
  });
});

test("ArrowDown, ArrowUp, Home and End move through menu items", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    await mountComposer();
    const trigger = await openModeMenu();
    const list = items();
    trigger.focus();
    key(trigger, "ArrowDown");
    assert.equal(globalThis.document.activeElement, list[0], "first arrow opens on the first item");
    key(list[0], "ArrowDown");
    assert.equal(globalThis.document.activeElement, list[1]);
    key(list[1], "ArrowUp");
    assert.equal(globalThis.document.activeElement, list[0]);
    key(list[0], "ArrowUp");
    assert.equal(globalThis.document.activeElement, list[list.length - 1], "ArrowUp wraps to the last item");
    key(list[list.length - 1], "Home");
    assert.equal(globalThis.document.activeElement, list[0]);
    key(list[0], "End");
    assert.equal(globalThis.document.activeElement, list[list.length - 1]);
    assert.ok(openMenu(), "navigation does not close the menu");
  });
});

test("a pointer press outside the anchors dismisses the menu, inside it does not", async () => {
  const bundle = await loadBundle();
  await withDom(async (dom) => {
    reset();
    await mountComposer();
    await openModeMenu();
    const inside = items()[0];
    inside.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    await sleep(10);
    assert.ok(openMenu(), "pressing a menu item keeps the menu mounted until it is chosen");

    dom.window.document.body.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    await until("menu dismissed by an outside press", () => assert.equal(openMenu(), null));
  });
});

test("each menu keeps its own trigger and only one is open at a time", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    await mountComposer();
    await openModeMenu();
    ideasTrigger().click();
    await until("ideas menu replaces the mode menu", () => {
      assert.equal(q('.composer-menu-anchor [role="menu"]').getAttribute("aria-label"), "Prompt starters");
    });
    assert.equal(modeTrigger().getAttribute("aria-expanded"), "false");
    assert.equal(ideasTrigger().getAttribute("aria-expanded"), "true");
  });
});

// Application-wide audit (PHASE 1-12) BUG-0005: with a CJK IME, Enter confirms
// the in-flight composition. Submitting there sent half-composed text and
// cleared the draft. The key handler must ignore composing Enter entirely.
test("an IME composition Enter never submits the draft", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    await mountComposer();
    const textarea = q(".composer-box textarea");
    assert.ok(textarea, "composer textarea exists");
    bundle.setState({ composerText: "in-flight composition text" });
    await sleep(20);

    const callsBefore = globalThis.__menuStub.calls.length;
    key(textarea, "Enter", { isComposing: true }); // modern composition marker
    key(textarea, "Enter", { keyCode: 229 }); // legacy composition marker
    await sleep(60);
    const newNames = globalThis.__menuStub.calls.slice(callsBefore).map((c) => c.name);
    assert.equal(newNames.filter((n) => n === "taskStart" || n === "taskContinue").length, 0,
      "a composing Enter must not start or continue a task");
    assert.equal(q(".composer-box textarea").value, "in-flight composition text",
      "the half-composed draft is still in the composer");

    key(textarea, "Enter"); // a plain Enter proceeds down the send path
    await until("plain Enter proceeds down the send path", () => {
      const names = globalThis.__menuStub.calls.slice(callsBefore).map((c) => c.name);
      assert.ok(names.some((n) => n === "taskStart" || n === "taskContinue" || n === "contextPreview"),
        `send path attempted, got: ${names.join(", ") || "nothing"}`);
    });
  });
});
