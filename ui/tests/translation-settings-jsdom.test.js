// LOC-3 + Phase 5 — the translation engine settings moved from their own
// Settings rail tab into About -> Languages (the translate-tab remake). The
// contract tests follow the feature: mounted with the real SettingsModal and
// the real LanguagesPane; only the Tauri command layer is stubbed (same
// harness as settings-jsdom.test.js). The pane saves each change immediately
// through settingsSet (no draft/Save round trip), so persistence asserts read
// the store and the last settingsSet call.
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
const outdir = join(repoDir, ".tmp", "loc3", "translation-jsdom");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const roots = [];

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__settingsStub = g.__settingsStub ?? {
  calls: [],
  settingsSet: async (s) => s,
  translationProbe: async () => null,
  translationCacheClear: async () => 0,
};
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__settingsStub.calls.push({ name, args });
    if (name === "settingsSet") return g.__settingsStub.settingsSet(args[0]);
    if (name === "translationProbe") return g.__settingsStub.translationProbe();
    if (name === "translationCacheClear") return g.__settingsStub.translationCacheClear();
    if (name === "skillsList") return Promise.resolve(g.__settingsStub.skills ?? []);
    return Promise.resolve(name === "providersList" ? [] : null);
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
export { SettingsModal } from "./src/components/SettingsModal.tsx";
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
const tab = (label) => qa(".settings-nav button").find((el) => (el.textContent || "").trim().startsWith(label));
const click = (element) => {
  assert.ok(element, "target element exists");
  element.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
};
const selectValue = (element, value) => {
  assert.ok(element, "select exists");
  element.value = value;
  element.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
  element.dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
};
const checkboxClick = (element) => {
  assert.ok(element, "checkbox exists");
  element.checked = !element.checked;
  element.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
  element.dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
};

const baseSettings = () => ({
  theme: "dark",
  custom_theme: "",
  permission_mode: "ask_writes",
  max_iterations: 25,
  result_cap_bytes: 30720,
  command_timeout_secs: 120,
  shell: null,
  hotkey: "CmdOrCtrl+Alt+Shift+X",
  workspaces: [{ id: "w1", name: "ws", path: "C:/ws" }],
  active_workspace_id: "w1",
  providers: {
    web: [{ id: "web-1", adapter_id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" }],
    ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
    lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
    api: [{ id: "prov-1", name: "OpenAI", kind: "openai", base_url: null, models: {} }],
    api_default: null,
  },
  context: { enabled: false, confirmed: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 },
  command_allow: [],
  command_deny: [],
  update_check_opt_in: false,
});

const adapter = {
  id: "chatgpt",
  name: "ChatGPT",
  url: "https://chatgpt.com/",
  built_in: true,
  allowed_domain: "chatgpt.com",
  selectors: { input: "textarea", send_button: "button", messages: "article" },
  input: { kind: "textarea" },
  quiet_ms: 800,
  response_timeout_ms: 120000,
};

async function openTranslationSection(bundle) {
  await openSettings(bundle);
  const aboutTabButton = qa(".settings-nav button").find((el) => (el.textContent || "").trim().startsWith("About"));
  click(aboutTabButton);
  await until("about subtabs", () => assert.ok(qa(".settings-subtabs button").length > 0));
  const languagesButton = qa(".settings-subtabs button").find((el) => (el.textContent || "").trim() === "Languages");
  click(languagesButton);
  await until("languages page nav", () => assert.ok(qa(".dc-nav button").length > 0, "the Languages dc-nav renders"));
  // One screen = one job: the engine fields live behind the Translation
  // sub-section of the Languages page (same dc-nav pattern as Data Controls).
  const translationTab = qa(".dc-nav button").find((el) => (el.textContent || "").trim() === "Translation");
  assert.ok(translationTab, "the Translation sub-section tab exists");
  click(translationTab);
  await until("translation routing select", () => assert.ok(q("#translation-routing")));
}

async function openSettings(bundle) {
  bundle.setState({ settings: baseSettings(), adapters: [adapter], settingsOpen: true });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.SettingsModal, {}), root);
  await nextFrame();
  await sleep(120);
  await until("settings dialog", () => assert.ok(q(".settings-modal"), "settings open"));
  return root;
}

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
  const windowsNavigator = {
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    platform: "Win32",
    maxTouchPoints: 0,
  };
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: windowsNavigator, configurable: true, writable: true });
  const previous = {};
  for (const name of ["document", "window", "localStorage", "CustomEvent", "Event", "Node", "Element", "HTMLElement", "HTMLButtonElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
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
    for (const root of roots.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* already detached */ }
      root.remove();
    }
    await sleep(30);
    globalThis.document.body.innerHTML = "";
    if (previousNavigator) Object.defineProperty(globalThis, "navigator", previousNavigator);
    else delete globalThis.navigator;
    for (const name of Object.keys(previous)) {
      if (previous[name] === undefined) delete globalThis[name];
      else globalThis[name] = previous[name];
    }
  }
};

const resetStub = () => {
  globalThis.__settingsStub = globalThis.__settingsStub ?? { calls: [] };
  globalThis.__settingsStub.calls.length = 0;
  globalThis.__settingsStub.settingsSet = async (s) => s;
  globalThis.__settingsStub.translationProbe = async () => null;
  globalThis.__settingsStub.translationCacheClear = async () => 0;
};

test("Translation section renders the five routing modes and defaults", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openTranslationSection(bundle);

    const options = qa("#translation-routing option").map((el) => el.value);
    assert.deepEqual(
      options,
      ["local_only", "cloud_only", "local_first", "cloud_first", "manual"],
      "all five routing modes are offered",
    );
    assert.equal(q("#translation-routing").value, "local_only", "defaults to local-only");
    assert.equal(q("#translation-cloud-provider") !== null, true, "cloud provider select exists");
    assert.equal(qa("#translation-cloud-provider option").some((el) => el.value === "prov-1"), true, "configured API provider is listed");
    assert.equal(q(".translation-settings .field-warn"), null, "no consent warning on local-only");
    assert.equal(bundle.getState().settings.translation, undefined, "nothing was written back yet");
  });
});

test("Selecting cloud routing without consent warns, consent clears the warning", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openTranslationSection(bundle);

    selectValue(q("#translation-routing"), "cloud_only");
    await until("consent warning", () => assert.ok(q(".translation-settings .field-warn")));
    assert.match(q(".translation-settings .field-warn").textContent, /consent is off/);

    checkboxClick(q(".translation-settings input[type=checkbox]"));
    await until("warning cleared", () => assert.equal(q(".translation-settings .field-warn"), null));
    assert.equal(
      bundle.getState().settings.translation?.routing,
      "cloud_only",
      "the pane persists the routing change immediately through settingsSet",
    );
  });
});

test("Changes persist the translation block with normalized values", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openTranslationSection(bundle);

    // Each change persists immediately, so the test lets every change settle
    // (like a real user) before making the next one.
    selectValue(q("#translation-routing"), "cloud_only");
    await until("routing saved", () =>
      assert.equal(bundle.getState().settings.translation?.routing, "cloud_only"));
    checkboxClick(q(".translation-settings input[type=checkbox]"));
    await until("consent saved", () =>
      assert.equal(bundle.getState().settings.translation?.cloud_consent, true));
    selectValue(q("#translation-local-provider"), "ollama");
    await until("local provider saved", () =>
      assert.equal(bundle.getState().settings.translation?.local_provider, "ollama"));

    // The final call carries the fully normalized block.
    await until("save lands", () =>
      assert.equal(
        globalThis.__settingsStub.calls.filter((c) => c.name === "settingsSet" && c.args[0].translation?.local_provider === "ollama").length >= 1,
        true,
      ),
    );

    const call = globalThis.__settingsStub.calls.filter((c) => c.name === "settingsSet").at(-1);
    assert.ok(call, "settingsSet was called");
    assert.equal(call.args[0].translation.routing, "cloud_only");
    assert.equal(call.args[0].translation.cloud_consent, true);
    assert.equal(call.args[0].translation.local_provider, "ollama");
    assert.equal(call.args[0].translation.cache_max_entries, 200);
    assert.equal(bundle.getState().settings.translation.routing, "cloud_only", "store carries the saved block");
  });
});

test("Probe and cache-clear commands are wired to the backend", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    globalThis.__settingsStub.translationProbe = async () => ({
      routing: "local_only",
      consent: false,
      local: { runtime: "ollama", url: "http://localhost:11434", model: "llama3" },
      cloud: null,
    });
    globalThis.__settingsStub.translationCacheClear = async () => 3;
    await openTranslationSection(bundle);

    click(buttonByText(q(".translation-settings"), "Check provider status"));
    await until("probe rendered", () =>
      assert.match(q("#translation-probe-result").textContent, /ollama at http:\/\/localhost:11434/),
    );
    assert.match(q("#translation-probe-result").textContent, /Cloud: not configured/);

    click(buttonByText(q(".translation-settings"), "Clear translation cache"));
    // Toasts render through App; the test mounts only SettingsModal, so the
    // store's toast queue is the observable surface here.
    await until("clear toast", () =>
      assert.ok(bundle.getState().toasts.some((t) => /Removed 3 cached translations/.test(t.text || ""))),
    );
    const clearCall = globalThis.__settingsStub.calls.find((c) => c.name === "translationCacheClear");
    assert.ok(clearCall, "cache clear reached the backend");
    const probeCall = globalThis.__settingsStub.calls.find((c) => c.name === "translationProbe");
    assert.ok(probeCall, "probe reached the backend");
  });
});
