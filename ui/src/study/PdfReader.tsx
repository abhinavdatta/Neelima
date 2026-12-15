import { useEffect, useRef, useState } from "preact/hooks";
import { loadStudyFile } from "./studyFiles";

/** Renders one page of a stored Study PDF with pdfjs-dist. The bytes come from
 *  the renderer file store; extracted text stays the source for questions. */
export function PdfReader({
  documentId,
  page,
  zoom,
  onPages,
  onError,
}: {
  documentId: string;
  page: number;
  zoom: number;
  onPages?: (pages: number) => void;
  onError?: (message: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pdf, setPdf] = useState<any>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [message, setMessage] = useState("");
  const onPagesRef = useRef(onPages);
  const onErrorRef = useRef(onError);
  onPagesRef.current = onPages;
  onErrorRef.current = onError;

  useEffect(() => {
    let cancelled = false;
    let loaded: any = null;
    setPdf(null);
    setStatus("loading");
    setMessage("");
    void (async () => {
      try {
        const file = await loadStudyFile(documentId);
        if (cancelled) return;
        if (!file) {
          setStatus("missing");
          return;
        }
        const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).toString();
        const loadingTask = pdfjs.getDocument({ data: new Uint8Array(file.bytes) });
        const document = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy?.();
          return;
        }
        loaded = document;
        onPagesRef.current?.(document.numPages);
        setPdf(document);
      } catch (error) {
        if (cancelled) return;
        setStatus("error");
        setMessage(String(error));
        onErrorRef.current?.(String(error));
      }
    })();
    return () => {
      cancelled = true;
      try { void loaded?.destroy?.(); } catch { /* already gone */ }
    };
  }, [documentId]);

  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    let task: any = null;
    void (async () => {
      try {
        const target = Math.min(Math.max(1, page), pdf.numPages);
        const pdfPage = await pdf.getPage(target);
        if (cancelled) return;
        const viewport = pdfPage.getViewport({ scale: 1.15 * zoom });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.floor(viewport.width * ratio));
        canvas.height = Math.max(1, Math.floor(viewport.height * ratio));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("The page could not be drawn in this window.");
        task = pdfPage.render({
          canvasContext: context,
          viewport,
          transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
        });
        await task.promise;
        if (!cancelled) setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        if (String(error).includes("RenderingCancelledException") || String(error).includes("cancelled")) return;
        setStatus("error");
        setMessage(String(error));
        onErrorRef.current?.(String(error));
      }
    })();
    return () => {
      cancelled = true;
      try { task?.cancel(); } catch { /* not started */ }
    };
  }, [pdf, page, zoom]);

  return (
    <div class="study-pdf">
      {status === "loading" && !pdf ? <p class="study-reader-state" role="status">Opening the PDF…</p> : null}
      {status === "missing" ? (
        <div class="study-reader-state" role="status">
          <b>This PDF is not stored on this computer.</b>
          <p>The extracted text is still here, so questions still work. Import the PDF again to see its pages.</p>
        </div>
      ) : null}
      {status === "error" ? (
        <div class="study-reader-state study-reader-error" role="alert">
          <b>The PDF page could not be drawn.</b>
          <p>{message}</p>
        </div>
      ) : null}
      <div class="study-pdf-sheet" hidden={status === "missing"}>
        <canvas ref={canvasRef} aria-label={pdf ? `PDF page ${page} of ${pdf.numPages}` : "PDF page"} />
        {pdf && status === "loading" ? <span class="study-pdf-loading" role="status">Rendering page {page}…</span> : null}
      </div>
    </div>
  );
}

export default PdfReader;
