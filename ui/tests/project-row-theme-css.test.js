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

test("resting project rows use the theme surface, not the legacy charcoal fill", () => {
  const project = rule("#app .project-item");
  assert.ok(project, "the themed project-row rule exists");
  assert.match(project, /background:\s*var\(--v-surface-2\)/);
  assert.doesNotMatch(project, /background:\s*#[0-9a-f]{3,8}/i);
});

test("the surface token stays pale in light mode and dark in dark variants", () => {
  assert.match(verde, /--v-surface-2:\s*#f6f9f6/);
  assert.match(verde, /\[data-theme="dark"\]\s*\{[^}]*--v-surface-2:\s*#1c2420/s);
  assert.match(verde, /\[data-theme-variant="pure-dark"\]\s*\{[^}]*--v-surface-2:\s*#0e1411/s);
  assert.match(verde, /\[data-theme="custom"\]\s*\{[^}]*--v-surface-2:\s*var\(--theme-raised\)/s);
});
