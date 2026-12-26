// Live coding — the UI over the shared session engine (ui/src/liveCodingSession.ts).
//
// v2.6.0 chat remake: live coding is requested from the chat itself. The
// composer's "Live coding" chip activates the session for the CURRENT chat and
// the chatbox sends route into the engine; this component then renders inside
// that chat (`embedded`), directly under its transcript: status, stream,
// staged diffs, apply controls and the workspace checkpoints section. The
// standalone form (this component with its own prompt field) remains available
// for tests and future reuse; the embedded form hides the prompt row because
// the chatbox IS the prompt.
//
// Guarantees unchanged: nothing is written until you apply a file, every
// apply re-checks the on-disk baseline, and every apply pass first captures a
// "before live coding apply" checkpoint so a bad apply is revertible from this
// surface. Closing the card cancels an in-flight stream (no orphaned sends).
import { useEffect, useState } from "preact/hooks";
import { useStore } from "../store";
import { diffLines, diffSummary } from "../liveCoding";
import type { StagedFile } from "../liveCoding";
import {
  applyAllStaged,
  applyStagedFile,
  ensureProviders,
  getLiveSession,
  loadLiveCheckpoints,
  relTime,
  checkpointTimeMs,
  restoreCheckpoint,
  setExpandedPath,
  setProviderChoice,
  startLiveCoding,
  stopLiveCoding,
  useLiveSession,
  type LiveStreamState,
} from "../liveCodingSession";
import { RichMessage } from "../rich/RichMessage";
import type { CheckpointRecord } from "../types";
import { Icon } from "./Icon";
import { ConfirmDialog } from "./ui";

const statusLabel: Record<LiveStreamState, string> = {
  idle: "Ready",
  streaming: "Streaming from the model…",
  reviewing: "Review the staged changes before applying",
  applying: "Applying staged files…",
  done: "Staged changes applied",
  error: "Stream failed",
  cancelled: "Stream cancelled",
};

function canStream(state: LiveStreamState): boolean {
  return ["idle", "reviewing", "done", "error", "cancelled"].includes(state);
}

export function LiveCodingPane({ embedded = false }: { embedded?: boolean }) {
  const s = useStore();
  const session = useLiveSession();
  // Standalone draft text only; the embedded form takes its prompt from the
  // chatbox through startLiveCoding.
  const [draft, setDraft] = useState("");
  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>([]);
  const [checkpointsOpen, setCheckpointsOpen] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string } | null>(null);
  const hasWorkspace = Boolean(s.activeWorkspacePath);
  const streaming = session.state === "streaming";

  // Providers load through the engine (deduplicated); the selects render from
  // the session so the chip and this card agree on the model.
  useEffect(() => { void ensureProviders().catch(() => { /* surfaced on send */ }); }, []);

  // The chat card cancels an in-flight stream when it unmounts: leaving the
  // chat (or toggling live coding off) never leaves an orphaned stream.
  useEffect(() => () => {
    if (getLiveSession().requestId) stopLiveCoding();
  }, []);

  // The pane's checkpoint mirror. Refreshed when the workspace changes and
  // after any snapshot or restore so the list cannot go stale.
  const refreshCheckpoints = () => {
    loadLiveCheckpoints(s.activeWorkspacePath).then((mirror) => setCheckpoints(mirror.list));
  };
  useEffect(() => { refreshCheckpoints(); }, [s.activeWorkspacePath]);

  const ask = (title: string, message: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message }));

  const restore = async (checkpoint: CheckpointRecord) => {
    setRestoringId(checkpoint.id);
    try {
      await restoreCheckpoint(checkpoint, { confirm: ask, onRestored: () => refreshCheckpoints() });
    } finally {
      setRestoringId(null);
    }
  };

  const provider = session.providers.find((p) => p.id === session.providerId);
  const stagedPending = session.staged.some((file) => !file.applied);
  const showApplyAll = stagedPending && ["reviewing", "applying", "done"].includes(session.state);

  return (
    <section class={`live-coding${embedded ? " embedded" : ""}`} aria-label="API live coding workspace" data-state={session.state}>
      <header class="live-coding-head">
        <div class="live-coding-title">
          <span class="live-coding-icon" aria-hidden="true"><Icon name="terminal" size={14} /></span>
          <h4>Live coding</h4>
          <span class={`live-coding-status${streaming ? " is-running" : ""}`} role="status">
            {streaming ? <span class="live-coding-pulse" aria-hidden="true" /> : null}
            {statusLabel[session.state]}
          </span>
          {embedded && session.lastPrompt ? (
            <span class="live-coding-prompt-chip" title={session.lastPrompt}>“{session.lastPrompt.length > 72 ? `${session.lastPrompt.slice(0, 72)}…` : session.lastPrompt}”</span>
          ) : null}
        </div>
        {!embedded ? (
          <p class="small muted">Generated code lands as STAGED changes below — nothing is written until you apply a file, and every apply re-checks the file's on-disk baseline. Each apply pass first captures a “before live coding apply” checkpoint so it can be reverted from the Checkpoints list below.</p>
        ) : (
          <p class="small muted live-coding-embedded-note">Nothing is written until you apply a file; every apply pass first captures a “before live coding apply” checkpoint.</p>
        )}
      </header>
      <div class="live-coding-controls">
        <label class="live-coding-field">
          <span>API provider</span>
          <select
            value={session.providerId}
            onChange={(event) => { setProviderChoice((event.target as HTMLSelectElement).value, ""); }}
            disabled={streaming || session.state === "applying"}
          >
            {session.providers.length === 0 ? <option value="">no API providers configured</option> : null}
            {session.providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label class="live-coding-field">
          <span>Model</span>
          <select
            value={session.model}
            onChange={(event) => setProviderChoice(session.providerId, (event.target as HTMLSelectElement).value)}
            disabled={streaming || session.state === "applying"}
          >
            <option value="">(provider's coding model)</option>
            {(provider?.models ?? []).map((entry) => (
              <option key={entry.slug} value={entry.slug}>{entry.slug}</option>
            ))}
          </select>
        </label>
        {streaming ? (
          <button type="button" class="btn-danger live-coding-stop" onClick={() => stopLiveCoding()}>Stop</button>
        ) : null}
        {showApplyAll ? (
          <button type="button" class="btn-primary live-coding-apply-all" disabled={session.state === "applying"} onClick={() => void applyAllStaged()}>
            {session.state === "applying" ? "Applying…" : "Apply all staged"}
          </button>
        ) : null}
      </div>
      {!embedded ? (
        <div class="live-coding-prompt">
          <textarea
            class="live-coding-input"
            placeholder={hasWorkspace ? "Describe the change to make in this workspace…" : "Pick a workspace first (Files, add workspace)…"}
            value={draft}
            onInput={(event) => setDraft((event.target as HTMLTextAreaElement).value)}
            disabled={streaming || session.state === "applying"}
            rows={3}
          />
          <div class="live-coding-actions">
            {streaming ? (
              <button type="button" class="btn-danger" onClick={() => stopLiveCoding()}>Stop streaming</button>
            ) : (
              <button
                type="button"
                class="btn-primary"
                disabled={!canStream(session.state) || !draft.trim() || !session.providerId}
                onClick={() => void startLiveCoding(draft)}
              >
                {["reviewing", "done"].includes(session.state) ? "Stream again" : "Stream code"}
              </button>
            )}
          </div>
        </div>
      ) : null}
      {session.errorText ? <div class="live-coding-error" role="alert">{session.errorText}</div> : null}
      <details
        class="live-coding-checkpoints"
        open={checkpointsOpen}
        onToggle={(event: any) => setCheckpointsOpen(!!event.currentTarget?.open)}
      >
        <summary>
          <span class="chat-cp-head-icon" aria-hidden="true"><Icon name="git-branch" size={14} /></span>
          <span class="chat-cp-head-title">Checkpoints</span>
          <span class="micro">{checkpoints.length ? `latest ${checkpoints.length} for this workspace` : "workspace snapshots"}</span>
        </summary>
        <div class="chat-cp-body">
          {hasWorkspace ? (
            checkpoints.length ? checkpoints.map((checkpoint) => (
              <div class="chat-cp-row" key={checkpoint.id}>
                <span class="chat-cp-dot" aria-hidden="true" />
                <span class="chat-cp-main">
                  <strong>{checkpoint.label || "checkpoint"}</strong>
                  <span class="micro">{checkpoint.id.slice(0, 7)}</span>
                </span>
                <span class="micro chat-cp-time" title={checkpointTimeMs(checkpoint.ts) ? new Date(checkpointTimeMs(checkpoint.ts)!).toLocaleString() : undefined}>{relTime(checkpointTimeMs(checkpoint.ts))}</span>
                <button
                  type="button"
                  class="btn-quiet"
                  disabled={session.state === "applying" || streaming || restoringId === checkpoint.id}
                  title="Preview and restore this snapshot"
                  onClick={() => void restore(checkpoint)}
                >
                  {restoringId === checkpoint.id ? "Restoring…" : "Restore"}
                </button>
              </div>
            )) : (
              <p class="micro">No snapshots yet. Applying staged files takes a “before live coding apply” snapshot automatically when no agent task is running.</p>
            )
          ) : (
            <p class="micro">Pick a workspace first — checkpoints capture its tree.</p>
          )}
        </div>
      </details>
      {session.streamText ? (
        <div class="live-coding-stream" aria-label="Model stream">
          <RichMessage text={session.streamText} streaming={streaming} />
        </div>
      ) : null}
      {session.staged.length ? (
        <div class="live-coding-staged" aria-label="Staged files">
          <h5>Staged changes ({session.staged.filter((file) => file.applied).length}/{session.staged.length} applied)</h5>
          {session.staged.map((file: StagedFile) => {
            const summary = diffSummary(file.original, file.content);
            const expanded = session.expandedPath === file.path;
            return (
              <div key={file.path} class={`staged-file ${file.applied ? "applied" : ""}`}>
                <div class="staged-file-head">
                  <span class="staged-file-path">{file.isNew ? "new" : "edit"} · {file.path}</span>
                  <span class="staged-file-counts"><b class="add">+{summary.added}</b> <b class="del">−{summary.removed}</b></span>
                  <span class="staged-file-actions">
                    <button type="button" class="btn-quiet" onClick={() => setExpandedPath(expanded ? null : file.path)}>
                      {expanded ? "Hide diff" : "Preview diff"}
                    </button>
                    {file.applied ? <span class="staged-applied">applied</span> : (
                      <button type="button" class="btn-primary" disabled={session.state === "applying"} onClick={() => void applyStagedFile(file)}>Apply</button>
                    )}
                  </span>
                </div>
                {expanded ? (
                  <pre class="staged-diff" aria-label={`Diff preview for ${file.path}`}>
                    {diffLines(file.original, file.content).map((line, index) => (
                      <code key={index} class={`diff-${line.kind}`}>{line.kind === "add" ? "+ " : line.kind === "del" ? "− " : "  "}{line.text}{"\n"}</code>
                    ))}
                  </pre>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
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

export default LiveCodingPane;
