/** Extract text for specific PDF pages on demand. Used only when a page
 *  selection includes pages the reader has not rendered yet, so the AI gets
 *  the chosen pages and never the whole document by accident. */
import { loadStudyFile } from "./studyFiles";

export async function extractPdfPageTexts(documentId: string, pages: number[]): Promise<Record<number, string>> {
  const wanted = [...new Set(pages.filter((page) => Number.isFinite(page) && page > 0).map((page) => Math.round(page)))];
  if (wanted.length === 0) return {};
  const file = await loadStudyFile(documentId);
  if (!file) return {};
  const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).toString();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(file.bytes) });
  const pdf = await loadingTask.promise;
  const out: Record<number, string> = {};
  try {
    for (const pageNumber of wanted) {
      if (pageNumber < 1 || pageNumber > pdf.numPages) continue;
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      out[pageNumber] = (content.items ?? [])
        .map((item: any) => (typeof item?.str === "string" ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
    }
  } finally {
    try { void pdf.destroy?.(); } catch { /* already gone */ }
  }
  return out;
}
