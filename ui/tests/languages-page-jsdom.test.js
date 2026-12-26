// About -> Languages page (localization Phase 1): rendered with the real
// LanguagesPane, real store and real i18n engine; only the Tauri command
// layer is stubbed. Covers the picker (search, current badge, apply),
// the installed-language table with honest completeness, the pack entry
// points (import real, create/update honestly pending), and the three AI
// response-language modes with immediate settings persistence.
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
const outdir = join(repoDir, ".tmp", "logs", "languages-page-test");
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
g.__i18nStub = g.__i18nStub ?? { calls: [], responses: {} };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__i18nStub.calls.push({ name, args });
    const respond = g.__i18nStub.responses[name];
    if (respond) return Promise.resolve(respond(...args));
    return Promise.resolve(null);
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
export { LanguagesPane } from "./src/components/LanguagesPane.tsx";
export { getState, setState } from "./src/store.ts";
export { getLocale, syncLocaleFromSettings } from "./src/i18n/index.ts";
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
    try { await cond(); return; } catch (error) { last = error; }
    await sleep(20);
  }
  throw new Error(`condition not met within ${timeoutMs}ms: ${desc}${last ? ` — ${String(last)}` : ""}`);
}

const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => [...globalThis.document.querySelectorAll(selector)];

const baseSettings = () => ({
  theme: "dark",
  custom_theme: "",
  permission_mode: "ask_writes",
  max_iterations: 25,
  result_cap_bytes: 30720,
  command_timeout_secs: 120,
  hotkey: "CmdOrCtrl+Alt+Shift+X",
  workspaces: [],
  providers: { web: [], ollama: null, lmstudio: null, api: [], api_default: null },
  command_allow: [],
  command_deny: [],
  update_check_opt_in: false,
  language: "en-US",
  ai_language: {
    response_mode: "match_message",
    preferred_response_language: "en-US",
    translate_incoming_prompts: false,
    translate_outgoing_responses: false,
    preserve_original_response: true,
    translation_display: "original",
  },
});

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
  const previous = {};
  for (const name of ["document", "window", "localStorage", "CustomEvent", "Event", "MouseEvent", "Node", "Element", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "URL", "Blob"]) {
    try { previous[name] = globalThis[name]; globalThis[name] = dom.window[name]; } catch { previous[name] = undefined; }
  }
  globalThis.window = dom.window;
  try {
    await run(dom);
  } finally {
    for (const root of roots.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* detached */ }
      root.remove();
    }
    globalThis.document.body.innerHTML = "";
    for (const name of Object.keys(previous)) {
      if (previous[name] === undefined) delete globalThis[name];
      else globalThis[name] = previous[name];
    }
    // A pending jsdom rendering tick can fire after the globals are
    // restored; keep a no-op in place so it cannot crash the process.
    if (typeof globalThis.cancelAnimationFrame !== "function") {
      globalThis.cancelAnimationFrame = () => {};
    }
  }
};

const callsOf = (name) => globalThis.__i18nStub.calls.filter((call) => call.name === name);

async function openLanguages(bundle) {
  bundle.setState({ settings: baseSettings(), tasks: [] });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.LanguagesPane, { appVersion: "2.9.0" }), root);
  await nextFrame();
  await sleep(30);
  await until("language rows render", () => assert.equal(qa(".lang-row").length, 10, "ten bundled locales listed"));
  return root;
}

test("the picker lists every bundled language with the current badge and honest completeness", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__i18nStub = { calls: [], responses: { settingsGet: () => baseSettings(), settingsSet: (next) => next } };
    await openLanguages(bundle);
    const currentRow = qa(".lang-row").find((row) => row.textContent.includes("English"));
    assert.ok(currentRow?.classList.contains("current"), "the active locale is marked current");
    assert.ok(currentRow?.textContent.includes("Fallback"), "English carries the fallback badge");
    const hindiRow = qa(".lang-row").find((row) => row.textContent.includes("हिन्दी"));
    assert.ok(hindiRow?.textContent.includes("100%"), "completeness shown per locale");
    const arabicRow = qa(".lang-row").find((row) => row.textContent.includes("العربية"));
    assert.ok(arabicRow?.textContent.includes("Right-to-left"), "RTL is surfaced on the card");
  });
});

test("search narrows the list; Apply persists the language and switches the UI", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__i18nStub = { calls: [], responses: { settingsGet: () => baseSettings(), settingsSet: (next) => next } };
    await openLanguages(bundle);

    const search = q(".lang-search");
    search.value = "hindi";
    search.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
    await until("filtered", () => assert.equal(qa(".lang-row").length, 1, "only Hindi matches"));
    assert.ok(qa(".lang-row")[0].textContent.includes("हिन्दी"));
    search.value = "";
    search.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
    await until("restored", () => assert.equal(qa(".lang-row").length, 10));

    const hindiRow = qa(".lang-row").find((row) => row.textContent.includes("हिन्दी"));
    const apply = [...hindiRow.querySelectorAll("button")][0];
    apply.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
    await until("settingsSet called", () => assert.equal(callsOf("settingsSet").length, 1));
    const saved = callsOf("settingsSet")[0].args[0];
    assert.equal(saved.language, "hi-IN", "the chosen tag is persisted");
    await until("engine switched", () => assert.equal(bundle.getLocale(), "hi-IN"));
    assert.ok(qa(".languages-settings h3")[0].textContent.includes("भाषाएँ"), "the page re-renders in the new language");
    bundle.syncLocaleFromSettings("en-US");
    await until("restored locale", () => assert.equal(bundle.getLocale(), "en-US"));
  });
});

test("the three AI response-language modes persist immediately", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__i18nStub = { calls: [], responses: { settingsGet: () => baseSettings(), settingsSet: (next) => next } };
    await openLanguages(bundle);

    // One screen = one job: the AI modes live behind their dc-nav sub-section.
    const aiTab = qa(".dc-nav button").find((el) => (el.textContent || "").trim() === "AI response language");
    assert.ok(aiTab, "the AI response language sub-section tab exists");
    aiTab.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
    await until("AI modes render", () => assert.equal(qa('input[name="ai-response-language"]').length, 3, "Match message, Application language, Preferred language"));

    const radios = qa('input[name="ai-response-language"]');
    assert.equal(radios.length, 3, "Match message, Application language, Preferred language");
    assert.equal(radios[0].checked, true, "Match my message is the default");

    radios[2].checked = true;
    radios[2].dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
    await until("preferred saved", () => {
      const saved = callsOf("settingsSet").at(-1)?.args[0];
      assert.equal(saved?.ai_language?.response_mode, "preferred");
    });
    await until("preferred selector appears", () => assert.ok(q("#lang-preferred"), "the preferred-language picker is shown"));

    const select = q("#lang-preferred");
    select.value = "ja-JP";
    select.dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
    await until("preferred language saved", () => {
      const saved = callsOf("settingsSet").at(-1)?.args[0];
      assert.equal(saved?.ai_language?.preferred_response_language, "ja-JP");
    });

    const toggles = qa(".lang-check input[type=\"checkbox\"]");
    assert.equal(toggles.length, 3, "incoming, outgoing, preserve-original");
    toggles[0].checked = true;
    toggles[0].dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
    await until("incoming translation saved", () => {
      const saved = callsOf("settingsSet").at(-1)?.args[0];
      assert.equal(saved?.ai_language?.translate_incoming_prompts, true);
    });
  });
});

test("pack entry points: import is real, create and update are honestly pending", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__i18nStub = { calls: [], responses: {} };
    await openLanguages(bundle);

    // The packs card lives behind its dc-nav sub-section.
    const packsTab = qa(".dc-nav button").find((el) => (el.textContent || "").trim() === "Language packs");
    assert.ok(packsTab, "the language packs sub-section tab exists");
    packsTab.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
    await until("packs section renders", () => assert.ok(q(".lang-table"), "the installed languages table is shown"));

    const packGroup = qa(".dc-card").find((group) => group.textContent.includes("Language packs"));
    assert.ok(packGroup, "the language-pack section exists");
    const importButton = [...packGroup.querySelectorAll("button")].find((button) => button.textContent.includes("Import .nelanguage"));
    assert.ok(importButton && !importButton.disabled, "import is available");
    assert.ok(q('input[type="file"][accept*=".nelanguage"]'), "a real file picker backs the import button");
    // Phase 2/7: create/update pending buttons are gone; the import button
    // drives the real Rust-side installer (validated, atomic, data-only).
    const pending = [...packGroup.querySelectorAll("button")].filter((button) => button.disabled);
    assert.equal(pending.length, 0, "no permanently disabled placeholder actions remain");
    assert.match(packGroup.textContent, /validated/i, "the section says packs are validated before install");

    const tableRows = qa(".lang-table tbody tr");
    assert.ok(tableRows.length >= 10, "installed languages table lists the bundled set (plus packs when present)");
    const exports = tableRows.map((row) => [...row.querySelectorAll("button")].find((button) => button.textContent.includes("Export")));
    assert.ok(exports.every((button) => button && !button.disabled), "every bundled locale can be exported");
  });
});

test("the page mirrors Data Controls with a dc-nav section tablist", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__i18nStub = { calls: [], responses: {} };
    await openLanguages(bundle);

    const tabs = qa('.dc-nav button[role="tab"]');
    assert.equal(tabs.length, 6, "application, packs, AI, translation, translate, editor");
    assert.ok(q(".lang-list"), "application language is the default section");
    assert.ok(!q("#translation-routing"), "other sections stay out of the DOM until selected");

    const engineTab = tabs.find((el) => (el.textContent || "").trim() === "Translation");
    assert.ok(engineTab, "the translation engine tab exists");
    engineTab.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
    await until("engine section swaps in", () => assert.ok(q("#translation-routing"), "the engine card is shown"));
    assert.ok(!q(".lang-list"), "the picker is unmounted while another section is open");

    const selected = qa('.dc-nav button[aria-selected="true"]');
    assert.equal(selected.length, 1, "exactly one tab is selected");
    assert.equal((selected[0].textContent || "").trim(), "Translation", "the selected tab tracks the open section");
  });
});

test("the About surface is wired to the Languages sub-page and boot syncs the locale", () => {
  const modal = readFileSync(join(uiDir, "src/components/SettingsModal.tsx"), "utf8");
  assert.match(modal, /aboutTab === "languages" \? <LanguagesPane/, "the Languages branch renders the pane");
  assert.match(modal, /setAboutTab\("languages"\)/, "the sub-tab button switches to Languages");
  assert.match(modal, /dir=\{aboutRtl\}/, "the About surface honours the locale direction");
  const app = readFileSync(join(uiDir, "src/App.tsx"), "utf8");
  assert.match(app, /syncLocaleFromSettings\(boot\.settings\.language \?\? "en-US"\)/, "boot applies the persisted language");
});
