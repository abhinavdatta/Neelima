export interface StartupSnapshot {
  phase: "initializing" | "native_ready" | "main_loading" | "booting" | "ready" | "failed" | "shutting_down";
  message: string;
  sequence: number;
  error: string | null;
  theme: "light" | "dark" | "pure_dark" | "system" | "custom";
  handoff_complete: boolean;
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
  };
}
