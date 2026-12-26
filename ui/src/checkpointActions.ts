// Shared checkpoint actions used by the dedicated Checkpoints pane, the
// per-conversation checkpoints section in chat, and the live-coding workspace.
//
// One place for the numbers, the timestamps and the guarded snapshot/restore
// flows so the three surfaces cannot drift apart:
//  - `ui_checkpoint_list` reports seconds (git committer time) while
//    `ui_checkpoint_create` reports milliseconds — anything below 1e12 is a
//    second-based stamp and the app's own time helpers want milliseconds.
//  - Snapshot creation and restore are refused by the backend while an agent
//    task runs; a refusal is surfaced as guidance, never worked around.
//  - Restore is destructive: it is always previewed and confirmed first, and
//    the backend creates a backup checkpoint before touching files.
import { toast } from "./store";
import { cmd } from "./tauri";
import type { CheckpointRecord, CheckpointRestorePreview, TranscriptEntry } from "./types";

/** `ui_checkpoint_list` reports seconds (git committer time) while
 *  `ui_checkpoint_create` reports milliseconds. Anything below 1e12 is a
 *  second-based stamp; the app's own time helpers all want milliseconds. */
export function checkpointTimeMs(ts: number | undefined): number | null {
  if (!ts || ts <= 0) return null;
  return ts < 1e12 ? ts * 1000 : ts;
}

export function fullTime(ms: number | null): string {
  return ms ? new Date(ms).toLocaleString() : "—";
}

export function relTime(ms: number | null): string {
  if (!ms) return "—";
  const minutes = Math.floor((Date.now() - ms) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}

/**
 * Checkpoint ids mentioned by a conversation's transcript. The backend writes
 * entries shaped `checkpoint <id> (<label>)` for the task baseline and for
 * every "before tool batch" snapshot, so the association between a chat and
 * its checkpoints is read from the persisted transcript — never invented.
 */
export function transcriptCheckpointIds(entries: TranscriptEntry[]): string[] {
  const ids: string[] = [];
  for (const entry of entries) {
    if (entry?.kind !== "checkpoint" || typeof entry.text !== "string") continue;
    const match = /^checkpoint\s+([0-9a-f]{7,40})\b/.exec(entry.text.trim());
    if (match && !ids.includes(match[1])) ids.push(match[1]);
  }
  return ids;
}

export interface SnapshotOutcome {
  created: CheckpointRecord | null;
  /** True when the backend refused because an agent task is running. */
  refusedBusy: boolean;
}

/**
 * Create a workspace snapshot. Resolves with the created record, or a null
 * record when the backend refused (busy agent, no workspace, git failure).
 * The caller decides whether a refusal is an error worth shouting about or an
 * expected state to note quietly.
 */
export async function createSnapshot(label: string): Promise<SnapshotOutcome> {
  try {
    const created = await cmd.checkpointCreate(label);
    const busyExcluded = created?.excluded?.length ? ` Not captured: ${created.excluded.join(", ")}` : "";
    toast("success", `Snapshot saved.${busyExcluded}`);
    return { created, refusedBusy: false };
  } catch (error) {
    const message = String(error);
    const busy = /while a task is active|task_conflict|busy/i.test(message);
    if (busy) toast("info", "Checkpoint not created: an agent task is running. Stop the task first, or snapshot after it finishes.");
    else toast("error", message);
    return { created: null, refusedBusy: busy };
  }
}

export interface RestoreFlowHooks {
  /** Ask the user to confirm; resolve false to abort. */
  confirm: (title: string, message: string) => Promise<boolean>;
  onRestored?: () => void | Promise<void>;
}

/**
 * Previewed, confirmed, backed-up restore — the same contract as the dedicated
 * Checkpoints pane, packaged for the compact in-chat and live-coding surfaces.
 */
export async function restoreCheckpoint(
  checkpoint: CheckpointRecord,
  hooks: RestoreFlowHooks,
): Promise<boolean> {
  let preview: CheckpointRestorePreview | null = null;
  try {
    preview = await cmd.checkpointRestorePreview(checkpoint.id);
  } catch (error) {
    toast("error", String(error));
    return false;
  }
  const skipped = preview.excluded?.length
    ? `Not captured in this snapshot (generated or ignored): ${preview.excluded.join(", ")}\n\n`
    : "";
  const confirmed = await hooks.confirm(
    `Restore checkpoint ${checkpoint.id.slice(0, 7)}?`,
    `Files in snapshot: ${preview.checkpoint_files}\n\n` +
      `Currently tracked files to remove: ${preview.tracked_files_to_remove}\n\n` +
      skipped +
      "A backup checkpoint will be created first. New untracked files will be preserved.",
  );
  if (!confirmed) return false;
  try {
    const result = await cmd.checkpointRestore(checkpoint.id);
    toast("success", `Restored ${result.restored_files} files; removed ${result.removed_files}. Backup: ${result.backup_checkpoint.slice(0, 7)}.`);
    await hooks.onRestored?.();
    return true;
  } catch (error) {
    toast("error", String(error));
    return false;
  }
}
