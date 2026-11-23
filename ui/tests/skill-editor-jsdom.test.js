// Phase 3S-2: the local skill editor.
// Only the Tauri command layer is stubbed; the real dialog, ConfirmDialog and
// focus trap are mounted. Rust owns validation and the write, so these tests
// assert the contract the dialog sends and what it does with refusals.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "3s2", "editor-test");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__skillStub = g.__skillStub ?? { calls: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__skillStub.calls.push({ name, args });
    const handler = g.__skillStub[name];
    return handler ? handler(...args) : Promise.resolve(null);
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
export { SkillEditorDialog } from "./src/components/SkillEditorDialog.tsx";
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
  const code = (await import("node:fs")).readFileSync(outfile, "utf8");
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
  globalThis.__skillStub = { calls: [] };
  return globalThis.__skillStub;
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

const qa = (selector) => [...document.querySelectorAll(selector)];
const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
const input = (el, value) => {
  el.value = value;
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
};
const button = (label) => qa("button").find((el) => el.textContent.trim() === label);

test("create composes SKILL.md, then saves with the revision the server returned", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const s = stub();
    let saved = 0;
    let closed = 0;
    s.skillLocalCreate = async (files) => {
      assert.ok(files["SKILL.md"].includes("name: Release review"), "name is composed into frontmatter");
      s.createdFiles = files;
      return { id: "release-review", updated_at: 5, origin: "local" };
    };
    s.skillLocalSave = async (id, files, expected) => {
      s.saved = { id, files, expected };
      return { id, updated_at: 6 };
    };

    const host = document.getElementById("app");
    bundle.render(
      bundle.h(bundle.SkillEditorDialog, {
        open: true,
        skill: null,
        onClose: () => { closed += 1; },
        onSaved: () => { saved += 1; },
      }),
      host,
    );
    await until("create form", () => qa(".skill-editor-create").length === 1);
    // Preact defers passive effects; the open-effect resets the form, so type
    // only after it has run (as the real dialog does, one frame later).
    await new Promise((resolve) => setTimeout(resolve, 150));

    input(qa(".skill-editor-field input")[0], "Release review");
    await flush();
    input(qa(".skill-editor-field textarea")[0], "Check a diff before shipping.");
    await flush();
    click(button("Create skill"));
    await until("edit phase", () => qa("textarea[aria-label='Edit SKILL.md']").length === 1);
    assert.equal(saved, 1, "the library refreshes as soon as the skill exists");

    input(qa("textarea[aria-label='Edit SKILL.md']")[0], "---\nname: Release review\ndescription: d\n---\n\nEdited");
    click(button("Save skill"));
    await until("save call", () => s.saved);
    assert.equal(s.saved.id, "release-review");
    assert.equal(s.saved.expected, 5, "the create revision is the save precondition");
    assert.ok(s.saved.files["SKILL.md"].includes("Edited"));
    assert.equal(closed, 1, "a successful save closes the editor");
  });
});

test("edit loads local files, refuses to delete SKILL.md, and saves the reviewed set", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const s = stub();
    s.skillLocalFiles = async () => [
      { path: "SKILL.md", size: 10 },
      { path: "notes.md", size: 4 },
    ];
    s.skillFileRead = async (_id, path) => (path === "SKILL.md" ? "---\nname: Local\n---\nbody" : "notes");
    s.skillLocalSave = async (id, files, expected) => {
      s.saved = { id, files, expected };
      return { id, updated_at: 10 };
    };

    const skill = { id: "local", name: "Local", description: "", source_repo: "", branch: "", source_path: "", license: "local", enabled: true, location: "app", origin: "local", updated_at: 9, modified_files: [] };
    bundle.render(
      bundle.h(bundle.SkillEditorDialog, { open: true, skill, onClose: () => {}, onSaved: () => {} }),
      document.getElementById("app"),
    );
    await until("loaded files", () => qa(".skill-file-row").length === 2);
    const rows = qa(".skill-file-row");
    for (const row of rows) {
      const isSkill = row.textContent.includes("SKILL.md");
      assert.equal(row.querySelector(".skill-file-remove") === null, isSkill, "only supporting files are deletable");
    }

    click(qa(".skill-file-remove")[0]);
    await until("delete confirm", () => qa(".confirm-actions").length === 1);
    assert.match(document.body.textContent, /Delete notes\.md\?/);
    click(button("Delete file"));
    await until("file removed", () => qa(".skill-file-row").length === 1);
    click(button("Save skill"));
    await until("save call", () => s.saved);
    assert.deepEqual(Object.keys(s.saved.files), ["SKILL.md"]);
    assert.equal(s.saved.expected, 9);
  });
});

test("a refused save is shown verbatim and keeps the editor open", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const s = stub();
    let closed = 0;
    const reason = "This skill changed since you opened the editor. Reopen it before saving.";
    s.skillLocalFiles = async () => [{ path: "SKILL.md", size: 10 }];
    s.skillFileRead = async () => "---\nname: Local\n---\nbody";
    s.skillLocalSave = async () => { throw new Error(reason); };

    const skill = { id: "local", name: "Local", description: "", source_repo: "", branch: "", source_path: "", license: "local", enabled: true, location: "app", origin: "local", updated_at: 9, modified_files: [] };
    bundle.render(
      bundle.h(bundle.SkillEditorDialog, { open: true, skill, onClose: () => { closed += 1; }, onSaved: () => {} }),
      document.getElementById("app"),
    );
    await until("loaded file", () => qa("textarea[aria-label='Edit SKILL.md']").length === 1);
    input(qa("textarea[aria-label='Edit SKILL.md']")[0], "---\nname: Local\n---\nchanged");
    click(button("Save skill"));
    await until("error shown", () => qa("[role='alert']").length === 1);
    assert.equal(qa("[role='alert']")[0].textContent, reason);
    assert.equal(closed, 0, "a refusal never closes the editor");
  });
});
