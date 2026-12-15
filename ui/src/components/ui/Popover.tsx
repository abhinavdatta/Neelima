// Shared anchored popover.
//
// Positioning is computed against the live anchor rect and flipped when the
// preferred side would leave the viewport. Closing runs a real exit state
// through usePresence, and Escape walks a module-level stack so a popover opened
// inside another closes first instead of dismissing both.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { usePresence } from "../../motion";

export type PopoverPlacement = "top" | "bottom" | "left" | "right";

export interface PopoverProps {
  open: boolean;
  anchor: { current: HTMLElement | null } | HTMLElement | null;
  onClose: () => void;
  children: ComponentChildren;
  placement?: PopoverPlacement;
  offset?: number;
  role?: "dialog" | "menu" | "listbox" | "tooltip" | "region";
  ariaLabel?: string;
  class?: string;
  /** Focus the first focusable child when opening. */
  autoFocus?: boolean;
  /** Return focus to the opener on close. */
  restoreFocus?: boolean;
}

interface Side {
  left: number;
  top: number;
  placement: PopoverPlacement;
}

// Nested popovers: only the most recently opened surface handles Escape.
// Order is assigned at render time, not effect time, so a child popover is
// always "above" its parent regardless of hook flush order.
let popoverSequence = 0;
const escapeStack: { token: symbol; sequence: number }[] = [];

function topMost(): { token: symbol; sequence: number } | null {
  let top: { token: symbol; sequence: number } | null = null;
  for (const entry of escapeStack) {
    if (!top || entry.sequence > top.sequence) top = entry;
  }
  return top;
}

function resolveElement(anchor: PopoverProps["anchor"]): HTMLElement | null {
  if (!anchor) return null;
  return "current" in anchor ? anchor.current : anchor;
}

function computeSide(anchor: HTMLElement, content: HTMLElement, preferred: PopoverPlacement, offset: number): Side {
  const a = anchor.getBoundingClientRect();
  const width = content.offsetWidth || content.getBoundingClientRect().width;
  const height = content.offsetHeight || content.getBoundingClientRect().height;
  const viewportWidth = typeof window === "undefined" ? 1280 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 800 : window.innerHeight;
  const gap = offset;
  const fits = {
    top: a.top - height - gap >= 8,
    bottom: a.bottom + height + gap <= viewportHeight - 8,
    left: a.left - width - gap >= 8,
    right: a.right + width + gap <= viewportWidth - 8,
  };

  let placement = preferred;
  if (!fits[preferred]) {
    if (preferred === "bottom" && fits.top) placement = "top";
    else if (preferred === "top" && fits.bottom) placement = "bottom";
    else if (preferred === "right" && fits.left) placement = "left";
    else if (preferred === "left" && fits.right) placement = "right";
  }

  let left = 0;
  let top = 0;
  if (placement === "bottom" || placement === "top") {
    left = a.left + (a.width - width) / 2;
    top = placement === "bottom" ? a.bottom + gap : a.top - height - gap;
  } else {
    left = placement === "right" ? a.right + gap : a.left - width - gap;
    top = a.top + (a.height - height) / 2;
  }

  // Keep the surface inside the viewport even when the anchor is at an edge.
  left = Math.max(8, Math.min(left, viewportWidth - width - 8));
  top = Math.max(8, Math.min(top, viewportHeight - height - 8));
  return { left, top, placement };
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function Popover(props: PopoverProps) {
  const { open, onClose, placement = "bottom", offset = 6, autoFocus = true, restoreFocus = true } = props;
  const surface = useRef<HTMLDivElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const token = useRef<symbol>(Symbol("popover"));
  const sequence = useRef(++popoverSequence).current;
  const [side, setSide] = useState<Side>({ left: -9999, top: -9999, placement });
  const { mounted, state } = usePresence(open, 140);

  const reposition = useCallback(() => {
    const anchor = resolveElement(props.anchor);
    const content = surface.current;
    if (!anchor || !content) return;
    setSide((current) => {
      const next = computeSide(anchor, content, placement, offset);
      return current.left === next.left && current.top === next.top && current.placement === next.placement ? current : next;
    });
  }, [props.anchor, placement, offset]);

  useLayoutEffect(() => {
    if (!mounted) return;
    reposition();
    // The first layout can happen before fonts settle, so measure once more on
    // the next frame; the same observer list covers scroll and window resize.
    const frame = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(reposition)
      : 0;
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    const anchor = resolveElement(props.anchor);
    let observer: ResizeObserver | undefined;
    if (anchor && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(reposition);
      observer.observe(anchor);
      if (surface.current) observer.observe(surface.current);
    }
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      observer?.disconnect();
    };
  }, [mounted, reposition, props.anchor]);

  // Escape stack: topmost only.
  useEffect(() => {
    if (!open) return;
    const id = token.current;
    const entry = { token: id, sequence };
    escapeStack.push(entry);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (topMost()?.token !== id) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      const index = escapeStack.indexOf(entry);
      if (index >= 0) escapeStack.splice(index, 1);
    };
  }, [open, onClose, sequence]);

  // Outside pointer: only the top surface dismisses, and never for a click on
  // its anchor (that click toggles it).
  useEffect(() => {
    if (!open) return;
    const id = token.current;
    const onPointerDown = (event: PointerEvent) => {
      if (topMost()?.token !== id) return;
      const target = event.target as Node | null;
      if (!target) return;
      if (surface.current?.contains(target)) return;
      if (resolveElement(props.anchor)?.contains(target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, onClose, props.anchor]);

  // Focus in on open, back to the opener on close.
  useEffect(() => {
    if (open) opener.current = document.activeElement as HTMLElement | null;
  }, [open]);

  useEffect(() => {
    if (!open || !mounted || !autoFocus) return;
    const frame = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(() => {
        const root = surface.current;
        if (!root) return;
        (root.querySelector<HTMLElement>(FOCUSABLE) ?? root).focus();
      })
      : 0;
    return () => { if (frame) cancelAnimationFrame(frame); };
  }, [open, mounted, autoFocus]);

  useEffect(() => {
    if (open) return;
    if (!restoreFocus) return;
    const target = opener.current;
    opener.current = null;
    if (target && typeof target.focus === "function") {
      queueMicrotask(() => target.focus());
    }
  }, [open, restoreFocus]);

  if (!mounted) return null;

  return (
    <div
      ref={surface}
      class={`motion-popover${props.class ? ` ${props.class}` : ""}`}
      data-state={state}
      data-placement={side.placement}
      role={props.role ?? "dialog"}
      aria-label={props.ariaLabel}
      tabIndex={-1}
      style={{ left: `${side.left}px`, top: `${side.top}px` }}
    >
      {props.children}
    </div>
  );
}

export default Popover;
