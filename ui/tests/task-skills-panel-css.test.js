import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const verde = readFileSync(join(here, "..", "src", "verde.css"), "utf8");

const ruleBlock = (selector) => {
  const start = verde.indexOf(selector);
  assert.notEqual(start, -1, `rule exists: ${selector}`);
  const open = verde.indexOf("{", start);
  const close = verde.indexOf("}", open);
  return verde.slice(open, close + 1);
};

test("the task-skills popover is right-aligned like the project context popover", () => {
  const block = ruleBlock("#app .capsule-details > .task-skills-panel {");
  assert.match(block, /left:\s*auto;/);
  assert.match(block, /right:\s*0;/);
  assert.match(block, /width:\s*min\(430px, calc\(100vw - 130px\)\)/);
});

test("the project context popover keeps the same alignment and width", () => {
  const block = ruleBlock("#app .task-context-picker > .task-skills-panel {");
  assert.match(block, /left:\s*auto;/);
  assert.match(block, /right:\s*0;/);
  assert.match(block, /width:\s*min\(430px, calc\(100vw - 130px\)\)/);
});
