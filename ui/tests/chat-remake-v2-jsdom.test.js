// v2.6.0 chat remake — mounted tests for the owner-directed changes:
//  - live coding is requested from the chatbox: the composer's Live-coding
//    chip scopes the session to the current chat, and sends route into the
//    live-coding engine (never into the agent task);
//  - the live-coding session card renders INSIDE the chat that started it,
//    with its own checkpoints section, and no prompt row (the chatbox drives);
//  - switching conversations ends the chat's live-coding session (nothing
//    leaks into another chat);
//  - the mandatory AI accuracy disclaimer sits above the composer exactly
//    once, with the required wording, and is plain presentation (not a
//    transcript entry);
//  - checkpoints have no navigation entry left anywhere (rail assertions live
//    in shell-jsdom; here the in-chat section is the only surface).
// The Tauri command layer is stubbed; the DOM, store and session engine are
// the subjects.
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
const outdir = join(uiDir, "..", ".tmp", "chat-remake-v2");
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
g.__v2Stub = g.__v2Stub ?? { calls: [], subscriptions: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__v2Stub.calls.push({ name, args });
    const impl = g.__v2Stub[name];
    if (impl) return impl(...args);
    if (name === "checkpoints") return Promise.resolve(g.__v2Stub.list ?? []);
    if (name === "apiProvidersList") return Promise.resolve({ providers: [{ id: "openai", name: "OpenAI", models: [{ slug: "gpt-x" }] }], default: "openai" });
    if (name === "settingsGet") return Promise.resolve(null);
    if (name === "skillsList") return Promise.resolve([]);
    return Promise.resolve(null);
  },
});
export const listen = (event, handler) => {
  g.__v2Stub.subscriptions.push({ event, handler });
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
export { Composer } from "./src/components/Composer.tsx";
export { getState, setState } from "./src/store.ts";
export { getLiveSession } from "./src/liveCodingSession.ts";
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

function reset(bundle, overrides = {}) {
  bundle.setState({
    view: "chat",
    entries: [],
    agentState: "idle",
    agentText: null,
    streamText: "",
    taskId: null,
    taskStartPending: false,
    liveCodingActive: false,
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
    settings: { permission_mode: "ask_writes" },
    workspaces: [],
    openTask: null,
    tasks: [],
    composerText: "",
    editorDocs: [],
    editorContexts: [],
    diffEntry: null,
    activeWorkspace: "ws-1",
    skillsRevision: 0,
    ...overrides,
  });
}

async function mountComponent(bundle, component, overrides = {}, stub = {}) {
  reset(bundle, overrides);
  globalThis.__v2Stub = { calls: [], subscriptions: [], ...stub };
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mounted.push(root);
  bundle.render(bundle.h(component, {}), root);
  await sleep(30);
  return root;
}

const DISCLAIMER = "AI can make mistakes. Treat responses as reference material, not verified facts. Verify important information independently.";

test("the chatbox offers live coding and routes sends into the session engine, not the agent task", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__v2Stub = { calls: [], subscriptions: [], list: [] };
    reset(bundle);
    const root = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(root);
    mounted.push(root);
    bundle.render(bundle.h(bundle.Composer, {}), root);
    await until("composer mounted", () => assert.ok(q(".composer-box")));
    await sleep(40);

    // The chip exists in the chatbox and starts OFF.
    const chip = q(".capsule-chip-live");
    assert.ok(chip, "the live-coding chip is an option in the chatbox");
    assert.equal(chip.getAttribute("aria-pressed"), "false");
    assert.equal(bundle.getState().liveCodingActive, false);

    // Toggling it scopes the session to THIS chat.
    chip.click();
    await until("chip turns on", () => assert.equal(chip.getAttribute("aria-pressed"), "true"));
    assert.equal(bundle.getState().liveCodingActive, true);
    assert.equal(bundle.getLiveSession().active, true);

    // A send goes to the engine: no task command, no approval pipeline.
    const textarea = q(".composer-box textarea");
    textarea.value = "add a rate limiter with retries";
    textarea.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
    const sendBtn = qa("button").find((b) => b.getAttribute("aria-label") === "Send task");
    assert.ok(sendBtn, "the send button is present");
    sendBtn.click();
    await until("liveCodeStart issued", () => assert.ok(globalThis.__v2Stub.calls.some((c) => c.name === "liveCodeStart")));
    const start = globalThis.__v2Stub.calls.find((c) => c.name === "liveCodeStart");
    assert.match(start.args[0].prompt, /add a rate limiter with retries/, "the chatbox text is the live-coding prompt");
    assert.match(start.args[0].prompt, /path=src\/main\.ts/, "the engine instructs the path-hint contract");
    assert.ok(start.args[0].requestId, "the stream carries a request id");
    assert.ok(!globalThis.__v2Stub.calls.some((c) => c.name === "taskStart"), "no agent task starts behind the user's back");
    assert.equal(bundle.getState().composerText, "", "the chatbox clears after the stream starts");
    assert.equal(bundle.getLiveSession().state, "streaming");

    // Toggling the chip off ends the session and cancels the stream.
    chip.click();
    await until("session deactivated", () => assert.equal(bundle.getLiveSession().active, false));
    assert.equal(bundle.getState().liveCodingActive, false);
    assert.ok(globalThis.__v2Stub.calls.some((c) => c.name === "liveCodeStop"), "the in-flight stream is cancelled, not orphaned");
  });
});

test("the live-coding card renders inside its chat with its own checkpoints and no prompt row", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mountComponent(bundle, bundle.Chat, {
      taskId: "task-9",
      liveCodingActive: true,
      entries: [{ id: 1, ts: 1, kind: "user_prompt", text: "stream me some code", calls: [] }],
    }, { list: [{ id: "aaa1111bbb2222ccc", ts: Date.now() - 20_000, label: "before live coding apply" }] });

    const card = q(".chat .chat-column .live-coding.embedded");
    assert.ok(card, "the session card is embedded in the chat column");
    assert.match((q(".live-coding-title h4")?.textContent) ?? "", /Live coding/);
    assert.equal(q(".live-coding-input"), null, "the chatbox is the prompt — the card has no second input");
    const section = q(".live-coding-checkpoints");
    assert.ok(section, "the card owns its checkpoints section");
    section.open = true;
    section.dispatchEvent(new globalThis.window.Event("toggle"));
    await until("checkpoint row renders", () => assert.ok(qa(".live-coding-checkpoints .chat-cp-row").length === 1));
    assert.match(qa(".live-coding-checkpoints .chat-cp-row")[0].textContent, /before live coding apply/);
  });
});

test("switching conversations ends the chat's live-coding session", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mountComponent(bundle, bundle.Chat, {
      taskId: "task-9",
      liveCodingActive: true,
    }, { list: [] });
    assert.ok(q(".live-coding.embedded"), "the card is present for this chat");

    bundle.setState({ taskId: "task-10", entries: [] });
    await until("card unmounts", () => assert.equal(q(".live-coding.embedded"), null));
    await until("store flag cleared", () => assert.equal(bundle.getState().liveCodingActive, false));
    assert.equal(bundle.getLiveSession().active, false, "the session engine was reset with the conversation");
  });
});

test("the AI accuracy disclaimer sits above the composer exactly once with the required wording", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__v2Stub = { calls: [], subscriptions: [], list: [] };
    reset(bundle);
    const root = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(root);
    mounted.push(root);
    bundle.render(bundle.h(bundle.Composer, {}), root);
    await until("composer mounted", () => assert.ok(q(".composer-box")));

    const disclaimers = qa(".ai-disclaimer");
    assert.equal(disclaimers.length, 1, "rendered exactly once");
    const node = disclaimers[0];
    assert.equal(node.tagName, "P", "plain presentation, not a transcript message");
    assert.equal(node.textContent, DISCLAIMER, "the exact mandated wording");
    // It lives directly above the composer box inside the same footer.
    assert.equal(node.parentElement.classList.contains("composer"), true);
    const next = node.nextElementSibling;
    assert.ok(next && next.classList.contains("composer-box"), "the disclaimer is the first element above the composer box");
  });
});

test("checkpoints in a chat list this conversation's snapshots and open full history in place", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mountComponent(bundle, bundle.Chat, {
      taskId: "task-9",
      entries: [
        { id: 1, ts: 1, kind: "checkpoint", text: "checkpoint abc1234def5678 (task baseline)", calls: [] },
        { id: 2, ts: 2, kind: "user_prompt", text: "continue", calls: [] },
      ],
    }, { list: [
      { id: "abc1234def5678", ts: Math.floor(Date.now() / 1000) - 30, label: "task baseline" },
      { id: "ffff0000aaaa1111", ts: Date.now() - 90_000, label: "manual" },
    ] });

    // The section sits at the END of the transcript (after the entries).
    const column = q(".chat .chat-column");
    const section = q(".chat-checkpoints");
    assert.ok(section, "the per-chat checkpoints section is embedded in the chat");
    const children = [...column.children].map((el) => el.className);
    assert.ok(children.findIndex((c) => c.includes("chat-checkpoints")) > 0, "not the first element any more");
    section.open = true;
    section.dispatchEvent(new globalThis.window.Event("toggle"));
    await until("rows render", () => assert.ok(qa(".chat-cp-row").length >= 2));
    const linked = qa(".chat-cp-row.linked");
    assert.equal(linked.length, 1, "exactly the transcript checkpoint is linked to THIS conversation");

    // Full workspace history opens as a modal from the same section — no
    // navigation, no external button.
    const historyBtn = qa(".chat-cp-summary-actions button").find((b) => b.textContent.includes("Full history"));
    historyBtn.click();
    await until("history modal opens", () => assert.ok(q(".chat-cp-history-modal [role=\"dialog\"], .chat-cp-history-modal")));
    assert.ok(q(".chat-cp-history-modal .checkpoints-page"), "the full workspace history renders inside the modal");
    const closeBtn = q(".chat-cp-history-head button");
    closeBtn.click();
    await until("history modal closes", () => assert.equal(q(".chat-cp-history-modal"), null));
  });
});
