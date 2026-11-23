"use strict";
// Dedicated regression tests for restoreFlattenedToolFences.
//
// This function lives inside an IIFE in adapter_runtime.js and is not
// exported. We extract it from the source so tests exercise the actual
// shipped code, not a reimplementation.
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { runInNewContext } = require("node:vm");

const runtimePath = path.join(__dirname, "../src/adapter_runtime.js");
const runtime = fs.readFileSync(runtimePath, "utf8");

// Extract the two private functions the reconstruction depends on.
function extractFunction(source, name) {
  const re = new RegExp(
    `function ${name}\\([^)]*\\)[\\s\\S]*?^  \\}\\n`,
    "m"
  );
  const m = source.match(re);
  if (!m) throw new Error(`could not extract function ${name}`);
  return m[0];
}

const helperSource = `
  ${extractFunction(runtime, "looksLikeToolJson")}
  ${extractFunction(runtime, "restoreFlattenedToolFences")}
`;

function makeTestContext() {
  const context = {
    JSON,
    Array,
    String,
    RegExp,
    console,
  };
  runInNewContext(helperSource, context);
  return {
    looksLikeToolJson: context.looksLikeToolJson,
    restoreFlattenedToolFences: context.restoreFlattenedToolFences,
  };
}

const fns = makeTestContext();
const restoreFlattenedToolFences = fns.restoreFlattenedToolFences;
const looksLikeToolJson = fns.looksLikeToolJson;

// ---- looksLikeToolJson -----------------------------------------------------

test("looksLikeToolJson rejects non-objects", () => {
  assert.equal(looksLikeToolJson("not json"), false);
  assert.equal(looksLikeToolJson("[1,2]"), false);
  assert.equal(looksLikeToolJson("42"), false);
  assert.equal(looksLikeToolJson("null"), false);
  assert.equal(looksLikeToolJson(""), false);
});

test("looksLikeToolJson requires id and tool", () => {
  assert.equal(looksLikeToolJson('{"id":"1","tool":"write","args":{}}'), true);
  assert.equal(looksLikeToolJson('{"tool":"write","args":{}}'), false);
  assert.equal(looksLikeToolJson('{"id":"1","args":{}}'), false);
});

test("looksLikeToolJson accepts missing/optional args", () => {
  assert.equal(looksLikeToolJson('{"id":"1","tool":"read"}'), true);
  assert.equal(looksLikeToolJson('{"id":"1","tool":"read","k":null}'), true);
  assert.equal(looksLikeToolJson('{"id":"1","tool":"read","k":"x"}'), true);
});

test("looksLikeToolJson rejects non-object args", () => {
  assert.equal(looksLikeToolJson('{"id":"1","tool":"write","args":"x"}'), false);
});

// ---- restoreFlattenedToolFences: no backtick restriction -------------------

test("restoreFlattenedToolFences returns empty text unchanged", () => {
  assert.equal(restoreFlattenedToolFences(""), "");
});

test("restoreFlattenedToolFences returns null unchanged", () => {
  assert.equal(restoreFlattenedToolFences(null), null);
});

test("restoreFlattenedToolFences returns normal Markdown unchanged", () => {
  const md = "# Title\n\nSome text here.\n\n- item 1\n- item 2\n";
  assert.equal(restoreFlattenedToolFences(md), md);
});

test("restoreFlattenedToolFences keeps backticks in prose", () => {
  const text = "Run `npm install` and then `node index.js` to start.";
  assert.equal(restoreFlattenedToolFences(text), text);
});

test("restoreFlattenedToolFences keeps code fences in prose", () => {
  const text = "```js\nconsole.log(\"hi\");\n```";
  assert.equal(restoreFlattenedToolFences(text), text);
});

// ---- restoreFlattenedToolFences: tool call reconstruction ------------------

test("restoreFlattenedToolFences wraps a simple tool call", () => {
  const input = "tool\n{\"id\":\"call-1\",\"tool\":\"write\",\"args\":{\"path\":\"a.txt\",\"content\":\"hello\"}}";
  const out = restoreFlattenedToolFences(input);
  assert.ok(out.includes("```tool"), "opens a tool fence");
  assert.ok(out.includes("```"), "closes a tool fence");
  const inner = out.split("```tool\n")[1].split("\n```")[0];
  assert.equal(JSON.parse(inner).tool, "write");
  assert.equal(JSON.parse(inner).args.path, "a.txt");
});

test("restoreFlattenedToolFences wraps multiple tool calls in sequence", () => {
  const input =
    "tool\n{\"id\":\"c1\",\"tool\":\"read\",\"args\":{\"path\":\"a.txt\"}}\n\n" +
    "tool\n{\"id\":\"c2\",\"tool\":\"write\",\"args\":{\"path\":\"b.txt\",\"content\":\"x\"}}";
  const out = restoreFlattenedToolFences(input);
  assert.equal(out.match(/```tool/g).length, 2, "two tool fences opened");
  const closingFences = out.split("\n").filter((line) => line.trim() === "```").length;
  assert.equal(closingFences, 2, "two tool fences closed");
});

test("restoreFlattenedToolFences wraps a tool call surrounded by prose", () => {
  const input =
    "I will create that file now.\n\n" +
    "tool\n{\"id\":\"c1\",\"tool\":\"write\",\"args\":{\"path\":\"a.txt\",\"content\":\"hello\"}}\n\n" +
    "Done.";
  const out = restoreFlattenedToolFences(input);
  assert.ok(out.includes("I will create that file now."));
  assert.ok(out.includes("Done."));
  assert.ok(out.includes("```tool"));
  assert.ok(out.includes("```"));
});

// ---- restoreFlattenedToolFences: nested JSON -------------------------------

test("restoreFlattenedToolFences handles nested args object", () => {
  const payload = {
    id: "c1",
    tool: "edit",
    args: {
      path: "src/x.ts",
      oldStr: "foo\nbar",
      newStr: "baz\nqux",
      options: { count: 1, replaceAll: false },
    },
  };
  const input = "tool\n" + JSON.stringify(payload);
  const out = restoreFlattenedToolFences(input);
  const inner = out.split("```tool\n")[1].split("\n```")[0];
  const parsed = JSON.parse(inner);
  assert.equal(parsed.tool, "edit");
  assert.equal(parsed.args.path, "src/x.ts");
  assert.equal(parsed.args.options.count, 1);
  assert.equal(parsed.args.options.replaceAll, false);
});

test("restoreFlattenedToolFences handles deeply nested JSON", () => {
  const payload = {
    id: "c1",
    tool: "write",
    args: { path: "a.json", content: { level1: { level2: { level3: "deep" } } } },
  };
  const input = "tool\n" + JSON.stringify(payload);
  const out = restoreFlattenedToolFences(input);
  const inner = out.split("```tool\n")[1].split("\n```")[0];
  const parsed = JSON.parse(inner);
  assert.equal(parsed.args.content.level1.level2.level3, "deep");
});

// ---- restoreFlattenedToolFences: escaped quotes and braces in strings ------

test("restoreFlattenedToolFences handles escaped quotes inside string values", () => {
  const payload = {
    id: "c1",
    tool: "write",
    args: { path: "a.txt", content: 'say "hello" then "world"' },
  };
  const input = "tool\n" + JSON.stringify(payload);
  const out = restoreFlattenedToolFences(input);
  const inner = out.split("```tool\n")[1].split("\n```")[0];
  const parsed = JSON.parse(inner);
  assert.equal(parsed.args.content, 'say "hello" then "world"');
});

test("restoreFlattenedToolFences handles backticks inside string values", () => {
  const payload = {
    id: "c1",
    tool: "write",
    args: { path: "a.txt", content: "run `cmd` here" },
  };
  const input = "tool\n" + JSON.stringify(payload);
  const out = restoreFlattenedToolFences(input);
  assert.ok(out.includes("```tool"), "backticks inside strings must not prevent wrapping");
  const inner = out.split("```tool\n")[1].split("\n```")[0];
  const parsed = JSON.parse(inner);
  assert.equal(parsed.args.content, "run `cmd` here");
});

test("restoreFlattenedToolFences handles braces inside string values", () => {
  const payload = {
    id: "c1",
    tool: "write",
    args: { path: "a.txt", content: "obj = { a: 1, b: { c: 2 } }" },
  };
  const input = "tool\n" + JSON.stringify(payload);
  const out = restoreFlattenedToolFences(input);
  assert.ok(out.includes("```tool"));
  const inner = out.split("```tool\n")[1].split("\n```")[0];
  const parsed = JSON.parse(inner);
  assert.equal(parsed.args.content, "obj = { a: 1, b: { c: 2 } }");
});

// ---- restoreFlattenedToolFences: malformed / non-tool input ----------------

test("restoreFlattenedToolFences does not wrap closing-brace-only junk", () => {
  const input = "tool\nnot json at all\n}";
  const out = restoreFlattenedToolFences(input);
  assert.ok(!out.includes("```tool"), "non-tool JSON must not be wrapped");
  assert.equal(out, input, "text unchanged when no tool call found");
});

test("restoreFlattenedToolFences does not wrap malformed tool JSON", () => {
  const input = "tool\n{\"id\":\"c1\",\"tool\":\"write\",\"args\":{broken}";
  const out = restoreFlattenedToolFences(input);
  assert.ok(!out.includes("```tool"), "malformed JSON must not be wrapped");
});

test("restoreFlattenedToolFences does not wrap arrays", () => {
  const input = "tool\n[1,2,3]";
  const out = restoreFlattenedToolFences(input);
  assert.ok(!out.includes("```tool"));
  assert.equal(out, input);
});

test("restoreFlattenedToolFences does not wrap when the body stops at first brace prematurely", () => {
  const payload = {
    id: "c1",
    tool: "write",
    args: { path: "a.txt", content: "{ nested: true }" },
  };
  const input = "tool\n" + JSON.stringify(payload);
  const out = restoreFlattenedToolFences(input);
  assert.ok(out.includes("```tool"), "nested braces must be tracked across depth");
  const inner = out.split("```tool\n")[1].split("\n```")[0];
  const parsed = JSON.parse(inner);
  assert.equal(parsed.args.path, "a.txt");
});

// ---- restoreFlattenedToolFences: preserves text when no tool calls ---------

test("restoreFlattenedToolFences returns text unchanged when no tool fences present", () => {
  const input = "Just some normal conversation text.\n\nNothing to see here.";
  assert.equal(restoreFlattenedToolFences(input), input);
});

test("restoreFlattenedToolFences handles empty lines between tool and JSON", () => {
  const input = "tool\n\n{\"id\":\"c1\",\"tool\":\"read\",\"args\":{\"path\":\"a.txt\"}}";
  const out = restoreFlattenedToolFences(input);
  assert.ok(!out.includes("```tool"), "blank line at top level: not a tool block");
});

test("restoreFlattenedToolFences handles arrays nested inside args", () => {
  const payload = {
    id: "c1",
    tool: "write",
    args: { path: "a.txt", files: ["a.txt", "b.txt"], count: 3 },
  };
  const input = "tool\n" + JSON.stringify(payload);
  const out = restoreFlattenedToolFences(input);
  const inner = out.split("```tool\n")[1].split("\n```")[0];
  const parsed = JSON.parse(inner);
  assert.deepEqual(parsed.args.files, ["a.txt", "b.txt"]);
  assert.equal(parsed.args.count, 3);
});

test("restoreFlattenedToolFences preserves incomplete JSON unchanged", () => {
  const input = "tool\n{\"id\":\"c1\",\"tool\":\"write\",\"args\":{\"path\":\"a.txt\"";
  const out = restoreFlattenedToolFences(input);
  assert.ok(!out.includes("```tool"), "incomplete JSON must not be wrapped");
  assert.equal(out, input, "incomplete JSON returned unchanged");
});

test("restoreFlattenedToolFences does not treat quoted JSON examples as tool calls", () => {
  const input = "Here is an example:\n\n\`\`\`json\n{\"id\":\"c1\",\"tool\":\"write\",\"args\":{\"path\":\"a.txt\"}}\n\`\`\`\n";
  const out = restoreFlattenedToolFences(input);
  assert.ok(!out.includes("```tool"), "quoted JSON example must not be wrapped");
  assert.equal(out, input, "Markdown with JSON example unchanged");
});
