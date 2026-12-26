// Unified screenshot capture and annotation engine for Neelima Study Mode.
//
// This modal owns the capture step (full PDF page, region, multiple pages,
// multiple regions) and hands the captured images to ShotEditor for
// annotations, crop/resize, clipboard copy, PNG/JPG export and AI attachment.
// The Rust side (`ui_screenshot_save`) only writes the final image to disk;
// PDF rendering uses pdfjs (the same renderer and stored bytes PdfReader uses).

import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./Icon";
import type { IconName } from "./Icon";
import { openPdf } from "../screenshot/capture";
import type { PdfSource } from "../screenshot/capture";
import { cropCanvas } from "../screenshot/compose";
import { elementToCanvas } from "../screenshot/domCapture";
import { formatLabel, type StudyDocFormat } from "../study/studyFormats";
import {
  clampRect,
  drawSelectionBox,
  hitHandle,
  imagePoint,
  moveRect,
  pointInRect,
  rectFromPoints,
  resizeRect,
} from "../screenshot/geometry";
import type { Handle } from "../screenshot/geometry";
import { ShotEditor } from "../screenshot/ShotEditor";
import type { CaptureMode, EditableShot, Point, Rect, ScreenshotDraft } from "../screenshot/types";

export interface ScreenshotCaptureProps {
  open: boolean;
  documentId: string;
  documentTitle: string;
  page: number;
  pageCount: number;
  zoom: number;
  /** Stored document format. PDF uses pdf.js; every other format captures the
   *  rendered document view. */
  format?: StudyDocFormat;
  /** Returns the visible document element for non-PDF capture. */
  captureTarget?: () => HTMLElement | null;
  onClose: () => void;
  onAttach: (drafts: ScreenshotDraft[]) => void;
}

const MODES: { id: CaptureMode; label: string; icon: IconName }[] = [
  { id: "page", label: "Full page", icon: "file" },
  { id: "region", label: "Region", icon: "scissors" },
  { id: "pages", label: "Multiple pages", icon: "layers" },
  { id: "regions", label: "Multiple regions", icon: "grid" },
];

interface PreviewImage {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export function ScreenshotCapture({
  open,
  documentId,
  documentTitle,
  page: initialPage,
  pageCount: initialPages,
  zoom,
  format = "pdf",
  captureTarget,
  onClose,
  onAttach,
}: ScreenshotCaptureProps) {
  const isPdf = format === "pdf";
  const captureTargetRef = useRef(captureTarget);
  captureTargetRef.current = captureTarget;
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [totalPages, setTotalPages] = useState(Math.max(1, initialPages));
  const [mode, setMode] = useState<CaptureMode>("page");
  const [preview, setPreview] = useState<PreviewImage | null>(null);
  const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage));
  const [selectedPages, setSelectedPages] = useState<number[]>([Math.max(1, initialPage)]);
  const [selection, setSelection] = useState<Rect | null>(null);
  const [regions, setRegions] = useState<Rect[]>([]);
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState("");
  const [editorShots, setEditorShots] = useState<EditableShot[] | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const sourceRef = useRef<PdfSource | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gestureRef = useRef<{
    pointerId: number;
    kind: "new" | "move" | "resize";
    anchor: Point;
    start: Rect;
    handle: Handle | null;
  } | null>(null);

  // Load the PDF page or snapshot the rendered document when the modal opens.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStatus("loading");
    setError("");
    setEditorShots(null);
    setPreview(null);
    setSelection(null);
    setRegions([]);
    setMode("page");
    setWorking(false);
    setProgress("");
    const startPage = Math.max(1, Math.round(initialPage));
    const startPages = Math.max(1, Math.round(initialPages) || 1);
    setCurrentPage(isPdf ? startPage : Math.min(startPage, startPages));
    setTotalPages(startPages);
    setSelectedPages([Math.min(startPage, startPages)]);
    void (async () => {
      try {
        if (isPdf) {
          const source = await openPdf(documentId, zoom);
          if (cancelled) {
            source.destroy();
            return;
          }
          sourceRef.current = source;
          setTotalPages(source.pageCount);
          const start = Math.min(Math.max(1, startPage), source.pageCount);
          const canvas = await source.renderPage(start);
          if (cancelled) return;
          setCurrentPage(start);
          setSelectedPages([start]);
          setPreview({ canvas, width: canvas.width, height: canvas.height });
          setStatus("ready");
        } else {
          const target = captureTargetRef.current?.();
          if (!target) throw new Error("The document is not visible in the reader, so it cannot be captured. Open the document and try again.");
          const canvas = await elementToCanvas(target);
          if (cancelled) return;
          setCurrentPage(Math.min(startPage, startPages));
          setPreview({ canvas, width: canvas.width, height: canvas.height });
          setStatus("ready");
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
      try {
        sourceRef.current?.destroy();
      } catch {
        // The PDF document is already gone.
      }
      sourceRef.current = null;
    };
  }, [open, documentId, initialPage, initialPages, zoom, isPdf]);

  // Draw the page preview plus the region selection overlay.
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !preview) return;
    if (canvas.width !== preview.width) canvas.width = preview.width;
    if (canvas.height !== preview.height) canvas.height = preview.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, preview.width, preview.height);
    ctx.drawImage(preview.canvas, 0, 0);
    if (mode === "regions") {
      regions.forEach((region, regionIndex) => {
        drawSelectionBox(ctx, canvas, region, { shade: false, handles: false, label: `Region ${regionIndex + 1}` });
      });
    }
    if ((mode === "region" || mode === "regions") && selection) {
      drawSelectionBox(ctx, canvas, selection, { shade: true, handles: true });
    }
  }, [preview, selection, regions, mode]);

  if (!open) return null;

  const chooseMode = (next: CaptureMode) => {
    setMode(next);
    setSelection(null);
  };

  const makeShot = (
    canvas: HTMLCanvasElement,
    pageNumber: number,
    origin: Point,
    source: { width: number; height: number },
    capture: CaptureMode,
  ): EditableShot => ({
    id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    documentId,
    documentTitle,
    format,
    page: pageNumber,
    pageCount: totalPages,
    zoom,
    capture,
    base: canvas,
    width: canvas.width,
    height: canvas.height,
    origin,
    sourceWidth: source.width,
    sourceHeight: source.height,
  });

  const captureFullPage = () => {
    if (!preview) return;
    setEditorShots([
      makeShot(preview.canvas, currentPage, { x: 0, y: 0 }, { width: preview.width, height: preview.height }, "page"),
    ]);
    setEditorKey((value) => value + 1);
  };

  const captureRegionShot = () => {
    if (!preview || !selection || selection.w < 8 || selection.h < 8) return;
    const rect = clampRect(
      { x: Math.round(selection.x), y: Math.round(selection.y), w: Math.round(selection.w), h: Math.round(selection.h) },
      preview.width,
      preview.height,
    );
    const cropped = cropCanvas(preview.canvas, rect);
    setEditorShots([
      makeShot(cropped, currentPage, { x: rect.x, y: rect.y }, { width: preview.width, height: preview.height }, "region"),
    ]);
    setEditorKey((value) => value + 1);
  };

  const addRegion = () => {
    if (!preview || !selection || selection.w < 8 || selection.h < 8) return;
    setRegions((current) => [...current, selection]);
    setSelection(null);
  };

  const captureRegionShots = () => {
    if (!preview || regions.length === 0) return;
    const shots = regions.map((region) => {
      const rect = clampRect(
        { x: Math.round(region.x), y: Math.round(region.y), w: Math.round(region.w), h: Math.round(region.h) },
        preview.width,
        preview.height,
      );
      return makeShot(
        cropCanvas(preview.canvas, rect),
        currentPage,
        { x: rect.x, y: rect.y },
        { width: preview.width, height: preview.height },
        "regions",
      );
    });
    setEditorShots(shots);
    setEditorKey((value) => value + 1);
  };

  const captureSelectedPages = async () => {
    const source = sourceRef.current;
    if (!isPdf || !source || selectedPages.length === 0 || working) return;
    const pages = [...selectedPages].sort((a, b) => a - b);
    setWorking(true);
    try {
      const shots: EditableShot[] = [];
      for (let i = 0; i < pages.length; i += 1) {
        setProgress(`Rendering page ${pages[i]} (${i + 1} of ${pages.length})…`);
        const canvas = await source.renderPage(pages[i]);
        shots.push(
          makeShot(canvas, pages[i], { x: 0, y: 0 }, { width: canvas.width, height: canvas.height }, "pages"),
        );
      }
      setEditorShots(shots);
      setEditorKey((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("error");
    } finally {
      setWorking(false);
      setProgress("");
    }
  };

  const togglePage = (pageNumber: number) => {
    setSelectedPages((current) =>
      current.includes(pageNumber) ? current.filter((item) => item !== pageNumber) : [...current, pageNumber],
    );
  };

  const onPreviewPointerDown = (event: any) => {
    if (!preview || (mode !== "region" && mode !== "regions") || working) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    event.preventDefault();
    canvas.setPointerCapture?.(event.pointerId);
    const point = imagePoint(canvas, event.clientX, event.clientY);
    const tolerance = Math.max(10, Math.min(preview.width, preview.height) * 0.015);
    if (selection) {
      const handle = hitHandle(selection, point, tolerance);
      if (handle) {
        gestureRef.current = { pointerId: event.pointerId, kind: "resize", anchor: point, start: selection, handle };
        return;
      }
      if (pointInRect(point, selection)) {
        gestureRef.current = { pointerId: event.pointerId, kind: "move", anchor: point, start: selection, handle: null };
        return;
      }
    }
    gestureRef.current = {
      pointerId: event.pointerId,
      kind: "new",
      anchor: point,
      start: { x: point.x, y: point.y, w: 0, h: 0 },
      handle: null,
    };
    setSelection({ x: point.x, y: point.y, w: 0, h: 0 });
  };

  const onPreviewPointerMove = (event: any) => {
    if (!preview || !previewCanvasRef.current) return;
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const point = imagePoint(previewCanvasRef.current, event.clientX, event.clientY);
    if (gesture.kind === "new") {
      setSelection(clampRect(rectFromPoints(gesture.anchor, point), preview.width, preview.height));
    } else if (gesture.kind === "move") {
      setSelection(
        moveRect(gesture.start, point.x - gesture.anchor.x, point.y - gesture.anchor.y, preview.width, preview.height),
      );
    } else if (gesture.kind === "resize" && gesture.handle) {
      setSelection(resizeRect(gesture.start, gesture.handle, point, 12, preview.width, preview.height));
    }
  };

  const onPreviewPointerUp = (event: any) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    if (gesture.kind === "new") {
      setSelection((current) => (current && current.w >= 8 && current.h >= 8 ? current : null));
    }
  };

  if (editorShots) {
    return (
      <div class="shot-modal">
        <ShotEditor
          key={editorKey}
          shots={editorShots}
          onBack={() => setEditorShots(null)}
          onClose={onClose}
          onAttach={onAttach}
        />
      </div>
    );
  }

  return (
    <div class="shot-modal">
      <div class="shot-dialog" role="dialog" aria-modal="true" aria-label="Capture screenshot">
        <header class="shot-head">
          <div class="shot-head-main">
            <b class="shot-title">Capture screenshot</b>
            <span class="shot-sub" title={documentTitle}>
              {documentTitle} · {isPdf ? `page ${currentPage} of ${totalPages}` : `${formatLabel(format)}${totalPages > 1 ? ` · page ${currentPage} of ${totalPages}` : ""}`}
            </span>
          </div>
          <button type="button" class="shot-icon-btn" aria-label="Close screenshot capture" title="Close" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </header>

        <div class="shot-tabs" role="tablist" aria-label="Capture mode">
          {MODES.filter((entry) => isPdf || entry.id !== "pages").map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={mode === entry.id}
              class={`shot-tab${mode === entry.id ? " active" : ""}`}
              disabled={working}
              onClick={() => chooseMode(entry.id)}
            >
              <Icon name={entry.icon} size={13} />
              <span>{entry.label}</span>
            </button>
          ))}
        </div>

        <div class="shot-body">
          {status === "loading" ? (
            <p class="shot-hint" role="status">
              Rendering page {currentPage}…
            </p>
          ) : null}
          {status === "error" ? (
            <div class="shot-error" role="alert">
              <b>The screenshot capture could not start.</b>
              <p>{error}</p>
              <button type="button" class="shot-action" onClick={onClose}>
                Close
              </button>
            </div>
          ) : null}
          {status === "ready" && mode !== "pages" && preview ? (
            <>
              <div class="shot-stage">
                <canvas
                  ref={previewCanvasRef}
                  class="shot-canvas"
                  style={{ cursor: mode === "page" ? "default" : "crosshair" }}
                  aria-label={isPdf ? `PDF page ${currentPage} preview` : "Document preview"}
                  onPointerDown={onPreviewPointerDown}
                  onPointerMove={onPreviewPointerMove}
                  onPointerUp={onPreviewPointerUp}
                  onPointerCancel={onPreviewPointerUp}
                />
              </div>
              {mode === "page" ? (
                <p class="shot-hint">
                  {isPdf
                    ? "Capture the full page at the rendered resolution. Zoom and display scale are included."
                    : "Capture the visible document view. Crop, annotations, copy, save and Study AI attach work the same way as for PDFs."}
                </p>
              ) : null}
              {mode === "region" ? (
                <p class="shot-hint">Drag on the page to select an area. Drag the handles to resize it.</p>
              ) : null}
              {mode === "regions" ? (
                <>
                  <p class="shot-hint">Drag a region, then choose “Add region”. Repeat for every area you want.</p>
                  {regions.length > 0 ? (
                    <div class="shot-region-list" role="list" aria-label="Selected regions">
                      {regions.map((region, regionIndex) => (
                        <span
                          class="shot-region-chip"
                          role="listitem"
                          key={`${region.x}-${region.y}-${regionIndex}`}
                        >
                          Region {regionIndex + 1} · {Math.round(region.w)}×{Math.round(region.h)}
                          <button
                            type="button"
                            aria-label={`Remove region ${regionIndex + 1}`}
                            title="Remove region"
                            onClick={() => setRegions((current) => current.filter((_, i) => i !== regionIndex))}
                          >
                            <Icon name="close" size={10} />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
          {status === "ready" && mode === "pages" ? (
            <>
              <p class="shot-hint">Pick the pages to capture. Each page becomes its own screenshot.</p>
              <div class="shot-pages" role="group" aria-label="Pages to capture">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNumber) => (
                  <button
                    key={pageNumber}
                    type="button"
                    class={`shot-page-btn${selectedPages.includes(pageNumber) ? " active" : ""}`}
                    aria-pressed={selectedPages.includes(pageNumber)}
                    onClick={() => togglePage(pageNumber)}
                  >
                    {pageNumber}
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </div>

        <footer class="shot-footer">
          <span class="shot-status" role="status">
            {working ? progress : ""}
          </span>
          <div class="shot-actions">
            <button type="button" class="shot-action" onClick={onClose} disabled={working}>
              Cancel
            </button>
            {mode === "page" ? (
              <button
                type="button"
                class="shot-action primary"
                onClick={captureFullPage}
                disabled={!preview || working}
              >
                {isPdf ? "Capture page" : "Capture document"}
              </button>
            ) : mode === "region" ? (
              <button
                type="button"
                class="shot-action primary"
                onClick={captureRegionShot}
                disabled={!selection || selection.w < 8 || selection.h < 8 || working}
              >
                Capture region
              </button>
            ) : mode === "pages" ? (
              <button
                type="button"
                class="shot-action primary"
                onClick={() => void captureSelectedPages()}
                disabled={selectedPages.length === 0 || working}
              >
                Capture {selectedPages.length} page{selectedPages.length === 1 ? "" : "s"}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  class="shot-action"
                  onClick={addRegion}
                  disabled={!selection || selection.w < 8 || selection.h < 8 || working}
                >
                  Add region
                </button>
                <button
                  type="button"
                  class="shot-action primary"
                  onClick={captureRegionShots}
                  disabled={regions.length === 0 || working}
                >
                  Capture {regions.length} region{regions.length === 1 ? "" : "s"}
                </button>
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
