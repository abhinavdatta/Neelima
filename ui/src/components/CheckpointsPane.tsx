// Checkpoints — the dedicated section for workspace snapshots (moved out of
// the rail's Tasks panel). One screen, one job per card:
//
//   Left  · snapshot history: every git-backed checkpoint of the active
//           workspace, uncapped (the old rail embed stopped at 12).
//   Right · the selected snapshot: metadata, a previewed + confirmed restore
//           (restore stays destructive and gated, exactly like before), and
//           the checkpoint-related discussions — the task conversations whose
//           persisted transcript mentions this checkpoint id, each openable
//           and continuable in the normal chat.
//
// A checkpoint is NOT a task and NOT a chat message: it is a workspace-wide
// git commit (label + id + time). Neelima has no per-checkpoint chat records —
// checkpoint conversations are the task discussions that contain
// `checkpoint <id>` transcript entries, so the association below is read from
// the persisted transcripts via ui_history_search_transcripts instead of
// being invented. No new conversation is ever created automatically.
import { useEffect, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { checkpointTimeMs, createSnapshot, fullTime, relTime } from "../checkpointActions";
import type { CheckpointRecord, CheckpointRestorePreview, TaskMeta } from "../types";
import { isAgentRunning } from "../agentState";
import { openConversation } from "../conversations";
import { workspaceName } from "../shell";
import { Icon } from "./Icon";
import { ConfirmDialog } from "./ui";

/** `ui_checkpoint_create` reports milliseconds; `checkpointTimeMs` normalizes
 *  the seconds-based listing stamps (moved to checkpointActions.ts so the
 *  per-chat and live-coding sections share one implementation). */

export function CheckpointsPane() {
  const s = useStore();
  const [list, setList] = useState<CheckpointRecord[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<CheckpointRestorePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [discussions, setDiscussions] = useState<TaskMeta[]>([]);
  const [discussionsLoading, setDiscussionsLoading] = useState(false);
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string } | null>(null);

  const busy = isAgentRunning(s.agentState);
  const hasWorkspace = !!s.activeWorkspacePath;

  const refresh = async (showSpinner: boolean) => {
    if (showSpinner) setRefreshing(true);
    try {
      const items = await cmd.checkpoints();
      setList(Array.isArray(items) ? items : []);
      setListError(null);
    } catch (error) {
      // A workspace without the checkpoint git repo is a valid state, not a
      // crash — surface it as guidance instead of an empty pane.
      setList([]);
      setListError(String(error));
    } finally {
      setLoading(false);
      if (showSpinner) setRefreshing(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setSelectedId(null);
    setPreview(null);
    setDiscussions([]);
    void refresh(false);
    // Reload when the workspace changes: checkpoints are per-workspace.
  }, [s.activeWorkspacePath]);

  const selected = selectedId ? list.find((c) => c.id === selectedId) ?? null : null;

  useEffect(() => {
    if (!selectedId || !list.some((c) => c.id === selectedId)) {
      setSelectedId(list.length ? list[0].id : null);
    }
  }, [list, selectedId]);

  useEffect(() => {
    setPreview(null);
    if (!selectedId) {
      setDiscussions([]);
      return;
    }
    // Associations live in the transcripts: find the discussions that mention
    // this checkpoint id. Bounded backend scan, capped at 40 matches.
    let cancelled = false;
    setDiscussionsLoading(true);
    cmd.historySearchTranscripts(selectedId)
      .then((matches) => {
        if (!cancelled) setDiscussions(Array.isArray(matches) ? matches : []);
      })
      .catch(() => {
        if (!cancelled) setDiscussions([]);
      })
      .finally(() => {
        if (!cancelled) setDiscussionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const ask = (title: string, message: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message }));

  const snapshotNow = async () => {
    const outcome = await createSnapshot("manual");
    await refresh(false);
    if (outcome.created?.id) setSelectedId(outcome.created.id);
  };

  const loadPreview = async (checkpoint: CheckpointRecord) => {
    setPreviewLoading(true);
    try {
      setPreview(await cmd.checkpointRestorePreview(checkpoint.id));
    } catch (error) {
      toast("error", String(error));
      setPreview(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const restore = async (checkpoint: CheckpointRecord) => {
    try {
      const current = preview ?? await cmd.checkpointRestorePreview(checkpoint.id);
      const skipped = current.excluded?.length
        ? `Not captured in this snapshot (generated or ignored): ${current.excluded.join(", ")}\n\n`
        : "";
      const confirmed = await ask(
        `Restore checkpoint ${checkpoint.id.slice(0, 7)}?`,
        `Files in snapshot: ${current.checkpoint_files}\n\n` +
        `Currently tracked files to remove: ${current.tracked_files_to_remove}\n\n` +
        skipped +
        "A backup checkpoint will be created first. New untracked files will be preserved."
      );
      if (!confirmed) return;
      const result = await cmd.checkpointRestore(checkpoint.id);
      toast("success", `Restored ${result.restored_files} files; removed ${result.removed_files}. Backup: ${result.backup_checkpoint.slice(0, 7)}.`);
      setPreview(null);
      await refresh(false);
    } catch (error) {
      toast("error", String(error));
    }
  };

  const openDiscussion = async (task: TaskMeta) => {
    try {
      const { entries, task: latest } = await openConversation(task.conversation_id || task.id);
      setState({
        entries,
        openTask: latest,
        view: "chat",
        pendingCalls: [],
        taskId: null,
        commandChunks: {},
      });
    } catch (error) {
      toast("error", String(error));
    }
  };

  const project = workspaceName(s.activeWorkspacePath);

  return (
    <section class="pane page-pane tasks-page checkpoints-page" aria-label="Checkpoints">
      <header class="page-head">
        <div>
          <div class="eyebrow">Workspace snapshots</div>
          <h2 class="page-title">Checkpoints</h2>
          <p class="page-sub">
            {project
              ? <>Git-backed snapshots of <b>{project}</b>. Neelima captures one at each first snapshot and before every approved write batch; restore is previewed, confirmed and always leaves a backup.</>
              : "Choose a project folder — checkpoints are captured per workspace."}
          </p>
        </div>
        <div class="page-actions">
          <button class="btn-quiet" disabled={refreshing || !hasWorkspace} onClick={() => void refresh(true)}>
            <Icon name="refresh" size={14} /> {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          <button class="btn-quiet" disabled={busy || !hasWorkspace} title={busy ? "Stop the active task before creating a checkpoint" : undefined} onClick={() => void snapshotNow()}>
            <Icon name="git-branch" size={14} /> Snapshot now
          </button>
        </div>
      </header>

      {!hasWorkspace ? (
        <div class="card" style="padding:18px">
          <div class="page-empty">
            <div class="empty-icon"><Icon name="folder" size={18} /></div>
            <strong>No project folder open</strong>
            <p class="small muted">Checkpoints capture the whole workspace tree. Select a project folder with the + button to start snapshotting it.</p>
          </div>
        </div>
      ) : (
        <div class="tasks-layout">
          <aside class="card task-list" aria-label="Checkpoint history">
            <div class="card-head">
              <strong>Snapshot history</strong>
              <span class="micro">{list.length} {list.length === 1 ? "checkpoint" : "checkpoints"}</span>
            </div>
            {loading ? (
              <div class="page-empty"><strong>Loading checkpoints…</strong></div>
            ) : listError ? (
              <div class="page-empty">
                <div class="empty-icon"><Icon name="alert" size={18} /></div>
                <strong>Checkpoints unavailable</strong>
                <p class="small muted">{listError}</p>
              </div>
            ) : list.length === 0 ? (
              <div class="page-empty">
                <div class="empty-icon"><Icon name="git-branch" size={18} /></div>
                <strong>No checkpoints yet</strong>
                <p class="small muted">Run a task or press “Snapshot now” — the first capture indexes the whole workspace and can take a while.</p>
              </div>
            ) : (
              <div class="task-list-rows">
                {list.map((c) => {
                  const ms = checkpointTimeMs(c.ts);
                  return (
                    <button
                      class={`task-list-row${selected?.id === c.id ? " active" : ""}`}
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
                      aria-pressed={selected?.id === c.id}
                    >
                      <span class="task-list-main">
                        <strong>{c.label || "checkpoint"}</strong>
                        <span class="meta">{c.id.slice(0, 7)}</span>
                      </span>
                      <span class="status-pill ok" title="Captured">{c.label === "manual" ? "manual" : "auto"}</span>
                      <span class="task-list-time">{relTime(ms)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>

          <section class="card task-detail" aria-label="Checkpoint detail">
            {!selected ? (
              <div class="page-empty task-detail-empty">
                <div class="empty-icon"><Icon name="git-branch" size={18} /></div>
                <strong>Select a checkpoint</strong>
                <p class="small muted">Choose a snapshot to inspect its metadata, restore it, or open the discussions that reference it.</p>
              </div>
            ) : (
              <>
                <div class="detail-head">
                  <div>
                    <div class="eyebrow">{selected.label || "checkpoint"}</div>
                    <h3>{selected.id.slice(0, 7)}</h3>
                    <p class="meta">Workspace snapshot · {project || "this workspace"}</p>
                  </div>
                  <span class="status-pill ok">captured</span>
                </div>

                <div class="detail-meta">
                  <div><span class="micro">Checkpoint id</span><strong>{selected.id}</strong></div>
                  <div><span class="micro">Captured</span><strong>{fullTime(checkpointTimeMs(selected.ts))}</strong></div>
                  <div><span class="micro">Label</span><strong>{selected.label || "—"}</strong></div>
                  <div><span class="micro">Files</span><strong>{preview ? preview.checkpoint_files : (previewLoading ? "…" : "run preview")}</strong></div>
                </div>

                <div class="detail-actions">
                  <button class="btn-quiet" disabled={previewLoading} onClick={() => void loadPreview(selected)}>
                    <Icon name="search" size={14} /> {preview ? "Refresh restore preview" : "Preview restore"}
                  </button>
                  <button class="btn-ok" disabled={busy || previewLoading} title={busy ? "Stop the active task before restoring a checkpoint" : undefined} onClick={() => void restore(selected)}>
                    <Icon name="undo" size={14} /> Restore…
                  </button>
                  <span class="micro">Restore replaces tracked files and creates a backup checkpoint first.</span>
                </div>
                {preview ? (
                  <p class="dim small">
                    Preview: {preview.checkpoint_files} file(s) in snapshot, {preview.tracked_files_to_remove} tracked file(s) would be removed.
                    {preview.excluded?.length ? ` Not captured (generated or ignored): ${preview.excluded.join(", ")}.` : ""}
                  </p>
                ) : null}
                {busy ? (
                  <p class="dim small">A task is running — snapshot and restore are locked until it finishes or is stopped.</p>
                ) : null}

                <div class="timeline-head">
                  <strong>Checkpoint discussions</strong>
                  <span class="micro">Task conversations whose transcript mentions {selected.id.slice(0, 7)}</span>
                </div>
                {discussionsLoading ? (
                  <p class="dim">Searching discussions…</p>
                ) : discussions.length === 0 ? (
                  <p class="dim">No recorded discussion references this checkpoint. Checkpoints created as “task baseline” appear in the conversation that started right after them.</p>
                ) : (
                  <ul class="task-timeline">
                    {discussions.map((task) => (
                      <li class="timeline-step" key={task.id}>
                        <span class="timeline-dot" aria-hidden="true" />
                        <div class="timeline-body">
                          <div class="timeline-title">
                            <strong>{task.title}</strong>
                            <span class="micro">{relTime(task.updated_ms ?? task.ended_ms ?? task.started_ms)}</span>
                          </div>
                          <div class="timeline-intent">
                            <button class="btn-quiet" onClick={() => void openDiscussion(task)}>
                              <Icon name="chat" size={13} /> Open discussion in chat
                            </button>
                            <span class="micro">Opens the full conversation; continuing sends to the same conversation id.</span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        </div>
      )}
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
    </section>
  );
}

export default CheckpointsPane;
