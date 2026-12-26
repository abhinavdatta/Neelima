// Study workspace panel-width rules.
//
// The sidebar and assistant panel can be resized. Their widths stay inside
// fixed bounds so the reading pane never collapses. Pure functions keep the
// drag handler, the inline style and the tests on one source of truth.

export type StudyPanelSide = "left" | "right";

export interface StudyPanelWidths {
  left?: number;
  right?: number;
}

export const STUDY_SIDEBAR_MIN = 180;
export const STUDY_SIDEBAR_MAX = 320;
export const STUDY_ASIDE_MIN = 280;
export const STUDY_ASIDE_MAX = 520;
/** Smallest reading-pane width allowed while either panel is resized. */
export const STUDY_CENTER_MIN = 480;

export function panelMin(side: StudyPanelSide): number {
  return side === "left" ? STUDY_SIDEBAR_MIN : STUDY_ASIDE_MIN;
}

export function panelMax(side: StudyPanelSide): number {
  return side === "left" ? STUDY_SIDEBAR_MAX : STUDY_ASIDE_MAX;
}

/** Clamp one width to its safe range. Missing or non-finite values yield undefined. */
export function clampPanelWidth(side: StudyPanelSide, value: number | null | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.round(Math.min(panelMax(side), Math.max(panelMin(side), value)));
}

/** Clamp both panel widths, dropping values that are not usable numbers. */
export function clampPanelWidths(widths: StudyPanelWidths): StudyPanelWidths {
  const left = clampPanelWidth("left", widths.left);
  const right = clampPanelWidth("right", widths.right);
  return {
    ...(left !== undefined ? { left } : {}),
    ...(right !== undefined ? { right } : {}),
  };
}

/**
 * Inline style for `.study-workspace`. Only clamped values can reach the CSS
 * variables, so a stored out-of-range width never shrinks the reading pane.
 */
export function panelWidthStyle(widths: StudyPanelWidths): Record<string, string> {
  const clamped = clampPanelWidths(widths);
  const style: Record<string, string> = {};
  if (clamped.left !== undefined) style["--study-sidebar-w"] = `${clamped.left}px`;
  if (clamped.right !== undefined) style["--study-aside-w"] = `${clamped.right}px`;
  return style;
}

/**
 * Width written while dragging a resizer: clamped to the panel bounds and to
 * the space left after the other panel and the minimum reading-pane width.
 */
export function dragPanelWidth(
  side: StudyPanelSide,
  raw: number,
  workspaceWidth: number,
  otherWidth: number,
): number {
  const min = panelMin(side);
  const available = Math.floor(workspaceWidth - otherWidth - STUDY_CENTER_MIN - 8);
  const upper = Math.max(min, Math.min(panelMax(side), available));
  const clamped = clampPanelWidth(side, Math.min(upper, Math.max(min, raw)));
  return clamped ?? min;
}
