/** Small session-local mode controller. Coding details remain in the existing
 * coding store; Study starts with its own empty, namespaced domain state. */
export type AppMode = "coding" | "study";
export type SessionMode = "none" | AppMode;
export type CodingRoute = "chat" | "provider" | "automations" | "marketplace" | "search" | "task" | "files";

export interface ModeSessionState {
  activeMode: AppMode | null;
  coding: { mounted: boolean; lastRoute: CodingRoute };
  study: {
    route: "overview";
    subjectId: string | null;
    documentId: string | null;
    sessionId: string | null;
  };
}

export function normalizeLastMode(value: unknown): AppMode | null {
  return value === "coding" || value === "study" ? value : null;
}

export function createModeSession(): ModeSessionState {
  return {
    activeMode: null,
    coding: { mounted: false, lastRoute: "chat" },
    study: { route: "overview", subjectId: null, documentId: null, sessionId: null },
  };
}

/** 3S-4b-0: Rust owns the active session mode. Commit the visible transition
 * only after Rust accepts it; a rejected command leaves the current surface
 * untouched. Saving `last_mode` stays outside this helper because it is a
 * presentation preference and must not gate the runtime transition. */
export async function commitModeSession(
  mode: SessionMode,
  send: (mode: SessionMode) => Promise<unknown>,
  commit: () => void | Promise<void>,
): Promise<{ ok: true } | { ok: false; error: unknown }> {
  try {
    await send(mode);
  } catch (error) {
    return { ok: false, error };
  }
  await commit();
  return { ok: true };
}

export function enterMode(state: ModeSessionState, mode: AppMode): ModeSessionState {
  return {
    ...state,
    activeMode: mode,
    coding: mode === "coding" ? { ...state.coding, mounted: true } : state.coding,
  };
}

export function returnToModeSelection(
  state: ModeSessionState,
  codingRoute: CodingRoute,
): ModeSessionState {
  return {
    ...state,
    activeMode: null,
    coding: { ...state.coding, lastRoute: codingRoute },
  };
}

export type TaskEventDisposition = "apply" | "buffer" | "ignore";

/** Task events are always owned by Coding, independent of the visible mode.
 * A stale task id is ignored; events during the current start handshake wait
 * for its task-started confirmation. */
export function taskEventDisposition(
  eventTaskId: unknown,
  activeTaskId: string | null,
  startPending: boolean,
  readOnlyTaskView: boolean,
): TaskEventDisposition {
  if (typeof eventTaskId !== "string") return "ignore";
  if (activeTaskId) return eventTaskId === activeTaskId ? "apply" : "ignore";
  return startPending && !readOnlyTaskView ? "buffer" : "ignore";
}

export function codingBackgroundActivity(input: {
  agentState: string;
  taskId: string | null;
  taskStartPending: boolean;
  pendingApprovals: number;
  bridgeApproval: boolean;
}): "running" | "approval" | null {
  if (input.pendingApprovals > 0 || input.agentState === "awaiting_approval" || input.bridgeApproval) return "approval";
  if (input.taskStartPending || (!!input.taskId && !["idle", "done", "error", "cancelled"].includes(input.agentState))) return "running";
  return null;
}
