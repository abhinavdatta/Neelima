// Screenshot metadata: what the source was, how big the image is, the crop
// coordinates and the annotation summary. Used for saved files and the Study
// AI question note.

import { summarizeAnnotations } from "./annotations";
import type { Annotation, CaptureMode, EditableShot, ScreenshotMeta } from "./types";

const CAPTURE_LABELS: Record<CaptureMode, string> = {
  page: "full page",
  region: "selected region",
  pages: "multi-page capture",
  regions: "multi-region capture",
};

export function screenshotMeta(shot: EditableShot, annotations: Annotation[]): ScreenshotMeta {
  const cropped =
    shot.origin.x !== 0 ||
    shot.origin.y !== 0 ||
    shot.width !== shot.sourceWidth ||
    shot.height !== shot.sourceHeight;
  return {
    documentId: shot.documentId,
    documentTitle: shot.documentTitle,
    format: shot.format ?? "pdf",
    page: shot.page,
    pageCount: shot.pageCount,
    capture: shot.capture,
    width: shot.width,
    height: shot.height,
    sourceWidth: shot.sourceWidth,
    sourceHeight: shot.sourceHeight,
    crop: cropped ? { x: shot.origin.x, y: shot.origin.y, w: shot.width, h: shot.height } : null,
    zoom: shot.zoom,
    annotations: summarizeAnnotations(annotations),
  };
}

/** One-line description sent to Study AI with the attached screenshot. */
export function describeScreenshot(meta: ScreenshotMeta): string {
  const parts: string[] = [];
  const sourceKind = (meta.format ?? "pdf").toUpperCase();
  parts.push(
    `Source: ${sourceKind} "${meta.documentTitle}", page ${meta.page}${meta.pageCount ? ` of ${meta.pageCount}` : ""}.`,
  );
  parts.push(`Capture: ${CAPTURE_LABELS[meta.capture] ?? meta.capture}.`);
  parts.push(
    `Image: ${meta.width}×${meta.height} px (page render ${meta.sourceWidth}×${meta.sourceHeight} px, zoom ${Math.round(meta.zoom * 100)}%).`,
  );
  if (meta.crop) {
    parts.push(`Crop: x=${meta.crop.x}, y=${meta.crop.y}, ${meta.crop.w}×${meta.crop.h} px in the page render.`);
  } else {
    parts.push("Crop: full page (no crop).");
  }
  parts.push(
    meta.annotations.length
      ? `Annotations: ${meta.annotations.join("; ")}.`
      : "Annotations: none.",
  );
  return parts.join(" ");
}
