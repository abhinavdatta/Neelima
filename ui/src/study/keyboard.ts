// Shared guard for region-scoped keyboard shortcuts (Study Home timer,
// Practice loop grading). Shortcuts must never hijack typing, form controls
// or native button/link activation — those elements keep their own keys.
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  const tag = el.tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return el.isContentEditable === true;
}

/** Interactive elements keep Space/Enter for their own activation. */
export function isActivatableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  const tag = el.tagName.toUpperCase();
  return tag === "BUTTON" || tag === "A" || tag === "SUMMARY" || tag === "DETAILS";
}
