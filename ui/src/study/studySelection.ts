/** Study selection context: pure helpers that turn a user's chosen text,
 *  pages, slides or spreadsheet range into the exact material sent to the AI.
 *
 *  Nothing here reads storage or calls a provider. The caller supplies the
 *  document record and any page text already extracted by the PDF reader. The
 *  builder never falls back to the whole document for a smaller selection. */
import type { StudyDocument } from "./studyData";
import { documentFormat, formatLabel, type StudyDocFormat } from "./studyFormats";

export type StudyContextMode = "selection" | "surrounding" | "document";
export type StudySelectionKind = "text" | "pages" | "slide" | "sheet" | "range" | "section" | "document";

export interface StudySelection {
  id: string;
  documentId: string;
  kind: StudySelectionKind;
  /** Exact selected text, or the text built for a page/slide/sheet selection. */
  text: string;
  /** Compact label shown in the composer, e.g. "Selected text · Page 4". */
  label: string;
  page?: number;
  pages?: number[];
  slide?: number;
  slides?: number[];
  sheet?: string;
  range?: string;
  section?: string;
  contextMode: StudyContextMode;
}

export interface StudyContextPayload {
  title: string;
  text: string;
  label: string;
  chars: number;
}

export const CONTEXT_MODE_LABELS: Record<StudyContextMode, string> = {
  selection: "Selected only",
  surrounding: "With surrounding context",
  document: "Entire document",
};

export function formatPageList(pages: number[]): string {
  const unique = [...new Set(pages.filter((page) => Number.isFinite(page) && page > 0).map((page) => Math.round(page)))].sort((a, b) => a - b);
  if (unique.length === 0) return "";
  const parts: string[] = [];
  let start = unique[0];
  let previous = unique[0];
  for (let index = 1; index <= unique.length; index += 1) {
    const current = unique[index];
    if (current === previous + 1) {
      previous = current;
      continue;
    }
    parts.push(start === previous ? String(start) : `${start}–${previous}`);
    start = current;
    previous = current;
  }
  return parts.join(", ");
}

export function selectionKindLabel(format: StudyDocFormat): string {
  if (format === "pptx" || format === "odp") return "slide";
  if (format === "xlsx" || format === "xls" || format === "ods" || format === "csv") return "sheet";
  return "page";
}

export function selectionFromText(document: StudyDocument, text: string, page?: number): StudySelection {
  const format = documentFormat(document);
  const clean = text.replace(/\r\n/g, "\n").trim();
  const isDeck = format === "pptx" || format === "odp";
  const label = isDeck && page
    ? `Selected text · Slide ${page}`
    : format === "pdf" && page
      ? `Selected text · Page ${page}`
      : `Selected text · ${document.title}`;
  return {
    id: `text-${document.id}-${page ?? 0}`,
    documentId: document.id,
    kind: "text",
    text: clean,
    label,
    page,
    contextMode: "selection",
  };
}

export function selectionFromPages(document: StudyDocument, pages: number[]): StudySelection | null {
  const format = documentFormat(document);
  const isDeck = format === "pptx" || format === "odp";
  const clean = [...new Set(pages.filter((page) => Number.isFinite(page) && page > 0).map((page) => Math.round(page)))].sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const label = isDeck
    ? clean.length === 1 ? `Selected slide · ${clean[0]}` : `Selected slides · ${formatPageList(clean)}`
    : clean.length === 1 ? `Selected page · ${clean[0]}` : `Selected pages · ${formatPageList(clean)}`;
  return {
    id: `${isDeck ? "slides" : "pages"}-${document.id}`,
    documentId: document.id,
    kind: isDeck ? "slide" : "pages",
    text: "",
    label,
    page: clean[0],
    pages: clean,
    slide: isDeck ? clean[0] : undefined,
    slides: isDeck ? clean : undefined,
    contextMode: "selection",
  };
}

export function selectionFromSheet(document: StudyDocument, sheet: string, range: string, text: string): StudySelection {
  const cleanSheet = sheet.trim() || "Sheet 1";
  const cleanRange = range.trim();
  const label = cleanRange
    ? `Selected range · ${cleanSheet}!${cleanRange}`
    : `Selected sheet · ${cleanSheet}`;
  return {
    id: `sheet-${document.id}-${cleanSheet}-${cleanRange}`,
    documentId: document.id,
    kind: cleanRange ? "range" : "sheet",
    text: text.trim(),
    label,
    sheet: cleanSheet,
    range: cleanRange || undefined,
    contextMode: "selection",
  };
}

export function selectionFromDocument(document: StudyDocument): StudySelection {
  return {
    id: `document-${document.id}`,
    documentId: document.id,
    kind: "document",
    text: document.text,
    label: `Entire document · ${document.title}`,
    contextMode: "document",
  };
}

/** Split the stored presentation text into slide blocks. */
export function splitSlides(text: string): Record<number, string> {
  const out: Record<number, string> = {};
  const pattern = /\[Slide\s+(\d+)\]\s*([\s\S]*?)(?=\n\s*\[Slide\s+\d+\]|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const number = Number(match[1]);
    if (Number.isFinite(number) && number > 0) out[number] = match[2].trim();
  }
  return out;
}

/** Split the stored workbook text into worksheet blocks. */
export function splitSheets(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const pattern = /\[Sheet:\s*([^\]]+)\]\s*([\s\S]*?)(?=\n\s*\[Sheet:|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const name = match[1].trim();
    if (name) out[name] = match[2].trim();
  }
  return out;
}

export function pageTextFor(
  document: StudyDocument,
  page: number,
  pageTexts: Record<number, string> = {},
): string {
  if (pageTexts[page]?.trim()) return pageTexts[page].trim();
  const format = documentFormat(document);
  if (format === "pptx" || format === "odp") return splitSlides(document.text)[page] ?? "";
  if (format === "xlsx" || format === "xls" || format === "ods" || format === "csv") {
    const sheets = splitSheets(document.text);
    const names = Object.keys(sheets);
    return sheets[names[page - 1] ?? ""] ?? "";
  }
  return "";
}

function surroundingText(document: StudyDocument, selection: StudySelection, pageTexts: Record<number, string>): string {
  const format = documentFormat(document);
  if (selection.kind === "text") {
    const source = selection.page && (format === "pdf" || format === "pptx" || format === "odp")
      ? pageTextFor(document, selection.page, pageTexts) || document.text
      : document.text;
    const index = source.indexOf(selection.text);
    if (index < 0) return source.slice(0, Math.min(source.length, 6000));
    const before = source.slice(0, index);
    const after = source.slice(index + selection.text.length);
    const beforeParts = before.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
    const afterParts = after.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
    const beforeTail = beforeParts.slice(-2).join("\n\n");
    const afterHead = afterParts.slice(0, 2).join("\n\n");
    return [beforeTail, selection.text, afterHead].filter(Boolean).join("\n\n");
  }
  if (selection.kind === "pages" || selection.kind === "slide") {
    const pages = selection.pages ?? (selection.page ? [selection.page] : []);
    const extra = new Set<number>();
    for (const page of pages) {
      if (page > 1) extra.add(page - 1);
      if (document.pages > page) extra.add(page + 1);
    }
    const all = [...new Set([...pages, ...extra])].sort((a, b) => a - b);
    return all.map((page) => {
      const text = pageTextFor(document, page, pageTexts);
      return text ? `[${format === "pptx" || format === "odp" ? "Slide" : "Page"} ${page}]\n${text}` : "";
    }).filter(Boolean).join("\n\n");
  }
  if (selection.kind === "sheet" || selection.kind === "range") {
    const sheets = splitSheets(document.text);
    const sheetText = selection.sheet ? sheets[selection.sheet] ?? "" : "";
    if (sheetText) return `${selection.text}\n\n[Sheet ${selection.sheet}]\n${sheetText.slice(0, 6000)}`;
    return selection.text;
  }
  return selection.text;
}

function sourceHeader(document: StudyDocument, selection: StudySelection): string {
  const format = documentFormat(document);
  const label = formatLabel(format);
  if (selection.contextMode === "document" || selection.kind === "document") {
    return `[Source: ${label}]`;
  }
  if (selection.kind === "text") {
    if (selection.page) {
      const unit = format === "pptx" || format === "odp" ? "slide" : "page";
      return `[Source: ${label}, ${unit} ${selection.page}]`;
    }
    return `[Source: ${label}]`;
  }
  if (selection.kind === "pages" || selection.kind === "slide") {
    const pages = selection.pages ?? (selection.page ? [selection.page] : []);
    const unit = format === "pptx" || format === "odp" ? "slides" : "pages";
    return `[Source: ${label}, ${unit} ${formatPageList(pages)}]`;
  }
  if (selection.kind === "sheet" || selection.kind === "range") {
    return `[Source: ${label}, ${selection.sheet ?? "Sheet"}${selection.range ? `, cells ${selection.range}` : ""}]`;
  }
  if (selection.kind === "section" && selection.section) {
    return `[Source: ${label}, section ${selection.section}]`;
  }
  return `[Source: ${label}]`;
}

/** Build the exact material for one provider request. A smaller selection never
 *  falls back to the whole document unless the user chose "Entire document". */
export function buildStudyContext(
  document: StudyDocument,
  selection: StudySelection,
  pageTexts: Record<number, string> = {},
  modeOverride?: StudyContextMode,
): StudyContextPayload {
  const mode = modeOverride ?? selection.contextMode;
  const format = documentFormat(document);
  let label = selection.label;
  let body = "";

  if (mode === "document" || selection.kind === "document") {
    label = `Entire document · ${document.title}`;
    body = document.text.trim();
  } else if (selection.kind === "text") {
    body = mode === "surrounding"
      ? surroundingText(document, selection, pageTexts)
      : selection.text;
  } else if (selection.kind === "pages" || selection.kind === "slide") {
    const pages = selection.pages ?? (selection.page ? [selection.page] : []);
    const unit = format === "pptx" || format === "odp" ? "Slide" : "Page";
    if (mode === "surrounding") {
      body = surroundingText(document, selection, pageTexts);
    } else {
      body = pages.map((page) => {
        const text = pageTextFor(document, page, pageTexts);
        return text ? `[${unit} ${page}]\n${text}` : "";
      }).filter(Boolean).join("\n\n");
    }
  } else if (selection.kind === "sheet" || selection.kind === "range") {
    body = mode === "surrounding"
      ? surroundingText(document, selection, pageTexts)
      : selection.text;
  } else {
    body = selection.text;
  }

  body = body.trim();
  if (!body) {
    return { title: document.title, text: "", label, chars: 0 };
  }
  const header = sourceHeader(document, { ...selection, contextMode: mode });
  const text = `${header}\n${body}`;
  return { title: document.title, text, label, chars: text.length };
}

export function contextSizeLabel(chars: number): string {
  const safe = Math.max(0, Math.round(chars));
  const tokens = Math.max(1, Math.round(safe / 4));
  return `${safe.toLocaleString()} chars · ~${tokens.toLocaleString()} tokens`;
}

export function selectionPreview(selection: StudySelection, max = 180): string {
  const clean = (selection.text || selection.label).replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function isSelectionForDocument(selection: StudySelection | null, documentId: string | null): selection is StudySelection {
  return Boolean(selection && documentId && selection.documentId === documentId);
}
