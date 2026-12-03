// Presentation mapping for persisted task metadata. Rust stores the agent
// state's Debug form (done, cancelled, error) plus "running"; keeping the
// label and tone here avoids three different string literals in the UI.

export type TaskTone = "ok" | "warn" | "error" | "neutral";

const LABELS: Record<string, string> = {
  done: "Completed",
  completed: "Completed",
  success: "Completed",
  running: "Running",
  started: "Running",
  in_progress: "Running",
  cancelled: "Interrupted",
  interrupted: "Interrupted",
  error: "Failed",
  failed: "Failed",
};

const TONES: Record<string, TaskTone> = {
  done: "ok",
  completed: "ok",
  success: "ok",
  running: "warn",
  started: "warn",
  in_progress: "warn",
  cancelled: "warn",
  interrupted: "warn",
  error: "error",
  failed: "error",
};

function key(status: string | null | undefined): string {
  return String(status ?? "").trim().toLowerCase();
}

export function taskStatusLabel(status: string | null | undefined): string {
  const value = key(status);
  if (!value) return "Unknown";
  return LABELS[value] ?? value.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function taskStatusTone(status: string | null | undefined): TaskTone {
  return TONES[key(status)] ?? "neutral";
}
