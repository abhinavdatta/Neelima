import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: ComponentChildren;
  disabled?: boolean;
  destructive?: boolean;
  section?: string;
  onSelect: () => void;
}

/** Shared accessible surface for pointer-positioned context menus. */
export function ContextMenu(props: {
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
  class?: string;
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [active, setActive] = useState(() => Math.max(0, props.items.findIndex((item) => !item.disabled)));
  const enabled = props.items.map((item, index) => item.disabled ? -1 : index).filter((index) => index >= 0);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    if (!openerRef.current && document.activeElement instanceof HTMLElement) openerRef.current = document.activeElement;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(props.x, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(props.y, window.innerHeight - rect.height - 8))}px`;
    const firstEnabled = menu.querySelector<HTMLButtonElement>(`[data-menu-index="${active}"]:not(:disabled)`);
    if (firstEnabled) firstEnabled.focus();
    else menu.focus();
  }, [props.x, props.y]);

  useLayoutEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) props.onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        props.onClose();
        queueMicrotask(() => (props.returnFocus?.() ?? openerRef.current)?.focus());
      }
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

  const move = (direction: number) => {
    if (!enabled.length) return;
    const position = enabled.indexOf(active);
    const next = enabled[(position + direction + enabled.length) % enabled.length];
    setActive(next);
    menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]")[next]?.focus();
  };

  return <div
    ref={menuRef}
    class={`context-menu ${props.class ?? ""}`.trim()}
    role="menu"
    aria-label={props.label}
    tabIndex={-1}
    style={`left:${props.x}px;top:${props.y}px`}
    onKeyDown={(event: KeyboardEvent) => {
      if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
      else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
      else if (event.key === "Home" && enabled.length) { event.preventDefault(); setActive(enabled[0]); menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]")[enabled[0]]?.focus(); }
      else if (event.key === "End" && enabled.length) { event.preventDefault(); const last = enabled[enabled.length - 1]; setActive(last); menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]")[last]?.focus(); }
      else if ((event.key === "Enter" || event.key === " ") && event.target === menuRef.current) {
        event.preventDefault();
        if (!props.items[active]?.disabled) props.items[active]?.onSelect();
      }
    }}
  >
    {props.items.map((item, index) => <div class="context-menu-entry" key={item.id}>
      {item.section ? <div class="context-menu-section">{item.section}</div> : null}
      <button
        type="button"
        role="menuitem"
        data-menu-index={index}
        tabIndex={index === active && !item.disabled ? 0 : -1}
        disabled={item.disabled}
        class={`${index === active ? `is-active ${props.class?.includes("ft-menu") ? "ft-menu-active" : ""}` : ""}${item.destructive ? " is-destructive" : ""}`.trim()}
        onPointerEnter={() => { if (!item.disabled) setActive(index); }}
        onFocus={() => setActive(index)}
        onPointerDown={(event: PointerEvent) => event.stopPropagation()}
        onClick={(event: MouseEvent) => { event.preventDefault(); event.stopPropagation(); if (!item.disabled) item.onSelect(); }}
      >
        {item.icon ? <span class="context-menu-icon" aria-hidden="true">{item.icon}</span> : null}
        <span>{item.label}</span>
      </button>
    </div>)}
  </div>;
}
