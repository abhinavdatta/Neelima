// 3Q-3b-1 mounted tests: real Chat, ChatMarkdown, CopyButton, BoundedPre and
// store rendered in jsdom. Tauri is stubbed because this checkpoint does not
// change command execution; the DOM is the subject under test.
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
const outdir = join(repoDir, ".tmp", "3q3b-chat");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const mountedRoots = [];

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__chatStub = g.__chatStub ?? { calls: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    g.__chatStub.calls.push({ name: String(prop), args });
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
export { Chat } from "./src/components/Chat.tsx";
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

async function until(desc, cond, timeoutMs = 2000) {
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
const button = (label) => qa("button").find((el) => el.textContent.trim() === label);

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
    ...overrides,
  });
}

async function mountChat(bundle) {
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mountedRoots.push(root);
  bundle.render(bundle.h(bundle.Chat, {}), root);
  await sleep(40);
  return root;
}

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const key of [
    "document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement",
    "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame",
  ]) {
    try {
      previous[key] = globalThis[key];
      globalThis[key] = dom.window[key];
    } catch {
      previous[key] = undefined;
    }
  }
  globalThis.window = dom.window;
  dom.window.Element.prototype.scrollIntoView = () => {};
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  try {
    await run(dom);
  } finally {
    for (const root of mountedRoots.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* already detached */ }
      root.remove();
    }
    await sleep(40);
    dom.window.document.body.innerHTML = "";
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
  }
};

const setClipboard = (dom, writeText) => {
  Object.defineProperty(dom.window.navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
};

test("assistant Markdown renders the safe subset and never creates active HTML", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const source = [
      "# Heading",
      "",
      "**bold** and *italic* and `inline`",
      "",
      "- one",
      "- two",
      "",
      "```js",
      "const answer = 42;",
      "```",
      "",
      "| A | B |",
      "| --- | :---: |",
      "| 1 | 2 |",
      "",
      "[docs](https://example.test/a) and ![alt text](https://example.test/p.png)",
      "",
      "<script>alert(1)</script>",
      "<img src=x onerror=alert(1)>",
    ].join("\n");
    resetChat(bundle, {
      entries: [{ id: 1, ts: 1, kind: "assistant", text: source, calls: [] }],
    });
    await mountChat(bundle);

    // The unified rendering engine (ui/src/rich) renders the same safe
    // markdown subset through rich-* classes.
    assert.equal(q(".rich-h1")?.textContent, "Heading");
    assert.equal(q(".rich-paragraph strong")?.textContent, "bold");
    assert.equal(q(".rich-paragraph em")?.textContent, "italic");
    assert.equal(q(".rich-inline-code")?.textContent, "inline");
    assert.equal(qa(".rich-list li").length, 2);
    assert.equal(q(".rich-code-pre")?.textContent, "const answer = 42;");
    assert.equal(qa(".rich-table th").length, 2);
    assert.equal(q(".rich-table td")?.textContent, "1");

    const link = q(".rich-link");
    assert.ok(link, "links render as anchors intercepted before navigation");
    assert.match(link.textContent, /docs/);
    assert.equal(link.getAttribute("rel"), "noopener noreferrer nofollow", "anchors are noopener-safe");
    assert.match(link.getAttribute("href") ?? "", /^https:\/\/example\.test\/a$/);
    // Remote images never become requests: they render as a placeholder card.
    const remoteCard = q(".rich-remote-image-card");
    assert.ok(remoteCard, "remote images render as a no-request placeholder");
    assert.match(remoteCard?.textContent ?? "", /alt text/);
    assert.equal(q(".msg-text img"), null, "remote markdown images never become image requests");
    assert.equal(q(".msg-text script"), null, "raw script tags are text, never DOM");
    assert.match(q(".msg-text")?.textContent ?? "", /<script>alert\(1\)<\/script>/);
    assert.match(q(".msg-text")?.textContent ?? "", /<img src=x onerror=alert\(1\)>/);
    assert.ok(button("Copy reply"), "assistant replies expose a copy control");
    assert.ok(button("Copy"), "fenced code exposes its own copy control");
  });
});

test("copy controls report success only after writeText resolves, and report rejection", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    const reply = "Copy **this** exactly.";
    resetChat(bundle, {
      entries: [{ id: 1, ts: 1, kind: "assistant", text: reply, calls: [] }],
    });
    await mountChat(bundle);

    let copied = null;
    setClipboard(dom, async (value) => { copied = value; });
    button("Copy reply").click();
    await until("successful copy state", () => assert.equal(button("Copied")?.textContent, "Copied"));
    assert.equal(copied, reply, "the original Markdown source is copied, not rendered text");

    setClipboard(dom, async () => { throw new Error("permission denied"); });
    button("Copied").click();
    await until("failure state", () => assert.equal(button("Copy failed")?.textContent, "Copy failed"));
    assert.match(button("Copy failed").getAttribute("aria-label"), /permission denied/);
    assert.doesNotMatch(q(".msg-actions")?.textContent ?? "", /\bCopied\b/, "no stale success");
  });
});

test("code-block copy copies the fenced source and reports its own failure", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    const code = "const x = 1;\nconsole.log(x);";
    resetChat(bundle, {
      entries: [{
        id: 3,
        ts: 3,
        kind: "assistant",
        text: `Example:\n\n\`\`\`js\n${code}\n\`\`\``,
        calls: [],
      }],
    });
    await mountChat(bundle);

    let copied = null;
    setClipboard(dom, async (value) => { copied = value; });
    const codeButton = () => qa(".rich-code-block .rich-mini-btn").find((b) => /^(Copy|Copied|Copy failed)$/.test(b.textContent ?? ""));
    codeButton().click();
    await until("code copied", () => assert.equal(codeButton()?.textContent, "Copied"));
    assert.equal(copied, code, "the fenced source is copied without the fence markers");

    setClipboard(dom, async () => { throw new Error("clipboard denied"); });
    codeButton().click();
    await until("code copy failure", () => assert.equal(codeButton()?.textContent, "Copy failed"));
    assert.match(codeButton().getAttribute("aria-label") ?? "", /copy failed/i);
  });
});

test("tool arguments and output are bounded with an explicit full-content expansion", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const args = { blob: "a".repeat(1200) };
    const output = "b".repeat(6000);
    resetChat(bundle, {
      entries: [{
        id: 2,
        ts: 2,
        kind: "tool_calls",
        text: "",
        calls: [{
          id: "call-1",
          tool: "run_command",
          args,
          status: "ok",
          output,
        }],
      }],
    });
    await mountChat(bundle);

    const argsText = JSON.stringify(args, null, 1);
    assert.equal(q(".tool-args")?.textContent.length, 400, "the collapsed argument view is bounded");
    assert.equal(q(".tool-out")?.textContent.length, 4000, "the collapsed output view is bounded");
    assert.match(q(".bounded-pre-note")?.textContent ?? "", /Showing the first 400 of .* arguments/);
    assert.match(qa(".bounded-pre-note")[1]?.textContent ?? "", /Showing the first 4,000 of .* output/);

    const expandArgs = qa(".bounded-pre").map((block) => block.querySelector("button")).find(Boolean);
    expandArgs.click();
    await until("arguments expanded", () => {
      assert.equal(q(".tool-args")?.textContent, argsText);
      assert.match(q(".bounded-pre-note")?.textContent ?? "", /Showing all .* arguments/);
    });

    const outputBlock = qa(".bounded-pre")[1];
    outputBlock.querySelector("button").click();
    await until("output expanded", () => {
      assert.equal(q(".tool-out")?.textContent, output);
      assert.match(qa(".bounded-pre-note")[1]?.textContent ?? "", /Showing all .* output/);
    });
  });
});

test("the stream preview labels the retained tail as the latest portion", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const stream = "A".repeat(6800) + "TAIL";
    resetChat(bundle, {
      agentState: "waiting_for_ai",
      providerSelected: "manual",
      streamText: stream,
    });
    await mountChat(bundle);

    const head = q(".stream-head")?.textContent ?? "";
    assert.match(head, /Latest 6,000 of 6,804 characters/);
    assert.doesNotMatch(head, /\bchars\b/);
    // The tail renders through the unified engine (not a bare <pre>): the
    // visible text is the retained tail and it ends with the newest chunk.
    const preview = q(".stream-block .rich-message")?.textContent ?? "";
    assert.ok(preview.length > 0, "the engine renders the streaming tail");
    assert.match(preview, /TAIL$/);
  });
});

// ---- 3Q-3b-2: verdict cards, approval hierarchy, bridge origin -------------

test("execution checks render as status cards, never as system chatter", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetChat(bundle, {
      entries: [
        { id: 10, ts: 10, kind: "system", text: "Execution check: verified against recorded file operations — delta.txt, notes.txt", calls: [] },
        { id: 11, ts: 11, kind: "system", text: "Execution check: verified — a.txt; unverified (no successful write recorded) — b.txt.", calls: [] },
        { id: 12, ts: 12, kind: "system", text: "Execution check: no successful write recorded for example.py — claim(s) unverified.", calls: [] },
        { id: 13, ts: 13, kind: "system", text: "Checkpoint created", calls: [] },
      ],
    });
    await mountChat(bundle);

    assert.equal(qa(".verdict-card").length, 3, "only execution checks become cards");
    assert.equal(qa(".verdict-verified").length, 1);
    assert.equal(qa(".verdict-partial").length, 1);
    assert.equal(qa(".verdict-unverified").length, 1);
    assert.deepEqual(qa(".verdict-badge").map((el) => el.textContent), ["Verified", "Partial", "Unverified"]);

    assert.match(q(".verdict-verified .verdict-paths.ok")?.textContent ?? "", /delta\.txt/);
    assert.match(q(".verdict-verified .verdict-paths.ok")?.textContent ?? "", /notes\.txt/);
    assert.match(q(".verdict-partial .verdict-paths.ok")?.textContent ?? "", /a\.txt/);
    assert.match(q(".verdict-partial .verdict-paths.bad")?.textContent ?? "", /b\.txt/);
    assert.match(q(".verdict-unverified .verdict-detail")?.textContent ?? "", /No successful file operation/);

    assert.equal(qa(".sys-row").length, 1, "unrelated system text keeps the plain row");
    assert.equal(q(".sys-row")?.textContent, "Checkpoint created");
  });
});

test("an approval card leads with an action summary and keeps the JSON in an expander", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__chatStub.calls.length = 0;
    resetChat(bundle, {
      agentState: "awaiting_approval",
      pendingCalls: [
        { id: "call-9", tool: "write_file", args: { path: "src/app.ts", content: "body" }, risk: "write" },
      ],
    });
    await mountChat(bundle);

    assert.match(q(".approval-sub")?.textContent ?? "", /Nothing runs before you submit/);
    assert.match(q(".approval-summary")?.textContent ?? "", /Write/);
    assert.match(q(".approval-target")?.textContent ?? "", /src\/app\.ts/);
    const json = q(".approval-json");
    assert.ok(json, "full arguments live in an expander");
    assert.equal(json.open, false, "the expander starts collapsed");
    assert.match(json.querySelector("pre")?.textContent ?? "", /"content": "body"/);
    assert.equal(q(".approval-item > pre"), null, "no visible raw JSON block remains");

    button("Approve").click();
    await until("choice recorded", () => assert.match(q(".approval-item")?.textContent ?? "", /pending submit/));
    assert.equal(globalThis.__chatStub.calls.length, 0, "choosing alone executes nothing");

    button("Submit decisions").click();
    await until("approval submitted", () =>
      assert.ok(globalThis.__chatStub.calls.some((call) => call.name === "approve")),
    );
    const submitted = globalThis.__chatStub.calls.find((call) => call.name === "approve");
    assert.deepEqual(submitted.args[0], [{ id: "call-9", approved: true }]);
  });
});

test("a browser-extension approval shows its site origin and stays distinct", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetChat(bundle, {
      bridgeApproval: {
        request_id: "req-1",
        tool: "read_file",
        risk: "read",
        site: "example.test",
        args: { path: "README.md" },
      },
    });
    await mountChat(bundle);

    assert.ok(q(".approval-card.bridge-approval"), "bridge approvals carry their own card class");
    assert.match(q(".approval-head")?.textContent ?? "", /browser extension request/);
    assert.equal(q(".origin-chip")?.textContent.trim(), "example.test");
    assert.match(q(".approval-origin")?.textContent ?? "", /not the agent/);
    assert.match(q(".approval-summary")?.textContent ?? "", /Read/);
    assert.match(q(".approval-target")?.textContent ?? "", /README\.md/);
  });
});

// 3Q-4A: an approval card must be operable with the keyboard alone. Every
// actionable control is a real <button> (so Tab reaches it and Enter/Space
// activate it), each choice exposes aria-pressed, and the submit gate cannot be
// reached while an item is still undecided.
test("approval decisions are keyboard-native buttons with pressed state and a submit gate", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__chatStub.calls.length = 0;
    resetChat(bundle, {
      agentState: "awaiting_approval",
      pendingCalls: [
        { id: "call-1", tool: "write_file", args: { path: "a.txt", content: "a" }, risk: "write" },
        { id: "call-2", tool: "read_file", args: { path: "b.txt" }, risk: "read" },
      ],
    });
    await mountChat(bundle);

    const card = q(".approval-card");
    assert.ok(card, "approval card rendered");
    const controls = [...card.querySelectorAll("button, [role='button'], [onclick]")];
    assert.ok(controls.length >= 4, "each item has approve and reject controls");
    assert.deepEqual(card.querySelectorAll("[role='button']").length, 0, "no fake buttons");
    assert.deepEqual(
      [...card.querySelectorAll("[onclick]")].filter((el) => el.tagName !== "BUTTON").length,
      0,
      "no click handler outside a button",
    );

    const approves = [...card.querySelectorAll("button")].filter((b) => b.textContent === "Approve");
    const rejects = [...card.querySelectorAll("button")].filter((b) => b.textContent === "Reject");
    assert.equal(approves.length, 2);
    assert.equal(rejects.length, 2);
    for (const control of [...approves, ...rejects]) {
      assert.equal(control.getAttribute("aria-pressed"), "false", "undecided reads as not pressed");
      assert.equal(control.disabled, false);
    }

    const submit = () => [...card.querySelectorAll("button")].find((b) => /Submit decisions/.test(b.textContent));
    assert.equal(submit().disabled, true, "submit is gated until every item is decided");
    assert.match(card.textContent, /Choose Approve or Reject for every item/);

    approves[0].click();
    await until("first item decided", () => assert.equal(approves[0].getAttribute("aria-pressed"), "true"));
    assert.equal(rejects[0].getAttribute("aria-pressed"), "false", "the two choices stay exclusive");
    assert.equal(submit().disabled, true, "one undecided item still blocks submit");

    rejects[1].click();
    await until("second item decided", () => assert.equal(rejects[1].getAttribute("aria-pressed"), "true"));
    assert.equal(submit().disabled, false, "submit enables once every item is decided");
    assert.equal(globalThis.__chatStub.calls.length, 0, "still nothing executed before submit");
  });
});
