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
import { ContextMenu } from "./ContextMenu";
import { ConfirmDialog, SelectionIndicator } from "./ui";
import { LiquidGlassLayer } from "./LiquidGlassLayer";
import { usesAutoHideNavigation } from "../platform";
import { mayAutoHideNav, navHideDelayMs, nextRailRevealed } from "../navAutoHide";

function TaskItem({ t, onNavigate }: { t: TaskMeta; onNavigate?: () => void }) {
  const s = useStore();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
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
          <button ref={menuTrigger} class="ti-menu icon-button" title="Task options" aria-label={`Options for ${t.title}`} aria-haspopup="menu" aria-expanded={!!menu} onClick={(event) => {
            if (menu) { setMenu(null); return; }
            const rect = event.currentTarget.getBoundingClientRect();
            setMenu({ x: rect.left, y: rect.bottom });
          }}><Icon name="more" size={16} /></button>
        </>
      )}
      {menu ? <ContextMenu
        x={menu.x} y={menu.y} label={`Actions for ${t.title}`} class="task-actions-menu"
        returnFocus={() => menuTrigger.current}
        onClose={() => setMenu(null)}
        items={[
          { id: "rename", label: "Rename", section: "Task actions", icon: <Icon name="more" size={15} />, onSelect: () => { setMenu(null); setRenaming(true); } },
          { id: "delete", label: "Delete", icon: <Icon name="close" size={15} />, destructive: true, onSelect: () => { setMenu(null); void remove(); } },
        ]}
      /> : null}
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
  const navRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const docked = presentation === "dock";
  // The logo is the Home entry, so it needs the same selected treatment as
  // every other rail route. A history preview leaves the transcript readable
  // but is not Home; opening a task sets `openTask`.
  const homeActive = s.view === "chat" && !s.openTask;
  const collapsed = s.sidebarCollapsed === true;
  const collapseHydrated = useRef(false);

  // Restore the collapsed preference across restarts and save every change.
  useEffect(() => {
    try {
      if (globalThis.localStorage?.getItem("neelima.ui.sidebarCollapsed.v1") === "true") {
        setState({ sidebarCollapsed: true });
      }
    } catch { /* storage disabled */ }
  }, []);
  useEffect(() => {
    if (!collapseHydrated.current) { collapseHydrated.current = true; return; }
    try {
      globalThis.localStorage?.setItem("neelima.ui.sidebarCollapsed.v1", collapsed ? "true" : "false");
    } catch { /* storage disabled */ }
  }, [collapsed]);

  // Windows desktop keeps its navigation one pointer gesture from the window's
  // left edge; every other OS keeps the rail where it is. This is decided from
  // the runtime platform, so resizing the window can never switch it.
  const autoHide = usesAutoHideNavigation();
  // 0 means the user chose "Never"; a missing value is the documented default.
  const hideDelay = navHideDelayMs(s.settings?.nav_autohide_delay_ms);
  const [pinned, setPinned] = useState(() => s.settings?.nav_pinned === true);
  const [revealed, setRevealed] = useState(true);
  const [hovering, setHovering] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);

  useEffect(() => {
    setPinned(s.settings?.nav_pinned === true);
  }, [s.settings?.nav_pinned]);

  // Revealing is the only state change. Timer resets come from `hovering` and
  // `focusWithin` changing, so pointer/focus traffic never re-renders the rail.
  const reveal = () => setRevealed(true);

  // Idle hide. Any interaction bumps the tick or clears a block, which restarts
  // the delay; the timer re-checks the same predicate before it hides. The panel
  // and an open Settings dialog keep the rail visible without a timer at all.
  useEffect(() => {
    if (!autoHide || !revealed || hideDelay === 0) return;
    const blocked = {
      enabled: autoHide,
      pinned,
      hovering,
      focusWithin,
      panelOpen: !!panel,
      overlayOpen: s.settingsOpen,
    };
    if (!mayAutoHideNav(blocked)) return;
    const timer = window.setTimeout(() => {
      // Re-read the live blocks: the pointer can arrive during the delay.
      if (mayAutoHideNav({ ...blocked, hovering: hovering || asideRef.current?.matches(":hover") === true })) {
        setRevealed(false);
      }
    }, hideDelay);
    return () => window.clearTimeout(timer);
  }, [autoHide, revealed, pinned, hovering, focusWithin, panel, s.settingsOpen, hideDelay]);

  // Focus inside the rail blocks hiding (keyboard users must never lose the
  // control they are tabbing through), and a hidden rail leaves the tab order.
  useEffect(() => {
    const rail = asideRef.current;
    if (!rail) return;
    const onFocusIn = () => setFocusWithin(true);
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (!next || !rail.contains(next)) setFocusWithin(false);
    };
    rail.addEventListener("focusin", onFocusIn);
    rail.addEventListener("focusout", onFocusOut);
    return () => {
      rail.removeEventListener("focusin", onFocusIn);
      rail.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  // A hidden rail must not be reachable by pointer or Tab. `inert` does both;
  // the negative margin in the stylesheet is what hands the column back to the
  // shell, so the workspace expands instead of leaving a permanent gap.
  useEffect(() => {
    const rail = asideRef.current as (HTMLElement & { inert?: boolean }) | null;
    if (rail) rail.inert = autoHide && !revealed;
  }, [autoHide, revealed]);

  // One shared layout signal for the fixed footer: the rail owns whether the
  // navigation column exists, and #app carries the offset every fixed edge
  // reads. The rail itself sits inside .mode-coding-root, so the signal has to
  // go to the app root the stylesheet targets, not to the immediate parent.
  useEffect(() => {
    const root = (asideRef.current?.closest("#app") as HTMLElement | null) ?? asideRef.current?.parentElement;
    if (!root) return;
    root.dataset.navHidden = autoHide && !revealed ? "true" : "false";
    return () => { delete root.dataset.navHidden; };
  }, [autoHide, revealed]);

  // The status bar and other fixed edges follow the rail width, so the
  // collapsed state is published on #app the same way auto-hide is.
  useEffect(() => {
    const root = (asideRef.current?.closest("#app") as HTMLElement | null) ?? asideRef.current?.parentElement;
    if (!root) return;
    root.dataset.navCollapsed = collapsed ? "true" : "false";
    return () => { delete root.dataset.navCollapsed; };
  }, [collapsed]);

  // Ctrl+Shift+B always toggles the collapsed icon rail. On platforms without
  // auto-hide, Ctrl+B does the same; on auto-hide platforms Ctrl+B keeps its
  // existing reveal behaviour and moves focus to the first navigation item.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() !== "b") return;
      if (event.shiftKey || !autoHide) {
        event.preventDefault();
        setState((current) => ({ sidebarCollapsed: !(current.sidebarCollapsed === true) }));
        return;
      }
      event.preventDefault();
      setRevealed((current) => {
        const next = nextRailRevealed(current);
        if (next) {
          window.setTimeout(() => {
            const first = navRef.current?.querySelector<HTMLElement>(".rail-button");
            first?.focus();
          }, 40);
        }
        return next;
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [autoHide]);

  const togglePin = async () => {
    const next = !pinned;
    setPinned(next);
    if (next) setRevealed(true);
    if (!s.settings) return;
    try {
      const saved = await cmd.settingsSet({ ...s.settings, nav_pinned: next });
      setState({ settings: saved });
    } catch (error) {
      setPinned(!next);
      toast("error", `The navigation pin was not saved: ${String(error)}`);
    }
  };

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

  const toggleCollapsed = () => {
    const next = !collapsed;
    if (next) closePanel(false);
    setState({ sidebarCollapsed: next });
  };

  const start = () => {
    closePanel(false);
    // Home always returns to a fresh chat. Project selection belongs only to
    // the dedicated Project rail action, including when no folder is open.
    resetTask();
  };

  const go = (view: "files" | "automations" | "marketplace") => {
    closePanel(false);
    setState({ view });
  };

  return (
    <>
      {/* The window's own left edge, not the monitor's: 8px of invisible
          hover target that stays live while the rail is off-screen. Entering
          it also counts as hovering, so the rail cannot slide back out from
          under a pointer that is still parked on the edge. */}
      {autoHide ? <div
        class="rail-edge"
        aria-hidden="true"
        onPointerEnter={() => { setHovering(true); reveal(); }}
        onPointerLeave={() => setHovering(false)}
        onPointerDown={() => { setHovering(true); reveal(); }}
      /> : null}
      <aside
        ref={asideRef}
        class={`sidebar${docked && panel ? " rail-docked" : ""}${autoHide ? " rail-autohide" : ""}${autoHide && !revealed ? " rail-hidden" : ""}${collapsed ? " rail-collapsed" : ""}`}
        data-autohide={autoHide ? "on" : undefined}
        data-collapsed={collapsed ? "true" : "false"}
        data-revealed={autoHide ? (revealed ? "true" : "false") : undefined}
        style={docked && panel ? `width:${RAIL_DOCK_WIDTH}px; min-width:${RAIL_DOCK_WIDTH}px` : undefined}
        onPointerEnter={autoHide ? () => { setHovering(true); reveal(); } : undefined}
        onPointerLeave={autoHide ? () => setHovering(false) : undefined}
      >
      <LiquidGlassLayer theme={s.settings?.theme} />
      <div class="rail-column">
        <nav ref={navRef} class="rail-nav" aria-label="Main navigation">
          <SelectionIndicator
            container={navRef}
            selector=".rail-button.active"
            deps={[homeActive, panel, s.view, s.settingsOpen]}
          />
          <button
            class={`rail-button rail-logo${homeActive ? " active" : ""}`}
            title="Neelima home"
            aria-label="Neelima home"
            aria-current={homeActive ? "page" : undefined}
            onClick={start}
          >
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
            class={`rail-button ${panel === "tools" || s.view === "marketplace" ? "active" : ""}`}
            title="Tools and files"
            aria-label="Tools and files"
            aria-expanded={panel === "tools"}
            aria-controls="rail-panel"
            aria-current={s.view === "marketplace" && panel !== "tools" ? "page" : undefined}
            onClick={(event) => togglePanel("tools", event.currentTarget)}
          >
            <Icon name="grid" />
            <span class="rail-label">Tools</span>
          </button>
          <button
            class={`rail-button ${panel === "history" || s.view === "tasks" ? "active" : ""}`}
            title="Projects and recent tasks"
            aria-label="Projects and recent tasks"
            aria-expanded={panel === "history"}
            aria-controls="rail-panel"
            aria-current={s.view === "tasks" && panel !== "history" ? "page" : undefined}
            onClick={(event) => togglePanel("history", event.currentTarget)}
          >
            <Icon name="history" />
            <span class="rail-label">Tasks</span>
          </button>
        </nav>
        {/* The footer is its own rail region, visually separated from the
            primary navigation just as the titlebar is separated from content. */}
        <footer class="rail-footer" aria-label="Footer navigation">
          <div class="rail-bottom">
          <button
            class={`rail-button rail-collapse${collapsed ? " active" : ""}`}
            title={collapsed ? "Expand sidebar (Ctrl+Shift+B)" : "Collapse sidebar (Ctrl+Shift+B)"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-pressed={collapsed}
            onClick={toggleCollapsed}
          >
            <Icon name={collapsed ? "panel-left-open" : "panel-left-close"} size={19} />
            <span class="rail-label">{collapsed ? "Expand" : "Collapse"}</span>
          </button>
          {autoHide ? (
            <button
              class={`rail-button rail-pin${pinned ? " active" : ""}`}
              title={pinned ? "Unpin navigation (allow it to auto-hide)" : "Pin navigation (keep it visible)"}
              aria-label={pinned ? "Unpin navigation" : "Pin navigation"}
              aria-pressed={pinned}
              onClick={() => void togglePin()}
            >
              <Icon name={pinned ? "pin" : "pin-off"} size={17} />
              <span class="rail-label">{pinned ? "Pinned" : "Pin"}</span>
            </button>
          ) : null}
          <button class={`rail-button rail-settings ${s.settingsOpen ? "active" : ""}`} title="Settings (application)" aria-label="Open Settings" aria-expanded={s.settingsOpen} onClick={() => { setPanel(null); setState({ settingsOpen: true }); }}>
            <Icon name="settings" size={19} />
            <span class="rail-label">Settings</span>
          </button>
          </div>
        </footer>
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
              <button class="rail-action rail-view-all" onClick={() => { closePanel(false); setState({ view: "tasks" }); }}>
                View all tasks <Icon name="arrow-up-right" size={13} />
              </button>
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
    </>
  );
}

function ProjectItem({ w, active, onNavigate }: { w: WorkspaceEntry; active: boolean; onNavigate?: () => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(w.name);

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
          <button ref={menuTrigger} class="pi-menu icon-button" title="Folder options" aria-label={`Options for ${w.name}`} aria-haspopup="menu" aria-expanded={!!menu} onClick={(event) => {
            if (menu) { setMenu(null); return; }
            const rect = event.currentTarget.getBoundingClientRect();
            setMenu({ x: rect.left, y: rect.bottom });
          }}><Icon name="more" size={16} /></button>
        </>
      )}
      {menu ? <ContextMenu
        x={menu.x} y={menu.y} label={`Options for ${w.name}`} class="folder-actions-menu"
        returnFocus={() => menuTrigger.current}
        onClose={() => setMenu(null)}
        items={[
          { id: "rename", label: "Rename", section: "Workspace actions", icon: <Icon name="more" size={15} />, onSelect: () => { setMenu(null); setRenaming(true); } },
          { id: "explorer", label: "Open in Explorer", icon: <Icon name="folder" size={15} />, onSelect: async () => { setMenu(null); try { await cmd.workspaceOpenInExplorer(w.id); } catch (e) { toast("error", String(e)); } } },
          { id: "remove", label: "Remove from list", icon: <Icon name="close" size={15} />, destructive: true, onSelect: () => { setMenu(null); void remove(); } },
        ]}
      /> : null}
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
