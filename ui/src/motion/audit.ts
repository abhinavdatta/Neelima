// Read-only inventory of interactive controls and the shared motion contract.
//
// The report is deliberately structural: it answers "does this control match
// the universal selector?" rather than pretending a jsdom test can observe a
// CSS :active state. The lab complements it by dispatching real pointer and
// keyboard input in WebView2.

export type ControlKind = "button" | "menuitem" | "tab" | "radio";

export interface ControlAuditRow {
  index: number;
  kind: ControlKind;
  label: string;
  className: string;
  disabled: boolean;
  tabbable: boolean;
  /** Covered by the universal hover/press/focus contract. */
  sharedMotion: boolean;
  focusVisibleRule: boolean;
  keyboardActivation: boolean;
  reason: string;
}

const SHARED_SELECTOR = [
  'button:not(:disabled):not([data-motion="none"])',
  '[role="menuitem"]:not(:disabled)',
  '[role="tab"]:not([aria-disabled="true"])',
  '[role="radio"]:not([aria-disabled="true"])',
].join(",");

const NATIVE_BUTTONS = new Set(["BUTTON", "INPUT"]);

function accessibleLabel(element: HTMLElement): string {
  return (
    element.getAttribute("aria-label")
    ?? element.getAttribute("title")
    ?? element.textContent?.replace(/\s+/g, " ").trim()
    ?? element.tagName.toLowerCase()
  ).slice(0, 90);
}

export function auditInteractiveElements(root: ParentNode | null | undefined, limit = 400): ControlAuditRow[] {
  if (!root) return [];
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(
    'button, [role="menuitem"], [role="tab"], [role="radio"]',
  )).filter((element) => !element.closest(".motion-lab")).slice(0, limit);

  return nodes.map((element, index) => {
    const disabled = element.matches(":disabled") || element.getAttribute("aria-disabled") === "true";
    const kind: ControlKind = element.tagName === "BUTTON"
      ? "button"
      : element.getAttribute("role") === "menuitem"
        ? "menuitem"
        : element.getAttribute("role") === "tab"
          ? "tab"
          : "radio";
    const sharedMotion = !disabled && element.matches(SHARED_SELECTOR);
    const tabbable = element.tabIndex >= 0 && !disabled;
    // Native buttons activate on Enter/Space without a handler. Segmented and
    // tab controls add explicit arrow-key handling; their own tests cover it.
    const keyboardActivation = NATIVE_BUTTONS.has(element.tagName) || kind === "tab" || kind === "radio";
    return {
      index,
      kind,
      label: accessibleLabel(element),
      className: typeof element.className === "string" ? element.className : "",
      disabled,
      tabbable,
      sharedMotion,
      focusVisibleRule: sharedMotion,
      keyboardActivation,
      reason: sharedMotion
        ? "Universal motion selector applies"
        : disabled
          ? "Disabled: press animation intentionally suppressed"
          : "Explicitly opted out or not a native control",
    };
  });
}

export interface AuditSummary {
  total: number;
  covered: number;
  disabled: number;
  uncovered: number;
  byKind: Record<ControlKind, number>;
  uncoveredRows: ControlAuditRow[];
}

export function summarizeAudit(rows: ControlAuditRow[]): AuditSummary {
  const byKind: Record<ControlKind, number> = { button: 0, menuitem: 0, tab: 0, radio: 0 };
  for (const row of rows) byKind[row.kind] += 1;
  const covered = rows.filter((row) => row.sharedMotion).length;
  const disabled = rows.filter((row) => row.disabled).length;
  return {
    total: rows.length,
    covered,
    disabled,
    uncovered: rows.length - covered - disabled,
    byKind,
    uncoveredRows: rows.filter((row) => !row.sharedMotion && !row.disabled),
  };
}
