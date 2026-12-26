// BUG-0036 — frameless window cannot be moved.
//
// Root cause (verified against the pinned tauri 2.13.1 / tao 0.38.0 sources):
// on a MAXIMIZED frameless window, Tauri's drag-region script still calls
// start_dragging; tao sets its `dragging` flag BEFORE posting WM_NCLBUTTONDOWN
// and only clears it on WM_EXITSIZEMOVE — which never fires for a maximized
// window. The flag sticks true and every later drag is a silent no-op, even
// after restoring. The fix (ui/src/windowDrag.ts) guards the drag chain:
// maximized presses are taken over (Tauri's script blocked), and a real drag
// gesture restores the window and starts dragging (drag-to-restore).
//
// The tests here exercise the installed guard against a fake Tauri window and
// pin the rest of the chain (attribute, capability) against regressions.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "bug-0036", "window-drag");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;

async function loadBundle() {
  if (bundleMod) return bundleMod;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: {
      contents: `export { installWindowDragFix } from "./src/windowDrag.ts";`,
      loader: "js",
      resolveDir: uiDir,
    },
    absWorkingDir: uiDir,
    tsconfig: join(uiDir, "tsconfig.json"),
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
  const previous = {};
  for (const name of ["document", "window", "Event", "MouseEvent", "HTMLElement", "requestAnimationFrame"]) {
    try {
      previous[name] = globalThis[name];
      globalThis[name] = dom.window[name];
    } catch {
      previous[name] = undefined;
    }
  }
  globalThis.window = dom.window;
  try {
    await run(dom);
  } finally {
    for (const name of Object.keys(previous)) {
      if (previous[name] === undefined) delete globalThis[name];
      else globalThis[name] = previous[name];
    }
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeWindow({ maximized }) {
  const calls = [];
  const listeners = new Map();
  const win = {
    maximized,
    calls,
    isMaximized: async () => win.maximized,
    unmaximize: async () => {
      calls.push("unmaximize");
      win.maximized = false;
    },
    startDragging: async () => {
      calls.push("startDragging");
    },
    listen: async (event, handler) => {
      listeners.set(event, handler);
      return () => listeners.delete(event);
    },
    emitResize: () => listeners.get("tauri://resize")?.(),
  };
  return win;
}

function dragRegionElement(dom) {
  const el = dom.window.document.createElement("div");
  el.setAttribute("data-tauri-drag-region", "");
  dom.window.document.body.appendChild(el);
  return el;
}

function dispatch(dom, type, target, init = {}) {
  const event = new dom.window.MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    view: dom.window,
    button: 0,
    buttons: type === "mouseup" ? 0 : 1,
    clientX: 0,
    clientY: 0,
    ...init,
  });
  // Spy the guard's takeover signals on the dispatched instance.
  const signals = { stopped: false, prevented: false };
  const stop = event.stopImmediatePropagation.bind(event);
  event.stopImmediatePropagation = () => {
    signals.stopped = true;
    stop();
  };
  const prevent = event.preventDefault.bind(event);
  event.preventDefault = () => {
    signals.prevented = true;
    prevent();
  };
  target.dispatchEvent(event);
  return signals;
}

test("maximized: the press is taken over before Tauri's drag script can poison tao", async () => {
  await withDom(async (dom) => {
    const { installWindowDragFix } = await loadBundle();
    const win = fakeWindow({ maximized: true });
    const uninstall = installWindowDragFix({ resolveWindow: () => win });
    await sleep(20); // let the initial isMaximized cache fill

    const signals = dispatch(dom, "mousedown", dragRegionElement(dom));
    assert.equal(signals.stopped, true, "Tauri's drag script must not run (poison path)");
    assert.equal(signals.prevented, true, "the text cursor / default press is prevented");
    assert.deepEqual(win.calls, [], "nothing happens yet — a plain click must not restore");

    dispatch(dom, "mouseup", dom.window.document.body);
    assert.deepEqual(win.calls, [], "release without movement restores nothing");
    uninstall();
  });
});

test("maximized: dragging past the threshold restores the window and drags", async () => {
  await withDom(async (dom) => {
    const { installWindowDragFix } = await loadBundle();
    const win = fakeWindow({ maximized: true });
    const uninstall = installWindowDragFix({ resolveWindow: () => win });
    await sleep(20);

    dispatch(dom, "mousedown", dragRegionElement(dom));
    dispatch(dom, "mousemove", dom.window.document.body, { clientX: 3, clientY: 1 });
    assert.deepEqual(win.calls, [], "movement inside the threshold is still a click");
    dispatch(dom, "mousemove", dom.window.document.body, { clientX: 24, clientY: 9 });
    await sleep(20);
    assert.deepEqual(win.calls, ["unmaximize", "startDragging"], "drag-to-restore: unmaximize, then the OS move loop");
    assert.equal(win.maximized, false, "the window is restored");
    uninstall();
  });
});

test("not maximized: the guard is a no-op and Tauri's own script stays in charge", async () => {
  await withDom(async (dom) => {
    const { installWindowDragFix } = await loadBundle();
    const win = fakeWindow({ maximized: false });
    const uninstall = installWindowDragFix({ resolveWindow: () => win });
    await sleep(20);

    const signals = dispatch(dom, "mousedown", dragRegionElement(dom));
    assert.equal(signals.stopped, false, "Tauri's drag script must receive the event");
    assert.equal(signals.prevented, false);
    dispatch(dom, "mousemove", dom.window.document.body, { clientX: 40, clientY: 40 });
    await sleep(20);
    assert.deepEqual(win.calls, [], "the guard never double-drags");
    uninstall();
  });
});

test("maximized: presses outside a drag region are ignored (buttons keep working)", async () => {
  await withDom(async (dom) => {
    const { installWindowDragFix } = await loadBundle();
    const win = fakeWindow({ maximized: true });
    const uninstall = installWindowDragFix({ resolveWindow: () => win });
    await sleep(20);

    const button = dom.window.document.createElement("button");
    dom.window.document.body.appendChild(button);
    const signals = dispatch(dom, "mousedown", button);
    assert.equal(signals.stopped, false, "window buttons are untouched");
    dispatch(dom, "mousemove", dom.window.document.body, { clientX: 30, clientY: 30 });
    await sleep(20);
    assert.deepEqual(win.calls, []);
    uninstall();
  });
});

test("the rest of the drag chain is pinned: attribute, capability, install", () => {
  const titlebar = readFileSync(join(uiDir, "src/components/TitleBar.tsx"), "utf8");
  assert.match(titlebar, /class="titlebar-drag-region" data-tauri-drag-region/, "the title bar drag region exists");
  const modeSelection = readFileSync(join(uiDir, "src/components/ModeSelection.tsx"), "utf8");
  assert.match(modeSelection, /data-tauri-drag-region/, "the mode-selection header is draggable too");
  const capability = JSON.parse(readFileSync(join(repoDir, "src-tauri/capabilities/ui.json"), "utf8"));
  assert.deepEqual(capability.webviews, ["ui"], "the capability targets the ui webview");
  assert.ok(capability.permissions.includes("core:window:allow-start-dragging"), "start_dragging is granted");
  const app = readFileSync(join(uiDir, "src/App.tsx"), "utf8");
  assert.match(app, /useEffect\(\(\) => installWindowDragFix\(\), \[\]\)/, "the guard is installed once at boot");
});
