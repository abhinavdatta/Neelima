// Shared tab strip with a measured moving indicator.
//
// Distinct from the editor `Tabs` below: this is the page/section tab bar used
// by Settings-style surfaces and the animation lab. It keeps every panel
// mounted, so switching tabs never discards a draft or a live session.
import { Fragment } from "preact";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { Icon } from "../Icon";
import { geometryStyle, measureIndicator } from "../../motion";
import { tabBarClass, tabClass } from "../../uiPrimitives";
import { TAB_COLORS, type TabColorId, type TabGroup } from "../../editorTabs";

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

// Editor tab strip lives in EditorTabs.tsx; re-exported here for existing imports.
export { Tabs, type TabsProps, type TabItem, type TabGroupRef } from "./EditorTabs";
