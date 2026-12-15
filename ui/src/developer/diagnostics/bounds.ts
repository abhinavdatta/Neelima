// Viewport-aware placement math for pointer-invoked menus.
//
// One pure function owns the rules so the shared ContextMenu, the popover layer
// and the developer boundary tests all measure the same thing. Everything is
// computed from real geometry passed in by the caller; nothing assumes a menu
// height, a screen size or a margin.

export interface FitInput {
  /** Pointer x (or anchor left) in viewport coordinates. */
  x: number;
  /** Pointer y (or anchor bottom) in viewport coordinates. */
  y: number;
  /** Measured popup width. */
  width: number;
  /** Measured popup height; may exceed the viewport. */
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  /** Space kept between the popup and every viewport edge. */
  margin?: number;
}

export interface FitResult {
  left: number;
  top: number;
  /** Height the popup may use; equal to `height` when it already fits. */
  maxHeight: number;
  /** True when the popup must scroll internally to show every action. */
  scroll: boolean;
  /** True when the natural size did not fit the viewport. */
  adjusted: boolean;
}

export const MENU_MARGIN = 8;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(value, max));
}

function fin(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Place a popup at the pointer and keep it fully inside the viewport. When the
 * natural height does not fit, the popup is pinned to the top margin and given
 * the remaining height, so it scrolls instead of extending past the window.
 */
export function fitMenuPosition(input: FitInput): FitResult {
  const margin = input.margin ?? MENU_MARGIN;
  const vw = Math.max(0, fin(input.viewportWidth));
  const vh = Math.max(0, fin(input.viewportHeight));
  const width = Math.max(0, fin(input.width));
  const height = Math.max(0, fin(input.height));
  const x = fin(input.x, margin);
  const y = fin(input.y, margin);
  const availableHeight = Math.max(0, vh - margin * 2);
  const scroll = height > availableHeight;
  const maxHeight = scroll ? availableHeight : height;

  const left = clamp(x, margin, vw - width - margin);
  // Downwards first; if the menu would run past the bottom edge, shift it up
  // far enough to fit, and only then settle at the top margin when it must
  // scroll.
  const preferredTop = y;
  const top = scroll
    ? margin
    : clamp(preferredTop, margin, vh - height - margin);

  return {
    left: Math.round(left),
    top: Math.round(top),
    maxHeight: Math.round(maxHeight),
    scroll,
    adjusted: left !== Math.round(x) || top !== Math.round(preferredTop),
  };
}

export interface MenuBoundsReport {
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  clippedLeft: boolean;
  clippedRight: boolean;
  clippedTop: boolean;
  clippedBottom: boolean;
  scrollable: boolean;
  maxHeight: number;
  zIndex: string;
  overflowY: string;
  actions: number;
  reachableActions: number;
}

/** Measure one live menu element against the current viewport. */
export function reportMenuBounds(element: HTMLElement): MenuBoundsReport {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const actions = element.querySelectorAll<HTMLElement>('[role="menuitem"]');
  const viewportHeight = window.innerHeight;
  const viewportWidth = window.innerWidth;
  let reachable = 0;
  for (const action of actions) {
    const r = action.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < viewportHeight) reachable += 1;
  }
  return {
    label: element.getAttribute("aria-label") ?? element.className,
    left: Math.round(rect.left),
    top: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    viewportWidth,
    viewportHeight,
    clippedLeft: rect.left < -0.5,
    clippedRight: rect.right > viewportWidth + 0.5,
    clippedTop: rect.top < -0.5,
    clippedBottom: rect.bottom > viewportHeight + 0.5,
    scrollable: element.scrollHeight > element.clientHeight + 1,
    maxHeight: Math.round(parseFloat(style.maxHeight) || 0),
    zIndex: style.zIndex,
    overflowY: style.overflowY,
    actions: actions.length,
    reachableActions: reachable,
  };
}
