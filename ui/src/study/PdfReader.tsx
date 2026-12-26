import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { loadStudyFile } from "./studyFiles";
import type { StudyReaderMode } from "./studyReader";

/** In scroll mode, pages this far behind the most-visible page are recycled:
 *  their canvas unmounts and a same-height placeholder keeps the scroll bar
 *  stable. Pages at or after this point stay live, because they are what the
 *  reader is about to show. Without this window a long document accumulated
 *  every page canvas it had ever drawn (3–6 MB each) for the whole session. */
const RECYCLE_BEHIND_PAGES = 3;

/** One rendered PDF page: a canvas plus a transparent pdf.js text layer so
 *  text can be selected, copied and highlighted. */
function PdfPageView({
  pdf,
  pageNumber,
  zoom,
  availableWidth,
  onPageText,
  onError,
}: {
  pdf: any;
  pageNumber: number;
  zoom: number;
  availableWidth: number;
  onPageText?: (page: number, text: string) => void;
  onError?: (message: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const onPageTextRef = useRef(onPageText);
  const onErrorRef = useRef(onError);
  onPageTextRef.current = onPageText;
  onErrorRef.current = onError;
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    let task: any = null;
    let textLayer: any = null;
    const textContainer = textLayerRef.current;
    if (textContainer) textContainer.replaceChildren();
    setStatus("loading");
    setMessage("");
    void (async () => {
      try {
        const target = Math.min(Math.max(1, pageNumber), pdf.numPages);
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
  }, [pdf, pageNumber, zoom, availableWidth]);

  return (
    <div class="study-pdf-sheet" data-pdf-page={pageNumber}>
      <canvas ref={canvasRef} aria-label={`PDF page ${pageNumber}${pdf ? ` of ${pdf.numPages}` : ""}`} />
      <div class="textLayer" ref={textLayerRef} aria-label="PDF page text" />
      {status === "loading" ? <span class="study-pdf-loading" role="status">Rendering page {pageNumber}…</span> : null}
      {status === "error" ? (
        <div class="study-reader-state study-reader-error" role="alert">
          <b>The PDF page could not be drawn.</b>
          <p>{message}</p>
        </div>
      ) : null}
    </div>
  );
}

/** Renders a stored Study PDF with pdfjs-dist: a canvas for each page and a
 *  transparent pdf.js text layer on top so text can be selected, copied and
 *  highlighted. In "pages" mode it shows one page at a time; in "scroll" mode
 *  it stacks the pages continuously and loads them in small batches. */
export function PdfReader({
  documentId,
  page,
  zoom,
  onPages,
  onPageText,
  onError,
  mode = "pages",
  onVisiblePage,
}: {
  documentId: string;
  page: number;
  zoom: number;
  mode?: StudyReaderMode;
  onPages?: (pages: number) => void;
  onPageText?: (page: number, text: string) => void;
  onError?: (message: string) => void;
  onVisiblePage?: (page: number) => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [pdf, setPdf] = useState<any>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [message, setMessage] = useState("");
  const [visibleCount, setVisibleCount] = useState(3);
  /** Most-visible page in scroll mode (drives the live-canvas window). */
  const [activePage, setActivePage] = useState(1);
  /** Last measured pixel height per rendered page; placeholder sizing only. */
  const heightsRef = useRef<Map<number, number>>(new Map());
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const onPagesRef = useRef(onPages);
  const onPageTextRef = useRef(onPageText);
  const onErrorRef = useRef(onError);
  const onVisiblePageRef = useRef(onVisiblePage);
  onPagesRef.current = onPages;
  onPageTextRef.current = onPageText;
  onErrorRef.current = onError;
  onVisiblePageRef.current = onVisiblePage;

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
    setVisibleCount(3);
    setActivePage(1);
    heightsRef.current.clear();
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
        setStatus("ready");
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

  // In scroll mode, load the next batch of pages when the sentinel is reached.
  useEffect(() => {
    if (mode !== "scroll" || !pdf) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    if (typeof IntersectionObserver !== "function") {
      setVisibleCount(pdf.numPages);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisibleCount((current) => Math.min(pdf.numPages, current + 3));
      }
    }, { rootMargin: "600px 0px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [mode, pdf, visibleCount]);

  // In scroll mode, report the page that is mostly in view so switching back
  // to page mode continues where the person was reading.
  useEffect(() => {
    if (mode !== "scroll" || !pdf) return;
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver !== "function") return;
    const scroller = root.closest(".study-page-scroll, .study-m-reader-body");
    const observer = new IntersectionObserver((entries) => {
      let best: { page: number; ratio: number } | null = null;
      for (const entry of entries) {
        const target = entry.target as HTMLElement;
        const current = Number(target.dataset.page || "0");
        if (!current || !entry.isIntersecting) continue;
        if (!best || entry.intersectionRatio > best.ratio) best = { page: current, ratio: entry.intersectionRatio };
      }
      if (best) {
        setActivePage(best.page);
        onVisiblePageRef.current?.(best.page);
      }
    }, { root: scroller instanceof Element ? scroller : null, threshold: [0.15, 0.4, 0.7] });
    for (const node of Array.from(root.querySelectorAll<HTMLElement>(".study-pdf-page-wrap"))) {
      observer.observe(node);
    }
    return () => observer.disconnect();
  }, [mode, pdf, visibleCount]);

  // Record rendered page heights while they are live, so a recycled page can
  // leave a same-height placeholder behind and the scroll position never jumps.
  useLayoutEffect(() => {
    if (mode !== "scroll" || !pdf) return;
    const root = rootRef.current;
    if (!root) return;
    for (const node of Array.from(root.querySelectorAll<HTMLElement>(".study-pdf-page-wrap"))) {
      const pageNumber = Number(node.dataset.page || "0");
      if (!pageNumber) continue;
      if (!node.querySelector("canvas")) continue; // placeholder, nothing to measure
      const height = Math.round(node.getBoundingClientRect().height);
      if (height > 0) heightsRef.current.set(pageNumber, height);
    }
  });

  if (mode === "scroll") {
    const count = pdf?.numPages ?? 0;
    const shown = Math.min(count, Math.max(1, visibleCount));
    return (
      <div class="study-pdf study-pdf-continuous" ref={rootRef} data-study-capture="pdf-scroll">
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
        {pdf
          ? Array.from({ length: shown }, (_, index) => index + 1).map((pageNumber) => {
              // Sliding window: everything at/after (active - RECYCLE_BEHIND)
              // renders a live canvas; strictly older pages become height-matched
              // placeholders so their memory is released without disturbing the
              // scroll geometry or the sentinel below.
              const live = pageNumber >= activePage - RECYCLE_BEHIND_PAGES;
              const placeholderHeight = heightsRef.current.get(pageNumber);
              return (
                <div
                  class="study-pdf-page-wrap"
                  data-page={pageNumber}
                  key={pageNumber}
                  style={!live && placeholderHeight ? { height: `${placeholderHeight}px` } : undefined}
                >
                  {live ? (
                    <PdfPageView
                      pdf={pdf}
                      pageNumber={pageNumber}
                      zoom={zoom}
                      availableWidth={availableWidth}
                      onPageText={onPageText}
                      onError={onError}
                    />
                  ) : null}
                </div>
              );
            })
          : null}
        {pdf && shown < count ? (
          <div ref={sentinelRef} class="study-pdf-more">
            <button
              type="button"
              class="ghost"
              onClick={() => setVisibleCount((current) => Math.min(count, current + 3))}
            >
              Load more pages ({shown} of {count})
            </button>
          </div>
        ) : null}
      </div>
    );
  }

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
      {pdf ? (
        <PdfPageView
          pdf={pdf}
          pageNumber={Math.min(Math.max(1, page), pdf.numPages)}
          zoom={zoom}
          availableWidth={availableWidth}
          onPageText={onPageText}
          onError={onError}
        />
      ) : null}
    </div>
  );
}

export default PdfReader;
