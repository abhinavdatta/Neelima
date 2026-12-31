// Tiny observable store (no external state lib — keeps the bundle small).
import { useState, useEffect } from "preact/hooks";
import type { AgentState, PendingCall, Settings, TaskMeta, TranscriptEntry, Adapter, WorkspaceEntry } from "./types";
import type { ProviderRequestStatus } from "./providerStatus";
import type { AgentChange } from "./agentChanges";
import type { EditorContextItem } from "./editorContext";
import type { SessionMode } from "./modeState";
import { cmd } from "./tauri";
import { clearUserImages } from "./userImageEcho";
import { classifyError, type ErrorHelp } from "./errorHelp";
import type { RepairOutcome, RepairProposal, UsageSummary, VerificationRecord } from "./aiq/types";

// v2.6.0: "live-coding" and "checkpoints" are no longer navigation views —
// live coding is requested from the chatbox and lives inside its chat, and
// checkpoints live inside each chat (with the full workspace history one
// click away from that same section).
// AIQ-5/AIQ-6: "usage" (Usage & billing) and "quality" (Quality Center) are
// read-only views over the AIQ layer (ui/src/aiq).
export type View = "chat" | "provider" | "automations" | "marketplace" | "search" | "task" | "tasks" | "task-manager" | "console-logs" | "files" | "usage" | "quality" | "learn";

export type ToastLevel = "success" | "info" | "warn" | "error";

/** `success` is a completed action; `info` is a state note or guidance. The two
 *  are deliberately separate so a confirmation never shares the neutral tone.
 *  Error toasts additionally carry `help`: the plain-language explanation and
 *  (when the problem is common) the fix steps produced by classifyError. */
export interface Toast { id: number; level: ToastLevel; text: string; help?: ErrorHelp }

/** A critical error (unknown or bug-shaped) surfaces as a dismissible dialog
 *  with "Copy error log" / "Report on GitHub" actions instead of a toast that
 *  vanishes after six seconds. One at a time; the newest replaces the last. */
export interface CriticalError { text: string; help: ErrorHelp; at: number }

export interface RuntimeNotice {
  kind: "human-verification-required" | "session-expired" | "attachment-progress";
  noticeKind?: string;
  noticeDetail?: string;
  provider?: string;
  at: number;
}

export interface State {
  view: View;
  runtimeNotice: RuntimeNotice | null;
  entries: TranscriptEntry[];
  agentState: AgentState;
  agentText: string | null;
  /// Live, display-only preview of an in-progress provider reply (local model
  /// chunks appended; web provider sends a capped accumulated tail).
  streamText: string;
  taskId: string | null;
  taskStartPending: boolean;
  taskStartRequestId: string | null;
  /// Live coding is requested from the chat itself (v2.6.0): the composer's
  /// chip activates it for the CURRENT chat, sends route into the live-coding
  /// engine, and the transcript embeds the session card. Cleared with the
  /// conversation (resetTask) — never carried into another chat.
  liveCodingActive: boolean;
  activeTaskSkills: string[];
  pendingCalls: PendingCall[];
  relayOutbound: string | null;
  commandChunks: Record<string, string>;
  settings: Settings | null;
  adapters: Adapter[];
  providers: any;
  workspaces: WorkspaceEntry[];
  activeWorkspace: string | null;
  activeWorkspacePath: string | null;
  tasks: TaskMeta[];
  openTask: TaskMeta | null;
  toasts: Toast[];
  criticalError: CriticalError | null;
  terminalOpen: boolean;
  diffEntry: {
    taskId: string;
    entryId: number;
    /** In-app preview (agent proposal or a native editor save). */
    preview?: { path: string; old: string; new: string; apply?: () => Promise<void> };
  } | null;
  providerSelected: string; // provider id for the composer chip
  providerModels: string[];
  searchResults: TaskMeta[];
  searchQuery: string;
  taskStartedAt: number | null;
  settingsOpen: boolean;
  composerText: string;
  providerMounted: boolean;
  providerAuthOpen: boolean;
  providerLoginWaiting: boolean;
  providerLoginState: "unknown" | "loading" | "challenge" | "logged_in" | "logged_out";
  providerBridgeError: string | null;
  /// Latest provider request-contract state (metadata only; never reply text).
  /** Live caret in the active native editor, or null when no editor has focus. */
  editorCursor: { path: string; line: number; column: number } | null;
  /** Last terminal lifecycle state reported by TerminalPanel (display only). */
  terminalState: import("./statusBar").TerminalState;
  providerRequest: ProviderRequestStatus | null;
  /// Human-readable note about a rejected/late provider push or a bounded
  /// protocol event, shown next to the provider wait state.
  providerEventNote: string | null;
  /// Why the provider's sign-in state could not be confirmed, if it could not.
  providerLoginReason: string | null;
  /// Bounded, metadata-only record of provider lifecycle events the UI
  /// actually received (no prompt or reply text). Included in diagnostics.
  providerEvents: Array<{ state: string; at: number; requestId: string | null }>;
  bridgeApproval: { request_id: string; tool: string; args: any; site: string; risk: string } | null;
  /// Multi-tab native editor documents. `editorWorkspaceTag` records which
  /// workspace the stored drafts belong to: when the active workspace changes
  /// the documents are dropped (stale drafts would save into the wrong tree).
  editorDocs: import("./editorTabs").DocRec[];
  editorActivePath: string;
  editorWorkspaceTag: string | null;
  /** Named, coloured tab groups for the open editor tabs. */
  editorTabGroups: import("./editorTabs").TabGroup[];
  /** User preference: the left navigation rail shows icons only. */
  sidebarCollapsed: boolean;
  /// CP9: explicit, one-shot editor context attached to the next prompt. The
  /// workspace is stored on every item; only the current workspace's items are
  /// displayed or sent. Cleared on task reset and after an accepted prompt.
  editorContexts: EditorContextItem[];
  /// Verified agent writes (CP6). Bounded, deduped by task/call/path; the
  /// workspace tag is part of every entry so another tree's change is ignored.
  agentChanges: AgentChange[];
  /// Change keys already reconciled by the explorer (CP10). This lives in the
  /// session store, not in FileTree, so switching away from Files does not
  /// forget which changes still need their row marker / clean-tab reload.
  agentHandledKeys: string[];
  /// Increments once per accepted change, so the explorer reconciles on real
  /// events instead of polling.
  agentChangeTick: number;
  /// 3S-3: bumped by Settings/Marketplace after a skill is created, edited,
  /// enabled, installed or removed, so the composer reloads its library
  /// instead of offering stale rows. Not reset with the task.
  skillsRevision: number;
  /// 3S-4b-3: the mode Rust currently owns. `none` until a mode is chosen; set
  /// only after the backend accepted the transition, never optimistically.
  sessionMode: SessionMode;
  /// AIQ-6 registry: verification records collected from this session's
  /// transcript (verification_report entries). Read by the Quality Center
  /// view; NOT reset with the conversation — records carry their own
  /// conversation_id. Bounded in aiq/store.ts.
  aiqRecords: VerificationRecord[];
  /// AIQ-7 registry: repair proposals and outcomes seen this session.
  aiqRepairs: Array<{ kind: "proposal"; proposal: RepairProposal; at: number } | { kind: "outcome"; outcome: RepairOutcome; at: number }>;
  /// AIQ-5 usage summary as last loaded. Null = not connected (honest empty
  /// state in the Usage view); never pre-filled.
  usageSummary: UsageSummary | null;
}

const initial: State = {
  view: "chat",
  runtimeNotice: null,
  entries: [],
  agentState: "idle",
  agentText: null,
  streamText: "",
  taskId: null,
  taskStartPending: false,
  taskStartRequestId: null,
  liveCodingActive: false,
  activeTaskSkills: [],
  pendingCalls: [],
  relayOutbound: null,
  commandChunks: {},
  settings: null,
  adapters: [],
  providers: null,
  workspaces: [],
  activeWorkspace: null,
  activeWorkspacePath: null,
  tasks: [],
  openTask: null,
  toasts: [],
  criticalError: null,
  terminalOpen: false,
  diffEntry: null,
  providerSelected: "ollama",
  providerModels: [],
  searchResults: [],
  searchQuery: "",
  taskStartedAt: null,
  settingsOpen: false,
  composerText: "",
  providerMounted: false,
  providerAuthOpen: false,
  providerLoginWaiting: false,
  providerLoginState: "unknown",
  providerBridgeError: null,
  editorCursor: null,
  terminalState: "closed",
  providerRequest: null,
  providerEventNote: null,
  providerLoginReason: null,
  providerEvents: [],
  bridgeApproval: null,
  editorDocs: [],
  editorActivePath: "",
  editorWorkspaceTag: null,
  editorTabGroups: [],
  sidebarCollapsed: false,
  editorContexts: [],
  agentChanges: [],
  agentHandledKeys: [],
  agentChangeTick: 0,
  skillsRevision: 0,
  sessionMode: "none",
  aiqRecords: [],
  aiqRepairs: [],
  usageSummary: null,
};

let state: State = initial;
const listeners = new Set<() => void>();

export function getState(): State {
  return state;
}

export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === "function" ? (patch as (s: State) => Partial<State>)(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

/**
 * Reload the Recent-tasks mirror. The backend owns task records; the sidebar
 * only displays them, so a chat started in this session has to be re-read from
 * the history store or it stays invisible until the next launch. A failed or
 * malformed read keeps the list it already has — a refresh must never fail the
 * send that triggered it.
 */
export async function refreshTasks(): Promise<void> {
  try {
    const tasks = await cmd.historyTasks();
    if (Array.isArray(tasks)) setState({ tasks });
  } catch {
    // Keep the current list; the next refresh retries.
  }
}

export function useStore(): State {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return state;
}

let toastId = 0;
export function toast(level: Toast["level"], text: string) {
  const id = ++toastId;
  if (level === "error") {
    // Every error toast now gets an explanation. Recognised common errors stay
    // as toasts (with the fix steps appended); everything else — bug-shaped or
    // unknown — is escalated to the critical-error dialog, which does not
    // self-dismiss and carries the copy-log / report-on-GitHub actions.
    const help = classifyError(text);
    if (help.severity === "critical") {
      setState((s) => ({ criticalError: { text, help, at: Date.now() } }));
      return;
    }
    setState((s) => ({ toasts: [...s.toasts, { id, level, text, help }] }));
    // Errors need longer than confirmations: the reader has to parse the fix.
    setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 10000);
    return;
  }
  setState((s) => ({ toasts: [...s.toasts, { id, level, text }] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 6000);
}

export function dismissCriticalError() {
  setState({ criticalError: null });
}

export function resetTask() {
  clearUserImages(); // echoed paste previews die with the conversation view
  setState({
    entries: [], taskId: null, taskStartPending: false, taskStartRequestId: null, activeTaskSkills: [], agentState: "idle", agentText: null, streamText: "", pendingCalls: [],
    // Live coding belongs to the chat that started it: a conversation switch
    // (resetTask) always ends the session and the embedded card unmounts.
    liveCodingActive: false,
    relayOutbound: null, commandChunks: {}, openTask: null, taskStartedAt: null, view: "chat", composerText: "", editorContexts: [],
    providerRequest: null, providerEventNote: null, providerEvents: [],
  });
}
