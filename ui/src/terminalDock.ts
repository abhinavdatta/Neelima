// Terminal dock height arithmetic (pure).
//
// The terminal is a bottom drawer resized by dragging its top edge or with the
// keyboard. Keeping the math here means clamping, persistence recovery and the
// keyboard contract are unit-tested without a DOM, and the panel stays a thin
// renderer.
//
// Bounds: the drawer never goes below 120 px (header + usable screen) and never
// above 800 px, and it additionally leaves TERMINAL_MIN_WORKSPACE px for the
// workspace above it when the window is short. The 800 px cap matches the Rust
// setting's validation bound, so a hand-edited value cannot produce a drawer
// taller than the persisted schema allows.

export const TERMINAL_DEFAULT_HEIGHT = 220;
export const TERMINAL_MIN_HEIGHT = 120;
export const TERMINAL_MAX_HEIGHT = 800;
/** Space the editor/workspace must keep above the drawer. */
export const TERMINAL_MIN_WORKSPACE = 200;
export const TERMINAL_HEIGHT_STEP = 16;
export const TERMINAL_PAGE_STEP = 64;

export interface DockBounds {
  min: number;
  max: number;
}

/**
 * Effective bounds for a main-panel height. An unknown (zero/non-finite)
 * container falls back to the absolute maximum, because clamping a restored
 * value against a not-yet-measured layout would wrongly collapse the drawer.
 */
export function terminalBounds(containerHeight: number): DockBounds {
  const measured = Number.isFinite(containerHeight) && containerHeight > 0
    ? Math.floor(containerHeight)
    : 0;
  const dynamicMax = measured > 0 ? measured - TERMINAL_MIN_WORKSPACE : TERMINAL_MAX_HEIGHT;
  const max = Math.max(TERMINAL_MIN_HEIGHT, Math.min(TERMINAL_MAX_HEIGHT, dynamicMax));
  return { min: TERMINAL_MIN_HEIGHT, max };
}

/** Clamp anything (a drag result, a hand-edited setting) into usable bounds. */
export function clampTerminalHeight(
  value: unknown,
  bounds: DockBounds = { min: TERMINAL_MIN_HEIGHT, max: TERMINAL_MAX_HEIGHT },
): number {
  const height = typeof value === "number" && Number.isFinite(value) ? value : TERMINAL_DEFAULT_HEIGHT;
  const min = bounds.min;
  const max = Math.max(min, bounds.max);
  return Math.round(Math.min(max, Math.max(min, height)));
}

/**
 * A persisted height is untrusted input: another window size, an older build or
 * a hand-edited settings file can carry anything. Invalid values fall back to
 * the default instead of producing NaN in a style; valid values are clamped to
 * the absolute schema bounds here and re-clamped to live layout bounds later.
 */
export function normalizeStoredTerminalHeight(
  value: unknown,
  fallback = TERMINAL_DEFAULT_HEIGHT,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return clampTerminalHeight(value);
}

/** Height after a pointer drag. Dragging the top edge UP makes the drawer taller. */
export function terminalHeightForDrag(
  startHeight: number,
  startY: number,
  clientY: number,
  bounds: DockBounds,
): number {
  return clampTerminalHeight(startHeight + (startY - clientY), bounds);
}

/** Keyboard resizing for a focused separator; null means "not our key". */
export function terminalHeightForKey(
  key: string,
  current: number,
  bounds: DockBounds,
): number | null {
  switch (key) {
    case "ArrowUp":
      return clampTerminalHeight(current + TERMINAL_HEIGHT_STEP, bounds);
    case "ArrowDown":
      return clampTerminalHeight(current - TERMINAL_HEIGHT_STEP, bounds);
    case "PageUp":
      return clampTerminalHeight(current + TERMINAL_PAGE_STEP, bounds);
    case "PageDown":
      return clampTerminalHeight(current - TERMINAL_PAGE_STEP, bounds);
    case "Home":
      return clampTerminalHeight(bounds.min, bounds);
    case "End":
      return clampTerminalHeight(bounds.max, bounds);
    default:
      return null;
  }
}
