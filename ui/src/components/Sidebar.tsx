// Left sidebar: New task / Search / Automations / Plugin Marketplace /
// Projects (rename, remove, open-in-Explorer) / Tasks / footer.
// v2.6.0: no Live coding or Checkpoints rail entries — live coding is an
// option in the chatbox and checkpoints live inside each chat.
import { useEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { resetTask, setState, toast, useStore } from "../store";
import type { WorkspaceEntry } from "../types";
import { cmd } from "../tauri";
import { groupConversations, openConversation, type ConversationRow } from "../conversations";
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

function TaskItem({ row, onNavigate }: { row: ConversationRow; onNavigate?: () => void }) {
  const s = useStore();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(row.title);
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string; danger?: boolean; confirmLabel?: string } | null>(null);
  const ask = (title: string, message: string, danger?: boolean, confirmLabel?: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message, danger, confirmLabel }));

  const open = async () => {
    try {
      // One conversation opens as ONE history: the merged transcript of every
      // record in the group, and the newest record as the continuation point.
      const { entries, task } = await openConversation(row.id);
      // Live command chunks belong to the previous session and are not part of
      // this persisted task's transcript; never show them as its output.
      setState({ entries, openTask: task, view: "chat", pendingCalls: [], taskId: null, commandChunks: {} });
      onNavigate?.();
    } catch (e) { toast("error", String(e)); }
  };

  const rename = async () => {
    setRenaming(false);
    const title = draft.trim();
    if (!title || title === row.title) return;
    try {
      // The conversation's records share one title: rename each of them so a
      // legacy multi-record group cannot surface a stale name again.
      for (const task of row.tasks) {
        await cmd.taskRename(task.id, title);
      }
      const tl = await cmd.historyTasks();
      setState({ tasks: tl });
      toast("success", `Renamed to "${title}"`);
    } catch (e) { toast("error", String(e)); }
  };

  const remove = async () => {
    if (!(await ask(`Delete conversation "${row.title}"?`, "This permanently removes the conversation and its whole transcript. This cannot be undone.", true, "Delete conversation"))) return;
    try {
      for (const task of row.tasks) {
        await cmd.taskDelete(task.id);
      }
      const tl = await cmd.historyTasks();
      setState({ tasks: tl });
      if (row.tasks.some((task) => s.openTask?.id === task.id)) setState({ openTask: null, entries: [], view: "chat" });
      toast("success", `Deleted "${row.title}"`);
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
          <button class="ti-open" onClick={open} title={row.title}>
            <span class="task-title">{row.title}</span>
            <span class="task-time">{relTime(row.activity_ms)}</span>
          </button>
          <button ref={menuTrigger} class="ti-menu icon-button" title={t("nav.conversationOptions")} aria-label={`Options for ${row.title}`} aria-haspopup="menu" aria-expanded={!!menu} onClick={(event) => {
            if (menu) { setMenu(null); return; }
            const rect = event.currentTarget.getBoundingClientRect();
            setMenu({ x: rect.left, y: rect.bottom });
          }}><Icon name="more" size={16} /></button>
        </>
      )}
      {menu ? <ContextMenu
        x={menu.x} y={menu.y} label={`Actions for ${row.title}`} class="task-actions-menu"
        returnFocus={() => menuTrigger.current}
        onClose={() => setMenu(null)}
        items={[
          { id: "rename", label: "Rename", section: "Conversation actions", icon: <Icon name="more" size={15} />, onSelect: () => { setMenu(null); setRenaming(true); } },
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
  // The Coding rail keeps its full navigation labels and has no collapsed
  // icon mode. Study Mode keeps its own navigation hide/show control.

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

  // On auto-hide platforms Ctrl+B reveals or hides the rail and moves focus to
  // the first navigation item. The Coding rail has no collapsed icon mode.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() !== "b" || !autoHide) return;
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

  const start = () => {
    closePanel(false);
    // Home always returns to a fresh chat. Project selection belongs only to
    // the dedicated Project rail action, including when no folder is open.
    resetTask();
  };

  const go = (view: "files" | "automations" | "marketplace" | "usage" | "quality") => {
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
        class={`sidebar${docked && panel ? " rail-docked" : ""}${autoHide ? " rail-autohide" : ""}${autoHide && !revealed ? " rail-hidden" : ""}`}
        data-autohide={autoHide ? "on" : undefined}
        data-revealed={autoHide ? (revealed ? "true" : "false") : undefined}
        style={docked && panel ? `width:${RAIL_DOCK_WIDTH}px; min-width:${RAIL_DOCK_WIDTH}px` : undefined}
        onPointerEnter={autoHide ? () => { setHovering(true); reveal(); } : undefined}
        onPointerLeave={autoHide ? () => setHovering(false) : undefined}
      >
      <LiquidGlassLayer theme={s.settings?.theme} />
      <div class="rail-column">
        <nav ref={navRef} class="rail-nav" aria-label={t("nav.mainLabel")}>
          <SelectionIndicator
            container={navRef}
            selector=".rail-button.active"
            deps={[homeActive, panel, s.view, s.settingsOpen]}
          />
          <button
            class={`rail-button rail-logo${homeActive ? " active" : ""}`}
            title={t("nav.neelimaHome")}
            aria-label={t("nav.neelimaHome")}
            aria-current={homeActive ? "page" : undefined}
            onClick={start}
          >
            <span class="rail-logo-mark">N</span>
            <span class="rail-label">{t("nav.home")}</span>
          </button>
          <button class="rail-button rail-new" title={s.activeWorkspacePath ? "Select a new project folder" : "Select a project folder"} aria-label={t("nav.selectProjectFolder")} onClick={() => void addWorkspace()}>
            <Icon name="folder" />
            <span class="rail-label">{t("nav.project")}</span>
          </button>
          <button
            class={`rail-button ${s.view === "provider" ? "active" : ""}`}
            title={t("nav.providerSigninBrowse")}
            aria-label={t("nav.providerSignin")}
            aria-current={s.view === "provider" ? "page" : undefined}
            onClick={() => { setPanel(null); setState({ view: "provider", providerAuthOpen: false }); }}
          >
            <Icon name="compass" />
            <span class="rail-label">{t("nav.browser")}</span>
          </button>
          <button
            class={`rail-button ${s.view === "search" ? "active" : ""}`}
            title={t("nav.search")}
            aria-label={t("nav.search")}
            aria-current={s.view === "search" ? "page" : undefined}
            onClick={() => { setPanel(null); setState({ view: "search" }); }}
          >
            <Icon name="search" />
            <span class="rail-label">{t("nav.search")}</span>
          </button>
          {/* Learning Centre (Task B): English-only with its component for now;
              the catalogue ships its strings in the same pass as the i18n sweep. */}
          <button
            class={`rail-button ${s.view === "learn" ? "active" : ""}`}
            title="Learning Centre"
            aria-label="Learning Centre"
            aria-current={s.view === "learn" ? "page" : undefined}
            onClick={() => { setPanel(null); setState({ view: "learn" }); }}
          >
            <Icon name="play" />
            <span class="rail-label">Learning Centre</span>
          </button>
          <button
            class={`rail-button ${panel === "tools" || s.view === "marketplace" ? "active" : ""}`}
            title={t("nav.toolsAndFiles")}
            aria-label={t("nav.toolsAndFiles")}
            aria-expanded={panel === "tools"}
            aria-controls="rail-panel"
            aria-current={s.view === "marketplace" && panel !== "tools" ? "page" : undefined}
            onClick={(event) => togglePanel("tools", event.currentTarget)}
          >
            <Icon name="grid" />
            <span class="rail-label">{t("nav.tools")}</span>
          </button>
          <button
            class={`rail-button ${panel === "history" || s.view === "tasks" ? "active" : ""}`}
            title={t("nav.projectsAndRecent")}
            aria-label={t("nav.projectsAndRecent")}
            aria-expanded={panel === "history"}
            aria-controls="rail-panel"
            aria-current={s.view === "tasks" && panel !== "history" ? "page" : undefined}
            onClick={(event) => togglePanel("history", event.currentTarget)}
          >
            <Icon name="history" />
            <span class="rail-label">{t("nav.tasks")}</span>
          </button>
          {/* v2.6.0: Live coding and Checkpoints intentionally have NO rail
              entries. Live coding is requested from the chatbox (its session
              card renders inside the chat that started it) and checkpoints are
              embedded in each chat's transcript — both are chat-specific, not
              navigation destinations. */}
        </nav>
        {/* The footer is its own rail region, visually separated from the
            primary navigation just as the titlebar is separated from content. */}
        <footer class="rail-footer" aria-label={t("nav.footerNav")}>
          <div class="rail-bottom">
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
          <button class={`rail-button rail-settings ${s.settingsOpen ? "active" : ""}`} title={t("nav.settingsApp")} aria-label={t("nav.openSettings")} aria-expanded={s.settingsOpen} onClick={() => { setPanel(null); setState({ settingsOpen: true }); }}>
            <Icon name="settings" size={19} />
            <span class="rail-label">{t("nav.settings")}</span>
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
            <button ref={closeRef} class="rail-close icon-button" aria-label={t("nav.closePanel")} onClick={() => closePanel(true)}><Icon name="close" size={16} /></button>
          </div>
          {panel === "history" ? (
            <>
              <div class="rail-popover-section">{t("nav.projects")}</div>
              {s.workspaces.map((w) => <ProjectItem key={w.id} w={w} active={s.activeWorkspace === w.id} onNavigate={() => closePanel(false)} />)}
              <button class="rail-add" onClick={() => void addWorkspace()}><Icon name="add" size={16} />{t("nav.addProjectFolder")}</button>
              <div class="rail-popover-section">{t("nav.recentConversations")}</div>
              <button class="rail-action rail-view-all" onClick={() => { closePanel(false); setState({ view: "tasks" }); }}>{t("nav.viewAllTasks")}<Icon name="arrow-up-right" size={13} />
              </button>
              {s.tasks.length === 0 ? <div class="side-empty">{t("nav.noTasks")}</div> : null}
              {/* One row per conversation: legacy per-message records collapse
                  into the chat they belong to (see conversations.ts). */}
              {groupConversations(s.tasks).slice(0, 20).map((row) => <TaskItem key={row.id} row={row} onNavigate={() => closePanel(false)} />)}
            </>
          ) : (
            <>
              <button class="rail-action" onClick={() => go("files")}>{t("nav.browseProjectFiles")}</button>
              <button class="rail-action" onClick={() => go("automations")}>{t("nav.automations")}</button>
              <button class="rail-action" onClick={() => go("marketplace")}>{t("nav.marketplace")}</button>
              {/* AIQ-5 / AIQ-6: read-only AIQ views. Usage shows an honest
                  "not connected" state until the backend phase lands. */}
              <button class="rail-action" onClick={() => go("usage")}>Usage &amp; billing</button>
              <button class="rail-action" onClick={() => go("quality")}>Quality Center</button>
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
          <button ref={menuTrigger} class="pi-menu icon-button" title={t("nav.folderOptions")} aria-label={`Options for ${w.name}`} aria-haspopup="menu" aria-expanded={!!menu} onClick={(event) => {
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
