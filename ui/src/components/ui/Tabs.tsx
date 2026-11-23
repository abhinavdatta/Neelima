// Shared tab strip (Phase 3Q-2a, keyboard completed in 3Q-4A). Extracted from
// the editor's inline `EditorTabs` in FileTree.tsx: same element types, same
// classes, same ARIA.
//
// 3Q-4A added the WAI-ARIA tablist keyboard contract the extraction deliberately
// left out: roving tabindex (the selected tab is the only Tab stop) and
// ArrowLeft/ArrowRight/Home/End moving selection with focus (automatic
// activation, matching the Settings category nav). Enter/Space still activate.
//
// The close button is optional so a read-only tab strip can reuse this without
// rendering a control it cannot honour.
import { tabBarClass, tabClass } from "../../uiPrimitives";

export interface TabItem {
  /** Stable identity, never the display label. */
  id: string;
  label: string;
  /** Tooltip; callers pass the full path (and dirty hint) where they have it. */
  title?: string;
  dirty?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  active: string;
  ariaLabel: string;
  onActivate: (id: string) => void;
  /** Omit to render a strip without close controls. */
  onClose?: (id: string) => void;
  class?: string;
}

export function Tabs(props: TabsProps) {
  return (
    <div class={tabBarClass(props.class)} role="tablist" aria-label={props.ariaLabel}>
      {props.items.map((item) => (
        <span
          key={item.id}
          role="tab"
          tabIndex={item.id === props.active ? 0 : -1}
          aria-selected={item.id === props.active}
          title={item.title ?? item.label}
          class={tabClass({ active: item.id === props.active, dirty: item.dirty })}
          onClick={() => props.onActivate(item.id)}
          onKeyDown={(event: KeyboardEvent) => {
            // Keys that originate on the nested close button belong to that
            // button: preventing them here would swallow its Enter/Space click.
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              props.onActivate(item.id);
              return;
            }
            if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
            const strip = (event.currentTarget as HTMLElement).closest('[role="tablist"]');
            const tabs = Array.from(strip?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
            const index = tabs.indexOf(event.currentTarget as HTMLElement);
            if (index < 0 || tabs.length === 0) return;
            event.preventDefault();
            let next = index;
            if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
            else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
            else if (event.key === "Home") next = 0;
            else next = tabs.length - 1;
            if (next === index) return;
            tabs[next].focus();
            const nextItem = props.items[next];
            if (nextItem) props.onActivate(nextItem.id);
          }}
        >
          <span class="editor-tab-name">{item.label}</span>
          {item.dirty ? (
            <span class="editor-tab-dot" aria-label="Unsaved changes" title="Unsaved changes">
              ●
            </span>
          ) : null}
          {props.onClose ? (
            <button
              class="editor-tab-close"
              aria-label={`Close ${item.label}${item.dirty ? " (unsaved changes)" : ""}`}
              title="Close tab"
              onClick={(event: any) => {
                event.stopPropagation();
                props.onClose?.(item.id);
              }}
            >
              ×
            </button>
          ) : null}
        </span>
      ))}
    </div>
  );
}

export default Tabs;
