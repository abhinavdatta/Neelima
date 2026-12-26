// v1.3.0 — API Live Coding Workspace core-logic tests: path sanitization,
// streamed file-block parsing (including streaming unterminated fences) and
// the change preview diff. The apply path itself goes through ui_file_save's
// mandatory baseline and is covered by the FE suites' file-edit tests.
import test from "node:test";
import assert from "node:assert/strict";
import {
  parseLiveCodeFiles,
  sanitizeWorkspacePath,
  diffLines,
  diffSummary,
} from "../src/liveCoding.ts";

test("workspace paths are sanitized: traversal, devices and absolute forms refused", () => {
  assert.equal(sanitizeWorkspacePath("src/main.ts"), "src/main.ts");
  assert.equal(sanitizeWorkspacePath("  src\\deep\\a.rs "), "src/deep/a.rs");
  assert.equal(sanitizeWorkspacePath("../escape.ts"), null);
  assert.equal(sanitizeWorkspacePath("a/../../escape.ts"), null);
  assert.equal(sanitizeWorkspacePath("/absolute.ts"), null);
  assert.equal(sanitizeWorkspacePath("C:\\dev\\x.ts"), null);
  assert.equal(sanitizeWorkspacePath("CON"), null);
  assert.equal(sanitizeWorkspacePath("com1.md"), null);
  assert.equal(sanitizeWorkspacePath("bad<name>.ts"), null);
  assert.equal(sanitizeWorkspacePath(""), null);
});

test("parseLiveCodeFiles stages only path-hinted fences; later blocks win", () => {
  const text = [
    "Here is the plan.",
    "",
    "```ts path=src/a.ts",
    "export const a = 1;",
    "```",
    "",
    "```rust src/lib.rs",
    "pub fn go() {}",
    "```",
    "",
    "```js",
    "// no path hint — never staged",
    "```",
    "",
    "```ts path=src/a.ts",
    "export const a = 2; // refined",
    "```",
  ].join("\n");
  const files = parseLiveCodeFiles(text);
  assert.deepEqual(files.map((f) => f.path).sort(), ["src/a.ts", "src/lib.rs"]);
  const a = files.find((f) => f.path === "src/a.ts");
  assert.match(a?.content ?? "", /a = 2/, "the later refinement wins");
});

test("specialized fences (math/chart/svg) and malformed names are never staged", () => {
  const text = [
    "```math",
    "E = mc^2",
    "```",
    "```svg",
    "<svg></svg>",
    "```",
    "```ts path=../escape.ts",
    "nope",
    "```",
    "```ts path=/absolute.ts",
    "nope",
    "```",
    "",
    "```ts path=src/ok.ts",
    "ok",
    "```",
  ].join("\n");
  const files = parseLiveCodeFiles(text);
  assert.deepEqual(files.map((f) => f.path), ["src/ok.ts"]);
});

test("an unterminated trailing fence is not staged (streaming waits for the close)", () => {
  const text = "```ts path=src/stream.ts\nconst partial = true;";
  assert.deepEqual(parseLiveCodeFiles(text), []);
  const complete = `${text}\n\`\`\``;
  assert.equal(parseLiveCodeFiles(complete).length, 1, "the closed fence stages normally");
});

test("diffLines produces a stable add/del/same preview with common edges hoisted", () => {
  const original = ["line1", "line2", "line3", "line4"].join("\n");
  const staged = ["line1", "line2 changed", "line3", "line4", "line5"].join("\n");
  const diff = diffLines(original, staged);
  assert.equal(diff[0].kind, "same");
  assert.equal(diff[0].text, "line1");
  assert.deepEqual(
    diff.filter((l) => l.kind !== "same").map((l) => `${l.kind}:${l.text}`),
    ["del:line2", "add:line2 changed", "add:line5"],
  );
  const summary = diffSummary(original, staged);
  assert.deepEqual(summary, { added: 2, removed: 1, same: 3 });
  // Empty original = a brand-new file: everything is an addition.
  assert.equal(diffSummary("", staged).added, 5);
});
