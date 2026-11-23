// Focus restoration after a dialog closes (Phase 3Q-4B).
//
// A dialog must hand focus back to whatever opened it. The `activeElement` that
// opened a dialog is only a candidate, not a guarantee: the opener may have been
// re-rendered away (a list row that refreshed), disabled while the dialog was
// open, or removed entirely (the tab that was just closed). Calling
// `element.focus()` on such a node silently leaves focus on `document.body`,
// which is worse than not moving focus at all — a keyboard user then has to Tab
// from the top of the application.
//
// So restoration is: try the opener, then each caller-supplied fallback in
// order, and only move focus to something that can actually receive it.

/** True when `node` is an element that can plausibly take focus right now. */
export function isUsableFocusTarget(node: Element | null | undefined): node is HTMLElement {
  if (!node || node.nodeType !== 1) return false;
  const el = node as HTMLElement;
  if (el === (globalThis.document?.body as HTMLElement | undefined)) return false;
  if (!el.isConnected) return false;
  if ((el as HTMLButtonElement).disabled) return false;
  // A node inside a hidden dialog/subtree can be "connected" and still invisible.
  if (el.closest("[hidden]")) return false;
  if (el.closest('[aria-hidden="true"]')) return false;
  // Deliberately no layout test: `getClientRects()` is empty in jsdom, so a
  // geometry check would make this function untestable and would also reject
  // valid targets in a window that is being resized.
  return true;
}

/**
 * Focus the first usable candidate: the opener, then each fallback in order.
 * Returns the element that was focused, or null when every candidate was
 * unusable (in which case focus is left exactly where it was).
 */
export function restoreFocus(
  opener: Element | null | undefined,
  fallbacks: Array<() => Element | null | undefined> = [],
): HTMLElement | null {
  const candidates: Array<Element | null | undefined> = [opener, ...fallbacks.map((find) => find())];
  for (const candidate of candidates) {
    if (!isUsableFocusTarget(candidate)) continue;
    candidate.focus();
    return candidate;
  }
  return null;
}
