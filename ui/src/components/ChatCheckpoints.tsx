// Per-conversation checkpoints, embedded in the chat transcript itself.
//
// v2.6.0: checkpoints are chat-specific — this section lives INSIDE the chat
// (at the end of its transcript), lists the snapshots captured inside THIS
// conversation, and can snapshot or restore right here. There is no external
// navigation entry any more: the full workspace history (the dedicated
// Checkpoints pane, unchanged) opens from this section in a modal, one click
// from the same conversation.
//
// Two lists, both honest about their source:
//  - "In this conversation" — checkpoint ids the persisted transcript carries
//    (`checkpoint <id> (<label>)` entries written by the backend for the task
//    baseline and before every approved write batch), matched against the
//    workspace checkpoint list. Nothing is inferred or invented.
//  - "Workspace history" — the most recent workspace checkpoints (bounded to
//    8) with the same previewed + confirmed + backed-up restore as the pane.
//
// Live coding has the same treatment inside its own chat card (auto-checkpoint
// before applying staged files), so every chat-like surface owns its
// checkpoints instead of sending the reader to a separate screen.
import { useEffect, useMemo, useState } from "preact/hooks";
import { createPortal } from "preact/compat";
import { useStore } from "../store";
import { cmd } from "../tauri";
import {
  checkpointTimeMs,
  createSnapshot,
  relTime,
  restoreCheckpoint,
  transcriptCheckpointIds,
} from "../checkpointActions";
import type { CheckpointRecord, TranscriptEntry } from "../types";
import { Icon } from "./Icon";
import { ConfirmDialog } from "./ui";
import { CheckpointsPane } from "./CheckpointsPane";

const WORKSPACE_HISTORY_LIMIT = 8;

export function ChatCheckpoints({ entries }: { entries: TranscriptEntry[] }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [list, setList] = useState<CheckpointRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [snapshotting, setSnapshotting] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string } | null>(null);

  const hasWorkspace = !!s.activeWorkspacePath;
  const busy = ["awaiting_approval", "executing", "waiting_for_ai"].includes(s.agentState);

  // Conversation-linked ids come straight from the transcript; the workspace
  // list is loaded once per conversation/workspace and after a snapshot.
  const conversationIds = useMemo(() => transcriptCheckpointIds(entries), [entries]);

  const refresh = async () => {
    if (!hasWorkspace) return;
    setLoading(true);
    try {
      const items = await cmd.checkpoints();
      setList(Array.isArray(items) ? items : []);
      setListError(null);
    } catch (error) {
      // A workspace without the checkpoint git repo is a valid state, not a
      // crash: show the guidance, keep the section usable.
      setList([]);
      setListError(String(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, [s.activeWorkspacePath, s.taskId, s.openTask?.id]);

  // The full-history modal must close no matter where focus sits: a
  // window-level Escape listener, active only while the modal is open.
  useEffect(() => {
    if (!historyOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHistoryOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [historyOpen]);

  const conversationCheckpoints = useMemo(() => {
    const byId = new Map(list.map((c) => [c.id, c]));
    // Transcript ids may be abbreviated to the short form shown in rows; match
    // by exact id first, then by the unique short prefix.
    return conversationIds
      .map((id) => byId.get(id) ?? list.find((c) => c.id.startsWith(id) || id.startsWith(c.id)) ?? null)
      .filter((c): c is CheckpointRecord => !!c);
  }, [conversationIds, list]);

  const workspaceHistory = useMemo(
    () => list.filter((c) => !conversationIds.some((id) => c.id.startsWith(id) || id.startsWith(c.id))).slice(0, WORKSPACE_HISTORY_LIMIT),
    [list, conversationIds],
  );

  const ask = (title: string, message: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message }));

  const snapshot = async () => {
    setSnapshotting(true);
    try {
      const outcome = await createSnapshot("manual");
      if (outcome.created) await refresh();
    } finally {
      setSnapshotting(false);
    }
  };

  const restore = async (checkpoint: CheckpointRecord) => {
    setRestoringId(checkpoint.id);
    try {
      await restoreCheckpoint(checkpoint, { confirm: ask, onRestored: () => refresh() });
    } finally {
      setRestoringId(null);
    }
  };

  if (!hasWorkspace) return null;

  const row = (c: CheckpointRecord, linked: boolean) => {
    const ms = checkpointTimeMs(c.ts);
    return (
      <div class={`chat-cp-row${linked ? " linked" : ""}`} key={c.id}>
        <span class="chat-cp-dot" aria-hidden="true" />
        <span class="chat-cp-main">
          <strong>{c.label || "checkpoint"}</strong>
          <span class="micro">{c.id.slice(0, 7)}{linked ? " · this conversation" : ""}</span>
        </span>
        <span class="micro chat-cp-time" title={ms ? new Date(ms).toLocaleString() : undefined}>{relTime(ms)}</span>
        <button
          type="button"
          class="btn-quiet"
          disabled={busy || restoringId === c.id}
          title={busy ? "Stop the active task before restoring a checkpoint" : "Preview and restore this snapshot"}
          onClick={() => void restore(c)}
        >
          {restoringId === c.id ? "Restoring…" : "Restore"}
        </button>
      </div>
    );
  };

  return (
    <details class="chat-checkpoints" open={open} onToggle={(event: any) => setOpen(!!event.currentTarget?.open)}>
      <summary>
        <span class="chat-cp-head-icon" aria-hidden="true"><Icon name="git-branch" size={14} /></span>
        <span class="chat-cp-head-title">Checkpoints</span>
        <span class="micro">
          {conversationCheckpoints.length
            ? `${conversationCheckpoints.length} in this conversation`
            : "workspace snapshots for this project"}
        </span>
        <span class="chat-cp-summary-actions" data-action="true">
          <button
            type="button"
            class="btn-quiet"
            disabled={busy || snapshotting}
            title={busy ? "Stop the active task before creating a checkpoint" : "Capture a workspace snapshot now"}
            onClick={(event: any) => {
              // Keep the toggle from swallowing the click.
              event.preventDefault();
              event.stopPropagation();
              void snapshot();
            }}
          >
            <Icon name="add" size={13} /> {snapshotting ? "Saving…" : "Snapshot"}
          </button>
          <button
            type="button"
            class="btn-quiet"
            onClick={(event: any) => {
              event.preventDefault();
              event.stopPropagation();
              // The full workspace history opens from the chat itself — no
              // navigation, no external button. Esc / backdrop closes it.
              setHistoryOpen(true);
            }}
          >
            Full history
          </button>
        </span>
      </summary>
      <div class="chat-cp-body">
        {loading ? (
          <p class="micro">Loading checkpoints…</p>
        ) : listError ? (
          <p class="micro">Checkpoints unavailable here: {listError}</p>
        ) : (
          <>
            {conversationCheckpoints.length ? (
              <div class="chat-cp-group" aria-label="Checkpoints captured in this conversation">
                {conversationCheckpoints.map((c) => row(c, true))}
              </div>
            ) : (
              <p class="micro">No snapshot has been captured inside this conversation yet. One is taken automatically as the task baseline and before every approved write batch.</p>
            )}
            {workspaceHistory.length ? (
              <>
                <p class="micro chat-cp-subhead">Older workspace snapshots</p>
                <div class="chat-cp-group">{workspaceHistory.map((c) => row(c, false))}</div>
              </>
            ) : null}
          </>
        )}
      </div>
      {historyOpen
        ? createPortal(
          <div
            class="modal-backdrop chat-cp-history-backdrop"
            onClick={(event: any) => { if (event.target === event.currentTarget) setHistoryOpen(false); }}
          >
            <div class="modal chat-cp-history-modal" role="dialog" aria-modal="true" aria-label="Full workspace checkpoint history">
              <div class="chat-cp-history-head">
                <strong>Full checkpoint history</strong>
                <button type="button" class="btn-quiet" autoFocus onClick={() => setHistoryOpen(false)} aria-label="Close checkpoint history">
                  <Icon name="close" size={14} /> Close
                </button>
              </div>
              <div class="chat-cp-history-body">
                <CheckpointsPane />
              </div>
            </div>
          </div>,
          // Portal to the document body: the modal must never be clipped,
          // stacked or toggled with the chat transcript it was opened from
          // (owner report: "once opened the snapshots i cannot close it" — a
          // fixed-position modal inside the <details> subtree is subject to
          // every ancestor's transform/containment quirks).
          document.body,
        )
      : null}
      {confirm && (
        <ConfirmDialog
          open
          title={confirm.title}
          message={confirm.message}
          onConfirm={() => {
            confirm.resolve(true);
            return true;
          }}
          onCancel={() => {
            confirm.resolve(false);
            setConfirm(null);
          }}
        />
      )}
    </details>
  );
}

export default ChatCheckpoints;
