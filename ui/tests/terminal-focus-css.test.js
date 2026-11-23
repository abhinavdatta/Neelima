// Phase 3Q-4C — the terminal body's focus treatment, asserted as a CSS contract
// plus the focus lifecycle the component already owns.
//
// The ring cannot be asserted in jsdom (`:focus-within` is not implemented
// there), so the stylesheet is the source of truth: it must be scoped to the
// focused state, must paint above xterm without intercepting input, and must be
// built from the Verde accent token so light, dark and pure dark all inherit it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const verde = readFileSync(join(here, "..", "src", "verde.css"), "utf8");

const rule = (selector) => {
  const start = verde.indexOf(selector);
  assert.notEqual(start, -1, `rule exists: ${selector}`);
  const open = verde.indexOf("{", start);
  const close = verde.indexOf("}", open);
  return verde.slice(open, close);
};

test("an unfocused terminal paints no border of its own", () => {
  const host = rule("#app .term-host {\n  position: relative;");
  assert.doesNotMatch(host, /border:\s*1px solid var\(--v-accent\)/, "no permanent accent border");
  assert.doesNotMatch(host, /box-shadow:/, "no permanent glow");
  // The overlay that will hold the ring is transparent until focus arrives.
  const overlay = rule("#app .term-host::after");
  assert.match(overlay, /border:\s*1px solid transparent/, "transparent until focused");
  assert.doesNotMatch(overlay, /box-shadow:/, "no shadow until focused");
});

test("the ring appears only while the terminal holds focus", () => {
  const focused = rule("#app .term-host:focus-within::after");
  assert.match(focused, /border-color:\s*var\(--v-accent\)/, "accent border on focus");
  assert.match(focused, /box-shadow:\s*inset/, "inset glow on focus");
  // xterm keeps focus on its helper textarea, so containment is the correct test
  // (`.term-host:focus` would never match).
  assert.doesNotMatch(verde, /#app \.term-host:focus\s*\{/, "a direct :focus rule would never fire");
});

test("the ring cannot intercept terminal input", () => {
  const overlay = rule("#app .term-host::after");
  assert.match(overlay, /pointer-events:\s*none/, "clicks, drags and selection pass straight through");
  assert.match(overlay, /position:\s*absolute/);
  assert.match(overlay, /inset:\s*0/);
  // Painted as a pseudo-element after the canvas rather than as a border on the
  // host, so it never resizes the xterm viewport.
  assert.doesNotMatch(verde, /#app \.term-host:focus-within\s*\{/, "the host itself does not change size on focus");
});

test("the ring uses design tokens, so every theme gets it", () => {
  const focused = rule("#app .term-host:focus-within::after");
  assert.doesNotMatch(focused, /#[0-9a-f]{3,8}\b/i, "no hard-coded colour");
  assert.match(focused, /var\(--v-accent\)/);
  assert.match(focused, /color-mix\(in srgb, var\(--v-accent\)/);
  // The transition also comes from the shared scale (3Q-4C motion tokens).
  assert.match(rule("#app .term-host::after"), /var\(--v-dur-quick\) var\(--v-ease\)/);
});

test("xterm still owns the terminal's rendering and input surface", () => {
  // The focus work is styling only: no second terminal, no replacement renderer.
  assert.match(verde, /#app \.term-host \.xterm \{ height: 100%; \}/);
  assert.match(verde, /#app \.term-host \.xterm-viewport \{ background: var\(--v-term-bg\) !important; \}/);
  const panel = readFileSync(join(here, "..", "src", "components", "TerminalPanel.tsx"), "utf8");
  assert.match(panel, /new Terminal\(/, "the real xterm instance");
  assert.match(panel, /\.open\(hostRef\.current\)/, "mounted into the host");
  assert.match(panel, /term\.focus\(\)/, "focus is handed to xterm, not faked with a wrapper");
});
