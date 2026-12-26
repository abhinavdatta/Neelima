// Mounted coverage for the reference-aligned Tasks and Search pages. The real
// components and store are bundled; only the Tauri command module is stubbed,
// so the tests exercise filtering, selection and the persisted-entry timeline.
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
const outdir = join(uiDir, "..", ".tmp", "tasks-search-redesign");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const mounted = [];

globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
const persistentGlobals = new Set(["requestAnimationFrame", "cancelAnimationFrame"]);

const stubPlugin = {
  name: "tasks-search-stubs",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__viewStub = g.__viewStub ?? { entriesById: {}, search: [] };
export const cmd = {
  historyTasks: () => Promise.resolve(g.__viewStub.tasks ?? []),
  historyOpen: (id) => Promise.resolve(g.__viewStub.entriesById?.[id] ?? []),
  historyConversation: (id) => Promise.resolve(g.__viewStub.conversations?.[id] ?? { tasks: [], entries: [] }),
  searchTasks: (q) => Promise.resolve(g.__viewStub.search ?? []),
};
export const listen = () => Promise.resolve(() => {});
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { TasksPane } from "./src/components/TasksPane.tsx";
export { SearchPane } from "./src/components/SearchPane.tsx";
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
    plugins: [stubPlugin],
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => [...globalThis.document.querySelectorAll(selector)];
const text = () => globalThis.document.body.textContent ?? "";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(description, condition, timeoutMs = 1500) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const result = condition();
      if (result) return result;
    } catch {
      /* retry */
    }
    await sleep(15);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  dom.window.requestAnimationFrame = (cb) => dom.window.setTimeout(() => cb(Date.now()), 0);
  dom.window.cancelAnimationFrame = (id) => dom.window.clearTimeout(id);
  const previous = {};
  for (const key of ["document", "window", "Node", "Element", "HTMLElement", "getComputedStyle", "Event", "KeyboardEvent"]) {
    previous[key] = globalThis[key];
    globalThis[key] = dom.window[key];
  }
  globalThis.window = dom.window;
  try {
    await run(dom);
  } finally {
    for (const root of mounted.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* detached */ }
      root.remove();
    }
    dom.window.document.body.innerHTML = "";
    dom.window.close();
    for (const key of Object.keys(previous)) {
      if (persistentGlobals.has(key)) continue;
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

const tasks = [
  {
    id: "a".repeat(32),
    title: "Alpha task",
    started_ms: 1_700_000_000_000,
    ended_ms: 1_700_000_200_000,
    workspace: "C:/work/alpha",
    provider: "manual",
    status: "done",
    iterations: 2,
  },
  {
    id: "b".repeat(32),
    title: "Beta task",
    started_ms: 1_700_000_100_000,
    workspace: "C:/work/beta",
    provider: "api:openai",
    status: "cancelled",
    iterations: 1,
  },
];

const entriesFor = (id) => [{
  id: 1,
  ts: 10,
  kind: "tool_calls",
  text: "",
  calls: [{
    id: `call-${id.slice(0, 4)}`,
    tool: "read_file",
    args: { path: "notes.txt" },
    status: "ok",
    output: "hello",
    started_ms: 1_700_000_001_000,
    duration_ms: 120,
    exit_code: null,
  }],
}];

// Conversation reads keyed by conversation id. These records carry no
// conversation_id, so each record IS its own conversation (conversations.ts
// falls back to the record id).
const conversations = {
  [tasks[0].id]: { tasks: [tasks[0]], entries: entriesFor(tasks[0].id) },
  [tasks[1].id]: { tasks: [tasks[1]], entries: entriesFor(tasks[1].id) },
};

function mount(Component, state) {
  const bundle = bundleMod;
  bundle.setState({
    entries: [],
    openTask: null,
    taskId: null,
    tasks,
    commandChunks: {},
    ...state,
  });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mounted.push(root);
  bundle.render(bundle.h(Component, null), root);
}

test("Tasks page lists conversations, selects the newest and renders its execution timeline", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__viewStub = {
      tasks,
      conversations,
      search: [],
    };
    mount(bundle.TasksPane);

    await until("both conversations render", () => qa(".task-list-row").length === 2);
    // Rows sort by LAST ACTIVITY: Alpha ended later, so it leads even though
    // Beta started after it.
    assert.deepEqual(qa(".task-list-row strong").map((el) => el.textContent), ["Alpha task", "Beta task"]);
    await until("newest conversation becomes current", () => q(".task-list-row.active strong"));
    assert.equal(q(".task-list-row.active strong").textContent, "Alpha task");
    await until("timeline renders", () => qa(".timeline-step").length === 1);
    assert.match(text(), /read_file/);
    assert.match(text(), /notes\.txt/);
    assert.match(text(), /Completed/);
    assert.match(text(), /Interrupted/);
  });
});

test("Tasks filtering narrows the list and can be cleared", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__viewStub = {
      tasks,
      conversations,
      search: [],
    };
    mount(bundle.TasksPane);
    await until("conversations render", () => qa(".task-list-row").length === 2);

    const filter = q('[aria-label="Filter task history"]');
    filter.value = "beta";
    filter.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
    await until("only beta remains", () => qa(".task-list-row").length === 1);
    assert.equal(q(".task-list-row strong").textContent, "Beta task");

    filter.value = "gamma";
    filter.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
    await until("no rows match", () => qa(".task-list-row").length === 0);
    const clear = qa("button").find((button) => button.textContent.trim() === "Clear filters");
    assert.ok(clear, "filtered-empty state offers a clear action");
    clear.click();
    await until("filter clears", () => qa(".task-list-row").length === 2);
  });
});

test("Search page filters by title or workspace without changing the backend command", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    globalThis.__viewStub = { tasks, entriesById: {}, search: [] };
    mount(bundle.SearchPane);
    await until("all tasks start visible", () => qa(".result-row").length === 2);

    const input = q('[aria-label="Search task titles"]');
    input.value = "alpha task";
    input.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
    await until("title filter narrows", () => qa(".result-row").length === 1);
    assert.equal(q(".result-row strong").textContent, "Alpha task");

    const workspace = qa(".segmented button").find((button) => button.textContent.trim() === "Workspace");
    workspace.click();
    await until("workspace filter owns the query", () => qa(".result-row").length === 0);
    assert.match(text(), /No tasks match this filter/);
  });
});
