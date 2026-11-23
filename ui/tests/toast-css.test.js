// Phase 3Q-4D — the toast stack contract, asserted on the stylesheet itself.
//
// jsdom has no layout engine, so the placement and compact rules cannot be
// measured here; what is guardable is the decision each rule encodes. Native
// acceptance (.tmp/3q4d/toasts-log.json) measures the geometry.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const verde = readFileSync(join(here, "..", "src", "verde.css"), "utf8");

const rule = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(verde);
  return match ? match[2] : null;
};

test("the stack sits under the titlebar, and below a dialog when one is open", () => {
  const base = rule("#app .toasts");
  assert.ok(base, "the stack has an anchored position");
  assert.match(base, /top:\s*56px/, "no dialog: anchored under the titlebar");
  assert.match(base, /bottom:\s*auto/, "no dialog: not bottom-anchored over the composer");

  const withDialog = rule("#app:has(.modal-backdrop) .toasts");
  assert.ok(withDialog, "the dialog case is stated explicitly");
  assert.match(withDialog, /bottom:\s*10px/, "with a dialog: anchored in the gap below it");
  assert.match(withDialog, /top:\s*auto/, "with a dialog: not covering its header");
});

test("a short window gets a compact stack instead of two full-size toasts", () => {
  const compact = rule("#app:has(.modal-backdrop) .toasts .toast");
  assert.ok(compact, "the compact toast rule exists");
  assert.match(compact, /padding:\s*4px 10px/, "one line of padding, not the full toast height");
  assert.match(compact, /font-size:\s*12px/);
});

test("the third simultaneous toast is clipped, never display:none", () => {
  // A display:none node is not announced, so an older notification would vanish
  // for screen-reader users as well as visual ones. Clipping keeps it in the
  // live region while the visible stack still shows only the two newest.
  const overflow = rule("#app:has(.modal-backdrop) .toasts .toast:nth-last-of-type(n + 3)");
  assert.ok(overflow, "the overflow rule exists");
  assert.doesNotMatch(overflow, /display:\s*none/, "the message must stay in the accessibility tree");
  assert.match(overflow, /position:\s*absolute/, "clipped so it takes no room in the visible stack");
  assert.match(overflow, /clip-path:\s*inset\(50%\)/, "visually hidden by clipping");
});

test("the four semantic levels are carried by tone, with no left-only stripe", () => {
  for (const level of ["success", "info", "warn", "error"]) {
    const selector = level === "info" ? "#app .toast-info .toast-icon" : `#app .toast-${level}`;
    assert.ok(rule(selector), `the ${level} tone has its own treatment`);
  }
  const toast = rule("#app .toast");
  assert.ok(toast, "the base toast rule exists");
  // The rejected left accent stripe was an isolated colour chip. Every side now
  // shares the hairline, so the level reads from the full perimeter and glyph.
  const left = /border-left\s*:\s*([^;]+);/.exec(toast || "");
  assert.ok(!left || /var\(--v-line\)|1px solid/.test(left[1]), "border-left matches the perimeter");
});

test("notifications are a polite live region in the markup contract", () => {
  const app = readFileSync(join(here, "..", "src", "App.tsx"), "utf8");
  assert.match(app, /<div class="toasts" role="status" aria-live="polite">/, "the stack is an announced live region");
});
