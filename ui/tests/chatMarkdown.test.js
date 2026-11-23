// 3Q-3b-1 pure parser/security tests. The parser is intentionally small: it
// must recognize the approved subset, keep unknown syntax literal, and never
// produce a node that could load a resource or execute markup.
import test from "node:test";
import assert from "node:assert/strict";
import { MARKDOWN_MAX_CHARS, parseInline, parseMarkdown } from "../src/chatMarkdown.ts";

const only = (source) => {
  const parsed = parseMarkdown(source);
  assert.equal(parsed.tooLarge, false);
  assert.ok(parsed.blocks.length > 0, `expected blocks for: ${source}`);
  return parsed;
};

test("headings, paragraphs and adjacent blocks are parsed in order", () => {
  const parsed = only("# Title\n\nFirst line\nsecond line\n\n## Section");
  assert.equal(parsed.blocks[0].type, "heading");
  assert.equal(parsed.blocks[0].level, 1);
  assert.equal(parsed.blocks[1].type, "paragraph");
  assert.deepEqual(parsed.blocks[1].children, [
    { type: "text", value: "First line" },
    { type: "break" },
    { type: "text", value: "second line" },
  ]);
  assert.equal(parsed.blocks[2].level, 2);
});

test("unordered and ordered lists are recognized separately", () => {
  const unordered = only("- one\n- two");
  assert.deepEqual(unordered.blocks[0], {
    type: "list",
    ordered: false,
    items: [[{ type: "text", value: "one" }], [{ type: "text", value: "two" }]],
  });

  const ordered = only("1. first\n2) second");
  assert.equal(ordered.blocks[0].type, "list");
  assert.equal(ordered.blocks[0].ordered, true);
  assert.equal(ordered.blocks[0].items.length, 2);
});

test("blockquotes and fenced code keep their content literal", () => {
  const quote = only("> quoted **text**\n> second line");
  assert.equal(quote.blocks[0].type, "blockquote");
  assert.deepEqual(quote.blocks[0].children[1], { type: "strong", children: [{ type: "text", value: "text" }] });
  assert.deepEqual(quote.blocks[0].children.slice(-2), [
    { type: "break" },
    { type: "text", value: "second line" },
  ]);

  const code = only("```ts\nconst x = `<script>`;\n```");
  assert.deepEqual(code.blocks[0], {
    type: "code",
    lang: "ts",
    text: "const x = `<script>`;",
  });
});

test("inline code, bold and italic are parsed without interpreting inner markup", () => {
  assert.deepEqual(parseInline("`**not bold**`"), [{ type: "code", value: "**not bold**" }]);
  assert.deepEqual(parseInline("**bold** and *italic*"), [
    { type: "strong", children: [{ type: "text", value: "bold" }] },
    { type: "text", value: " and " },
    { type: "em", children: [{ type: "text", value: "italic" }] },
  ]);
  assert.deepEqual(parseInline("_italic_ and snake_case"), [
    { type: "em", children: [{ type: "text", value: "italic" }] },
    { type: "text", value: " and snake_case" },
  ]);
});

test("simple pipe tables preserve alignment and pad short rows", () => {
  const parsed = only("| A | B | C |\n| --- | :---: | ---: |\n| 1 | 2 | 3 |\n| 4 |");
  const table = parsed.blocks[0];
  assert.equal(table.type, "table");
  assert.deepEqual(table.align, ["left", "center", "right"]);
  assert.equal(table.header.length, 3);
  assert.equal(table.rows.length, 2);
  assert.deepEqual(table.rows[1][2], [], "short rows are padded without inventing content");
});

test("links reveal their text and destination as inert text; images expose alt only", () => {
  assert.deepEqual(parseInline("[docs](https://example.test/a)"), [
    {
      type: "link",
      children: [{ type: "text", value: "docs" }],
      destination: "https://example.test/a",
    },
  ]);
  assert.deepEqual(parseInline("[bad](javascript:alert)"), [
    {
      type: "link",
      children: [{ type: "text", value: "bad" }],
      destination: "javascript:alert",
    },
  ]);
  assert.deepEqual(parseInline("![alt text](https://example.test/a.png)"), [
    { type: "image", alt: "alt text" },
  ]);
});

test("raw HTML remains literal text and is never parsed as a node", () => {
  const parsed = only("<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>");
  assert.equal(parsed.blocks[0].type, "paragraph");
  assert.equal(parsed.blocks[0].children[0].type, "text");
  assert.equal(parsed.blocks[0].children[0].value, "<script>alert(1)</script>");
  assert.equal(parsed.blocks[1].children[0].value, "<img src=x onerror=alert(1)>");
});

test("malformed and incomplete syntax degrades to literal text", () => {
  assert.deepEqual(parseInline("**unclosed bold"), [
    { type: "text", value: "**unclosed bold" },
  ]);
  assert.deepEqual(parseInline("[unclosed](destination"), [
    { type: "text", value: "[unclosed](destination" },
  ]);
  const fence = only("```\nno closing fence\nstill code");
  assert.equal(fence.blocks[0].type, "code");
  assert.equal(fence.blocks[0].text, "no closing fence\nstill code");
  const table = only("| not a table |\njust text");
  assert.equal(table.blocks[0].type, "paragraph", "a missing separator never becomes a table");
});

test("adjacent supported blocks do not swallow one another", () => {
  const parsed = only("# H\n- a\n- b\n> quote\n```\ncode\n```\nafter");
  assert.deepEqual(parsed.blocks.map((block) => block.type), [
    "heading",
    "list",
    "blockquote",
    "code",
    "paragraph",
  ]);
});

test("large input is bounded without claiming to be an empty message", () => {
  const source = "# " + "a".repeat(MARKDOWN_MAX_CHARS);
  const parsed = parseMarkdown(source);
  assert.equal(parsed.tooLarge, true);
  assert.deepEqual(parsed.blocks, []);

  const exactly = parseMarkdown("x".repeat(MARKDOWN_MAX_CHARS));
  assert.equal(exactly.tooLarge, false);
  assert.equal(exactly.blocks.length, 1);
});

test("deep inline nesting stops safely instead of recursing without a bound", () => {
  const source = "*".repeat(40) + "x" + "*".repeat(40);
  const nodes = parseInline(source);
  assert.ok(nodes.length > 0);
  assert.match(JSON.stringify(nodes), /x/);
});
