// Guards for the approval-card summary helper (ui/src/approvalSummary.ts).
// Presentation only: the helper must read arguments, never mutate them.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { transformSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "../src/approvalSummary.ts"), "utf8");
const stripped = transformSync(source, { loader: "ts", format: "cjs", legalComments: "none" }).code;
const mod = { exports: {} };
new Function("module", "exports", stripped)(mod, mod.exports);
const { summarizeToolCall } = mod.exports;

test("file tools summarise their action and path without the JSON", () => {
  assert.deepEqual(summarizeToolCall("write_file", { path: "src/app.ts", content: "x" }), {
    action: "Write",
    target: "src/app.ts",
  });
  assert.deepEqual(summarizeToolCall("read_file", { file: "README.md" }), {
    action: "Read",
    target: "README.md",
  });
  assert.deepEqual(summarizeToolCall("edit_file", { file_path: "src/agent.rs" }), {
    action: "Edit",
    target: "src/agent.rs",
  });
});

test("run_command prefers the command even when other string arguments exist", () => {
  assert.deepEqual(
    summarizeToolCall("run_command", { cwd: "src", command: "npm test", timeout_secs: 30 }),
    { action: "Run command", target: "npm test" },
  );
});

test("search-style tools expose their pattern or folder", () => {
  assert.deepEqual(summarizeToolCall("grep", { pattern: "TODO", path: "src" }), {
    action: "Search files",
    target: "src",
  });
  assert.deepEqual(summarizeToolCall("list_dir", { dir: "ui/tests" }), {
    action: "List folder",
    target: "ui/tests",
  });
});

test("an unknown tool still names its subject from the first string argument", () => {
  assert.deepEqual(summarizeToolCall("mystery_tool", { note: "hello", count: 2 }), {
    action: "mystery_tool",
    target: "hello",
  });
});

test("missing or non-object arguments produce no target", () => {
  assert.deepEqual(summarizeToolCall("write_file", null), { action: "Write", target: null });
  assert.deepEqual(summarizeToolCall("write_file", "not-an-object"), { action: "Write", target: null });
  assert.deepEqual(summarizeToolCall("write_file", []), { action: "Write", target: null });
  assert.deepEqual(summarizeToolCall("write_file", { path: "   " }), { action: "Write", target: null });
});

test("long commands are truncated with a visible ellipsis, bounded by maxLen", () => {
  const long = "x".repeat(400);
  const summary = summarizeToolCall("run_command", { command: long });
  assert.equal(summary.target.length, 140);
  assert.match(summary.target, /…$/);
  assert.equal(summarizeToolCall("run_command", { command: long }, 10).target.length, 10);
});

test("summarising never mutates the arguments it reads", () => {
  const args = { path: "a.txt", content: "body" };
  const before = JSON.stringify(args);
  summarizeToolCall("write_file", args);
  assert.equal(JSON.stringify(args), before);
});
