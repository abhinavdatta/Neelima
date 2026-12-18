import { useEffect, useRef, useState } from "preact/hooks";
import { ChatMarkdown } from "../components/ChatMarkdown";
import { PdfReader } from "./PdfReader";
import { loadStudyFile } from "./studyFiles";
import { documentFormat, formatLabel, formatSupportedMessage, isSupportedStudyFormat, parseCsvText, rtfToSafeHtml, type StudyDocFormat } from "./studyFormats";
import { loadDocxHtml } from "./studyImport";
import { sanitizeDocxHtml } from "./studyHtml";
import { parseOdp, parseOds, parseOdtHtml, parsePptx, parseXlsx, sheetFromRows, type PresentationModel, type SheetCell, type SheetModel, type SlideElement, type SlideModel } from "./officeParsers";
import type { StudyDocument } from "./studyData";

export interface StudyDocumentViewProps {
  document: StudyDocument;
  zoom: number;
  page: number;
  sheetIndex: number;
  onPage: (page: number) => void;
  onPages?: (pages: number) => void;
  onSheetIndex: (index: number) => void;
  onZoom?: (zoom: number) => void;
  onPageText?: (page: number, text: string) => void;
  onCellSelection?: (selection: { sheet: string; range: string; text: string } | null) => void;
  onError?: (message: string) => void;
}

function Loading({ text }: { text: string }) {
  return <p class="study-reader-state" role="status">{text}</p>;
}

function ErrorState({ title, message }: { title: string; message: string }) {
  return (
    <div class="study-reader-state study-reader-error" role="alert">
      <b>{title}</b>
      <p>{message}</p>
    </div>
  );
}

function MissingFile({ what }: { what: string }) {
  return (
    <div class="study-reader-state" role="status">
      <b>This {what} is not stored on this computer.</b>
      <p>The extracted text is still here, so questions still work. Import the file again to see its pages.</p>
    </div>
  );
}

/* ---------- DOCX ---------- */

function DocxView({ documentId, zoom, onError }: { documentId: string; zoom: number; onError?: (message: string) => void }) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [message, setMessage] = useState("");
  const [html, setHtml] = useState("");

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setHtml("");
    setMessage("");
    void (async () => {
      try {
        const file = await loadStudyFile(documentId);
        if (cancelled) return;
        if (!file) { setStatus("missing"); return; }
        const clean = await loadDocxHtml(file.bytes);
        if (cancelled) return;
        setHtml(clean);
        setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        setMessage(error instanceof Error ? error.message : String(error));
        setStatus("error");
        onError?.(String(error));
      }
    })();
    return () => { cancelled = true; };
  }, [documentId]);

  useEffect(() => {
    if (pageRef.current) pageRef.current.innerHTML = html;
  }, [html, status]);

  return (
    <div class="study-page-scroll study-doc-scroll">
      {status === "loading" ? <Loading text="Opening the Word document…" /> : null}
      {status === "missing" ? <MissingFile what="Word document" /> : null}
      {status === "error" ? <ErrorState title="The Word document could not be opened." message={message} /> : null}
      {status === "ready" ? (
        <div
          ref={pageRef}
          class="study-docx-page"
          style={`font-size:${Math.round(15 * Math.max(0.5, Math.min(2.5, zoom)))}px`}
          aria-label="Word document"
        />
      ) : null}
    </div>
  );
}

/* ---------- PRESENTATIONS ---------- */

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setWidth(Math.max(1, Math.floor(node.clientWidth)));
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function SlideElementView({ element, pxPerPt }: { element: SlideElement; pxPerPt: number }) {
  const style: any = {
    left: `${element.x * 100}%`,
    top: `${element.y * 100}%`,
    width: `${element.w * 100}%`,
    height: `${element.h * 100}%`,
  };
  if (element.fill) style.background = element.fill;
  if (element.kind === "image" && element.src) {
    return (
      <div class="study-slide-el study-slide-image" style={style}>
        <img src={element.src} alt="" draggable={false} />
      </div>
    );
  }
  if (element.kind === "table" && element.rows) {
    return (
      <div class="study-slide-el study-slide-table-wrap" style={style}>
        <table class="study-slide-table" style={`font-size:${Math.max(4, 12 * pxPerPt)}px`}>
          <tbody>
            {element.rows.map((row, r) => (
              <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (!element.paragraphs?.some((p) => p.runs.some((run) => run.text))) {
    return <div class="study-slide-el" style={style} />;
  }
  return (
    <div class="study-slide-el study-slide-text" style={style}>
      {element.paragraphs!.map((paragraph, pIndex) => (
        <p
          key={pIndex}
          style={{
            textAlign: paragraph.align ?? "left",
            fontSize: `${Math.max(4, 18 * pxPerPt)}px`,
          }}
        >
          {paragraph.bullet ? <span class="study-slide-bullet">• </span> : null}
          {paragraph.runs.map((run, rIndex) => (
            <span
              key={rIndex}
              style={{
                fontWeight: run.bold ? 700 : undefined,
                fontStyle: run.italic ? "italic" : undefined,
                textDecoration: run.underline ? "underline" : undefined,
                color: run.color ?? undefined,
                fontSize: run.size ? `${Math.max(4, run.size * pxPerPt)}px` : undefined,
                whiteSpace: "pre-wrap",
              }}
            >
              {run.text}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

function SlideCanvas({ deck, slide, width, title }: { deck: PresentationModel; slide: SlideModel; width?: number; title?: string }) {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const pixelWidth = width ?? measured;
  const pxPerPt = pixelWidth > 0 ? pixelWidth / Math.max(1, deck.widthPt) : 1;
  return (
    <div
      ref={width ? undefined : ref}
      class="study-slide-canvas"
      style={`aspect-ratio:${deck.slideWidth}/${deck.slideHeight};background:${slide.background ?? "#ffffff"}`}
      role="img"
      aria-label={title ?? `Slide ${slide.index}`}
    >
      <div class="study-slide-inner">
        {slide.elements.map((element, index) => (
          <SlideElementView key={index} element={element} pxPerPt={pxPerPt} />
        ))}
      </div>
    </div>
  );
}

function DeckView({
  documentId, format, zoom, page, onPage, onPages, onZoom, onError,
}: {
  documentId: string;
  format: StudyDocFormat;
  zoom: number;
  page: number;
  onPage: (page: number) => void;
  onPages?: (pages: number) => void;
  onZoom?: (zoom: number) => void;
  onError?: (message: string) => void;
}) {
  const [deck, setDeck] = useState<PresentationModel | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [message, setMessage] = useState("");
  const thumbListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDeck(null);
    setStatus("loading");
    setMessage("");
    void (async () => {
      try {
        const file = await loadStudyFile(documentId);
        if (cancelled) return;
        if (!file) { setStatus("missing"); return; }
        const parsed = format === "odp" ? await parseOdp(file.bytes) : await parsePptx(file.bytes);
        if (cancelled) return;
        setDeck(parsed);
        setStatus("ready");
        onPages?.(parsed.slides.length);
      } catch (error) {
        if (cancelled) return;
        setMessage(error instanceof Error ? error.message : String(error));
        setStatus("error");
        onError?.(String(error));
      }
    })();
    return () => { cancelled = true; };
  }, [documentId, format]);

  const count = deck?.slides.length ?? 0;
  const currentIndex = Math.max(1, Math.min(Math.max(1, count), page));
  const current = deck?.slides[currentIndex - 1] ?? null;

  useEffect(() => {
    const active = thumbListRef.current?.querySelector<HTMLElement>(".study-slide-thumb.active");
    active?.scrollIntoView?.({ block: "nearest" });
  }, [currentIndex, status]);

  return (
    <div class="study-deck">
      {status === "loading" ? <Loading text="Opening the presentation…" /> : null}
      {status === "missing" ? <MissingFile what="presentation" /> : null}
      {status === "error" ? <ErrorState title="The presentation could not be opened." message={message} /> : null}
      {status === "ready" && deck && current ? (
        <>
          <div class="study-slide-thumbs" ref={thumbListRef} role="list" aria-label="Slide thumbnails">
            {deck.slides.map((slide) => {
              const selected = slide.index === currentIndex;
              return (
                <button
                  key={slide.index}
                  type="button"
                  role="listitem"
                  class={`study-slide-thumb${selected ? " active" : ""}`}
                  aria-label={`Slide ${slide.index}${slide.title ? `: ${slide.title}` : ""}`}
                  aria-current={selected ? "true" : undefined}
                  title={slide.title || `Slide ${slide.index}`}
                  onClick={() => onPage(slide.index)}
                >
                  <span class="study-slide-thumb-number">{slide.index}</span>
                  <span class="study-slide-thumb-canvas">
                    <SlideCanvas deck={deck} slide={slide} width={116} title={`Slide ${slide.index} thumbnail`} />
                  </span>
                </button>
              );
            })}
          </div>
          <div class="study-deck-stage">
            <div class="study-deck-stage-scroll">
              <div class="study-slide-frame" style={`--deck-zoom:${Math.max(0.5, Math.min(2.5, zoom))}`}>
                <SlideCanvas deck={deck} slide={current} title={`Slide ${currentIndex} of ${count}${current.title ? `: ${current.title}` : ""}`} />
              </div>
            </div>
            <div class="study-deck-controls" role="group" aria-label="Slide navigation">
              <button type="button" aria-label="Previous slide" disabled={currentIndex <= 1} onClick={() => onPage(currentIndex - 1)}>Previous</button>
              <span>Slide {currentIndex} of {count}</span>
              <button type="button" aria-label="Next slide" disabled={currentIndex >= count} onClick={() => onPage(currentIndex + 1)}>Next</button>
              {onZoom ? <button type="button" onClick={() => onZoom(1)} title="Fit the slide to the stage">Fit</button> : null}
            </div>
            {deck.truncated ? <p class="study-deck-note">This presentation is long. The first {count} slides are shown.</p> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

/* ---------- WORKBOOKS ---------- */

function columnLetter(index: number): string {
  let value = index + 1;
  let letters = "";
  while (value > 0) {
    const rem = (value - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    value = Math.floor((value - 1) / 26);
  }
  return letters;
}

function WorkbookView({
  documentId, format, document: doc, zoom, sheetIndex, onSheetIndex, onCellSelection,
}: {
  documentId: string;
  format: StudyDocFormat;
  document: StudyDocument;
  zoom: number;
  sheetIndex: number;
  onSheetIndex: (index: number) => void;
  onCellSelection?: (selection: { sheet: string; range: string; text: string } | null) => void;
}) {
  const [sheets, setSheets] = useState<SheetModel[] | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<{ row: number; col: number } | null>(null);
  const [rangeEnd, setRangeEnd] = useState<{ row: number; col: number } | null>(null);
  const [visibleRows, setVisibleRows] = useState(120);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSheets(null);
    setStatus("loading");
    setMessage("");
    setSelected(null);
    setVisibleRows(120);
    void (async () => {
      try {
        let parsed: SheetModel[];
        if (format === "csv") {
          // Prefer the original file bytes so columns stay exact even when the
          // stored AI text was cut at the text limit; older records fall back
          // to the stored text.
          const file = await loadStudyFile(documentId);
          if (cancelled) return;
          const raw = file ? new TextDecoder().decode(file.bytes) : doc.text;
          const rows = file
            ? parseCsvText(raw)
            : raw.includes("\t") ? raw.split(/\r?\n/).map((line) => line.split("\t")) : parseCsvText(raw);
          parsed = [sheetFromRows("Sheet 1", rows, Boolean(file && file.bytes.byteLength > 2_000_000))];
        } else {
          const file = await loadStudyFile(documentId);
          if (cancelled) return;
          if (!file) { setStatus("missing"); return; }
          parsed = format === "ods" ? await parseOds(file.bytes) : await parseXlsx(file.bytes);
        }
        if (cancelled) return;
        setSheets(parsed);
        setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        setMessage(error instanceof Error ? error.message : String(error));
        setStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [documentId, format, doc.text]);

  const activeIndex = sheets ? Math.max(0, Math.min(sheets.length - 1, sheetIndex)) : 0;
  const sheet = sheets?.[activeIndex] ?? null;
  const selectedCell = sheet && selected ? sheet.rows[selected.row]?.find((_, index) => index === selected.col) ?? null : null;

  useEffect(() => {
    setSelected(null);
    setRangeEnd(null);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [activeIndex, status]);

  useEffect(() => {
    if (!sheet || !selected) {
      onCellSelection?.(null);
      return;
    }
    const end = rangeEnd ?? selected;
    const r1 = Math.min(selected.row, end.row);
    const r2 = Math.max(selected.row, end.row);
    const c1 = Math.min(selected.col, end.col);
    const c2 = Math.max(selected.col, end.col);
    const startAddress = `${columnLetter(c1)}${r1 + 1}`;
    const endAddress = `${columnLetter(c2)}${r2 + 1}`;
    const range = startAddress === endAddress ? startAddress : `${startAddress}:${endAddress}`;
    const lines: string[] = [];
    for (let row = r1; row <= r2 && row < sheet.rows.length; row += 1) {
      for (let col = c1; col <= c2; col += 1) {
        const cell = sheet.rows[row]?.[col];
        if (!cell) continue;
        const address = `${columnLetter(col)}${row + 1}`;
        const value = cell.text || "";
        lines.push(cell.formula ? `${address}: ${value} (formula: ${cell.formula})` : `${address}: ${value}`);
      }
    }
    onCellSelection?.({ sheet: sheet.name, range, text: lines.join("\n") });
  }, [sheet, selected, rangeEnd]);

  const rows = sheet?.rows.slice(0, visibleRows) ?? [];
  const colCount = sheet?.columnCount ?? 1;
  const rangeStart = selected;
  const rangeFinish = rangeEnd ?? selected;

  return (
    <div class="study-book">
      {status === "loading" ? <Loading text="Opening the workbook…" /> : null}
      {status === "missing" ? <MissingFile what="workbook" /> : null}
      {status === "error" ? <ErrorState title="The workbook could not be opened." message={message} /> : null}
      {status === "ready" && sheet && sheets ? (
        <>
          <div class="study-book-tabs" role="tablist" aria-label="Worksheets">
            {sheets.map((item, index) => (
              <button
                key={`${item.name}-${index}`}
                type="button"
                role="tab"
                aria-selected={index === activeIndex}
                class={index === activeIndex ? "active" : ""}
                onClick={() => onSheetIndex(index)}
              >
                {item.name}
              </button>
            ))}
            <span class="study-book-count">{sheet.rowCount} rows × {sheet.columnCount} columns</span>
          </div>
          <div class="study-formula-bar" aria-live="polite">
            <span class="study-formula-ref">{selected ? `${columnLetter(selected.col)}${selected.row + 1}` : "Cell"}</span>
            <span class="study-formula-value">
              {selectedCell?.formula ? `${selectedCell.formula}  →  ${selectedCell.text}` : selectedCell?.text || "Select a cell to see its value or formula."}
            </span>
          </div>
          <div class="study-sheet-scroll" ref={scrollRef}>
            <table class="study-sheet-table" style={`font-size:${Math.round(13 * Math.max(0.6, Math.min(2, zoom)))}px`}>
              <thead>
                <tr>
                  <th class="study-sheet-corner" aria-hidden="true" />
                  {Array.from({ length: colCount }).map((_, col) => (
                    <th key={col} scope="col">{columnLetter(col)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, r) => (
                  <tr key={r}>
                    <th class="study-sheet-rownum" scope="row">{r + 1}</th>
                    {row.map((cell: SheetCell, c) => {
                      const isSelected = Boolean(
                        rangeStart && rangeFinish &&
                        r >= Math.min(rangeStart.row, rangeFinish.row) && r <= Math.max(rangeStart.row, rangeFinish.row) &&
                        c >= Math.min(rangeStart.col, rangeFinish.col) && c <= Math.max(rangeStart.col, rangeFinish.col),
                      );
                      return (
                        <td
                          key={c}
                          rowSpan={cell.rowSpan}
                          colSpan={cell.colSpan}
                          class={isSelected ? "selected" : ""}
                          aria-selected={isSelected}
                          style={{
                            fontWeight: cell.bold ? 700 : undefined,
                            fontStyle: cell.italic ? "italic" : undefined,
                            textAlign: cell.align,
                            cursor: "cell",
                          }}
                          title={cell.formula ? `${cell.formula} → ${cell.text}` : undefined}
                          onClick={(event: any) => {
                            if (event.shiftKey && selected) setRangeEnd({ row: r, col: c });
                            else {
                              setSelected({ row: r, col: c });
                              setRangeEnd(null);
                            }
                          }}
                        >
                          {cell.text || "\u00a0"}
                          {cell.formula ? <span class="study-sheet-fx" aria-hidden="true">ƒ</span> : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {sheet.rows.length > visibleRows ? (
              <div class="study-sheet-more">
                <button type="button" class="ghost" onClick={() => setVisibleRows((value) => Math.min(sheet.rows.length, value + 200))}>
                  Show more rows ({Math.min(sheet.rows.length, visibleRows + 200)} of {sheet.rows.length})
                </button>
              </div>
            ) : null}
          </div>
          {sheet.truncated ? (
            <p class="study-deck-note">This sheet is large. The first {sheet.rowCount} rows and {sheet.columnCount} columns are shown.</p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/* ---------- SIMPLE DOCUMENTS ---------- */

function TextPage({ text, zoom, markdown = false }: { text: string; zoom: number; markdown?: boolean }) {
  const fontSize = Math.round(15 * Math.max(0.5, Math.min(2.5, zoom)));
  if (markdown) {
    return (
      <div class="study-page-scroll">
        <article class="study-text-page study-md-page" style={`font-size:${fontSize}px`}>
          <ChatMarkdown text={text} />
        </article>
      </div>
    );
  }
  return (
    <div class="study-page-scroll">
      <article class="study-text-page" style={`font-size:${fontSize}px`}>
        {text.split(/\n{2,}/).slice(0, 800).map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </article>
    </div>
  );
}

function RtfOrOdtView({ documentId, format, zoom, title }: { documentId: string; format: StudyDocFormat; zoom: number; title: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [html, setHtml] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setHtml("");
    setMessage("");
    void (async () => {
      try {
        const file = await loadStudyFile(documentId);
        if (cancelled) return;
        if (!file) { setStatus("missing"); return; }
        const built = format === "rtf"
          ? rtfToSafeHtml(new TextDecoder("latin1").decode(file.bytes))
          : sanitizeDocxHtml(await parseOdtHtml(file.bytes));
        if (cancelled) return;
        setHtml(built);
        setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        setMessage(error instanceof Error ? error.message : String(error));
        setStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [documentId, format]);

  useEffect(() => {
    if (ref.current) ref.current.innerHTML = status === "ready" ? html : "";
  }, [html, status]);

  return (
    <div class="study-page-scroll">
      {status === "loading" ? <Loading text="Opening the document…" /> : null}
      {status === "missing" ? <MissingFile what="document" /> : null}
      {status === "error" ? <ErrorState title="The document could not be opened." message={message} /> : null}
      {status === "ready" ? (
        <article
          ref={ref}
          class="study-docx-page"
          style={`font-size:${Math.round(15 * Math.max(0.5, Math.min(2.5, zoom)))}px`}
          aria-label={title}
        />
      ) : null}
    </div>
  );
}

function ImageView({ documentId, zoom, title }: { documentId: string; zoom: number; title: string }) {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    let objectUrl = "";
    setStatus("loading");
    setUrl("");
    setMessage("");
    void (async () => {
      try {
        const file = await loadStudyFile(documentId);
        if (cancelled) return;
        if (!file) { setStatus("missing"); return; }
        const blob = new Blob([file.bytes]);
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) { URL.revokeObjectURL(objectUrl); return; }
        setUrl(objectUrl);
        setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        setMessage(error instanceof Error ? error.message : String(error));
        setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [documentId]);

  const width = Math.round(Math.max(25, Math.min(100, 85 * Math.max(0.5, Math.min(2.5, zoom)))));
  return (
    <div class="study-page-scroll">
      {status === "loading" ? <Loading text="Opening the image…" /> : null}
      {status === "missing" ? <MissingFile what="image" /> : null}
      {status === "error" ? <ErrorState title="The image could not be opened." message={message} /> : null}
      {status === "ready" ? (
        <figure class="study-image-figure" style={`width:${width}%`}>
          <img src={url} alt={title} />
        </figure>
      ) : null}
    </div>
  );
}

/* ---------- ENTRY ---------- */

/** Unified document renderer for Study Mode. It detects the stored format and
 *  routes to the PDF, Word, presentation, workbook or simple document view. */
export function StudyDocumentView({
  document,
  zoom,
  page,
  sheetIndex,
  onPage,
  onPages,
  onSheetIndex,
  onZoom,
  onPageText,
  onCellSelection,
  onError,
}: StudyDocumentViewProps) {
  const format = documentFormat(document);

  if (!isSupportedStudyFormat(format)) {
    return (
      <div class="study-page-scroll">
        <ErrorState title={`${formatLabel(format)} is not supported`} message={formatSupportedMessage(format, document.sourceName || document.title)} />
      </div>
    );
  }

  switch (format) {
    case "pdf":
      return (
        <div class="study-page-scroll">
          <PdfReader documentId={document.id} page={page} zoom={zoom} onPages={onPages} onPageText={onPageText} onError={onError} />
        </div>
      );
    case "docx":
      return <DocxView documentId={document.id} zoom={zoom} onError={onError} />;
    case "pptx":
    case "odp":
      return (
        <DeckView
          documentId={document.id}
          format={format}
          zoom={zoom}
          page={page}
          onPage={onPage}
          onPages={onPages}
          onZoom={onZoom}
          onError={onError}
        />
      );
    case "xlsx":
    case "xls":
    case "csv":
    case "ods":
      return (
        <WorkbookView
          documentId={document.id}
          format={format}
          document={document}
          zoom={zoom}
          sheetIndex={sheetIndex}
          onSheetIndex={onSheetIndex}
          onCellSelection={onCellSelection}
        />
      );
    case "md":
      return <TextPage text={document.text} zoom={zoom} markdown />;
    case "rtf":
    case "odt":
      return <RtfOrOdtView documentId={document.id} format={format} zoom={zoom} title={document.title} />;
    case "image":
      return <ImageView documentId={document.id} zoom={zoom} title={document.title} />;
    case "txt":
    case "json":
    default:
      return <TextPage text={document.text} zoom={zoom} />;
  }
}

export default StudyDocumentView;
