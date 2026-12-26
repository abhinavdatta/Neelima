// Shared types for Neelima's unified screenshot engine.
//
// One model backs every capture mode (full page, region, multiple pages,
// multiple regions), the annotation editor, PNG/JPG export and the Study AI
// attachment metadata.

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Tool =
  | "pen"
  | "highlighter"
  | "arrow"
  | "rect"
  | "circle"
  | "text"
  | "pixelate"
  | "eraser"
  | "crop";

export interface StrokeAnnotation {
  kind: "stroke";
  tool: "pen" | "highlighter";
  points: Point[];
  color: string;
  width: number;
}

export interface ShapeAnnotation {
  kind: "shape";
  tool: "arrow" | "rect" | "circle" | "pixelate";
  from: Point;
  to: Point;
  color: string;
  width: number;
}

export interface TextAnnotation {
  kind: "text";
  at: Point;
  text: string;
  color: string;
  size: number;
}

export type Annotation = StrokeAnnotation | ShapeAnnotation | TextAnnotation;

export type CaptureMode = "page" | "region" | "pages" | "regions";

/** One captured PDF page or region before annotations are added. */
export interface EditableShot {
  id: string;
  documentId: string;
  documentTitle: string;
  /** Stored document format (pdf, docx, txt, …). */
  format?: string;
  /** PDF page number or rendered document page (1-based). */
  page: number;
  pageCount: number;
  zoom: number;
  capture: CaptureMode;
  /** Current image pixels (already cropped when origin/size differ from source). */
  base: HTMLCanvasElement;
  width: number;
  height: number;
  /** Top-left of this image inside the full page render, in CSS pixels. */
  origin: Point;
  /** Full page render size at capture resolution. */
  sourceWidth: number;
  sourceHeight: number;
}

/** Metadata preserved for saved files and Study AI questions. */
export interface ScreenshotMeta {
  documentId: string;
  documentTitle: string;
  /** Stored document format (pdf, docx, txt, …). */
  format?: string;
  page: number;
  pageCount: number;
  capture: CaptureMode;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  /** Crop rectangle in full page render pixels, or null for a full page. */
  crop: Rect | null;
  zoom: number;
  annotations: string[];
}

/** A finished screenshot ready to attach to a Study AI question. */
export interface ScreenshotDraft {
  id: string;
  /** PNG data URL with annotations flattened in. */
  dataUrl: string;
  meta: ScreenshotMeta;
}
