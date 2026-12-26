// PDF capture engine for the screenshot feature.
//
// Uses pdfjs-dist with the stored Study PDF bytes — the same renderer and
// worker PdfReader uses — so captured pages match what the reader shows.
// Pages render at a resolution that accounts for the reader zoom and the
// device pixel ratio, capped to keep large pages within a safe canvas size.

import { loadStudyFile } from "../study/studyFiles";

export interface PdfSource {
  pageCount: number;
  renderPage(page: number): Promise<HTMLCanvasElement>;
  destroy(): void;
}

// 2048 is the default capture ceiling: a 4096×4096 RGBA surface is ~64 MiB
// per canvas and the editor pipeline holds several at once (source, preview,
// flattened export). Half the linear dimension quarters the memory for every
// one of those copies while still covering 1440p and most 4K captures 1:1.
// The Rust side independently caps the stored bytes (MAX_SCREENSHOT_BYTES).
const MAX_CAPTURE_DIMENSION = 2048;

export async function openPdf(documentId: string, zoom = 1): Promise<PdfSource> {
  const file = await loadStudyFile(documentId);
  if (!file) {
    throw new Error("This PDF is not stored on this computer, so it cannot be captured. Import the PDF again to capture its pages.");
  }
  const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).toString();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(file.bytes) });
  let document_: any;
  try {
    document_ = await loadingTask.promise;
  } catch (error) {
    throw new Error(`The PDF could not be opened for capture: ${String(error)}`);
  }
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const renderScale = Math.max(2, 1.15 * Math.max(0.5, zoom) * dpr);
  return {
    pageCount: document_.numPages,
    async renderPage(pageNumber: number) {
      const page = await document_.getPage(Math.min(Math.max(1, pageNumber), document_.numPages));
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(renderScale, MAX_CAPTURE_DIMENSION / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("The page could not be drawn in this window.");
      await page.render({ canvasContext: context, viewport }).promise;
      return canvas;
    },
    destroy() {
      try {
        void document_?.destroy?.();
      } catch {
        // The document is already gone.
      }
    },
  };
}
