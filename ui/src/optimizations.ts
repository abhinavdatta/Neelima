// Optimizations (Settings → Optimizations) — the application-wide performance
// and motion preferences, applied as root attributes that the existing CSS
// layers already understand.
//
// One place for the three Optimizations settings so every consumer (theme
// application, motion contract, aurora layer) reads the same resolved values:
//  - motion_level "full" (default) keeps every animation;
//  - "reduced" stops ambient/continuous motion (aurora drift, skeleton sweeps,
//    pulse indicators) through `data-motion-ambient="off"` while entrances and
//    transitions keep their short timings;
//  - "off" additionally collapses every transition/animation to near-instant
//    through `data-motion-reduced="true"` — the same attribute the OS-level
//    prefers-reduced-motion media query drives, so the motion contract stays
//    single-source;
//  - reduce_transparency sets `data-reduce-transparency="true"`, which the
//    stylesheet maps to weaker blur/refraction and glow opacity without
//    changing layout or content.
// A missing/unknown stored level loads as "full": an older settings file must
// never turn animations off by accident.
export type MotionLevel = "full" | "reduced" | "off";

export function normalizeMotionLevel(value: string | null | undefined): MotionLevel {
  return value === "reduced" || value === "off" ? value : "full";
}

export interface OptimizationSettingsInput {
  motion_level?: string | null;
  reduce_transparency?: boolean;
}

export function applyOptimizations(
  root: HTMLElement | null | undefined,
  settings: OptimizationSettingsInput | null | undefined,
): void {
  if (!root) return;
  const level = normalizeMotionLevel(settings?.motion_level);
  if (level === "off") {
    root.dataset.motionAmbient = "off";
    root.dataset.motionReduced = "true";
  } else if (level === "reduced") {
    root.dataset.motionAmbient = "off";
    delete root.dataset.motionReduced;
  } else {
    delete root.dataset.motionAmbient;
    delete root.dataset.motionReduced;
  }
  if (settings?.reduce_transparency) root.dataset.reduceTransparency = "true";
  else delete root.dataset.reduceTransparency;
}

/** The live streaming-preview tail length in characters, with the shipped
 *  default and the schema bounds the Rust validator enforces on save. */
export const STREAM_PREVIEW_DEFAULT_CHARS = 6000;
export const STREAM_PREVIEW_MIN_CHARS = 1000;
export const STREAM_PREVIEW_MAX_CHARS = 50000;

export function streamPreviewChars(value: number | null | undefined): number {
  if (!Number.isFinite(value as number)) return STREAM_PREVIEW_DEFAULT_CHARS;
  return Math.min(
    STREAM_PREVIEW_MAX_CHARS,
    Math.max(STREAM_PREVIEW_MIN_CHARS, Math.round(value as number)),
  );
}
