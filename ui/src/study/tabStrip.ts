/** Pure helpers for the Study header tab strip: Chromium-style grouping,
 *  hover-preview content and the per-tab memory estimate.
 *
 *  Pure: no DOM, no storage, no Tauri — the strip layout and the estimate are
 *  unit-testable without a browser. The preview card component that renders
 *  these values stays in StudyMode.tsx.
 */
import { documentFormat } from "./studyFormats";
import type { StudyDocument } from "./studyData";
import type { StudyTabGroup } from "./studyData";

export type StripEntry =
  | { kind: "doc"; doc: StudyDocument }
  | { kind: "group"; group: StudyTabGroup; docs: StudyDocument[] };

/** Groups the open tabs for the header strip: first every group that has at
 *  least one open tab (in group order), then the remaining ungrouped tabs in
 *  their open order. Members whose document was closed are skipped, never
 *  rendered as ghosts. */
export function buildTabStripEntries(openDocuments: StudyDocument[], tabGroups: StudyTabGroup[]): StripEntry[] {
  const entries: StripEntry[] = [];
  const grouped = new Set<string>();
  for (const group of tabGroups) {
    const docs = group.memberIds
      .map((id) => openDocuments.find((document) => document.id === id) ?? null)
      .filter((document): document is StudyDocument => document !== null);
    if (docs.length === 0) continue;
    for (const doc of docs) grouped.add(doc.id);
    entries.push({ kind: "group", group, docs });
  }
  for (const doc of openDocuments) if (!grouped.has(doc.id)) entries.push({ kind: "doc", doc });
  return entries;
}

/** Fixed per-tab baseline for the memory estimate: the rendered document view
 *  (nodes, canvas layer, view state) that exists even for a small text file.
 *  Deliberately conservative; the estimate is labeled as one everywhere. */
export const TAB_MEMORY_BASELINE_BYTES = 180 * 1024;
/** Rendered-page cache cost per extracted page held in memory. */
export const TAB_MEMORY_PER_PAGE_BYTES = 26 * 1024;

/** Rough renderer-side memory for one open tab. The WebView does not expose
 *  exact allocations, so every surface that shows this number labels it as an
 *  estimate: UTF-16 bytes for the material text, notes and extracted page
 *  text, plus the fixed baseline above. */
export function estimateTabMemoryBytes(document: StudyDocument, extractedPages?: Record<number, string>): number {
  let bytes = TAB_MEMORY_BASELINE_BYTES;
  bytes += document.text.length * 2;
  bytes += document.notes.length * 2;
  if (extractedPages) {
    for (const pageText of Object.values(extractedPages)) bytes += pageText.length * 2 + TAB_MEMORY_PER_PAGE_BYTES;
  }
  return bytes;
}

/** "412 KB", "2.4 MB" — one shared formatting so tab previews and group
 *  totals read the same way. */
export function formatBytesLabel(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** First readable lines of the material for the hover preview card. */
export function tabPreviewSnippet(document: StudyDocument, max = 180): string | null {
  const clean = document.text.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** True when the document counts its content in slides rather than pages. */
export function pageCountLabel(document: StudyDocument): string | null {
  if (document.pages <= 0) return null;
  return documentFormat(document) === "pdf" ? "pages" : "slides";
}
