// Auto-hide policy for the main application navigation (Windows only).
//
// Kept pure and separate from the component: whether the rail may slide away is
// a decision about state, not about layout, so it can be tested without a DOM
// and cannot accidentally start depending on the viewport width.

/** Idle time before the rail slides out when the user has not chosen a delay.
 *  The same value is the pause after the pointer leaves the rail. */
export const NAV_HIDE_DEFAULT_MS = 3000;

/** 0 is the explicit "Never automatically hide" choice. */
export const NAV_HIDE_NEVER = 0;

/** The delays offered in Application Settings → Appearance. */
export const NAV_HIDE_DELAY_OPTIONS: readonly number[] = [1000, 3000, 5000, 10000, 15000, 20000, NAV_HIDE_NEVER];

/**
 * The delay a stored preference actually means. Older profiles have no value,
 * and a hand-edited settings.json must not produce a 0.4 s flicker or a
 * multi-minute wait: anything outside the offered range is clamped, and a
 * non-positive value is the documented "never".
 *
 * Numeric strings ("10000") are accepted on purpose: they are unambiguous, and
 * silently falling back to the default here once turned every non-default
 * selection into "3 seconds" (a string leaked in from a DOM value). Anything
 * that cannot be parsed as a number still falls back to the default.
 */
export function navHideDelayMs(value: unknown): number {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || !Number.isFinite(Number(trimmed))) return NAV_HIDE_DEFAULT_MS;
    value = Number(trimmed);
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return NAV_HIDE_DEFAULT_MS;
  if (value <= 0) return NAV_HIDE_NEVER;
  return Math.min(60_000, Math.max(1_000, Math.round(value)));
}

export interface NavHideInput {
  /** Selected from the runtime OS, never from a breakpoint. */
  enabled: boolean;
  pinned: boolean;
  hovering: boolean;
  focusWithin: boolean;
  panelOpen: boolean;
  overlayOpen: boolean;
}

/**
 * True when nothing is holding the rail open. Called before scheduling the
 * timer and again when it fires, so a pointer that arrives during the delay
 * cancels the hide instead of racing it.
 */
export function mayAutoHideNav(input: NavHideInput): boolean {
  return input.enabled
    && !input.pinned
    && !input.hovering
    && !input.focusWithin
    && !input.panelOpen
    && !input.overlayOpen;
}

/** Manual toggle (the keyboard shortcut). Auto-hide never overrides a pin, but
 *  the shortcut is a deliberate request and still works while pinned. */
export function nextRailRevealed(currentlyRevealed: boolean): boolean {
  return !currentlyRevealed;
}
