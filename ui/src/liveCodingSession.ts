// Live coding session engine (v2.6.0 chat remake).
//
// Live coding is requested FROM the chat: the composer's Live-coding chip
// activates the session for the CURRENT chat and every send routes into this
// engine instead of the agent task. The engine owns the whole terminal-once
// stream contract (chunk* → exactly one of done/error/cancelled), the staged
// file list, diffs, the previewed+confirmed restore checkpoints and the
// mandatory "before live coding apply" snapshot — the same guarantees the
// dedicated workspace had, now tied to the chat that started it.
//
// The UI (LiveCodingPane) renders from getLiveSession() and calls the actions;
// it never holds stream state, so the composer and the chat card cannot drift
// apart. One session at a time: starting a new pass while one is streaming is
// refused (stop first), and leaving the chat (unmount of the embedded card or
// toggling the chip off) cancels an in-flight stream — no orphaned sends.
import { useEffect, useState } from "preact/hooks";
import { cmd, listen } from "./tauri";
import { toast } from "./store";
import { parseLiveCodeFiles, diffSummary, type StagedFile } from "./liveCoding";
import { createSnapshot, checkpointTimeMs, relTime, restoreCheckpoint } from "./checkpointActions";
import type { CheckpointRecord } from "./types";

export type LiveStreamState = "idle" | "streaming" | "reviewing" | "applying" | "done" | "error" | "cancelled";

export interface LiveCodeEvent {
  kind: "chunk" | "done" | "error" | "cancelled";
  request_id?: string;
  delta?: string;
  text?: string;
  message?: string;
}

export interface LiveProviderView {
  id: string;
  name: string;
  models: { slug: string }[];
}

export interface LiveCodingSession {
  active: boolean;
  state: LiveStreamState;
  streamText: string;
  lastPrompt: string;
  providerId: string;
  model: string;
  providers: LiveProviderView[];
  providersLoaded: boolean;
  staged: StagedFile[];
  expandedPath: string | null;
  errorText: string | null;
  requestId: string | null;
}

const session: LiveCodingSession = {
  active: false,
  state: "idle",
  streamText: "",
  lastPrompt: "",
  providerId: "",
  model: "",
  providers: [],
  providersLoaded: false,
  staged: [],
  expandedPath: null,
  errorText: null,
  requestId: null,
};

const listeners = new Set<() => void>();
const emit = () => { for (const fn of listeners) fn(); };

export function getLiveSession(): LiveCodingSession {
  return session;
}

export function subscribeLiveSession(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Preact hook: re-render the consumer whenever the session changes. */
export function useLiveSession(): LiveCodingSession {
  const [, force] = useState(0);
  useEffect(() => subscribeLiveSession(() => force((n) => n + 1)), []);
  return session;
}

// ---------------------------------------------------------------------------
// Event channel — subscribed exactly once, matching request ids.
// ---------------------------------------------------------------------------

let channelReady = false;
let channelSubscribers: (() => void) | undefined;

async function ensureChannel() {
  if (channelReady) return;
  channelReady = true;
  try {
    const stop = await listen<LiveCodeEvent>("live-code", (event) => {
      const payload = event.payload;
      if (payload.request_id && session.requestId && payload.request_id !== session.requestId) return;
      if (payload.kind === "chunk") {
        buffer += payload.delta ?? "";
        session.streamText = buffer;
        emit();
      } else if (payload.kind === "done") {
        finishStream(payload.text ?? buffer);
      } else if (payload.kind === "cancelled") {
        session.requestId = null;
        session.state = "cancelled";
        emit();
      } else if (payload.kind === "error") {
        session.requestId = null;
        session.state = "error";
        session.errorText = payload.message ?? "unknown stream error";
        emit();
      }
    });
    channelSubscribers = stop;
  } catch (error) {
    channelReady = false;
    throw error;
  }
}

/** Test/teardown helper: drop the singleton channel subscription. */
export function teardownLiveSessionChannel() {
  if (channelSubscribers) channelSubscribers();
  channelSubscribers = undefined;
  channelReady = false;
}

let buffer = "";
const applied = new Set<string>();

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

export async function ensureProviders(): Promise<LiveProviderView[]> {
  if (session.providersLoaded) return session.providers;
  const result = await cmd.apiProvidersList();
  session.providers = (result.providers ?? []).map((provider: any) => ({
    id: provider.id,
    name: provider.name,
    models: (provider.models ?? []).map((model: any) => ({ slug: model.slug })),
  }));
  if (session.providers.length && !session.providerId) {
    session.providerId = result.default ?? session.providers[0].id;
  }
  session.providersLoaded = true;
  emit();
  return session.providers;
}

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------

export function setActiveChatLiveCoding(on: boolean, opts: { cancelIfRunning?: boolean } = {}) {
  if (session.active === on) return;
  session.active = on;
  if (!on) {
    if (session.requestId) {
      void cmd.liveCodeStop(session.requestId).catch(() => {});
      session.requestId = null;
    }
    session.state = "idle";
    session.streamText = "";
    session.staged = [];
    session.errorText = null;
    session.expandedPath = null;
    buffer = "";
    applied.clear();
  }
  emit();
  if (on) void ensureProviders().catch(() => { /* surfaced on send */ });
}

export function resetLiveSessionForChatSwitch() {
  // A conversation switch ends the chat's live coding session: the stream and
  // staged files belong to the chat that produced them, never to the next one.
  setActiveChatLiveCoding(false);
}

export function liveCodingReady(): boolean {
  return !!session.providerId;
}

function newRequestId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The exact instruction the model receives. Exported so tests can assert the
 *  path-hint contract without starting a real stream. */
export function buildLiveCodingInstruction(prompt: string): string {
  return [
    "You are streaming code changes into the Neelima workspace.",
    "For every file you change, emit a fenced code block whose info string carries the workspace-relative path, for example:",
    "```ts path=src/main.ts",
    "…full file content…",
    "```",
    "Emit the FULL content of each changed file, one fenced block per file. Do not include any other file blocks.",
    "",
    "Task:",
    prompt,
  ].join("\n");
}

export function startLiveCoding(prompt: string): Promise<boolean> {
  return (async () => {
    if (!prompt.trim()) { toast("warn", "Describe the change before streaming code."); return false; }
    if (session.state === "streaming" || session.state === "applying") {
      toast("warn", session.state === "streaming" ? "A live-coding stream is already running — stop it first." : "Staged files are being applied — wait for that to finish.");
      return false;
    }
    const providers = await ensureProviders().catch((error) => {
      toast("error", `Could not load API providers: ${String(error)}`);
      return [] as LiveProviderView[];
    });
    if (!providers.length) {
      toast("info", "Add an API provider in Settings, Providers, API providers first — live coding streams from hosted API models.");
      return false;
    }
    if (!session.providerId) {
      session.providerId = session.providers[0]?.id ?? "";
    }
    await ensureChannel();
    session.lastPrompt = prompt.trim();
    session.requestId = newRequestId();
    buffer = "";
    session.streamText = "";
    session.staged = [];
    session.expandedPath = null;
    session.errorText = null;
    applied.clear();
    session.state = "streaming";
    emit();
    try {
      await cmd.liveCodeStart({ requestId: session.requestId, providerId: session.providerId, model: session.model, prompt: buildLiveCodingInstruction(prompt) });
      return true;
    } catch (error) {
      session.requestId = null;
      session.state = "error";
      session.errorText = String(error);
      emit();
      return false;
    }
  })();
}

export function stopLiveCoding() {
  if (session.requestId) void cmd.liveCodeStop(session.requestId).catch(() => {});
}

function finishStream(text: string) {
  session.requestId = null;
  session.streamText = text;
  void stageFiles(parseLiveCodeFiles(text));
}

async function stageFiles(parsed: { path: string; content: string }[]) {
  const next: StagedFile[] = [];
  for (const file of parsed) {
    let original = "";
    let isNew = true;
    try {
      const current = await cmd.fileText(file.path);
      original = current.content;
      isNew = false;
    } catch {
      original = "";
      isNew = true;
    }
    next.push({ path: file.path, content: file.content, original, isNew, applied: false });
  }
  session.staged = next;
  applied.clear();
  session.state = next.length ? "reviewing" : "idle";
  emit();
  if (!parsed.length) toast("info", "The reply contained no file blocks with a path hint (fence the code as ```lang path=src/file.ts).");
}

// ---------------------------------------------------------------------------
// Apply + checkpoints (same guarantees as the dedicated workspace)
// ---------------------------------------------------------------------------

/** Snapshot before files change, so an apply is always revertible. A refusal
 *  (an agent task is running) is reported by createSnapshot as guidance and
 *  must NOT block the apply: the agent gate owns checkpoint Git meanwhile. */
export async function checkpointBeforeApply(): Promise<boolean> {
  const outcome = await createSnapshot("before live coding apply");
  return !!outcome.created;
}

export async function applyStagedFile(file: StagedFile, options: { checkpoint?: boolean } = {}) {
  session.state = "applying";
  emit();
  if (options.checkpoint !== false) await checkpointBeforeApply();
  try {
    await cmd.fileSave(file.path, file.content, file.original);
    applied.add(file.path);
    session.staged = session.staged.map((item) => (item.path === file.path ? { ...item, applied: true } : item));
    toast("success", `Applied ${file.path}`);
  } catch (error) {
    // The baseline check refuses a stale apply (the file changed on disk
    // after staging) — that refusal is the protection working.
    toast("error", `Could not apply ${file.path}: ${String(error)}`);
  } finally {
    const pending = session.staged.some((item) => !applied.has(item.path));
    session.state = pending ? "reviewing" : "done";
    emit();
  }
}

export async function applyAllStaged() {
  session.state = "applying";
  emit();
  const pendingFiles = session.staged.filter((item) => !applied.has(item.path));
  if (pendingFiles.length) await checkpointBeforeApply();
  for (const file of pendingFiles) {
    try {
      await cmd.fileSave(file.path, file.content, file.original);
      applied.add(file.path);
      session.staged = session.staged.map((item) => (item.path === file.path ? { ...item, applied: true } : item));
    } catch (error) {
      toast("error", `Could not apply ${file.path}: ${String(error)}`);
    }
  }
  const count = session.staged.filter((item) => applied.has(item.path)).length;
  toast("success", `Applied ${count}/${session.staged.length} staged file(s).`);
  session.state = "done";
  emit();
}

export function setExpandedPath(path: string | null) {
  session.expandedPath = path;
  emit();
}

export function setProviderChoice(providerId: string, model: string) {
  session.providerId = providerId;
  session.model = model;
  emit();
}

// ---------------------------------------------------------------------------
// Checkpoint mirror (per workspace; rows shared with the chat section)
// ---------------------------------------------------------------------------

export interface LiveCheckpointMirror {
  list: CheckpointRecord[];
  hasWorkspace: boolean;
}

export async function loadLiveCheckpoints(workspacePath: string | null): Promise<LiveCheckpointMirror> {
  if (!workspacePath) return { list: [], hasWorkspace: false };
  try {
    const items = await cmd.checkpoints();
    return { list: Array.isArray(items) ? items.slice(0, 8) : [], hasWorkspace: true };
  } catch {
    return { list: [], hasWorkspace: true };
  }
}

export { checkpointTimeMs, relTime, restoreCheckpoint, diffSummary };
