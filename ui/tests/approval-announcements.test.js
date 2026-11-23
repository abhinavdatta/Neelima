// Phase 3Q-4B — screen-reader announcements for arriving approval requests.
//
// Two layers:
//   1. the pure sentence builder (what is said, and what must never be said),
//   2. the mounted announcer (when it speaks, and when it must stay silent).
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
const outdir = join(repoDir, ".tmp", "3q4b-announcer");

const buildOnce = async (name, entry, plugins = []) => {
  mkdirSync(outdir, { recursive: true });
  const outfile = join(outdir, `${name}.cjs`);
  await esbuild.build({
    stdin: { contents: entry, loader: "js", resolveDir: uiDir },
    absWorkingDir: uiDir,
    tsconfig: join(uiDir, "tsconfig.json"),
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    plugins,
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  return createRequire(import.meta.url)(outfile);
};

// ── 1. sentence builder ────────────────────────────────────────────────────
const text = await buildOnce("pure", `
export { approvalAnnouncementText, commandProgram, describeApproval } from "./src/approvalAnnouncements.ts";
`);

test("a single request is announced with its action and target", () => {
  assert.equal(
    text.approvalAnnouncementText([{ key: "call:1", tool: "write_file", args: { path: "hello.html" } }]),
    "Approval requested: Write hello.html. Focus the approval card to approve or reject.",
  );
});

test("a batch lists every request distinctly, in order", () => {
  const sentence = text.approvalAnnouncementText([
    { key: "call:1", tool: "write_file", args: { path: "hello.html" } },
    { key: "call:2", tool: "write_file", args: { path: "hello.md" } },
    { key: "call:3", tool: "read_file", args: { path: "README.md" } },
  ]);
  assert.match(sentence, /^3 approvals requested: /);
  assert.match(sentence, /Write hello\.html · Write hello\.md · Read README\.md/);
  assert.ok(sentence.indexOf("hello.html") < sentence.indexOf("hello.md"), "document order preserved");
});

test("a command is announced by program name, never by its full command line", () => {
  assert.equal(text.commandProgram("npm test -- --watch"), "npm");
  assert.equal(text.commandProgram("GITHUB_TOKEN=ghp_secret npm publish"), "npm");
  assert.equal(text.commandProgram("  \n  "), null);
  const sentence = text.approvalAnnouncementText([
    { key: "call:9", tool: "run_command", args: { command: "DEPLOY_KEY=abc123 ./deploy --prod" } },
  ]);
  assert.match(sentence, /Run command \./, "the program is named");
  assert.doesNotMatch(sentence, /abc123|DEPLOY_KEY|--prod/, "arguments and inline environment stay out");
});

test("no argument payload, and no unbounded target, reaches the announcement", () => {
  const content = "SECRET ".repeat(200);
  const sentence = text.approvalAnnouncementText([
    { key: "call:4", tool: "write_file", args: { path: "src/app.ts", content } },
  ]);
  assert.doesNotMatch(sentence, /SECRET/);
  assert.ok(sentence.length < 200, `announcement stays short: ${sentence.length} chars`);

  const long = text.approvalAnnouncementText([
    { key: "call:5", tool: "read_file", args: { path: "a/".repeat(200) } },
  ]);
  assert.ok(long.includes("…"), "a long target is ellipsised, not dumped");
  assert.ok(long.length < 260, "even a long path stays bounded");
});

test("an unknown tool still announces something actionable", () => {
  assert.equal(text.describeApproval("custom_tool", { thing: "x.txt" }), "custom_tool x.txt");
  assert.equal(text.describeApproval("read_file", {}), "Read");
  assert.equal(text.approvalAnnouncementText([]), "");
});

// ── 2. mounted announcer ───────────────────────────────────────────────────
const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
export const cmd = new Proxy({}, { get: () => () => Promise.resolve(null) });
export const listen = () => Promise.resolve(() => {});
`.trim(),
    }));
  },
};

const announcer = await buildOnce("mounted", `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { ApprovalAnnouncer } from "./src/components/ApprovalAnnouncer.tsx";
export { getState, setState } from "./src/store.ts";
export { h, render } from "preact";
`, [tauriStub]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(description, condition, timeoutMs = 2000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      await condition();
      return;
    } catch (error) {
      last = error;
    }
    await sleep(20);
  }
  throw new Error(`condition not met within ${timeoutMs}ms: ${description}${last ? ` — ${String(last)}` : ""}`);
}

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const key of ["document", "window", "Element", "Node", "HTMLElement", "CustomEvent", "KeyboardEvent", "MutationObserver", "requestAnimationFrame", "cancelAnimationFrame"]) {
    previous[key] = globalThis[key];
    try { globalThis[key] = dom.window[key]; } catch { previous[key] = undefined; }
  }
  globalThis.window = dom.window;
  try {
    await run(dom);
  } finally {
    try { announcer.render(null, dom.window.document.body); } catch { /* not mounted */ }
    await sleep(40);
    dom.window.document.body.innerHTML = "";
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

const slots = () => {
  const read = (name) => globalThis.document.querySelector(`[data-announcer="${name}"]`);
  const a = read("a");
  const b = read("b");
  return {
    a: a?.textContent ?? "",
    b: b?.textContent ?? "",
    filled: [a, b].filter((el) => (el?.textContent ?? "").length > 0).length,
  };
};

async function mountAnnouncer(state = {}) {
  const { ApprovalAnnouncer, setState, h, render } = announcer;
  setState({
    pendingCalls: [],
    bridgeApproval: null,
    entries: [],
    toasts: [],
    agentState: "idle",
    taskId: null,
    ...state,
  });
  render(h(ApprovalAnnouncer, null), globalThis.document.body);
  await until("live regions mounted", () => assert.equal(globalThis.document.querySelectorAll("[data-announcer]").length, 2));
  await sleep(50);
}

test("a newly pending approval is announced once, into a polite status region", async () => {
  await withDom(async () => {
    await mountAnnouncer();
    assert.equal(slots().filled, 0, "nothing announced before an approval exists");

    announcer.setState({ pendingCalls: [{ id: "c1", tool: "write_file", args: { path: "hello.html" }, risk: "write" }] });
    await until("arrival announced", () => assert.match(slots().a || slots().b, /Approval requested: Write hello\.html/));

    const region = globalThis.document.querySelector("[data-announcer='b'], [data-announcer='a']");
    assert.equal(region.getAttribute("role"), "status");
    assert.equal(region.getAttribute("aria-live"), "polite");
    assert.equal(region.getAttribute("aria-atomic"), "true");

    const first = slots();
    // A render for an unrelated reason must not repeat or rewrite the sentence.
    announcer.setState({ toasts: [{ id: 1, level: "info", text: "unrelated" }] });
    await sleep(50);
    assert.deepEqual(slots(), first, "no second announcement");
  });
});

test("choice changes and card expansion never re-announce", async () => {
  await withDom(async () => {
    await mountAnnouncer({
      pendingCalls: [{ id: "c1", tool: "write_file", args: { path: "hello.html" }, risk: "write" }],
    });
    await until("arrival announced", () => assert.match(slots().a || slots().b, /Approval requested/));
    const first = slots();

    // The card's Approve/Reject state is local component state; the announcer
    // only ever sees the identity of the pending batch. Rewriting that batch
    // (same ids) and toggling unrelated state must leave the region untouched.
    for (let i = 0; i < 3; i += 1) {
      announcer.setState({ pendingCalls: [{ id: "c1", tool: "write_file", args: { path: "hello.html" }, risk: "write" }] });
      announcer.setState({ agentState: "awaiting_approval" });
      await sleep(20);
    }
    assert.deepEqual(slots(), first, "interaction produces no new announcement");
  });
});

test("two identical-looking batches are both announced, using the other region", async () => {
  await withDom(async () => {
    await mountAnnouncer({
      pendingCalls: [{ id: "c1", tool: "write_file", args: { path: "hello.html" }, risk: "write" }],
    });
    await until("first announced", () => assert.match(slots().a || slots().b, /Write hello\.html/));
    const firstSlot = slots().a ? "a" : "b";

    announcer.setState({ pendingCalls: [] });
    await sleep(30);
    // Same tool and target, different call identity: the sentence is identical,
    // so only a different live region makes it a change the reader will speak.
    announcer.setState({ pendingCalls: [{ id: "c2", tool: "write_file", args: { path: "hello.html" }, risk: "write" }] });
    await until("second announced", () => {
      const state = slots();
      const other = firstSlot === "a" ? state.b : state.a;
      assert.match(other, /Write hello\.html/);
      assert.equal(state.filled, 1, "only one region carries the current message");
    });
  });
});

test("a browser-extension approval is announced once, by tool and target", async () => {
  await withDom(async () => {
    await mountAnnouncer({
      bridgeApproval: { request_id: "req-1", tool: "read_file", risk: "read", site: "example.test", args: { path: "README.md" } },
    });
    await until("bridge arrival announced", () => assert.match(slots().a || slots().b, /Read README\.md/));

    announcer.setState({ bridgeApproval: { ...announcer.getState().bridgeApproval } });
    await sleep(40);
    assert.equal(slots().filled, 1, "the same request id is never announced twice");
  });
});

test("a restored transcript with historical approvals announces nothing", async () => {
  await withDom(async () => {
    await mountAnnouncer({
      entries: [
        { id: 1, ts: 1, kind: "approval", text: "Approval required", calls: [{ id: "old", tool: "write_file", args: { path: "gone.txt" }, status: "approved", output: "" }] },
        { id: 2, ts: 2, kind: "assistant", text: "Done.", calls: [] },
      ],
      openTask: { id: "t1", title: "Old task", started_ms: 1, workspace: "ws", provider: "manual", status: "done", iterations: 1 },
    });
    await sleep(80);
    assert.deepEqual(slots(), { a: "", b: "", filled: 0 }, "history is not a live arrival");
  });
});
