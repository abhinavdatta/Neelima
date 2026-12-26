// Screenshot editor: annotation tools, crop/resize, clipboard copy, PNG/JPG
// export and attachment to Study AI. Annotations stay editable (undo/redo,
// eraser, crop) until the user attaches the image or closes the editor.

import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import type { IconName } from "../components/Icon";
import { cmd } from "../tauri";
import { annotationBounds, drawAnnotation } from "./annotations";
import { canvasToDataUrl, copyCanvasToClipboard, cropCanvas, flattenAnnotations } from "./compose";
import {
  clampRect,
  drawSelectionBox,
  hitHandle,
  imagePoint,
  moveRect,
  pointInRect,
  rectFromPoints,
  rectsIntersect,
  resizeRect,
} from "./geometry";
import type { Handle } from "./geometry";
import { screenshotMeta } from "./meta";
import type { Annotation, EditableShot, Point, Rect, ScreenshotDraft, Tool } from "./types";

interface EditItem extends EditableShot {
  annotations: Annotation[];
  past: Annotation[][];
  future: Annotation[][];
}

interface ShotEditorProps {
  shots: EditableShot[];
  onBack: () => void;
  onClose: () => void;
  onAttach: (drafts: ScreenshotDraft[]) => void;
}

type Gesture =
  | { kind: "draw"; pointerId: number }
  | { kind: "erase"; pointerId: number; snapshot: Annotation[]; changed: boolean }
  | { kind: "crop-new"; pointerId: number; anchor: Point }
  | { kind: "crop-move"; pointerId: number; anchor: Point; start: Rect }
  | { kind: "crop-resize"; pointerId: number; handle: Handle; start: Rect };

const COLORS = ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa", "#111111", "#ffffff"];
const WIDTHS = [2, 4, 8, 12];

const TOOLS: { id: Tool; label: string; icon: IconName }[] = [
  { id: "pen", label: "Pen", icon: "pen" },
  { id: "highlighter", label: "Highlighter", icon: "highlighter" },
  { id: "arrow", label: "Arrow", icon: "arrow" },
  { id: "rect", label: "Rectangle", icon: "rectangle" },
  { id: "circle", label: "Circle", icon: "circle" },
  { id: "text", label: "Text", icon: "text" },
  { id: "pixelate", label: "Pixelate", icon: "grid" },
  { id: "eraser", label: "Eraser", icon: "eraser" },
  { id: "crop", label: "Crop and resize", icon: "scissors" },
];

function shiftPoint(point: Point, dx: number, dy: number): Point {
  return { x: point.x + dx, y: point.y + dy };
}

function shiftAnnotation(annotation: Annotation, dx: number, dy: number): Annotation {
  if (annotation.kind === "stroke") {
    return { ...annotation, points: annotation.points.map((point) => shiftPoint(point, dx, dy)) };
  }
  if (annotation.kind === "shape") {
    return { ...annotation, from: shiftPoint(annotation.from, dx, dy), to: shiftPoint(annotation.to, dx, dy) };
  }
  return { ...annotation, at: shiftPoint(annotation.at, dx, dy) };
}

export function ShotEditor({ shots, onBack, onClose, onAttach }: ShotEditorProps) {
  const [items, setItems] = useState<EditItem[]>(() =>
    shots.map((shot) => ({ ...shot, annotations: [], past: [], future: [] })),
  );
  const [index, setIndex] = useState(0);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [lineWidth, setLineWidth] = useState(4);
  const [format, setFormat] = useState<"image/png" | "image/jpeg">("image/png");
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [cropBox, setCropBox] = useState<Rect | null>(null);
  const [textDraft, setTextDraft] = useState<{ at: Point; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const draftRef = useRef<Annotation | null>(null);
  const textClosedRef = useRef(false);
  const item = items[index] ?? items[0];

  const writeDraft = (value: Annotation | null) => {
    draftRef.current = value;
    setDraft(value);
  };

  // Redraw the editor canvas: base image, committed annotations, live draft
  // and (in crop mode) the crop selection box.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !item) return;
    if (canvas.width !== item.width) canvas.width = item.width;
    if (canvas.height !== item.height) canvas.height = item.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, item.width, item.height);
    ctx.drawImage(item.base, 0, 0, item.width, item.height);
    for (const annotation of item.annotations) drawAnnotation(ctx, canvas, annotation);
    if (draft) drawAnnotation(ctx, canvas, draft);
    if (tool === "crop" && cropBox) drawSelectionBox(ctx, canvas, cropBox, { shade: true, handles: true });
  }, [item, draft, tool, cropBox]);

  // Keyboard: Esc closes (or cancels the text/crop tool), Ctrl+Z / Ctrl+Shift+Z
  // undo and redo for the active screenshot.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const current = items[index];
      if (!current) return;
      if (event.key === "Escape") {
        if (textDraft) {
          setTextDraft(null);
          return;
        }
        if (tool === "crop") {
          setTool("pen");
          setCropBox(null);
          return;
        }
        onClose();
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        const redo = event.shiftKey;
        setItems((list) =>
          list.map((entry) => {
            if (entry.id !== current.id) return entry;
            if (redo) {
              if (entry.future.length === 0) return entry;
              const [next, ...rest] = entry.future;
              return { ...entry, annotations: next, future: rest, past: [...entry.past, entry.annotations] };
            }
            if (entry.past.length === 0) return entry;
            const previous = entry.past[entry.past.length - 1];
            return {
              ...entry,
              annotations: previous,
              past: entry.past.slice(0, -1),
              future: [entry.annotations, ...entry.future],
            };
          }),
        );
      } else if (key === "y") {
        event.preventDefault();
        setItems((list) =>
          list.map((entry) => {
            if (entry.id !== current.id || entry.future.length === 0) return entry;
            const [next, ...rest] = entry.future;
            return { ...entry, annotations: next, future: rest, past: [...entry.past, entry.annotations] };
          }),
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, index, tool, textDraft, onClose]);

  // Mirror of `items` so the unmount cleanup below can release every buffer
  // the editor allocated, not just the ones from its first render.
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // On close, release the big per-item surfaces. Each EditItem carries its own
  // full-resolution base canvas (up to MAX_CAPTURE_DIMENSION² RGBA ≈ 16 MiB at
  // the 2048 cap, more if a document page is taller); zeroing the dimensions
  // lets the compositor drop the bitmaps immediately instead of holding every
  // capture alive until GC decides to run. Editor-local state only — nothing
  // else references these canvases after unmount.
  useEffect(() => {
    return () => {
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      for (const entry of itemsRef.current) {
        entry.base.width = 0;
        entry.base.height = 0;
      }
    };
  }, []);

  if (!item) return null;

  const updateItem = (id: string, change: (current: EditItem) => EditItem) => {
    setItems((list) => list.map((entry) => (entry.id === id ? change(entry) : entry)));
  };

  const selectItem = (nextIndex: number) => {
    setIndex(nextIndex);
    writeDraft(null);
    setTextDraft(null);
    setTool("pen");
    setCropBox(null);
    setStatus("");
  };

  const selectTool = (next: Tool) => {
    setTool(next);
    writeDraft(null);
    setTextDraft(null);
    if (next === "crop") setCropBox({ x: 0, y: 0, w: item.width, h: item.height });
    else setCropBox(null);
  };

  const commitAnnotation = (annotation: Annotation) => {
    updateItem(item.id, (current) => ({
      ...current,
      annotations: [...current.annotations, annotation],
      past: [...current.past, current.annotations],
      future: [],
    }));
  };

  const undoCurrent = () => {
    updateItem(item.id, (current) => {
      if (current.past.length === 0) return current;
      const previous = current.past[current.past.length - 1];
      return {
        ...current,
        annotations: previous,
        past: current.past.slice(0, -1),
        future: [current.annotations, ...current.future],
      };
    });
    writeDraft(null);
  };

  const redoCurrent = () => {
    updateItem(item.id, (current) => {
      if (current.future.length === 0) return current;
      const [next, ...rest] = current.future;
      return {
        ...current,
        annotations: next,
        future: rest,
        past: [...current.past, current.annotations],
      };
    });
    writeDraft(null);
  };

  const clearAnnotations = () => {
    updateItem(item.id, (current) =>
      current.annotations.length === 0
        ? current
        : { ...current, past: [...current.past, current.annotations], future: [], annotations: [] },
    );
    writeDraft(null);
  };

  const closeTextInput = (commit: boolean) => {
    if (!textDraft || textClosedRef.current) return;
    textClosedRef.current = true;
    const { at, value } = textDraft;
    setTextDraft(null);
    if (commit && value.trim()) {
      commitAnnotation({ kind: "text", at, text: value.trim(), color, size: Math.max(16, lineWidth * 4) });
    }
    queueMicrotask(() => {
      textClosedRef.current = false;
    });
  };

  const eraseAt = (point: Point) => {
    const radius = Math.max(10, lineWidth * 2.5);
    setItems((list) =>
      list.map((entry) => {
        if (entry.id !== item.id) return entry;
        const kept = entry.annotations.filter(
          (annotation) => !pointInRect(point, annotationBounds(annotation), radius),
        );
        if (kept.length === entry.annotations.length) return entry;
        const gesture = gestureRef.current;
        if (gesture && gesture.kind === "erase") gesture.changed = true;
        return { ...entry, annotations: kept };
      }),
    );
  };

  const onPointerDown = (event: any) => {
    if (busy) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    event.preventDefault();
    const point = imagePoint(canvas, event.clientX, event.clientY);
    canvas.setPointerCapture?.(event.pointerId);

    if (tool === "crop") {
      const box = cropBox ?? { x: 0, y: 0, w: item.width, h: item.height };
      const tolerance = Math.max(10, Math.min(item.width, item.height) * 0.02);
      const handle = hitHandle(box, point, tolerance);
      if (handle) {
        gestureRef.current = { kind: "crop-resize", pointerId: event.pointerId, handle, start: box };
      } else if (pointInRect(point, box)) {
        gestureRef.current = { kind: "crop-move", pointerId: event.pointerId, anchor: point, start: box };
      } else {
        gestureRef.current = { kind: "crop-new", pointerId: event.pointerId, anchor: point };
        setCropBox({ x: point.x, y: point.y, w: 0, h: 0 });
      }
      return;
    }

    if (tool === "text") {
      setTextDraft({ at: point, value: "" });
      setTimeout(() => textInputRef.current?.focus(), 0);
      return;
    }

    if (tool === "eraser") {
      gestureRef.current = { kind: "erase", pointerId: event.pointerId, snapshot: item.annotations, changed: false };
      eraseAt(point);
      return;
    }

    const annotation: Annotation =
      tool === "pen" || tool === "highlighter"
        ? { kind: "stroke", tool, points: [point], color, width: lineWidth }
        : { kind: "shape", tool, from: point, to: point, color, width: lineWidth };
    gestureRef.current = { kind: "draw", pointerId: event.pointerId };
    writeDraft(annotation);
  };

  const onPointerMove = (event: any) => {
    const canvas = canvasRef.current;
    const gesture = gestureRef.current;
    if (!canvas || !gesture || gesture.pointerId !== event.pointerId) return;
    const point = imagePoint(canvas, event.clientX, event.clientY);
    if (gesture.kind === "draw") {
      const current = draftRef.current;
      if (!current) return;
      if (current.kind === "stroke") {
        const last = current.points[current.points.length - 1];
        if (last && Math.abs(last.x - point.x) < 0.5 && Math.abs(last.y - point.y) < 0.5) return;
        writeDraft({ ...current, points: [...current.points, point] });
      } else if (current.kind === "shape") {
        writeDraft({ ...current, to: point });
      }
    } else if (gesture.kind === "erase") {
      eraseAt(point);
    } else if (gesture.kind === "crop-new") {
      setCropBox(clampRect(rectFromPoints(gesture.anchor, point), item.width, item.height));
    } else if (gesture.kind === "crop-move") {
      setCropBox(
        moveRect(gesture.start, point.x - gesture.anchor.x, point.y - gesture.anchor.y, item.width, item.height),
      );
    } else if (gesture.kind === "crop-resize") {
      setCropBox(resizeRect(gesture.start, gesture.handle, point, 12, item.width, item.height));
    }
  };

  const onPointerUp = (event: any) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    if (gesture.kind === "draw") {
      const annotation = draftRef.current;
      writeDraft(null);
      if (!annotation) return;
      if (annotation.kind === "shape") {
        const width = Math.abs(annotation.to.x - annotation.from.x);
        const height = Math.abs(annotation.to.y - annotation.from.y);
        if (width < 2 && height < 2) return;
      }
      commitAnnotation(annotation);
    } else if (gesture.kind === "erase") {
      if (gesture.changed) {
        updateItem(item.id, (current) => ({
          ...current,
          past: [...current.past, gesture.snapshot],
          future: [],
        }));
      }
    } else if (gesture.kind === "crop-new") {
      setCropBox((current) =>
        current && current.w >= 12 && current.h >= 12 ? current : { x: 0, y: 0, w: item.width, h: item.height },
      );
    }
  };

  const applyCrop = () => {
    if (!cropBox) return;
    const rect = clampRect(
      { x: Math.round(cropBox.x), y: Math.round(cropBox.y), w: Math.round(cropBox.w), h: Math.round(cropBox.h) },
      item.width,
      item.height,
    );
    if (rect.w < 8 || rect.h < 8) {
      setStatus("Choose a larger crop area.");
      return;
    }
    const cropped = cropCanvas(item.base, rect);
    const bounds: Rect = { x: 0, y: 0, w: rect.w, h: rect.h };
    const shifted = item.annotations
      .map((annotation) => shiftAnnotation(annotation, -rect.x, -rect.y))
      .filter((annotation) => rectsIntersect(annotationBounds(annotation), bounds));
    updateItem(item.id, (current) => ({
      ...current,
      base: cropped,
      width: rect.w,
      height: rect.h,
      origin: { x: current.origin.x + rect.x, y: current.origin.y + rect.y },
      annotations: shifted,
      past: [],
      future: [],
    }));
    setTool("pen");
    setCropBox(null);
    writeDraft(null);
    setStatus(`Cropped to ${rect.w} × ${rect.h} px.`);
  };

  const flatCanvas = (entry: EditItem) => flattenAnnotations(entry.base, entry.width, entry.height, entry.annotations);

  const copy = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await copyCanvasToClipboard(flatCanvas(item));
      setStatus("Copied the screenshot to the clipboard.");
    } catch (error) {
      setStatus(`Copy failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const dataUrl = canvasToDataUrl(flatCanvas(item), format);
      const result = await cmd.screenshotSave(dataUrl);
      if (!result.ok) throw new Error("the save was rejected");
      setStatus(`Saved: ${result.path}`);
    } catch (error) {
      setStatus(`Save failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const attach = () => {
    if (busy) return;
    try {
      const drafts: ScreenshotDraft[] = items.map((entry) => ({
        id: entry.id,
        dataUrl: flatCanvas(entry).toDataURL("image/png"),
        meta: screenshotMeta(entry, entry.annotations),
      }));
      onAttach(drafts);
    } catch (error) {
      setStatus(`Attach failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <div class="shot-dialog" role="dialog" aria-modal="true" aria-label="Screenshot editor">
      <header class="shot-head">
        <div class="shot-head-main">
          <b class="shot-title">Screenshot</b>
          <span class="shot-sub" title={item.documentTitle}>
            {item.documentTitle} · {item.format && item.format !== "pdf" ? `${item.format.toUpperCase()} · ` : ""}page {item.page} of {item.pageCount}
          </span>
        </div>
        <button type="button" class="shot-icon-btn" aria-label="Close screenshot editor" title="Close" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>

      {items.length > 1 ? (
        <div class="shot-items" role="tablist" aria-label="Captured screenshots">
          {items.map((entry, entryIndex) => (
            <button
              type="button"
              role="tab"
              aria-selected={entryIndex === index}
              class={`shot-item-tab${entryIndex === index ? " active" : ""}`}
              key={entry.id}
              onClick={() => selectItem(entryIndex)}
            >
              {entry.capture === "regions"
                ? `Region ${entryIndex + 1}`
                : entry.capture === "region"
                  ? `Region · page ${entry.page}`
                  : `Page ${entry.page}`}
            </button>
          ))}
        </div>
      ) : null}

      <div class="shot-toolbar" role="toolbar" aria-label="Annotation tools">
        <div class="shot-group" role="group" aria-label="Tools">
          {TOOLS.map((entry) => (
            <button
              type="button"
              key={entry.id}
              class={`shot-tool${tool === entry.id ? " active" : ""}`}
              aria-label={entry.label}
              aria-pressed={tool === entry.id}
              title={entry.label}
              onClick={() => selectTool(entry.id)}
            >
              <Icon name={entry.icon} size={15} />
            </button>
          ))}
        </div>
        <div class="shot-group" role="group" aria-label="Color">
          {COLORS.map((swatch) => (
            <button
              type="button"
              key={swatch}
              class={`shot-swatch${color === swatch ? " active" : ""}`}
              style={{ background: swatch }}
              aria-label={`Color ${swatch}`}
              title={swatch}
              onClick={() => setColor(swatch)}
            />
          ))}
        </div>
        <div class="shot-group" role="group" aria-label="Thickness">
          {WIDTHS.map((value) => (
            <button
              type="button"
              key={value}
              class={`shot-width${lineWidth === value ? " active" : ""}`}
              aria-label={`${value} px`}
              aria-pressed={lineWidth === value}
              title={`${value} px`}
              onClick={() => setLineWidth(value)}
            >
              <span style={{ height: Math.max(2, Math.min(6, value / 2)) }} />
            </button>
          ))}
        </div>
        <div class="shot-group" role="group" aria-label="History">
          <button
            type="button"
            class="shot-tool"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={item.past.length === 0}
            onClick={undoCurrent}
          >
            <Icon name="undo" size={15} />
          </button>
          <button
            type="button"
            class="shot-tool"
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            disabled={item.future.length === 0}
            onClick={redoCurrent}
          >
            <Icon name="redo" size={15} />
          </button>
          <button
            type="button"
            class="shot-tool"
            aria-label="Clear annotations"
            title="Clear annotations"
            disabled={item.annotations.length === 0}
            onClick={clearAnnotations}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      </div>

      {tool === "crop" ? (
        <div class="shot-cropbar" role="group" aria-label="Crop and resize">
          <span class="shot-crop-size">
            {cropBox ? `${Math.round(cropBox.w)} × ${Math.round(cropBox.h)} px` : "Drag on the image to select an area."}
          </span>
          <button
            type="button"
            class="shot-action primary"
            disabled={!cropBox || cropBox.w < 8 || cropBox.h < 8}
            onClick={applyCrop}
          >
            Apply crop
          </button>
          <button type="button" class="shot-action" onClick={() => selectTool("pen")}>
            Cancel
          </button>
        </div>
      ) : null}

      <div class="shot-body">
        <div class="shot-stage">
          <canvas
            ref={canvasRef}
            class="shot-canvas"
            aria-label="Screenshot editor canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
          {textDraft ? (
            <input
              ref={textInputRef}
              class="shot-text-input"
              style={{
                left: `${(textDraft.at.x / item.width) * 100}%`,
                top: `${(textDraft.at.y / item.height) * 100}%`,
                color,
              }}
              aria-label="Annotation text"
              placeholder="Type text, Enter to add"
              value={textDraft.value}
              onInput={(event: any) =>
                setTextDraft((current) => (current ? { ...current, value: event.currentTarget.value } : current))
              }
              onKeyDown={(event: any) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  closeTextInput(true);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  closeTextInput(false);
                }
              }}
              onBlur={() => closeTextInput(true)}
            />
          ) : null}
        </div>
        <p class="shot-hint">
          {tool === "text"
            ? "Click on the image, type the text and press Enter."
            : tool === "crop"
              ? "Drag to draw a crop area, resize it with the handles, then apply."
              : tool === "eraser"
                ? "Drag over annotations to remove them."
                : "Draw on the screenshot. Annotations stay editable until you attach or close."}
        </p>
      </div>

      <footer class="shot-footer">
        <span class="shot-status" role="status">{status}</span>
        <div class="shot-actions">
          <button type="button" class="shot-action" onClick={onBack} disabled={busy}>
            Back to capture
          </button>
          <button type="button" class="shot-action" disabled={busy} onClick={() => void copy()}>
            <Icon name="copy" size={13} /> Copy
          </button>
          <select
            class="shot-format"
            aria-label="Image format"
            value={format}
            onChange={(event: any) => setFormat(event.currentTarget.value)}
          >
            <option value="image/png">PNG</option>
            <option value="image/jpeg">JPG</option>
          </select>
          <button type="button" class="shot-action" disabled={busy} onClick={() => void save()}>
            <Icon name="save" size={13} /> Save
          </button>
          <button type="button" class="shot-action primary" disabled={busy} onClick={attach}>
            <Icon name="spark" size={13} /> Attach to Study AI
          </button>
        </div>
      </footer>
    </div>
  );
}
