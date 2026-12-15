// Shared anchored menu: Popover positioning plus the keyboard contract a menu
// is expected to have (ArrowUp/Down, Home/End, Enter/Space, Escape). Items keep
// the caller's own labels and callbacks; the menu never owns application state.
import { useEffect, useRef } from "preact/hooks";
import { Icon } from "../Icon";
import type { IconName } from "../Icon";
import { Popover, type PopoverPlacement } from "./Popover";

export interface MenuItem {
  id: string;
  label: string;
  icon?: IconName;
  disabled?: boolean;
  danger?: boolean;
  /** Renders a divider above this item; labels are not announced. */
  separatorBefore?: boolean;
  onSelect?: () => void;
}

export interface MenuProps {
  open: boolean;
  anchor: { current: HTMLElement | null } | HTMLElement | null;
  onClose: () => void;
  items: MenuItem[];
  ariaLabel: string;
  placement?: PopoverPlacement;
}

export function Menu(props: MenuProps) {
  const list = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!props.open) return;
    const frame = requestAnimationFrame(() => {
      list.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [props.open]);

  const onKeyDown = (event: KeyboardEvent) => {
    const items = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length === 0) return;
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next = current < 0 ? 0 : (current + delta + items.length) % items.length;
      items[next].focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    }
  };

  return (
    <Popover
      open={props.open}
      anchor={props.anchor}
      onClose={props.onClose}
      placement={props.placement ?? "bottom"}
      role="menu"
      ariaLabel={props.ariaLabel}
      autoFocus={false}
      class="motion-menu"
    >
      <div ref={list} onKeyDown={onKeyDown} role="none">
        {props.items.map((item) => (
          <div key={item.id} role="none">
            {item.separatorBefore ? <div class="motion-menu-separator" role="separator" /> : null}
            <button
              type="button"
              role="menuitem"
              class={`motion-menu-item${item.danger ? " is-danger" : ""}`}
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                item.onSelect?.();
                props.onClose();
              }}
            >
              {item.icon ? <Icon name={item.icon} size={14} /> : null}
              <span>{item.label}</span>
            </button>
          </div>
        ))}
      </div>
    </Popover>
  );
}

export default Menu;
