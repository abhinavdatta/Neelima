// Shared segmented control with a single moving selection indicator.
//
// The important part is not the styling: it is that the marker is measured from
// the live option geometry, so variable-width labels, font swaps, window
// resizes and option-list changes all land in the right place. Dragging updates
// the marker directly (no Preact render per pointer event) and only commits the
// selection on release.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { geometryStyle, measureIndicator, reducedMotionEnabled } from "../../motion";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  /** Controlled value. Omit for uncontrolled. */
  value?: T;
  defaultValue?: T;
  onChange?: (value: T) => void;
  variant?: "filled" | "bordered";
  disabled?: boolean;
  ariaLabel: string;
  class?: string;
}

export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  const { options, disabled = false, variant = "filled", ariaLabel, class: extraClass = "" } = props;
  const enabledOptions = options.filter((option) => !option.disabled);
  const [uncontrolled, setUncontrolled] = useState<T | undefined>(props.defaultValue ?? enabledOptions[0]?.value);
  const rawValue = props.value ?? uncontrolled;
  const value = options.some((option) => option.value === rawValue) ? rawValue : enabledOptions[0]?.value;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef(new Map<string, HTMLButtonElement>());
  const drag = useRef<{ pointerId: number; startX: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);

  const select = useCallback((next: T | undefined) => {
    if (next === undefined || disabled) return;
    if (props.value === undefined) setUncontrolled(next);
    if (next !== rawValue) props.onChange?.(next);
  }, [disabled, props.value, props.onChange, rawValue]);

  const paintIndicator = useCallback((target: HTMLElement | null) => {
    const indicator = indicatorRef.current;
    if (!indicator) return;
    if (!target) {
      indicator.style.opacity = "0";
      indicator.removeAttribute("data-ready");
      return;
    }
    const geometry = measureIndicator(containerRef.current, target);
    if (!geometry) return;
    indicator.style.cssText = geometryStyle(geometry);
    indicator.dataset.ready = "true";
  }, []);

  const measure = useCallback(() => {
    if (!value) return;
    paintIndicator(optionRefs.current.get(value) ?? null);
  }, [paintIndicator, value]);

  // Layout effect: the marker must be correct on the first painted frame, not
  // one frame later (the old CSS-only marker visibly slid from 0 on open).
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
    for (const element of optionRefs.current.values()) observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [measure, options.length]);

  useEffect(() => {
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
    void fonts?.ready?.then(() => measure());
    return () => window.removeEventListener("resize", onResize);
  }, [measure]);

  // A removed selected option must not leave the group with no selection.
  useEffect(() => {
    if (options.length === 0) return;
    if (value !== undefined) return;
    select(enabledOptions[0]?.value);
  }, [options.length, value, enabledOptions, select]);

  const optionFromEvent = (event: PointerEvent): HTMLButtonElement | null => {
    // Pointer capture retargets every move to the pressed button, so the event
    // target is stale during a drag. Ask the document what is actually under
    // the pointer first, and fall back to the target for jsdom / no-hit cases.
    if (typeof document.elementFromPoint === "function") {
      const hit = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      const fromPoint = hit?.closest<HTMLButtonElement>("[data-segment-value]") ?? null;
      if (fromPoint) return fromPoint;
    }
    const target = event.target as HTMLElement | null;
    return target?.closest<HTMLButtonElement>("[data-segment-value]") ?? null;
  };

  const onPointerDown = (event: PointerEvent) => {
    if (disabled || event.button !== 0) return;
    const target = optionFromEvent(event);
    if (!target || target.disabled) return;
    drag.current = { pointerId: event.pointerId, startX: event.clientX, moved: false };
    target.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (!active.moved && Math.abs(event.clientX - active.startX) < 4) return;
    active.moved = true;
    if (!dragging) setDragging(true);
    const target = optionFromEvent(event);
    if (target && !target.disabled) paintIndicator(target);
  };

  const finishDrag = (event: PointerEvent) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const target = optionFromEvent(event);
    drag.current = null;
    setDragging(false);
    if (active.moved) {
      suppressClick.current = true;
      if (target && !target.disabled) select(target.dataset.segmentValue as T);
      else measure();
    }
    // A pointer cancelled outside the control has nothing to select; the next
    // pointerdown starts clean and no visual state is left pressed.
  };

  const onCancel = () => {
    drag.current = null;
    setDragging(false);
    measure();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (disabled) return;
    const currentIndex = options.findIndex((option) => option.value === value);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (currentIndex + 1) % options.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (currentIndex - 1 + options.length) % options.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = options.length - 1;
    else return;
    event.preventDefault();
    // Skip disabled options instead of landing on a control the user cannot use.
    let candidate = options[nextIndex];
    for (let step = 0; candidate?.disabled && step < options.length; step += 1) {
      nextIndex = (nextIndex + 1) % options.length;
      candidate = options[nextIndex];
    }
    if (!candidate || candidate.disabled) return;
    select(candidate.value);
    optionRefs.current.get(candidate.value)?.focus();
  };

  return (
    <div
      ref={containerRef}
      class={`motion-segmented${dragging ? " is-dragging" : ""}${extraClass ? ` ${extraClass}` : ""}`}
      data-variant={variant}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      aria-disabled={disabled || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={onCancel}
      onKeyDown={onKeyDown}
    >
      <div ref={indicatorRef} class="motion-indicator" aria-hidden="true" data-ready="false" />
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-disabled={option.disabled || disabled || undefined}
            disabled={option.disabled || disabled}
            tabIndex={selected ? 0 : -1}
            data-segment-value={option.value}
            data-segment-index={index}
            ref={(element) => {
              if (element) optionRefs.current.set(option.value, element);
              else optionRefs.current.delete(option.value);
            }}
            onClick={() => {
              if (suppressClick.current) { suppressClick.current = false; return; }
              select(option.value);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export default SegmentedControl;
