// Shared motion primitives, mounted for real.
//
// The universal CSS contract is source-tested (motion-css.test.js). These tests
// cover the parts CSS cannot prove: measured selection, roving focus, disabled
// skipping, preserved panels, dialog/popper focus and nested Escape ordering.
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
const outdir = join(repoDir, ".tmp", "motion-system");
const outfile = join(outdir, "bundle.cjs");

let mod = null;

async function load() {
  if (mod) return mod;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: {
      contents: [
        'export { SegmentedControl } from "./src/components/ui/SegmentedControl.tsx";',
        'export { MotionTabs, TabPanels } from "./src/components/ui/Tabs.tsx";',
        'export { Dialog } from "./src/components/ui/Dialog.tsx";',
        'export { Popover } from "./src/components/ui/Popover.tsx";',
        'export { auditInteractiveElements, summarizeAudit } from "./src/motion/audit.ts";',
        'export { springFrames } from "./src/motion/spring.ts";',
        'export { h, render } from "preact";',
      ].join("\n"),
      loader: "js",
      resolveDir: uiDir,
    },
    absWorkingDir: uiDir,
    tsconfig: join(uiDir, "tsconfig.json"),
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  mod = createRequire(import.meta.url)(outfile);
  return mod;
}

globalThis.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0);
globalThis.cancelAnimationFrame = (handle) => clearTimeout(handle);

const GLOBALS = ["document", "window", "Node", "Element", "HTMLElement", "KeyboardEvent", "MouseEvent", "Event"];

async function withDom(run) {
  const api = await load();
  const dom = new JSDOM("<!doctype html><html><body><div id=root></div></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const key of GLOBALS) {
    previous[key] = globalThis[key];
    globalThis[key] = dom.window[key];
  }
  const root = dom.window.document.getElementById("root");
  try {
    await run({ ...api, doc: dom.window.document, root, win: dom.window });
  } finally {
    api.render(null, root);
    await wait(30);
    for (const key of GLOBALS) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
}

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

// -------------------------------------------------------- SegmentedControl

test("segmented control is an accessible radio group with one Tab stop", async () => {
  await withDom(async ({ doc, root, h, render, SegmentedControl }) => {
    render(h(SegmentedControl, {
      ariaLabel: "Filter",
      value: "b",
      onChange: () => {},
      options: [{ value: "a", label: "All" }, { value: "b", label: "Unread" }],
    }), root);
    const group = doc.querySelector('[role="radiogroup"]');
    assert.ok(group);
    assert.equal(group.getAttribute("aria-label"), "Filter");
    const radios = [...doc.querySelectorAll('[role="radio"]')];
    assert.equal(radios.length, 2);
    assert.equal(radios[1].getAttribute("aria-checked"), "true");
    assert.equal(radios[1].getAttribute("tabindex"), "0");
    assert.equal(radios[0].getAttribute("tabindex"), "-1");
    assert.ok(doc.querySelector(".motion-indicator"), "shared marker exists");
  });
});

test("clicking and arrow keys change selection; disabled segments are skipped", async () => {
  await withDom(async ({ doc, root, h, render, SegmentedControl, win }) => {
    const changes = [];
    render(h(SegmentedControl, {
      ariaLabel: "Filter",
      defaultValue: "a",
      onChange: (value) => changes.push(value),
      options: [
        { value: "a", label: "All" },
        { value: "b", label: "Blocked", disabled: true },
        { value: "c", label: "Mentions" },
      ],
    }), root);
    const radios = [...doc.querySelectorAll('[role="radio"]')];
    radios[2].dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    assert.deepEqual(changes, ["c"]);
    await wait();
    changes.length = 0;
    radios[2].focus();
    radios[2].dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    // Wraps to "a", skips the disabled "b".
    assert.deepEqual(changes, ["a"]);
    assert.equal(doc.activeElement, radios[0]);
  });
});

test("a removed selected segment resolves to a real option instead of no selection", async () => {
  await withDom(async ({ doc, root, h, render, SegmentedControl }) => {
    const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
    render(h(SegmentedControl, { ariaLabel: "x", value: "b", onChange: () => {}, options }), root);
    assert.equal(doc.querySelectorAll('[aria-checked="true"]').length, 1);
    render(h(SegmentedControl, { ariaLabel: "x", value: "b", onChange: () => {}, options: [options[0]] }), root);
    const selected = doc.querySelector('[role="radio"][aria-checked="true"]');
    assert.ok(selected, "still a selection after the option disappears");
    assert.equal(selected.textContent, "A");
  });
});

// ----------------------------------------------------------------- Tabs

test("filled tabs report variant and roving tabindex; bordered tabs keep their variant", async () => {
  await withDom(async ({ doc, root, h, render, MotionTabs }) => {
    render(h(MotionTabs, {
      ariaLabel: "Pages",
      defaultValue: "one",
      onChange: () => {},
      variant: "filled",
      items: [{ id: "one", label: "One" }, { id: "two", label: "Two" }],
    }), root);
    const list = doc.querySelector('[role="tablist"]');
    assert.equal(list.getAttribute("data-variant"), "filled");
    const tabs = [...doc.querySelectorAll('[role="tab"]')];
    assert.equal(tabs[0].getAttribute("tabindex"), "0");
    assert.equal(tabs[1].getAttribute("tabindex"), "-1");
    render(h(MotionTabs, {
      ariaLabel: "Pages",
      defaultValue: "one",
      onChange: () => {},
      variant: "bordered",
      items: [{ id: "one", label: "One" }],
    }), root);
    assert.equal(doc.querySelector('[role="tablist"]').getAttribute("data-variant"), "bordered");
  });
});

test("tab panels stay mounted when inactive, so drafts survive", async () => {
  await withDom(async ({ doc, root, h, render, TabPanels }) => {
    const panels = [
      { id: "one", children: h("input", { id: "draft", defaultValue: "kept" }) },
      { id: "two", children: h("p", { id: "other" }, "Other") },
    ];
    render(h(TabPanels, { active: "one", panels }), root);
    const input = doc.getElementById("draft");
    assert.ok(input, "active panel mounted");
    assert.equal(doc.getElementById("other").parentElement.hidden, true);
    render(h(TabPanels, { active: "two", panels }), root);
    assert.equal(doc.getElementById("draft"), input, "inactive panel was not rebuilt");
    assert.equal(input.parentElement.hidden, true);
    assert.equal(doc.getElementById("other").parentElement.hidden, false);
  });
});

// ---------------------------------------------------------------- Dialog

test("dialog is modal, starts focus inside and closes on Escape", async () => {
  await withDom(async ({ doc, root, h, render, Dialog, win }) => {
    let closed = 0;
    render(h(Dialog, {
      open: true,
      title: "Confirm",
      onClose: () => { closed += 1; },
      footer: h("button", { type: "button" }, "Done"),
    }, h("p", {}, "Body")), root);
    await wait();
    const dialog = doc.querySelector('[role="dialog"]');
    assert.ok(dialog);
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.equal(dialog.getAttribute("aria-labelledby") ?? null, null);
    assert.ok(dialog.contains(doc.activeElement), "focus starts inside the dialog");
    dialog.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(closed, 1);
  });
});

// --------------------------------------------------------------- Popover

test("popover is anchored, labelled and closes on Escape", async () => {
  await withDom(async ({ doc, root, h, render, Popover, win }) => {
    let closed = 0;
    const anchor = doc.createElement("button");
    doc.body.appendChild(anchor);
    const anchorRef = { current: anchor };
    render(h(Popover, { open: true, anchor: anchorRef, onClose: () => { closed += 1; }, ariaLabel: "Demo" },
      h("button", { type: "button" }, "Inside")), root);
    await wait();
    const surface = doc.querySelector(".motion-popover");
    assert.ok(surface);
    assert.equal(surface.getAttribute("role"), "dialog");
    assert.equal(surface.getAttribute("aria-label"), "Demo");
    assert.equal(surface.getAttribute("data-state"), "open");
    assert.match(surface.getAttribute("style"), /left:/);
    doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(closed, 1);
    anchor.remove();
  });
});

test("nested popovers close top-first on Escape", async () => {
  await withDom(async ({ doc, root, h, render, Popover, win }) => {
    const first = doc.createElement("button");
    const second = doc.createElement("button");
    doc.body.append(first, second);
    const closes = [];
    render(h("div", {},
      h(Popover, { open: true, anchor: { current: first }, onClose: () => closes.push("outer"), ariaLabel: "Outer" },
        h(Popover, { open: true, anchor: { current: second }, onClose: () => closes.push("inner"), ariaLabel: "Inner" },
          h("span", {}, "nested")))), root);
    await wait();
    assert.equal(doc.querySelectorAll(".motion-popover").length, 2);
    doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.deepEqual(closes, ["inner"], "the outer surface stays open");
    first.remove();
    second.remove();
  });
});

// ------------------------------------------------------- audit + spring

test("control audit covers enabled buttons and reports opt-outs", async () => {
  const { auditInteractiveElements, summarizeAudit } = await load();
  const dom = new JSDOM(`<!doctype html><html><body>
    <button id=one>One</button>
    <button id=off data-motion="none">Drag handle</button>
    <button id=disabled disabled>Disabled</button>
    <div role="menuitem" id=item>Item</div>
    <div role="tab" id=tab>Tab</div>
    <div class="motion-lab"><button id=lab>Lab</button></div>
  </body></html>`);
  const rows = auditInteractiveElements(dom.window.document.body);
  assert.deepEqual(rows.map((row) => row.label), ["One", "Drag handle", "Disabled", "Item", "Tab"]);
  const summary = summarizeAudit(rows);
  assert.equal(summary.total, 5);
  assert.equal(summary.covered, 3);
  assert.equal(summary.disabled, 1);
  assert.equal(summary.uncovered, 1);
  assert.equal(rows.find((row) => row.label === "Disabled").sharedMotion, false);
});

test("spring sampler starts at the origin and settles near the target", async () => {
  const { springFrames } = await load();
  const frames = springFrames({ stiffness: 280, damping: 28, mass: 1, from: 0, to: 48, duration: 320, samples: 32 });
  assert.equal(frames.length, 33);
  assert.equal(frames[0].value, 0);
  assert.ok(Math.abs(frames[frames.length - 1].value - 48) < 1, `settles (${frames[frames.length - 1].value})`);
  assert.ok(frames.some((frame) => frame.value > 48), "a spring overshoots before settling");
});
