// Reader navigation and deterministic page slicing for Study documents.
//
// PDFs and slide decks have real pages. Other formats are paginated for the
// "Pages" reading mode only, in deterministic blocks so page count does not
// depend on window size. "Scroll" mode always shows the continuous document.

import type { StudyDocFormat } from "./studyFormats";

export type StudyReaderMode = "scroll" | "pages";

export const HTML_PAGE_CHARS = 2600;
export const MARKDOWN_PAGE_CHARS = 2200;
export const PLAIN_TEXT_PAGE_CHARS = 2200;
export const SHEET_ROWS_PER_PAGE = 40;

/** Formats whose natural unit is a page/slide open in page mode by default. */
export function defaultReaderMode(format: StudyDocFormat | null | undefined): StudyReaderMode {
  return format === "pdf" || format === "pptx" || format === "odp" ? "pages" : "scroll";
}

export function readerModeLabel(mode: StudyReaderMode): string {
  return mode === "scroll" ? "Scroll" : "Pages";
}

/** Group plain-text paragraphs into pages without cutting a paragraph. */
export function paginatePlainText(paragraphs: string[], maxChars = PLAIN_TEXT_PAGE_CHARS): string[][] {
  const pages: string[][] = [];
  let current: string[] = [];
  let used = 0;
  for (const paragraph of paragraphs) {
    const weight = paragraph.length + 1;
    if (current.length > 0 && used + weight > maxChars) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(paragraph);
    used += weight;
  }
  if (current.length > 0 || pages.length === 0) pages.push(current);
  return pages;
}

/** Split Markdown into blocks without cutting fenced code blocks. */
export function markdownBlocks(text: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    const block = current.join("\n").trim();
    if (block) blocks.push(block);
    current = [];
  };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const marker = /^\s*(```+|~~~+)/.exec(line);
    if (marker) {
      const token = marker[1][0];
      if (fence === null) fence = token;
      else if (fence === token) fence = null;
      current.push(line);
      continue;
    }
    if (fence === null && line.trim() === "") {
      flush();
      continue;
    }
    current.push(line);
  }
  flush();
  return blocks;
}

/** Group Markdown blocks into valid page chunks. */
export function paginateMarkdown(text: string, maxChars = MARKDOWN_PAGE_CHARS): string[] {
  const blocks = markdownBlocks(text);
  if (blocks.length === 0) return [text];
  const pages: string[] = [];
  let current: string[] = [];
  let used = 0;
  for (const block of blocks) {
    const weight = block.length + 2;
    if (current.length > 0 && used + weight > maxChars) {
      pages.push(current.join("\n\n"));
      current = [];
      used = 0;
    }
    current.push(block);
    used += weight;
  }
  if (current.length > 0) pages.push(current.join("\n\n"));
  return pages;
}

interface HtmlBlock {
  html: string;
  weight: number;
  /** True for a table segment; consecutive table segments can still split. */
  table?: boolean;
}

function textWeight(value: string): number {
  return Math.max(24, value.replace(/\s+/g, " ").trim().length + 24);
}

function splitTable(table: HTMLTableElement, ownerDocument: Document, maxChars: number): HtmlBlock[] {
  const rows = Array.from(table.rows);
  if (rows.length === 0) return [{ html: table.outerHTML, weight: 24, table: true }];
  const headerRows = rows.filter((row) => row.parentElement?.tagName.toLowerCase() === "thead");
  const bodyRows = rows.filter((row) => row.parentElement?.tagName.toLowerCase() !== "thead");
  const caption = table.querySelector("caption");
  const colgroup = table.querySelector("colgroup");
  const makeSegment = () => {
    const copy = table.cloneNode(false) as HTMLTableElement;
    if (caption) copy.appendChild(caption.cloneNode(true));
    if (colgroup) copy.appendChild(colgroup.cloneNode(true));
    if (headerRows.length > 0) {
      const thead = ownerDocument.createElement("thead");
      for (const row of headerRows) thead.appendChild(row.cloneNode(true));
      copy.appendChild(thead);
    }
    const tbody = ownerDocument.createElement("tbody");
    copy.appendChild(tbody);
    const headerWeight = headerRows.reduce((sum, row) => sum + textWeight(row.textContent ?? "") + 16, 0);
    return { table: copy, tbody, weight: headerWeight, rows: 0 };
  };
  const segments: HTMLTableElement[] = [];
  let current = makeSegment();
  for (const row of bodyRows) {
    const weight = textWeight(row.textContent ?? "") + 16;
    if (current.rows > 0 && current.weight + weight > maxChars) {
      segments.push(current.table);
      current = makeSegment();
    }
    current.tbody.appendChild(row.cloneNode(true));
    current.rows += 1;
    current.weight += weight;
  }
  segments.push(current.table);
  return segments.map((segment) => ({
    html: segment.outerHTML,
    weight: textWeight(segment.textContent ?? ""),
    table: true,
  }));
}

/** Slice sanitized HTML (DOCX/ODT/RTF) into top-level pages. Tables are split
 *  between rows and keep their header row on each page. */
export function paginateHtml(html: string, maxChars = HTML_PAGE_CHARS): string[] {
  const Parser = globalThis.DOMParser;
  if (!Parser) return [html || ""];
  const parsed = new Parser().parseFromString(`<body>${html}</body>`, "text/html");
  const blocks: HtmlBlock[] = [];
  for (const node of Array.from(parsed.body.childNodes)) {
    if (node.nodeType === 3) {
      const value = (node.textContent ?? "").trim();
      if (!value) continue;
      const paragraph = parsed.createElement("p");
      paragraph.textContent = value;
      blocks.push({ html: paragraph.outerHTML, weight: textWeight(value) });
      continue;
    }
    if (node.nodeType !== 1) continue;
    const element = node as Element;
    if (element.localName === "table") {
      blocks.push(...splitTable(element as HTMLTableElement, parsed, maxChars));
    } else {
      blocks.push({ html: element.outerHTML, weight: textWeight(element.textContent ?? "") });
    }
  }
  if (blocks.length === 0) return [html || ""];
  const pages: string[] = [];
  let current: string[] = [];
  let used = 0;
  for (const block of blocks) {
    if (current.length > 0 && used + block.weight > maxChars) {
      pages.push(current.join(""));
      current = [];
      used = 0;
    }
    current.push(block.html);
    used += block.weight;
  }
  if (current.length > 0) pages.push(current.join(""));
  return pages.length > 0 ? pages : [html || ""];
}

/** Clamp a 1-based page number to a known page count. */
export function clampPage(page: number, pageCount: number): number {
  const count = Math.max(1, Math.floor(pageCount || 1));
  const value = Math.round(Number(page) || 1);
  return Math.min(count, Math.max(1, value));
}
