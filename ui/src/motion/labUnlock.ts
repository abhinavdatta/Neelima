// Entry point for the developer animation laboratory.
//
// The laboratory has no launcher in the application chrome. It is opened from
// Developer Mode only (Settings → Developer → Animation laboratory). The hidden
// Settings click sequence that used to unlock it was retired once Debug Mode
// gained its own Animation Laboratory entry: one undocumented gesture, one
// documented one, not two competing ones.

export const MOTION_LAB_UNLOCK_EVENT = "neelima:motion-lab-unlock";

/** Open the laboratory from Developer Mode. */
export function openMotionLab() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(MOTION_LAB_UNLOCK_EVENT, { detail: { source: "developer" } }));
}
