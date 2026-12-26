// Legal & Open Source settings pane.
//
// Real SettingsModal and real LegalPane; only the Tauri command layer is
// stubbed. All legal content is generated into the bundle, so every assertion
// here is also an offline assertion: nothing in the pane can fetch, and no
// document may render a navigable anchor.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
// Built outside the repository: this test must not add files to .tmp/ evidence.
const outdir = join(tmpdir(), "neelima-legal-test");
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
g.__legalStub = g.__legalStub ?? { calls: [], settingsSet: async (s) => s };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__legalStub.calls.push({ name, args });
    if (name === "settingsSet") return g.__legalStub.settingsSet(args[0]);
    if (name === "skillsList") return Promise.resolve([]);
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
const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => [...globalThis.document.querySelectorAll(selector)];

async function until(desc, cond, timeoutMs = 3000) {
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

const click = (element) => {
  assert.ok(element, "target element exists");
  element.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
};

const tab = (label) => qa(".settings-nav button").find((el) => (el.textContent || "").trim().startsWith(label));
const subTab = (label) => qa(".legal-subtabs [role='tab']").find((el) => el.textContent.trim() === label);

const type = (input, value) => {
  input.value = value;
  input.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
};

const choose = (select, value) => {
  select.value = value;
  select.dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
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
    web: [],
    ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
    lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
  },
  context: { enabled: false, confirmed: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 },
  command_allow: [],
  command_deny: [],
  update_check_opt_in: false,
});

async function openSettings(bundle) {
  bundle.setState({ settings: baseSettings(), adapters: [], settingsOpen: true });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.SettingsModal, {}), root);
  await sleep(120);
  await until("settings dialog", () => assert.ok(q(".settings-modal")));
  return root;
}

async function openLegal(bundle, page) {
  await openSettings(bundle);
  click(tab("Legal & Open Source"));
  await until("legal pane", () => assert.ok(q(".legal-settings")));
  if (page) {
    click(subTab(page));
    await until(`${page} page`, () => assert.equal(q(".legal-subtabs [aria-selected='true']").textContent.trim(), page));
  }
}

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const name of ["document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement", "HTMLButtonElement", "HTMLInputElement", "HTMLSelectElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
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

test("Legal tab opens the bundled Terms document offline", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await openLegal(bundle, "Terms");

    assert.deepEqual(
      qa(".legal-subtabs [role='tab']").map((el) => el.textContent.trim()),
      ["Terms", "Privacy", "Third-party", "Open source"],
    );
    assert.ok(q(".legal-document"), "a document is rendered");
    assert.match(q(".legal-document").textContent, /Neelima Terms of Service/);
    assert.match(q("#settings-panel").textContent, /Draft — pending legal review/);
    assert.match(q("#settings-panel").textContent, /Version 1\.0-draft\.3/);

    // Offline and non-navigating: no anchors, images, frames or raw HTML sinks.
    assert.equal(qa(".legal-document a[href]").length, 0, "documents never render navigable anchors");
    assert.equal(qa(".legal-document img").length, 0, "documents never request images");
    assert.equal(qa(".legal-document iframe, .legal-document object, .legal-document embed").length, 0);
  });
});

test("Privacy and third-party pages render their own text", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await openLegal(bundle, "Privacy");

    assert.match(q(".legal-document h4").textContent, /Privacy Policy/);
    const privacy = q(".legal-document").textContent;
    assert.match(privacy, /DPAPI/, "the policy names how keys are protected");
    assert.match(privacy, /api\.github\.com/, "the policy lists the GitHub endpoints");
    assert.match(privacy, /Delete app data/, "uninstall behaviour is described");

    click(subTab("Third-party"));
    await until("third-party document", () => assert.match(q(".legal-document h4").textContent, /Third-Party/));
    const thirdParty = q(".legal-document").textContent;
    assert.match(thirdParty, /WebView2/);
    assert.match(thirdParty, /SkillsClaude is not integrated/, "the abandoned provider is not presented as active");
  });
});

test("Open source inventory lists distributed packages with versions", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await openLegal(bundle, "Open source");

    assert.ok(q(".legal-inventory"));
    assert.equal(qa(".legal-package-list .legal-package").length, 60, "the first page is bounded so a large inventory stays usable");
    const first = q(".legal-package-list .legal-package").textContent;
    assert.match(first, /Rust|npm/, "the ecosystem is shown");
    assert.match(q(".legal-inventory-summary").textContent, /distributed packages/);
    assert.match(q(".legal-inventory-count").textContent, /Showing 60 of/);
  });
});

test("Search narrows the inventory by package name", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await openLegal(bundle, "Open source");

    type(q("input[aria-label='Search licenses']"), "cssparser");
    await until("filtered rows", () => assert.ok(qa(".legal-package-list .legal-package").length <= 3 && qa(".legal-package-list .legal-package").length > 0));
    const names = qa(".legal-package-list .legal-package strong").map((el) => el.textContent);
    assert.ok(names.includes("cssparser"), `expected cssparser in ${names.join(", ")}`);
    assert.ok(names.every((name) => name.startsWith("cssparser")), "non-matching packages are removed");
    assert.match(q(".legal-package-list .legal-package").textContent, /MPL-2\.0/);
    assert.match(q(".legal-inventory-count").textContent, /matching packages/);
  });
});

test("Search finds a package when the user types spaces instead of separators", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await openLegal(bundle, "Open source");

    const input = q("input[aria-label='Search licenses']");
    type(input, "serde json");
    await until("a match for a spaced query", () => assert.ok(qa(".legal-package-list .legal-package").length === 1));
    assert.equal(q(".legal-package-list .legal-package strong").textContent, "serde_json");
    assert.match(q(".legal-inventory-count").textContent, /Showing 1 of 1/);

    // The same query written the way the package itself is named.
    type(input, "serde-json");
    await until("a match for a dashed query", () => assert.ok(qa(".legal-package-list .legal-package").length === 1));
    assert.equal(q(".legal-package-list .legal-package strong").textContent, "serde_json");

    // A query that cannot match still reports the query back to the user.
    type(input, "zzzz-not-a-package");
    await until("empty state", () => assert.ok(q(".legal-empty")));
    assert.match(q(".legal-empty").textContent, /zzzz-not-a-package/);
  });
});

test("Licence filter narrows to a single licence id", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await openLegal(bundle, "Open source");

    const select = q("select[aria-label='Filter by licence']");
    assert.ok([...select.options].some((option) => option.value === "MPL-2.0"), "MPL-2.0 is offered");
    choose(select, "MPL-2.0");
    await until("mpl rows", () => assert.ok(qa(".legal-package-list .legal-package").length > 0));
    const chips = qa(".legal-package-list .legal-package .legal-chip-licence").map((el) => el.textContent);
    assert.ok(chips.every((chip) => chip === "MPL-2.0"), `only MPL-2.0 rows remain: ${chips.join(", ")}`);
    assert.ok(qa(".legal-package-list .legal-package strong").some((el) => el.textContent === "selectors"));
  });
});

test("Full licence text is available without a network request", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await openLegal(bundle, "Open source");

    const toggle = q(".legal-text-toggle");
    assert.ok(toggle);
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
    assert.equal(q(".legal-licence-text"), null, "text is not in the DOM until opened");

    click(toggle);
    await until("licence text", () => assert.ok(q(".legal-licence-text")));
    assert.equal(q(".legal-text-toggle").getAttribute("aria-expanded"), "true");
    assert.match(q(".legal-licence-text").textContent, /Permission is hereby granted|Redistribution and use|Apache License|Mozilla Public License/);
  });
});

test("Empty search reports no matches instead of an empty list", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await openLegal(bundle, "Open source");

    type(q("input[aria-label='Search licenses']"), "zzzz-not-a-package");
    await until("empty state", () => assert.ok(q(".legal-empty")));
    assert.match(q(".legal-empty").textContent, /No packages match/);
    assert.equal(qa(".legal-package-list .legal-package").length, 0);
    assert.match(q(".legal-inventory-count").textContent, /Showing 0 of 0/);
  });
});

test("About summaries open the native documents", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await openSettings(bundle);

    click(tab("About"));
    await until("about", () => assert.ok(q(".about-settings")));

    const buttons = qa(".about-settings .legal-open-button");
    assert.deepEqual(buttons.map((el) => el.textContent.trim()), [
      "Open full Privacy Policy",
      "Open full Terms of Service",
    ]);

    click(buttons[0]);
    await until("privacy document", () => assert.match(q(".legal-document h4")?.textContent ?? "", /Privacy Policy/));
    assert.equal(q("#settings-panel").getAttribute("aria-labelledby"), "settings-tab-legal");
    assert.equal(q(".settings-nav button.active").textContent.trim(), "Legal & Open Source");

    click(tab("About"));
    await until("about again", () => assert.ok(q(".about-settings")));
    click(qa(".about-settings .legal-open-button")[1]);
    await until("terms document", () => assert.match(q(".legal-document h4")?.textContent ?? "", /Terms of Service/));
  });
});
