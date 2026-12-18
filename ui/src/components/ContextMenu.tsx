import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: ComponentChildren;
  disabled?: boolean;
  /** Shown as a tooltip and description when the action is disabled. */
  disabledReason?: string;
  destructive?: boolean;
  section?: string;
  /** Draws a divider above this item. */
  separatorBefore?: boolean;
  onSelect?: () => void;
  /** Optional nested submenu (kept shallow by callers). */
  children?: ContextMenuItem[];
}

/** Shared accessible surface for pointer-positioned context menus. */
export function ContextMenu(props: {
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
  class?: string;
  /** Sheet presentation anchors to the bottom edge (used on touch layouts). */
  presentation?: "popover" | "sheet";
  /** Heading shown at the top of a sheet. */
  title?: string;
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
}) {
  const sheet = props.presentation === "sheet";
  const menuRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const openSubmenuRef = useRef<string | null>(null);
  const [active, setActive] = useState(() => Math.max(0, props.items.findIndex((item) => !item.disabled)));
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(null);
  const [submenuFlip, setSubmenuFlip] = useState(false);
  openSubmenuRef.current = openSubmenu;
  const enabled = props.items.map((item, index) => item.disabled ? -1 : index).filter((index) => index >= 0);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    if (!openerRef.current && document.activeElement instanceof HTMLElement) openerRef.current = document.activeElement;
    if (!sheet) {
      const rect = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(8, Math.min(props.x, window.innerWidth - rect.width - 8))}px`;
      menu.style.top = `${Math.max(8, Math.min(props.y, window.innerHeight - rect.height - 8))}px`;
    }
    const firstEnabled = menu.querySelector<HTMLButtonElement>(`[data-menu-index="${active}"]:not(:disabled)`);
    if (firstEnabled) firstEnabled.focus();
    else menu.focus();
  }, [props.x, props.y, sheet]);

  useLayoutEffect(() => {
    const closeSubmenu = () => setOpenSubmenu(null);
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) props.onClose();
      else if (!(event.target as Element | null)?.closest?.(".context-menu-entry")) closeSubmenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (openSubmenuRef.current) {
        const parentId = openSubmenuRef.current;
        setOpenSubmenu(null);
        queueMicrotask(() => {
          const trigger = menuRef.current?.querySelector<HTMLElement>(`[data-submenu-trigger="${parentId}"]`);
          trigger?.focus();
        });
        return;
      }
      props.onClose();
      queueMicrotask(() => (props.returnFocus?.() ?? openerRef.current ?? null)?.focus());
    };
    window.addEventListener("pointerdown", onPointerDown);
    // Capture phase: an open menu owns Escape. Bubble-phase listeners on
    // document (a dialog or the rail panel that hosts the menu) would otherwise
    // also close their own surface on the same key press.
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [props.onClose, props.returnFocus]);

  const directButtons = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>(".context-menu-list > .context-menu-entry > button[role=menuitem]") ?? []);

  const move = (direction: number) => {
    if (!enabled.length) return;
    const position = enabled.indexOf(active);
    const next = enabled[(position + direction + enabled.length) % enabled.length];
    setActive(next);
    setOpenSubmenu(null);
    directButtons()[next]?.focus();
  };

  const openChild = (item: ContextMenuItem, entry: HTMLElement | null) => {
    if (item.disabled || !item.children?.length) return;
    const rect = entry?.getBoundingClientRect();
    setSubmenuFlip(Boolean(rect && rect.right + 240 > window.innerWidth));
    setOpenSubmenu(item.id);
  };

  const focusSubmenuFirst = (id: string) => {
    queueMicrotask(() => {
      const sub = menuRef.current?.querySelector<HTMLElement>(`[data-submenu-for="${id}"]`);
      const first = sub?.querySelector<HTMLButtonElement>("button[role=menuitem]:not(:disabled)");
      first?.focus();
    });
  };

  const renderItems = (items: ContextMenuItem[], depth: number, parentId?: string) => items.map((item, index) => {
    const hasChildren = Boolean(item.children?.length);
    const submenuOpen = depth === 0 && openSubmenu === item.id;
    const reason = item.disabled ? item.disabledReason : undefined;
    return <div class={`context-menu-entry${submenuOpen ? " submenu-open" : ""}${submenuOpen && submenuFlip ? " submenu-left" : ""}`} key={`${parentId ?? "root"}-${item.id}`}>
      {item.section ? <div class="context-menu-section">{item.section}</div> : null}
      {item.separatorBefore ? <div class="context-menu-separator" role="separator" /> : null}
      <button
        type="button"
        role="menuitem"
        data-menu-index={depth === 0 ? index : undefined}
        data-submenu-trigger={hasChildren ? item.id : undefined}
        aria-haspopup={hasChildren ? "menu" : undefined}
        aria-expanded={hasChildren ? submenuOpen : undefined}
        aria-description={reason}
        title={reason}
        tabIndex={depth === 0 ? (index === active && !item.disabled ? 0 : -1) : -1}
        disabled={item.disabled}
        class={`${depth === 0 && index === active ? `is-active ${props.class?.includes("ft-menu") ? "ft-menu-active" : ""}` : ""}${item.destructive ? " is-destructive" : ""}`.trim()}
        onPointerEnter={(event: any) => {
          if (depth !== 0) return;
          if (!item.disabled) setActive(index);
          if (hasChildren) openChild(item, event.currentTarget.closest(".context-menu-entry"));
          else if (openSubmenu) setOpenSubmenu(null);
        }}
        onFocus={() => { if (depth === 0 && !item.disabled) setActive(index); }}
        onPointerDown={(event: PointerEvent) => event.stopPropagation()}
        onClick={(event: MouseEvent) => {
          event.preventDefault();
          event.stopPropagation();
          if (item.disabled) return;
          if (hasChildren) {
            if (submenuOpen) setOpenSubmenu(null);
            else { openChild(item, (event.currentTarget as HTMLElement).closest(".context-menu-entry")); focusSubmenuFirst(item.id); }
            return;
          }
          item.onSelect?.();
        }}
        onKeyDown={(event: KeyboardEvent) => {
          if (hasChildren && event.key === "ArrowRight") {
            event.preventDefault();
            openChild(item, (event.currentTarget as HTMLElement).closest(".context-menu-entry"));
            focusSubmenuFirst(item.id);
          } else if (hasChildren && event.key === "ArrowLeft") {
            event.preventDefault();
            setOpenSubmenu(null);
          } else if (depth > 0 && event.key === "ArrowLeft") {
            event.preventDefault();
            setOpenSubmenu(null);
            if (parentId) menuRef.current?.querySelector<HTMLElement>(`[data-submenu-trigger="${parentId}"]`)?.focus();
          }
        }}
      >
        {item.icon ? <span class="context-menu-icon" aria-hidden="true">{item.icon}</span> : null}
        <span>{item.label}</span>
        {hasChildren ? <span class="context-menu-chevron" aria-hidden="true">›</span> : null}
      </button>
      {submenuOpen && item.children?.length ? (
        <div class="context-submenu" role="menu" aria-label={item.label} data-submenu-for={item.id}>
          {renderItems(item.children, depth + 1, item.id)}
        </div>
      ) : null}
    </div>;
  });

  const surface = <div
    ref={menuRef}
    class={`context-menu${sheet ? " is-sheet" : ""} ${props.class ?? ""}`.trim()}
    role="menu"
    aria-label={props.title ?? props.label}
    tabIndex={-1}
    style={sheet ? "" : `left:${props.x}px;top:${props.y}px`}
    onKeyDown={(event: KeyboardEvent) => {
      if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
      else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
      else if (event.key === "Home" && enabled.length) { event.preventDefault(); setActive(enabled[0]); directButtons()[enabled[0]]?.focus(); }
      else if (event.key === "End" && enabled.length) { event.preventDefault(); const last = enabled[enabled.length - 1]; setActive(last); directButtons()[last]?.focus(); }
      else if ((event.key === "Enter" || event.key === " ") && event.target === menuRef.current) {
        event.preventDefault();
        const item = props.items[active];
        if (item && !item.disabled) {
          if (item.children?.length) { openChild(item, menuRef.current?.querySelector(".context-menu-entry") ?? null); focusSubmenuFirst(item.id); }
          else item.onSelect?.();
        }
      }
    }}
  >
    {sheet ? (
      <div class="context-menu-sheet-head">
        <b id="study-context-sheet-title">{props.title ?? props.label}</b>
        <button type="button" class="context-menu-sheet-close" aria-label="Close menu" onClick={props.onClose}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
    ) : null}
    <div class="context-menu-list">
      {renderItems(props.items, 0)}
    </div>
  </div>;
  return sheet ? (
    <>
      <div class="context-menu-scrim" aria-hidden="true" onPointerDown={props.onClose} />
      {surface}
    </>
  ) : surface;
}
