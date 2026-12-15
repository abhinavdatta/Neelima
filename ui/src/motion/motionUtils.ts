// Runtime motion helpers. Every helper is a no-op when the operating system
// asks for reduced motion, and every animation is tracked so a rerender or an
// unmount cannot leave a stale animation running on an element.
import {
  MOTION_DISTANCE,
  motionPreset,
  type MotionPresetName,
} from "./motionConfig";

type Animatable = Element & { animate?: Element["animate"] };

const active = new WeakMap<Element, Animation>();

export interface MotionOptions {
  preset?: MotionPresetName;
  duration?: number;
  delay?: number;
  easing?: string;
  fill?: FillMode;
}

export function prefersReducedMotion(target?: Window | null): boolean {
  const view = target ?? (typeof window === "undefined" ? null : window);
  return !!view?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

export function reducedMotionEnabled(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement?.dataset.motionReduced === "true" || prefersReducedMotion();
}

function optionsFor(input: MotionOptions = {}): KeyframeAnimationOptions {
  const preset = motionPreset(input.preset);
  return {
    duration: input.duration ?? preset.duration,
    delay: input.delay ?? 0,
    easing: input.easing ?? preset.easing,
    fill: input.fill ?? "both",
  };
}

/** Cancel the last animation this module started on an element. */
export function cancelMotion(element: Element | null | undefined): void {
  if (!element) return;
  const animation = active.get(element);
  if (!animation) return;
  try { animation.cancel(); } catch { /* already finished */ }
  active.delete(element);
}

export function hasActiveMotion(element: Element | null | undefined): boolean {
  return !!element && active.has(element);
}

export function animateElement(
  element: Animatable | null | undefined,
  keyframes: Keyframe[],
  input: MotionOptions = {},
): Animation | undefined {
  if (!element || typeof element.animate !== "function") return undefined;
  if (reducedMotionEnabled()) {
    // Still apply the end state so the caller is not left with a hidden or
    // offset element merely because motion is off.
    const last = keyframes[keyframes.length - 1];
    if (last && typeof last === "object") {
      for (const [property, value] of Object.entries(last)) {
        if (property === "offset" || property === "easing" || property === "composite") continue;
        (element as HTMLElement).style?.setProperty?.(
          property.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`),
          String(value),
        );
      }
    }
    return undefined;
  }
  cancelMotion(element);
  try {
    const animation = element.animate(keyframes, optionsFor(input));
    active.set(element, animation);
    animation.finished.catch(() => undefined).finally(() => {
      if (active.get(element) === animation) active.delete(element);
    });
    return animation;
  } catch {
    return undefined;
  }
}

export function enterElement(
  element: Animatable | null | undefined,
  input: MotionOptions = {},
): Animation | undefined {
  return animateElement(element, [
    { opacity: 0, transform: `translateY(${MOTION_DISTANCE.sm}px) scale(0.99)` },
    { opacity: 1, transform: "translateY(0) scale(1)" },
  ], { preset: "snappy", ...input });
}

export function exitElement(
  element: Animatable | null | undefined,
  input: MotionOptions = {},
): Animation | undefined {
  return animateElement(element, [
    { opacity: 1, transform: "translateY(0) scale(1)" },
    { opacity: 0, transform: `translateY(${MOTION_DISTANCE.xs}px) scale(0.99)` },
  ], { preset: "instant", ...input });
}

export async function finished(animation: Animation | undefined): Promise<void> {
  if (!animation) return;
  try { await animation.finished; } catch { /* cancelled */ }
}

export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") { resolve(); return; }
    requestAnimationFrame(() => resolve());
  });
}

export interface IndicatorGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Measure a target relative to the container's padding box. */
export function measureIndicator(
  container: HTMLElement | null,
  target: HTMLElement | null,
): IndicatorGeometry | null {
  if (!container || !target) return null;
  const parent = container.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  return {
    x: rect.left - parent.left + container.scrollLeft,
    y: rect.top - parent.top + container.scrollTop,
    width: rect.width,
    height: rect.height,
  };
}

export function geometryStyle(geometry: IndicatorGeometry | null, withHeight = false): string {
  if (!geometry) return "opacity:0";
  const width = Math.max(0, geometry.width);
  const height = withHeight ? `;height:${Math.max(0, geometry.height)}px;top:${geometry.y}px` : "";
  return `transform:translate3d(${geometry.x}px,0,0);width:${width}px${height}`;
}

export function focusableWithin(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(
    'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
  )).filter((element) => element.offsetParent !== null || element === document.activeElement);
}
