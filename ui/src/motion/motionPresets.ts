// CSS-facing view of the motion contract. Components read the same values the
// runtime helpers use; the lab can override them on its own root without
// touching production defaults.
import {
  MOTION_DURATIONS,
  MOTION_EASINGS,
  MOTION_PRESETS,
  PRESS_SCALE,
  clampMotionValue,
  motionPreset,
  type MotionPreset,
  type MotionPresetName,
} from "./motionConfig";

export const motionPresets = MOTION_PRESETS;

export const MOTION_ROOT_VARIABLES = [
  "--motion-instant",
  "--motion-fast",
  "--motion-normal",
  "--motion-slow",
  "--motion-ease",
  "--motion-standard",
  "--motion-expressive",
  "--motion-press-scale",
] as const;

export function presetVariables(preset: MotionPreset): Record<string, string> {
  return {
    "--motion-duration": `${preset.duration}ms`,
    "--motion-easing": preset.easing,
    "--motion-spring-stiffness": String(preset.spring.stiffness),
    "--motion-spring-damping": String(preset.spring.damping),
    "--motion-spring-mass": String(preset.spring.mass),
  };
}

/** The production scale is fixed; the lab uses this only on its own root. */
export function tuningVariables(input: {
  duration?: number;
  easing?: string;
  stiffness?: number;
  damping?: number;
  mass?: number;
  delay?: number;
}): Record<string, string> {
  return {
    "--motion-lab-duration": `${clampMotionValue(input.duration ?? 240, 0, 2000)}ms`,
    "--motion-lab-easing": input.easing || MOTION_EASINGS.ease,
    "--motion-lab-stiffness": String(clampMotionValue(input.stiffness ?? 280, 1, 2000)),
    "--motion-lab-damping": String(clampMotionValue(input.damping ?? 28, 0, 200)),
    "--motion-lab-mass": String(clampMotionValue(input.mass ?? 1, 0.1, 20)),
    "--motion-lab-delay": `${clampMotionValue(input.delay ?? 0, 0, 2000)}ms`,
  };
}

export function resolvePreset(name: MotionPresetName): MotionPreset {
  return motionPreset(name);
}

export const MOTION_CSS_FALLBACKS = {
  instant: `${MOTION_DURATIONS.instant}ms`,
  fast: `${MOTION_DURATIONS.fast}ms`,
  normal: `${MOTION_DURATIONS.normal}ms`,
  slow: `${MOTION_DURATIONS.slow}ms`,
  ease: MOTION_EASINGS.ease,
  standard: MOTION_EASINGS.standard,
  expressive: MOTION_EASINGS.expressive,
  pressScale: String(PRESS_SCALE),
} as const;
