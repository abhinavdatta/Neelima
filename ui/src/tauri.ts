// Thin typed wrappers over the Tauri command surface + the single "evt" event
// channel. Every command here is label-checked on the Rust side.
import { invoke } from "@tauri-apps/api/core";
import type { Adapter, Settings, TaskMeta, TranscriptEntry, WorkspaceEntry } from "./types";
import { recordIpcFailure, recordIpcInvocation } from "./developer/diagnostics/core";

/** 3R-2: one startup read. `active` is the workspace actually opened, so a
 *  saved folder that no longer exists arrives as null plus a `warnings` entry
 *  instead of a half-initialised shell. */
export interface BootState {
  settings: Settings;
  workspaces: WorkspaceEntry[];
  active: string | null;
  active_workspace_path: string | null;
  adapters: Adapter[];
  providers: any;
  tasks: TaskMeta[];
  warnings: string[];
}

export interface AuthoringProviderTarget {
  profile_id: string;
  name: string;
  url: string;
  adapter: string;
}

/** 3S-4b-1 start result. Local/manual providers return `started`; a web
 *  provider stops at `awaiting_consent` with the exact server-generated
 *  prompt and no transmission. */
export interface AuthoringStartResult {
  request_id: string;
  status: "started" | "awaiting_consent";
  provider?: AuthoringProviderTarget;
  prompt?: string;
  new_chat?: boolean;
  requires_acknowledgement?: boolean;
  consent_expires_in_ms?: number;
}

/** 3S-4b-2 confirm: the consent was consumed and the silent web-authoring run
 *  was started. Progress arrives as `skill-authoring` events for this request
 *  ID; the exact approved prompt is echoed so a UI can display what was sent. */
export interface AuthoringConfirmResult {
  request_id: string;
  status: "started";
  provider: AuthoringProviderTarget;
  prompt: string;
}

export const cmd = {
  pickWorkspace: () => invoke<string | null>("ui_pick_workspace"),
  workspaceAdd: (path: string) => invoke<{ name: string; path: string }>("ui_workspace_add", { path }),
  workspaceList: () => invoke<{ workspaces: any[]; active: string | null }>("ui_workspace_list"),
  workspaceUse: (id: string) => invoke<void>("ui_workspace_use", { id }),
  workspaceRemove: (id: string) => invoke<{ removed: string; path: string }>("ui_workspace_remove", { id }),
  workspaceRename: (id: string, name: string) => invoke<{ id: string; name: string }>("ui_workspace_rename", { id, name }),
  workspaceOpenInExplorer: (id?: string) => invoke<void>("ui_workspace_open_in_explorer", { id: id ?? null }),
  // CP5: the listing reports whether it was capped (and how many entries could
  // not be read) so the explorer can state the truth instead of implying the
  // folder is complete.
  tree: (path: string) => invoke<{ path: string; entries: { name: string; dir: boolean; path: string }[]; truncated?: boolean; limit?: number; unreadable?: number }>("ui_tree", { path }),
  filePreview: (path: string, offset = 0) => invoke<{ path: string; content: string; offset: number; line_limit: number; size_bytes: number; has_more: boolean }>("ui_file_preview", { path, offset }),
  fileText: (path: string) => invoke<{ path: string; content: string; bytes: number }>("ui_file_text", { path }),
  fileRename: (path: string, newName: string) =>
    invoke<{ from: string; path: string; name: string }>("ui_file_rename", { path, newName }),
  // Checkpoint 4: `expectedOriginal` is the exact baseline the reviewed diff
  // was computed against; the Rust command re-verifies it against the disk
  // right before the atomic replacement and rejects with "CONFLICT::…" when
  // the file changed externally. It is REQUIRED (CP4 closeout): there is no
  // baseline-free save path, on either side of the boundary.
  fileSave: (path: string, content: string, expectedOriginal: string) =>
    invoke<{ path: string; bytes: number; lines: number }>("ui_file_save", {
      path,
      content,
      expectedOriginal,
    }),
  boot: () => invoke<BootState>("ui_boot"),
  startupHandoff: (success: boolean) => invoke<void>("ui_startup_handoff", { success }),
  settingsGet: () => invoke<Settings>("ui_settings_get"),
  settingsSet: (s: Settings) => invoke<Settings>("ui_settings_set", { next: s }),
  modeSetLast: (mode: "coding" | "study") => invoke<"coding" | "study">("ui_mode_set_last", { mode }),
  modeSessionSet: (mode: "none" | "coding" | "study") => invoke<"none" | "coding" | "study">("ui_mode_session_set", { mode }),
  /** Study Mode answer: Rust builds the prompt from Study-only inputs (question,
   *  earlier turns, one study document) and returns the full reply. It works
   *  only while the runtime mode is Study. Browser chats, API providers and
   *  local models can answer; the manual relay is refused. */
  studyAsk: (args: {
    providerId: string;
    conversationId: string;
    question: string;
    document: { title: string; text: string } | null;
    history: { role: "user" | "assistant"; content: string }[];
  }) => invoke<string>("ui_study_ask", {
    providerId: args.providerId,
    conversationId: args.conversationId,
    question: args.question,
    document: args.document,
    history: args.history,
  }),
  /** Stop waiting for the current Study answer. Mode-gated like studyAsk. */
  studyStop: () => invoke<void>("ui_study_stop"),
  adaptersList: () => invoke<Adapter[]>("ui_adapters_list"),
  adaptersOpenFolder: () => invoke<void>("ui_adapters_open_folder"),
  inspectorStart: (name: string, url: string) => invoke<void>("ui_adapter_start_inspector", { name, url }),
  inspectorCapture: (kind: string) => invoke<{ kind: string; selector: string }>("ui_adapter_capture", { kind }),
  inspectorFinish: () => invoke<Adapter>("ui_adapter_finish_inspector"),
  providersLogin: (profileId: string) => invoke<void>("ui_providers_login", { profileId }),
  providersClose: () => invoke<void>("ui_providers_close"),
  providerClearSession: (profileId: string) => invoke<void>("ui_provider_clear_session", { profileId }),
  providersList: () => invoke<any>("ui_providers_list"),
  // Hosted API providers. Every response is redacted: a saved key is never
  // returned to the webview, only `has_key`.
  apiProvidersList: () => invoke<{
    providers: import("./types").ApiProviderView[];
    catalog: { slug: string; name: string; kind: string; base_url: string; key_hint: string }[];
    default: string | null;
    storage_error?: string | null;
  }>("ui_api_providers_list"),
  apiProviderSave: (config: import("./types").ApiProviderCfg, apiKey: string | null) =>
    invoke<{ provider: import("./types").ApiProviderView; key_set: boolean; key_cleared: boolean }>(
      "ui_api_provider_save",
      { config, apiKey },
    ),
  apiProviderValidate: (id: string) => invoke<{ status: string; message: string; models: string[]; http_status?: number | null }>(
    "ui_api_provider_validate",
    { id },
  ),
  /** Probe an unsaved provider + key. Nothing is persisted. */
  apiProviderTest: (config: import("./types").ApiProviderCfg, apiKey: string) =>
    invoke<{ status: string; message: string; models: string[]; http_status?: number | null }>(
      "ui_api_provider_test",
      { config, apiKey },
    ),
  apiProviderModels: (id: string) => invoke<string[]>("ui_api_provider_models", { id }),
  apiProviderSetDefault: (id: string | null) => invoke<{ default: string | null }>("ui_api_provider_set_default", { id }),
  apiProviderRemove: (id: string) => invoke<{ removed: string; key_removed: boolean }>("ui_api_provider_remove", { id }),
  providerDiagnose: () => invoke<any>("ui_provider_diagnose"),
  requestLog: () => invoke<any[]>("ui_request_log"),
  captureReply: () => invoke<{ delivered: boolean; len?: number; reason?: string }>("ui_capture_reply"),
  providerProbe: (providerId: string) => invoke<{ ok: boolean; ready: boolean; reply: string; elapsed_ms: number; request_id: string | null }>("ui_provider_probe", { providerId }),
  modelsLocal: (kind: "ollama" | "lmstudio") => invoke<string[]>("ui_models_local", { kind }),
  contextPreview: (prompt: string, providerId: string, exclude: string[] = [], taskId: string | null = null, enabled = false, excludeEditor: string[] = []) =>
    invoke<import("./contextPreview").ContextPreview>("ui_context_preview", { prompt, providerId, exclude, excludeEditor, taskId, enabled }),
  /**
   * SEC-002 Phase C: the only call that can authorize project context. The
   * backend recomputes the selection and opens a NATIVE OS dialog; the token it
   * returns exists only if the user answered that dialog. There is no argument
   * here that can claim approval, and nothing else mints a token.
   */
  contextConfirm: (previewId: string) =>
    invoke<{ approved: boolean; confirmation_required: boolean; consent_token: string | null; files: number; bytes: number }>(
      "ui_context_confirm",
      { previewId },
    ),
  taskStart: (prompt: string, providerId: string, requestId: string, skillIds: string[] = [], skillBudget = 8192, context: { enabled: boolean; exclude: string[]; exclude_editor?: string[]; consent_token?: string | null } = { enabled: false, exclude: [] }) =>
    invoke<string>("ui_task_start", { prompt, providerId, skillIds, skillBudget, requestId, context }),
  taskStop: () => invoke<void>("ui_task_stop"),
  taskContinue: (taskId: string, providerId: string, prompt: string, requestId: string, context: { enabled: boolean; exclude: string[]; exclude_editor?: string[]; consent_token?: string | null } = { enabled: false, exclude: [] }, skillIds: string[] = [], skillBudget = 8192) =>
    invoke<string>("ui_task_continue", { taskId, providerId, prompt, requestId, context, skillIds, skillBudget }),
  approve: (decisions: { id: string; approved: boolean }[]) => invoke<void>("ui_approve", { decisions }),
  bridgeApprove: (requestId: string, approved: boolean, reason?: string) => invoke<boolean>("browser_bridge_decide", { requestId, approved, reason: reason ?? null }),
  relayReply: (text: string) => invoke<void>("ui_relay_reply", { text }),
  webviewMode: (mode: "provider" | "chat") => invoke<void>("ui_webview_mode", { mode }),
  webviewRect: (x: number, y: number, w: number, h: number) => invoke<void>("ui_webview_rect", { x, y, w, h }),
  syncViewport: () => invoke<void>("ui_sync_viewport"),
  termCreate: () => invoke<number>("ui_terminal_create"),
  termWrite: (id: number, data: string) => invoke<void>("ui_terminal_write", { id, data }),
  termResize: (id: number, rows: number, cols: number) => invoke<void>("ui_terminal_resize", { id, rows, cols }),
  termKill: (id: number) => invoke<void>("ui_terminal_kill", { id }),
  taskManagerSnapshot: () => invoke<import("./taskManager").TaskManagerSnapshot>("ui_task_manager_snapshot"),
  diagnosticsLog: (record: import("./diagnostics").DiagnosticRecord) =>
    invoke<void>("ui_diagnostics_log", { level: record.level, source: record.source, message: record.message }),
  diagnosticsRead: () => invoke<{
    log_path: string | null;
    logs: string[];
    previous_session_ended_uncleanly: boolean;
  }>("ui_diagnostics_read"),
  diagnosticsReport: () => invoke<{ path: string; content: string; log_lines: number }>("ui_diagnostics_report"),
  checkpoints: () => invoke<any[]>("ui_checkpoint_list"),
  checkpointCreate: (label: string) =>
    invoke<{ id: string; ts: number; label: string; excluded?: string[] }>("ui_checkpoint_create", { label }),
  checkpointRestorePreview: (id: string) =>
    invoke<{ checkpoint: string; checkpoint_files: number; tracked_files_to_remove: number; excluded?: string[] }>("ui_checkpoint_restore_preview", { id }),
  checkpointRestore: (id: string) => invoke<any>("ui_checkpoint_restore", { id }),
  historyTasks: () => invoke<TaskMeta[]>("ui_history_tasks"),
  historyOpen: (taskId: string) => invoke<TranscriptEntry[]>("ui_history_open", { taskId }),
  searchTasks: (q: string) => invoke<TaskMeta[]>("ui_search_tasks", { q }),
  diffGet: (taskId: string, entryId: number) => invoke<{ path: string; old: string; new: string }>("ui_diff_get", { taskId, entryId }),
  taskRename: (id: string, title: string) => invoke<{ id: string; title: string }>("ui_task_rename", { id, title }),
  taskDelete: (id: string) => invoke<{ removed: string }>("ui_task_delete", { id }),
  appInfo: () => invoke<any>("ui_app_info"),
  wallpaperColor: () => invoke<string | null>("ui_wallpaper_color"),
  skillsList: () => invoke<any[]>("ui_skills_list"),
  skillPreview: (repoUrl: string, branch: string, path: string, location: string) => invoke<any>("ui_skill_preview", { repoUrl, branch, path, location }),
  skillInstall: (preview: any, location: string, replaceExisting: boolean) => invoke<any>("ui_skill_install", { preview, location, replaceExisting }),
  skillSetEnabled: (location: string, id: string, enabled: boolean) => invoke<void>("ui_skill_set_enabled", { location, id, enabled }),
  skillUninstall: (location: string, id: string) => invoke<void>("ui_skill_uninstall", { location, id }),
  skillReveal: (location: string, id: string) => invoke<void>("ui_skill_reveal", { location, id }),
  skillUpdatePreview: (location: string, id: string) => invoke<any>("ui_skill_update_preview", { location, id }),
  /** 3S-5J: app-library only. Rust resolves the root and re-checks that the
   *  installed manifest is genuinely GitHub; this call never sends a path. */
  skillDetach: (id: string) => invoke<void>("ui_skill_detach", { id }),
  skillRead: (location: string, id: string) => invoke<string>("ui_skill_read", { location, id }),
  skillLocalCreate: (files: Record<string, string>) => invoke<any>("ui_skill_local_create", { files }),
  skillLocalSave: (id: string, files: Record<string, string>, expectedUpdatedAt: number) => invoke<any>("ui_skill_local_save", { id, files, expectedUpdatedAt }),
  skillLocalFiles: (id: string) => invoke<{ path: string; size: number }[]>("ui_skill_local_files", { id }),
  skillFileRead: (id: string, path: string) => invoke<string>("ui_skill_file_read", { id, path }),
  // 3S-4a/3S-4b-1: Rust owns the authoring state machine and issues the
  // request ID. The caller supplies only a description and an allowed provider
  // id; it can never choose or reuse the identity of a consent slot.
  skillAuthorStart: (description: string, providerId: string) =>
    invoke<AuthoringStartResult>("ui_skill_author_start", { description, providerId }),
  skillAuthorAcknowledge: (requestId: string) =>
    invoke<void>("ui_skill_author_acknowledge", { requestId }),
  skillAuthorConfirm: (requestId: string) =>
    invoke<AuthoringConfirmResult>("ui_skill_author_confirm", { requestId }),
  skillAuthorCancel: (requestId: string) => invoke<void>("ui_skill_author_cancel", { requestId }),
  skillAuthorReply: (requestId: string, text: string) => invoke<void>("ui_skill_author_reply", { requestId, text }),
  openGitHub: (url: string) => invoke<void>("ui_open_github", { url }),
  // Sound effects: list the app-data folder, read one file as base64 (decoded
  // locally with the Web Audio API), or reveal the folder.
  soundEffectsList: () => invoke<{ dir: string; files: { file: string; name: string; bytes: number }[] }>("ui_sound_effects_list"),
  soundEffectData: (file: string) => invoke<string>("ui_sound_effect_data", { file }),
  soundEffectsOpenFolder: () => invoke<void>("ui_sound_effects_open_folder"),
};

// Developer diagnostics: count every command and record rejections with the
// command label. Wrapping the exported object is enough because every call site
// goes through `cmd`; Tauri's own internals object is read-only.
for (const [name, fn] of Object.entries(cmd)) {
  if (typeof fn !== "function") continue;
  (cmd as unknown as Record<string, (...args: any[]) => Promise<unknown>>)[name] = (...args: any[]) => {
    recordIpcInvocation();
    return (fn as (...a: any[]) => Promise<unknown>)(...args).catch((error) => {
      recordIpcFailure(name, error);
      throw error;
    });
  };
}

export { listen } from "@tauri-apps/api/event";
