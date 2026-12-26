// Conversational Interface 2.0 core + per-surface checkpoints (2026-12-22).
//
// Mounted tests for the chat-remake essentials the owner ordered applied:
//  - consecutive tool-call entries collapse into ONE agent-activity timeline
//    with a clean summary (expanded while running, collapsed when complete,
//    always inspectable);
//  - the chat embeds its own checkpoints section that reads conversation
//    checkpoint ids from the transcript, can snapshot now, and restores
//    through the shared previewed + confirmed + backed-up flow;
//  - the live-coding pane owns the same checkpoints section and takes a
//    `before live coding apply` snapshot before applying staged files.
// The Tauri command layer is stubbed; the DOM and the store are the subjects.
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
const outdir = join(repoDir, ".tmp", "chat-remake");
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
g.__remakeStub = g.__remakeStub ?? { calls: [], subscriptions: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__remakeStub.calls.push({ name, args });
    const impl = g.__remakeStub[name];
    if (impl) return impl(...args);
    if (name === "checkpoints") return Promise.resolve(g.__remakeStub.list ?? []);
    if (name === "checkpointRestorePreview") return Promise.resolve({ checkpoint: "c1", checkpoint_files: 9, tracked_files_to_remove: 1, excluded: ["target/"] });
    if (name === "checkpointRestore") return Promise.resolve({ checkpoint: "c1", backup_checkpoint: "bbb0000", restored_files: 9, removed_files: 1 });
    if (name === "apiProvidersList") return Promise.resolve({ providers: [{ id: "openai", name: "OpenAI", models: [{ slug: "gpt-x" }] }], default: "openai" });
    return Promise.resolve(null);
  },
});
export const listen = (event, handler) => {
  g.__remakeStub.subscriptions.push({ event, handler });
  return Promise.resolve(() => {});
};
`.trim(),
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { Chat } from "./src/components/Chat.tsx";
export { LiveCodingPane } from "./src/components/LiveCodingPane.tsx";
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
  dom.window.Element.prototype.scrollIntoView = () => {};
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

function resetChat(bundle, overrides = {}) {
  bundle.setState({
    view: "chat",
    entries: [],
    agentState: "idle",
    streamText: "",
    taskId: "task-1",
    openTask: null,
    activeTaskSkills: [],
    pendingCalls: [],
    bridgeApproval: null,
    relayOutbound: null,
    providerSelected: "manual",
    providerRequest: null,
    providerEventNote: null,
    commandChunks: {},
    toasts: [],
    activeWorkspacePath: "/tmp/proj",
    ...overrides,
  });
}

async function mountChat(bundle, overrides = {}) {
  resetChat(bundle, overrides);
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mounted.push(root);
  bundle.render(bundle.h(bundle.Chat, {}), root);
  await sleep(30);
  return root;
}

const TOOL_ENTRY = (id, status, tool = "write_file") => ({
  id, ts: id, kind: "tool_calls", text: "",
  calls: [{ id: `call-${id}`, tool, args: { path: `f${id}.txt`, content: "x" }, status, output: "wrote" }],
});

test("consecutive tool-call batches collapse into one agent-activity timeline", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    globalThis.__remakeStub = { calls: [], subscriptions: [], list: [] };
    await mountChat(bundle, {
      entries: [
        { id: 1, ts: 1, kind: "user_prompt", text: "please write two files", calls: [] },
        TOOL_ENTRY(2, "ok"),
        TOOL_ENTRY(3, "error"),
        { id: 4, ts: 4, kind: "assistant", text: "Done — both files are written.", calls: [] },
      ],
    });

    // ONE timeline for the two consecutive batches; the messages around it stay
    // in their own presentation.
    assert.equal(qa(".activity-timeline").length, 1, "consecutive tool entries group into one timeline");
    assert.equal(qa(".bubble-user").length, 1, "user messages keep their bubble");
    assert.ok(q(".msg-text"), "assistant replies keep the rich presentation");
    const summary = q(".activity-timeline > summary")?.textContent ?? "";
    assert.match(summary, /Agent activity/, "a finished group reads as agent activity");
    assert.match(summary, /2 steps/, "the summary counts the steps");
    assert.match(summary, /1 failed/, "the summary counts failures");

    // Collapsed by default once finished, but still inspectable: the full
    // per-call cards remain in the timeline body and open with the group.
    const timeline = q(".activity-timeline");
    assert.equal(timeline.open, false, "a finished group collapses to its summary");
    assert.equal(qa(".activity-timeline .tool-card").length, 2, "every call keeps its detail card");
    timeline.open = true;
    timeline.dispatchEvent(new dom.window.Event("toggle"));
    await until("timeline expands", () => assert.equal(q(".activity-timeline").open, true));
    assert.equal(qa(".activity-timeline .tool-card").length, 2);
    assert.equal(bundle.getState().entries.length, 4, "grouping never changes the transcript");
  });
});

test("a running group stays expanded until the work finishes", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    globalThis.__remakeStub = { calls: [], subscriptions: [], list: [] };
    await mountChat(bundle, {
      entries: [TOOL_ENTRY(1, "running"), TOOL_ENTRY(2, "ok", "read_file")],
    });
    const timeline = q(".activity-timeline");
    assert.ok(timeline, "the timeline renders");
    assert.equal(timeline.open, true, "a group with a running call is expanded");
    assert.match(timeline.className, /is-running/, "the running state is on the element");
    assert.match((q(".activity-title")?.textContent) ?? "", /Agent working/, "the summary says the agent is working");
    assert.match((q(".activity-meta")?.textContent) ?? "", /1 running/, "the summary counts running steps");
  });
});

test("the chat embeds its own checkpoints section wired to the transcript", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    globalThis.__remakeStub = {
      calls: [],
      subscriptions: [],
      list: [
        { id: "abc1234def5678", ts: Math.floor(Date.now() / 1000) - 30, label: "task baseline" },
        { id: "ffff0000aaaa1111", ts: Date.now() - 45_000, label: "manual" },
      ],
    };
    await mountChat(bundle, {
      entries: [
        { id: 1, ts: 1, kind: "checkpoint", text: "checkpoint abc1234def5678 (task baseline)", calls: [] },
        { id: 2, ts: 2, kind: "user_prompt", text: "go on", calls: [] },
      ],
    });

    const section = q(".chat-checkpoints");
    assert.ok(section, "the checkpoints section is embedded in the chat");
    assert.match((q(".chat-cp-head-title")?.textContent) ?? "", /Checkpoints/);
    section.open = true;
    section.dispatchEvent(new dom.window.Event("toggle"));
    await until("section expands", () => assert.equal(q(".chat-checkpoints").open, true));

    await until("rows render", () => assert.ok(qa(".chat-cp-row").length >= 2));
    // The transcript's checkpoint id is the conversation-linked row.
    const linked = qa(".chat-cp-row.linked");
    assert.equal(linked.length, 1, "exactly the transcript checkpoint is linked to this conversation");
    assert.match(linked[0].textContent, /abc1234/, "the linked row shows the checkpoint short id");
    assert.match(linked[0].textContent, /task baseline/);
    assert.match(linked[0].textContent, /this conversation/, "the row names its conversation link");
    // The rest of the workspace history renders separately, unlinked.
    assert.ok(qa(".chat-cp-row:not(.linked)").some((row) => row.textContent.includes("ffff000")), "older workspace snapshots stay listed");

    // Snapshot now goes through the shared guarded action.
    const snapshotBtn = qa(".chat-cp-summary-actions button").find((b) => b.textContent.includes("Snapshot"));
    snapshotBtn.click();
    await until("checkpointCreate issued", () => assert.ok(globalThis.__remakeStub.calls.some((c) => c.name === "checkpointCreate" && c.args[0] === "manual")));

    // Restore asks before it acts and names the backup in the confirmation.
    const restoreBtn = qa(".chat-cp-row .btn-quiet").find((b) => b.textContent.includes("Restore"));
    restoreBtn.click();
    await until("confirm dialog opens", () => assert.ok(q('[role="dialog"]')));
    assert.match(q('[role="dialog"]').textContent, /backup/i);
    qa('[role="dialog"] button').find((el) => el.textContent === "Confirm").click();
    await until("restore issued", () => assert.ok(globalThis.__remakeStub.calls.some((c) => c.name === "checkpointRestore")));
  });
});

test("without a workspace the embedded checkpoints section stays out of the way", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    globalThis.__remakeStub = { calls: [], subscriptions: [], list: [] };
    await mountChat(bundle, { activeWorkspacePath: null });
    assert.equal(q(".chat-checkpoints"), null, "no checkpoints section without a workspace");
    assert.ok(q(".chat"), "the chat itself still renders");
  });
});

test("live coding owns a checkpoints section and snapshots before applying", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    globalThis.__remakeStub = {
      calls: [],
      subscriptions: [],
      list: [{ id: "aaaa1111bbbb2222", ts: Date.now() - 30_000, label: "before live coding apply" }],
      fileText: async () => ({ content: "old" }),
      fileSave: async () => ({}),
    };
    bundle.setState({
      view: "live-coding",
      activeWorkspacePath: "/tmp/proj",
      agentState: "idle",
      toasts: [],
    });
    const root = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(root);
    mounted.push(root);
    bundle.render(bundle.h(bundle.LiveCodingPane, {}), root);
    await sleep(40);

    const section = q(".live-coding-checkpoints");
    assert.ok(section, "the checkpoints section renders inside live coding");
    section.open = true;
    section.dispatchEvent(new dom.window.Event("toggle"));
    await until("rows render", () => assert.ok(qa(".live-coding-checkpoints .chat-cp-row").length === 1));
    assert.match(qa(".live-coding-checkpoints .chat-cp-row")[0].textContent, /before live coding apply/);

    // Stream a one-file change through the pane's real event contract.
    const input = q(".live-coding-input");
    input.value = "make a file";
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    qa("button").find((b) => b.textContent === "Stream code").click();
    await until("stream started", () => assert.ok(globalThis.__remakeStub.calls.some((c) => c.name === "liveCodeStart")));

    const liveCode = globalThis.__remakeStub.subscriptions.filter((s) => s.event === "live-code");
    assert.ok(liveCode.length >= 1, "the pane subscribed to the live-code channel");
    const done = { kind: "done", text: "```ts path=src/new.ts\nconst a = 1;\n```" };
    for (const { handler } of liveCode) handler({ payload: { kind: "chunk", delta: "" } });
    for (const { handler } of liveCode) handler({ payload: done });
    await until("staged file appears", () => assert.ok(qa(".staged-file").length === 1));
    assert.match(q(".staged-file-path")?.textContent ?? "", /src\/new\.ts/, "the pane parsed the file block");

    // Apply all: the checkpoint command must land BEFORE the first fileSave.
    qa("button").find((b) => b.textContent === "Apply all staged").click();
    await until("file saved", () => assert.ok(globalThis.__remakeStub.calls.some((c) => c.name === "fileSave")));
    const checkpointIndex = globalThis.__remakeStub.calls.findIndex((c) => c.name === "checkpointCreate");
    const saveIndex = globalThis.__remakeStub.calls.findIndex((c) => c.name === "fileSave");
    assert.ok(checkpointIndex >= 0, "the apply pass created a checkpoint");
    assert.equal(globalThis.__remakeStub.calls[checkpointIndex].args[0], "before live coding apply");
    assert.ok(checkpointIndex < saveIndex, "the snapshot is taken before the first write");
  });
});
