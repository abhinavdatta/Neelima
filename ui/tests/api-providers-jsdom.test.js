// API providers settings pane — mounted with the real component and store;
// only the Tauri command layer is stubbed. These assertions cover the contract
// the security model depends on: the key goes to `apiProviderSave` once, is
// never rendered back, and the list/status updates come from redacted data.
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
const outdir = join(repoDir, ".tmp", "api-providers-test");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const roots = [];

const catalog = [
  { slug: "openai", name: "OpenAI API", kind: "openai", base_url: "https://api.openai.com/v1", key_hint: "OpenAI API key" },
  { slug: "anthropic", name: "Anthropic API", kind: "anthropic", base_url: "https://api.anthropic.com/v1", key_hint: "Anthropic API key" },
  { slug: "google", name: "Google Gemini API", kind: "google", base_url: "https://generativelanguage.googleapis.com/v1beta", key_hint: "Google API key" },
  { slug: "deepseek", name: "DeepSeek API", kind: "deepseek", base_url: "https://api.deepseek.com/v1", key_hint: "DeepSeek API key" },
  { slug: "nvidia", name: "NVIDIA API", kind: "nvidia", base_url: "https://integrate.api.nvidia.com/v1", key_hint: "NVIDIA API key" },
  { slug: "openrouter", name: "OpenRouter", kind: "openrouter", base_url: "https://openrouter.ai/api/v1", key_hint: "OpenRouter API key" },
  { slug: "custom", name: "Custom OpenAI-compatible", kind: "custom", base_url: "", key_hint: "API key" },
];

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__apiStub = g.__apiStub ?? { calls: [], list: null };
const list = () => g.__apiStub.list;
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__apiStub.calls.push({ name, args });
    if (name === "apiProvidersList") return Promise.resolve(list());
    if (name === "apiProviderSave") {
      const [config, apiKey] = args;
      const provider = {
        ...config,
        id: config.id || "a0123456789ab",
        base_url: config.base_url || "https://api.openai.com/v1",
        has_key: !!apiKey || !!list().providers.find((p) => p.id === config.id)?.has_key,
      };
      g.__apiStub.list = {
        ...list(),
        providers: [...list().providers.filter((p) => p.id !== provider.id), provider],
      };
      return Promise.resolve({ provider, key_set: !!apiKey, key_cleared: false });
    }
    if (name === "apiProviderValidate") {
      return Promise.resolve({
        status: "connected",
        message: "Connected — 2 model(s) available.",
        models: ["gpt-4o", "gpt-4o-mini"],
        http_status: 200,
      });
    }
    if (name === "apiProviderModels") return Promise.resolve(["gpt-4o", "gpt-4o-mini"]);
    if (name === "apiProviderSetDefault") {
      g.__apiStub.list = { ...list(), default: args[0] };
      return Promise.resolve({ default: args[0] });
    }
    if (name === "apiProviderRemove") {
      g.__apiStub.list = {
        ...list(),
        providers: list().providers.filter((p) => p.id !== args[0]),
        default: list().default === args[0] ? null : list().default,
      };
      return Promise.resolve({ removed: args[0], key_removed: true });
    }
    if (name === "settingsGet") return Promise.resolve({ providers: { api: list().providers }, providersList: [] });
    if (name === "providersList") return Promise.resolve({ api: list().providers, api_default: list().default });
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
export { ApiProvidersPane } from "./src/components/ApiProvidersPane.tsx";
export { modelTags } from "./src/modelCapabilities.ts";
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
  [...root.querySelectorAll("button")].find((el) => (el.textContent || "").trim().includes(label));
const click = (element) => {
  assert.ok(element, "target element exists");
  element.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
};
const type = (element, value) => {
  assert.ok(element, "input exists");
  element.value = value;
  element.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
};

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const name of ["document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement", "HTMLButtonElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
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
    for (const name of Object.keys(previous)) {
      if (previous[name] === undefined) delete globalThis[name];
      else globalThis[name] = previous[name];
    }
  }
};

async function mount(bundle, providers, options = {}) {
  globalThis.__apiStub = globalThis.__apiStub ?? { calls: [], list: null };
  globalThis.__apiStub.calls.length = 0;
  globalThis.__apiStub.list = {
    providers,
    catalog,
    default: options.default ?? null,
    storage_error: options.storageError ?? null,
  };
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.ApiProvidersPane, { disabled: !!options.disabled }), root);
  await nextFrame();
  await sleep(40);
  return root;
}

test("renders redacted provider state and validates without exposing a key", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    const root = await mount(bundle, [
      {
        id: "a0123456789ab",
        kind: "openai",
        name: "OpenAI work",
        base_url: "https://api.openai.com/v1",
        model: "gpt-4o",
        has_key: true,
      },
    ], { default: "a0123456789ab" });

    await until("provider row", () => assert.match(root.textContent, /OpenAI work/));
    assert.match(root.textContent, /Fixed by this provider/, "a catalog endpoint is not user-editable");
    assert.equal(q('input[aria-label="OpenAI work endpoint"]'), null);
    assert.match(root.textContent, /Saved \(encrypted\)/);
    assert.match(root.textContent, /Default/);
    assert.doesNotMatch(root.textContent, /sk-/, "no key material is rendered");

    click(buttonByText(root, "Test connection"));
    await until("validation status", () => assert.match(root.textContent, /Connected — 2 model\(s\) available\./));
    const validate = globalThis.__apiStub.calls.find((c) => c.name === "apiProviderValidate");
    assert.deepEqual(validate.args, ["a0123456789ab"]);

    // Rotating a bad key must not require deleting the provider, and the new
    // key must leave the DOM as soon as it is submitted.
    click(buttonByText(root, "Replace key"));
    await until("key editor", () => assert.ok(q('input[aria-label="OpenAI work new API key"]')));
    type(q('input[aria-label="OpenAI work new API key"]'), "sk-replacement-999999");
    click(buttonByText(root, "Save key"));
    await until("rotated key", () => {
      const saves = globalThis.__apiStub.calls.filter((c) => c.name === "apiProviderSave");
      assert.equal(saves.length, 1);
      assert.equal(saves[0].args[1], "sk-replacement-999999");
      assert.equal(saves[0].args[0].id, "a0123456789ab");
    });
    assert.doesNotMatch(root.textContent, /sk-replacement-999999/, "the replacement key is never rendered");
  });
});

test("adds a provider with one key submission and never renders the key back", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    const root = await mount(bundle, []);
    await until("presets", () => assert.match(root.textContent, /Add an API provider/));

    click(buttonByText(root, "OpenAI API"));
    await until("add form", () => assert.ok(q('input[aria-label="API provider name"]')));

    type(q('input[aria-label="API provider name"]'), "Work key");
    type(q('input[aria-label="API model"]'), "gpt-4o");
    type(q('input[aria-label="API key"]'), "sk-live-1234567890");
    click(buttonByText(root, "Save provider"));

    await until("save call", () => {
      const save = globalThis.__apiStub.calls.find((c) => c.name === "apiProviderSave");
      assert.ok(save, "apiProviderSave was called");
      assert.equal(save.args[1], "sk-live-1234567890");
      assert.equal(save.args[0].kind, "openai");
      assert.equal(save.args[0].name, "Work key");
      // The save payload carries the per-mode models map (both modes inherit
      // the single form input); the legacy `model` string is never sent.
      assert.equal(save.args[0].models?.coding?.slug, "gpt-4o");
      assert.equal(save.args[0].models?.study?.slug, "gpt-4o");
      assert.equal(save.args[0].model, undefined);
    });
    await until("saved row", () => assert.match(root.textContent, /Work key/));
    await until("auto validation", () => assert.match(root.textContent, /Connected — 2 model\(s\) available\./));
    assert.doesNotMatch(root.textContent, /sk-live-1234567890/, "the key is never rendered");
    assert.equal(q('input[aria-label="API key"]'), null, "the key field is cleared after save");
  });
});

test("NVIDIA and OpenRouter presets save their real kind and fixed endpoint", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    const root = await mount(bundle, []);
    await until("presets", () => assert.match(root.textContent, /Add an API provider/));
    assert.match(root.textContent, /NVIDIA API/);
    assert.match(root.textContent, /OpenRouter/);

    click(buttonByText(root, "OpenRouter"));
    await until("add form", () => assert.ok(q('input[aria-label="API provider name"]')));
    type(q('input[aria-label="API provider name"]'), "OpenRouter work");
    type(q('input[aria-label="API model"]'), "anthropic/claude-sonnet-4");
    type(q('input[aria-label="API key"]'), "sk-or-v1-1234567890");
    click(buttonByText(root, "Save provider"));

    await until("save call", () => {
      const save = globalThis.__apiStub.calls.find((c) => c.name === "apiProviderSave");
      assert.ok(save, "apiProviderSave was called");
      assert.equal(save.args[0].kind, "openrouter");
      assert.equal(save.args[0].base_url, "https://openrouter.ai/api/v1");
      assert.equal(save.args[0].models?.coding?.slug, "anthropic/claude-sonnet-4");
      assert.equal(save.args[0].models?.study?.slug, "anthropic/claude-sonnet-4");
    });
  });
});

test("a custom provider endpoint can be edited without resubmitting the key", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    const root = await mount(bundle, [
      {
        id: "a22222222222",
        kind: "custom",
        name: "Gateway",
        base_url: "https://api.example.com/v1",
        model: "custom-model",
        has_key: true,
      },
    ]);

    await until("custom endpoint input", () => assert.ok(q('input[aria-label="Gateway endpoint"]')));
    type(q('input[aria-label="Gateway endpoint"]'), "https://gateway.example.com/v1");
    click(buttonByText(root, "Save endpoint"));

    await until("endpoint save call", () => {
      const saves = globalThis.__apiStub.calls.filter((c) => c.name === "apiProviderSave");
      assert.equal(saves.length, 1);
      assert.equal(saves[0].args[0].kind, "custom");
      assert.equal(saves[0].args[0].base_url, "https://gateway.example.com/v1");
      assert.equal(saves[0].args[1], null, "the existing encrypted key is not resubmitted");
    });
  });
});

test("default selection and removal go through their own commands", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    const root = await mount(bundle, [
      {
        id: "a11111111111",
        kind: "anthropic",
        name: "Claude key",
        base_url: "https://api.anthropic.com/v1",
        model: "claude-sonnet",
        has_key: true,
      },
    ]);

    click(buttonByText(root, "Make default"));
    await until("default call", () => {
      const call = globalThis.__apiStub.calls.find((c) => c.name === "apiProviderSetDefault");
      assert.ok(call, "apiProviderSetDefault was called");
      assert.deepEqual(call.args, ["a11111111111"]);
    });
    await until("default chip", () => assert.match(root.textContent, /Default/));

    click(buttonByText(root, "Remove"));
    await until("confirm dialog", () => assert.ok(q(".confirm-actions")));
    const confirm = q(".confirm-actions").querySelector("button.btn-ok, button.danger, button");
    click([...q(".confirm-actions").querySelectorAll("button")].find((b) => (b.textContent || "").trim() === "Remove"));
    await until("remove call", () => {
      const call = globalThis.__apiStub.calls.find((c) => c.name === "apiProviderRemove");
      assert.ok(call, "apiProviderRemove was called");
      assert.deepEqual(call.args, ["a11111111111"]);
    });
    await until("row gone", () => assert.doesNotMatch(root.textContent, /Claude key/));
  });
});

test("Load models opens a themed listbox instead of a native datalist", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    const root = await mount(bundle, [
      {
        id: "a33333333333",
        kind: "openai",
        name: "OpenAI work",
        base_url: "https://api.openai.com/v1",
        models: { coding: { slug: "gpt-4o" }, study: { slug: "gpt-4o" } },
        has_key: true,
      },
    ]);

    await until("provider model field", () => assert.ok(q('input[aria-label="OpenAI work model"]')));
    assert.equal(q("datalist"), null, "the native datalist popup is gone");
    assert.equal(q('input[list]'), null, "no input points at a native datalist");

    click(buttonByText(root, "Load models"));
    await until("loaded model options", () => assert.equal(qa('[role="option"]').length, 2));
    const list = q('[role="listbox"]');
    assert.ok(list, "the loaded models render in a themed listbox");
    assert.match(list.textContent, /gpt-4o-mini/);
    assert.match(list.textContent, /Vision/, "capability tags sit beside the model names");
    const mini = qa('[role="option"]').find((el) => (el.textContent || "").includes("gpt-4o-mini"));
    assert.match(mini?.textContent ?? "", /Fast/, "small models get the Fast tag");

    const option = qa('[role="option"]').find((el) => (el.textContent || "").includes("gpt-4o-mini"));
    click(option);
    await until("chosen model in input", () => assert.equal(q('input[aria-label="OpenAI work model"]').value, "gpt-4o-mini"));
    await until("list closed", () => assert.equal(q('[role="listbox"]'), null));

    click(buttonByText(root, "Save model"));
    await until("model save payload", () => {
      const save = globalThis.__apiStub.calls.find((c) => c.name === "apiProviderSave");
      assert.ok(save, "apiProviderSave was called");
      assert.equal(save.args[0].models?.coding?.slug, "gpt-4o-mini");
      assert.equal(save.args[0].models?.study?.slug, "gpt-4o");
      assert.equal(save.args[0].model, undefined);
    });
  });
});

test("model capability tags cover vision, reasoning, code and audio names", async () => {
  const bundle = await loadBundle();
  const labels = (id) => bundle.modelTags(id).map((tag) => tag.label);
  assert.deepEqual(labels("meta/llama-3.2-11b-vision-instruct"), ["Vision"]);
  assert.deepEqual(labels("google/gemma-3-12b-it"), ["Vision"]);
  assert.deepEqual(labels("deepseek-ai/deepseek-r1"), ["Reasoning"]);
  assert.deepEqual(labels("qwen/qwen2.5-coder-32b-instruct"), ["Code"]);
  assert.deepEqual(labels("openai/whisper-large-v3"), ["Audio"]);
  assert.deepEqual(labels("gpt-4o-mini"), ["Vision", "Fast"]);
  assert.deepEqual(labels("my-custom-model"), []);
});

test("is disabled while other Settings edits are unsaved", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    const root = await mount(bundle, [], { disabled: true });
    await until("disabled note", () => assert.match(root.textContent, /Save or cancel your other Settings changes/));
    const preset = buttonByText(root, "OpenAI API");
    assert.equal(preset.disabled, true);
  });
});
