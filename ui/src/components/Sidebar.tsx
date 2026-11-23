// Left sidebar: New task / Search / Automations / Plugin Marketplace /
// Projects (rename, remove, open-in-Explorer) / Tasks / Checkpoints / footer.
import { useEffect, useRef, useState } from "preact/hooks";
import { resetTask, setState, toast, useStore } from "../store";
import type { TaskMeta, WorkspaceEntry } from "../types";
import { cmd } from "../tauri";
import {
  DOCK_PANEL_WIDTH,
  RAIL_DOCK_WIDTH,
  railPanelTitle,
  railPresentation,
  type RailPanel,
  type RailPresentation,
} from "../shell";
import { Icon } from "./Icon";
import { ConfirmDialog } from "./ui";

function TaskItem({ t, onNavigate }: { t: TaskMeta; onNavigate?: () => void }) {
  const s = useStore();
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(t.title);
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string; danger?: boolean; confirmLabel?: string } | null>(null);
  const ask = (title: string, message: string, danger?: boolean, confirmLabel?: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message, danger, confirmLabel }));

  const open = async () => {
    try {
      const entries = await cmd.historyOpen(t.id);
      // Live command chunks belong to the previous session and are not part of
      // this persisted task's transcript; never show them as its output.
      setState({ entries, openTask: t, view: "chat", pendingCalls: [], taskId: null, commandChunks: {} });
      onNavigate?.();
    } catch (e) { toast("error", String(e)); }
  };

  const rename = async () => {
    setRenaming(false);
    const title = draft.trim();
    if (!title || title === t.title) return;
    try {
      await cmd.taskRename(t.id, title);
      const tl = await cmd.historyTasks();
      setState({ tasks: tl });
      toast("success", `Renamed to "${title}"`);
    } catch (e) { toast("error", String(e)); }
  };

  const remove = async () => {
    if (!(await ask(`Delete task "${t.title}"?`, "This permanently removes the task and its transcript. This cannot be undone.", true, "Delete task"))) return;
    try {
      await cmd.taskDelete(t.id);
      const tl = await cmd.historyTasks();
      setState({ tasks: tl });
      if (s.openTask?.id === t.id) setState({ openTask: null, entries: [], view: "chat" });
      toast("success", `Deleted "${t.title}"`);
    } catch (e) { toast("error", String(e)); }
  };

  return (
    <div class={`task-item ${menu ? "active" : ""}`}>
      {renaming ? (
        <input
          class="rename-input"
          value={draft}
          autoFocus
          onInput={(e: any) => setDraft(e.currentTarget.value)}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === "Enter") rename();
            if (e.key === "Escape") setRenaming(false);
          }}
          onBlur={rename}
        />
      ) : (
        <>
          <button class="ti-open" onClick={open} title={t.title}>
            <span class="task-title">{t.title}</span>
            <span class="task-time">{relTime(t.started_ms)}</span>
          </button>
          <button class="ti-menu icon-button" title="Task options" aria-label={`Options for ${t.title}`} onClick={() => setMenu(!menu)}><Icon name="more" size={16} /></button>
        </>
      )}
      {menu ? (
        <div class="ti-menu-pop">
          <button onClick={() => { setMenu(false); setRenaming(true); }}>Rename</button>
          <button class="danger" onClick={remove}>Delete</button>
        </div>
      ) : null}
      {confirm && (
        <ConfirmDialog
          open
          title={confirm.title}
          message={confirm.message}
          danger={confirm.danger}
          confirmLabel={confirm.confirmLabel}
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
    </div>
  );
}

export function Sidebar() {
  const s = useStore();
  const [panel, setPanel] = useState<RailPanel | null>(null);
  const [presentation, setPresentation] = useState<RailPresentation>(() =>
    railPresentation(typeof window === "undefined" ? 0 : window.innerWidth)
  );
  const asideRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const docked = presentation === "dock";

  useEffect(() => {
    const onResize = () => setPresentation(railPresentation(window.innerWidth));
    window.addEventListener("resize", onResize);
    onResize();
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 3Q-4B follow-up: focus goes back on a microtask, not a frame callback. The
  // trigger lives in the rail and is never unmounted with the panel, so nothing
  // has to wait for layout — and a backgrounded window throttles
  // requestAnimationFrame, which would silently drop the restoration.
  const closePanel = (restoreFocus = true) => {
    const trigger = triggerRef.current;
    triggerRef.current = null;
    setPanel(null);
    if (restoreFocus && trigger) queueMicrotask(() => trigger.focus());
  };

  const togglePanel = (next: RailPanel, trigger: HTMLButtonElement) => {
    if (panel === next) {
      closePanel(true);
      return;
    }
    triggerRef.current = trigger;
    setPanel(next);
  };

  useEffect(() => {
    if (!panel) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closePanel(true);
    };
    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (!target || asideRef.current?.contains(target)) return;
      closePanel(true);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
    // closePanel reads live refs; the panel identity is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel]);

  const start = () => {
    closePanel(false);
    if (!s.activeWorkspacePath) {
      void addWorkspace();
      return;
    }
    resetTask();
  };

  const go = (view: "files" | "automations" | "marketplace") => {
    closePanel(false);
    setState({ view });
  };

  return (
    <aside
      ref={asideRef}
      class={`sidebar${docked && panel ? " rail-docked" : ""}`}
      style={docked && panel ? `width:${RAIL_DOCK_WIDTH}px; min-width:${RAIL_DOCK_WIDTH}px` : undefined}
    >
      <div class="rail-column">
        <nav class="rail-nav" aria-label="Main navigation">
          <button class="rail-button rail-logo" title="Neelima home" aria-label="Neelima home" onClick={start}>
            <span class="rail-logo-mark">N</span>
            <span class="rail-label">Home</span>
          </button>
          <button class="rail-button rail-new" title={s.activeWorkspacePath ? "Select a new project folder" : "Select a project folder"} aria-label="Select project folder" onClick={() => void addWorkspace()}>
            <Icon name="folder" />
            <span class="rail-label">Project</span>
          </button>
          <button
            class={`rail-button ${s.view === "provider" ? "active" : ""}`}
            title="Provider sign-in / Browse"
            aria-label="Provider sign-in"
            aria-current={s.view === "provider" ? "page" : undefined}
            onClick={() => { setPanel(null); setState({ view: "provider", providerAuthOpen: false }); }}
          >
            <Icon name="compass" />
            <span class="rail-label">Browser</span>
          </button>
          <button
            class={`rail-button ${s.view === "search" ? "active" : ""}`}
            title="Search"
            aria-label="Search"
            aria-current={s.view === "search" ? "page" : undefined}
            onClick={() => { setPanel(null); setState({ view: "search" }); }}
          >
            <Icon name="search" />
            <span class="rail-label">Search</span>
          </button>
          <button
            class={`rail-button ${panel === "tools" ? "active" : ""}`}
            title="Tools and files"
            aria-label="Tools and files"
            aria-expanded={panel === "tools"}
            aria-controls="rail-panel"
            onClick={(event) => togglePanel("tools", event.currentTarget)}
          >
            <Icon name="grid" />
            <span class="rail-label">Tools</span>
          </button>
          <button
            class={`rail-button ${panel === "history" ? "active" : ""}`}
            title="Projects and recent tasks"
            aria-label="Projects and recent tasks"
            aria-expanded={panel === "history"}
            aria-controls="rail-panel"
            onClick={(event) => togglePanel("history", event.currentTarget)}
          >
            <Icon name="history" />
            <span class="rail-label">Tasks</span>
          </button>
        </nav>
        {/* Settings lives at the bottom-left, separated from the primary nav
            (rail-bottom is pushed down by margin-top:auto in styles.css). */}
        <div class="rail-bottom">
          <button class={`rail-button rail-settings ${s.settingsOpen ? "active" : ""}`} title="Settings" aria-label="Open Settings" aria-expanded={s.settingsOpen} onClick={() => { setPanel(null); setState({ settingsOpen: true }); }}>
            <Icon name="settings" size={19} />
            <span class="rail-label">Settings</span>
          </button>
        </div>
      </div>
      {panel && !docked ? <div class="rail-scrim" aria-hidden="true" onClick={() => closePanel(true)} /> : null}
      {panel ? (
        <div
          class="rail-popover"
          id="rail-panel"
          role="region"
          aria-label={railPanelTitle(panel)}
          style={docked ? `width:${DOCK_PANEL_WIDTH}px` : undefined}
        >
          <div class="rail-popover-head">
            <strong>{railPanelTitle(panel)}</strong>
            <button ref={closeRef} class="rail-close icon-button" aria-label="Close panel" onClick={() => closePanel(true)}><Icon name="close" size={16} /></button>
          </div>
          {panel === "history" ? (
            <>
              <div class="rail-popover-section">Projects</div>
              {s.workspaces.map((w) => <ProjectItem key={w.id} w={w} active={s.activeWorkspace === w.id} onNavigate={() => closePanel(false)} />)}
              <button class="rail-add" onClick={() => void addWorkspace()}><Icon name="add" size={16} /> Add project folder</button>
              <div class="rail-popover-section">Recent tasks</div>
              {s.tasks.length === 0 ? <div class="side-empty">No tasks yet</div> : null}
              {s.tasks.slice(0, 20).map((t) => <TaskItem key={t.id} t={t} onNavigate={() => closePanel(false)} />)}
              {s.activeWorkspacePath ? <Checkpoints /> : null}
            </>
          ) : (
            <>
              <button class="rail-action" onClick={() => go("files")}>Browse project files</button>
              <button class="rail-action" onClick={() => go("automations")}>Automations</button>
              <button class="rail-action" onClick={() => go("marketplace")}>Plugin marketplace</button>
            </>
          )}
        </div>
      ) : null}
    </aside>
  );
}

function ProjectItem({ w, active, onNavigate }: { w: WorkspaceEntry; active: boolean; onNavigate?: () => void }) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(w.name);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);

  // Folder options popover (3Q-4A): it had no menu semantics and no way out but
  // clicking an item, so Escape did nothing and screen readers saw plain
  // buttons. Escape now closes it and returns focus to the trigger, an outside
  // press dismisses it, and the items are roving menuitems.
  useEffect(() => {
    if (!menu) return;
    const popover = menuTrigger.current?.parentElement?.querySelector<HTMLElement>(".pi-menu-pop");
    // Focus after the commit settles: the popover is created by the same render
    // that flipped `menu`, and a focus issued before its nodes exist is a no-op.
    queueMicrotask(() => popover?.querySelector<HTMLElement>('[role="menuitem"]')?.focus());
    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (!target || popover?.contains(target) || menuTrigger.current?.contains(target)) return;
      setMenu(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menu]);

  // Keys are handled on the popover itself, not on document: the rail panel also
  // listens for Escape on document (to close the overlay), and a document-level
  // handler here would lose that race and dismiss the whole panel.
  const onMenuKeyDown = (event: KeyboardEvent) => {
    const box = event.currentTarget as HTMLElement | null;    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setMenu(false);
      queueMicrotask(() => menuTrigger.current?.focus());
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    const items = Array.from(box?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    if (items.length === 0) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0
      : event.key === "End" ? items.length - 1
      : event.key === "ArrowDown" ? (index < 0 ? 0 : (index + 1) % items.length)
      : (index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length);
    items[next].focus();
  };

  const open = async () => {
    try {
      await cmd.workspaceUse(w.id);
      setState({ activeWorkspace: w.id, activeWorkspacePath: w.path, view: "chat" });
      onNavigate?.();
    } catch (e) { toast("error", String(e)); }
  };

  const rename = async () => {
    setRenaming(false);
    const name = draft.trim();
    if (!name || name === w.name) return;
    try {
      await cmd.workspaceRename(w.id, name);
      const wl = await cmd.workspaceList();
      setState({ workspaces: wl.workspaces });
      toast("success", `Renamed to "${name}"`);
    } catch (e) { toast("error", String(e)); }
  };

  const remove = async () => {
    try {
      await cmd.workspaceRemove(w.id);
      const wl = await cmd.workspaceList();
      setState({
        workspaces: wl.workspaces,
        activeWorkspace: wl.active,
        activeWorkspacePath: wl.workspaces.find((x: any) => x.id === wl.active)?.path ?? null,
      });
      toast("success", `Removed "${w.name}" from the project list (files on disk untouched).`);
    } catch (e) { toast("error", String(e)); }
  };

  return (
    <div class={`project-item ${active ? "active" : ""}`}>
      {renaming ? (
        <input
          class="rename-input"
          value={draft}
          autoFocus
          onInput={(e: any) => setDraft(e.currentTarget.value)}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === "Enter") rename();
            if (e.key === "Escape") setRenaming(false);
          }}
          onBlur={rename}
        />
      ) : (
        <>
          <button class="pi-open" onClick={open} title={w.path}>
            <Icon name="folder" class="ic folder" size={16} />
            <span>{w.name}</span>
          </button>
          <button ref={menuTrigger} class="pi-menu icon-button" title="Folder options" aria-label={`Options for ${w.name}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more" size={16} /></button>
        </>
      )}
      {menu ? (
        <div class="pi-menu-pop" role="menu" aria-label={`Options for ${w.name}`} onKeyDown={onMenuKeyDown}>
          <button role="menuitem" onClick={() => { setMenu(false); setRenaming(true); }}>Rename</button>
          <button role="menuitem" onClick={async () => { setMenu(false); try { await cmd.workspaceOpenInExplorer(w.id); } catch (e) { toast("error", String(e)); } }}>Open in Explorer</button>
          <button role="menuitem" class="danger" onClick={remove}>Remove from list</button>
        </div>
      ) : null}
    </div>
  );
}

export async function addWorkspace() {
  const path = await cmd.pickWorkspace();
  if (!path) return;
  try {
    const r = await cmd.workspaceAdd(path);
    const wl = await cmd.workspaceList();
    const active = wl.workspaces.find((w: any) => w.id === wl.active);
    const settings = await cmd.settingsGet();
    setState({ workspaces: wl.workspaces, activeWorkspace: wl.active, activeWorkspacePath: active?.path ?? null, settings });
    toast("info", `Workspace: ${r.name}`);
  } catch (e) { toast("error", String(e)); }
}

function Checkpoints() {
  const [list, setList] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string } | null>(null);
  const ask = (title: string, message: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message }));

  const refresh = async () => {
    try { setList(await cmd.checkpoints()); } catch { /* workspace git missing */ }
  };

  useEffect(() => { if (open) refresh(); }, [open]);

  return (
    <>
      <div class="side-section cp-head">
        <span>Checkpoints</span>
        <button class="ghost icon-button" aria-label={open ? "Collapse checkpoints" : "Expand checkpoints"} onClick={() => setOpen(!open)}><Icon name="chevron" size={16} class={open ? "chevron-open" : ""} /></button>
      </div>
      {open ? (
        <div class="side-list checkpoints">
          {list.length === 0 ? <div class="side-empty">No checkpoints yet</div> : null}
          {list.slice(0, 12).map((c) => (
            <div class="cp-item" key={c.id}>
              <span class="cp-label" title={c.label}>{c.label || c.id}</span>
              <span class="cp-id">{c.id.slice(0, 7)}</span>
              <button class="ghost" title="Restore this snapshot" onClick={async () => {
                try {
                  const preview = await cmd.checkpointRestorePreview(c.id);
                  const skipped = preview.excluded?.length
                    ? `Not captured in this snapshot (generated or ignored): ${preview.excluded.join(", ")}\n\n`
                    : "";
                  const confirmed = await ask(
                    `Restore checkpoint ${c.id.slice(0, 7)}?`,
                    `Files in snapshot: ${preview.checkpoint_files}\n\n` +
                    `Currently tracked files to remove: ${preview.tracked_files_to_remove}\n\n` +
                    skipped +
                    "A backup checkpoint will be created first. New untracked files will be preserved."
                  );
                  if (!confirmed) return;
                  const result = await cmd.checkpointRestore(c.id);
                  toast("success", `Restored ${result.restored_files} files; removed ${result.removed_files}. Backup: ${result.backup_checkpoint.slice(0, 7)}.`);
                  refresh();
                } catch (e) { toast("error", String(e)); }
              }}>restore</button>
            </div>
          ))}
          <button class="project-item add" onClick={async () => {
            try {
              const created = await cmd.checkpointCreate("manual");
              await refresh();
              if (created?.excluded?.length) {
                toast("success", `Snapshot saved. Not captured: ${created.excluded.join(", ")}`);
              }
            } catch (e) { toast("error", String(e)); }
          }}>+ Snapshot now</button>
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
    </>
  );
}

function relTime(ms: number): string {
  const d = Date.now() - ms;
  const m = Math.floor(d / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

export default Sidebar;
