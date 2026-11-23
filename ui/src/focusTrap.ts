// Shared modal focus trap (Phase 3Q-4).
//
// 3Q-3c gave the confirm dialog a trap but left the other three dialogs
// (Settings, the diff review, the unsaved-close prompt) with none: they declare
// `aria-modal="true"` while Tab walked straight out into the rail and the page
// behind them. This module is the one implementation all four use.
//
// It traps Tab only. Escape stays with each dialog, because the meaning of
// Escape differs (discard, close, cancel) and dialogs can nest.

export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/** Tab-reachable elements inside `root`, in document order. */
export function focusables(root: ParentNode | null | undefined): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    // A hidden-but-mounted subtree must not swallow the cycle; jsdom has no
    // layout, so this deliberately does not test visibility beyond [hidden]
    // and aria-hidden.
    .filter((el) => !el.closest("[hidden]") && el.getAttribute("aria-hidden") !== "true");
}

type TabEvent = {
  key: string;
  shiftKey: boolean;
  preventDefault: () => void;
};

/**
 * Keep Tab inside `root` (default: the element that dispatched).
 *
 * Returns true when the event was handled (and prevented). A focus that somehow
 * ended up outside the dialog is pulled back in, which is the case that matters
 * for a dialog whose first focus move lost a race with a re-render.
 */
export function trapTab(
  event: TabEvent,
  root: ParentNode | null | undefined,
  active: Element | null = typeof document === "undefined" ? null : document.activeElement,
): boolean {
  if (event.key !== "Tab" || !root) return false;
  const items = focusables(root);
  if (items.length === 0) return false;
  const first = items[0];
  const last = items[items.length - 1];

  const inside = active && root instanceof Node && root.contains(active) ? active : null;
  if (!inside) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return true;
  }
  if (event.shiftKey && inside === first) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && inside === last) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}
