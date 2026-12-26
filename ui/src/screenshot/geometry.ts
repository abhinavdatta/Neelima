// Geometry for the screenshot engine: region selection, resize handles, crop
// rectangles and pointer → image coordinate mapping (CSS scaling + DPR).
// Pure functions where possible so the math stays testable.

import type { Point, Rect } from "./types";

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const HANDLE_ORDER: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

export function normalizeRect(rect: Rect): Rect {
  return rectFromPoints({ x: rect.x, y: rect.y }, { x: rect.x + rect.w, y: rect.y + rect.h });
}

export function clampRect(rect: Rect, width: number, height: number): Rect {
  const normalized = normalizeRect(rect);
  const x = clamp(normalized.x, 0, Math.max(0, width));
  const y = clamp(normalized.y, 0, Math.max(0, height));
  return { x, y, w: clamp(normalized.w, 0, width - x), h: clamp(normalized.h, 0, height - y) };
}

export function moveRect(rect: Rect, dx: number, dy: number, width: number, height: number): Rect {
  return {
    x: clamp(rect.x + dx, 0, Math.max(0, width - rect.w)),
    y: clamp(rect.y + dy, 0, Math.max(0, height - rect.h)),
    w: rect.w,
    h: rect.h,
  };
}

export function pointInRect(point: Point, rect: Rect, pad = 0): boolean {
  return (
    point.x >= rect.x - pad &&
    point.x <= rect.x + rect.w + pad &&
    point.y >= rect.y - pad &&
    point.y <= rect.y + rect.h + pad
  );
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function handlePoints(rect: Rect): { handle: Handle; point: Point }[] {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const right = rect.x + rect.w;
  const bottom = rect.y + rect.h;
  const points: Record<Handle, Point> = {
    nw: { x: rect.x, y: rect.y },
    n: { x: cx, y: rect.y },
    ne: { x: right, y: rect.y },
    e: { x: right, y: cy },
    se: { x: right, y: bottom },
    s: { x: cx, y: bottom },
    sw: { x: rect.x, y: bottom },
    w: { x: rect.x, y: cy },
  };
  return HANDLE_ORDER.map((handle) => ({ handle, point: points[handle] }));
}

export function hitHandle(rect: Rect, point: Point, tolerance: number): Handle | null {
  for (const { handle, point: handlePoint } of handlePoints(rect)) {
    if (Math.abs(point.x - handlePoint.x) <= tolerance && Math.abs(point.y - handlePoint.y) <= tolerance) {
      return handle;
    }
  }
  return null;
}

/** Resize a selection rectangle by dragging one of its eight handles. */
export function resizeRect(
  rect: Rect,
  handle: Handle,
  point: Point,
  minSize: number,
  width: number,
  height: number,
): Rect {
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.w;
  let bottom = rect.y + rect.h;
  const px = clamp(point.x, 0, width);
  const py = clamp(point.y, 0, height);
  const min = Math.min(minSize, width, height);
  if (handle.includes("w")) left = clamp(px, 0, Math.max(0, right - min));
  if (handle.includes("e")) right = clamp(px, Math.min(width, left + min), width);
  if (handle.includes("n")) top = clamp(py, 0, Math.max(0, bottom - min));
  if (handle.includes("s")) bottom = clamp(py, Math.min(height, top + min), height);
  return { x: left, y: top, w: Math.max(min, right - left), h: Math.max(min, bottom - top) };
}

/** Map a pointer position to image pixels, accounting for CSS scaling and DPR. */
export function imagePoint(canvas: HTMLCanvasElement, clientX: number, clientY: number): Point {
  const box = canvas.getBoundingClientRect();
  const scaleX = box.width > 0 ? canvas.width / box.width : 1;
  const scaleY = box.height > 0 ? canvas.height / box.height : 1;
  return {
    x: clamp((clientX - box.left) * scaleX, 0, canvas.width),
    y: clamp((clientY - box.top) * scaleY, 0, canvas.height),
  };
}

/** Draw a selection / crop rectangle with dimmed surroundings and resize handles. */
export function drawSelectionBox(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  rect: Rect,
  options: { shade?: boolean; handles?: boolean; label?: string } = {},
): void {
  const { shade = true, handles = true, label } = options;
  const line = Math.max(2, canvas.width / 600);
  ctx.save();
  if (shade) {
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.fillStyle = "rgba(6, 12, 9, 0.5)";
    ctx.fill("evenodd");
  }
  ctx.strokeStyle = "#22c07d";
  ctx.lineWidth = line;
  ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
  if (handles) {
    const size = Math.max(10, canvas.width / 140);
    for (const { point } of handlePoints(rect)) {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#0a8450";
      ctx.lineWidth = Math.max(1.5, line * 0.6);
      ctx.beginPath();
      ctx.rect(point.x - size / 2, point.y - size / 2, size, size);
      ctx.fill();
      ctx.stroke();
    }
  }
  if (label) {
    const fontSize = Math.max(14, canvas.width / 42);
    ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
    const textWidth = ctx.measureText(label).width;
    const pad = 8;
    const boxHeight = fontSize + pad;
    const x = clamp(rect.x, 0, Math.max(0, canvas.width - textWidth - pad * 2));
    const y = rect.y >= boxHeight ? rect.y - boxHeight : rect.y + 2;
    ctx.fillStyle = "rgba(6, 12, 9, 0.78)";
    ctx.fillRect(x, y, textWidth + pad * 2, boxHeight);
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "top";
    ctx.fillText(label, x + pad, y + pad / 2);
  }
  ctx.restore();
}
