// The shared interaction layer is CSS-only, so this test asserts the contract
// the stylesheet must keep: repaired task-detail rules, palette-aware previews,
// one pressed/focus language, and no baked emerald in the Refreshed layer.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const verde = readFileSync(join(here, "..", "src", "verde.css"), "utf8");
const refreshed = readFileSync(join(here, "..", "src", "refreshed.css"), "utf8");

test("the task-detail metadata grid is no longer split by a parser-corrupt rule", () => {
  assert.doesNotMatch(verde, /\}tail-meta\s*\{/, "no stray selector tail");
  assert.doesNotMatch(verde, /#app \.de\s*\n/, "no truncated selector");
  const start = verde.indexOf("#app .detail-meta {");
  assert.notEqual(start, -1, "the detail metadata rule exists");
  const block = verde.slice(start, verde.indexOf("}", start));
  assert.match(block, /grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(block, /background:\s*var\(--v-surface-2\)/);
});

test("interactive controls share a pressed state and a disabled treatment", () => {
  assert.match(verde, /#app \.btn-ok:active:not\(:disabled\)/);
  assert.match(verde, /#app \.settings-nav button:active:not\(:disabled\)/);
  assert.match(verde, /#app \.task-list-row:active:not\(:disabled\)/);
  assert.match(verde, /#app \.btn-ok:disabled,[\s\S]*?opacity:\s*\.52/);
  assert.match(verde, /#app \.icon-button\s*\{[\s\S]*?min-width:\s*var\(--v-target-min\)/);
});

test("mode previews use the active palette accent instead of a fixed emerald", () => {
  assert.match(verde, /#app \.theme-option\s*\{\s*--pv-accent:\s*var\(--v-accent\);/);
  assert.match(verde, /#app \.settings-panel \.theme-option-system \.theme-preview i:nth-child\(3\)[\s\S]*?var\(--v-accent\)/);
});

test("the Refreshed layer no longer paints emerald focus shadows", () => {
  assert.doesNotMatch(refreshed, /rgba\(\s*11,\s*138,\s*84/);
  assert.match(refreshed, /#app \.composer-box:focus-within[\s\S]*?var\(--v-shadow-em\)/);
});

test("candidate-card selection rings use the accent token", () => {
  assert.match(verde, /#app \.theme-option\.selected\s*\{[\s\S]*?color-mix\(in srgb, var\(--v-accent\)/);
});

test("success status is semantic and stays distinct from the Refreshed accent", () => {
  assert.match(verde, /--v-ok:\s*#097046/, "light gets a semantic success token");
  assert.match(verde, /:root\[data-palette="refreshed"\]\s*\{[^}]*--v-ok:\s*#3f5f14/s);
  assert.match(
    verde,
    /:root\[data-palette="refreshed"\]\[data-theme="dark"\][\s\S]*?--v-ok:\s*#a9d17a/,
    "dark Refreshed keeps its own success green",
  );
  for (const selector of [".status-pill.ok", ".exec-status-ok", ".exec-count.ok", ".api-providers .api-status.ok"]) {
    const start = verde.indexOf(`#app ${selector} {`);
    assert.notEqual(start, -1, `${selector} exists`);
    const block = verde.slice(start, verde.indexOf("}", start));
    assert.match(block, /var\(--v-ok\)/, `${selector} uses --v-ok`);
    assert.doesNotMatch(block, /var\(--v-accent-deep\)/, `${selector} must not reuse the decorative accent`);
  }
});
