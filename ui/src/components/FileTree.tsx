// Files workspace: docked explorer + editor pane (Phase 3Q-2b).
//
// Interaction contract (docs/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md §7):
//   single click  select the row and preview it inline (no modal)
//   double click  open it in an editor tab
//   Enter         open in editor        Space  toggle the inline preview
//   arrows        move selection (and preview, debounced) / fold folders
//   right click, Shift+F10  file context menu (only supported actions)
//
// What deliberately did NOT change: the editor is still one hidden-but-mounted
// CodeMirror per document, saving still goes only through DiffModal →
// ui_file_save with the exact baseline, agent-change reconciliation still runs
// on verified events (no polling), and the tree stays lazy with its 400-entry
// cap and honest notices. Selecting or previewing a file never touches a draft.
//
// Preview reads are owned by previewCache.ts: ~120 ms debounce, per
// workspace+path session cache, and invalidation on save / verified agent write
// / explicit refresh / workspace switch. Stale responses are discarded there.
import { useEffect, useRef, useState } from "preact/hooks";
import { getState, setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { editBlockReason, editStatus } from "../fileEdit";
import {
  changeSummary, mergeListing, reconcileDocsAfterExternalWrite, refreshDirFor,
} from "../agentChanges";
import {
  DocRec, SAVE_CONFLICT_PREFIX, TabGroup, assignTabGroup, closeDocument, createTabGroup, cycleActive,
  docsAfterConflictRebase, docsAfterSave, docDir, docName, docDirty, normalizeTabColor, openDocument,
  pruneEmptyGroups, removeTabGroup, renameTabGroup, reorderTabs, setTabColor, setTabGroupCollapsed,
  setTabGroupColor, setTabName, tabDisplayName, tabKeyAction,
} from "../editorTabs";
import { tabPreviewMeta } from "../tabPreview";
import { readTabSession, writeTabSession } from "../tabSession";
import { Icon } from "./Icon";
import type { IconName } from "./Icon";
import { ContextMenu } from "./ContextMenu";
import { Tabs } from "./ui/Tabs";
import { trapTab } from "../focusTrap";
import { isUsableFocusTarget, restoreFocus } from "../focusRestore";
import { SplitPane } from "./ui/SplitPane";
import { EmptyState } from "./ui/EmptyState";
import { Loading } from "./ui/Loading";
import { addEditorContext, buildEditorContext } from "../editorContext";
import { captureEditorSelection, findEditorRoot } from "../editorContextCapture";
import { createPreviewController } from "../previewCache";
import type { PreviewController, PreviewData } from "../previewCache";
import {
  SPLIT_DEFAULT_WIDTH, clampSplitWidth, normalizeStoredSplitWidth, splitBounds,
} from "../splitPane";
import { absoluteWorkspacePath, fileMenuItems } from "../fileMenu";
import type { FileMenuAction } from "../fileMenu";
import {
  TreeMeta, TreeNode, applyListing, expandedDirPaths, filterTree, listingMeta, listingNotice,
  nodesFromEntries, replaceNode, setNodeError, treeKeyAction, visibleRows,
} from "../fileTree";
import { fileBadge, fileKind } from "../statusBar";
import { workspaceName } from "../shell";
import { ProjectSearch } from "./ProjectSearch";
import { Checkpoints } from "./Checkpoints";
import { EditorSettingsDialog } from "./EditorSettingsDialog";
import { normalizeEditorSettings } from "../editorSettings";

interface FilePreview extends PreviewData {}

/** The independent sections of the Files activity bar. Collapsing the panel
 *  never clears this: reopening restores the activity the user chose. */
type ActivitySection = "explorer" | "search" | "scm";

function RailActivity(props: {
  id: string;
  label: string;
  icon: IconName;
  active: boolean;
  badge?: number;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      class={`fw-rail-btn${props.active ? " active" : ""}`}
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.active}
      data-activity={props.id}
      onClick={props.onSelect}
    >
      <Icon name={props.icon} size={17} />
      {props.badge ? <span class="fw-rail-badge" aria-hidden="true">{props.badge > 9 ? "9+" : props.badge}</span> : null}
    </button>
  );
}

export function FileTree() {
  const s = useStore();
  const [roots, setRoots] = useState<TreeNode[]>([]);
  // Editor Settings owns the panel's default state; the narrow-window drawer
  // still starts closed so the editor gets the full width on first paint.
  const [show, setShow] = useState(() => {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function"
      && window.matchMedia("(max-width: 767px)").matches) return false;
    return normalizeEditorSettings(getState().settings?.editor).explorer_open;
  });
  const [section, setSection] = useState<ActivitySection>("explorer");
  const [editorSettingsOpen, setEditorSettingsOpen] = useState(false);
  const editorPrefs = normalizeEditorSettings(s.settings?.editor);
  // Inline preview: the pane shows this file's on-disk content while every open
  // editor document stays mounted (hidden) with its draft, cursor and scroll.
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [previewPath, setPreviewPath] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  // Real selection, independent of the preview: it survives while the preview
  // reloads, and it is what the context menu and the header share act on.
  const [selectedPath, setSelectedPath] = useState("");
  const [menu, setMenu] = useState<{ path: string; x: number; y: number } | null>(null);
  const [loadingPath, setLoadingPath] = useState<string | null>(null);
  const [openingEditor, setOpeningEditor] = useState(false);
  // Unsaved-close confirmation: the document awaiting the user's decision.
  const [confirmClose, setConfirmClose] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);
  // 3Q-4B: the control that asked to close a tab, and the next focus move to
  // make once the render it belongs to has committed.
  const closeOpener = useRef<Element | null>(null);
  const pendingFocus = useRef<(() => Element | null) | null>(null);
  const [explorerWidth, setExplorerWidth] = useState(SPLIT_DEFAULT_WIDTH);
  const [containerWidth, setContainerWidth] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const widthInitialized = useRef(false);
  // Trees are loaded per workspace with a generation guard: a response that
  // arrives after a workspace switch or a newer refresh is discarded, so a
  // slow request can never inject another tree's paths into the current one.
  const treeGen = useRef(0);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  // Verified agent writes already reconciled in this workspace. Keys are
  // task/call/path, so a replayed event is a no-op; the sets reset with the
  // workspace because their paths belong to that tree.
  const handledChanges = useRef(new Set<string>());
  const warnedDocPaths = useRef(new Set<string>());
  const [agentChanged, setAgentChanged] = useState<Record<string, { title: string; at: number }>>({});
  const [treeStatus, setTreeStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [treeError, setTreeError] = useState<string | null>(null);
  const [rootMeta, setRootMeta] = useState<TreeMeta | null>(null);
  const [loadingDirs, setLoadingDirs] = useState<string[]>([]);
  const [focusPath, setFocusPath] = useState("");
  // Explorer filter is client-side over the loaded tree (never an invented
  // disk search). The inspector is optional and collapsed by default.
  const [filter, setFilter] = useState("");
  const [inspectorOpen, setInspectorOpen] = useState(false);

  // The explorer is a drawer on phone-width windows. Close it on the way into
  // that layout so the editor gets the full width; desktop keeps its own state.
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(max-width: 767px)");
    const onChange = (event: MediaQueryListEvent) => { if (event.matches) setShow(false); };
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  const docs: DocRec[] = s.editorDocs ?? [];
  const tabGroups: TabGroup[] = s.editorTabGroups ?? [];
  const activeDoc = s.editorActivePath ? docs.find((d) => d.path === s.editorActivePath) ?? null : null;
  const active = activeDoc?.path ?? "";
  const editorOpen = docs.length > 0;
  const dirtyPaths = docs.filter(docDirty).map((d) => d.path);
  const selectedDoc = selectedPath ? docs.find((d) => d.path === selectedPath) ?? null : null;
  // The preview is always a view of the ON-DISK file, so it must say so when the
  // same path also has an open tab (which may hold unsaved edits).
  const selectedDirty = selectedPath ? dirtyPaths.includes(selectedPath) : false;

  const setDocs = (d: DocRec[], act: string) => setState({
    editorDocs: d,
    editorActivePath: act,
    editorTabGroups: pruneEmptyGroups(getState().editorTabGroups ?? [], d),
  });

  // Restore the previous tab session (paths and group metadata only) once the
  // workspace is known. Files are re-read from disk, so drafts never persist.
  const restoredSession = useRef(false);
  useEffect(() => {
    const workspaceTag = s.activeWorkspacePath;
    if (!workspaceTag || restoredSession.current) return;
    if ((getState().editorDocs ?? []).length > 0) { restoredSession.current = true; return; }
    restoredSession.current = true;
    const session = readTabSession();
    if (!session || session.workspaceTag !== workspaceTag || session.docs.length === 0) return;
    let cancelled = false;
    (async () => {
      let restored: DocRec[] = [];
      for (const meta of session.docs) {
        try {
          const exact = await cmd.fileText(meta.path);
          const opened = openDocument(restored, meta.path, exact.content);
          restored = opened.docs.map((item) => item.path === meta.path
            ? { ...item, tabName: meta.tabName, tabColor: meta.tabColor ?? null, groupId: meta.groupId ?? null }
            : item);
        } catch {
          // A file that vanished since the last session is skipped quietly.
        }
      }
      if (cancelled || restored.length === 0) return;
      const groups = pruneEmptyGroups(session.groups, restored);
      const activePath = restored.some((doc) => doc.path === session.activePath) ? session.activePath : restored[restored.length - 1].path;
      setState({ editorDocs: restored, editorActivePath: activePath, editorWorkspaceTag: workspaceTag, editorTabGroups: groups });
    })();
    return () => { cancelled = true; };
  }, [s.activeWorkspacePath]);

  // Persist tab metadata whenever the session changes.
  useEffect(() => {
    const workspaceTag = s.activeWorkspacePath;
    if (!workspaceTag || s.editorWorkspaceTag !== workspaceTag) return;
    writeTabSession({
      version: 1,
      workspaceTag,
      activePath: active,
      docs: docs.map((doc) => ({
        path: doc.path,
        tabName: doc.tabName,
        tabColor: doc.tabColor ?? null,
        groupId: doc.groupId ?? null,
      })),
      groups: tabGroups,
    });
  }, [s.activeWorkspacePath, s.editorWorkspaceTag, active, docs, tabGroups]);

  /**
   * Activate an already-open document. Always reads the CURRENT store rather
   * than a `docs` value captured at render time: a click can arrive before the
   * deferred render that carries the newest draft, and writing a stale array
   * back would silently revert text the user just typed.
   */
  const activateOpenDoc = (path: string): boolean => {
    const current = getState().editorDocs ?? [];
    if (!current.some((d) => d.path === path)) return false;
    setDocs(current, path);
    clearPreview();
    return true;
  };

  // One preview controller for this surface. Reads go through the Tauri command
  // only; a response for a selection/workspace that is no longer current is
  // dropped inside the controller.
  const previewRef = useRef<PreviewController | null>(null);
  if (!previewRef.current) {
    previewRef.current = createPreviewController({
      read: (path, offset) => cmd.filePreview(path, offset),
      onState: (state) => {
        if (state.workspace !== getState().activeWorkspacePath) return;
        setPreviewPath(state.path);
        setPreview(state.data);
        setPreviewError(state.error);
        setPreviewLoading(state.loading);
      },
    });
  }
  const previewCtl = previewRef.current;

  const clearPreview = () => {
    previewCtl.cancel();
    setPreviewPath("");
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(false);
  };

  // A workspace switch invalidates every open document (their canonical paths
  // would silently point into another tree) and every cached preview.
  useEffect(() => {
    if (s.editorWorkspaceTag !== null && s.activeWorkspacePath !== s.editorWorkspaceTag) {
      setState({ editorDocs: [], editorActivePath: "", editorWorkspaceTag: null, editorTabGroups: [] });
      clearPreview();
      setSelectedPath("");
      setMenu(null);
    }
    previewCtl.invalidateAll();
  }, [s.activeWorkspacePath, s.editorWorkspaceTag]);

  // Workspace binding: clear the previous tree IMMEDIATELY (never leave another
  // workspace's paths clickable during a slow/failed load), then load the root
  // under a fresh generation.
  useEffect(() => {
    treeGen.current += 1;
    const generation = treeGen.current;
    setRoots([]);
    setRootMeta(null);
    setTreeError(null);
    setLoadingDirs([]);
    setFocusPath("");
    setSelectedPath("");
    setMenu(null);
    clearPreview();
    rowRefs.current.clear();
    // Reconciliation state is app-session scoped, not ref scoped: a verified
    // change that arrives while the Files surface is unmounted (the user is in
    // chat) must still be reconciled when they come back. Seeding from the
    // store keeps already-handled changes from replaying, while changes seen
    // for the first time are processed by the effect below.
    handledChanges.current = new Set(s.agentHandledKeys ?? []);
    warnedDocPaths.current.clear();
    setAgentChanged({});
    const workspace = s.activeWorkspacePath;
    if (!workspace) { setTreeStatus("idle"); return; }
    setTreeStatus("loading");
    (async () => {
      try {
        const listing = await cmd.tree("");
        if (generation !== treeGen.current) return;
        setRoots(nodesFromEntries(listing.entries));
        setRootMeta(listingMeta(listing));
        setTreeStatus("ready");
      } catch (error) {
        if (generation !== treeGen.current) return;
        setTreeError(String(error));
        setTreeStatus("error");
      }
    })();
  }, [s.activeWorkspacePath]);

  // Explorer width: restored once from settings, then kept in sync with a
  // resized window. The persisted value is clamped again on read, because
  // another window size may have been used when it was written.
  useEffect(() => {
    if (widthInitialized.current || !s.settings) return;
    widthInitialized.current = true;
    setExplorerWidth(normalizeStoredSplitWidth(s.settings.explorer_width));
  }, [s.settings]);

  useEffect(() => {
    const element = rootRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setContainerWidth(element.clientWidth));
    observer.observe(element);
    setContainerWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  const bounds = splitBounds(containerWidth || 760);
  const paneWidth = clampSplitWidth(explorerWidth, bounds);

  const persistWidth = (width: number) => {
    const settings = getState().settings;
    if (!settings) return;
    const next = clampSplitWidth(width);
    if (settings.explorer_width === next) return;
    // Only the width changes: every other setting is sent back untouched.
    cmd.settingsSet({ ...settings, explorer_width: next })
      .then((saved) => setState({ settings: saved }))
      .catch((error) => toast("warn", `Could not remember the explorer width: ${String(error)}`));
  };

  // Refresh re-walks the root AND every successfully expanded directory in
  // parent-first order, merging each listing back into the same tree. Expanded
  // folders stay open, the active preview/documents are untouched, and a
  // failure is reported instead of silently collapsing or resetting the view.
  // It is also one of the events that invalidates cached previews: a refresh is
  // an explicit request for current disk state.
  const refreshTree = async () => {
    if (!s.activeWorkspacePath) return;
    const generation = ++treeGen.current;
    const paths = expandedDirPaths(roots);
    setTreeStatus("loading");
    setTreeError(null);
    setLoadingDirs([]);
    previewCtl.invalidateAll();
    if (previewPath) previewCtl.select(s.activeWorkspacePath, previewPath);
    try {
      let next: TreeNode[] = [];
      let meta: TreeMeta | null = null;
      for (const dirPath of paths) {
        const listing = await cmd.tree(dirPath);
        if (generation !== treeGen.current) return;
        next = applyListing(next, listing);
        if (!dirPath) meta = listingMeta(listing);
      }
      if (generation !== treeGen.current) return;
      setRoots(next);
      setRootMeta(meta);
      setTreeStatus("ready");
    } catch (error) {
      if (generation !== treeGen.current) return;
      // Keep the current tree visible; the banner states the failure honestly.
      setTreeError(String(error));
      setTreeStatus("error");
    }
  };

  // CP6: reconcile VERIFIED agent writes. Each accepted change
  //   • marks its row (full workspace-relative path, so two files with the
  //     same basename stay distinct),
  //   • refreshes only the deepest expanded directory that contains it — no
  //     polling and no full-tree reload,
  //   • reloads an open CLEAN tab from disk, while a dirty draft is preserved
  //     untouched and flagged for the existing conflict-review path,
  //   • drops the cached preview for that path (3Q-2b), so the pane can never
  //     keep showing the pre-change contents.
  useEffect(() => {
    const workspace = s.activeWorkspacePath;
    if (!workspace) return;
    const fresh = (s.agentChanges ?? []).filter(
      (change) => change.workspace === workspace && !handledChanges.current.has(change.key),
    );
    if (!fresh.length) return;
    fresh.forEach((change) => handledChanges.current.add(change.key));
    // Persist the handled keys in the session store so unmounting the Files
    // surface does not discard them (and a later remount can process only the
    // changes that arrived while it was away).
    const handledKeys = [...new Set([
      ...(getState().agentHandledKeys ?? []),
      ...fresh.map((change) => change.key),
    ])].slice(-500);
    setState({ agentHandledKeys: handledKeys });

    setAgentChanged((previous) => {
      const next = { ...previous };
      for (const change of fresh) {
        next[change.path] = { title: changeSummary(change), at: change.at };
      }
      return next;
    });

    const dirs = new Set(fresh.map((change) => refreshDirFor(change.path, expandedDirPaths(roots))));
    const stillThisWorkspace = () => getState().activeWorkspacePath === workspace;
    void (async () => {
      for (const dir of dirs) {
        try {
          const listing = await cmd.tree(dir);
          // A workspace switch invalidates the result completely. A manual
          // refresh of the SAME workspace is not stale data, so it must not
          // cause the verified change to be dropped.
          if (!stillThisWorkspace()) return;
          setRoots((previous) => mergeListing(previous, listing));
          if (!dir) setRootMeta(listingMeta(listing));
        } catch (error) {
          if (!stillThisWorkspace()) return;
          toast(
            "warn",
            `Could not refresh ${dir || "the workspace"} after an agent change: ${String(error)}`,
          );
        }
      }
    })();

    // A verified write makes any cached preview of that path stale. The
    // controller re-reads it only when it is the file currently on screen.
    for (const change of fresh) previewCtl.invalidate(workspace, change.path);

    const paths = new Set(fresh.map((change) => change.path));
    void (async () => {
      for (const path of paths) {
        if (!stillThisWorkspace()) return;
        const open = (getState().editorDocs ?? []).some((doc) => doc.path === path);
        // No open tab: the explorer refresh plus the preview invalidation above
        // is the whole job.
        if (!open) continue;
        let diskText: string;
        try {
          const text = await cmd.fileText(path);
          diskText = String(text?.content ?? "");
        } catch (error) {
          if (!warnedDocPaths.current.has(path)) {
            warnedDocPaths.current.add(path);
            toast(
              "warn",
              `${path} was deleted or became unreadable after an agent change; your open draft was kept. ${String(error)}`,
            );
          }
          continue;
        }
        const result = reconcileDocsAfterExternalWrite(
          getState().editorDocs ?? [],
          path,
          diskText,
        );
        if (result.reloaded) {
          setState({ editorDocs: result.docs });
        } else if (result.conflict && !warnedDocPaths.current.has(path)) {
          warnedDocPaths.current.add(path);
          toast(
            "warn",
            `${path} changed on disk by the agent. Your unsaved draft was kept; saving will show the new baseline for review.`,
          );
        }
      }
    })();
  }, [s.agentChangeTick, s.activeWorkspacePath]);

  /** The editor tab that is selected right now, if any (the post-close target). */
  const activeTabElement = () =>
    document.querySelector<HTMLElement>(`[role="tab"][aria-selected="true"]`);

  // Runs after every commit and only when a close asked for a focus move, so it
  // cannot steal focus during unrelated background updates.
  useEffect(() => {
    const ask = pendingFocus.current;
    if (!ask) return;
    pendingFocus.current = null;
    const target = ask();
    if (isUsableFocusTarget(target)) target.focus();
  });

  /**
   * After a confirmed close the originating tab is gone, so focus goes to the
   * tab that is now active; when the last tab closed there is no tab left and
   * the editor's empty state takes it.
   */
  const focusAfterTabClose = () => {
    pendingFocus.current = () => activeTabElement()
      ?? document.querySelector<HTMLElement>(".fw-empty-target")
      ?? document.querySelector<HTMLElement>(".fw-editor");
  };

  const requestCloseDocument = (path: string) => {
    const doc = docs.find((d) => d.path === path);
    if (!doc) return;
    if (!docDirty(doc)) {
      const left = docs.filter((d) => d.path !== path);
      const nextActive = closeDocument(docs, path);
      setDocs(left, nextActive);
      setConfirmClose(null);
      focusAfterTabClose();
      return;
    }
    closeOpener.current = document.activeElement;
    setConfirmClose(path);
  };

  // Escape closes the preview first and only then tabs (with dirty
  // protection). When a review (diffEntry) or the settings modal owns the
  // screen, tab handling stands down entirely.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Another screen (review diff / settings) owns the keyboard right now.
      if (s.diffEntry || s.settingsOpen) return;
      if (event.key === "Escape" && !confirmClose) {
        if (menu) { event.preventDefault(); setMenu(null); return; }
        if (previewPath) { event.preventDefault(); clearPreview(); }
        else if (editorOpen && active) { event.preventDefault(); requestCloseDocument(active); }
        return;
      }
      const action = tabKeyAction(event, editorOpen && !confirmClose);
      if (!action) return;
      event.preventDefault();
      if (action === "close-active") requestCloseDocument(active);
      else setDocs(docs, cycleActive(docs, active, action === "cycle-next" ? "next" : "prev"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [docs, active, editorOpen, previewPath, confirmClose, menu, s.diffEntry, s.settingsOpen]);

  const workspace = s.activeWorkspacePath;

  /** Single click: select the row and preview a file inline (never a modal). */
  const selectNode = (node: TreeNode) => {
    setFocusPath(node.path);
    setSelectedPath(node.path);
    setMenu(null);
    if (node.dir || !workspace) return;
    // An open document is already available in the editor pane; selecting it
    // shows that tab instead of a separate preview of the same path.
    if (activateOpenDoc(node.path)) return;
    // The preview is not the editor; do not keep reporting a caret that is no
    // longer on screen.
    setState({ editorCursor: null });
    previewCtl.select(workspace, node.path);
  };

  /** Double click / Enter: open (or focus) the file in an editor tab. */
  const openInEditor = async (path: string) => {
    if (!path) return;
    setSelectedPath(path);
    if (activateOpenDoc(path)) return;
    if (openingEditor) return;
    setOpeningEditor(true);
    setLoadingPath(path);
    try {
      const exact = await cmd.fileText(path);
      // Refuses to exceed MAX_DOCS; the error surfaces as a normal toast.
      const opened = openDocument(getState().editorDocs ?? [], path, exact.content);
      setState({ editorWorkspaceTag: workspace });
      setDocs(opened.docs, opened.active);
      clearPreview();
    } catch (error) {
      toast("error", String(error));
    } finally {
      setOpeningEditor(false);
      setLoadingPath(null);
    }
  };

  const renameFile = async (path: string, nextName: string) => {
    if (!workspace || renameBusy) return;
    const open = (getState().editorDocs ?? []).find((doc) => doc.path === path);
    if (open && docDirty(open)) {
      toast("warn", "Save or discard your changes before renaming this file.");
      return;
    }
    setRenameBusy(true);
    try {
      const result = await cmd.fileRename(path, nextName);
      // A renamed path can no longer identify an open tab. Close the clean tab
      // and let the user reopen the file at its new name.
      const current = getState().editorDocs ?? [];
      if (current.some((doc) => doc.path === path)) {
        const remaining = current.filter((doc) => doc.path !== path);
        const activePath = getState().editorActivePath;
        setState({
          editorDocs: remaining,
          editorActivePath: activePath === path ? (remaining[remaining.length - 1]?.path ?? "") : activePath,
          editorTabGroups: pruneEmptyGroups(getState().editorTabGroups ?? [], remaining),
        });
      }
      clearPreview();
      setSelectedPath(result.path);
      setRenameTarget(null);
      try {
        const parent = docDir(result.path);
        const listing = await cmd.tree(parent);
        setRoots((previous) => mergeListing(previous, listing));
        if (!parent) setRootMeta(listingMeta(listing));
      } catch (error) {
        toast("warn", `The file was renamed, but the explorer could not refresh: ${String(error)}`);
      }
      if (getState().activeWorkspacePath === workspace) previewCtl.select(workspace, result.path);
      toast("success", `Renamed ${result.from} to ${result.path}.`);
    } catch (error) {
      toast("error", `Could not rename the file: ${String(error)}`);
    } finally {
      setRenameBusy(false);
    }
  };

  const copyPath = async (path: string, absolute: boolean) => {
    const text = absolute ? absoluteWorkspacePath(workspace ?? "", path) : path;
    try {
      await navigator.clipboard.writeText(text);
      toast("success", `Copied ${absolute ? "absolute" : "relative"} path: ${text}`);
    } catch (error) {
      toast("warn", `Could not copy the path: ${String(error)}`);
    }
    setMenu(null);
  };

  // Sharing a selected-but-unopened file reads DISK text and labels the
  // attachment "on-disk"; an open document keeps sharing its current draft.
  const shareFileFromDisk = async (path: string) => {
    if (!workspace) return;
    try {
      const text = await cmd.fileText(path);
      const built = buildEditorContext({
        workspace,
        path,
        draft: String(text?.content ?? ""),
        original: String(text?.content ?? ""),
        origin: "disk",
      });
      if ("error" in built) { toast("warn", built.error); return; }
      const result = addEditorContext(getState().editorContexts ?? [], built.item);
      if (result.error) { toast("warn", result.error); return; }
      setState({ editorContexts: result.items, view: "chat" });
      toast(
        "info",
        `${result.replaced ? "Updated" : "Added"} ${built.item.path} to this prompt's editor context (on disk). Review or remove it before sending.`,
      );
    } catch (error) {
      toast("error", `Could not read ${path}: ${String(error)}`);
    }
  };

  // CP9: explicit sharing of the CURRENT draft (never a disk re-read), with a
  // live selection becoming a bounded line range when one exists.
  const shareEditorWithAgent = async () => {
    if (!activeDoc || !workspace) return;
    try {
      const root = findEditorRoot(activeDoc.path, document);
      const selection = await captureEditorSelection(activeDoc.path, activeDoc.draft, root);
      const built = buildEditorContext({
        workspace,
        path: activeDoc.path,
        draft: activeDoc.draft,
        original: activeDoc.original,
        selection,
        origin: "draft",
      });
      if ("error" in built) { toast("warn", built.error); return; }
      const result = addEditorContext(getState().editorContexts ?? [], built.item);
      if (result.error) { toast("warn", result.error); return; }
      setState({ editorContexts: result.items, view: "chat" });
      toast(
        "info",
        `${result.replaced ? "Updated" : "Added"} ${built.item.path} to this prompt's editor context. Review or remove it before sending.`,
      );
    } catch (error) {
      toast("error", `Could not read the editor selection: ${String(error)}`);
    }
  };

  /** Header share: draft when the selection is an open document, else disk. */
  const shareSelection = async () => {
    if (selectedPath && docs.some((d) => d.path === selectedPath)) {
      setDocs(docs, selectedPath);
      await shareEditorWithAgent();
      return;
    }
    if (selectedPath) { await shareFileFromDisk(selectedPath); return; }
    if (activeDoc) await shareEditorWithAgent();
  };

  const saveDoc = (doc: DocRec) => {
    if (!doc) return;
    const blocked = editBlockReason(doc.original, doc.draft);
    if (blocked) { toast("error", blocked); return; }
    const path = doc.path;
    const next = doc.draft;
    // Checkpoint 4: the review carries the Save conflict-reload path. On an
    // "apply" the backend re-verifies the on-disk baseline (optimistic
    // concurrency, checked inside ui_file_save); a conflict keeps the review
    // open, rebases the diff onto the newest disk contents and keeps the
    // unsaved draft for a fresh review.
    const applyChange = async () => {
      // The baseline must be the document's CURRENT diff base: after a conflict
      // rebase, re-applying validates against the reloaded on-disk contents.
      const current = (getState().editorDocs ?? []).find((d) => d.path === path);
      try {
        await cmd.fileSave(path, next, current?.original ?? doc.original);
      } catch (error) {
        // Invoke rejections arrive as plain strings; stubs and other layers
        // may hand over an Error object. Match the marker in either shape.
        const text = error instanceof Error ? error.message : String(error);
        if (!text.startsWith(SAVE_CONFLICT_PREFIX)) throw error;
        // Conflict recovery: reload the latest disk bytes, rebase THIS
        // document's diff base onto them (the draft survives untouched) and
        // rebuild the review against the fresh baseline.
        const latest = await cmd.fileText(path);
        const rebased = docsAfterConflictRebase(getState().editorDocs ?? [], path, String(latest?.content ?? ""));
        const entry = getState().diffEntry;
        const freshPreview = entry?.preview
          ? { ...entry.preview, old: String(latest?.content ?? ""), new: next, apply: entry.preview.apply }
          : entry?.preview;
        setState({ editorDocs: rebased, ...(entry?.preview ? { diffEntry: { ...entry, preview: freshPreview } } : {}) });
        throw new Error(
          `${path} changed on disk since review started. The diff now shows your draft against the latest file — check it and apply again.`,
        );
      }
      const updated = docsAfterSave(getState().editorDocs ?? [], path, next);
      setState({ editorDocs: updated });
      // The saved bytes are now the truth: drop the cached preview for this
      // path (and refresh it if it is the file on screen).
      previewCtl.invalidate(getState().activeWorkspacePath ?? "", path);
      toast("success", `Saved ${path}`);
    };
    // The diff is the approval gate: ui_file_save runs only from Apply below.
    // The closure keeps (path, captured draft) together, so the result is
    // routed to exactly this document no matter which tab is active later.
    setState({
      diffEntry: {
        taskId: "",
        entryId: -1,
        preview: {
          path,
          old: doc.original,
          new: next,
          apply: applyChange,
        },
      },
    });
  };

  const toggle = async (node: TreeNode) => {
    if (!node.dir) {
      await openInEditor(node.path);
      return;
    }
    // Load children lazily on first expand; a failed attempt leaves
    // `children` undefined (with the error kept on the row), so the next click
    // is a retry instead of a dead end.
    if (node.children === undefined) {
      if (loadingDirs.includes(node.path)) return;
      const generation = treeGen.current;
      setLoadingDirs((prev) => [...prev, node.path]);
      try {
        const listing = await cmd.tree(node.path);
        if (generation !== treeGen.current) return; // workspace switch/refresh won
        setRoots((prev) => applyListing(prev, listing));
      } catch (error) {
        if (generation !== treeGen.current) return;
        setRoots((prev) => setNodeError(prev, node.path, String(error)));
        toast("error", String(error));
      } finally {
        setLoadingDirs((prev) => prev.filter((path) => path !== node.path));
      }
      return;
    }
    setRoots((prev) => replaceNode(prev, node.path, (current) => ({ ...current, open: !current.open, error: undefined })));
  };

  const focusRow = (path: string) => {
    setFocusPath(path);
    rowRefs.current.get(path)?.focus();
  };

  // Roving-tabindex tree keyboard model (CP5) with the 3Q-2b split:
  // arrows move selection, Right expands or enters, Left collapses or moves to
  // the parent, Enter opens in the editor, Space toggles the inline preview.
  const onTreeKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    const rowElement = target?.closest?.(".ft-row") as HTMLElement | null;
    if (!rowElement) return;
    const rows = visibleRows(filteredRoots);
    // Use the focused row itself, not the focusPath state: a key press can
    // arrive in the same tick as focus moved (before that state re-renders),
    // and acting on the previously focused row would expand/activate the
    // wrong node.
    const current = rowElement.getAttribute("data-path") || focusPath || rows[0]?.node.path || "";
    if (event.key === "F10" && event.shiftKey) {
      event.preventDefault();
      const rect = rowElement.getBoundingClientRect();
      const node = rows.find((row) => row.node.path === current)?.node;
      if (node && !node.dir) openMenu(node.path, rect.left + 12, rect.bottom);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      const node = rows.find((row) => row.node.path === current)?.node;
      if (!node) return;
      event.preventDefault();
      setSelectedPath(node.path);
      if (node.dir) { void toggle(node); return; }
      if (event.key === "Enter") void openInEditor(node.path);
      else if (previewPath === node.path) clearPreview();
      else if (workspace) previewCtl.select(workspace, node.path);
      return;
    }
    const action = treeKeyAction(rows, current, event.key);
    if (!action) return;
    event.preventDefault();
    if (action.kind === "focus") {
      setSelectedPath(action.path);
      const node = rows.find((row) => row.node.path === action.path)?.node;
      if (node && !node.dir && workspace) previewCtl.select(workspace, node.path);
      focusRow(action.path);
      return;
    }
    if (action.kind === "collapse") {
      setRoots((prev) => replaceNode(prev, action.node.path, (node) => ({ ...node, open: false })));
      return;
    }
    if (action.kind === "expand") { setSelectedPath(action.node.path); void toggle(action.node); return; }
    setSelectedPath(action.node.path);
    void toggle(action.node);
  };

  const openMenu = (path: string, x: number, y: number) => {
    setSelectedPath(path);
    setMenu({ path, x, y });
  };

  const runMenuAction = async (action: FileMenuAction) => {
    const path = menu?.path;
    if (!path) return;
    setMenu(null);
    if (action === "open") { await openInEditor(path); return; }
    if (action === "preview") {
      if (previewPath === path) clearPreview();
      else if (workspace) previewCtl.select(workspace, path);
      return;
    }
    if (action === "rename") { setRenameTarget(path); return; }
    if (action === "copy-relative") { await copyPath(path, false); return; }
    if (action === "copy-absolute") { await copyPath(path, true); return; }
    if (action === "share") { await shareFileFromDisk(path); return; }
  };

  // Keep exactly one tab stop even when a refresh removes the focused path:
  // a roving tabindex that points at a vanished row would strand keyboard
  // users outside the tree.
  const filteredRoots = filter.trim() ? filterTree(roots, filter) : roots;
  const rowsForFocus = visibleRows(filteredRoots);
  const focusableRowPath = rowsForFocus.some((row) => row.node.path === focusPath)
    ? focusPath
    : (rowsForFocus[0]?.node.path ?? "");
  const menuItems = fileMenuItems();
  const actionPath = selectedPath || active;
  const previewShown = !!previewPath;
  const rootName = workspaceName(workspace) ?? "Workspace";
  const shownPath = previewShown ? previewPath : active || selectedPath;
  const breadcrumbs = [rootName, ...(shownPath ? shownPath.split(/[\\/]/).filter(Boolean) : [])];
  // The explorer column already animates its width (styles.css, 140ms); the
  // rail only needs to change visibility, never remount the editor.
  const showExplorer = (visible: boolean) => setShow(visible);
  // Switching activity only ever changes the section and, if the panel is
  // closed, opens it. The collapse control above toggles `show` alone, so the
  // two jobs cannot overlap.
  const openSection = (next: ActivitySection) => {
    setSection(next);
    setShow(true);
  };
  // Real change signal for the Source Control badge: verified agent writes in
  // this workspace, not a fabricated dirty marker.
  const changeCount = Object.keys(agentChanged).length;
  const loadedFileCount = rowsForFocus.filter((row) => !row.node.dir).length;
  const activeIsDirty = !!activeDoc && docDirty(activeDoc);

  const pane = previewShown
    ? <PreviewPane
        path={previewPath}
        preview={preview}
        loading={previewLoading}
        error={previewError}
        dirtyDraft={selectedDirty}
        onPaged={(offset) => {
          if (workspace) void previewCtl.load(workspace, previewPath, offset);
        }} />
    : null;

  return (
    <div class={`filetree file-workspace ${show ? "" : "collapsed"}`} ref={rootRef}>
      <div class={`fw-explorer${show ? "" : " is-collapsed"}`} style={`width: ${show ? paneWidth : 44}px`}>
        {/* Activity bar. One control per job: the top control owns ONLY the
            panel's visibility, the activities own ONLY which panel is showing,
            the gear at the bottom opens Editor Settings. No two buttons share
            an action, and the selected activity survives collapsing. */}
        <div class="fw-rail" role="toolbar" aria-orientation="vertical" aria-label="Editor activity bar">
          <button
            type="button"
            class="fw-rail-btn fw-rail-expand"
            title={show ? "Hide explorer panel" : "Show explorer panel"}
            aria-label={show ? "Hide explorer panel" : "Show explorer panel"}
            aria-expanded={show}
            aria-controls="fw-explorer-panel"
            onClick={() => showExplorer(!show)}
          ><Icon name={show ? "panel-left-close" : "panel-left-open"} size={16} /></button>
          <span class="fw-rail-rule" aria-hidden="true" />
          <RailActivity id="explorer" label={`Explorer — ${rootName}`} icon="files" active={section === "explorer"} onSelect={() => openSection("explorer")} />
          <RailActivity id="search" label="Search project files" icon="search" active={section === "search"} onSelect={() => openSection("search")} />
          <RailActivity id="scm" label="Source control — checkpoints and changed files" icon="git-branch" active={section === "scm"} badge={changeCount} onSelect={() => openSection("scm")} />
          <RailActivity id="extensions" label="Extensions and skills (opens Tools)" icon="blocks" active={false} onSelect={() => setState({ view: "marketplace" })} />
          <span class="fw-rail-spacer" aria-hidden="true" />
          <button
            type="button"
            class="fw-rail-btn fw-rail-settings"
            title="Editor settings"
            aria-label="Open editor settings"
            aria-haspopup="dialog"
            onClick={() => setEditorSettingsOpen(true)}
          ><Icon name="settings" size={17} /></button>
        </div>
        {show ? (
          <div class="fw-explorer-panel" id="fw-explorer-panel">
            <div class="fw-explorer-head">
              <div class="fw-explorer-title">
                <strong>{section === "explorer" ? "Explorer" : section === "search" ? "Search" : "Source control"}</strong>
                {section === "explorer" ? <span title={workspace ?? undefined}>{rootName}</span> : null}
              </div>
              {section === "explorer" ? <div class="fw-explorer-actions ft-head-actions">
                <button class="ghost icon-button" title={
                  selectedDoc
                    ? `Share ${selectedPath} with the agent (current editor draft)`
                    : selectedPath
                      ? `Share ${selectedPath} with the agent (on-disk contents)`
                      : "Share the active editor with the agent (selection, or whole file when nothing is selected)"
                }
                  aria-label={selectedPath ? `Share ${selectedPath} with agent` : `Share ${active} with agent`}
                  disabled={!selectedPath && !activeDoc}
                  onClick={() => void shareSelection()}><Icon name="code" size={15} /></button>
                <button class="ghost icon-button" title={treeStatus === "loading" ? "Refreshing…" : "Refresh (keeps expanded folders)"}
                  aria-label="Refresh file tree" aria-busy={treeStatus === "loading"}
                  disabled={treeStatus === "loading" || !workspace}
                  onClick={() => void refreshTree()}><Icon name="refresh" size={15} /></button>
                <button class="ghost icon-button" title="File actions for the selected file" aria-label="File actions"
                  disabled={!actionPath}
                  onClick={(event: MouseEvent) => {
                    if (!actionPath) return;
                    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                    openMenu(actionPath, Math.max(8, rect.right - 210), rect.bottom + 6);
                  }}><Icon name="more" size={15} /></button>
              </div> : null}
            </div>
            {section === "search" ? <ProjectSearch onOpen={(path) => void openInEditor(path)} /> : null}
            {section === "scm" ? <div class="fw-scp"><p class="fw-scp-intro">Verified agent writes in this workspace, plus the git-backed checkpoints Neelima keeps for it.</p><Checkpoints defaultOpen /></div> : null}
            {section === "explorer" ? (
              <>
                <label class="fw-tree-filter">
              <Icon name="search" size={13} />
              <input
                type="search"
                value={filter}
                placeholder="Filter loaded files"
                aria-label="Filter loaded files"
                spellcheck={false}
                onInput={(event: any) => setFilter(event.currentTarget.value)}
              />
              {filter ? <button type="button" class="ghost icon-button fw-filter-clear" aria-label="Clear file filter" onClick={() => setFilter("")}><Icon name="close" size={12} /></button> : null}
            </label>
            <div class="ft-body" role="tree" aria-label="Workspace files" aria-busy={treeStatus === "loading" || undefined}
              onKeyDown={onTreeKeyDown}>
              {!workspace ? <EmptyState class="ft-empty ft-empty-state" title="No workspace open" /> : null}
              {workspace && treeStatus === "loading" && roots.length === 0
                ? <Loading class="ft-loading" label="Loading workspace…" />
                : null}
              {workspace && treeStatus === "ready" && roots.length === 0
                ? <EmptyState class="ft-empty ft-empty-state" title="This workspace is empty" />
                : null}
              {filter && workspace && roots.length > 0 && filteredRoots.length === 0
                ? <div class="ft-empty"><p>No loaded file matches “{filter}”.</p><button class="ghost" onClick={() => setFilter("")}>Clear filter</button></div>
                : null}
              {treeStatus === "error" && treeError ? (
                <div class="ft-error" role="alert">
                  <span>{treeError}</span>
                  <button class="ghost" onClick={() => void refreshTree()}>Retry</button>
                </div>
              ) : null}
              {rootMeta ? (() => {
                const notice = listingNotice(rootMeta);
                return notice ? <div class="ft-note" role="status">{notice}</div> : null;
              })() : null}
              {filteredRoots.map((n) => <NodeView key={n.path} node={n} depth={0} onToggle={toggle} loadingPath={loadingPath}
                loadingDirs={loadingDirs}
                focusablePath={focusableRowPath}
                onFocusPath={setFocusPath}
                onRowRef={(path, element) => { if (element) rowRefs.current.set(path, element); else rowRefs.current.delete(path); }}
                selectedPath={selectedPath}
                activeDocPath={active}
                previewPath={previewPath}
                dirtyPaths={dirtyPaths}
                onSelect={selectNode}
                onOpen={(path) => void openInEditor(path)}
                onMenu={openMenu}
                agentChanged={agentChanged} />)}
            </div>
            <div class="fw-explorer-foot">
              <span>{loadedFileCount} loaded {loadedFileCount === 1 ? "file" : "files"}</span>
              {docs.length ? <span>{docs.length} open</span> : null}
            </div>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      {show ? <button type="button" class="fw-mobile-scrim" aria-label="Close file explorer" onClick={() => showExplorer(false)} /> : null}
      {show ? (
        <SplitPane width={paneWidth} bounds={bounds} label="Resize file explorer"
          defaultWidth={clampSplitWidth(SPLIT_DEFAULT_WIDTH, bounds)}
          onWidth={setExplorerWidth} onCommit={persistWidth} />
      ) : null}
      <section class={`fw-editor ${previewShown ? "fw-previewing" : ""}`} aria-label="File workspace" tabIndex={-1}>
        <div class="fw-editor-bar">
          <button type="button" class="ghost icon-button fw-mobile-files" aria-label="Show file explorer" title="Show file explorer" onClick={() => showExplorer(true)}>
            <Icon name="folder" size={16} />
          </button>
          <nav class="fw-breadcrumbs" aria-label="Current file path" title={shownPath || workspace || undefined}>
            {breadcrumbs.map((part, index) => (
              <span class="fw-crumb" key={`${part}-${index}`}>
                {index ? <Icon name="chevron-right" size={11} /> : null}
                <span class={index === breadcrumbs.length - 1 ? "fw-crumb-current" : undefined}>{part}</span>
              </span>
            ))}
          </nav>
          <div class={`fw-editor-actions${previewShown ? " file-preview-actions" : ""}`}>
            {previewShown ? (
              <>
                <button class="btn-yes" onClick={() => void openInEditor(previewPath)} disabled={previewLoading || !preview}><Icon name="edit" size={14} /> Open in editor</button>
                <button class="btn-no" onClick={() => void shareFileFromDisk(previewPath)} disabled={!preview}><Icon name="send" size={14} /> Share with chat</button>
                <button class="ghost" onClick={() => setRenameTarget(previewPath)} disabled={previewLoading || !preview}><Icon name="edit" size={14} /> Rename</button>
                <button class="ghost" onClick={() => void copyPath(previewPath, true)}><Icon name="copy" size={14} /> Copy path</button>
                <button class="ghost icon-button" aria-label="Close preview" title="Close preview" onClick={clearPreview}><Icon name="close" size={15} /></button>
              </>
            ) : editorOpen && activeDoc ? (
              <>
                <button class="ghost" onClick={() => void shareEditorWithAgent()}><Icon name="send" size={14} /> Share</button>
                <button class="ghost" onClick={() => setRenameTarget(activeDoc.path)}><Icon name="edit" size={14} /> Rename</button>
                <button class="btn-yes" onClick={() => saveDoc(activeDoc)} disabled={!docDirty(activeDoc)}><Icon name="save" size={14} /> Review &amp; save</button>
                <button class="btn-no" aria-label="Close all open documents"
                  title={`Close all ${docs.length} document${docs.length > 1 ? "s" : ""}${docs.some(docDirty) ? " — unsaved changes will be confirmed" : ""}`}
                  onClick={() => {
                    const firstDirty = docs.find(docDirty);
                    if (firstDirty) { closeOpener.current = document.activeElement; setConfirmClose(firstDirty.path); return; }
                    // Clean close-all: unmounting disposes every view.
                    setState({ editorDocs: [], editorActivePath: "", editorWorkspaceTag: null, editorTabGroups: [], editorCursor: null });
                    clearPreview();
                  }}><Icon name="close" size={14} /> Close all</button>
              </>
            ) : null}
            <button
              class={`ghost icon-button fw-inspector-toggle${inspectorOpen ? " active" : ""}`}
              aria-label={inspectorOpen ? "Hide file inspector" : "Show file inspector"}
              aria-pressed={inspectorOpen}
              title={inspectorOpen ? "Hide inspector" : "Show inspector"}
              onClick={() => setInspectorOpen(!inspectorOpen)}
            ><Icon name="layers" size={15} /></button>
          </div>
        </div>
        {shownPath ? (
          <div class="fw-file-strip fw-editor-title">
            <span class={`fw-file-badge kind-${fileKind(shownPath)}`} aria-hidden="true">{fileBadge(shownPath)}</span>
            <div class="fw-file-strip-copy">
              <strong>{docName(shownPath)}</strong>
              <span title={shownPath}>{shownPath}</span>
            </div>
            <span class="fp-badge">{previewShown ? "on disk · read-only preview" : activeIsDirty ? "Editable · unsaved draft" : "Editable"}</span>
            {previewShown && preview ? <span class="fw-file-meta">{preview.size_bytes.toLocaleString()} bytes</span> : null}
            {!previewShown && activeDoc ? <span class="fw-file-meta">{activeIsDirty ? "Unsaved changes" : "Saved"}</span> : null}
            {selectedDirty && previewShown ? <span class="fp-badge fp-badge-warn">unsaved draft open</span> : null}
          </div>
        ) : null}
        {editorOpen ? <div class="fw-tabs"><Tabs ariaLabel="Open documents" active={active}
          groups={tabGroups}
          items={docs.map((d) => {
            const group = d.groupId ? tabGroups.find((g) => g.id === d.groupId) ?? null : null;
            return {
              id: d.path,
              label: tabDisplayName(d),
              fileName: docName(d.path),
              customLabel: d.tabName ?? "",
              title: d.path,
              dirty: docDirty(d),
              color: normalizeTabColor(d.tabColor ?? group?.color ?? null),
              group: group ? { id: group.id, name: group.name, color: group.color, collapsed: group.collapsed === true } : null,
              meta: tabPreviewMeta(d),
            };
          })}
          onActivate={(p) => { setSelectedPath(p); activateOpenDoc(p); }}
          onClose={requestCloseDocument}
          onRenameTab={(p, name) => setState({ editorDocs: setTabName(getState().editorDocs ?? [], p, name) })}
          onSetTabColor={(p, color) => setState({ editorDocs: setTabColor(getState().editorDocs ?? [], p, color) })}
          onAssignTabGroup={(p, groupId) => {
            const nextDocs = assignTabGroup(getState().editorDocs ?? [], p, groupId);
            setState({
              editorDocs: nextDocs,
              editorTabGroups: pruneEmptyGroups(getState().editorTabGroups ?? [], nextDocs),
            });
          }}
          onToggleGroup={(groupId, collapsed) => setState({
            editorTabGroups: setTabGroupCollapsed(getState().editorTabGroups ?? [], groupId, collapsed),
          })}
          onReorderTab={(fromId, targetId, place) => {
            const currentDocs = getState().editorDocs ?? [];
            const target = currentDocs.find((doc) => doc.path === targetId);
            if (!target) return;
            const moved = reorderTabs(currentDocs, fromId, targetId, place);
            const nextDocs = assignTabGroup(moved, fromId, target.groupId ?? null);
            setState({
              editorDocs: nextDocs,
              editorTabGroups: pruneEmptyGroups(getState().editorTabGroups ?? [], nextDocs),
            });
          }}
          onCreateGroup={(p, name, color) => {
            const created = createTabGroup(getState().editorTabGroups ?? [], name, color);
            if (!created) {
              toast("warn", "Enter a group name first. Up to 8 groups can be open.");
              return;
            }
            setState({
              editorTabGroups: created.groups,
              editorDocs: assignTabGroup(getState().editorDocs ?? [], p, created.group.id),
            });
          }}
          onRenameGroup={(groupId, name) => setState({ editorTabGroups: renameTabGroup(getState().editorTabGroups ?? [], groupId, name) })}
          onSetGroupColor={(groupId, color) => setState({ editorTabGroups: setTabGroupColor(getState().editorTabGroups ?? [], groupId, color) })}
          onDeleteGroup={(groupId) => {
            const next = removeTabGroup(getState().editorTabGroups ?? [], getState().editorDocs ?? [], groupId);
            setState({ editorTabGroups: next.groups, editorDocs: next.docs });
          }} /></div> : null}
        {pane}
        {editorOpen ? (
          <div class="doc-editors" style={`${previewShown ? "display:none;" : ""}--editor-font-size:${editorPrefs.font_size}px`}>
            {docs.map((d) => <DocEditor key={d.path} doc={d} visible={!previewShown && d.path === active} onSave={saveDoc}
              wordWrap={editorPrefs.word_wrap} lineNumbers={editorPrefs.line_numbers} />)}
          </div>
        ) : null}
        {!editorOpen && !previewShown ? (
          // Focusable so closing the last tab has a deliberate, named destination
          // instead of dropping focus on document.body.
          <div class="fw-empty-target fw-start" tabIndex={-1}>
            <div class="fw-start-icon" aria-hidden="true"><Icon name="code" size={26} /></div>
            <h3>No file open</h3>
            <p>Single-click previews the on-disk file. Double-click, press Enter, or use Open in editor to start an editable tab.</p>
            <div class="fw-start-actions">
              <button class="btn-quiet" onClick={() => void refreshTree()} disabled={!workspace || treeStatus === "loading"}><Icon name="refresh" size={13} /> Refresh</button>
              <button class="btn-quiet" onClick={() => setState({ terminalOpen: true })}><Icon name="terminal" size={13} /> Show terminal</button>
            </div>
            <dl class="fw-start-facts">
              <div><dt>Workspace</dt><dd title={workspace ?? undefined}>{rootName}</dd></div>
              <div><dt>Loaded files</dt><dd>{loadedFileCount}</dd></div>
              <div><dt>Open editors</dt><dd>{docs.length}</dd></div>
            </dl>
            <p class="fw-empty-hint">Arrow keys move · the right arrow expands a folder · Space previews · Shift+F10 opens the file menu</p>
          </div>
        ) : null}
      </section>
      {inspectorOpen ? <aside class="fw-inspector" aria-label="File inspector">
        <div class="fw-inspector-head">
          <strong>Inspector</strong>
          <button class="ghost icon-button" aria-label="Close inspector" title="Close inspector" onClick={() => setInspectorOpen(false)}><Icon name="close" size={14} /></button>
        </div>
        <section class="fw-inspector-section">
          <h5>Selection</h5>
          {shownPath ? (
            <>
              <div class="fw-inspector-file">
                <span class={`fw-file-badge kind-${fileKind(shownPath)}`} aria-hidden="true">{fileBadge(shownPath)}</span>
                <strong title={shownPath}>{docName(shownPath)}</strong>
              </div>
              <p class="fw-inspector-path" title={shownPath}>{shownPath}</p>
              <dl class="fw-inspector-facts">
                <div><dt>Type</dt><dd>{previewShown ? "Preview" : "Editor draft"}</dd></div>
                <div><dt>Access</dt><dd>{previewShown ? "Read-only" : "Review before write"}</dd></div>
                {previewShown && preview ? <div><dt>Size</dt><dd>{preview.size_bytes.toLocaleString()} B</dd></div> : null}
                {!previewShown && activeDoc ? <div><dt>Characters</dt><dd>{activeDoc.draft.length.toLocaleString()}</dd></div> : null}
                <div><dt>State</dt><dd>{previewShown ? (selectedDirty ? "Disk + unsaved draft" : "On disk") : activeIsDirty ? "Unsaved" : "Saved"}</dd></div>
              </dl>
            </>
          ) : <p class="fw-inspector-empty">Select a file in the explorer to inspect its type, size and save state.</p>}
        </section>
        <section class="fw-inspector-section">
          <h5>Open editors</h5>
          {docs.length ? <ul class="fw-inspector-list">
            {docs.map((d) => <li key={d.path}>
              <button class={`fw-inspector-doc${d.path === active && !previewShown ? " active" : ""}`} title={d.path} onClick={() => { setSelectedPath(d.path); activateOpenDoc(d.path); }}>
                <span>{docName(d.path)}</span>
                {docDirty(d) ? <span class="fw-inspector-dot" aria-label="Unsaved changes">•</span> : null}
              </button>
            </li>)}
          </ul> : <p class="fw-inspector-empty">No editor tabs are open.</p>}
        </section>
        <section class="fw-inspector-section">
          <h5>Workspace</h5>
          <p class="fw-inspector-path" title={workspace ?? undefined}>{workspace ?? "No project folder selected"}</p>
          <dl class="fw-inspector-facts">
            <div><dt>Loaded files</dt><dd>{loadedFileCount}</dd></div>
            <div><dt>Tree state</dt><dd>{treeStatus === "loading" ? "Loading" : treeStatus === "error" ? "Failed" : treeStatus === "ready" ? "Ready" : "Idle"}</dd></div>
          </dl>
        </section>
      </aside> : null}
      {menu ? <FileContextMenu x={menu.x} y={menu.y} items={menuItems}
        onPick={(action) => void runMenuAction(action)}
        onClose={() => setMenu(null)} /> : null}
      {renameTarget ? <RenameDialog path={renameTarget} busy={renameBusy}
        onCancel={() => { if (!renameBusy) setRenameTarget(null); }}
        onRename={(name) => void renameFile(renameTarget, name)} /> : null}
      <EditorSettingsDialog open={editorSettingsOpen} onClose={() => setEditorSettingsOpen(false)} />
      {confirmClose ? <CloseConfirm
        docs={docs} path={confirmClose}
        onCancel={() => {
          const opener = closeOpener.current;
          closeOpener.current = null;
          setConfirmClose(null);
          // Cancelling keeps the document, so focus returns to what asked to
          // close it (the tab, its ×, the Close all button or the editor).
          pendingFocus.current = () => restoreFocus(opener, [activeTabElement]);
        }}
        onDiscard={() => {
          const left = docs.filter((d) => d.path !== confirmClose);
          const nextActive = closeDocument(docs, confirmClose);
          closeOpener.current = null;
          setDocs(left, nextActive);
          setConfirmClose(null);
          focusAfterTabClose();
        }}
        onReview={() => {
          const d = docs.find((x) => x.path === confirmClose);
          closeOpener.current = null;
          if (d) saveDoc(d);
          setConfirmClose(null);
        }} /> : null}
    </div>
  );
}

function previewMark(path: string) {
  const name = docName(path);
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && dot < name.length - 1 ? name.slice(dot + 1) : "txt";
  return ext.slice(0, 3).toUpperCase();
}

/** Inline, read-only preview of the ON-DISK file. Replaces the old modal: it
 *  lives in the editor pane, so the explorer stays visible and selection is
 *  never hidden behind an overlay. The pane cannot write: it has no save path,
 *  and "Open in editor" is the only route into an editable document. */
function PreviewPane(props: {
  path: string;
  preview: FilePreview | null;
  loading: boolean;
  error: string | null;
  dirtyDraft: boolean;
  onPaged: (offset: number) => void;
}) {
  return (
    <div class="file-preview-pane" aria-label={`Preview of ${props.path}`}>
      <header class="file-preview-head">
        <div class="fp-title">
          <span class="fp-name-row">
            <span class={`fp-mark kind-${fileKind(props.path)}`} aria-hidden="true">{previewMark(props.path)}</span>
            <strong>{docName(props.path)}</strong>
            {props.dirtyDraft ? <span class="fp-badge fp-badge-warn">unsaved draft open in a tab</span> : null}
          </span>
          <small title={props.path}>
            {props.preview ? `${props.preview.size_bytes.toLocaleString()} bytes${props.preview.has_more ? " · paged, more below" : " · whole file"} · ` : ""}
            on disk
          </small>
        </div>
        <span class="fp-preview-mode">Read-only preview</span>
      </header>
      {props.loading ? (
        <div class="file-preview-loading" role="status" aria-busy="true">
          <span class="fp-loading-bar" aria-hidden="true" />
          Loading preview…
        </div>
      ) : null}
      {!props.loading && props.preview ? <PlainPreview preview={props.preview} previewError={props.error} onPaged={props.onPaged} /> : null}
      {!props.loading && !props.preview && props.error ? (
        <p class="file-preview-error" role="status"><Icon name="alert" size={15} /> {props.error}</p>
      ) : null}
    </div>
  );
}

function FileContextMenu(props: { x: number; y: number; items: ReturnType<typeof fileMenuItems>; onPick: (a: FileMenuAction) => void; onClose: () => void }) {
  const iconFor: Record<FileMenuAction, IconName> = {
    open: "file", preview: "search", rename: "more", "copy-relative": "code", "copy-absolute": "folder", share: "send",
  };
  return <ContextMenu
    x={props.x}
    y={props.y}
    label="File actions"
    class="ft-menu"
    items={props.items.map((item) => ({
      id: item.id,
      label: item.label,
      icon: <Icon name={iconFor[item.id]} size={15} />,
      section: item.id === props.items[0]?.id ? "Workspace actions" : undefined,
      onSelect: () => props.onPick(item.id),
    }))}
    onClose={props.onClose}
  />;
}

function RenameDialog(props: { path: string; busy: boolean; onCancel: () => void; onRename: (name: string) => void }) {
  const [name, setName] = useState(docName(props.path));
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) { setError("Enter a file name."); return; }
    if (trimmed === docName(props.path)) { setError("Enter a different name."); return; }
    if (trimmed === "." || trimmed === "..") { setError("That is not a file name."); return; }
    if (trimmed.length > 255) { setError("Use 255 characters or fewer."); return; }
    if (/[\\/<>:"|?*]/.test(trimmed) || /[\u0000-\u001f\u007f]/.test(trimmed)) {
      setError("Remove characters that are not allowed in a file name.");
      return;
    }
    if (trimmed.endsWith(".")) { setError("A file name cannot end with a dot."); return; }
    setError(null);
    props.onRename(trimmed);
  };
  return (
    <div class="modal-backdrop" onClick={(event: MouseEvent) => { if (event.target === event.currentTarget && !props.busy) props.onCancel(); }}>
      <section
        class="modal rename-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-title"
        aria-busy={props.busy || undefined}
        onClick={(event: MouseEvent) => event.stopPropagation()}
        onKeyDown={(event: KeyboardEvent) => {
          event.stopPropagation();
          if (event.key === "Escape" && !props.busy) { event.preventDefault(); props.onCancel(); }
          if (event.key === "Enter" && !props.busy) { event.preventDefault(); submit(); }
        }}
      >
        <h2 id="rename-title">Rename file</h2>
        <p class="rename-copy">Change the name of <code>{props.path}</code>. The file stays in the same folder and its contents are not changed.</p>
        <label class="rename-field">New file name
          <input
            ref={input}
            aria-label="New file name"
            spellcheck={false}
            value={name}
            disabled={props.busy}
            onInput={(event: any) => { setName(event.currentTarget.value); setError(null); }}
          />
        </label>
        {error ? <p class="rename-error" role="alert">{error}</p> : null}
        <div class="diff-actions rename-actions">
          <button class="btn-no" disabled={props.busy} onClick={props.onCancel}>Cancel</button>
          <button class="btn-yes" disabled={props.busy || !name.trim()} onClick={submit}>{props.busy ? "Renaming…" : "Rename file"}</button>
        </div>
      </section>
    </div>
  );
}

/** One mounted editor per open document; only the active one is visible.
 * Unmounting a document's block destroys its view (clean disposal, no
 * orphans); switching tabs just toggles visibility, preserving the view's
 * own cursor/selection/scroll. A preview does NOT unmount these: it hides the
 * container, so every draft and every view state survives while browsing. */
function DocEditor(props: { doc: DocRec; visible: boolean; wordWrap?: boolean; lineNumbers?: boolean; onSave: (doc: DocRec) => void }) {
  return (
    <div class="doc-editor" data-doc-path={props.doc.path} style={props.visible ? "display:flex" : "display:none"} aria-hidden={props.visible ? undefined : "true"}>
      <EditorSlot path={props.doc.path} value={props.doc.draft} visible={props.visible}
        dirty={docDirty(props.doc)}
        wordWrap={props.wordWrap}
        lineNumbers={props.lineNumbers}
        onSave={() => props.onSave(props.doc)}
        onInput={(text: string) => {
          setState((st) => ({ editorDocs: (st.editorDocs ?? []).map((d) => (d.path === props.doc.path ? { ...d, draft: text } : d)) }));
        }}
        onCursor={(position) => {
          if (!props.visible) return;
          setState({ editorCursor: { path: props.doc.path, ...position } });
        }} />
      <footer class="file-preview-foot">
        <span>{editStatus(props.doc.original, props.doc.draft)} · saving writes after you review the diff</span>
      </footer>
    </div>
  );
}

function PlainPreview(props: { preview: FilePreview; previewError: string | null; onPaged: (offset: number) => void }) {
  const { preview, previewError, onPaged } = props;
  const lines = preview.content.length ? preview.content.split("\n") : [];
  const first = preview.offset + 1;
  const last = preview.offset + lines.length;
  const paged = preview.size_bytes > 30 * 1024 || preview.offset > 0 || preview.has_more;
  return <>
    {lines.length === 0 ? (
      <p class="file-preview-empty">This file is empty (0 bytes).</p>
    ) : (
      /* Line numbers are painted with a pseudo-element from data-n, so they are
         never part of the selectable text or of textContent. */
      <div class="file-preview-content" role="region" aria-label="File contents" tabIndex={0}>
        {lines.map((line, index) => (
          <div class="pv-line" data-n={first + index} key={index}>
            <span class="pv-t">{line.length ? line : " "}</span>
          </div>
        ))}
      </div>
    )}
    {previewError ? <p class="file-preview-error" role="status">{previewError}</p> : null}
    <footer class="file-preview-foot">
      <span>
        {lines.length
          ? `Lines ${first.toLocaleString()}–${last.toLocaleString()}${preview.has_more ? " · more below" : " · end of file"}`
          : "No content to page"}
        {` · up to ${preview.line_limit} lines per page · content capped at 30 KB`}
      </span>
      {paged ? (
        <>
          <button class="btn-no" disabled={preview.offset === 0} onClick={() => onPaged(Math.max(0, preview.offset - preview.line_limit))}>Previous</button>
          <button class="btn-no" disabled={!preview.has_more} onClick={() => onPaged(preview.offset + preview.line_limit)}>Next</button>
        </>
      ) : null}
    </footer>
  </>;
}

/** Unsaved-close confirmation, in-app (shared modal markup — no
 * window.confirm). Cancel keeps editing, Review & save first opens the existing
 * diff gate, Discard is explicit. */
function CloseConfirm(props: { docs: DocRec[]; path: string; onCancel: () => void; onDiscard: () => void; onReview: () => void }) {
  const doc = props.docs.find((d) => d.path === props.path);
  const box = useRef<HTMLElement | null>(null);
  // Focus enters on the safe choice, so the trap below has something to hold.
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(".diff-actions .btn-no")?.focus();
  }, []);
  if (!doc) return null;
  return (
    <div class="modal-backdrop" role="presentation">
      <section
        class="modal editor-close-confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ecc-title"
        ref={box}
        onKeyDown={(event: KeyboardEvent) => trapTab(event, box.current)}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="modal-head"><h2 id="ecc-title">Discard unsaved changes?</h2></div>
        <p>{docName(doc.path)} ({doc.path}) has changes that were not reviewed or saved. Closing the tab discards the draft; the file on disk stays untouched.</p>
        <div class="diff-actions">
          <button class="btn-no" onClick={props.onCancel}>Cancel</button>
          <button class="btn-no" onClick={props.onReview} title="Open the review diff for this document">Review &amp; save first</button>
          <button class="ghost danger" onClick={props.onDiscard}>Discard changes</button>
        </div>
      </section>
    </div>
  );
}

/**
 * Lazy editor slot — one per document; the component stays mounted while the
 * tab is open (even when hidden). CodeMirror + language packs load in their
 * own chunk(s) on first use. The plain textarea stays as the fallback if the
 * chunk ever fails to load; it remains fully subject to the same rules
 * (value comes from the caller's draft; saving flows through the review
 * gate), so no alternative save route exists either way.
 */
function EditorSlot(props: {
  path: string;
  value: string;
  visible: boolean;
  dirty?: boolean;
  wordWrap?: boolean;
  lineNumbers?: boolean;
  onSave?: () => void;
  onInput: (text: string) => void;
  onCursor?: (position: { line: number; column: number }) => void;
}) {
  const [EditorComponent, setEditorComponent] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    import("./NativeEditor").then((m: { NativeEditor: any }) => {
      if (alive) setEditorComponent(() => m.NativeEditor);
    }).catch(() => {
      if (alive) setFailed(true);
    });
    return () => { alive = false; };
  }, []);
  if (EditorComponent) return <EditorComponent path={props.path} value={props.value} visible={props.visible} dirty={props.dirty}
    wordWrap={props.wordWrap} lineNumbers={props.lineNumbers}
    onSave={props.onSave} onInput={props.onInput} onCursor={props.onCursor} />;
  if (failed) return (
    <textarea class="file-editor" aria-label={`Editing ${props.path}`} spellcheck={false} value={props.value}
      onInput={(event) => props.onInput((event.currentTarget as HTMLTextAreaElement).value)} />
  );
  return (
    <div class="file-editor-host file-editor-loading" aria-label={`Loading editor for ${props.path}`}>
      <Loading label="Loading editor…" />
    </div>
  );
}

function NodeView(props: {
  node: TreeNode;
  depth: number;
  onToggle: (n: TreeNode) => void;
  loadingPath: string | null;
  loadingDirs: string[];
  selectedPath: string;
  activeDocPath: string;
  previewPath: string;
  dirtyPaths: string[];
  focusablePath: string;
  onFocusPath: (path: string) => void;
  onRowRef: (path: string, element: HTMLDivElement | null) => void;
  onSelect: (n: TreeNode) => void;
  onOpen: (path: string) => void;
  onMenu: (path: string, x: number, y: number) => void;
  agentChanged: Record<string, { title: string; at: number }>;
}) {
  const { node, depth, onToggle, loadingPath, loadingDirs, selectedPath, activeDocPath, previewPath, dirtyPaths, focusablePath, onFocusPath, onRowRef, onSelect, onOpen, onMenu, agentChanged } = props;
  const open = !!node.open && !!node.children;
  const dirty = dirtyPaths.includes(node.path);
  const agent = agentChanged[node.path];
  const busy = loadingDirs.includes(node.path);
  const selected = selectedPath === node.path;
  const isActiveDoc = !!activeDocPath && activeDocPath === node.path;
  const isPreviewed = !!previewPath && previewPath === node.path;
  const notice = open ? listingNotice({ truncated: !!node.truncated, limit: node.limit ?? 0, unreadable: node.unreadable ?? 0 }) : null;
  return (
    <>
      <div class={`ft-row ${selected ? "ft-row-selected" : ""} ${isActiveDoc ? "ft-row-open" : ""} ${isPreviewed ? "ft-row-preview" : ""} ${dirty ? "ft-row-dirty" : ""} ${agent ? "ft-row-agent" : ""}`}
        role="treeitem" aria-level={depth + 1} data-path={node.path}
        aria-expanded={node.dir ? open : undefined}
        aria-selected={selected ? true : undefined}
        aria-current={isActiveDoc ? "true" : undefined}
        aria-busy={busy || undefined}
        tabIndex={focusablePath === node.path ? 0 : -1}
        ref={(element: HTMLDivElement | null) => onRowRef(node.path, element)}
        aria-label={node.dir ? `${open ? "Collapse" : "Expand"} ${node.name}` : `${node.path}${dirty ? " (unsaved changes)" : ""}${agent ? " (changed by the agent)" : ""}`}
        style={`padding-left: ${depth * 14 + 6}px`}
        onFocus={() => onFocusPath(node.path)}
        onClick={() => { onFocusPath(node.path); if (node.dir) void onToggle(node); else onSelect(node); }}
        onDblClick={() => { if (!node.dir) onOpen(node.path); }}
        onContextMenu={(event: MouseEvent) => {
          if (node.dir) return; // only file actions exist
          event.preventDefault();
          onMenu(node.path, event.clientX, event.clientY);
        }}>
        {node.dir ? <span class={`ft-caret ${open ? "ft-caret-open" : ""}`}><Icon name="chevron-right" size={13} /></span> : null}
        {node.dir
          ? <span class="ft-icon" aria-hidden="true"><Icon name="folder" size={13} /></span>
          : <span class={`ft-badge kind-${fileKind(node.path)}`} aria-hidden="true">{fileBadge(node.path)}</span>}
        <span class={`ft-name ${node.dir ? "ft-dir" : "ft-file"}`}>{node.name}</span>
        {dirty ? <span class="ft-dirty-dot" title="Unsaved changes">•</span> : null}
        {agent ? <span class="ft-agent-dot" title={agent.title} aria-label={agent.title}>◆</span> : null}
        {busy ? <small>Loading…</small> : loadingPath === node.path ? <small>Opening…</small> : null}
        {node.error ? <small class="ft-row-error" title={node.error}>Couldn’t load — retry</small> : null}
      </div>
      {open && node.children ? node.children.map((c) => <NodeView key={c.path} node={c} depth={depth + 1} onToggle={onToggle} loadingPath={loadingPath}
        loadingDirs={loadingDirs} selectedPath={selectedPath} activeDocPath={activeDocPath} previewPath={previewPath}
        dirtyPaths={dirtyPaths} focusablePath={focusablePath} onFocusPath={onFocusPath} onRowRef={onRowRef}
        onSelect={onSelect} onOpen={onOpen} onMenu={onMenu} agentChanged={agentChanged} />) : null}
      {open && node.children && notice ? (
        <div class="ft-note" role="status" style={`padding-left: ${(depth + 1) * 14 + 6}px`}>{notice}</div>
      ) : null}
    </>
  );
}

export default FileTree;
