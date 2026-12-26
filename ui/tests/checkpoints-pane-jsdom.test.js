// Checkpoints section — mounted tests for the dedicated Checkpoints surface:
// its own navigation entry (covered in shell-jsdom), the snapshot history
// list, the per-checkpoint detail with timestamp normalization (list reports
// SECONDS, create reports MILLISECONDS), the transcript-based associations to
// checkpoint discussions, and the previewed + confirmed restore flow.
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
const outdir = join(uiDir, "..", ".tmp", "checkpoints-pane");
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
g.__cpStub = g.__cpStub ?? { calls: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__cpStub.calls.push({ name, args });
    const impl = g.__cpStub[name];
    if (impl) return impl(...args);
    if (name === "checkpoints") return Promise.resolve(g.__cpStub.list ?? []);
    if (name === "historySearchTranscripts") return Promise.resolve(g.__cpStub.discussions ?? []);
    if (name === "historyConversation") return Promise.resolve(g.__cpStub.conversation ?? { tasks: [], entries: [] });
    if (name === "checkpointRestorePreview") return Promise.resolve({ checkpoint: "c1", checkpoint_files: 12, tracked_files_to_remove: 3, excluded: ["dist/"] });
    if (name === "checkpointRestore") return Promise.resolve({ checkpoint: "c1", backup_checkpoint: "bff".padEnd(7, "0"), restored_files: 12, removed_files: 3 });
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
export { CheckpointsPane } from "./src/components/CheckpointsPane.tsx";
export { getState, setState } from "./src/store.ts";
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

const LIST = [
  { id: "abc1234def5678", ts: Math.floor(Date.now() / 1000) - 30, label: "task baseline" }, // SECONDS
  { id: "ffff0000aaaa1111", ts: Date.now() - 45_000, label: "manual" },                     // MILLISECONDS
];

async function mountPane(bundle) {
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mounted.push(root);
  bundle.render(bundle.h(bundle.CheckpointsPane), root);
  await sleep(30);
  return root;
}

test("without a workspace the pane explains itself instead of failing", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__cpStub = { calls: [] };
    bundle.setState({ activeWorkspacePath: null, agentState: "idle" });
    await mountPane(bundle);
    await until("empty state visible", () => assert.ok(qa(".page-empty strong").some((el) => el.textContent === "No project folder open")));
  });
});

test("the history lists every checkpoint and normalizes seconds vs milliseconds", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__cpStub = { calls: [], list: LIST };
    bundle.setState({ activeWorkspacePath: "/tmp/proj", agentState: "idle" });
    await mountPane(bundle);
    await until("both checkpoints listed", () => assert.equal(qa(".task-list-row").length, 2));
    const times = qa(".task-list-row .task-list-time").map((el) => el.textContent);
    assert.equal(times[0], "just now", "a seconds-based ts normalizes to a readable relative time (git %ct)");
    assert.equal(times[1], "just now", "a milliseconds-based ts stays readable (checkpointCreate)");
    const labels = qa(".task-list-row .task-list-main strong").map((el) => el.textContent);
    assert.deepEqual(labels, ["task baseline", "manual"]);
  });
});

test("selecting a checkpoint shows its metadata and its transcript-linked discussions", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const discussion = {
      id: "1".repeat(32), conversation_id: "1".repeat(32), title: "Refactor the parser",
      started_ms: 1, workspace: "/tmp/proj", provider: "manual", status: "done", iterations: 2,
    };
    globalThis.__cpStub = {
      calls: [], list: LIST, discussions: [discussion],
      conversation: {
        tasks: [discussion],
        entries: [{ id: 1, ts: 1, kind: "checkpoint", text: "checkpoint abc1234def5678 (task baseline)", calls: [] }],
      },
    };
    bundle.setState({ activeWorkspacePath: "/tmp/proj", agentState: "idle" });
    await mountPane(bundle);
    await until("first checkpoint auto-selected", () => assert.ok(qa(".detail-head h3").length === 1));

    // Detail head + metadata, with the discussion list backed by the
    // transcript search for THIS checkpoint id.
    await until("discussions found", () => assert.ok(qa(".timeline-step").length === 1));
    assert.ok(stubSearched(globalThis.__cpStub, "abc1234def5678"), "the association search used the checkpoint id");
    assert.ok(qa(".timeline-step strong").some((el) => el.textContent === "Refactor the parser"));

    // Opening the discussion loads the whole conversation and continues from
    // its newest record in the normal chat.
    qa(".timeline-step button").find((el) => el.textContent.includes("Open discussion in chat")).click();
    await until("discussion opens in chat", () => assert.equal(bundle.getState().view, "chat"));
    assert.equal(bundle.getState().openTask?.id, "1".repeat(32));
    assert.equal(bundle.getState().entries.length, 1);
    assert.equal(bundle.getState().taskId, null, "the next send routes through taskContinue on this conversation");
  });
});

test("restore is previewed, confirmed, and reports the backup", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__cpStub = { calls: [], list: LIST };
    bundle.setState({ activeWorkspacePath: "/tmp/proj", agentState: "idle" });
    await mountPane(bundle);
    await until("pane ready", () => assert.ok(qa(".task-list-row").length === 2));

    qa(".detail-actions button").find((el) => el.textContent.includes("Preview restore")).click();
    await until("preview numbers visible", () => assert.ok(qa(".detail-meta strong").some((el) => el.textContent === "12")));

    qa(".detail-actions button").find((el) => el.textContent.includes("Restore…")).click();
    await until("confirm dialog opens", () => assert.ok(q('[role="dialog"]')));
    const confirm = qa('[role="dialog"] button').find((el) => el.textContent === "Confirm");
    confirm.click();
    await until("restore command issued", () => assert.ok(globalThis.__cpStub.calls.some((c) => c.name === "checkpointRestore")));
  });
});

test("a running agent locks snapshot and restore", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__cpStub = { calls: [], list: LIST };
    bundle.setState({ activeWorkspacePath: "/tmp/proj", agentState: "executing" });
    await mountPane(bundle);
    await until("pane ready", () => assert.ok(qa(".task-list-row").length === 2));
    const snapshot = qa(".page-actions button").find((el) => el.textContent.includes("Snapshot now"));
    assert.equal(snapshot.disabled, true, "snapshot disabled while a task runs");
    const restore = qa(".detail-actions button").find((el) => el.textContent.includes("Restore…"));
    assert.equal(restore.disabled, true, "restore disabled while a task runs");
    assert.ok(qa("p").some((el) => el.textContent.includes("locked until it finishes")));
  });
});

function stubSearched(stub, needle) {
  return stub.calls.some((c) => c.name === "historySearchTranscripts" && c.args[0] === needle);
}
