// Neelima motion contract.
//
// One source of truth for durations, easing curves and springs. Screens and
// components must consume these values (through CSS variables or the runtime
// helpers) instead of inventing local timings. The numbers are deliberately
// short: navigation should feel immediate, not animated for its own sake.

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
}

export interface MotionPreset {
  duration: number;
  easing: string;
  spring: SpringConfig;
}

export const MOTION_DURATIONS = {
  instant: 100,
  fast: 160,
  normal: 240,
  slow: 360,
} as const;

export const MOTION_EASINGS = {
  standard: "cubic-bezier(0.2, 0, 0, 1)",
  ease: "cubic-bezier(0.22, 1, 0.36, 1)",
  expressive: "cubic-bezier(0.34, 1.3, 0.64, 1)",
  accelerate: "cubic-bezier(0.3, 0, 1, 1)",
  decelerate: "cubic-bezier(0, 0, 0, 1)",
} as const;

export type MotionPresetName = "instant" | "snappy" | "smooth" | "expressive";

export const MOTION_PRESETS: Record<MotionPresetName, MotionPreset> = {
  instant: {
    duration: MOTION_DURATIONS.instant,
    easing: MOTION_EASINGS.standard,
    spring: { stiffness: 500, damping: 40, mass: 1 },
  },
  snappy: {
    duration: MOTION_DURATIONS.fast,
    easing: MOTION_EASINGS.ease,
    spring: { stiffness: 420, damping: 32, mass: 1 },
  },
  smooth: {
    duration: MOTION_DURATIONS.normal,
    easing: MOTION_EASINGS.ease,
    spring: { stiffness: 280, damping: 28, mass: 1 },
  },
  expressive: {
    duration: MOTION_DURATIONS.slow,
    easing: MOTION_EASINGS.expressive,
    spring: { stiffness: 220, damping: 20, mass: 1 },
  },
};

export const DEFAULT_MOTION_PRESET: MotionPresetName = "smooth";

/** The universal press scale. Small enough to read as feedback, not movement. */
export const PRESS_SCALE = 0.97;

/** Distance budgets for entrance/exit. Keep these small in dense desktop UI. */
export const MOTION_DISTANCE = {
  xs: 3,
  sm: 5,
  md: 8,
} as const;

export function motionPreset(name: MotionPresetName = DEFAULT_MOTION_PRESET): MotionPreset {
  return MOTION_PRESETS[name] ?? MOTION_PRESETS[DEFAULT_MOTION_PRESET];
}

export function clampMotionValue(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}
