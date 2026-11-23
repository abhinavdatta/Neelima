// Phase 3Q-4 — shared modal focus trap, unit contract.
// jsdom provides the document; the module itself is framework-free.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");

const built = esbuild.buildSync({
  entryPoints: [join(uiDir, "src", "focusTrap.ts")],
  absWorkingDir: uiDir,
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  tsconfig: join(uiDir, "tsconfig.json"),
  logLevel: "silent",
});
const mod = { exports: {} };
new Function("module", "exports", built.outputFiles[0].text)(mod, mod.exports);
const { FOCUSABLE_SELECTOR, focusables, trapTab } = mod.exports;

const dom = new JSDOM(`<!doctype html><html><body>
  <div id="dialog">
    <button id="first">Close</button>
    <a id="link" href="#x">Docs</a>
    <input id="field" />
    <input id="hidden-input" type="hidden" />
    <input id="off" disabled />
    <select id="select"><option>a</option></select>
    <textarea id="area"></textarea>
    <button id="tabbable" tabindex="0">Panel</button>
    <div id="skip" tabindex="-1">skip</div>
    <button id="aria-hidden" aria-hidden="true">nope</button>
    <div id="hidden-block" hidden><button id="in-hidden">hidden</button></div>
    <button id="last">Save</button>
  </div>
  <button id="outside">outside</button>
</body></html>`, { pretendToBeVisual: true });

const g = globalThis;
g.window = dom.window;
g.document = dom.window.document;
g.Node = dom.window.Node;
g.Element = dom.window.Element;
g.HTMLElement = dom.window.HTMLElement;

const dialog = dom.window.document.getElementById("dialog");
const ids = (list) => list.map((el) => el.id);

const tabEvent = (shiftKey = false) => {
  const event = {
    key: "Tab",
    shiftKey,
    prevented: false,
    preventDefault() { this.prevented = true; },
  };
  return event;
};

test("only Tab-reachable controls are collected, in document order", () => {
  assert.match(FOCUSABLE_SELECTOR, /button/);
  assert.deepEqual(ids(focusables(dialog)), [
    "first", "link", "field", "select", "area", "tabbable", "last",
  ]);
});

test("Tab on the last control wraps to the first", () => {
  const last = dom.window.document.getElementById("last");
  last.focus();
  const event = tabEvent(false);
  assert.equal(trapTab(event, dialog, last), true);
  assert.equal(event.prevented, true);
  assert.equal(dom.window.document.activeElement.id, "first");
});

test("Shift+Tab on the first control wraps to the last", () => {
  const first = dom.window.document.getElementById("first");
  first.focus();
  const event = tabEvent(true);
  assert.equal(trapTab(event, dialog, first), true);
  assert.equal(dom.window.document.activeElement.id, "last");
});

test("a control in the middle is left to the browser", () => {
  const field = dom.window.document.getElementById("field");
  field.focus();
  const event = tabEvent(false);
  assert.equal(trapTab(event, dialog, field), false);
  assert.equal(event.prevented, false);
});

test("focus that escaped the dialog is pulled back inside", () => {
  const outside = dom.window.document.getElementById("outside");
  outside.focus();
  const forward = tabEvent(false);
  assert.equal(trapTab(forward, dialog, outside), true);
  assert.equal(dom.window.document.activeElement.id, "first");

  outside.focus();
  const backward = tabEvent(true);
  assert.equal(trapTab(backward, dialog, outside), true);
  assert.equal(dom.window.document.activeElement.id, "last");
});

test("non-Tab keys and empty dialogs are never intercepted", () => {
  const event = { key: "Escape", shiftKey: false, prevented: false, preventDefault() { this.prevented = true; } };
  assert.equal(trapTab(event, dialog, dialog), false);
  assert.equal(event.prevented, false);

  const empty = dom.window.document.createElement("div");
  const emptyEvent = tabEvent(false);
  assert.equal(trapTab(emptyEvent, empty, null), false);
  assert.equal(emptyEvent.prevented, false);
  assert.deepEqual(focusables(null), []);
});
