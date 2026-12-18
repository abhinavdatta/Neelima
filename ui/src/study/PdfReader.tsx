import { useEffect, useRef, useState } from "preact/hooks";
import { loadStudyFile } from "./studyFiles";

/** Renders one page of a stored Study PDF with pdfjs-dist: a canvas for the
 *  page and a transparent pdf.js text layer on top so text can be selected,
 *  copied and highlighted. The page scales to fit the available width when the
 *  window is narrow, so the canvas and the text layer always line up. */
export function PdfReader({
  documentId,
  page,
  zoom,
  onPages,
  onPageText,
  onError,
}: {
  documentId: string;
  page: number;
  zoom: number;
  onPages?: (pages: number) => void;
  onPageText?: (page: number, text: string) => void;
  onError?: (message: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [pdf, setPdf] = useState<any>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [message, setMessage] = useState("");
  const onPagesRef = useRef(onPages);
  const onPageTextRef = useRef(onPageText);
  const onErrorRef = useRef(onError);
  onPagesRef.current = onPages;
  onPageTextRef.current = onPageText;
  onErrorRef.current = onError;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => setAvailableWidth(Math.max(0, Math.floor(root.clientWidth)));
    measure();
    if (typeof ResizeObserver !== "function") {
      globalThis.addEventListener?.("resize", measure);
      return () => globalThis.removeEventListener?.("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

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
    let textLayer: any = null;
    const textContainer = textLayerRef.current;
    if (textContainer) textContainer.replaceChildren();
    void (async () => {
      try {
        const target = Math.min(Math.max(1, page), pdf.numPages);
        const pdfPage = await pdf.getPage(target);
        if (cancelled) return;
        const base = pdfPage.getViewport({ scale: 1 });
        // Fit the page into the visible width when the window is narrow or the
        // zoom is large; this keeps canvas and text layer aligned and avoids a
        // horizontal scrollbar.
        const fitScale = availableWidth > 0 ? (availableWidth - 2) / base.width : 1.15 * zoom;
        const scale = Math.max(0.2, Math.min(1.15 * zoom, fitScale));
        const viewport = pdfPage.getViewport({ scale });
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
        if (cancelled) return;

        // Selectable text layer over the canvas.
        const container = textLayerRef.current;
        if (container) {
          container.replaceChildren();
          container.style.setProperty("--total-scale-factor", String(viewport.scale));
          container.style.setProperty("--scale-factor", String(viewport.scale));
          container.style.setProperty("--scale-round-x", "1px");
          container.style.setProperty("--scale-round-y", "1px");
          container.style.width = `${Math.floor(viewport.width)}px`;
          container.style.height = `${Math.floor(viewport.height)}px`;
          try {
            const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
            const textContent = await pdfPage.getTextContent();
            if (cancelled) return;
            const pageText = (textContent.items ?? [])
              .map((item: any) => (typeof item?.str === "string" ? item.str : ""))
              .join(" ")
              .replace(/\s+/g, " ")
              .trim();
            onPageTextRef.current?.(target, pageText);
            textLayer = new pdfjs.TextLayer({
              textContentSource: textContent,
              container,
              viewport,
            });
            await textLayer.render();
            if (cancelled) {
              try { textLayer.cancel(); } catch { /* gone */ }
              return;
            }
            // Keep the layer exactly the size of the drawn canvas even if the
            // browser does not support CSS round() for pdf.js's own sizing.
            container.style.width = `${Math.floor(viewport.width)}px`;
            container.style.height = `${Math.floor(viewport.height)}px`;
          } catch {
            // If the text layer fails, the page still renders.
          }
        }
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
      try { textLayer?.cancel(); } catch { /* not started */ }
    };
  }, [pdf, page, zoom, availableWidth]);

  return (
    <div class="study-pdf" ref={rootRef}>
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
        <div class="textLayer" ref={textLayerRef} aria-label="PDF page text" />
        {pdf && status === "loading" ? <span class="study-pdf-loading" role="status">Rendering page {page}…</span> : null}
      </div>
    </div>
  );
}

export default PdfReader;
