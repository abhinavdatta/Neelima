// Shared tab strip with a measured moving indicator.
//
// Distinct from the editor `Tabs` below: this is the page/section tab bar used
// by Settings-style surfaces and the animation lab. It keeps every panel
// mounted, so switching tabs never discards a draft or a live session.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { geometryStyle, measureIndicator } from "../../motion";
import { tabBarClass, tabClass } from "../../uiPrimitives";

export interface MotionTabItem {
  id: string;
  label: string;
  disabled?: boolean;
}

export interface MotionTabsProps {
  items: MotionTabItem[];
  value?: string;
  defaultValue?: string;
  onChange?: (id: string) => void;
  variant?: "filled" | "bordered";
  ariaLabel: string;
  class?: string;
  /** Prefix for tab/panel ids. Defaults to "motion-tab". */
  idPrefix?: string;
}

export function MotionTabs(props: MotionTabsProps) {
  const { items, variant = "filled", ariaLabel, idPrefix = "motion-tab", class: extraClass = "" } = props;
  const firstEnabled = items.find((item) => !item.disabled)?.id;
  const [uncontrolled, setUncontrolled] = useState<string | undefined>(props.defaultValue ?? firstEnabled);
  const rawValue = props.value ?? uncontrolled;
  const value = items.some((item) => item.id === rawValue) ? rawValue : firstEnabled;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLDivElement | null>(null);
  const refs = useRef(new Map<string, HTMLButtonElement>());

  const select = useCallback((next: string | undefined) => {
    if (!next) return;
    if (props.value === undefined) setUncontrolled(next);
    if (next !== rawValue) props.onChange?.(next);
  }, [props.value, props.onChange, rawValue]);

  const measure = useCallback(() => {
    const indicator = indicatorRef.current;
    if (!indicator || !value) return;
    const target = refs.current.get(value);
    const geometry = measureIndicator(containerRef.current, target ?? null);
    if (!geometry) { indicator.style.opacity = "0"; return; }
    indicator.style.cssText = geometryStyle(geometry);
    indicator.dataset.ready = "true";
  }, [value]);

  useLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(container);
    for (const node of refs.current.values()) observer.observe(node);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [measure, items.length]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  useEffect(() => {
    if (items.length === 0 || value !== undefined) return;
    select(firstEnabled);
  }, [items.length, value, firstEnabled, select]);

  const onKeyDown = (event: KeyboardEvent) => {
    const current = items.findIndex((item) => item.id === value);
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % items.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else return;
    event.preventDefault();
    let candidate = items[next];
    for (let step = 0; candidate?.disabled && step < items.length; step += 1) {
      next = (next + 1) % items.length;
      candidate = items[next];
    }
    if (!candidate || candidate.disabled) return;
    select(candidate.id);
    refs.current.get(candidate.id)?.focus();
  };

  return (
    <div
      ref={containerRef}
      class={`motion-tabs${extraClass ? ` ${extraClass}` : ""}`}
      data-variant={variant}
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      onKeyDown={onKeyDown}
    >
      <div ref={indicatorRef} class="motion-indicator" aria-hidden="true" data-ready="false" />
      {items.map((item) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`${idPrefix}-${item.id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${item.id}`}
            aria-disabled={item.disabled || undefined}
            disabled={item.disabled}
            tabIndex={selected ? 0 : -1}
            ref={(element) => {
              if (element) refs.current.set(item.id, element);
              else refs.current.delete(item.id);
            }}
            onClick={() => select(item.id)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export interface MotionTabPanel {
  id: string;
  children: ComponentChildren;
}

/** Renders every panel, hiding inactive ones without unmounting them. */
export function TabPanels(props: {
  active: string;
  panels: MotionTabPanel[];
  idPrefix?: string;
  class?: string;
}) {
  const prefix = props.idPrefix ?? "motion-tab";
  return (
    <>
      {props.panels.map((panel) => (
        <div
          key={panel.id}
          id={`${prefix}-panel-${panel.id}`}
          role="tabpanel"
          aria-labelledby={`${prefix}-${panel.id}`}
          hidden={panel.id !== props.active}
          class={props.class}
          tabIndex={panel.id === props.active ? 0 : -1}
        >
          {panel.children}
        </div>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Editor tab strip (Phase 3Q-2a / 3Q-4A). Kept separate because its contract is
// document tabs with close buttons, not page navigation.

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
            <span class="editor-tab-dot" aria-label="Unsaved changes" title="Unsaved changes">●</span>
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
