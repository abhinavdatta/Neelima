/** Study import helpers: format checks, text extraction for every supported
 *  format and HTML sanitising for Word documents.
 *
 * Everything runs locally in the renderer. Imported files are untrusted: DOCX
 * HTML is rebuilt from an allow-list, only data: images survive, links lose
 * their targets, and no macro or script is ever executed. */
import { extractAttachment } from "../attachments";
import {
  formatFromFileName,
  formatSupportedMessage,
  rtfToSafeHtml,
  validateStudyFile,
  type StudyDocFormat,
} from "./studyFormats";
import { parseOdp, parseOds, parseOdtHtml, parseXlsx } from "./officeParsers";
import type { SheetModel } from "./officeParsers";
import { MAX_DOCUMENT_TEXT, documentTitleFromFile, type StudyDocument } from "./studyData";
import { sanitizeDocxHtml } from "./studyHtml";

export { sanitizeDocxHtml } from "./studyHtml";

export interface StudyExtractResult {
  text: string;
  truncated: boolean;
}

function htmlToText(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<body>${html}</body>`, "text/html");
  return (doc.body.textContent ?? "").replace(/\u00a0/g, " ");
}

function sheetToText(sheets: SheetModel[]): string {
  return sheets
    .map((sheet) => `[Sheet: ${sheet.name}]\n${sheet.rows.map((row) => row.map((cell) => cell.text).join("\t")).join("\n")}`)
    .join("\n\n");
}

async function pptxText(bytes: ArrayBuffer): Promise<string> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(bytes);
  const presFile = zip.file("ppt/presentation.xml");
  if (!presFile) throw new Error("This file is not a valid PowerPoint presentation.");
  const pres = new DOMParser().parseFromString(await presFile.async("string"), "application/xml");
  const relsFile = zip.file("ppt/_rels/presentation.xml.rels");
  const rels: Record<string, string> = {};
  if (relsFile) {
    const relsDoc = new DOMParser().parseFromString(await relsFile.async("string"), "application/xml");
    for (const rel of Array.from(relsDoc.getElementsByTagName("*"))) {
      if (rel.localName === "Relationship") {
        const id = rel.getAttribute("Id") ?? "";
        const target = rel.getAttribute("Target") ?? "";
        if (id) rels[id] = target;
      }
    }
  }
  const paths: string[] = [];
  for (const node of Array.from(pres.getElementsByTagName("*"))) {
    if (node.localName !== "sldId") continue;
    let rid = node.getAttribute("r:id") ?? "";
    if (!rid) {
      for (const item of Array.from(node.attributes)) if (item.localName === "id") rid = item.value;
    }
    const target = (rels[rid] ?? "").replace(/^\.\.\//, "");
    if (target) paths.push(`ppt/${target.replace(/^ppt\//, "")}`);
  }
  if (paths.length === 0) {
    for (const path of Object.keys(zip.files).sort((a, b) => {
      const na = Number(/slide(\d+)\.xml$/.exec(a)?.[1] ?? 0);
      const nb = Number(/slide(\d+)\.xml$/.exec(b)?.[1] ?? 0);
      return na - nb;
    })) {
      if (/^ppt\/slides\/slide\d+\.xml$/.test(path)) paths.push(path);
    }
  }
  const parts: string[] = [];
  for (const [index, path] of paths.slice(0, 300).entries()) {
    const file = zip.file(path);
    if (!file) continue;
    const doc = new DOMParser().parseFromString(await file.async("string"), "application/xml");
    const paragraphs: string[] = [];
    let current = "";
    for (const node of Array.from(doc.getElementsByTagName("*"))) {
      if (node.localName === "t") current += node.textContent ?? "";
      else if (node.localName === "p") {
        if (current.trim()) paragraphs.push(current.trim());
        current = "";
      }
    }
    if (current.trim()) paragraphs.push(current.trim());
    parts.push(`[Slide ${index + 1}]\n${paragraphs.join("\n")}`);
  }
  return parts.join("\n\n");
}

/** Extract searchable / AI-readable text. The returned text is not yet cut to
 *  MAX_DOCUMENT_TEXT; the caller cuts it and shows the notice. */
export async function extractStudyText(file: File, format: StudyDocFormat): Promise<StudyExtractResult> {
  if (format === "image") return { text: "", truncated: false };
  if (format === "pdf" || format === "docx" || format === "txt" || format === "md" || format === "json" || format === "csv") {
    // Raw CSV text is both the table source and a readable AI/search source.
    return extractAttachment(file);
  }
  const bytes = await file.arrayBuffer();
  switch (format) {
    case "xlsx": {
      const sheets = await parseXlsx(bytes);
      return { text: sheetToText(sheets), truncated: sheets.some((sheet) => sheet.truncated) };
    }
    case "ods": {
      const sheets = await parseOds(bytes);
      return { text: sheetToText(sheets), truncated: sheets.some((sheet) => sheet.truncated) };
    }
    case "pptx":
      return { text: await pptxText(bytes), truncated: false };
    case "odp": {
      const deck = await parseOdp(bytes);
      const text = deck.slides
        .map((slide) => `[Slide ${slide.index}]\n${slide.elements.map((el) => el.paragraphs?.map((p) => p.runs.map((r) => r.text).join("")).join("\n") ?? "").filter(Boolean).join("\n")}`)
        .join("\n\n");
      return { text, truncated: Boolean(deck.truncated) };
    }
    case "odt":
      return { text: htmlToText(await parseOdtHtml(bytes)).trim(), truncated: false };
    case "rtf": {
      const raw = new TextDecoder("latin1").decode(bytes);
      const html = rtfToSafeHtml(raw);
      return { text: htmlToText(html).replace(/\u00a0/g, "").trim(), truncated: false };
    }
    default:
      throw new Error(formatSupportedMessage(format, file.name));
  }
}

export interface PreparedStudyImport {
  error?: string;
  duplicate?: StudyDocument;
  title?: string;
  format?: StudyDocFormat;
  text?: string;
  truncated?: boolean;
  sourceName?: string;
  sourceSize?: number;
}

/** Validate, de-duplicate and read one imported file before the caller adds it
 *  to the Study record. The original bytes stay the caller's to store. */
export async function prepareStudyImport(file: File, existing: StudyDocument[]): Promise<PreparedStudyImport> {
  const format = formatFromFileName(file.name);
  const check = validateStudyFile(file, format);
  if (check.error) return { error: check.error };
  const duplicate = existing.find(
    (item) => item.sourceName === file.name && item.sourceSize === file.size &&
      (item.format ?? (item.kind === "pdf" ? "pdf" : "")) === format &&
      (item.format !== undefined || item.kind === "pdf"),
  );
  if (duplicate) return { duplicate };
  let extracted: StudyExtractResult;
  try {
    extracted = await extractStudyText(file, format);
  } catch (error) {
    return { error: `Could not read “${file.name}”: ${error instanceof Error ? error.message : String(error)}` };
  }
  const title = documentTitleFromFile(file.name);
  const trimmed = extracted.text.trim();
  if (!trimmed && format !== "image" && format !== "pdf") {
    return { error: `No readable text in “${file.name}”. A scanned file without text needs an image or a text copy.` };
  }
  const truncated = extracted.truncated || trimmed.length > MAX_DOCUMENT_TEXT;
  return {
    title,
    format,
    text: trimmed.slice(0, MAX_DOCUMENT_TEXT),
    truncated,
    sourceName: file.name.slice(0, 240),
    sourceSize: file.size,
  };
}

/** Common Word paragraph styles mapped to semantic HTML blocks. Mammoth's
 *  built-in map already covers standard headings; this adds quotes, titles and
 *  heading variants that some templates name differently. */
const DOCX_STYLE_MAP = [
  "p[style-name='Title'] => h1.doc-title:fresh",
  "p[style-name='Subtitle'] => p.doc-subtitle:fresh",
  "p[style-name='Quote'] => blockquote:fresh",
  "p[style-name='Intense Quote'] => blockquote.doc-intense-quote:fresh",
  "p[style-name='Heading 1'] => h1:fresh",
  "p[style-name='Heading 2'] => h2:fresh",
  "p[style-name='Heading 3'] => h3:fresh",
  "p[style-name='Heading 4'] => h4:fresh",
  "p[style-name='Heading 5'] => h5:fresh",
  "p[style-name='Heading 6'] => h6:fresh",
];

/** Convert a stored .docx package to sanitized, readable HTML. */
export async function loadDocxHtml(bytes: ArrayBuffer): Promise<string> {
  const mammoth: any = await import("mammoth");
  const result = await mammoth.convertToHtml({ arrayBuffer: bytes }, { styleMap: DOCX_STYLE_MAP });
  const html = sanitizeDocxHtml(String(result?.value ?? ""));
  if (!html.trim()) throw new Error("This Word document has no readable content.");
  return html;
}
