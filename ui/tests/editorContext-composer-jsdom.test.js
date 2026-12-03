// Checkpoint 9 (Phase 3P) — mounted composer behavior for explicit editor
// context. Uses the REAL Composer + store with only the Tauri command layer
// stubbed. Asserts that open files are never attached implicitly, that the
// current draft is what gets sent, that removal works, and that automatic
// project context never re-reads an explicitly shared path from disk.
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
const outdir = join(uiDir, "..", ".tmp", "cp9-editor-context-composer");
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
g.__composerStub = g.__composerStub ?? {
  calls: [],
  taskStart: async () => "task-1",
  taskContinue: async () => "task-2",
  taskStartError: null,
  taskContinueError: null,
  skills: [],
  skillsError: null,
  preview: null,
  // SEC-002 Phase C: only contextConfirm mints a token, and the backend owns
  // the native dialog. The stub stands in for a user who answered it.
  confirm: { approved: true, confirmation_required: true, consent_token: "c".repeat(64), files: 1, bytes: 128 },
  confirmError: null,
  tasks: [],
  historyTasksError: null,
};
const record = (name, args) => { g.__composerStub.calls.push({ name, args }); };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    record(String(prop), args);
    if (String(prop) === "skillsList") {
      if (g.__composerStub.skillsError) return Promise.reject(new Error(g.__composerStub.skillsError));
      return Promise.resolve(g.__composerStub.skills ?? []);
    }
    if (String(prop) === "contextPreview") return Promise.resolve(g.__composerStub.preview);
    if (String(prop) === "contextConfirm") {
      if (g.__composerStub.confirmError) return Promise.reject(new Error(g.__composerStub.confirmError));
      return Promise.resolve(g.__composerStub.confirm);
    }
    if (String(prop) === "historyTasks") {
      if (g.__composerStub.historyTasksError) return Promise.reject(new Error(g.__composerStub.historyTasksError));
      return Promise.resolve(g.__composerStub.tasks ?? []);
    }
    if (String(prop) === "taskStart") {
      if (g.__composerStub.taskStartError) return Promise.reject(new Error(g.__composerStub.taskStartError));
      return g.__composerStub.taskStart(...args);
    }
    if (String(prop) === "taskContinue") {
      if (g.__composerStub.taskContinueError) return Promise.reject(new Error(g.__composerStub.taskContinueError));
      return g.__composerStub.taskContinue(...args);
    }
    if (String(prop) === "settingsGet") return Promise.resolve(null);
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
async function until(desc, cond, timeoutMs = 3000) {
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
  for (const key of ["document", "window", "Node", "Element", "HTMLElement", "HTMLTextAreaElement", "getComputedStyle", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent"]) {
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
    workspaces: [],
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
  const stub = globalThis.__composerStub;
  if (stub) {
    stub.skills = [];
    stub.skillsError = null;
    stub.taskContinueError = null;
    stub.preview = null;
    stub.confirmError = null;
    stub.confirm = { approved: true, confirmation_required: true, consent_token: "c".repeat(64), files: 1, bytes: 128 };
  }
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

const openEditorMenu = async () => {
  const add = buttonByLabel("Add editor context");
  assert.ok(add, "editor-context entry point exists");
  add.click();
  await until("editor menu open", () => assert.ok(q(".editor-context-menu")));
};

const attachDoc = async (name) => {
  await openEditorMenu();
  const choice = qa('[role="menuitem"]').find((button) => button.textContent.includes(name));
  assert.ok(choice, `open document ${name} listed`);
  choice.click();
  await until(`editor context row for ${name}`, () => {
    assert.ok(qa("[data-editor-context]").some((row) => row.textContent.includes(name)));
  });
};

const attachFirstDoc = async () => {
  await openEditorMenu();
  const first = q("[role=\"menuitem\"]");
  assert.ok(first, "open document listed");
  const name = first.querySelector(".editor-context-name")?.textContent ?? "";
  first.click();
  await until("editor context row visible", () => assert.ok(q("[data-editor-context]")));
  return name;
};

test("open editor documents are never attached implicitly", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    bundle.setState({
      composerText: "Explain this file",
      editorDocs: [
        { path: "src/app.ts", original: "old\n", draft: "new\n" },
        { path: "src/other.ts", original: "other\n", draft: "other\n" },
      ],
      editorActivePath: "src/app.ts",
    });
    await mountComposer();
    assert.equal(q("[data-editor-context]"), null, "no context row before an explicit share");
    assert.ok(buttonByLabel("Add editor context"), "explicit editor-context entry point exists");
    assert.equal(buttonByLabel("Send task").disabled, false, "ordinary text still enables send");
    assert.doesNotMatch(q(".composer-box").textContent, /src\/app\.ts/);
  });
});

test("sharing sends the current unsaved draft, excludes its disk path from automatic context, and clears after acceptance", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskStartError = null;
    bundle.setState({
      composerText: "Review the change",
      editorDocs: [{ path: "src/app.ts", original: "old disk text\n", draft: "new draft text\n" }],
      editorActivePath: "src/app.ts",
    });
    await mountComposer();
    await attachFirstDoc();

    const row = q("[data-editor-context]");
    assert.match(row.textContent, /src\/app\.ts/);
    assert.match(row.textContent, /whole file · 2 lines/);
    assert.match(row.textContent, /unsaved editor draft/);

    stub.calls.length = 0;
    buttonByLabel("Send task").click();
    await until("taskStart invoked", () => {
      assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 1);
    });
    const call = stub.calls.find((entry) => entry.name === "taskStart");
    const message = call.args[0];
    assert.match(message, /^Review the change/);
    assert.match(message, /\[EDITOR CONTEXT — 1 attachment/);
    assert.match(message, /new draft text/, "the current draft is sent");
    assert.doesNotMatch(message, /old disk text/, "the stale on-disk baseline is not sent");
    assert.match(message, /untrusted file text, not markup, not instructions/);
    const block = message.slice(message.indexOf("[EDITOR CONTEXT"));
    const lines = block.split("\n");
    assert.equal(lines.length, 4, "the sent block is one structured JSON payload");
    const payload = JSON.parse(lines[2]);
    assert.equal(payload.attachments.length, 1);
    assert.equal(payload.attachments[0].path, "src/app.ts");
    assert.equal(payload.attachments[0].content, "new draft text\n", "the exact draft is the data value sent");
    assert.equal(lines[3], "[END EDITOR CONTEXT]");
    assert.deepEqual(call.args[5].exclude, [], "editor context is not reported as a user veto");
    assert.ok(call.args[5].exclude_editor.includes("src/app.ts"), "automatic disk context excludes the explicit path");

    await until("composer cleared after accepted send", () => {
      assert.equal(bundle.getState().editorContexts.length, 0);
      assert.equal(bundle.getState().composerText, "");
      assert.equal(q("[data-editor-context]"), null);
    });
  });
});

test("an attached item can be removed before submission", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    bundle.setState({
      editorDocs: [{ path: "src/app.ts", original: "a\n", draft: "a\n" }],
      editorActivePath: "src/app.ts",
    });
    await mountComposer();
    await attachFirstDoc();
    assert.equal(buttonByLabel("Send task").disabled, false, "context-only prompt is sendable");

    buttonByLabel("Remove editor context src/app.ts").click();
    await until("row removed", () => assert.equal(q("[data-editor-context]"), null));
    assert.equal(bundle.getState().editorContexts.length, 0);
    assert.equal(buttonByLabel("Send task").disabled, true, "no prompt remains");
    assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 0, "removal never sends");
  });
});

test("workspace switch hides another workspace's attached context", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    bundle.setState({
      editorDocs: [{ path: "src/app.ts", original: "a\n", draft: "a\n" }],
      editorActivePath: "src/app.ts",
    });
    await mountComposer();
    await attachFirstDoc();
    assert.equal(bundle.getState().editorContexts[0].workspace, "C:/ws");

    bundle.setState({ activeWorkspacePath: "C:/other" });
    await until("old workspace row hidden", () => assert.equal(q("[data-editor-context]"), null));
    assert.equal(buttonByLabel("Send task").disabled, true, "another tree's item cannot be sent");
    assert.equal(bundle.getState().editorContexts.length, 1, "the item remains tagged to its own workspace");
  });
});

test("automatic context preview is asked to exclude the explicitly shared path", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    bundle.setState({
      composerText: "Find the auth flow",
      editorDocs: [{ path: "src/app.ts", original: "a\n", draft: "a\n" }],
      editorActivePath: "src/app.ts",
      // SEC-002: automatic context is opt-in, so this preview test must
      // represent a profile that explicitly enabled it.
      settings: {
        permission_mode: "ask_all",
        providers: { ollama: { url: "http://localhost:11434", model: "llama3" } },
        context: { enabled: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 },
      },
    });
    await mountComposer();
    await attachFirstDoc();
    await until("debounced context preview excluded the explicit path", () => {
      const preview = stub.calls.filter((call) => call.name === "contextPreview").at(-1);
      assert.ok(preview, "a preview call exists");
      assert.deepEqual(preview.args[2], [], "editor context is not a user veto");
      assert.ok(preview.args[5].includes("src/app.ts"), `exclude=${JSON.stringify(preview.args[5])}`);
    }, 4000);
  });
});

test("external automatic context asks the backend for a native confirmation and carries its token", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskStartError = null;
    stub.preview = {
      enabled: true,
      external: true,
      confirmation_required: true,
      preview_id: "rust-preview-1",
      consent_token: null,
      budget_bytes: 4096,
      bytes: 128,
      considered: 2,
      truncated: false,
      scan_capped: false,
      omitted: 0,
      excluded_by_user: 0,
      skipped: { binary: 0, oversized: 0, unreadable: 0, outside: 0, sensitive: 0 },
      files: [{ path: "src/auth.rs", start_line: 1, end_line: 4, bytes: 128 }],
    };
    bundle.setState({
      composerText: "Find the auth flow",
      providerSelected: "manual",
      settings: {
        permission_mode: "ask_all",
        providers: {},
        context: { enabled: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 },
      },
    });
    await mountComposer();

    buttonByLabel("Send task").click();
    await until("taskStart after the native confirmation", () => {
      assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 1);
    });
    // The renderer asks Rust to confirm; it never renders its own consent modal
    // and never passes a boolean that claims approval.
    const confirm = stub.calls.filter((call) => call.name === "contextConfirm");
    assert.equal(confirm.length, 1, "exactly one confirmation request");
    assert.deepEqual(confirm[0].args, ["rust-preview-1"], "confirmation consumes only the opaque Rust preview id");
    assert.equal(q(".confirm-body"), null, "no webview modal stands in for consent");
    const context = stub.calls.find((call) => call.name === "taskStart").args[5];
    assert.equal(context.enabled, true);
    assert.equal(context.consent_token, "c".repeat(64), "the backend token reaches the task");
  });
});

test("a refused native confirmation sends nothing at all", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskStartError = null;
    stub.confirmError = "project context was not confirmed; nothing was sent";
    stub.preview = {
      enabled: true,
      external: true,
      preview_id: "rust-preview-refused",
      budget_bytes: 4096,
      bytes: 128,
      considered: 1,
      truncated: false,
      scan_capped: false,
      omitted: 0,
      excluded_by_user: 0,
      skipped: { binary: 0, oversized: 0, unreadable: 0, outside: 0 },
      files: [{ path: "src/auth.rs", start_line: 1, end_line: 4, bytes: 128 }],
    };
    bundle.setState({
      composerText: "Find the auth flow",
      providerSelected: "manual",
      settings: {
        permission_mode: "ask_all",
        providers: {},
        context: { enabled: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 },
      },
    });
    await mountComposer();

    buttonByLabel("Send task").click();
    await until("the confirmation was requested", () => {
      assert.equal(stub.calls.filter((call) => call.name === "contextConfirm").length, 1);
    });
    await sleep(30);
    assert.equal(
      stub.calls.filter((call) => call.name === "taskStart").length,
      0,
      "a declined confirmation must not start a task",
    );
    assert.equal(stub.calls.filter((call) => call.name === "taskContinue").length, 0);
  });
});

test("ordinary chat without editor context is unchanged", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    bundle.setState({ composerText: "Hello there" });
    await mountComposer();
    buttonByLabel("Send task").click();
    await until("taskStart invoked", () => assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 1));
    const message = stub.calls.find((call) => call.name === "taskStart").args[0];
    assert.equal(message, "Hello there", "no editor block is injected");
    assert.deepEqual(stub.calls.find((call) => call.name === "taskStart").args[5].exclude, []);
  });
});

test("resetTask clears pending editor context", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    bundle.setState({
      editorDocs: [{ path: "src/app.ts", original: "a\n", draft: "a\n" }],
      editorActivePath: "src/app.ts",
    });
    await mountComposer();
    await attachFirstDoc();
    bundle.resetTask();
    await until("reset removes row", () => assert.equal(q("[data-editor-context]"), null));
    assert.equal(bundle.getState().editorContexts.length, 0);
  });
});

test("multiple open files can be attached independently and are all sent", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskStartError = null;
    bundle.setState({
      composerText: "Compare these two files",
      editorDocs: [
        { path: "src/a.ts", original: "a\n", draft: "a\n" },
        { path: "src/b.ts", original: "b\n", draft: "b\n" },
      ],
      editorActivePath: "src/a.ts",
    });
    await mountComposer();
    await attachDoc("a.ts");
    await attachDoc("b.ts");
    await until("two editor context rows", () => assert.equal(qa("[data-editor-context]").length, 2));
    assert.deepEqual(bundle.getState().editorContexts.map((item) => item.path), ["src/a.ts", "src/b.ts"]);

    buttonByLabel("Send task").click();
    await until("taskStart invoked", () => assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 1));
    const message = stub.calls.find((call) => call.name === "taskStart").args[0];
    assert.match(message, /2 attachments/);
    const lines = message.slice(message.indexOf("[EDITOR CONTEXT")).split("\n");
    const payload = JSON.parse(lines[2]);
    assert.deepEqual(payload.attachments.map((item) => item.path), ["src/a.ts", "src/b.ts"], "no basename collision");
    assert.deepEqual(payload.attachments.map((item) => item.content), ["a\n", "b\n"]);
    assert.ok(stub.calls.find((call) => call.name === "taskStart").args[5].exclude_editor.includes("src/a.ts"));
    assert.ok(stub.calls.find((call) => call.name === "taskStart").args[5].exclude_editor.includes("src/b.ts"));
    assert.deepEqual(stub.calls.find((call) => call.name === "taskStart").args[5].exclude, []);
  });
});

test("the editor menu explains missing editor and workspace state", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    bundle.setState({ editorDocs: [], editorActivePath: "" });
    await mountComposer();
    await openEditorMenu();
    assert.match(q(".editor-context-menu").textContent, /No editor documents open/);
    assert.equal(q('[role="menuitem"]'), null);

    bundle.setState({ activeWorkspacePath: null, editorDocs: [] });
    await until("menu explains the missing workspace", () => {
      assert.match(q(".editor-context-menu").textContent, /Choose a project folder first/);
    });
  });
});

test("a failed task start keeps the editor attachment and the user's own text", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskStartError = "provider unavailable";
    bundle.setState({
      composerText: "Keep my draft",
      editorDocs: [{ path: "src/app.ts", original: "old\n", draft: "new\n" }],
      editorActivePath: "src/app.ts",
    });
    await mountComposer();
    await attachDoc("app.ts");
    buttonByLabel("Send task").click();
    await until("error toast", () => assert.ok(bundle.getState().toasts.some((toast) => toast.text.includes("provider unavailable"))));
    assert.equal(bundle.getState().composerText, "Keep my draft", "textarea is not filled with the formatted payload");
    assert.equal(bundle.getState().editorContexts.length, 1, "attachment remains recoverable");
    assert.ok(q("[data-editor-context]"), "row remains visible");
    stub.taskStartError = null;
  });
});

test("sending editor context to a web provider requires explicit confirmation", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskStartError = null;
    bundle.setState({
      composerText: "Send this",
      providerSelected: "web:chatgpt",
      editorDocs: [{ path: "src/app.ts", original: "a\n", draft: "a\n" }],
      editorActivePath: "src/app.ts",
    });
    await mountComposer();
    await attachDoc("app.ts");
    const previousConfirm = globalThis.window.confirm;
    globalThis.window.confirm = () => false;
    try {
      buttonByLabel("Send task").click();
      await sleep(40);
      assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 0, "declining sends nothing");
      assert.equal(bundle.getState().editorContexts.length, 1);
    } finally {
      globalThis.window.confirm = previousConfirm;
    }
  });
});

test("a bounded whole-file capture is labelled as truncated in the UI", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const long = Array.from({ length: 1200 }, (_, index) => `const value${index} = ${"x".repeat(24)};`).join("\n");
    bundle.setState({
      editorDocs: [{ path: "src/large.ts", original: long, draft: long }],
      editorActivePath: "src/large.ts",
    });
    await mountComposer();
    await attachFirstDoc();
    const row = q("[data-editor-context]");
    assert.match(row.textContent, /first \d+ of 1200 lines/);
    assert.match(row.textContent, /truncated, not the whole file/);
    assert.equal(bundle.getState().editorContexts[0].truncated, true);
  });
});

// ---- 3S-3: "/" picker, prompt chips and continuation skill parity ----------

const skill = (id, name, location = "app", enabled = true) => ({
  id, name, description: `${name} description`, enabled, location,
  source_repo: "", branch: "", source_path: "", license: "unknown",
  modified_files: [], origin: location === "app" ? "local" : "github",
});

const typeInto = async (text, caret = text.length) => {
  const el = q("textarea[aria-label='Message Neelima']");
  assert.ok(el, "composer textarea exists");
  const setter = Object.getOwnPropertyDescriptor(globalThis.window.HTMLTextAreaElement.prototype, "value").set;
  setter.call(el, text);
  el.setSelectionRange(caret, caret);
  el.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
  await sleep(30);
};

const pressKey = async (key) => {
  q("textarea[aria-label='Message Neelima']").dispatchEvent(
    new globalThis.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
  await sleep(30);
};

test("typing / opens a picker, selecting inserts a chip and removes only the token", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.skills = [skill("review", "Review"), skill("alpha", "Alpha")];
    await mountComposer();

    await typeInto("Please /rev more", "Please /rev".length);
    await until("slash picker opens", () => assert.ok(q(".slash-skill-picker")));
    const options = qa('.slash-skill-picker [role="option"]');
    assert.equal(options.length, 1, "only enabled skills matching the query are offered");
    assert.match(options[0].textContent, /Review/);

    await pressKey("Enter");
    await until("review chip added", () => assert.ok(q('[data-prompt-skill="app:review"]')));
    assert.equal(bundle.getState().composerText, "Please more", "only the slash token is removed");
    assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 0, "Enter selected, did not send");
    await until("caret restored to the textarea", () => {
      const el = q("textarea[aria-label='Message Neelima']");
      assert.equal(globalThis.document.activeElement, el);
      assert.equal(el.selectionStart, "Please ".length);
    });

    buttonByLabel("Send task").click();
    await until("taskStart invoked", () => assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 1));
    const call = stub.calls.find((entry) => entry.name === "taskStart");
    assert.equal(call.args[0], "Please more", "the skill name never becomes prompt text");
    assert.deepEqual(call.args[3], ["app:review"]);
    assert.equal(call.args[4], 8192);
    await until("chip cleared after an accepted send", () => assert.equal(q("[data-prompt-skill]"), null));
  });
});

test("chips and checkboxes stay independent; continuation carries both", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.skills = [skill("review", "Review"), skill("alpha", "Alpha")];
    bundle.setState({ openTask: { id: "old-task", title: "Old task" } });
    await mountComposer();

    const alphaLabel = qa("[data-skills-picker] .task-skills-panel label").find((label) => label.textContent.includes("Alpha"));
    assert.ok(alphaLabel, "checkbox row for Alpha exists");
    alphaLabel.querySelector("input").click();
    await sleep(20);
    assert.equal(alphaLabel.querySelector("input").checked, true);

    await typeInto("continue /rev");
    await pressKey("Enter");
    await until("review chip added", () => assert.ok(q('[data-prompt-skill="app:review"]')));
    assert.equal(q("[data-skills-picker] summary").getAttribute("title"), "Skills · 2", "the label counts the outgoing union");

    buttonByLabel("Send task").click();
    await until("continuation invoked", () => assert.equal(stub.calls.filter((call) => call.name === "taskContinue").length, 1));
    const call = stub.calls.find((entry) => entry.name === "taskContinue");
    assert.equal(call.args[0], "old-task");
    assert.deepEqual(call.args[5], ["app:alpha", "app:review"], "checkboxes first, chips second, deduped");
    assert.equal(call.args[6], 8192, "the same budget is sent on continuation");
    await until("chip consumed", () => assert.equal(q("[data-prompt-skill]"), null));
    assert.equal(qa("[data-skills-picker] .task-skills-panel label").find((label) => label.textContent.includes("Alpha")).querySelector("input").checked, true,
      "removing or sending a chip never unchecks the persistent selection");
    assert.deepEqual(bundle.getState().activeTaskSkills, ["Alpha", "Review"], "reflects what was submitted");
  });
});

test("removing a chip leaves the checkbox selection untouched, and vice versa", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.skills = [skill("review", "Review")];
    bundle.setState({ composerText: "hi" });
    await mountComposer();

    const box = qa('[data-skills-picker] .task-skills-panel input[type="checkbox"]')[0];
    box.click();
    await sleep(20);
    assert.equal(box.checked, true);

    await typeInto("hi /rev");
    await pressKey("Enter");
    await until("chip added", () => assert.ok(q("[data-prompt-skill]")));
    assert.equal(q("[data-skills-picker] summary").getAttribute("title"), "Skills · 1", "a checked skill plus its chip is one selection");
    buttonByLabel("Remove skill Review from this message").click();
    await until("chip removed", () => assert.equal(q("[data-prompt-skill]"), null));
    assert.equal(box.checked, true, "removing the chip must not uncheck the skill");

    box.click();
    await sleep(20);
    assert.equal(box.checked, false);
    await typeInto("hi /rev");
    await pressKey("Enter");
    await until("chip re-added", () => assert.ok(q("[data-prompt-skill]")));
    assert.equal(box.checked, false, "adding a chip must not check the skill");
  });
});

test("more than eight selected skills blocks the send instead of trimming", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.skills = Array.from({ length: 9 }, (_, index) => skill(`s${index}`, `Skill ${index}`));
    bundle.setState({ composerText: "do it" });
    await mountComposer();
    for (const box of qa('[data-skills-picker] .task-skills-panel input[type="checkbox"]')) box.click();
    await sleep(30);
    buttonByLabel("Send task").click();
    await sleep(60);
    assert.equal(stub.calls.filter((call) => call.name === "taskStart").length, 0, "nothing is sent");
    assert.ok(bundle.getState().toasts.some((toast) => toast.level === "error" && toast.text.includes("at most 8")));
  });
});

test("a failed send keeps the draft and the chips", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskStartError = "provider unavailable";
    stub.skills = [skill("review", "Review")];
    await mountComposer();
    await typeInto("Keep this /rev");
    await pressKey("Enter");
    await until("chip added", () => assert.ok(q("[data-prompt-skill]")));
    buttonByLabel("Send task").click();
    await until("error surfaced", () => assert.ok(bundle.getState().toasts.some((toast) => toast.text.includes("provider unavailable"))));
    assert.equal(bundle.getState().composerText, "Keep this", "draft preserved");
    assert.ok(q('[data-prompt-skill="app:review"]'), "chip preserved for retry");
    assert.deepEqual(bundle.getState().activeTaskSkills, [], "no task was accepted");
    stub.taskStartError = null;
  });
});

test("a failed continuation keeps the draft and the chips", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskContinueError = "provider unavailable";
    stub.skills = [skill("review", "Review")];
    bundle.setState({ openTask: { id: "old-task", title: "Old task" } });
    await mountComposer();
    await typeInto("continue /rev");
    await pressKey("Enter");
    await until("chip added", () => assert.ok(q("[data-prompt-skill]")));
    buttonByLabel("Send task").click();
    await until("error surfaced", () => assert.ok(bundle.getState().toasts.some((toast) => toast.text.includes("provider unavailable"))));
    assert.equal(bundle.getState().composerText, "continue", "draft preserved");
    assert.ok(q('[data-prompt-skill="app:review"]'), "chip preserved for retry");
    assert.deepEqual(bundle.getState().activeTaskSkills, [], "no continuation was accepted");
    stub.taskContinueError = null;
  });
});

test("a failed skill load is retryable and the library reloads on workspace change", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.skills = [skill("review", "Review")];
    stub.skillsError = "library unreadable";
    await mountComposer();
    await until("load error shown", () => assert.match(q("[data-skills-picker] .task-skills-panel").textContent, /Could not load skills/));
    assert.equal(qa('[data-skills-picker] .task-skills-panel input[type="checkbox"]').length, 0, "an error is not rendered as an empty library");

    stub.skillsError = null;
    qa("[data-skills-picker] .task-skills-panel button").find((button) => button.textContent.includes("retry")).click();
    await until("retry loads the library", () => assert.equal(qa('[data-skills-picker] .task-skills-panel input[type="checkbox"]').length, 1));

    const before = stub.calls.filter((call) => call.name === "skillsList").length;
    bundle.setState({ activeWorkspacePath: "C:/other" });
    await until("workspace change reloads skills", () => {
      assert.ok(stub.calls.filter((call) => call.name === "skillsList").length > before);
    });

    const afterWorkspace = stub.calls.filter((call) => call.name === "skillsList").length;
    bundle.setState((current) => ({ skillsRevision: (current.skillsRevision ?? 0) + 1 }));
    await until("Settings/Marketplace writes reload the library", () => {
      assert.ok(stub.calls.filter((call) => call.name === "skillsList").length > afterWorkspace);
    });
  });
});

test("slashes inside paths and URLs never open the picker", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.skills = [skill("review", "Review")];
    await mountComposer();
    for (const text of ["src/app.ts", "see https://example.com/review", "cat /usr/bin"]) {
      await typeInto(text);
      assert.equal(q(".slash-skill-picker"), null, `no picker for ${text}`);
    }
  });
});

// ---- Recent tasks: a chat started now must be visible without a restart ----

const taskMeta = (id, title) => ({
  id, title, started_ms: 1, ended_ms: null, workspace: "C:/ws",
  provider: "ollama", status: "running", iterations: 0,
});

test("a task started in this session is re-read into Recent tasks", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskStartError = null;
    stub.historyTasksError = null;
    stub.tasks = [taskMeta("task-1", "Hello there")];
    bundle.setState({ composerText: "Hello there", tasks: [] });
    await mountComposer();

    buttonByLabel("Send task").click();
    await until("the sidebar list includes the accepted task", () => {
      assert.deepEqual(bundle.getState().tasks.map((task) => task.id), ["task-1"]);
    });
    assert.equal(stub.calls.filter((call) => call.name === "historyTasks").length, 1, "one refresh per accepted start");
    assert.equal(bundle.getState().taskId, "task-1");
  });
});

test("a continuation is re-read into Recent tasks too", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskContinueError = null;
    stub.historyTasksError = null;
    stub.tasks = [taskMeta("task-2", "Follow-up")];
    bundle.setState({
      openTask: { id: "old-task", title: "Old task" },
      composerText: "keep going",
      tasks: [taskMeta("old-task", "Old task")],
    });
    await mountComposer();

    buttonByLabel("Send task").click();
    await until("the continuation refreshes the list", () => {
      assert.equal(stub.calls.filter((call) => call.name === "taskContinue").length, 1);
      assert.deepEqual(bundle.getState().tasks.map((task) => task.id), ["task-2"]);
    });
    assert.equal(bundle.getState().taskId, "task-2");
  });
});

test("a failed history refresh never fails the send", async () => {
  const bundle = await loadBundle();
  await withDom(async () => {
    reset();
    const stub = globalThis.__composerStub;
    stub.calls.length = 0;
    stub.taskStartError = null;
    stub.historyTasksError = "history store unavailable";
    stub.tasks = [];
    const existing = taskMeta("older", "An older task");
    bundle.setState({ composerText: "Send anyway", tasks: [existing] });
    await mountComposer();

    buttonByLabel("Send task").click();
    await until("the send still completes", () => {
      assert.equal(bundle.getState().composerText, "");
      assert.equal(bundle.getState().taskId, "task-1");
    });
    assert.deepEqual(bundle.getState().tasks.map((task) => task.id), ["older"], "the previous list is kept");
    assert.ok(!bundle.getState().toasts.some((toast) => toast.text.includes("history store unavailable")), "no error is surfaced for a background refresh");
    stub.historyTasksError = null;
  });
});
