export interface StartupSnapshot {
  phase: "initializing" | "native_ready" | "main_loading" | "booting" | "ready" | "failed" | "shutting_down";
  message: string;
  sequence: number;
  error: string | null;
  theme: "light" | "dark" | "pure_dark" | "system" | "custom";
  handoff_complete: boolean;
}

export type SplashStepState = "done" | "active" | "pending";
export interface SplashStep {
  id: "core" | "window" | "workspace";
  label: string;
  state: SplashStepState;
}

export interface SplashViewState {
  sequence: number;
  theme: "light" | "dark";
  pureDark: boolean;
  stage: string;
  support: string;
  failed: boolean;
  busy: boolean;
  error: string;
  /** Boot stepper mirroring the real startup phases (v4.8.0 splash remake). */
  steps: SplashStep[];
}

const STEP_LABELS: Array<{ id: SplashStep["id"]; label: string }> = [
  { id: "core", label: "Initializing core" },
  { id: "window", label: "Preparing the application window" },
  { id: "workspace", label: "Loading your workspace" },
];

/** Map the Rust startup phase onto the three-step boot stepper. The labels
 *  mirror the phase meanings documented in startup.rs; `failed` keeps every
 *  step pending because the failure card replaces the stepper visually. */
function splashSteps(phase: StartupSnapshot["phase"]): SplashStep[] {
  let reached = 0;
  if (phase === "initializing") reached = 0;
  else if (phase === "native_ready" || phase === "main_loading") reached = 1;
  else if (phase === "booting") reached = 2;
  else if (phase === "ready" || phase === "shutting_down") reached = 3;
  else reached = -1; // failed
  return STEP_LABELS.map((step, index) => {
    let state: SplashStepState = "pending";
    if (reached === 3) state = "done"; // ready: every step completed
    else if (reached >= 0) state = index < reached ? "done" : index === reached ? "active" : "pending";
    return { id: step.id, label: step.label, state };
  });
}

export function projectStartupSnapshot(
  snapshot: StartupSnapshot,
  previousSequence = -1,
  prefersDark = false,
): SplashViewState | null {
  if (snapshot.sequence <= previousSequence) return null;
  const dark = snapshot.theme === "dark" || snapshot.theme === "pure_dark" || snapshot.theme === "custom"
    || (snapshot.theme === "system" && prefersDark);
  const failed = snapshot.phase === "failed" && !snapshot.handoff_complete;
  return {
    sequence: snapshot.sequence,
    theme: dark ? "dark" : "light",
    pureDark: snapshot.theme === "pure_dark",
    stage: snapshot.message,
    support: snapshot.phase === "booting"
      ? "Loading your saved workspace and application state"
      : snapshot.phase === "native_ready" || snapshot.phase === "main_loading"
        ? "Preparing the application window"
        : "Preparing your workspace",
    failed,
    busy: !failed && snapshot.phase !== "ready" && snapshot.phase !== "shutting_down",
    error: snapshot.error ?? "Neelima could not finish initializing. Close the app and launch it again.",
    steps: splashSteps(snapshot.phase),
  };
}
