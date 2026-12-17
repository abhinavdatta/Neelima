// Safe, deliberately small Markdown for assistant messages.
//
// This is not a general Markdown implementation. It recognizes exactly the
// subset the chat surface needs and returns a small AST that is rendered with
// Preact text nodes and elements. There is no HTML parsing and no `innerHTML`
// anywhere: raw HTML in a reply is just text, images never become image
// requests, and links never become navigable anchors.
//
// Large messages are not silently cut. Above MARKDOWN_MAX_CHARS the renderer
// gets `tooLarge` and shows the complete original text as plain, selectable
// text with an explicit notice instead of parsing it.

export const MARKDOWN_MAX_CHARS = 200_000;

export type MarkdownAlign = "left" | "center" | "right";

export type InlineNode =
  | { type: "text"; value: string }
  | { type: "break" }
  | { type: "code"; value: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "em"; children: InlineNode[] }
  | { type: "link"; children: InlineNode[]; destination: string }
  | { type: "image"; alt: string; destination?: string };

export type MarkdownBlock =
  | { type: "paragraph"; children: InlineNode[] }
  | { type: "heading"; level: number; children: InlineNode[] }
  | { type: "code"; lang: string; text: string }
  | { type: "blockquote"; children: InlineNode[] }
  | { type: "list"; ordered: boolean; items: InlineNode[][] }
  | {
      type: "table";
      align: MarkdownAlign[];
      header: InlineNode[][];
      rows: InlineNode[][][];
    };

export interface ParsedMarkdown {
  blocks: MarkdownBlock[];
  /** The input exceeded the parser bound; blocks is empty and the caller must
   *  show the original text rather than treating this as an empty message. */
  tooLarge: boolean;
}

interface Fence {
  char: "`" | "~";
  length: number;
  lang: string;
}

const blank = (line: string) => line.trim() === "";

function fenceAt(line: string): Fence | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return null;
  const marker = match[1];
  const info = match[2].trim();
  return {
    char: marker[0] as "`" | "~",
    length: marker.length,
    lang: info.split(/\s+/)[0]?.slice(0, 40) ?? "",
  };
}

function isFenceClose(line: string, open: Fence): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
  return Boolean(match && match[1][0] === open.char && match[1].length >= open.length);
}

function headingAt(line: string): { level: number; text: string } | null {
  const match = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/.exec(line);
  if (!match) return null;
  return { level: match[1].length, text: match[2] ?? "" };
}

function listItemAt(line: string): { ordered: boolean; text: string } | null {
  const match = /^ {0,3}([-*+]|\d{1,9}[.)])[ \t]+(.*)$/.exec(line);
  if (!match) return null;
  return { ordered: /^\d/.test(match[1]), text: match[2] };
}

function isQuote(line: string): boolean {
  return /^ {0,3}>/.test(line);
}

function quoteText(line: string): string {
  return line.replace(/^ {0,3}>\s?/, "");
}

function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|")) row = row.slice(0, -1);
  return row.split("|").map((cell) => cell.trim());
}

function tableAlign(line: string): MarkdownAlign[] | null {
  if (!line.includes("|")) return null;
  const cells = splitRow(line);
  if (cells.length === 0) return null;
  const align: MarkdownAlign[] = [];
  for (const cell of cells) {
    const match = /^(:?)-{3,}(:?)$/.exec(cell);
    if (!match) return null;
    align.push(match[1] && match[2] ? "center" : match[2] ? "right" : "left");
  }
  return align;
}

function isTableStart(lines: string[], index: number): { align: MarkdownAlign[] } | null {
  if (index + 1 >= lines.length) return null;
  if (!lines[index].includes("|")) return null;
  const align = tableAlign(lines[index + 1]);
  return align ? { align } : null;
}

function startsBlock(lines: string[], index: number): boolean {
  const line = lines[index];
  return Boolean(
    fenceAt(line) ||
      headingAt(line) ||
      isQuote(line) ||
      listItemAt(line) ||
      isTableStart(lines, index),
  );
}

function text(value: string): InlineNode {
  return { type: "text", value };
}

function appendInline(nodes: InlineNode[], node: InlineNode): void {
  if (node.type === "text") {
    if (!node.value) return;
    const last = nodes[nodes.length - 1];
    if (last?.type === "text") {
      last.value += node.value;
      return;
    }
  }
  nodes.push(node);
}

function findClosing(source: string, marker: string, from: number): number {
  return source.indexOf(marker, from);
}

/** Parse inline content. Unknown or incomplete constructs stay literal text,
 *  which is the safe default for model output. */
function parseInlineDepth(source: string, depth: number, media = false): InlineNode[] {
  // Bounded recursion: deeply nested formatting degrades to literal text.
  if (depth > 8) return [text(source)];
  const nodes: InlineNode[] = [];
  let index = 0;

  while (index < source.length) {
    const char = source[index];

    if (char === "\\" && index + 1 < source.length && /[\\`*_{}\[\]()#+\-.!|>~]/.test(source[index + 1])) {
      appendInline(nodes, text(source[index + 1]));
      index += 2;
      continue;
    }

    if (char === "\n") {
      appendInline(nodes, { type: "break" });
      index += 1;
      continue;
    }

    if (char === "`") {
      let run = 1;
      while (source[index + run] === "`") run += 1;
      const marker = "`".repeat(run);
      const close = findClosing(source, marker, index + run);
      if (close !== -1) {
        const value = source.slice(index + run, close).replace(/\n/g, " ");
        appendInline(nodes, { type: "code", value });
        index = close + marker.length;
        continue;
      }
      appendInline(nodes, text(marker));
      index += run;
      continue;
    }

    if (char === "!" && source[index + 1] === "[") {
      const close = source.indexOf("](", index + 2);
      const end = close === -1 ? -1 : source.indexOf(")", close + 2);
      if (close !== -1 && end !== -1) {
        const alt = source.slice(index + 2, close).trim();
        const destination = source.slice(close + 2, end).trim();
        appendInline(nodes, media ? { type: "image", alt, destination } : { type: "image", alt });
        index = end + 1;
        continue;
      }
      appendInline(nodes, text("!["));
      index += 2;
      continue;
    }

    if (char === "[") {
      const close = source.indexOf("](", index + 1);
      const end = close === -1 ? -1 : source.indexOf(")", close + 2);
      if (close !== -1 && end !== -1) {
        const label = source.slice(index + 1, close);
        const destination = source.slice(close + 2, end).trim();
        appendInline(nodes, {
          type: "link",
          children: parseInlineDepth(label, depth + 1, media),
          destination,
        });
        index = end + 1;
        continue;
      }
      appendInline(nodes, text("["));
      index += 1;
      continue;
    }

    if (source.startsWith("**", index)) {
      const close = findClosing(source, "**", index + 2);
      if (close !== -1) {
        appendInline(nodes, {
          type: "strong",
          children: parseInlineDepth(source.slice(index + 2, close), depth + 1, media),
        });
        index = close + 2;
        continue;
      }
      appendInline(nodes, text("**"));
      index += 2;
      continue;
    }

    if (char === "*" || char === "_") {
      const previous = source[index - 1] ?? "";
      const next = source[index + 1] ?? "";
      const underscoreBoundary = char !== "_" || (!/\w/.test(previous) && !/\s/.test(next));
      const close = findClosing(source, char, index + 1);
      if (underscoreBoundary && close !== -1 && source[close + 1] !== char) {
        appendInline(nodes, {
          type: "em",
          children: parseInlineDepth(source.slice(index + 1, close), depth + 1, media),
        });
        index = close + 1;
        continue;
      }
      appendInline(nodes, text(char));
      index += 1;
      continue;
    }

    appendInline(nodes, text(char));
    index += 1;
  }

  return nodes;
}

/** Parse inline Markdown without any block structure. */
export function parseInline(source: string, options?: { media?: boolean }): InlineNode[] {
  return parseInlineDepth(source ?? "", 0, options?.media === true);
}

/**
 * Parse the supported block subset. Parsing is a single linear pass over the
 * source and never backtracks across the whole document with an unbounded
 * regular expression. Unclosed fences consume the remaining text as code,
 * which preserves the content and cannot execute it.
 */
export function parseMarkdown(source: string, options?: { media?: boolean }): ParsedMarkdown {
  const media = options?.media === true;
  const inline = (value: string) => parseInlineDepth(value, 0, media);
  const input = typeof source === "string" ? source.replace(/\r\n?/g, "\n") : "";
  if (input.length > MARKDOWN_MAX_CHARS) return { blocks: [], tooLarge: true };

  const lines = input.split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    if (blank(lines[index])) {
      index += 1;
      continue;
    }

    const fence = fenceAt(lines[index]);
    if (fence) {
      index += 1;
      const code: string[] = [];
      while (index < lines.length && !isFenceClose(lines[index], fence)) {
        code.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({ type: "code", lang: fence.lang, text: code.join("\n") });
      continue;
    }

    const heading = headingAt(lines[index]);
    if (heading) {
      blocks.push({ type: "heading", level: heading.level, children: inline(heading.text) });
      index += 1;
      continue;
    }

    const table = isTableStart(lines, index);
    if (table) {
      const headerCells = splitRow(lines[index]);
      const columnCount = Math.max(headerCells.length, table.align.length);
      const normalize = (cells: string[]): string[] =>
        Array.from({ length: columnCount }, (_, column) => cells[column] ?? "");
      const header = normalize(headerCells).map((cell) => inline(cell));
      const rows: InlineNode[][][] = [];
      index += 2;
      while (index < lines.length && !blank(lines[index]) && lines[index].includes("|")) {
        rows.push(normalize(splitRow(lines[index])).map((cell) => inline(cell)));
        index += 1;
      }
      blocks.push({ type: "table", align: table.align, header, rows });
      continue;
    }

    if (isQuote(lines[index])) {
      const quoted: string[] = [];
      while (index < lines.length && isQuote(lines[index])) {
        quoted.push(quoteText(lines[index]));
        index += 1;
      }
      blocks.push({ type: "blockquote", children: inline(quoted.join("\n")) });
      continue;
    }

    const firstItem = listItemAt(lines[index]);
    if (firstItem) {
      const items: InlineNode[][] = [];
      while (index < lines.length) {
        const item = listItemAt(lines[index]);
        if (!item || item.ordered !== firstItem.ordered) break;
        items.push(inline(item.text));
        index += 1;
      }
      blocks.push({ type: "list", ordered: firstItem.ordered, items });
      continue;
    }

    const paragraph: string[] = [lines[index]];
    index += 1;
    while (index < lines.length && !blank(lines[index]) && !startsBlock(lines, index)) {
      paragraph.push(lines[index]);
      index += 1;
    }
    blocks.push({ type: "paragraph", children: inline(paragraph.join("\n")) });
  }

  return { blocks, tooLarge: false };
}
