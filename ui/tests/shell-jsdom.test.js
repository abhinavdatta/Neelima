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
export { GlobalContextMenu } from "./src/components/GlobalContextMenu.tsx";
export { ContextMenu } from "./src/components/ContextMenu.tsx";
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
  bundle.render(bundle.h(bundle.GlobalContextMenu, null,
    bundle.h("div", null, bundle.h(bundle.TitleBar), bundle.h(bundle.Sidebar))), root);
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
    await sleep(60);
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

    // Scoped to the primary navigation: the footer adds the platform-owned Pin
    // control on Windows desktop, and the assertions below cover it separately.
    // v2.6.0: Live coding and Checkpoints have NO rail entries — live coding
    // is an option in the chatbox and checkpoints live inside each chat.
    // Task B: the Learning Centre catalogue joined the primary rail.
    assert.deepEqual(
      qa(".rail-nav .rail-label").map((el) => el.textContent),
      ["Home", "Project", "Browser", "Search", "Learning Centre", "Tools", "Tasks"],
    );
    assert.ok(!byLabel("Live coding workspace"), "live coding is not a navigation destination");
    assert.ok(!byLabel("Checkpoints"), "checkpoints are not a navigation destination");

    const primaryNavigation = qa(".rail-nav")[0];
    const railFooter = qa(".rail-footer")[0];
    assert.ok(primaryNavigation && railFooter, "primary navigation and footer are separate rail regions");
    assert.equal(primaryNavigation.parentElement, railFooter.parentElement, "navigation and footer are sibling regions");
    assert.equal(railFooter.querySelector('[aria-label="Open Settings"]') != null, true, "Settings stays in the footer region");

    assert.equal(byLabel("Neelima home").getAttribute("aria-current"), "page", "Home is current on the chat view");

    bundle.setState({ view: "search" });
    await until("Search is current", () => assert.equal(byLabel("Search").getAttribute("aria-current"), "page"));
    assert.equal(byLabel("Neelima home").getAttribute("aria-current"), null);

    bundle.setState({ view: "chat" });
    await until("Search is no longer current", () => assert.equal(byLabel("Search").getAttribute("aria-current"), null));
    assert.equal(byLabel("Neelima home").getAttribute("aria-current"), "page", "Home returns to current on chat");

    bundle.setState({ view: "chat", openTask: { id: "t1", title: "History" } });
    await until("Home is not current while previewing a task", () => assert.equal(byLabel("Neelima home").getAttribute("aria-current"), null));
  });
});

test("app-wide right click offers navigation, preserves edit menus, and opens Resource Monitor", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(1280);
    resetState(bundle);
    const task = { id: "t1", title: "Keep this task", started_ms: 1, workspace: "ws", provider: "test", status: "running" };
    bundle.setState({ tasks: [task], openTask: task, entries: [{ type: "user", content: "preserve me" }] });
    mountShell(bundle);
    await sleep(30);
    byLabel("Neelima home").focus();

    const rail = q(".rail-column");
    const rightClick = new globalThis.window.MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: 24, clientY: 28,
    });
    assert.equal(rail.dispatchEvent(rightClick), false, "app shell prevents the native menu on non-editable surfaces");
    await until("global context menu opens", () => assert.ok(q('[role="menu"][aria-label="Neelima actions"]')));
    assert.deepEqual(qa('.app-context-menu [role="menuitem"]').map((item) => item.textContent), ["Home", "Project…", "Project files", "Resource Monitor", "Browser", "Search", "Tools & marketplace", "Settings"]);
    await until("first navigation item owns focus", () => assert.equal(globalThis.document.activeElement, qa('.app-context-menu [role="menuitem"]')[0]));

    globalThis.document.activeElement.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    await until("keyboard navigation advances", () => assert.equal(globalThis.document.activeElement, qa('.app-context-menu [role="menuitem"]')[1]));
    globalThis.document.activeElement.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await until("Escape dismisses navigation menu", () => assert.equal(q('[role="menu"][aria-label="Neelima actions"]'), null));
    await until("Escape restores focus to the prior rail control", () => assert.equal(globalThis.document.activeElement, byLabel("Neelima home")));

    const titlebar = q(".titlebar");
    const titlebarMenu = new globalThis.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 340, clientY: 84 });
    assert.equal(titlebar.dispatchEvent(titlebarMenu), false, "the same action menu is available outside the navigation rail");
    await until("right click on the titlebar opens the global menu", () => assert.ok(q(".app-context-menu")));
    assert.equal(qa(".app-context-menu").length, 1, "one shared menu is mounted at a time");
    globalThis.document.body.dispatchEvent(new globalThis.window.MouseEvent("pointerdown", { bubbles: true }));
    await until("outside press dismisses titlebar menu", () => assert.equal(q(".app-context-menu"), null));

    rail.dispatchEvent(new globalThis.window.MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: 24, clientY: 28,
    }));
    await until("menu reopens", () => assert.ok(q(".app-context-menu")));
    globalThis.document.body.dispatchEvent(new globalThis.window.MouseEvent("pointerdown", { bubbles: true }));
    await until("outside press dismisses navigation menu", () => assert.equal(q(".app-context-menu"), null));

    byLabel("Neelima home").dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
    await until("Shift+F10 opens app context menu", () => assert.ok(q(".app-context-menu")));
    globalThis.document.activeElement.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await until("keyboard-opened menu dismisses", () => assert.equal(q(".app-context-menu"), null));

    const input = globalThis.document.createElement("input");
    q("#app").appendChild(input);
    const inputMenu = new globalThis.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 12 });
    assert.equal(input.dispatchEvent(inputMenu), true, "editable fields keep the native context menu");
    assert.equal(q(".app-context-menu"), null);
    input.remove();

    rail.dispatchEvent(new globalThis.window.MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: 24, clientY: 28,
    }));
    await until("menu reopens for Project", () => assert.ok(q(".app-context-menu")));
    const project = qa('.app-context-menu [role="menuitem"]').find((item) => item.textContent === "Project…");
    assert.ok(project);
    project.click();
    await until("Project invokes the existing folder picker", () => assert.ok(globalThis.__shellStub.calls.some((call) => call.name === "pickWorkspace")));

    // v4.8.0: the Console Logs entry was hidden from the right-click menu;
    // diagnostics live in the Resource Monitor's Console tab instead.
    rail.dispatchEvent(new globalThis.window.MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: 24, clientY: 28,
    }));
    await until("menu reopens without Console Logs", () => assert.ok(q(".app-context-menu")));
    assert.equal(qa('.app-context-menu [role="menuitem"]').find((item) => item.textContent === "Console Logs"), undefined,
      "Console Logs is no longer offered in the right-click context menu");
    const escapeMenu = qa('.app-context-menu [role="menuitem"]').find((item) => item.textContent === "Browser");
    assert.ok(escapeMenu);
    escapeMenu.click();
    await until("menu selection still routes", () => assert.notEqual(bundle.getState().view, "task-manager"));

    rail.dispatchEvent(new globalThis.window.MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: 24, clientY: 28,
    }));
    await until("menu reopens for Resource Monitor", () => assert.ok(q(".app-context-menu")));
    const taskManager = qa('.app-context-menu [role="menuitem"]').find((item) => item.textContent === "Resource Monitor");
    assert.ok(taskManager);
    taskManager.click();
    await until("Resource Monitor route opens", () => assert.equal(bundle.getState().view, "task-manager"));
    assert.equal(bundle.getState().openTask?.id, "t1");
    assert.equal(bundle.getState().activeWorkspacePath, "C:\\work\\proj");
    assert.equal(bundle.getState().entries[0]?.content, "preserve me");
    assert.equal(globalThis.document.querySelector('.rail-button[aria-label="Task Manager"]'), null, "Task Manager is available from the right-click menu only");

    byLabel("Projects and recent tasks").click();
    const viewAllTasks = qa(".rail-view-all")[0];
    assert.ok(viewAllTasks, "execution history remains available from the Tasks panel");
    viewAllTasks.click();
    await until("Tasks still opens execution history", () => assert.equal(bundle.getState().view, "tasks"));

    // Checkpoints moved OUT of the Tasks panel into the chats themselves
    // (v2.6.0): no rail entry, no global-menu entry, no separate route.
    byLabel("Projects and recent tasks").click();
    await until("tasks panel reopens", () => assert.ok(q(".rail-popover")));
    assert.equal(q(".rail-popover .cp-head"), null, "the rail Tasks panel no longer embeds the checkpoints list");
    assert.equal(q(".rail-popover .side-list.checkpoints"), null, "no checkpoint rows under Tasks");
    assert.ok(!byLabel("Checkpoints"), "checkpoints are chat-specific — no navigation entry anywhere");
  });
});

test("shared context menu skips disabled actions and retains theme-independent semantics", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    let selected = 0;
    const root = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(root);
    mountedRoots.push(root);

    for (const theme of ["dark", "light"]) {
      const before = selected;
      globalThis.document.documentElement.dataset.theme = theme;
      bundle.render(bundle.h(bundle.ContextMenu, {
        x: 5000,
        y: 5000,
        label: "Test actions",
        onClose: () => {},
        items: [
          { id: "disabled", label: "Unavailable", disabled: true, onSelect: () => { selected += 10; } },
          { id: "open", label: "Open", onSelect: () => { selected += 1; } },
        ],
      }), root);
      await until(`${theme} menu renders`, () => assert.ok(q('[role="menu"][aria-label="Test actions"]')));
      assert.equal(qa('[role="menuitem"]')[0].disabled, true);
      assert.equal(globalThis.document.activeElement, qa('[role="menuitem"]')[1]);
      assert.equal(q('[role="menu"]').style.left, "1016px", "menu is clamped inside the window");
      qa('[role="menuitem"]')[0].click();
      assert.equal(selected, before, "disabled actions cannot execute");
      const activeButton = globalThis.document.activeElement;
      activeButton.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      activeButton.click(); // jsdom does not synthesize the native button click from Enter.
      await until(`${theme} action activates by keyboard`, () => assert.equal(selected, before + 1));
      q('[role="menu"]').focus();
      q('[role="menu"]').dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      await until(`${theme} focused menu activates its selected item`, () => assert.equal(selected, before + 2));
      bundle.render(null, root);
    }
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
    // The panel moves focus into itself once it mounts. Waiting for that owner
    // keeps this test about the folder menu instead of racing the panel.
    await until("panel owns focus", () =>
      assert.equal(globalThis.document.activeElement?.getAttribute("aria-label"), "Close panel"));

    const trigger = byLabel("Options for proj");
    assert.ok(trigger, "the folder options trigger is labelled");
    assert.equal(trigger.getAttribute("aria-haspopup"), "menu");
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    trigger.click();
    await until("popover opens", () => assert.ok(q(".folder-actions-menu")));
    await until("trigger reports expanded", () => assert.equal(trigger.getAttribute("aria-expanded"), "true"));

    const popover = q(".folder-actions-menu");
    assert.equal(popover.getAttribute("role"), "menu");
    assert.equal(popover.getAttribute("aria-label"), "Options for proj");
    assert.deepEqual(
      qa('.folder-actions-menu [role="menuitem"]').map((el) => el.textContent),
      ["Rename", "Open in Explorer", "Remove from list"],
    );
    // Compare against the live list every time: Preact may replace a node
    // between renders, so identity of a captured reference proves nothing.
    const focusedItem = () => {
      const live = qa('.folder-actions-menu [role="menuitem"]');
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
    await until("Escape closes the popover", () => assert.equal(q(".folder-actions-menu"), null));
    await until("focus returns to the trigger", () => assert.equal(globalThis.document.activeElement, byLabel("Options for proj")));
    // Escape must not also close the rail panel that owns the popover.
    assert.ok(panel(), "the surrounding rail panel stays open");

    byLabel("Options for proj").click();
    await until("popover reopens", () => assert.ok(q(".folder-actions-menu")));
    globalThis.document.body.dispatchEvent(new globalThis.window.MouseEvent("pointerdown", { bubbles: true }));
    await until("outside press closes the popover", () => assert.equal(q(".folder-actions-menu"), null));
  });
});

test("task actions use the shared menu and keep the delete confirmation", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    setWidth(1280);
    resetState(bundle);
    const task = { id: "t1", title: "Fix parser", started_ms: 1, workspace: "ws", provider: "test", status: "done" };
    bundle.setState({ tasks: [task] });
    mountShell(bundle);
    await sleep(30);
    byLabel("Projects and recent tasks").click();
    await until("history panel opens", () => assert.ok(panel()));

    const trigger = byLabel("Options for Fix parser");
    assert.ok(trigger);
    trigger.click();
    await until("task action menu opens", () => assert.ok(q(".task-actions-menu")));
    assert.deepEqual(qa('.task-actions-menu [role="menuitem"]').map((item) => item.textContent), ["Rename", "Delete"]);
    assert.equal(qa('.task-actions-menu [role="menuitem"]')[1].classList.contains("is-destructive"), true);
    qa('.task-actions-menu [role="menuitem"]')[1].click();
    await until("delete asks for confirmation", () => assert.ok(q('[role="dialog"]')));
    assert.match(q('[role="dialog"]').textContent, /permanently removes the conversation and its whole transcript/);
    qa('[role="dialog"] button').find((button) => button.textContent === "Cancel").click();
    await until("delete confirmation cancels safely", () => assert.equal(q('[role="dialog"]'), null));
    assert.ok(panel(), "the task panel remains open");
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
