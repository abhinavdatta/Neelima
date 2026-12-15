// Preact-compatible motion hooks. They own listener and animation cleanup so
// components never accumulate observers or leave a closing surface stuck.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  cancelMotion,
  enterElement,
  exitElement,
  measureIndicator,
  reducedMotionEnabled,
  type IndicatorGeometry,
  type MotionOptions,
} from "./motionUtils";
import type { MotionPresetName } from "./motionConfig";

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => reducedMotionEnabled());
  useEffect(() => {
    const query = typeof window === "undefined" ? null : window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    const update = () => setReduced(reducedMotionEnabled());
    update();
    if (typeof query.addEventListener === "function") query.addEventListener("change", update);
    else query.addListener?.(update);
    return () => {
      if (typeof query.removeEventListener === "function") query.removeEventListener("change", update);
      else query.removeListener?.(update);
    };
  }, []);
  useEffect(() => {
    const root = typeof document === "undefined" ? null : document.documentElement;
    if (!root) return;
    const observer = new MutationObserver(() => setReduced(reducedMotionEnabled()));
    observer.observe(root, { attributes: true, attributeFilter: ["data-motion-reduced"] });
    return () => observer.disconnect();
  }, []);
  return reduced;
}

export function useMotion() {
  const animations = useRef<Set<Animation>>(new Set());
  useEffect(() => () => {
    for (const animation of animations.current) {
      try { animation.cancel(); } catch { /* already done */ }
    }
    animations.current.clear();
  }, []);

  const enter = useCallback((element: HTMLElement | null | undefined, options?: MotionOptions) => {
    const animation = enterElement(element, options);
    if (animation) animations.current.add(animation);
    return animation;
  }, []);
  const exit = useCallback((element: HTMLElement | null | undefined, options?: MotionOptions) => {
    const animation = exitElement(element, options);
    if (animation) animations.current.add(animation);
    return animation;
  }, []);
  const cancel = useCallback((element: HTMLElement | null | undefined) => {
    cancelMotion(element);
  }, []);
  return { enter, exit, cancel, reduced: useReducedMotion() };
}

export type PresenceState = "open" | "closing" | "closed";

/** Keep a surface mounted until its exit animation has finished. */
export function usePresence(open: boolean, exitDuration = 150, preset: MotionPresetName = "instant") {
  const [mounted, setMounted] = useState(open);
  const [state, setState] = useState<PresenceState>(open ? "open" : "closed");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (open) {
      setMounted(true);
      // One frame at the closed state makes the entrance transition observable.
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => setState("open"));
      else setState("open");
      return;
    }
    if (!mounted) { setState("closed"); return; }
    setState("closing");
    if (reducedMotionEnabled()) {
      setMounted(false);
      setState("closed");
      return;
    }
    timer.current = setTimeout(() => {
      setMounted(false);
      setState("closed");
      timer.current = null;
    }, exitDuration);
    return () => {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    };
    // `mounted` intentionally drives the exit branch only; including it would
    // restart the entrance when the component first mounts open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, exitDuration, preset]);

  return { mounted, state };
}

/** Re-measure a selection indicator after layout, resize, font or option changes. */
export function useSelectionIndicator(
  containerRef: { current: HTMLElement | null },
  targetRef: { current: HTMLElement | null },
  deps: unknown[],
) {
  const [geometry, setGeometry] = useState<IndicatorGeometry | null>(null);
  const measure = useCallback(() => {
    const next = measureIndicator(containerRef.current, targetRef.current);
    setGeometry((current) => {
      if (!next) return null;
      if (current && current.x === next.x && current.width === next.width && current.height === next.height) return current;
      return next;
    });
  }, [containerRef, targetRef]);

  useLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    const target = targetRef.current;
    let frame = 0;
    if (typeof ResizeObserver !== "undefined" && (container || target)) {
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(measure);
      });
      if (container) observer.observe(container);
      if (target) observer.observe(target);
      return () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
      };
    }
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
    void fonts?.ready?.then(() => measure());
    return () => window.removeEventListener("resize", onResize);
  }, [measure]);

  return { geometry, measure };
}
