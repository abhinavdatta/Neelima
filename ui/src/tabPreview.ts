// Structured metadata for the editor tab hover preview card.
// The card shows English file facts (language, line count, UTF-8 size)
// instead of dumping raw file text — a document written in any language no
// longer floods the preview with content the reader may not speak (owner
// request for v2.9.0: metadata, not text). This module is bundler-loaded
// only; editorTabs.ts itself stays import-free so node can load it raw.
import { languageLabel } from "./statusBar";
import type { DocRec } from "./editorTabs";

export interface TabPreviewMeta {
  /** Programming-language label derived from the file extension. */
  language: string;
  /** Line count of the current draft (0 when the file is empty). */
  lines: number;
  /** UTF-8 size of the current draft in bytes. */
  bytes: number;
  /** True when the draft has no visible content. */
  empty: boolean;
}

/** Build the tab preview metadata for one open document. */
export function tabPreviewMeta(doc: Pick<DocRec, "path" | "draft">): TabPreviewMeta {
  const draft = String(doc.draft ?? "").replace(/\r\n?/g, "\n");
  const bytes = new TextEncoder().encode(draft).length;
  return {
    language: languageLabel(String(doc.path ?? "")),
    lines: draft.trim() ? draft.split("\n").length : 0,
    bytes,
    empty: draft.trim().length === 0,
  };
}
