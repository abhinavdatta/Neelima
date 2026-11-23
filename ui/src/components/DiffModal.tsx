// Diff viewer: CodeMirror 6 @codemirror/merge, lazily imported on first open.
// Also the confirmation surface for a native editor save: when the entry
// carries `apply`, the user must read the diff and press Apply before any byte
// is written, exactly like an agent-proposed edit.
//
// The panes are read-only on purpose: this is a review surface, and an edit made
// here would not be applied by anything, which is worse than not being editable.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { Button, IconButton } from "./ui";
import { summarizeDiff } from "../diffSummary";
import { trapTab } from "../focusTrap";
import { restoreFocus } from "../focusRestore";

interface LoadedDiff {
  path: string;
  old: string;
  new: string;
}

export function DiffModal() {
  const s = useStore();
  const hostRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [applying, setApplying] = useState(false);
  const [loaded, setLoaded] = useState<LoadedDiff | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // 3Q-4B: the review hands focus back to its opener when it closes. Captured in
  // a layout effect, i.e. before the effect below moves focus into the dialog.
  const opener = useRef<Element | null>(null);
  const reviewedPath = useRef<string>("");

  useEffect(() => {
    const d = s.diffEntry;
    setLoaded(null);
    setFailed(null);
    if (!d || !hostRef.current) return;
    let cancelled = false;
    (async () => {
      let doc: LoadedDiff | null = null;
      try {
        if (d.entryId >= 0 && d.taskId) {
          doc = await cmd.diffGet(d.taskId, d.entryId).catch(() => null);
        } else if (d.preview) {
          doc = d.preview;
        }
      } catch {
        doc = null;
      }
      if (cancelled) return;
      if (!doc) {
        // Never leave an empty frame with no explanation.
        setFailed("The recorded change could not be loaded for this task.");
        return;
      }
      setLoaded(doc);
      if (!hostRef.current) return;
      hostRef.current.innerHTML = "";
      const [{ MergeView }, { EditorView }] = await Promise.all([
        import("@codemirror/merge"),
        import("@codemirror/view"),
      ]);
      if (cancelled || !hostRef.current) return;
      const readonly = [EditorView.editable.of(false)];
      new MergeView({
        a: { doc: doc.old || "", extensions: readonly },
        b: { doc: doc.new || "", extensions: readonly },
        parent: hostRef.current,
        gutter: true,
      });
    })();
    return () => { cancelled = true; };
  }, [s.diffEntry]);

  useEffect(() => setApplying(false), [s.diffEntry]);

  // Escape closes the review without touching the file.
  useEffect(() => {
    if (!s.diffEntry) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setState({ diffEntry: null }); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [s.diffEntry]);

  useLayoutEffect(() => {
    if (s.diffEntry) opener.current = document.activeElement;
  }, [s.diffEntry]);

  useEffect(() => {
    if (s.diffEntry) dialogRef.current?.focus();
  }, [s.diffEntry]);

  // Restore focus when the review closes (Cancel, Close, backdrop, Escape or a
  // completed Apply). The opener can be gone by then — an execution-history row
  // that re-rendered, or the approval card that submitted the request — so the
  // fallbacks stay tied to the file under review rather than to the dialog.
  useEffect(() => {
    if (!s.diffEntry) return;
    return () => {
      const path = reviewedPath.current;
      const target = restoreFocus(opener.current, [
        // Compared in JS rather than through an attribute selector so a path
        // containing quotes or brackets cannot break the lookup.
        () => (path
          ? Array.from(document.querySelectorAll<HTMLElement>(".ft-row[data-path]"))
              .find((el) => el.dataset.path === path) ?? null
          : null),
        () => document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'),
        () => document.querySelector<HTMLElement>(".fw-editor"),
      ]);
      opener.current = null;
      reviewedPath.current = "";
      void target;
    };
  }, [s.diffEntry]);

  if (!s.diffEntry) return null;
  const preview = s.diffEntry.preview;
  const path = loaded?.path ?? preview?.path ?? "";
  const summary = summarizeDiff(
    { old: loaded?.old ?? preview?.old, new: loaded?.new ?? preview?.new },
    !!preview?.apply,
  );
  reviewedPath.current = path;
  const close = () => setState({ diffEntry: null });
  const apply = async () => {
    if (!preview?.apply || applying) return;
    setApplying(true);
    try {
      await preview.apply();
      close();
    } catch (error) {
      toast("error", String(error));
      setApplying(false);
    }
  };
  return (
    <div class="modal-backdrop" onClick={close}>
      <div
        class={`modal diff-modal diff-${summary.mode}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="diff-title"
        tabIndex={-1}
        ref={dialogRef}
        onKeyDown={(event: KeyboardEvent) => trapTab(event, dialogRef.current)}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="modal-head diff-head">
          <div class="diff-head-text">
            <h2 id="diff-title">{summary.title}</h2>
            <span class="diff-head-meta">
              {path ? <span class="diff-path" title={path}>{path}</span> : <span class="diff-path dim">path not recorded</span>}
              <span class={`diff-chip diff-chip-${summary.mode}`}>{summary.modeLabel}</span>
            </span>
          </div>
          <IconButton icon="close" label="Close diff" onClick={close} />
        </div>

        <div class="diff-sides" aria-hidden="true">
          <span><b>Original</b><small>{summary.oldLines.toLocaleString()} lines</small></span>
          <span><b>Proposed</b><small>{summary.newLines.toLocaleString()} lines · {summary.deltaText}</small></span>
        </div>

        <div class="diff-host" ref={hostRef} />

        {failed ? <p class="diff-note diff-note-bad" role="status">{failed}</p> : null}

        <footer class="diff-actions">
          <span class="diff-consequence">
            {summary.consequence}
          </span>
          <Button variant="secondary" onClick={close} disabled={applying}>
            {preview?.apply ? "Cancel" : "Close"}
          </Button>
          {preview?.apply ? (
            <Button variant="primary" onClick={() => void apply()} disabled={applying}>
              {applying ? "Saving…" : "Apply change"}
            </Button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}

export default DiffModal;
