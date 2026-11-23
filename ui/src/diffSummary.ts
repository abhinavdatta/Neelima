// Presentation helpers for the change-review dialog (3Q-3b-3).
//
// Pure on purpose: the dialog's wording and counts are unit-tested here, and the
// component only renders them. Nothing in this module can approve a write — the
// approval gate stays in DiffModal/`preview.apply`.

export type DiffMode = "apply" | "record";

export interface DiffSummary {
  mode: DiffMode;
  /** Heading for the dialog. */
  title: string;
  /** Short chip: what pressing the primary action would do. */
  modeLabel: string;
  /** One sentence naming the consequence, shown beside the actions. */
  consequence: string;
  /** Line counts of each side, as displayed. */
  oldLines: number;
  newLines: number;
  /** newLines - oldLines; 0 is a valid, honest value. */
  delta: number;
  /** e.g. "+3 lines", "-2 lines", "same line count". */
  deltaText: string;
}

/** Lines in a document, where "" is 0 lines (not 1 empty line). */
export function countLines(text: string | null | undefined): number {
  if (!text) return 0;
  return text.split("\n").length;
}

export function formatDelta(delta: number): string {
  if (delta === 0) return "same line count";
  const magnitude = Math.abs(delta);
  return `${delta > 0 ? "+" : "−"}${magnitude.toLocaleString()} line${magnitude === 1 ? "" : "s"}`;
}

/**
 * Summarise a pending change for the review dialog.
 *
 * `hasApply` is true only when the entry carries a real write callback. A
 * recorded diff (an agent edit already on disk, or a preview without a callback)
 * is presented as read-only so the dialog never implies a second write.
 */
export function summarizeDiff(
  doc: { old?: string | null; new?: string | null },
  hasApply: boolean,
): DiffSummary {
  const oldLines = countLines(doc.old);
  const newLines = countLines(doc.new);
  const delta = newLines - oldLines;
  const mode: DiffMode = hasApply ? "apply" : "record";
  return {
    mode,
    title: hasApply ? "Review change" : "Recorded change",
    modeLabel: hasApply ? "Writes on apply" : "Read-only",
    consequence: hasApply
      ? "Nothing is written until you apply. Cancel keeps the file exactly as it is."
      : "This is the change as recorded in the task. The file on disk is not touched by this view.",
    oldLines,
    newLines,
    delta,
    deltaText: formatDelta(delta),
  };
}
