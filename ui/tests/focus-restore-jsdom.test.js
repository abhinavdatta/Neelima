// Phase 3Q-4B — focus restoration for the review dialog and the unsaved-close
// prompt, driven through the REAL components (FileTree + DiffModal + store) in
// jsdom with a stubbed Tauri layer.
//
// These are behavioural tests, not geometry tests: they assert where
// `document.activeElement` ends up after a dialog closes, including the two
// cases a naive `opener.focus()` gets wrong — an opener that no longer exists,
// and a tab that was just removed.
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
const outdir = join(repoDir, ".tmp", "3q4b-focus-bundle");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;

const tauriStubLoader = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__focusStub = g.__focusStub ?? { calls: [] };
const record = (name, args) => { g.__focusStub.calls.push({ name, args }); };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    record(String(prop), args);
    if (String(prop) === "tree") return Promise.resolve({ path: args[0] ?? "", entries: [] });
    if (String(prop) === "filePreview") return Promise.resolve({ path: args[0], content: "", offset: 0, line_limit: 200, size_bytes: 0, has_more: false });
    if (String(prop) === "fileText") return Promise.resolve({ path: args[0], content: "", bytes: 0 });
    if (String(prop) === "diffPreview") return g.__focusStub.diffPreview ? g.__focusStub.diffPreview(...args) : Promise.resolve(null);
    if (String(prop) === "fileSave") return Promise.resolve({ path: args[0], bytes: 1, lines: 1 });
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
export { FileTree } from "./src/components/FileTree.tsx";
export { DiffModal } from "./src/components/DiffModal.tsx";
export { getState, setState } from "./src/store.ts";
export { h, Fragment, render } from "preact";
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
    plugins: [tauriStubLoader],
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(description, condition, timeoutMs = 2500) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      await condition();
      return;
    } catch (error) {
      last = error;
    }
    await sleep(25);
  }
  throw new Error(`condition not met within ${timeoutMs}ms: ${description}${last ? ` — ${String(last)}` : ""}`);
}

// CodeMirror needs a real window; the mounted tree must be unmounted while it is
// still installed or its measurement timers fire against a restored host.
const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  if (!dom.window.Range.prototype.getClientRects) {
    dom.window.Range.prototype.getClientRects = () => [];
  }
  if (!dom.window.Range.prototype.getBoundingClientRect) {
    dom.window.Range.prototype.getBoundingClientRect = () => ({
      left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {},
    });
  }
  const previous = {};
  for (const key of ["document", "window", "MutationObserver", "Range", "InputEvent", "Selection",
    "KeyboardEvent", "MouseEvent", "CustomEvent", "Element", "Node", "HTMLElement", "CharacterData",
    "Text", "DOMParser", "requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle",
    "CSSStyleDeclaration", "location", "Window"]) {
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
    try { bundleMod?.render(null, dom.window.document.body); } catch { /* not mounted */ }
    await sleep(60);
    try { bundleMod?.render(null, dom.window.document.body); } catch { /* already detached */ }
    await sleep(30);
    dom.window.document.body.innerHTML = "";
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => [...globalThis.document.querySelectorAll(selector)];
const button = (text) => qa("button").find((el) => (el.textContent ?? "").trim().includes(text));
const activeText = () => (globalThis.document.activeElement?.textContent ?? "").trim();

const TWO_DOCS = [
  { path: "notes.md", original: "# saved", draft: "# saved and edited" }, // dirty
  { path: "sub/gamma.txt", original: "gamma", draft: "gamma" },           // clean
];

async function mountWorkspace(bundle, docs, activePath) {
  const { FileTree, DiffModal, setState, h, Fragment, render } = bundle;
  setState({
    activeWorkspacePath: "C:/ws",
    editorWorkspaceTag: "C:/ws",
    editorDocs: docs,
    editorActivePath: activePath,
    diffEntry: null,
    toasts: [],
    menu: null,
  });
  render(h(Fragment, null, h(FileTree, null), h(DiffModal, null)), globalThis.document.body);
  await until("editor mounted with its tabs", () => {
    assert.equal(qa(".editor-tab").length, docs.length);
    assert.ok(q(".fw-editor"));
  });
  await sleep(80);
}

test("closing the review returns focus to the control that opened it", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mountWorkspace(bundle, TWO_DOCS, "notes.md");

    const review = button("Review & save");
    assert.ok(review, "Review & save is present for the dirty document");
    review.focus();
    assert.equal(globalThis.document.activeElement, review);

    review.click();
    await until("review opened", () => assert.ok(q(".diff-modal")));
    // The dialog takes focus itself; this is what makes restoration necessary.
    await until("focus moved into the dialog", () => {
      assert.equal(globalThis.document.activeElement?.getAttribute("role"), "dialog");
    }, 8000);

    button("Cancel")?.click() ?? q(".diff-icon-close")?.click();
    await until("review closed", () => assert.equal(q(".diff-modal"), null));
    await until("focus returned to the opener", () => assert.match(activeText(), /Review & save/));
    assert.equal(bundle.getState().diffEntry, null);
    // Cancel never writes and never drops the draft.
    assert.equal(globalThis.__focusStub.calls.filter((c) => c.name === "fileSave").length, 0);
    assert.equal(bundle.getState().editorDocs[0].draft, "# saved and edited");
  });
});

test("a review whose opener was removed falls back to the reviewed file's editor tab", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mountWorkspace(bundle, TWO_DOCS, "notes.md");

    // Stand-in opener that is deliberately detached while the review is open —
    // the shape of an approval card or history row that re-rendered away.
    const ghost = globalThis.document.createElement("button");
    ghost.textContent = "Preview diff";
    globalThis.document.body.appendChild(ghost);
    ghost.focus();
    bundle.setState({
      diffEntry: { taskId: "", entryId: -1, preview: { path: "notes.md", old: "a", new: "b" } },
    });
    await until("review opened", () => assert.ok(q(".diff-modal")));
    // Wait for the dialog's own effects (focus + Escape listener) to have run:
    // focusing the dialog is the observable side effect of that same commit.
    await until("dialog took focus", () => {
      assert.equal(globalThis.document.activeElement?.getAttribute("role"), "dialog");
    });

    ghost.remove();
    globalThis.document.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until("review closed", () => assert.equal(q(".diff-modal"), null));

    await until("focus fell back to the active editor tab", () => {
      const active = globalThis.document.activeElement;
      assert.equal(active?.getAttribute("role"), "tab");
      assert.equal(active?.getAttribute("aria-selected"), "true");
      assert.match(activeText(), /notes\.md/);
    });
  });
});

test("cancelling the unsaved-close prompt returns focus to the tab control that asked", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mountWorkspace(bundle, TWO_DOCS, "notes.md");

    const closeButton = qa(".editor-tab")[0].querySelector(".editor-tab-close");
    assert.ok(closeButton, "the dirty tab has a close control");
    closeButton.focus();
    closeButton.click();

    await until("close prompt opened", () => assert.ok(q(".editor-close-confirm")));
    await until("the prompt owns focus on its safe choice", () => {
      assert.equal(globalThis.document.activeElement?.textContent?.trim(), "Cancel");
    });

    button("Cancel").click();
    await until("prompt closed", () => assert.equal(q(".editor-close-confirm"), null));
    await until("focus returned to the tab's close control", () => {
      const active = globalThis.document.activeElement;
      assert.ok(active?.classList.contains("editor-tab-close"), `focused: ${active?.className}`);
      assert.equal(active, closeButton, "the same control, not a re-created sibling");
    });
    assert.equal(bundle.getState().editorDocs.length, 2, "cancel keeps every tab");
    assert.equal(bundle.getState().editorDocs[0].draft, "# saved and edited", "cancel keeps the draft");
  });
});

test("discarding focuses the nearest surviving tab instead of the removed one", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mountWorkspace(bundle, TWO_DOCS, "notes.md");

    qa(".editor-tab")[0].querySelector(".editor-tab-close").click();
    await until("close prompt opened", () => assert.ok(q(".editor-close-confirm")));
    button("Discard changes").click();

    await until("the dirty tab is gone", () => assert.equal(qa(".editor-tab").length, 1));
    await until("focus moved to the surviving tab", () => {
      const active = globalThis.document.activeElement;
      assert.equal(active?.getAttribute("role"), "tab");
      assert.match(activeText(), /gamma\.txt/);
    });
    assert.equal(bundle.getState().editorDocs.length, 1);
  });
});

test("closing the last tab focuses the editor's empty state, never document.body", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mountWorkspace(bundle, [TWO_DOCS[0]], "notes.md");

    qa(".editor-tab")[0].querySelector(".editor-tab-close").click();
    await until("close prompt opened", () => assert.ok(q(".editor-close-confirm")));
    button("Discard changes").click();

    await until("the editor is empty", () => {
      assert.equal(qa(".editor-tab").length, 0);
      assert.ok(q(".fw-empty-target"), "empty state rendered");
    });
    await until("focus landed on the empty state", () => {
      const active = globalThis.document.activeElement;
      assert.notEqual(active, globalThis.document.body, "focus must not fall back to body");
      assert.equal(active, q(".fw-empty-target"));
    });
    assert.match(activeText(), /No file open/);
  });
});

test("the close prompt keeps the Tab trap and does not lose the draft on Escape", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mountWorkspace(bundle, TWO_DOCS, "notes.md");

    qa(".editor-tab")[0].querySelector(".editor-tab-close").click();
    await until("close prompt opened", () => assert.ok(q(".editor-close-confirm")));

    // Tab must wrap inside the prompt, not reach the rail or the tabs behind it.
    const prompt = q(".editor-close-confirm");
    const controls = [...prompt.querySelectorAll("button")];
    assert.deepEqual(controls.map((el) => el.textContent.trim()), ["Cancel", "Review & save first", "Discard changes"]);
    const last = controls[controls.length - 1];
    last.focus();
    last.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    await until("Tab wrapped to the safe choice", () => assert.equal(globalThis.document.activeElement, controls[0]));

    // Escape does not silently discard: the prompt stays and the draft survives.
    globalThis.document.activeElement.dispatchEvent(
      new globalThis.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    await sleep(40);
    assert.ok(q(".editor-close-confirm"), "the prompt is still up");
    assert.equal(bundle.getState().editorDocs[0].draft, "# saved and edited", "no draft was discarded");
    assert.equal(bundle.getState().editorDocs.length, 2, "no tab was closed");
  });
});
