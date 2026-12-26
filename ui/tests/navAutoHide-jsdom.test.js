// Mounted, timed regression test for the Windows auto-hide rail delay.
//
// The reported bug: whatever delay was selected in Settings, the rail always
// hid after ~3 s (only "3 seconds" ever worked). These tests pin the whole
// chain end to end with the REAL Sidebar and store: the stored delay reaches
// the scheduled hide timer verbatim, changing the setting re-arms the live
// timer, "Never" schedules nothing, and a numeric-string value (the class of
// input that used to fall back to 3000) is honored instead of silently
// collapsing to the default.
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
const outdir = join(repoDir, ".tmp", "nav-autohide");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const mountedRoots = [];

const stubPlugin = {
  name: "autohide-stubs",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__autohideStub = g.__autohideStub ?? { calls: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    g.__autohideStub.calls.push({ name: String(prop), args });
    return Promise.resolve(args[0] ?? null);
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
export { Sidebar } from "./src/components/Sidebar.tsx";
export { getState, setState } from "./src/store.ts";
export { h, render } from "preact";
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

async function withDom(run) {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  // The rail's behavior is decided from the OS. The bundled component reads
  // the NODE global navigator (Node.js/24 here), not jsdom's, so swap in a
  // Windows identity and restore it afterwards.
  const windowsNavigator = {
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    platform: "Win32",
    maxTouchPoints: 0,
  };
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: windowsNavigator, configurable: true, writable: true });

  // A controllable fake for the window timers the rail actually uses. The
  // component reads window.setTimeout at call time, so replacing it on the
  // jsdom window intercepts the live schedule.
  const clock = { now: 0, seq: 0, pending: new Map() };
  dom.window.setTimeout = (fn, ms) => {
    const id = ++clock.seq;
    clock.pending.set(id, { fn, ms: Number(ms) || 0, at: clock.now + (Number(ms) || 0) });
    return id;
  };
  dom.window.clearTimeout = (id) => { clock.pending.delete(id); };
  const advance = (ms) => {
    const target = clock.now + ms;
    for (;;) {
      const due = [...clock.pending.entries()].filter(([, t]) => t.at <= target);
      if (!due.length) break;
      due.sort((a, b) => a[1].at - b[1].at);
      const [id, timer] = due[0];
      clock.now = Math.max(clock.now, timer.at);
      clock.pending.delete(id);
      timer.fn();
    }
    clock.now = target;
  };

  const keys = ["document", "window", "Event", "KeyboardEvent", "MouseEvent", "Node", "Element", "HTMLElement", "getComputedStyle"];
  const previous = {};
  for (const key of keys) {
    previous[key] = globalThis[key];
    if (key in dom.window) globalThis[key] = dom.window[key];
  }
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  try {
    await run({ dom, clock, advance });
  } finally {
    if (previousNavigator) Object.defineProperty(globalThis, "navigator", previousNavigator);
    else delete globalThis.navigator;
    for (const root of mountedRoots.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* already detached */ }
      root.remove();
    }
    dom.window.document.body.innerHTML = "";
    await sleep(60);
    for (const key of keys) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
}

const settings = (delayMs) => ({
  theme: "dark",
  nav_pinned: false,
  nav_autohide_delay_ms: delayMs,
});

async function mountRail(bundle, delayMs) {
  bundle.setState({
    view: "chat",
    openTask: null,
    settings: settings(delayMs),
    settingsOpen: false,
    toasts: [],
  });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mountedRoots.push(root);
  bundle.render(bundle.h(bundle.Sidebar), root);
  // Passive effects flush on jsdom's rAF clock; give the mount effects a
  // generous, poll-based window instead of a fixed sleep.
  await sleep(120);
  return root;
}

const rail = () => globalThis.document.querySelector("aside.sidebar");
const isHidden = () => rail()?.classList.contains("rail-hidden") === true;
const scheduledDelays = (clock) => [...clock.pending.values()].map((t) => t.ms).sort((a, b) => a - b);

test("the rail honors a stored 10 s delay instead of the 3 s default", async () => {
  await withDom(async ({ dom, clock, advance }) => {
    const bundle = await loadBundle();
    await mountRail(bundle, 10000);

    assert.equal(rail()?.classList.contains("rail-autohide"), true, "auto-hide is active on Windows");
    // The scheduled hide timer carries the stored delay verbatim.
    assert.deepEqual(scheduledDelays(clock), [10000], "the hide timer is armed with the stored 10 s delay");

    advance(3000);
    assert.equal(isHidden(), false, "the rail must NOT hide after the old 3 s default when 10 s is stored");

    advance(7000);
    assert.equal(isHidden(), true, "the rail hides once the stored 10 s delay has elapsed");
  });
});

test("changing the delay in Settings re-arms the live timer", async () => {
  await withDom(async ({ clock, advance }) => {
    const bundle = await loadBundle();
    await mountRail(bundle, 10000);
    assert.deepEqual(scheduledDelays(clock), [10000]);

    // What the Settings picker's immediate save produces: a new settings
    // object lands in the store while the rail is revealed. Passive effects
    // flush on jsdom's rAF clock, so give the re-render a full window.
    bundle.setState({ settings: settings(2000) });
    await sleep(120);

    assert.deepEqual(scheduledDelays(clock), [2000], "the pending hide now uses the new 2 s delay");
    advance(1000);
    assert.equal(isHidden(), false, "not yet at 1 s under a 2 s delay");
    advance(1000);
    assert.equal(isHidden(), true, "hidden at 2 s");
  });
});

test("Never (0) schedules no hide timer at all", async () => {
  await withDom(async ({ clock, advance }) => {
    const bundle = await loadBundle();
    await mountRail(bundle, 0);
    assert.deepEqual(scheduledDelays(clock), [], "no hide timer exists");
    advance(60_000);
    assert.equal(isHidden(), false, "the rail stays visible forever");
  });
});

test("a numeric-string delay is honored, not silently defaulted to 3 s", async () => {
  await withDom(async ({ clock, advance }) => {
    const bundle = await loadBundle();
    // The class of value that used to hit `typeof !== "number"` and collapse
    // to the 3000 default — the suspected shape of the reported bug.
    await mountRail(bundle, "15000");
    assert.deepEqual(scheduledDelays(clock), [15000], "the string delay arms a 15 s timer");
    advance(3000);
    assert.equal(isHidden(), false, "no 3 s default hide");
    advance(12000);
    assert.equal(isHidden(), true, "hidden at 15 s");
  });
});

test("an unparseable delay still falls back to the documented 3 s default", async () => {
  await withDom(async ({ clock, advance }) => {
    const bundle = await loadBundle();
    await mountRail(bundle, "banana");
    assert.deepEqual(scheduledDelays(clock), [3000], "malformed values fall back to 3000");
    advance(3000);
    assert.equal(isHidden(), true, "and the default delay is enforced");
  });
});
