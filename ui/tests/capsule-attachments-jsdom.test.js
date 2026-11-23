// Capsule final acceptance — attachment row inside the chat capsule.
//
// The Verde capsule moved the composer into one surface; the attachment list now
// renders inside `.composer-box` instead of a separate card. Nothing in the UI
// suite asserted that relationship, which is exactly the kind of structure a
// reskin can silently break. Uses the REAL Composer + store with only the Tauri
// command layer stubbed, and drives the real hidden <input type="file">.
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
const outdir = join(uiDir, "..", ".tmp", "capsule-attachments");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const mounted = [];

globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__capsuleStub = g.__capsuleStub ?? { calls: [], taskStart: async () => "task-1" };
const record = (name, args) => { g.__capsuleStub.calls.push({ name, args }); };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    record(String(prop), args);
    if (String(prop) === "skillsList") return Promise.resolve([]);
    if (String(prop) === "contextPreview") return Promise.resolve(null);
    if (String(prop) === "taskStart") return g.__capsuleStub.taskStart(...args);
    if (String(prop) === "taskContinue") return g.__capsuleStub.taskStart(...args);
    return Promise.resolve(null);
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
export { Composer } from "./src/components/Composer.tsx";
export { getState, setState, resetTask } from "./src/store.ts";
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
    plugins: [tauriStub],
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(desc, cond, timeoutMs = 4000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    try {
      await cond();
      return;
    } catch (error) {
      last = error;
    }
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
  for (const key of ["document", "window", "Node", "Element", "HTMLElement", "getComputedStyle", "Event", "CustomEvent", "File", "Blob"]) {
    try {
      previous[key] = globalThis[key];
      globalThis[key] = dom.window[key];
    } catch {
      previous[key] = undefined;
    }
  }
  globalThis.window = dom.window;
  try {
    await run(dom);
  } finally {
    for (const root of mounted.splice(0)) {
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
const buttonByLabel = (label) => qa("button").find((button) => button.getAttribute("aria-label") === label);

const reset = () => {
  const { setState } = bundleMod;
  setState({
    view: "chat",
    entries: [],
    agentState: "idle",
    agentText: null,
    streamText: "",
    taskId: null,
    taskStartPending: false,
    taskStartRequestId: null,
    activeTaskSkills: [],
    pendingCalls: [],
    settings: null,
    activeWorkspace: "ws-1",
    activeWorkspacePath: "C:/ws",
    workspaces: [{ id: "ws-1", name: "nimbus", path: "C:/ws" }],
    openTask: null,
    tasks: [],
    toasts: [],
    composerText: "",
    editorDocs: [],
    editorActivePath: "",
    editorWorkspaceTag: "C:/ws",
    editorContexts: [],
    diffEntry: null,
    providerSelected: "ollama",
    providerRequest: null,
  });
};

const mountComposer = async () => {
  const { Composer, h, render } = bundleMod;
  const root = q("#root");
  root.innerHTML = "";
  render(h(Composer, null), root);
  mounted.push(root);
  await until("composer mounted", () => assert.ok(q(".composer-box")));
  await sleep(50);
};

/// Drives the production path: the hidden file input receives a FileList exactly
/// as the OS picker would hand one over, then fires change.
const selectFile = async (dom, name, body, type) => {
  const input = q(".attachment-input");
  assert.ok(input, "the hidden attachment input exists in the capsule");
  const file = new dom.window.File([body], name, { type });
  // jsdom's Blob has no arrayBuffer(), which the production extractor uses for
  // text files. Shim only that method on the test file so the real extraction
  // path (slice → arrayBuffer → TextDecoder) runs unchanged.
  const bytes = new TextEncoder().encode(body);
  file.slice = (start = 0, end = bytes.length) => ({
    arrayBuffer: async () => bytes.slice(start, end).buffer,
  });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await until(`attachment row for ${name}`, () => {
    assert.ok(qa(".attachment-item").some((row) => row.textContent.includes(name)));
  });
};

test("a selected file becomes one row inside the capsule and enables send", async () => {
  const bundle = await loadBundle();
  await withDom(async (dom) => {
    reset();
    await mountComposer();
    assert.equal(q(".attachment-item"), null, "no attachment row before a selection");
    assert.equal(buttonByLabel("Send task").disabled, true, "send stays disabled while empty");

    await selectFile(dom, "notes.md", "# Notes\n\nThe launch checklist lives here.\n", "text/markdown");

    const row = q(".attachment-item");
    assert.ok(row, "attachment row rendered");
    assert.ok(q(".composer-box").contains(row), "the row belongs to the one capsule surface, not a separate card");
    assert.match(row.textContent, /notes\.md/);
    await until("local extraction finished", () => assert.match(q(".attachment-item small").textContent, /^Ready · text extracted locally/));
    assert.equal(buttonByLabel("Send task").disabled, false, "an attachment alone is sendable");
    assert.equal(q(".attachment-input").value, "", "the input is reset so the same file can be chosen again");
  });
});

test("removing the attachment clears the row and disables send again", async () => {
  const bundle = await loadBundle();
  await withDom(async (dom) => {
    reset();
    await mountComposer();
    await selectFile(dom, "notes.md", "hello\n", "text/markdown");

    const remove = q(".attachment-item button");
    assert.equal(remove.getAttribute("aria-label"), "Remove notes.md");
    remove.click();
    await until("row removed", () => assert.equal(q(".attachment-item"), null));
    assert.equal(buttonByLabel("Send task").disabled, true);
  });
});

test("the attachment text travels with the prompt and the row clears after acceptance", async () => {
  const bundle = await loadBundle();
  await withDom(async (dom) => {
    reset();
    const stub = globalThis.__capsuleStub;
    stub.calls.length = 0;
    bundle.setState({ composerText: "Summarize the notes" });
    await mountComposer();
    await selectFile(dom, "notes.md", "The launch checklist lives here.\n", "text/markdown");
    await until("extraction finished", () => assert.match(q(".attachment-item small").textContent, /^Ready/));

    stub.calls.length = 0;
    buttonByLabel("Send task").click();
    await until("taskStart invoked", () => {
      assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 1);
    });
    const message = stub.calls.find((entry) => entry.name === "taskStart").args[0];
    assert.match(message, /^Summarize the notes/);
    assert.match(message, /\[Local attachment: notes\.md\]/);
    assert.match(message, /The launch checklist lives here\./);
    await until("attachment row cleared after send", () => assert.equal(q(".attachment-item"), null));
  });
});
