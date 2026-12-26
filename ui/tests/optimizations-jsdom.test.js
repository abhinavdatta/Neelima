// Settings → Optimizations (2026-12-22): the tab exists in the Settings
// navigation, its controls edit the draft through the same Save-settings flow
// as every other tab, the persisted round-trip carries the new fields, and the
// root-attribute application helper resolves the three motion levels and the
// stream-preview bounds exactly as documented.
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
const outdir = join(repoDir, ".tmp", "optimizations");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const roots = [];

globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__optStub = g.__optStub ?? { calls: [], settingsSet: async (s) => s };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__optStub.calls.push({ name, args });
    if (name === "settingsSet") return g.__optStub.settingsSet(args[0]);
    return Promise.resolve(name === "providersList" ? [] : null);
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
export { SettingsModal } from "./src/components/SettingsModal.tsx";
export { getState, setState } from "./src/store.ts";
export { applyOptimizations, normalizeMotionLevel, streamPreviewChars, STREAM_PREVIEW_DEFAULT_CHARS } from "./src/optimizations.ts";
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
    loader: { ".css": "empty" },
    plugins: [tauriStub],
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
    for (const root of roots.splice(0)) {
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
const buttonByText = (scope, label) =>
  [...(scope ?? globalThis.document).querySelectorAll("button")].find((el) => el.textContent.trim() === label);
const buttonContaining = (label) => qa("button").find((el) => el.textContent.includes(label));

const BASE_SETTINGS = () => ({
  theme: "dark",
  theme_style: "material_you",
  custom_theme: "",
  appearance: { palette: "verde", combination: "verde", custom: { dominant: "gilded", secondary: "nebula", accent: "galaxy" }, glow: "none", aurora_enabled: true },
  permission_mode: "ask_all",
  max_iterations: 25,
  result_cap_bytes: 30720,
  command_timeout_secs: 120,
  hotkey: "CmdOrCtrl+Alt+Shift+X",
  workspaces: [],
  providers: { web: [], ollama: null, lmstudio: null, api: [], api_default: null },
  command_allow: [],
  command_deny: [],
  update_check_opt_in: false,
  log_retention_days: 14,
  highlighter: false,
});

async function openOptimizations(bundle) {
  bundle.setState({ settingsOpen: true });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.SettingsModal, {}), root);
  await sleep(30);
  const tab = buttonByText(q(".settings-nav"), "Optimizations");
  assert.ok(tab, "the Optimizations tab is in the Settings navigation");
  tab.click();
  await until("panel shown", () => assert.ok(q(".optimizations-settings")));
  return root;
}

test("the Optimizations tab exists and explains its four controls", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    globalThis.__optStub = { calls: [], settingsSet: async (s) => s };
    bundle.setState({ settings: BASE_SETTINGS(), settingsOpen: true });
    await openOptimizations(bundle);

    const panel = q(".optimizations-settings")?.textContent ?? "";
    assert.match(panel, /Motion level/);
    assert.match(panel, /Reduce transparency/);
    assert.match(panel, /Streaming preview length/);
    assert.match(panel, /Aurora ambience/);
    assert.ok(qa('[aria-label="Motion level"] button').length === 3, "three motion levels");
    assert.ok(buttonContaining("Full"), "the Full motion level is offered");
    assert.ok(buttonContaining("Reduced"), "the Reduced motion level is offered");
    assert.ok(buttonContaining("Off"), "the Off motion level is offered");
    const streamInput = q('input[aria-label="Streaming preview length in characters"]');
    assert.equal(streamInput.value, "6000", "the shipped default preview length is shown");
  });
});

test("choosing Reduced motion and saving persists motion_level through settingsSet", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    globalThis.__optStub = { calls: [], settingsSet: async (s) => s };
    bundle.setState({ settings: BASE_SETTINGS(), settingsOpen: true });
    await openOptimizations(bundle);

    qa('[aria-label="Motion level"] button').find((el) => el.textContent.includes("Reduced")).click();
    const reduce = q('[role="switch"][aria-label="Reduce transparency"]');
    assert.ok(reduce, "the transparency switch exists");
    assert.equal(reduce.getAttribute("aria-checked"), "false");
    reduce.click();
    assert.equal(reduce.getAttribute("aria-checked"), "true", "the switch exposes its state");
    buttonByText(q(".settings-actions"), "Save settings").click();
    await until("saved", () => assert.ok(globalThis.__optStub.calls.some((c) => c.name === "settingsSet")));
    const saved = globalThis.__optStub.calls.filter((c) => c.name === "settingsSet").at(-1).args[0];
    assert.equal(saved.motion_level, "reduced", "the motion level rides the normal settings save");
    assert.equal(saved.reduce_transparency, true, "the transparency choice rides the normal settings save");
    assert.equal(bundle.getState().settings.motion_level, "reduced");
  });
});

test("the streaming preview length edits the draft and survives the save round-trip", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    globalThis.__optStub = { calls: [], settingsSet: async (s) => s };
    bundle.setState({ settings: BASE_SETTINGS(), settingsOpen: true });
    await openOptimizations(bundle);

    const input = q('input[aria-label="Streaming preview length in characters"]');
    input.value = "12000";
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    buttonByText(q(".settings-actions"), "Save settings").click();
    await until("saved", () => assert.ok(globalThis.__optStub.calls.some((c) => c.name === "settingsSet")));
    const saved = globalThis.__optStub.calls.filter((c) => c.name === "settingsSet").at(-1).args[0];
    assert.equal(saved.stream_preview_chars, 12000);
    // A bound violation cannot be typed past the clamp.
    input.value = "999999";
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    buttonByText(q(".settings-actions"), "Save settings").click();
    await until("saved again", () => assert.equal(
      globalThis.__optStub.calls.filter((c) => c.name === "settingsSet").at(-1).args[0].stream_preview_chars,
      50000,
    ));
  });
});

test("applyOptimizations maps the three motion levels onto the motion contract", () => {
  const { applyOptimizations, normalizeMotionLevel } = bundleMod;
  const root = { dataset: {} };
  applyOptimizations(root, { motion_level: "full", reduce_transparency: false });
  assert.equal(root.dataset.motionAmbient, undefined);
  assert.equal(root.dataset.motionReduced, undefined);
  assert.equal(root.dataset.reduceTransparency, undefined);

  applyOptimizations(root, { motion_level: "reduced", reduce_transparency: true });
  assert.equal(root.dataset.motionAmbient, "off", "reduced stops ambient motion");
  assert.equal(root.dataset.motionReduced, undefined, "reduced keeps entrances/transitions");
  assert.equal(root.dataset.reduceTransparency, "true");

  applyOptimizations(root, { motion_level: "off" });
  assert.equal(root.dataset.motionAmbient, "off");
  assert.equal(root.dataset.motionReduced, "true", "off collapses everything to near-instant");

  applyOptimizations(root, { motion_level: undefined });
  assert.equal(root.dataset.motionAmbient, undefined, "a missing stored level loads as the default");
  applyOptimizations(root, { motion_level: "bogus" });
  assert.equal(root.dataset.motionAmbient, undefined, "an unknown stored level never turns motion off");
  assert.equal(normalizeMotionLevel("bogus"), "full");
  assert.equal(normalizeMotionLevel(null), "full");
});

test("streamPreviewChars clamps to the documented bounds", () => {
  const { streamPreviewChars, STREAM_PREVIEW_DEFAULT_CHARS } = bundleMod;
  assert.equal(streamPreviewChars(undefined), STREAM_PREVIEW_DEFAULT_CHARS);
  assert.equal(streamPreviewChars(null), STREAM_PREVIEW_DEFAULT_CHARS);
  assert.equal(streamPreviewChars(0), 1000);
  assert.equal(streamPreviewChars(-5), 1000);
  assert.equal(streamPreviewChars(999999), 50000);
  assert.equal(streamPreviewChars(8000), 8000);
});
