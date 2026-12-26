import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { resetTask, setState } from "../store";
import { addWorkspace } from "./Sidebar";
import { Icon } from "./Icon";
import { ContextMenu } from "./ContextMenu";
import { isDesktopPlatform, platformOs } from "../platform";

/** App-wide right-click actions. Editable controls and file rows retain their
 * native or specialized menus, while all other app surfaces share one menu. */
export function GlobalContextMenu({ children }: { children: ComponentChildren }) {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const editable = (target: HTMLElement) => target.isContentEditable || !!target.closest(
    "input, textarea, select, [contenteditable='true'], .cm-content, .cm-line, .native-editor, iframe"
  );
  const fileRowOwnsMenu = (target: HTMLElement) => {
    const row = target.closest<HTMLElement>(".ft-row");
    return !!row && !row.hasAttribute("aria-expanded");
  };
  // The runtime OS is published on the app root so the stylesheet can keep the
  // mobile bottom navigation for mobile builds without switching a narrow
  // desktop window into it.
  return <div id="app" data-platform={platformOs()} onContextMenu={(event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (!target || target.closest(".context-menu")) return;
    if (editable(target) || fileRowOwnsMenu(target)) return;
    event.preventDefault();
    setPosition({ x: event.clientX, y: event.clientY });
  }} onKeyDown={(event: KeyboardEvent) => {
    if (!(event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) return;
    const target = event.target as HTMLElement | null;
    if (!target || editable(target) || fileRowOwnsMenu(target)) return;
    event.preventDefault();
    const rect = target.getBoundingClientRect();
    setPosition({ x: rect.left, y: rect.bottom });
  }}>
    {children}
    {position ? <ContextMenu
      x={position.x}
      y={position.y}
      label="Neelima actions"
      class="app-context-menu"
      onClose={() => setPosition(null)}
      items={[
        { id: "home", label: "Home", section: "Navigation", icon: <Icon name="spark" size={15} />, onSelect: () => { setPosition(null); resetTask(); } },
        { id: "project", label: "Project…", icon: <Icon name="folder" size={15} />, onSelect: () => { setPosition(null); void addWorkspace(); } },
        { id: "files", label: "Project files", icon: <Icon name="file" size={15} />, onSelect: () => { setPosition(null); setState({ view: "files" }); } },
        ...(isDesktopPlatform() ? [{ id: "task-manager", label: "Resource Monitor", icon: <Icon name="activity" size={15} />, onSelect: () => { setPosition(null); setState({ view: "task-manager" }); } }] : []),
        { id: "console-logs", label: "Console Logs", section: "Diagnostics", icon: <Icon name="terminal" size={15} />, onSelect: () => { setPosition(null); setState({ view: "console-logs" }); } },
        { id: "browser", label: "Browser", icon: <Icon name="compass" size={15} />, onSelect: () => { setPosition(null); setState({ view: "provider", providerAuthOpen: false }); } },
        { id: "search", label: "Search", icon: <Icon name="search" size={15} />, onSelect: () => { setPosition(null); setState({ view: "search" }); } },
        // v2.6.0: no Checkpoints item here — checkpoints are chat-specific and
        // live inside each chat's transcript, not in global navigation.
        { id: "tools", label: "Tools & marketplace", section: "Workspace", icon: <Icon name="grid" size={15} />, onSelect: () => { setPosition(null); setState({ view: "marketplace" }); } },
        { id: "settings", label: "Settings", icon: <Icon name="settings" size={15} />, onSelect: () => { setPosition(null); setState({ settingsOpen: true }); } },
      ]}
    /> : null}
  </div>;
}
