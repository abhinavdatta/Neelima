// Image processing, export and clipboard helpers for the screenshot engine.

import { drawAnnotation } from "./annotations";
import type { Annotation, Rect } from "./types";

/** Flatten the captured image and its annotations into one canvas. */
export function flattenAnnotations(
  base: CanvasImageSource,
  width: number,
  height: number,
  annotations: Annotation[],
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The screenshot could not be drawn in this window.");
  ctx.drawImage(base, 0, 0, canvas.width, canvas.height);
  for (const annotation of annotations) drawAnnotation(ctx, canvas, annotation);
  return canvas;
}

/** Crop a canvas to a rectangle in its own pixel coordinates. */
export function cropCanvas(source: HTMLCanvasElement, rect: Rect): HTMLCanvasElement {
  const x = Math.max(0, Math.round(rect.x));
  const y = Math.max(0, Math.round(rect.y));
  const w = Math.max(1, Math.min(source.width - x, Math.round(rect.w)));
  const h = Math.max(1, Math.min(source.height - y, Math.round(rect.h)));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The screenshot could not be cropped in this window.");
  ctx.drawImage(source, x, y, w, h, 0, 0, w, h);
  return canvas;
}

export function canvasToDataUrl(canvas: HTMLCanvasElement, format: "image/png" | "image/jpeg"): string {
  return format === "image/jpeg" ? canvas.toDataURL("image/jpeg", 0.92) : canvas.toDataURL("image/png");
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The screenshot could not be encoded as PNG."));
    }, "image/png");
  });
}

/** Copy the annotated screenshot to the system clipboard as a PNG image. */
export async function copyCanvasToClipboard(canvas: HTMLCanvasElement): Promise<void> {
  const clipboard = navigator.clipboard;
  const ClipboardItemCtor = (globalThis as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
  if (!clipboard || typeof clipboard.write !== "function" || !ClipboardItemCtor) {
    throw new Error("The clipboard is not available in this window.");
  }
  const blob = await canvasToPngBlob(canvas);
  await clipboard.write([new ClipboardItemCtor({ "image/png": blob })]);
}
