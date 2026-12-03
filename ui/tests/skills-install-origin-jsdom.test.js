// Patch 1A — the install preview must never offer a GitHub update for a skill
// the backend would refuse to replace. Both installer surfaces are mounted with
// the real components; only the Tauri command layer is stubbed. The disabled
// control is asserted together with the command not being invoked, so the test
// cannot pass on wording alone.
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
const outdir = join(repoDir, ".tmp", "3s5-patch1a", "skills-ui-test");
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
g.__skillsStub = g.__skillsStub ?? { calls: [], skills: [], preview: null, handlers: {} };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    const st = g.__skillsStub;
    st.calls.push({ name, args });
    if (st.handlers[name]) return st.handlers[name](...args);
    if (name === "skillsList") return Promise.resolve(st.skills ?? []);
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
export { SkillsPanel } from "./src/components/SkillsPanel.tsx";
export { MarketplacePane } from "./src/components/MarketplacePane.tsx";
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
// A bubbling MouseEvent reaches Preact's delegated listener; jsdom's
// HTMLElement.click() would not.
const click = (element) => {
  assert.ok(element, "target element exists");
  element.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
};
const typeInto = (element, value) => {
  assert.ok(element, "input exists");
  element.value = value;
  element.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
};

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const name of ["document", "window", "CustomEvent", "Event", "MouseEvent", "Node", "Element", "HTMLElement", "HTMLButtonElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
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

const skill = {
  id: "sample",
  name: "Sample",
  description: "Demo skill",
  source_repo: "acme/demo",
  branch: "main",
  source_path: "skills/sample",
  license: "MIT",
  enabled: true,
  location: "app",
  origin: "github",
  can_update: true,
  modified_files: [],
};

// Deliberately keep can_update true on the local and unknown fixtures: the row
// must still withhold the action because the declared origin is not GitHub.
const localSkill = {
  ...skill,
  id: "local-one",
  name: "Local One",
  description: "Hand-written local skill",
  source_repo: "",
  origin: "local",
  can_update: true,
  update_blocked_reason: "Local skills are edited in place.",
};

const unknownSkill = {
  ...skill,
  id: "unknown-one",
  name: "Unknown One",
  description: "Legacy skill without provenance",
  source_repo: "",
  origin: "unknown",
  can_update: true,
  update_blocked_reason: "Source unknown",
};

const previewFor = (origin) => ({
  repo: "acme/demo",
  branch: "main",
  path: "skills/sample",
  id: "sample",
  name: "Sample",
  description: "Demo skill",
  license: "MIT",
  files: [{ path: "SKILL.md", size: 40 }],
  skill_md: "---\nname: Sample\ndescription: Demo skill\n---\nBody",
  installed: true,
  installed_origin: origin,
});

async function mount(bundle, Component, origin) {
  const stub = globalThis.__skillsStub;
  bundle.setState({
    settings: { providers: { ollama: null, lmstudio: null } },
    adapters: [],
    activeWorkspacePath: "C:/ws",
    skillsRevision: 0,
  });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(Component, {}), root);
  await nextFrame();
  await sleep(120);
  stub.handlers.skillPreview = async () => previewFor(origin);
  typeInto(q('input[aria-label="GitHub repository URL"]'), "https://github.com/acme/demo");
  click(buttonByText(root, "Preview skill"));
  await until("preview rendered", () => assert.ok(q(".skill-preview")));
  return root;
}

async function assertBlocked(bundle, Component, origin, label) {
  const stub = globalThis.__skillsStub;
  stub.calls.length = 0;
  stub.skills = [];
  const root = await mount(bundle, Component, origin);

  assert.match(q(".skill-preview .chip").textContent, new RegExp(label), "the installed origin is named");
  assert.match(q(".skill-preview").textContent, /a GitHub install cannot replace it/, "the blocked state is explained");
  const action = buttonByText(q(".skill-preview"), "GitHub cannot replace this skill");
  assert.ok(action, "the install action is replaced by a blocked label");
  assert.equal(action.disabled, true, "the blocked action is disabled");
  assert.equal(buttonByText(q(".skill-preview"), "Confirm update"), undefined, "no GitHub update confirmation is offered");

  click(action);
  await sleep(40);
  assert.equal(
    stub.calls.filter((call) => call.name === "skillInstall").length,
    0,
    "a disabled blocked action never invokes the install command",
  );
  bundle.render(null, root);
  root.remove();
  roots.splice(roots.indexOf(root), 1);
}

async function assertGithubUpdate(bundle, Component) {
  const stub = globalThis.__skillsStub;
  stub.calls.length = 0;
  stub.skills = [skill];
  stub.handlers.skillUpdatePreview = async () => previewFor("github");
  stub.handlers.skillRead = async () => "---\nname: Sample\ndescription: Demo skill\n---\nInstalled body";

  bundle.setState({
    settings: { providers: { ollama: null, lmstudio: null } },
    adapters: [],
    activeWorkspacePath: "C:/ws",
    skillsRevision: 0,
  });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(Component, {}), root);
  await nextFrame();
  await sleep(120);

  await until("installed GitHub row", () => assert.ok(buttonByText(root, "Check update")));
  click(buttonByText(root, "Check update"));
  await until("update preview", () => assert.ok(q(".skill-preview")));

  assert.match(q(".skill-preview .chip").textContent, /already installed/, "a GitHub skill keeps the normal installed label");
  assert.equal(q(".skill-preview").textContent.includes("a GitHub install cannot replace it"), false);
  const action = buttonByText(q(".skill-preview"), "Confirm update");
  assert.ok(action, "a GitHub skill retains the update action");
  assert.equal(action.disabled, false, "the update action is usable after the reviewed update check");
  bundle.render(null, root);
  root.remove();
  roots.splice(roots.indexOf(root), 1);
}

const rowByName = (root, name) =>
  [...root.querySelectorAll(".installed-skill")].find(
    (row) => (row.querySelector(".installed-skill-title b")?.textContent || "").trim() === name,
  );

async function assertInstalledRows(bundle, Component) {
  const stub = globalThis.__skillsStub;
  stub.calls.length = 0;
  stub.skills = [localSkill, unknownSkill, skill];
  stub.handlers.skillUpdatePreview = async () => previewFor("github");
  stub.handlers.skillRead = async () => "---\nname: Sample\ndescription: Demo skill\n---\nInstalled body";

  bundle.setState({
    settings: { providers: { ollama: null, lmstudio: null } },
    adapters: [],
    activeWorkspacePath: "C:/ws",
    skillsRevision: 0,
  });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(Component, {}), root);
  await nextFrame();
  await sleep(120);

  await until("three installed rows", () =>
    assert.equal(root.querySelectorAll(".installed-skill").length, 3),
  );

  const localRow = rowByName(root, "Local One");
  assert.ok(localRow, "the local installed row is rendered");
  assert.match(localRow.className, /skill-origin-local/);
  assert.match(localRow.querySelector(".skill-origin-chip").textContent, /Local/);
  assert.equal(buttonByText(localRow, "Check update"), undefined, "local rows expose no update action");

  const unknownRow = rowByName(root, "Unknown One");
  assert.ok(unknownRow, "the unknown installed row is rendered");
  assert.match(unknownRow.className, /skill-origin-unknown/);
  assert.match(unknownRow.querySelector(".skill-origin-chip").textContent, /Unknown source/);
  assert.equal(buttonByText(unknownRow, "Check update"), undefined, "unknown rows expose no update action");

  const localCheckbox = localRow.querySelector('input[type="checkbox"]');
  const unknownCheckbox = unknownRow.querySelector('input[type="checkbox"]');
  assert.ok(localCheckbox, "the local enabled control still renders");
  assert.ok(unknownCheckbox, "the unknown enabled control still renders");
  assert.equal(localCheckbox.checked, true);
  assert.equal(unknownCheckbox.checked, true);
  assert.equal(localCheckbox.disabled, false, "idle rows keep their enabled control usable");
  assert.equal(unknownCheckbox.disabled, false, "idle rows keep their enabled control usable");

  const githubRow = rowByName(root, "Sample");
  assert.ok(githubRow, "the GitHub installed row is rendered");
  assert.match(githubRow.className, /skill-origin-github/);
  const check = buttonByText(githubRow, "Check update");
  assert.ok(check, "a GitHub row retains its update action");
  click(check);
  await until("GitHub row opens its update preview", () => assert.ok(q(".skill-preview")));
  assert.equal(
    stub.calls.filter((call) => call.name === "skillUpdatePreview").length,
    1,
    "the GitHub row invokes the real update preview path",
  );

  bundle.render(null, root);
  root.remove();
  roots.splice(roots.indexOf(root), 1);
}

test("Settings → Skills blocks GitHub replacement of local and unknown skills", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    await assertBlocked(bundle, bundle.SkillsPanel, "local", "local skill");
    await assertBlocked(bundle, bundle.SkillsPanel, "unknown", "unknown origin skill");
    await assertGithubUpdate(bundle, bundle.SkillsPanel);
  });
});

test("Marketplace blocks GitHub replacement of local and unknown skills", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    await assertBlocked(bundle, bundle.MarketplacePane, "local", "local skill");
    await assertBlocked(bundle, bundle.MarketplacePane, "unknown", "unknown origin skill");
    await assertGithubUpdate(bundle, bundle.MarketplacePane);
  });
});

test("Settings → Skills installed rows withhold update for local and unknown origins", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    await assertInstalledRows(bundle, bundle.SkillsPanel);
  });
});

test("Marketplace installed rows withhold update for local and unknown origins", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    await assertInstalledRows(bundle, bundle.MarketplacePane);
  });
});

// 3S-5J-C — detach is an ownership transfer, so the UI may never perform it on
// its own. These tests mount the real components and only stub the command
// layer: visibility, cancellation, backend-confirmed success, failure, and the
// pending state are all observed through rendered output and recorded calls.

const workspaceGithubSkill = {
  ...skill,
  id: "ws-one",
  name: "Workspace One",
  location: "workspace",
};

const detachedSkill = {
  ...skill,
  origin: "local",
  can_update: false,
  source_repo: "",
  license: "local",
  update_blocked_reason: "Local skills are edited in place.",
};

const detachCalls = (stub) => stub.calls.filter((call) => call.name === "skillDetach");

async function renderInstalled(bundle, Component, list) {
  const stub = globalThis.__skillsStub;
  stub.calls.length = 0;
  stub.skills = list;
  bundle.setState({
    settings: { providers: { ollama: null, lmstudio: null } },
    adapters: [],
    activeWorkspacePath: "C:/ws",
    skillsRevision: 0,
    toasts: [],
  });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(Component, {}), root);
  await nextFrame();
  await sleep(120);
  await until("installed rows rendered", () =>
    assert.equal(root.querySelectorAll(".installed-skill").length, list.length),
  );
  return root;
}

async function unmount(bundle, root) {
  bundle.render(null, root);
  root.remove();
  roots.splice(roots.indexOf(root), 1);
}

async function openDetachDialog(root, name) {
  const row = rowByName(root, name);
  assert.ok(row, `the ${name} row is rendered`);
  const trigger = buttonByText(row, "Detach");
  assert.ok(trigger, "the row offers Detach");
  click(trigger);
  await until("detach confirmation opens", () =>
    assert.ok(buttonByText(q(".confirm-actions"), "Detach")),
  );
  assert.match(q(".modal").textContent, /GitHub updates will stop/, "the consequence is stated");
  assert.match(q(".modal").textContent, /cannot be undone/, "irreversibility is stated");
  return row;
}

const confirmDetach = () => {
  const action = buttonByText(q(".confirm-actions"), "Detach");
  assert.ok(action, "the confirmation action exists");
  click(action);
};

test("Detach is offered only for app-library GitHub skills", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    for (const Component of [bundle.SkillsPanel, bundle.MarketplacePane]) {
      const root = await renderInstalled(bundle, Component, [
        skill,
        workspaceGithubSkill,
        localSkill,
        unknownSkill,
      ]);

      assert.ok(buttonByText(rowByName(root, "Sample"), "Detach"), "an app-library GitHub row can be detached");
      assert.equal(
        buttonByText(rowByName(root, "Workspace One"), "Detach"),
        undefined,
        "a workspace GitHub row cannot be detached",
      );
      assert.ok(
        buttonByText(rowByName(root, "Workspace One"), "Check update"),
        "the workspace row keeps its normal update action",
      );
      assert.equal(buttonByText(rowByName(root, "Local One"), "Detach"), undefined, "local rows cannot be detached");
      assert.equal(buttonByText(rowByName(root, "Unknown One"), "Detach"), undefined, "unknown rows cannot be detached");

      await unmount(bundle, root);
    }
  });
});

test("Cancelling the confirmation performs no detach", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    for (const Component of [bundle.SkillsPanel, bundle.MarketplacePane]) {
      const stub = globalThis.__skillsStub;
      const root = await renderInstalled(bundle, Component, [skill]);
      const row = await openDetachDialog(root, "Sample");

      click(buttonByText(q(".confirm-actions"), "Cancel"));
      await sleep(60);

      assert.equal(detachCalls(stub).length, 0, "cancelling never invokes the backend");
      assert.equal(stub.calls.filter((c) => c.name === "skillInstall").length, 0);
      assert.equal(stub.calls.filter((c) => c.name === "skillUpdatePreview").length, 0);
      assert.equal(q(".modal"), null, "the dialog closes");
      assert.match(row.className, /skill-origin-github/, "the row is unchanged");
      assert.ok(buttonByText(row, "Check update"), "the update action is unchanged");
      assert.equal(buttonByText(row, "Detach").disabled, false, "the action is usable again");

      await unmount(bundle, root);
    }
  });
});

test("A backend-confirmed detach refreshes the row to Local", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    for (const Component of [bundle.SkillsPanel, bundle.MarketplacePane]) {
      const stub = globalThis.__skillsStub;
      const isMarketplace = Component === bundle.MarketplacePane;
      const root = await renderInstalled(bundle, Component, [skill]);
      // The backend owns the transition: this handler is the only thing that
      // changes the next list response, exactly like a real detach.
      stub.handlers.skillDetach = async () => {
        stub.skills = [detachedSkill];
      };

      await openDetachDialog(root, "Sample");
      confirmDetach();

      await until("row refreshed to local", () => {
        const row = rowByName(root, "Sample");
        assert.match(row.className, /skill-origin-local/);
      });
      const row = rowByName(root, "Sample");
      assert.equal(detachCalls(stub).length, 1, "the backend is called exactly once");
      assert.equal(stub.calls.filter((c) => c.name === "skillInstall").length, 0);
      assert.equal(stub.calls.filter((c) => c.name === "skillUpdatePreview").length, 0);
      assert.ok(stub.calls.some((c) => c.name === "skillsList"), "the list is re-read from the backend");
      assert.equal(buttonByText(row, "Check update"), undefined, "GitHub updates are no longer offered");
      assert.equal(buttonByText(row, "Detach"), undefined, "the row is no longer detachable");
      assert.match(row.querySelector(".skill-origin-chip").textContent, /Local/);
      if (isMarketplace) {
        assert.equal(buttonByText(row, "Edit"), undefined, "Marketplace stays list-only for local skills");
      } else {
        assert.ok(buttonByText(row, "Edit"), "Settings offers in-place editing after detach");
      }
      assert.ok(
        bundle.getState().toasts.some((t) => t.level === "success" && /locally managed/.test(t.text)),
        "success is reported only after the backend confirmed",
      );

      await unmount(bundle, root);
    }
  });
});

test("A failed detach leaves the skill GitHub-managed", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    for (const Component of [bundle.SkillsPanel, bundle.MarketplacePane]) {
      const stub = globalThis.__skillsStub;
      const root = await renderInstalled(bundle, Component, [skill]);
      stub.handlers.skillDetach = async () => {
        throw "Cannot detach this skill: its manifest has no trustworthy GitHub source.";
      };

      await openDetachDialog(root, "Sample");
      confirmDetach();
      await until("failure reported", () =>
        assert.ok(bundle.getState().toasts.some((t) => t.level === "error")),
      );

      const row = rowByName(root, "Sample");
      assert.equal(detachCalls(stub).length, 1);
      assert.match(row.className, /skill-origin-github/, "no optimistic Local transition");
      assert.ok(buttonByText(row, "Check update"), "the update action survives a failure");
      assert.ok(buttonByText(row, "Detach"), "the action can be retried");
      assert.equal(row.querySelector(".skill-origin-chip"), null, "no Local badge appears");
      assert.equal(
        bundle.getState().toasts.filter((t) => t.level === "success").length,
        0,
        "a failure never reports success",
      );
      assert.ok(
        bundle.getState().toasts.some((t) => /no trustworthy GitHub source/.test(t.text)),
        "the backend error reaches the user",
      );

      await unmount(bundle, root);
    }
  });
});

test("A failed refresh after detach never claims Local ownership", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    for (const Component of [bundle.SkillsPanel, bundle.MarketplacePane]) {
      const stub = globalThis.__skillsStub;
      // The throwing handler below must not leak into the next mount's load.
      delete stub.handlers.skillsList;
      const root = await renderInstalled(bundle, Component, [skill]);
      stub.handlers.skillDetach = async () => {};
      stub.handlers.skillsList = async () => {
        throw "skill library is unreadable";
      };

      await openDetachDialog(root, "Sample");
      confirmDetach();
      await until("refresh failure reported", () =>
        assert.ok(bundle.getState().toasts.some((t) => /could not be refreshed/.test(t.text))),
      );

      const row = rowByName(root, "Sample");
      assert.equal(detachCalls(stub).length, 1);
      assert.match(row.className, /skill-origin-github/, "the stale row is not relabelled");
      assert.ok(buttonByText(row, "Detach"), "the row still reflects the last confirmed backend state");
      assert.equal(
        bundle.getState().toasts.filter((t) => t.level === "success").length,
        0,
        "an unconfirmed transition is never announced as success",
      );

      await unmount(bundle, root);
    }
  });
});

test("A pending detach cannot be submitted twice", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__skillsStub = { calls: [], skills: [], preview: null, handlers: {} };
    for (const Component of [bundle.SkillsPanel, bundle.MarketplacePane]) {
      const stub = globalThis.__skillsStub;
      let resolveDetach;
      stub.handlers.skillDetach = () => new Promise((resolve) => { resolveDetach = resolve; });
      const root = await renderInstalled(bundle, Component, [skill]);

      await openDetachDialog(root, "Sample");
      confirmDetach();
      await until("pending state shown", () =>
        assert.ok(buttonByText(rowByName(root, "Sample"), "Detaching…")),
      );

      const pending = buttonByText(rowByName(root, "Sample"), "Detaching…");
      assert.equal(pending.disabled, true, "the action is disabled while pending");
      click(pending);
      await sleep(40);
      assert.equal(detachCalls(stub).length, 1, "a repeated activation cannot send a second request");

      resolveDetach();
      await until("row returns to GitHub", () =>
        assert.ok(buttonByText(rowByName(root, "Sample"), "Detach")),
      );
      assert.equal(detachCalls(stub).length, 1);

      await unmount(bundle, root);
    }
  });
});
