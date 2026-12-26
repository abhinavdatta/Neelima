// Conversation lifecycle — mounted tests for the three fixes that make one
// conversation stay one conversation and make Home navigate immediately:
//
//   1. the FIRST send shows an optimistic echo the moment the start command
//      resolves, without waiting for any persisted transcript event;
//   2. a message sent in an EXISTING conversation goes through taskContinue
//      with that conversation's task id — never a second taskStart;
//   3. rapid double-Enter cannot double-fire the task commands;
//   4. the echo reconciler swaps the pending copy for the persisted entry;
//   5. legacy per-message records collapse into one conversation row and open
//      as one merged history.
//
// Mounted with the real Composer, real store and real conversation helpers;
// only the Tauri command layer is stubbed. The Rust-side one-record-per-
// conversation guarantee is covered by history.rs unit tests (cargo).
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
const outdir = join(uiDir, "..", ".tmp", "conversation-lifecycle");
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
g.__convStub = g.__convStub ?? { calls: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__convStub.calls.push({ name, args });
    const impl = g.__convStub[name];
    if (impl) return impl(...args);
    if (name === "taskStart") return Promise.resolve(g.__convStub.startId ?? "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    if (name === "taskContinue") return Promise.resolve(g.__convStub.continueId ?? "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    if (name === "historyTasks") return Promise.resolve(g.__convStub.tasks ?? []);
    if (name === "historyConversation") return Promise.resolve(g.__convStub.conversation ?? { tasks: [], entries: [] });
    if (name === "skillsList" || name === "providersList") return Promise.resolve([]);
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
export { handleEvent } from "./src/App.tsx";
export { getState, setState } from "./src/store.ts";
export { groupConversations, openConversation, activityOf, conversationKey } from "./src/conversations.ts";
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

async function mountComposer(bundle) {
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mounted.push(root);
  bundle.render(bundle.h(bundle.Composer), root);
  await sleep(30);
  return root;
}

const textarea = () => q('textarea[aria-label="Message Neelima"]');
const pressEnter = () => textarea().dispatchEvent(new globalThis.window.KeyboardEvent("keydown", {
  key: "Enter", bubbles: true, cancelable: true,
}));

test("the first send from Home shows the message immediately, without waiting for persistence", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const stub = globalThis.__convStub = { calls: [], startId: "b".repeat(32) };
    bundle.setState({
      view: "chat", entries: [], taskId: null, openTask: null, taskStartPending: false,
      agentState: "idle", composerText: "Hello Neelima", activeWorkspacePath: "/tmp/proj",
      providerSelected: "manual", tasks: [],
    });
    await mountComposer(bundle);

    pressEnter();
    await until("taskStart was issued", () => assert.ok(stub.calls.some((c) => c.name === "taskStart")));

    // The optimistic echo is already in the transcript, and the view switched:
    // navigation no longer waits for the backend's snapshot or the AI reply.
    const s = bundle.getState();
    assert.equal(s.view, "chat");
    assert.equal(s.entries.length, 1, "exactly the echoed message is visible");
    assert.equal(s.entries[0].pending, true, "the echo is marked pending");
    assert.equal(s.entries[0].text, "Hello Neelima");
    assert.equal(s.composerText, "", "the composer cleared on acceptance");
    assert.equal(s.taskStartPending, false);

    // Welcome is driven by entries + pending: with the echo present the hero
    // must be gone (CodingExperience rule: entries.length > 0 wins).
    assert.ok(stub.calls.filter((c) => c.name === "taskStart").length === 1, "exactly one taskStart");
    assert.equal(stub.calls.some((c) => c.name === "taskContinue"), false, "a fresh chat never continues");
  });
});

test("a message sent in an existing conversation continues it — no new conversation is created", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const convId = "c".repeat(32);
    const stub = globalThis.__convStub = { calls: [], continueId: convId };
    bundle.setState({
      view: "chat", entries: [{ id: 1, ts: 1, kind: "user_prompt", text: "earlier", calls: [] }],
      taskId: convId, openTask: null, taskStartPending: false, agentState: "idle",
      composerText: "follow up question", activeWorkspacePath: "/tmp/proj",
      providerSelected: "manual", tasks: [],
    });
    await mountComposer(bundle);

    pressEnter();
    await until("taskContinue was issued", () => assert.ok(stub.calls.some((c) => c.name === "taskContinue")));

    const continueCall = stub.calls.find((c) => c.name === "taskContinue");
    assert.equal(continueCall.args[0], convId, "the SAME conversation id is continued");
    assert.equal(stub.calls.some((c) => c.name === "taskStart"), false, "no second conversation is created");
    assert.equal(bundle.getState().taskId, convId, "the conversation id stays stable");
    assert.equal(bundle.getState().entries[bundle.getState().entries.length - 1].text, "follow up question");
  });
});

test("rapid double-Enter issues exactly one task command", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const stub = globalThis.__convStub = { calls: [], startId: "d".repeat(32) };
    bundle.setState({
      view: "chat", entries: [], taskId: null, openTask: null, taskStartPending: false,
      agentState: "idle", composerText: "double press", activeWorkspacePath: "/tmp/proj",
      providerSelected: "manual", tasks: [],
    });
    await mountComposer(bundle);

    textarea().dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    textarea().dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await until("taskStart was issued", () => assert.ok(stub.calls.some((c) => c.name === "taskStart")));
    await sleep(120);

    assert.equal(stub.calls.filter((c) => c.name === "taskStart").length, 1, "one taskStart despite the double press");
    assert.equal(stub.calls.filter((c) => c.name === "taskContinue").length, 0, "no continuation either");
    assert.equal(bundle.getState().entries.filter((e) => e.pending).length, 1, "one optimistic echo, not two");
  });
});

test("the reconciler swaps the pending echo for the persisted entry and replays dedupe", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__convStub = { calls: [] };
    bundle.setState({
      view: "chat", taskId: "e".repeat(32), taskStartPending: false,
      entries: [{ id: -1, ts: 42, kind: "user_prompt", text: "echoed", calls: [], pending: true }],
    });

    bundle.handleEvent({
      kind: "transcript", task_id: "e".repeat(32),
      entry: { id: 9, ts: 100, kind: "user_prompt", text: "echoed", calls: [] },
    });
    let s = bundle.getState();
    assert.equal(s.entries.length, 1, "echo replaced, not appended");
    assert.equal(s.entries[0].id, 9, "the persisted entry is shown");
    assert.equal(s.entries[0].pending, undefined, "no pending marker remains");

    // A replay of the same persisted entry must not duplicate the row.
    bundle.handleEvent({
      kind: "transcript", task_id: "e".repeat(32),
      entry: { id: 9, ts: 100, kind: "user_prompt", text: "echoed", calls: [] },
    });
    s = bundle.getState();
    assert.equal(s.entries.length, 1, "duplicate id+ts is skipped");

    // A different persisted message appends normally.
    bundle.handleEvent({
      kind: "transcript", task_id: "e".repeat(32),
      entry: { id: 10, ts: 200, kind: "user_prompt", text: "second", calls: [] },
    });
    s = bundle.getState();
    assert.equal(s.entries.length, 2);
    assert.equal(s.entries[1].text, "second");
  });
});

test("legacy per-message records collapse into one conversation row and open merged", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__convStub = { calls: [] };
    const conv = "f".repeat(32);
    const t1 = { id: conv, conversation_id: conv, title: "first ask", started_ms: 1_000, ended_ms: 2_000, workspace: "ws", provider: "manual", status: "done", iterations: 3 };
    const t2 = { id: "9".repeat(32), conversation_id: conv, title: "follow up", started_ms: 60_000, ended_ms: 70_000, workspace: "ws", provider: "manual", status: "done", iterations: 1 };
    const rows = bundle.groupConversations([t2, t1]);
    assert.equal(rows.length, 1, "one conversation row despite two records");
    assert.equal(rows[0].id, conv);
    assert.equal(rows[0].title, "first ask", "the conversation keeps its original title");
    assert.equal(rows[0].task.id, t2.id, "continuation points at the newest record");
    assert.equal(rows[0].activity_ms, 70_000, "activity is the last record's end");

    globalThis.__convStub.conversation = {
      tasks: [t1, t2],
      entries: [
        { id: 1, ts: 1_000, kind: "user_prompt", text: "first ask", calls: [] },
        { id: 2, ts: 60_000, kind: "user_prompt", text: "follow up", calls: [] },
      ],
    };
    const { entries, task } = await bundle.openConversation(conv);
    assert.equal(entries.length, 2, "the merged history holds both messages");
    assert.equal(task.id, t2.id, "the next send continues from the newest record");
    assert.equal(bundle.conversationKey({ id: "x".repeat(32), title: "t", started_ms: 0, workspace: "", provider: "", status: "done", iterations: 0 }), "x".repeat(32), "a record without conversation_id is its own conversation");
  });
});
