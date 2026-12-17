/** Local parsers for Office and OpenDocument files.
 *
 * Only JSZip (reading the package) and the browser XML parser are used. No
 * macros, scripts, external links or remote resources are loaded: every
 * archive part is read as bytes or XML, and images are turned into data URLs
 * from the package itself. Parsers cap rows, columns and slides so a large or
 * hostile file cannot freeze the window. */
import type JSZipType from "jszip";
import { escapeHtml } from "./studyFormats";

async function openZip(bytes: ArrayBuffer): Promise<JSZipType> {
  const JSZip = (await import("jszip")).default;
  return JSZip.loadAsync(bytes);
}

const MAX_SHEET_ROWS = 500;
const MAX_SHEET_COLS = 60;
const MAX_SLIDES = 150;

export interface SheetCell {
  text: string;
  formula?: string;
  rowSpan?: number;
  colSpan?: number;
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
}

export interface SheetModel {
  name: string;
  rows: SheetCell[][];
  rowCount: number;
  columnCount: number;
  truncated?: boolean;
}

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  size?: number;
}

export interface TextParagraph {
  runs: TextRun[];
  align?: "left" | "center" | "right" | "justify";
  bullet?: boolean;
}

export type SlideElement = {
  kind: "text" | "image" | "table";
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
  paragraphs?: TextParagraph[];
  src?: string;
  rows?: string[][];
} ;

export interface SlideModel {
  index: number;
  title: string;
  elements: SlideElement[];
  background?: string;
}

export interface PresentationModel {
  slideWidth: number;
  slideHeight: number;
  widthPt: number;
  heightPt: number;
  slides: SlideModel[];
  truncated?: boolean;
}

function parseXml(text: string): Document {
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) throw new Error("The document XML is damaged.");
  return doc;
}

function all(root: ParentNode, local: string): Element[] {
  return Array.from(root.querySelectorAll("*")).filter((element) => element.localName === local);
}

function child(parent: Element | null | undefined, local: string): Element | null {
  if (!parent) return null;
  for (const node of Array.from(parent.children)) {
    if (node.localName === local) return node;
  }
  return null;
}

function children(parent: Element | null | undefined, local: string): Element[] {
  if (!parent) return [];
  return Array.from(parent.children).filter((node) => node.localName === local);
}

function attr(element: Element | null | undefined, name: string): string {
  if (!element) return "";
  const direct = element.getAttribute(name);
  if (direct !== null) return direct;
  // Namespaced attributes such as r:id or xlink:href keep their prefix in the
  // parsed XML; fall back to a local-name search when a package uses another.
  const local = name.includes(":") ? name.split(":").pop()! : name;
  for (const item of Array.from(element.attributes)) {
    if (item.localName === local) return item.value;
  }
  return "";
}

function textOf(element: Element | null | undefined): string {
  return element ? (element.textContent ?? "") : "";
}

function resolveZipPath(baseDir: string, target: string): string {
  if (!target) return "";
  if (target.startsWith("/")) return target.slice(1);
  const parts = `${baseDir}/${target}`.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

function mimeOf(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  if (ext === "svg") return "image/svg+xml";
  if (ext === "bmp") return "image/bmp";
  return "image/png";
}

async function readRels(zip: JSZipType, relsPath: string): Promise<Record<string, string>> {
  const file = zip.file(relsPath);
  if (!file) return {};
  const doc = parseXml(await file.async("string"));
  const map: Record<string, string> = {};
  for (const rel of all(doc, "Relationship")) {
    map[attr(rel, "Id")] = attr(rel, "Target");
  }
  return map;
}

async function mediaDataUrl(zip: JSZipType, path: string, cache: Map<string, string>): Promise<string> {
  if (cache.has(path)) return cache.get(path)!;
  const file = zip.file(path);
  if (!file) return "";
  const base64 = await file.async("base64");
  const url = `data:${mimeOf(path)};base64,${base64}`;
  cache.set(path, url);
  return url;
}

function cellRef(ref: string): { row: number; col: number } {
  const match = /^([A-Z]+)(\d+)$/i.exec(ref.trim());
  if (!match) return { row: 0, col: 0 };
  let col = 0;
  for (const char of match[1].toUpperCase()) col = col * 26 + (char.charCodeAt(0) - 64);
  return { row: Math.max(1, Number(match[2])) - 1, col: col - 1 };
}

function parseRange(range: string): { r1: number; c1: number; r2: number; c2: number } | null {
  const [start, end] = range.split(":");
  const a = cellRef(start ?? "");
  const b = cellRef(end ?? start ?? "");
  if (!start) return null;
  return {
    r1: Math.min(a.row, b.row),
    c1: Math.min(a.col, b.col),
    r2: Math.max(a.row, b.row),
    c2: Math.max(a.col, b.col),
  };
}

interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
  numFmt?: string;
}

function excelSerialToDate(serial: number): Date {
  const utc = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(utc);
}

function formatExcelValue(raw: string, isNumeric: boolean, style: CellStyle | undefined): string {
  if (!isNumeric) return raw;
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  const fmt = style?.numFmt ?? "";
  if (fmt) {
    const clean = fmt.replace(/\[[^\]]*\]/g, "").replace(/"[^"]*"/g, "");
    const isPercent = clean.includes("%");
    if (isPercent) {
      const decimals = (clean.split(".")[1]?.match(/[0#]/g) ?? []).length;
      return `${(value * 100).toFixed(Math.min(6, decimals))}%`;
    }
    if (/[ymdhs]/i.test(clean) && !/^[#0.,]+$/.test(clean)) {
      const date = excelSerialToDate(value);
      if (!Number.isNaN(date.getTime())) {
        return clean.toLowerCase().includes("h")
          ? date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
          : date.toLocaleDateString(undefined, { dateStyle: "medium" });
      }
    }
  }
  return raw;
}

/** Parse an .xlsx workbook into sheets with values, cached formula results,
 *  basic character formatting, merged cells and number/date formatting. */
export async function parseXlsx(bytes: ArrayBuffer): Promise<SheetModel[]> {
  const zip = await openZip(bytes);
  const workbookFile = zip.file("xl/workbook.xml");
  if (!workbookFile) throw new Error("This file is not a valid Excel workbook.");
  const workbook = parseXml(await workbookFile.async("string"));
  const rels = await readRels(zip, "xl/_rels/workbook.xml.rels");

  const sharedStrings: string[] = [];
  const sharedFile = zip.file("xl/sharedStrings.xml");
  if (sharedFile) {
    const shared = parseXml(await sharedFile.async("string"));
    for (const item of all(shared, "si")) {
      sharedStrings.push(all(item, "t").map((node) => textOf(node)).join(""));
    }
  }

  const styles: CellStyle[] = [];
  const stylesFile = zip.file("xl/styles.xml");
  if (stylesFile) {
    const styleDoc = parseXml(await stylesFile.async("string"));
    const fonts = children(child(styleDoc.documentElement, "fonts"), "font").map((font) => ({
      bold: child(font, "b") !== null,
      italic: child(font, "i") !== null,
    }));
    const customFormats: Record<number, string> = {};
    for (const node of all(styleDoc, "numFmt")) {
      customFormats[Number(attr(node, "numFmtId"))] = attr(node, "formatCode");
    }
    const builtIn: Record<number, string> = {
      0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%",
      14: "m/d/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM",
      19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "m/d/yyyy h:mm",
      37: "#,##0 ;(#,##0)", 38: "#,##0 ;[Red](#,##0)", 39: "#,##0.00;(#,##0.00)",
      40: "#,##0.00;[Red](#,##0.00)", 49: "@",
    };
    const cellXfs = child(styleDoc.documentElement, "cellXfs");
    for (const xf of children(cellXfs, "xf")) {
      const fontId = Number(attr(xf, "fontId")) || 0;
      const numFmtId = Number(attr(xf, "numFmtId")) || 0;
      const alignment = child(xf, "alignment");
      const horizontal = attr(alignment, "horizontal");
      styles.push({
        bold: fonts[fontId]?.bold,
        italic: fonts[fontId]?.italic,
        align: horizontal === "center" || horizontal === "right" || horizontal === "left" ? horizontal : undefined,
        numFmt: customFormats[numFmtId] ?? builtIn[numFmtId],
      });
    }
  }

  const sheetNodes = all(workbook, "sheet");
  const sheets: SheetModel[] = [];
  for (const sheetNode of sheetNodes.slice(0, 40)) {
    const name = attr(sheetNode, "name") || `Sheet ${sheets.length + 1}`;
    const target = rels[attr(sheetNode, "r:id")] ?? attr(sheetNode, "id");
    const sheetPath = resolveZipPath("xl", target || `worksheets/sheet${sheets.length + 1}.xml`);
    const sheetFile = zip.file(sheetPath);
    if (!sheetFile) continue;
    const sheetDoc = parseXml(await sheetFile.async("string"));

    const map = new Map<string, SheetCell>();
    const merges: { r1: number; c1: number; r2: number; c2: number }[] = [];
    let maxRow = 0;
    let maxCol = 0;
    let truncated = false;

    for (const mergeNode of all(sheetDoc, "mergeCell")) {
      const range = parseRange(attr(mergeNode, "ref"));
      if (range) merges.push(range);
    }

    for (const rowNode of all(sheetDoc, "row")) {
      for (const cellNode of children(rowNode, "c")) {
        const ref = cellRef(attr(cellNode, "r"));
        if (ref.row >= MAX_SHEET_ROWS || ref.col >= MAX_SHEET_COLS) {
          truncated = true;
          continue;
        }
        maxRow = Math.max(maxRow, ref.row + 1);
        maxCol = Math.max(maxCol, ref.col + 1);
        const type = attr(cellNode, "t");
        const valueNode = child(cellNode, "v");
        const raw = textOf(valueNode);
        const formula = textOf(child(cellNode, "f")).trim();
        let text = "";
        if (type === "s") {
          text = sharedStrings[Number(raw)] ?? "";
        } else if (type === "inlineStr") {
          text = all(cellNode, "t").map((node) => textOf(node)).join("");
        } else if (type === "b") {
          text = raw === "1" ? "TRUE" : "FALSE";
        } else if (type === "str" || type === "e") {
          text = raw;
        } else {
          const style = styles[Number(attr(cellNode, "s")) || 0];
          text = raw === "" ? "" : formatExcelValue(raw, true, style);
        }
        if (!text && !formula) continue;
        const style = styles[Number(attr(cellNode, "s")) || 0];
        map.set(`${ref.row}:${ref.col}`, {
          text,
          formula: formula ? `=${formula.replace(/^=/, "")}` : undefined,
          bold: style?.bold,
          italic: style?.italic,
          align: style?.align,
        });
      }
    }

    const covered = new Set<string>();
    for (const merge of merges) {
      if (merge.r1 >= MAX_SHEET_ROWS || merge.c1 >= MAX_SHEET_COLS) continue;
      const r2 = Math.min(merge.r2, MAX_SHEET_ROWS - 1);
      const c2 = Math.min(merge.c2, MAX_SHEET_COLS - 1);
      const topLeft = map.get(`${merge.r1}:${merge.c1}`) ?? { text: "" };
      topLeft.rowSpan = Math.max(1, Math.min(200, r2 - merge.r1 + 1));
      topLeft.colSpan = Math.max(1, Math.min(100, c2 - merge.c1 + 1));
      map.set(`${merge.r1}:${merge.c1}`, topLeft);
      for (let r = merge.r1; r <= r2; r++) {
        for (let c = merge.c1; c <= c2; c++) {
          if (r === merge.r1 && c === merge.c1) continue;
          covered.add(`${r}:${c}`);
          map.delete(`${r}:${c}`);
          maxRow = Math.max(maxRow, r + 1);
          maxCol = Math.max(maxCol, c + 1);
        }
      }
    }

    if (maxRow >= MAX_SHEET_ROWS) truncated = true;
    if (maxCol >= MAX_SHEET_COLS) truncated = true;
    const rows: SheetCell[][] = [];
    for (let r = 0; r < maxRow; r++) {
      const row: SheetCell[] = [];
      for (let c = 0; c < maxCol; c++) {
        if (covered.has(`${r}:${c}`)) continue;
        row.push(map.get(`${r}:${c}`) ?? { text: "" });
      }
      rows.push(row);
    }
    sheets.push({ name, rows, rowCount: maxRow, columnCount: maxCol, truncated });
  }
  if (sheets.length === 0) throw new Error("This workbook has no readable sheets.");
  return sheets;
}

function odfLengthToCm(value: string): number {
  const match = /^(-?[\d.]+)\s*([a-z]+)?$/i.exec((value || "").trim());
  if (!match) return 0;
  const number = Number(match[1]) || 0;
  switch ((match[2] || "cm").toLowerCase()) {
    case "mm": return number / 10;
    case "in": return number * 2.54;
    case "pt": return number * 2.54 / 72;
    case "px": return number * 2.54 / 96;
    case "cm": return number;
    default: return number;
  }
}

/** Parse an .ods workbook. Cell values, repeated rows/columns, spans, formulas
 *  and text paragraphs are kept; styles are basic. */
export async function parseOds(bytes: ArrayBuffer): Promise<SheetModel[]> {
  const zip = await openZip(bytes);
  const contentFile = zip.file("content.xml");
  if (!contentFile) throw new Error("This file is not a valid OpenDocument spreadsheet.");
  const doc = parseXml(await contentFile.async("string"));
  const sheets: SheetModel[] = [];
  for (const table of all(doc, "table")) {
    const name = attr(table, "name") || `Sheet ${sheets.length + 1}`;
    const rows: SheetCell[][] = [];
    let truncated = false;
    let maxCols = 0;
    for (const rowNode of children(table, "table-row")) {
      const repeat = Math.min(MAX_SHEET_ROWS, Math.max(1, Number(attr(rowNode, "number-rows-repeated")) || 1));
      const row: SheetCell[] = [];
      for (const cellNode of children(rowNode, "table-cell")) {
        const cellRepeat = Math.min(MAX_SHEET_COLS, Math.max(1, Number(attr(cellNode, "number-columns-repeated")) || 1));
        const paragraphs = children(cellNode, "p").map((p) => textOf(p)).join("\n");
        const type = attr(cellNode, "value-type");
        let text = paragraphs;
        if (type === "float" || type === "percentage" || type === "currency") {
          const value = attr(cellNode, "value");
          text = type === "percentage" && value ? `${(Number(value) * 100).toFixed(2)}%` : (value || paragraphs);
        } else if (type === "boolean") {
          text = attr(cellNode, "boolean-value") === "true" ? "TRUE" : "FALSE";
        } else if (type === "date") {
          text = attr(cellNode, "date-value") || paragraphs;
        }
        const formula = attr(cellNode, "formula").replace(/^of:=?/, "").trim();
        const cell: SheetCell = {
          text,
          formula: formula ? `=${formula.replace(/^=/, "")}` : undefined,
          rowSpan: Math.min(200, Number(attr(cellNode, "number-rows-spanned")) || 0) || undefined,
          colSpan: Math.min(100, Number(attr(cellNode, "number-columns-spanned")) || 0) || undefined,
        };
        for (let i = 0; i < cellRepeat; i++) {
          if (row.length >= MAX_SHEET_COLS) { truncated = true; break; }
          row.push(i === 0 ? { ...cell } : { text: text });
        }
      }
      if (row.some((cell) => cell.text || cell.formula)) {
        for (let i = 0; i < repeat; i++) {
          if (rows.length >= MAX_SHEET_ROWS) { truncated = true; break; }
          rows.push(i === 0 ? row.map((cell) => ({ ...cell })) : row.map((cell) => ({ text: cell.text })));
        }
      }
      maxCols = Math.max(maxCols, row.length);
    }
    // Drop trailing empty columns.
    while (maxCols > 0 && rows.every((row) => !row[maxCols - 1]?.text && !row[maxCols - 1]?.formula)) maxCols--;
    sheets.push({
      name,
      rows: rows.map((row) => row.slice(0, Math.max(1, maxCols))),
      rowCount: rows.length,
      columnCount: Math.max(1, maxCols),
      truncated,
    });
  }
  if (sheets.length === 0) throw new Error("This workbook has no readable sheets.");
  return sheets;
}

/** Convert a fully parsed table (CSV or pasted) into the same sheet model. */
export function sheetFromRows(name: string, rows: string[][], truncated = false): SheetModel {
  const limited = rows.slice(0, MAX_SHEET_ROWS).map((row) => row.slice(0, MAX_SHEET_COLS).map((text) => ({ text })));
  const colCount = Math.max(1, limited.reduce((max, row) => Math.max(max, row.length), 0));
  return {
    name,
    rows: limited,
    rowCount: limited.length,
    columnCount: colCount,
    truncated: truncated || rows.length > MAX_SHEET_ROWS || rows.some((row) => row.length > MAX_SHEET_COLS),
  };
}

function colorFrom(parent: Element | null | undefined): string | undefined {
  const solid = child(parent, "solidFill");
  if (!solid) return undefined;
  const srgb = children(solid, "srgbClr")[0] ?? all(solid, "srgbClr")[0];
  const value = attr(srgb, "val");
  return /^[0-9a-f]{6}$/i.test(value) ? `#${value}` : undefined;
}

function pptxParagraphs(txBody: Element | null): TextParagraph[] {
  if (!txBody) return [];
  const out: TextParagraph[] = [];
  for (const p of children(txBody, "p")) {
    const pPr = child(p, "pPr");
    const alignRaw = attr(pPr, "algn");
    const align = alignRaw === "ctr" ? "center" : alignRaw === "r" ? "right" : alignRaw === "just" ? "justify" : alignRaw === "l" ? "left" : undefined;
    const bullet = child(pPr, "buChar") !== null || child(pPr, "buAutoNum") !== null || child(pPr, "buBlip") !== null;
    const runs: TextRun[] = [];
    for (const node of Array.from(p.children)) {
      if (node.localName === "br") {
        runs.push({ text: "\n" });
        continue;
      }
      if (node.localName !== "r" && node.localName !== "fld") continue;
      const t = child(node, "t");
      const text = textOf(t);
      if (!text) continue;
      const rPr = child(node, "rPr");
      const size = Number(attr(rPr, "sz"));
      const run: TextRun = {
        text,
        bold: attr(rPr, "b") === "1" || attr(rPr, "b") === "true",
        italic: attr(rPr, "i") === "1" || attr(rPr, "i") === "true",
        underline: attr(rPr, "u") !== "" && attr(rPr, "u") !== "none",
        color: colorFrom(rPr),
        size: Number.isFinite(size) && size > 0 ? size / 100 : undefined,
      };
      runs.push(run);
    }
    if (runs.length === 0) runs.push({ text: "" });
    out.push({ runs, align, bullet });
  }
  return out;
}

function slideElementBase(node: Element, xfrm: Element | null, slideW: number, slideH: number): SlideElement | null {
  const off = child(xfrm, "off");
  const ext = child(xfrm, "ext");
  if (!off || !ext) return null;
  const x = Number(attr(off, "x")) || 0;
  const y = Number(attr(off, "y")) || 0;
  const cx = Number(attr(ext, "cx")) || 0;
  const cy = Number(attr(ext, "cy")) || 0;
  if (cx <= 0 || cy <= 0) return null;
  void node;
  return {
    kind: "text",
    x: Math.max(0, Math.min(1, x / slideW)),
    y: Math.max(0, Math.min(1, y / slideH)),
    w: Math.max(0.01, Math.min(1, cx / slideW)),
    h: Math.max(0.01, Math.min(1, cy / slideH)),
  };
}

function firstText(paragraphs: TextParagraph[]): string {
  for (const paragraph of paragraphs) {
    const text = paragraph.runs.map((run) => run.text).join("").replace(/\s+/g, " ").trim();
    if (text) return text.slice(0, 90);
  }
  return "";
}

/** Parse a .pptx deck: slide size, slides in presentation order, positioned
 *  text, pictures, tables and shape fills. Charts and embedded video are not
 *  drawn; their readable text still comes from the text boxes. */
export async function parsePptx(bytes: ArrayBuffer): Promise<PresentationModel> {
  const zip = await openZip(bytes);
  const presFile = zip.file("ppt/presentation.xml");
  if (!presFile) throw new Error("This file is not a valid PowerPoint presentation.");
  const pres = parseXml(await presFile.async("string"));
  const sldSz = all(pres, "sldSz")[0];
  const slideWidth = Number(attr(sldSz, "cx")) || 12192000;
  const slideHeight = Number(attr(sldSz, "cy")) || 6858000;
  const widthPt = slideWidth / 12700;
  const heightPt = slideHeight / 12700;
  const presRels = await readRels(zip, "ppt/_rels/presentation.xml.rels");
  const entries = all(pres, "sldId").map((node) => {
    const rid = attr(node, "r:id");
    return resolveZipPath("ppt", presRels[rid] ?? "");
  }).filter((path) => zip.file(path));

  if (entries.length === 0) {
    for (const path of Object.keys(zip.files).sort((a, b) => {
      const na = Number(/slide(\d+)\.xml$/.exec(a)?.[1] ?? 0);
      const nb = Number(/slide(\d+)\.xml$/.exec(b)?.[1] ?? 0);
      return na - nb;
    })) {
      if (/^ppt\/slides\/slide\d+\.xml$/.test(path)) entries.push(path);
    }
  }

  const media = new Map<string, string>();
  const slides: SlideModel[] = [];
  const truncated = entries.length > MAX_SLIDES;
  for (const [index, slidePath] of entries.slice(0, MAX_SLIDES).entries()) {
    const slideFile = zip.file(slidePath);
    if (!slideFile) continue;
    const slideDoc = parseXml(await slideFile.async("string"));
    const slideDir = slidePath.includes("/") ? slidePath.slice(0, slidePath.lastIndexOf("/")) : "ppt/slides";
    const baseName = slidePath.slice(slidePath.lastIndexOf("/") + 1);
    const rels = await readRels(zip, `${slideDir}/_rels/${baseName}.rels`);
    const elements: SlideElement[] = [];
    let background: string | undefined;
    const bgPr = all(slideDoc, "bgPr")[0];
    if (bgPr) background = colorFrom(bgPr);

    const walk = async (tree: Element) => {
      for (const node of Array.from(tree.children)) {
        const name = node.localName;
        if (name === "grpSp") {
          await walk(node);
          continue;
        }
        if (name === "sp") {
          const spPr = child(node, "spPr");
          const base = slideElementBase(node, child(spPr, "xfrm"), slideWidth, slideHeight);
          if (!base) continue;
          const paragraphs = pptxParagraphs(child(node, "txBody"));
          const hasText = paragraphs.some((p) => p.runs.some((r) => r.text.trim()));
          if (!hasText) {
            const fill = colorFrom(spPr);
            if (!fill) continue;
            elements.push({ ...base, kind: "text", fill, paragraphs: [] });
            continue;
          }
          elements.push({ ...base, kind: "text", fill: colorFrom(spPr), paragraphs });
          continue;
        }
        if (name === "pic") {
          const spPr = child(node, "spPr");
          const base = slideElementBase(node, child(spPr, "xfrm"), slideWidth, slideHeight);
          if (!base) continue;
          const blip = all(node, "blip")[0];
          const rid = attr(blip, "r:embed");
          const target = rels[rid];
          if (!target) continue;
          const src = await mediaDataUrl(zip, resolveZipPath(slideDir, target), media);
          if (src) elements.push({ ...base, kind: "image", src });
          continue;
        }
        if (name === "graphicFrame") {
          const base = slideElementBase(node, child(node, "xfrm"), slideWidth, slideHeight);
          if (!base) continue;
          const table = all(node, "tbl")[0];
          if (!table) continue;
          const rows: string[][] = children(table, "tr").map((tr) =>
            children(tr, "tc").map((tc) => all(tc, "t").map((t) => textOf(t)).join("").trim()),
          );
          if (rows.length) elements.push({ ...base, kind: "table", rows });
          continue;
        }
      }
    };
    const trees = all(slideDoc, "spTree");
    if (trees[0]) await walk(trees[0]);

    const titleElement = elements.find((el) => el.kind === "text" && el.y < 0.45 && el.paragraphs?.some((p) => p.runs.some((r) => r.text.trim())));
    const title = titleElement?.paragraphs ? firstText(titleElement.paragraphs) : "";
    slides.push({ index: index + 1, title, elements, background });
  }
  if (slides.length === 0) throw new Error("This presentation has no readable slides.");
  return { slideWidth, slideHeight, widthPt, heightPt, slides, truncated };
}

/** Parse an .odp presentation into the same slide model. */
export async function parseOdp(bytes: ArrayBuffer): Promise<PresentationModel> {
  const zip = await openZip(bytes);
  const contentFile = zip.file("content.xml");
  if (!contentFile) throw new Error("This file is not a valid OpenDocument presentation.");
  const content = parseXml(await contentFile.async("string"));

  let pageW = 28;
  let pageH = 15.75;
  const stylesFile = zip.file("styles.xml");
  if (stylesFile) {
    try {
      const styles = parseXml(await stylesFile.async("string"));
      const props = all(styles, "page-layout-properties")[0];
      const w = odfLengthToCm(attr(props, "page-width"));
      const h = odfLengthToCm(attr(props, "page-height"));
      if (w > 0 && h > 0) { pageW = w; pageH = h; }
    } catch { /* keep the 16:9 default */ }
  }
  const widthPt = pageW / 2.54 * 72;
  const heightPt = pageH / 2.54 * 72;
  const pages = all(content, "page");
  const media = new Map<string, string>();
  const slides: SlideModel[] = [];
  const truncated = pages.length > MAX_SLIDES;
  for (const [index, page] of pages.slice(0, MAX_SLIDES).entries()) {
    const elements: SlideElement[] = [];
    for (const frame of children(page, "frame")) {
      const x = odfLengthToCm(attr(frame, "x")) / pageW;
      const y = odfLengthToCm(attr(frame, "y")) / pageH;
      const w = odfLengthToCm(attr(frame, "width")) / pageW;
      const h = odfLengthToCm(attr(frame, "height")) / pageH;
      if (!(w > 0 && h > 0)) continue;
      const base = { x: Math.max(0, x), y: Math.max(0, y), w: Math.min(1, w), h: Math.min(1, h) };
      const image = children(frame, "image")[0];
      const href = attr(image, "xlink:href");
      if (image && href) {
        const src = await mediaDataUrl(zip, resolveZipPath("", href), media);
        if (src) { elements.push({ ...base, kind: "image", src }); continue; }
      }
      const table = children(frame, "table")[0];
      if (table) {
        const rows = children(table, "table-row").map((row) =>
          children(row, "table-cell").map((cell) => children(cell, "p").map((p) => textOf(p)).join("\n")),
        );
        if (rows.length) elements.push({ ...base, kind: "table", rows });
        continue;
      }
      const paragraphs: TextParagraph[] = all(frame, "p").map((p) => ({
        runs: [{ text: textOf(p), size: 18 }],
        align: "left",
      }));
      if (paragraphs.some((p) => p.runs.some((r) => r.text.trim()))) {
        elements.push({ ...base, kind: "text", paragraphs });
      }
    }
    const titleSource = elements.find((el) => el.kind === "text" && el.y < 0.45 && el.paragraphs?.some((p) => p.runs.some((r) => r.text.trim())));
    const title = titleSource?.paragraphs ? firstText(titleSource.paragraphs) : "";
    slides.push({ index: index + 1, title, elements });
  }
  if (slides.length === 0) throw new Error("This presentation has no readable slides.");
  return { slideWidth: pageW, slideHeight: pageH, widthPt, heightPt, slides, truncated };
}

/** Parse an .odt document into safe HTML (built from escaped text, never raw
 *  document markup). Headings, paragraphs, lists, tables and inline bold or
 *  italic spans are kept. */
export async function parseOdtHtml(bytes: ArrayBuffer): Promise<string> {
  const zip = await openZip(bytes);
  const contentFile = zip.file("content.xml");
  if (!contentFile) throw new Error("This file is not a valid OpenDocument text.");
  const doc = parseXml(await contentFile.async("string"));
  const body = all(doc, "text").find((node) => node.localName === "text");
  if (!body) throw new Error("This document has no readable text.");

  const inline = (node: Element): string => {
    let html = "";
    for (const childNode of Array.from(node.childNodes)) {
      if (childNode.nodeType === 3) {
        html += escapeHtml(childNode.textContent ?? "");
      } else if (childNode.nodeType === 1) {
        const el = childNode as Element;
        if (el.localName === "s") {
          const count = Math.max(1, Math.min(20, Number(attr(el, "c")) || 1));
          html += "&nbsp;".repeat(count);
        } else if (el.localName === "tab") {
          html += "&emsp;";
        } else if (el.localName === "line-break") {
          html += "<br>";
        } else if (el.localName === "span") {
          let inner = inline(el);
          const style = attr(el, "style-name").toLowerCase();
          if (style.includes("bold") || style.includes("strong")) inner = `<strong>${inner}</strong>`;
          if (style.includes("italic") || style.includes("emphasis")) inner = `<em>${inner}</em>`;
          html += inner;
        } else if (el.localName === "a") {
          html += inline(el);
        } else if (el.localName === "note") {
          // Skip footnotes to avoid duplicate body text.
        } else {
          html += inline(el);
        }
      }
    }
    return html;
  };

  const blocks = (parent: Element, nested = false): string => {
    let html = "";
    for (const node of Array.from(parent.children)) {
      const name = node.localName;
      if (name === "h") {
        const level = Math.max(1, Math.min(6, Number(attr(node, "outline-level")) || 1));
        html += `<h${level}>${inline(node)}</h${level}>`;
      } else if (name === "p") {
        const text = inline(node);
        if (text.trim()) html += `<p>${text}</p>`;
      } else if (name === "list") {
        const items = children(node, "list-item").map((item) => `<li>${blocks(item, true) || inline(item)}</li>`).join("");
        html += `<ul>${items}</ul>`;
      } else if (name === "table") {
        const rows = children(node, "table-row").map((row) => {
          const cells = children(row, "table-cell").map((cell) => `<td>${blocks(cell, true)}</td>`).join("");
          return `<tr>${cells}</tr>`;
        }).join("");
        html += `<table><tbody>${rows}</tbody></table>`;
      } else if (name === "section" || name === "table-of-content" || name === "index-body") {
        html += blocks(node, nested);
      } else if (!nested && (name === "sequence-decls" || name === "tracked-changes" || name === "forms")) {
        // Non-content declarations.
      }
    }
    return html;
  };
  const html = blocks(body);
  if (!html.trim()) throw new Error("This document has no readable content.");
  return html;
}
