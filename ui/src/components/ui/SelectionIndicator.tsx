// A single measured highlight behind whichever child matches `selector`.
// Used by the rail so navigation selection moves between items instead of
// blinking from one background to the next. It never owns pointer events.
import { useCallback, useLayoutEffect, useRef } from "preact/hooks";

export interface SelectionIndicatorProps {
  container: { current: HTMLElement | null };
  selector: string;
  /** Re-measure when the active item or item list changes. */
  deps: unknown[];
  class?: string;
}

export function SelectionIndicator(props: SelectionIndicatorProps) {
  const indicator = useRef<HTMLDivElement | null>(null);

  const measure = useCallback(() => {
    const parent = props.container.current;
    const box = indicator.current;
    if (!parent || !box) return;
    const target = parent.querySelector<HTMLElement>(props.selector);
    if (!target) {
      box.style.opacity = "0";
      return;
    }
    const parentRect = parent.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    box.style.transform = `translate3d(${rect.left - parentRect.left + parent.scrollLeft}px, ${rect.top - parentRect.top + parent.scrollTop}px, 0)`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    box.style.opacity = "1";
  }, [props.container, props.selector]);

  useLayoutEffect(() => {
    measure();
    const parent = props.container.current;
    if (!parent) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(parent);
    const mutation = typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(schedule);
    mutation?.observe(parent, { subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      resize?.disconnect();
      mutation?.disconnect();
      window.removeEventListener("resize", schedule);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, ...props.deps]);

  return <div ref={indicator} class={`motion-selection-box${props.class ? ` ${props.class}` : ""}`} aria-hidden="true" style={{ opacity: 0 }} />;
}

export default SelectionIndicator;
