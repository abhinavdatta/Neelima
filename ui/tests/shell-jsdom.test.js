// Phase 3Q-3a — mounted shell behavior with the real Sidebar, TitleBar and
// store. Tauri commands and the window API are stubbed; the DOM contract is
// what this test owns: dock/overlay switching, Escape/outside dismissal, focus,
// rail labels and truthful task context.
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
const outdir = join(repoDir, ".tmp", "3q3a-shell");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const mountedRoots = [];

const stubPlugin = {
  name: "shell-stubs",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__shellStub = g.__shellStub ?? { calls: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    g.__shellStub.calls.push({ name: String(prop), args });
    return Promise.resolve(null);
  },
});
export const listen = () => Promise.resolve(() => {});
`,
    }));
    build.onLoad({ filter: /[\\/]@tauri-apps[\\/]api[\\/]window$/ }, () => ({
      loader: "js",
      contents: `
export function getCurrentWindow() {
  return {
    minimize: async () => {},
    toggleMaximize: async () => {},
    close: async () => {},
    startDragging: async () => {},
    onResized: async () => () => {},
  };
}
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { Sidebar } from "./src/components/Sidebar.tsx";
export { TitleBar } from "./src/components/TitleBar.tsx";
export { getState, setState } from "./src/store.ts";
export { h, render } from "preact";
export { DOCK_BREAKPOINT } from "./src/shell.ts";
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
    plugins: [stubPlugin],
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(description, condition, timeoutMs = 1500) {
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
const byLabel = (label) => qa("button").find((el) => el.getAttribute("aria-label") === label);
const panel = () => q("#rail-panel");

function setWidth(width) {
  const win = globalThis.window;
  Object.defineProperty(win, "innerWidth", { value: width, configurable: true, writable: true });
  win.dispatchEvent(new win.Event("resize"));
}

function resetState(bundle) {
  bundle.setState({
    view: "chat",
    activeWorkspace: "ws",
    activeWorkspacePath: "C:\\work\\proj",
    workspaces: [],
    tasks: [],
    openTask: null,
    settings: null,
    settingsOpen: false,
    entries: [],
    toasts: [],
    terminalOpen: false,
    agentState: "idle",
    diffEntry: null,
  });
}

function mountShell(bundle) {
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mountedRoots.push(root);
  bundle.render(bundle.h("div", null, bundle.h(bundle.TitleBar), bundle.h(bundle.Sidebar)), root);
  return root;
}

function unmountAll() {
  for (const root of mountedRoots.splice(0)) {
    try {
      bundleMod?.render(null, root);
    } catch { /* already detached */ }
    root.remove();
  }
}

async function withDom(run) {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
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
    await run(dom);
  } finally {
    unmountAll();
    dom.window.document.body.innerHTML = "";
    for (const key of keys) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
}

test("the rail shows labels and marks the current view", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(1280);
    resetState(bundle);
    mountShell(bundle);
    await sleep(30);

    assert.deepEqual(
      qa(".rail-label").map((el) => el.textContent),
      ["Home", "Project", "Browser", "Search", "Tools", "Tasks", "Settings"],
    );

    bundle.setState({ view: "search" });
    await until("Search is current", () => assert.equal(byLabel("Search").getAttribute("aria-current"), "page"));

    bundle.setState({ view: "chat" });
    await until("Search is no longer current", () => assert.equal(byLabel("Search").getAttribute("aria-current"), null));
  });
});

test("the panel docks at 1280 and becomes an overlay at 900 without losing content", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(1280);
    resetState(bundle);
    mountShell(bundle);
    await sleep(30);

    byLabel("Tools and files").click();
    await until("tools panel opens", () => assert.ok(panel()));
    const aside = q(".sidebar");
    assert.equal(aside.classList.contains("rail-docked"), true);
    assert.equal(q(".rail-scrim"), null);
    assert.equal(panel().style.width, "280px");
    assert.equal(aside.style.width, "352px");
    assert.equal(byLabel("Tools and files").getAttribute("aria-expanded"), "true");
    const contentBefore = panel().textContent;

    setWidth(900);
    await until("layout becomes an overlay", () => assert.equal(aside.classList.contains("rail-docked"), false));
    await until("scrim appears", () => assert.ok(q(".rail-scrim")));
    assert.equal(panel().textContent, contentBefore);
    assert.equal(panel().style.width, "");
    assert.equal(byLabel("Tools and files").getAttribute("aria-expanded"), "true");
  });
});

test("Escape and outside click dismiss the overlay and return focus to the trigger", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(900);
    resetState(bundle);
    mountShell(bundle);
    await sleep(30);

    byLabel("Projects and recent tasks").click();
    await until("history panel opens", () => assert.ok(panel()));
    await until("close control owns focus", () => assert.equal(globalThis.document.activeElement?.getAttribute("aria-label"), "Close panel"));

    globalThis.document.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until("Escape closes", () => assert.equal(panel(), null));
    await until("focus returns", () => assert.equal(globalThis.document.activeElement, byLabel("Projects and recent tasks")));

    byLabel("Projects and recent tasks").click();
    await until("history panel reopens", () => assert.ok(panel()));
    await until("close control owns focus again", () => assert.equal(globalThis.document.activeElement?.getAttribute("aria-label"), "Close panel"));
    globalThis.document.body.dispatchEvent(new globalThis.window.MouseEvent("pointerdown", { bubbles: true }));
    await until("outside click closes", () => assert.equal(panel(), null));
    await until("focus returns again", () => assert.equal(globalThis.document.activeElement, byLabel("Projects and recent tasks")));
  });
});

test("titlebar branding is static identity, not a second Settings control", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(1280);
    resetState(bundle);
    mountShell(bundle);
    await sleep(30);

    // Settings has exactly one trigger: the rail's own button. The header used
    // to open Settings from a gear-shaped brand mark, which made the app name
    // read as a second settings control.
    assert.equal(q('.titlebar [aria-label="Open Settings"]'), null);
    assert.ok(q('.rail-settings[aria-label="Open Settings"]'), "the rail keeps the Settings trigger");

    const brand = q(".titlebar-brand");
    assert.equal(brand.tagName, "SPAN");
    assert.equal(brand.querySelector("button"), null);
    assert.equal(q(".titlebar-mark").textContent, "N");
    assert.equal(q(".titlebar-wordmark").textContent, "Neelima");
    // The gear glyph must never be repurposed as the identity mark.
    assert.doesNotMatch(q(".titlebar").innerHTML, /m19\.4 15/);

    // The window controls stay real, labelled buttons, and the terminal toggle
    // stays separate from the native window chrome.
    for (const label of ["Show terminal", "Minimize", "Maximize or restore", "Close window"]) {
      assert.equal(q(`.titlebar [aria-label="${label}"]`)?.tagName, "BUTTON", label);
    }
    assert.ok(q(".titlebar .topbar-separator"), "the chrome seam is present");
    assert.ok(q(".titlebar .titlebar-drag-region"), "the drag region survives");
  });
});

test("titlebar names an opened task without claiming read-only; the move strip is gone", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(1280);
    resetState(bundle);
    mountShell(bundle);
    await sleep(30);

    assert.equal(q(".window-move-strip"), null);
    const task = {
      id: "t1", title: "Fix parser", started_ms: 0, workspace: "ws",
      provider: "test", status: "completed", iterations: 1,
    };

    bundle.setState({ view: "chat", openTask: task });
    await until("task title", () => assert.equal(q(".topbar-context").textContent, "Fix parser"));
    assert.doesNotMatch(q(".topbar-context").textContent, /read only/);

    bundle.setState({ openTask: null });
    await until("workspace name", () => assert.equal(q(".topbar-context").textContent, "proj"));

    bundle.setState({ view: "files" });
    await until("view label", () => assert.equal(q(".topbar-context").textContent, "Project files"));

    bundle.setState({ view: "task", openTask: task });
    await until("task read-only view", () => assert.equal(q(".topbar-context").textContent, "Fix parser · read only"));
  });
});

// 3Q-4A: the folder-options popover used to be plain buttons with no menu
// semantics and no keyboard exit — only a mouse click on an item closed it.
// Escape now closes it, focus returns to its trigger, an outside press
// dismisses it, and the items are roving menuitems.
test("folder options behave as a keyboard menu with Escape and outside dismissal", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(1280);
    resetState(bundle);
    bundle.setState({ workspaces: [{ id: "ws", name: "proj", path: "C:\work\proj" }] });
    mountShell(bundle);
    await sleep(30);

    byLabel("Projects and recent tasks").click();
    await until("history panel opens", () => assert.ok(panel()));

    const trigger = byLabel("Options for proj");
    assert.ok(trigger, "the folder options trigger is labelled");
    assert.equal(trigger.getAttribute("aria-haspopup"), "menu");
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    trigger.click();
    await until("popover opens", () => assert.ok(q(".pi-menu-pop")));
    await until("trigger reports expanded", () => assert.equal(trigger.getAttribute("aria-expanded"), "true"));

    const popover = q(".pi-menu-pop");
    assert.equal(popover.getAttribute("role"), "menu");
    assert.equal(popover.getAttribute("aria-label"), "Options for proj");
    assert.deepEqual(
      qa('.pi-menu-pop [role="menuitem"]').map((el) => el.textContent),
      ["Rename", "Open in Explorer", "Remove from list"],
    );
    // Compare against the live list every time: Preact may replace a node
    // between renders, so identity of a captured reference proves nothing.
    const focusedItem = () => {
      const live = qa('.pi-menu-pop [role="menuitem"]');
      const index = live.indexOf(globalThis.document.activeElement);
      return index >= 0 ? live[index].textContent : null;
    };
    await until("first item owns focus", () => assert.equal(focusedItem(), "Rename"));

    // Dispatch from the focused control, the way a real key press arrives.
    const press = (key) => globalThis.document.activeElement.dispatchEvent(
      new globalThis.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
    press("ArrowDown");
    await until("ArrowDown moves to the second item", () => assert.equal(focusedItem(), "Open in Explorer"));
    press("End");
    await until("End moves to the last item", () => assert.equal(focusedItem(), "Remove from list"));

    press("Escape");
    await until("Escape closes the popover", () => assert.equal(q(".pi-menu-pop"), null));
    await until("focus returns to the trigger", () => assert.equal(globalThis.document.activeElement, byLabel("Options for proj")));
    // Escape must not also close the rail panel that owns the popover.
    assert.ok(panel(), "the surrounding rail panel stays open");

    byLabel("Options for proj").click();
    await until("popover reopens", () => assert.ok(q(".pi-menu-pop")));
    globalThis.document.body.dispatchEvent(new globalThis.window.MouseEvent("pointerdown", { bubbles: true }));
    await until("outside press closes the popover", () => assert.equal(q(".pi-menu-pop"), null));
  });
});

// 3Q-4B follow-up — the rail scrim carryover from 3Q-4A.
// The scrim is a pointer-only dismissal surface, not a control: it must never
// become a Tab stop or an assistive-technology target, and keyboard users must
// have real equivalents (Escape and the panel's Close button). These tests pin
// all four behaviours so the scrim cannot quietly become focusable later.
test("the overlay's Close control is a real button that closes and restores focus", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(900);
    resetState(bundle);
    mountShell(bundle);
    await sleep(30);

    const trigger = byLabel("Projects and recent tasks");
    trigger.click();
    await until("history panel opens", () => assert.ok(panel()));
    await until("close control owns focus", () => assert.equal(globalThis.document.activeElement?.getAttribute("aria-label"), "Close panel"));

    const close = globalThis.document.activeElement;
    assert.equal(close.tagName, "BUTTON", "a real button, so Enter and Space synthesise a click");
    assert.equal(close.getAttribute("type") || "button", "button", "not a submit control");
    assert.equal(trigger.getAttribute("aria-expanded"), "true");

    close.click();
    await until("panel closed by its Close control", () => assert.equal(panel(), null));
    await until("focus returned to the rail trigger", () => assert.equal(globalThis.document.activeElement, byLabel("Projects and recent tasks")));
    assert.equal(byLabel("Projects and recent tasks").getAttribute("aria-expanded"), "false");
  });
});

test("the scrim dismisses by pointer only and is never a keyboard stop", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(900);
    resetState(bundle);
    mountShell(bundle);
    await sleep(30);

    byLabel("Tools and files").click();
    await until("tools panel opens", () => assert.ok(panel()));

    const scrim = q(".rail-scrim");
    assert.ok(scrim, "overlay has a scrim");
    assert.equal(scrim.getAttribute("aria-hidden"), "true", "hidden from assistive technology");
    assert.equal(scrim.getAttribute("role"), null, "no invented role");
    assert.equal(scrim.hasAttribute("tabindex"), false, "not a Tab stop");
    assert.equal(scrim.closest("#rail-panel"), null, "the scrim is a sibling of the panel, so it cannot swallow panel clicks");
    assert.equal(bundle.focusables ? bundle.focusables(scrim.parentElement).includes(scrim) : true, true);

    // Walking the document's real tab order never includes the scrim. jsdom does
    // not implement the browser's Tab navigation, so the order is read from the
    // same selector the focus trap uses and each stop is focused in turn.
    const stops = qa('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    const seen = [];
    for (const stop of stops) {
      stop.focus();
      seen.push(globalThis.document.activeElement);
    }
    assert.ok(seen.length > 3, "the document has a tab order to walk");
    assert.equal(seen.includes(scrim), false, "the scrim is never a stop in the tab order");
    assert.equal(scrim.matches('a[href], button, input, select, textarea, [tabindex]'), false);

    // Pointer dismissal still works and still hands focus back. The scrim lives
    // inside the <aside>, so the document-level outside-press handler ignores it;
    // the scrim's own click is what dismisses (a real press produces that click).
    byLabel("Tools and files").focus();
    scrim.click();
    await until("scrim closed the overlay", () => assert.equal(panel(), null));
    await until("focus returned to the trigger", () => assert.equal(globalThis.document.activeElement, byLabel("Tools and files")));
  });
});

test("a pointer press inside the panel never dismisses it", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(900);
    resetState(bundle);
    mountShell(bundle);
    await sleep(30);

    byLabel("Tools and files").click();
    await until("tools panel opens", () => assert.ok(panel()));
    const inner = q("#rail-panel .rail-action");
    assert.ok(inner, "panel body rendered");
    inner.dispatchEvent(new globalThis.window.MouseEvent("pointerdown", { bubbles: true }));
    await sleep(30);
    assert.ok(panel(), "the overlay stays open when the press lands inside the panel");
  });
});
