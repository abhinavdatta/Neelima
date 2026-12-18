/** Study document formats: detection, labels, limits and small pure helpers.
 *
 * Study documents are untrusted input. Nothing here renders HTML or touches the
 * network: this module only classifies a file name and gives the UI consistent
 * wording. Rendering lives in StudyDocumentView and officeParsers. */

import type { IconName } from "../components/Icon";

export type StudyDocFormat =
  | "pdf"
  | "docx"
  | "pptx"
  | "xlsx"
  | "csv"
  | "txt"
  | "md"
  | "json"
  | "rtf"
  | "odt"
  | "odp"
  | "ods"
  | "image"
  | "doc"
  | "ppt"
  | "xls"
  | "unsupported";

export const MAX_STUDY_FILE_BYTES = 50 * 1024 * 1024;

export const STUDY_ACCEPT =
  ".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md,.markdown,.json,.rtf,.odt,.odp,.ods," +
  ".png,.jpg,.jpeg,.webp,.gif,application/pdf," +
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document," +
  "application/vnd.openxmlformats-officedocument.presentationml.presentation," +
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet," +
  "application/vnd.oasis.opendocument.text,application/vnd.oasis.opendocument.presentation," +
  "application/vnd.oasis.opendocument.spreadsheet,image/png,image/jpeg,image/webp,image/gif";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

export function extensionOf(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

export function formatFromFileName(fileName: string): StudyDocFormat {
  const extension = extensionOf(fileName);
  if (extension === "pdf") return "pdf";
  if (extension === "docx") return "docx";
  if (extension === "pptx") return "pptx";
  if (extension === "xlsx") return "xlsx";
  if (extension === "csv") return "csv";
  if (extension === "txt" || extension === "log") return "txt";
  if (extension === "md" || extension === "markdown") return "md";
  if (extension === "json") return "json";
  if (extension === "rtf") return "rtf";
  if (extension === "odt") return "odt";
  if (extension === "odp") return "odp";
  if (extension === "ods") return "ods";
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (extension === "doc") return "doc";
  if (extension === "ppt") return "ppt";
  if (extension === "xls") return "xls";
  return "unsupported";
}

export function isStudyDocFormat(value: unknown): value is StudyDocFormat {
  return value === "pdf" || value === "docx" || value === "pptx" || value === "xlsx" ||
    value === "csv" || value === "txt" || value === "md" || value === "json" || value === "rtf" ||
    value === "odt" || value === "odp" || value === "ods" || value === "image" ||
    value === "doc" || value === "ppt" || value === "xls" || value === "unsupported";
}

/** Format of a stored document; old records only have kind (pdf or text). */
export function documentFormat(document: { kind?: string; format?: string }): StudyDocFormat {
  if (isStudyDocFormat(document.format)) return document.format;
  return document.kind === "pdf" ? "pdf" : "txt";
}

export function isSupportedStudyFormat(format: StudyDocFormat): boolean {
  return format !== "doc" && format !== "ppt" && format !== "xls" && format !== "unsupported";
}

export function isLegacyOfficeFormat(format: StudyDocFormat): boolean {
  return format === "doc" || format === "ppt" || format === "xls";
}

/** Binary formats whose original bytes must stay in the renderer file store. */
export function needsStoredBytes(format: StudyDocFormat): boolean {
  return format === "pdf" || format === "docx" || format === "pptx" || format === "xlsx" || format === "csv" ||
    format === "rtf" || format === "odt" || format === "odp" || format === "ods" || format === "image";
}

export function formatLabel(format: StudyDocFormat): string {
  switch (format) {
    case "pdf": return "PDF";
    case "docx": return "Word document";
    case "pptx": return "PowerPoint presentation";
    case "xlsx": return "Excel workbook";
    case "csv": return "CSV table";
    case "txt": return "Text document";
    case "md": return "Markdown document";
    case "json": return "JSON text";
    case "rtf": return "Rich Text document";
    case "odt": return "OpenDocument text";
    case "odp": return "OpenDocument presentation";
    case "ods": return "OpenDocument spreadsheet";
    case "image": return "Image";
    case "doc": return "Legacy Word .doc";
    case "ppt": return "Legacy PowerPoint .ppt";
    case "xls": return "Legacy Excel .xls";
    default: return "Unsupported file";
  }
}

export function formatBadge(format: StudyDocFormat): string {
  switch (format) {
    case "pdf": return "PDF";
    case "docx": return "DOCX";
    case "pptx": return "PPTX";
    case "xlsx": return "XLSX";
    case "csv": return "CSV";
    case "txt": return "TXT";
    case "md": return "MD";
    case "json": return "JSON";
    case "rtf": return "RTF";
    case "odt": return "ODT";
    case "odp": return "ODP";
    case "ods": return "ODS";
    case "image": return "IMG";
    case "doc": return "DOC";
    case "ppt": return "PPT";
    case "xls": return "XLS";
    default: return "FILE";
  }
}

/** Icon names used by the Study explorer and reader. All exist in Icon.tsx. */
export function formatIcon(format: StudyDocFormat): IconName {
  switch (format) {
    case "pptx":
    case "ppt":
    case "odp":
      return "layers";
    case "xlsx":
    case "xls":
    case "csv":
    case "ods":
      return "grid";
    case "image":
      return "file";
    case "md":
    case "json":
    case "txt":
    case "docx":
    case "doc":
    case "rtf":
    case "odt":
      return "file";
    default:
      return "file";
  }
}

/** Check extension and size before reading anything into memory. */
export function validateStudyFile(
  file: { name: string; size: number },
  format: StudyDocFormat,
): { error?: string } {
  if (!isSupportedStudyFormat(format)) {
    return { error: formatSupportedMessage(format, file.name) };
  }
  if (file.size <= 0) return { error: "That file is empty." };
  if (file.size > MAX_STUDY_FILE_BYTES) {
    return { error: `“${file.name}” is larger than 50 MB. Choose a file up to 50 MB.` };
  }
  return {};
}

export function formatSupportedMessage(format: StudyDocFormat, fileName = ""): string {
  if (isLegacyOfficeFormat(format)) {
    return `“${fileName || fileExtensionName(format)}” uses the old ${format.toUpperCase()} format, which cannot be shown here. Save it as ${format === "doc" ? ".docx" : format === "ppt" ? ".pptx" : ".xlsx"} and import it again.`;
  }
  return `“${fileName || "This file"}” is not a format Study Mode can show. Supported formats: PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown, JSON, RTF, ODT, ODP, ODS and images.`;
}

function fileExtensionName(format: StudyDocFormat): string {
  return format === "doc" ? ".doc file" : format === "ppt" ? ".ppt file" : ".xls file";
}

/** Parse a CSV string into rows of text. Handles quoted fields, doubled quotes
 *  and line breaks inside quotes. Keeps an empty leading row out. */
export function parseCsvText(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const text = source.replace(/^\uFEFF/, "");
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === "\"") {
        if (text[index + 1] === "\"") {
          field += "\"";
          index++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === "\"") {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim().length > 0) || cells.length > 1);
}

/** Escape text for safe insertion into an HTML string we build ourselves. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Basic RTF reader: paragraphs and bold/italic/underline runs, escaped text.
 *  Control tables (fonts, colours, styles, pictures) are skipped. Unknown
 *  control words are ignored, so a damaged file still shows its readable text. */
export function rtfToSafeHtml(source: string): string {
  const stack: { bold: boolean; italic: boolean; underline: boolean }[] = [{ bold: false, italic: false, underline: false }];
  let state = { ...stack[0] };
  let out = "";
  let segments: { text: string; bold: boolean; italic: boolean; underline: boolean }[] = [];
  const skipStack: boolean[] = [false];
  const skipping = () => skipStack[skipStack.length - 1] === true;
  const emit = (text: string) => {
    if (skipping() || !text) return;
    const last = segments[segments.length - 1];
    if (last && last.bold === state.bold && last.italic === state.italic && last.underline === state.underline) {
      last.text += text;
    } else {
      segments.push({ text, bold: state.bold, italic: state.italic, underline: state.underline });
    }
  };
  const flushParagraph = () => {
    if (skipping()) return;
    if (!segments.some((segment) => segment.text.trim())) {
      out += "<p>&nbsp;</p>";
      segments = [];
      return;
    }
    const html = segments.map((segment) => {
      if (!segment.text) return "";
      let chunk = escapeHtml(segment.text);
      if (segment.bold) chunk = `<strong>${chunk}</strong>`;
      if (segment.italic) chunk = `<em>${chunk}</em>`;
      if (segment.underline) chunk = `<u>${chunk}</u>`;
      return chunk;
    }).join("");
    out += `<p>${html.trim()}</p>`;
    segments = [];
  };
  const cp1252: Record<number, string> = {
    0x80: "€", 0x82: "‚", 0x83: "ƒ", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡",
    0x88: "ˆ", 0x89: "‰", 0x8a: "Š", 0x8b: "‹", 0x8c: "Œ", 0x8e: "Ž",
    0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—",
    0x98: "˜", 0x99: "™", 0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9e: "ž", 0x9f: "Ÿ",
  };
  const skipDestinations = new Set([
    "fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "header", "footer",
    "headerl", "headerr", "headerf", "footerl", "footerr", "footerf", "listtable",
    "listoverridetable", "rsidtbl", "generator", "themedata", "colorschememapping",
    "latentstyles", "datastore", "xmlnstbl", "filetbl", "revtbl", "pgdsctbl", "mmathPr",
  ]);
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (char === "{") {
      index++;
      stack.push({ ...state });
      skipStack.push(skipping());
      if (source[index] === "\\" && source[index + 1] === "*") {
        skipStack[skipStack.length - 1] = true;
        index += 2;
      }
      continue;
    }
    if (char === "}") {
      index++;
      if (stack.length > 1) {
        state = stack.pop() ?? { bold: false, italic: false, underline: false };
        skipStack.pop();
      }
      continue;
    }
    if (char !== "\\") {
      if (char === "\r" || char === "\n") {
        index++;
        continue;
      }
      emit(char);
      index++;
      continue;
    }
    // Control sequence.
    index++;
    const next = source[index];
    if (next === undefined) break;
    if (next === "'") {
      const hex = source.slice(index + 1, index + 3);
      index += 3;
      const code = parseInt(hex, 16);
      if (Number.isFinite(code)) emit(cp1252[code] ?? String.fromCharCode(code));
      continue;
    }
    if (next === "\\" || next === "{" || next === "}") {
      emit(next);
      index++;
      continue;
    }
    if (next === "~") {
      emit("\u00a0");
      index++;
      continue;
    }
    if (next === "*") {
      skipStack[skipStack.length - 1] = true;
      index++;
      continue;
    }
    if (!/[a-zA-Z]/.test(next)) {
      index++;
      continue;
    }
    let word = "";
    while (index < source.length && /[a-zA-Z]/.test(source[index])) {
      word += source[index++];
    }
    let numeric = "";
    if (source[index] === "-") {
      numeric += "-";
      index++;
    }
    while (index < source.length && /[0-9]/.test(source[index])) numeric += source[index++];
    if (source[index] === " ") index++;
    if (skipDestinations.has(word)) {
      skipStack[skipStack.length - 1] = true;
      continue;
    }
    if (word === "par" || word === "line") {
      flushParagraph();
      continue;
    }
    if (word === "pard") {
      state = { ...stack[stack.length - 1] };
      continue;
    }
    if (word === "plain") {
      state = { ...state, bold: false, italic: false, underline: false };
      continue;
    }
    if (word === "b") { state = { ...state, bold: numeric !== "0" }; continue; }
    if (word === "i") { state = { ...state, italic: numeric !== "0" }; continue; }
    if (word === "ul") { state = { ...state, underline: numeric !== "0" }; continue; }
    if (word === "tab") { emit("    "); continue; }
    if (word === "u") {
      const code = Number(numeric);
      if (Number.isFinite(code)) {
        const normalized = code < 0 ? code + 65536 : code;
        emit(String.fromCharCode(normalized));
        if (source[index] === "?") index++;
      }
      continue;
    }
    // Other formatting words are ignored; their text still follows.
  }
  flushParagraph();
  return out || "<p></p>";
}
