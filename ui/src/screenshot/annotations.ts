// Annotation drawing and inspection for the screenshot engine.
//
// Every tool renders from the same Annotation union: pen and highlighter
// strokes, arrow / rectangle / circle shapes, pixelation, and text. The eraser
// is a gesture (it removes annotations it touches) rather than a stored shape.

import type { Annotation, Point, Rect, ShapeAnnotation } from "./types";
import { rectFromPoints } from "./geometry";

function strokePath(ctx: CanvasRenderingContext2D, points: Point[], dotRadius: number): void {
  if (points.length === 0) return;
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, Math.max(1, dotRadius), 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle as string;
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index += 1) ctx.lineTo(points[index].x, points[index].y);
  ctx.stroke();
}

/** Replace a region of the canvas with a blocky copy of itself. */
function pixelate(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, annotation: ShapeAnnotation): void {
  const rect = rectFromPoints(annotation.from, annotation.to);
  const x = Math.max(0, Math.floor(rect.x));
  const y = Math.max(0, Math.floor(rect.y));
  const w = Math.min(canvas.width - x, Math.ceil(rect.w));
  const h = Math.min(canvas.height - y, Math.ceil(rect.h));
  if (w < 2 || h < 2) return;
  const block = Math.max(6, annotation.width * 3);
  const sw = Math.max(1, Math.round(w / block));
  const sh = Math.max(1, Math.round(h / block));
  const temp = document.createElement("canvas");
  temp.width = sw;
  temp.height = sh;
  const tempContext = temp.getContext("2d");
  if (!tempContext) return;
  tempContext.imageSmoothingEnabled = true;
  tempContext.drawImage(canvas, x, y, w, h, 0, 0, sw, sh);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(temp, 0, 0, sw, sh, x, y, w, h);
}

export function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  annotation: Annotation,
): void {
  ctx.save();
  if (annotation.kind === "stroke") {
    const highlighter = annotation.tool === "highlighter";
    ctx.strokeStyle = annotation.color;
    ctx.fillStyle = annotation.color;
    ctx.lineWidth = highlighter ? annotation.width * 3 : annotation.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalAlpha = highlighter ? 0.35 : 1;
    ctx.globalCompositeOperation = highlighter ? "multiply" : "source-over";
    strokePath(ctx, annotation.points, Math.max(1, ctx.lineWidth / 2));
  } else if (annotation.kind === "shape") {
    ctx.strokeStyle = annotation.color;
    ctx.fillStyle = annotation.color;
    ctx.lineWidth = Math.max(1, annotation.width);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (annotation.tool === "pixelate") {
      pixelate(ctx, canvas, annotation);
    } else if (annotation.tool === "arrow") {
      const { from, to } = annotation;
      const head = Math.max(10, annotation.width * 3.5);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      ctx.beginPath();
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(to.x - head * Math.cos(angle - Math.PI / 7), to.y - head * Math.sin(angle - Math.PI / 7));
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(to.x - head * Math.cos(angle + Math.PI / 7), to.y - head * Math.sin(angle + Math.PI / 7));
      ctx.stroke();
    } else {
      const rect = rectFromPoints(annotation.from, annotation.to);
      if (annotation.tool === "rect") {
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      } else if (annotation.tool === "circle") {
        ctx.beginPath();
        ctx.ellipse(
          rect.x + rect.w / 2,
          rect.y + rect.h / 2,
          Math.max(0.5, rect.w / 2),
          Math.max(0.5, rect.h / 2),
          0,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
    }
  } else if (annotation.kind === "text") {
    ctx.fillStyle = annotation.color;
    ctx.font = `600 ${annotation.size}px "Segoe UI", system-ui, sans-serif`;
    ctx.textBaseline = "top";
    const lines = annotation.text.split("\n");
    lines.forEach((line, index) => {
      ctx.fillText(line, annotation.at.x, annotation.at.y + index * annotation.size * 1.25);
    });
  }
  ctx.restore();
}

/** Bounding box in image pixels, used for eraser hit tests and crop filtering. */
export function annotationBounds(annotation: Annotation): Rect {
  if (annotation.kind === "stroke") {
    if (annotation.points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of annotation.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    const thickness = annotation.tool === "highlighter" ? annotation.width * 3 : annotation.width;
    const pad = thickness / 2;
    return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
  }
  if (annotation.kind === "shape") {
    const rect = rectFromPoints(annotation.from, annotation.to);
    const pad = annotation.tool === "pixelate" ? 0 : annotation.width / 2;
    return { x: rect.x - pad, y: rect.y - pad, w: rect.w + pad * 2, h: rect.h + pad * 2 };
  }
  const lines = annotation.text.split("\n");
  const longest = Math.max(1, ...lines.map((line) => line.length));
  return {
    x: annotation.at.x,
    y: annotation.at.y,
    w: longest * annotation.size * 0.62,
    h: lines.length * annotation.size * 1.25,
  };
}

/** Human-readable annotation list for saved metadata and the Study AI note. */
export function summarizeAnnotations(annotations: Annotation[]): string[] {
  const summary: string[] = [];
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const countStrokes = (tool: "pen" | "highlighter") =>
    annotations.filter((annotation) => annotation.kind === "stroke" && annotation.tool === tool).length;
  const countShapes = (tool: "arrow" | "rect" | "circle" | "pixelate") =>
    annotations.filter((annotation) => annotation.kind === "shape" && annotation.tool === tool).length;
  const pen = countStrokes("pen");
  const highlighter = countStrokes("highlighter");
  const arrow = countShapes("arrow");
  const rect = countShapes("rect");
  const circle = countShapes("circle");
  const pixelate = countShapes("pixelate");
  if (pen) summary.push(plural(pen, "pen stroke"));
  if (highlighter) summary.push(plural(highlighter, "highlighter stroke"));
  if (arrow) summary.push(plural(arrow, "arrow"));
  if (rect) summary.push(plural(rect, "rectangle"));
  if (circle) summary.push(plural(circle, "circle"));
  if (pixelate) summary.push(plural(pixelate, "pixelation"));
  for (const annotation of annotations) {
    if (annotation.kind !== "text") continue;
    const text = annotation.text.replace(/\s+/g, " ").slice(0, 60);
    summary.push(`text "${text}"`);
  }
  return summary;
}
