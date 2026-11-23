// Phase 3S-4a: isolated AI authoring dialog.
// Only the Tauri command layer and event channel are stubbed. The real dialog
// is mounted so the tests cover the memory-only draft, explicit create, relay
// round-trip, cancellation and provider-error presentation.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "3s4a", "author-test");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__authorStub = g.__authorStub ?? { calls: [], listeners: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__authorStub.calls.push({ name, args });
    const handler = g.__authorStub[name];
    return handler ? handler(...args) : Promise.resolve(null);
  },
});
export const listen = (_name, handler) => {
  g.__authorStub.listeners.push(handler);
  return Promise.resolve(() => {
    g.__authorStub.listeners = g.__authorStub.listeners.filter((item) => item !== handler);
  });
};
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { SkillAuthorDialog } from "./src/components/SkillAuthorDialog.tsx";
export { h, render } from "preact";
`;

async function loadBundle() {
  if (bundleMod) return bundleMod;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: { contents: entry, resolveDir: uiDir, loader: "tsx" },
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    plugins: [tauriStub],
    logLevel: "silent",
  });
  const mod = { exports: {} };
  const require = (await import("node:module")).createRequire(outfile);
  const code = readFileSync(outfile, "utf8");
  new Function("module", "exports", "require", code)(mod, mod.exports, require);
  bundleMod = mod.exports;
  return bundleMod;
}

async function withDom(fn) {
  const dom = new JSDOM("<!doctype html><div id='app'></div>", { url: "http://localhost" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Element: globalThis.Element,
    Node: globalThis.Node,
    Event: globalThis.Event,
    MouseEvent: globalThis.MouseEvent,
    KeyboardEvent: globalThis.KeyboardEvent,
  };
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Element = dom.window.Element;
  globalThis.Node = dom.window.Node;
  globalThis.Event = dom.window.Event;
  globalThis.MouseEvent = dom.window.MouseEvent;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent;
  try {
    await fn(dom);
  } finally {
    Object.assign(globalThis, previous);
    dom.window.close();
  }
}

function stub() {
  globalThis.__authorStub = { calls: [], listeners: [] };
  return globalThis.__authorStub;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function until(label, predicate, timeout = 4000) {
  const started = Date.now();
  let last;
  for (;;) {
    try {
      const value = predicate();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    if (Date.now() - started > timeout) {
      throw new Error(`timed out waiting for ${label}${last ? `: ${last.message}` : ""}`);
    }
    await flush();
  }
}

const SERVER_ID = "0123456789abcdef0123456789abcdef";

const qa = (selector) => [...document.querySelectorAll(selector)];
const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
const input = (el, value) => {
  el.value = value;
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
};
const button = (label) => qa("button").find((el) => el.textContent.trim() === label);
const emit = (payload) => {
  for (const handler of [...(globalThis.__authorStub?.listeners ?? [])]) {
    handler({ payload });
  }
};

const skillMarkdown = (name = "Review") =>
  `---\nname: ${name}\ndescription: Review a diff\n---\n\nCheck the change before shipping.`;

const doneDraft = (files, requestId = globalThis.__lastAuthorRequest) => ({
  kind: "skill-authoring",
  request_id: requestId,
  status: "done",
  draft: {
    files,
    name: "Review",
    description: "Review a diff",
  },
});

async function renderDialog(props = {}) {
  const bundle = await loadBundle();
  const closed = { count: 0 };
  const created = { count: 0 };
  bundle.render(
    bundle.h(bundle.SkillAuthorDialog, {
      open: true,
      providers: [{ id: "manual", label: "Manual relay (paste into a chat)" }],
      onClose: () => { closed.count += 1; },
      onCreated: () => { created.count += 1; },
      ...props,
    }),
    document.getElementById("app"),
  );
  await until("listener ready", () => button("Generate draft") && button("Generate draft").disabled === false);
  return { bundle, closed, created };
}

test("generation never creates a skill; explicit Create skill calls the validated writer once", async () => {
  await withDom(async () => {
    const s = stub();
    s.skillAuthorStart = async () => ({ request_id: SERVER_ID, status: "started" });
    s.skillAuthorReply = async () => null;
    s.skillLocalCreate = async () => ({ id: "review", updated_at: 1, origin: "local" });
    const { closed, created } = await renderDialog();

    input(qa(".skill-author textarea")[0], "Help me review a diff");
    click(button("Generate draft"));
    await until("start call", () => s.calls.some((call) => call.name === "skillAuthorStart"));
    const start = s.calls.find((call) => call.name === "skillAuthorStart");
    assert.equal(start.args[0], "Help me review a diff");
    assert.equal(start.args[1], "manual");
    assert.equal(start.args.length, 2, "the client never supplies a request ID");
    const requestId = SERVER_ID;

    emit({
      kind: "skill-authoring",
      request_id: requestId,
      status: "relay",
      prompt: "Return a JSON skill draft.",
    });
    await until("relay panel", () => qa("textarea[aria-label='Authoring prompt']").length === 1);
    assert.equal(qa("textarea[aria-label='Authoring prompt']")[0].value, "Return a JSON skill draft.");

    input(qa("textarea[aria-label='Paste provider reply']")[0], "{\"files\":{}}");
    click(button("Send reply"));
    await until("reply call", () => s.calls.some((call) => call.name === "skillAuthorReply"));
    assert.equal(s.calls.find((call) => call.name === "skillAuthorReply").args[1], "{\"files\":{}}");

    emit(doneDraft({ "SKILL.md": skillMarkdown(), "notes.md": "notes" }, requestId));
    await until("review", () => qa("textarea[aria-label='Review SKILL.md']").length === 1);
    assert.equal(s.calls.filter((call) => call.name === "skillLocalCreate").length, 0, "generation is memory only");
    assert.equal(created.count, 0);

    input(qa("textarea[aria-label='Review SKILL.md']")[0], `${skillMarkdown()}\n\nEdited in review.`);
    await flush();
    click(button("Create skill"));
    await until("create call", () => s.calls.some((call) => call.name === "skillLocalCreate"));
    const creates = s.calls.filter((call) => call.name === "skillLocalCreate");
    assert.equal(creates.length, 1, "exactly one explicit create");
    assert.match(creates[0].args[0]["SKILL.md"], /Edited in review/);
    assert.equal(creates[0].args[0]["notes.md"], "notes");
    assert.equal(created.count, 1);
    assert.equal(closed.count, 1);
  });
});

test("a provider error is shown and leaves the library untouched", async () => {
  await withDom(async () => {
    const s = stub();
    s.skillAuthorStart = async () => ({ request_id: SERVER_ID, status: "started" });
    await renderDialog();
    input(qa(".skill-author textarea")[0], "A skill");
    click(button("Generate draft"));
    await until("start call", () => s.calls.some((call) => call.name === "skillAuthorStart"));
    const requestId = SERVER_ID;

    emit({
      kind: "skill-authoring",
      request_id: requestId,
      status: "error",
      message: "provider returned a tool call instead of a skill draft",
    });
    await until("error", () => qa("[role='alert']").length === 1);
    assert.match(qa("[role='alert']")[0].textContent, /tool call/);
    assert.equal(button("Generate draft") !== undefined, true);
    assert.equal(s.calls.filter((call) => call.name === "skillLocalCreate").length, 0);
  });
});

test("cancelling an in-flight request calls cancel, closes, and never creates", async () => {
  await withDom(async () => {
    const s = stub();
    s.skillAuthorStart = async () => ({ request_id: SERVER_ID, status: "started" });
    s.skillAuthorCancel = async () => null;
    const { closed } = await renderDialog();
    input(qa(".skill-author textarea")[0], "A skill");
    click(button("Generate draft"));
    await until("start call", () => s.calls.some((call) => call.name === "skillAuthorStart"));
    const requestId = SERVER_ID;

    click(button("Close"));
    await until("cancel call", () => s.calls.some((call) => call.name === "skillAuthorCancel"));
    assert.equal(s.calls.find((call) => call.name === "skillAuthorCancel").args[0], requestId);
    assert.equal(closed.count, 1);
    assert.equal(s.calls.filter((call) => call.name === "skillLocalCreate").length, 0);
  });
});

test("an invalid reviewed draft is blocked before the writer is called", async () => {
  await withDom(async () => {
    const s = stub();
    s.skillAuthorStart = async () => ({ request_id: SERVER_ID, status: "started" });
    await renderDialog();
    input(qa(".skill-author textarea")[0], "A skill");
    click(button("Generate draft"));
    await until("start call", () => s.calls.some((call) => call.name === "skillAuthorStart"));
    const requestId = SERVER_ID;
    emit(doneDraft({ "SKILL.md": "---\ndescription: no name\n---\nbody" }, requestId));
    await until("review", () => qa("textarea[aria-label='Review SKILL.md']").length === 1);
    await until("validation", () => qa("[role='status']").length === 1);
    assert.match(qa("[role='status']")[0].textContent, /name/);
    assert.equal(button("Create skill").disabled, true);
    assert.equal(s.calls.filter((call) => call.name === "skillLocalCreate").length, 0);
  });
});

test("closing a reviewed draft confirms discard without creating", async () => {
  await withDom(async () => {
    const s = stub();
    s.skillAuthorStart = async () => ({ request_id: SERVER_ID, status: "started" });
    const { closed } = await renderDialog();
    input(qa(".skill-author textarea")[0], "A skill");
    click(button("Generate draft"));
    await until("start call", () => s.calls.some((call) => call.name === "skillAuthorStart"));
    const requestId = SERVER_ID;
    emit(doneDraft({ "SKILL.md": skillMarkdown() }, requestId));
    await until("review", () => qa("textarea[aria-label='Review SKILL.md']").length === 1);

    click(button("Close"));
    await until("discard confirm", () => qa(".confirm-actions").length === 1);
    click(button("Discard draft"));
    await until("closed", () => closed.count === 1);
    assert.equal(s.calls.filter((call) => call.name === "skillLocalCreate").length, 0);
  });
});

test("an event delivered before the start response is buffered and replayed once", async () => {
  await withDom(async () => {
    const s = stub();
    let resolveStart;
    s.skillAuthorStart = () =>
      new Promise((resolve) => {
        resolveStart = resolve;
      });
    await renderDialog();
    input(qa(".skill-author textarea")[0], "A skill");
    click(button("Generate draft"));
    await until("start call", () => s.calls.some((call) => call.name === "skillAuthorStart"));

    emit({
      kind: "skill-authoring",
      request_id: SERVER_ID,
      status: "relay",
      prompt: "Buffered prompt",
    });
    await flush();
    assert.equal(
      qa("textarea[aria-label='Authoring prompt']").length,
      0,
      "an event without the server ID must not be applied",
    );

    resolveStart({ request_id: SERVER_ID, status: "started" });
    await until(
      "buffered relay panel",
      () => qa("textarea[aria-label='Authoring prompt']").length === 1,
    );
    assert.equal(qa("textarea[aria-label='Authoring prompt']")[0].value, "Buffered prompt");
  });
});

// 3S-4b-2 post-audit: the confirmation type is erased at runtime, so the
// frontend/backend contract is checked at the source level to stop it drifting
// away from the response the command actually returns.
test("the confirmation type matches the backend started response", () => {
  const tauri = readFileSync(join(uiDir, "src", "tauri.ts"), "utf8");
  const start = tauri.indexOf("export interface AuthoringConfirmResult");
  assert.ok(start >= 0, "AuthoringConfirmResult must exist");
  const body = tauri.slice(start, tauri.indexOf("}", start) + 1);
  assert.match(body, /status:\s*"started"/, "confirm status must be started");
  assert.doesNotMatch(body, /transmitted/, "the obsolete receipt field must be gone");
  assert.match(body, /request_id:\s*string/);
  assert.match(body, /prompt:\s*string/);

  const rust = readFileSync(join(repoDir, "src-tauri", "src", "ui.rs"), "utf8");
  const fnStart = rust.indexOf("pub fn ui_skill_author_confirm");
  assert.ok(fnStart >= 0, "ui_skill_author_confirm must exist");
  const nextCommand = rust.indexOf("\n#[tauri::command]", fnStart);
  const confirm = rust.slice(fnStart, nextCommand > 0 ? nextCommand : undefined);
  assert.match(confirm, /"status": "started"/);
  assert.doesNotMatch(confirm, /"transmitted"/);
  assert.match(confirm, /"prompt": snapshot\.prompt/);
});

test("a failed start leaves no pending request and calls no cancel", async () => {
  await withDom(async () => {
    const s = stub();
    s.skillAuthorStart = async () => {
      throw new Error("backend refused authoring");
    };
    s.skillAuthorCancel = async () => null;
    await renderDialog();
    input(qa(".skill-author textarea")[0], "A skill");
    click(button("Generate draft"));
    await until("start error", () => qa("[role='alert']").length === 1);
    assert.match(qa("[role='alert']")[0].textContent, /backend refused authoring/);
    assert.equal(button("Generate draft") !== undefined, true);
    assert.equal(s.calls.filter((call) => call.name === "skillAuthorCancel").length, 0);
    assert.equal(s.calls.filter((call) => call.name === "skillLocalCreate").length, 0);
  });
});
