// Public surface of the shared motion system. Screens import from here rather
// than reaching into individual modules, so the contract can grow without
// touching every call site.
export {
  DEFAULT_MOTION_PRESET,
  MOTION_DISTANCE,
  MOTION_DURATIONS,
  MOTION_EASINGS,
  MOTION_PRESETS,
  PRESS_SCALE,
  clampMotionValue,
  motionPreset,
  type MotionPreset,
  type MotionPresetName,
  type SpringConfig,
} from "./motionConfig";

export {
  MOTION_CSS_FALLBACKS,
  MOTION_ROOT_VARIABLES,
  motionPresets,
  presetVariables,
  resolvePreset,
  tuningVariables,
} from "./motionPresets";

export {
  animateElement,
  cancelMotion,
  enterElement,
  exitElement,
  finished,
  focusableWithin,
  geometryStyle,
  hasActiveMotion,
  measureIndicator,
  nextFrame,
  prefersReducedMotion,
  reducedMotionEnabled,
  type IndicatorGeometry,
  type MotionOptions,
} from "./motionUtils";

export { useMotion, usePresence, useReducedMotion, useSelectionIndicator, type PresenceState } from "./useMotion";

export { springFrames, springKeyframes, type SpringFrame, type SpringSampleOptions } from "./spring";

export { auditInteractiveElements, summarizeAudit, type AuditSummary, type ControlAuditRow, type ControlKind } from "./audit";
