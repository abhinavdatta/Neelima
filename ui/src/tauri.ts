// Thin typed wrappers over the Tauri command surface + the single "evt" event
// channel. Every command here is label-checked on the Rust side.
import { invoke } from "@tauri-apps/api/core";
import type { Adapter, CheckpointRecord, CheckpointRestorePreview, CheckpointRestoreResult, Settings, TaskMeta, TranscriptEntry, WorkspaceEntry } from "./types";
import type { LanguagePackManifest } from "./i18n/languagePack";
import { recordIpcFailure, recordIpcInvocation } from "./developer/diagnostics/core";

/** One installed .nelanguage pack, as reported by the Rust installer. */
export interface LanguagePackInfo {
  id: string;
  name: string;
  author: string;
  locale: string;
  pack_version: string;
  description?: string;
  min_neelima_version?: string;
}

/** One OS-forwarded install result (double-click / Open With), as emitted
 *  by the single-instance/startup forwarding in lib.rs. */
export interface LanguagePackPendingEntry {
  ok: boolean;
  manifest?: LanguagePackManifest;
  error?: string;
  path: string;
}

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

// ---------------------------------------------------------------------------
// Data Controls types (mirror src-tauri/src/datacontrols.rs / commands_data.rs)
// ---------------------------------------------------------------------------

export interface ArchivePreviewConversation {
  id: string;
  title: string;
  tasks: number;
  messages: number;
  started_ms: number;
  ended_ms: number | null;
  provider: string;
  workspace: string;
  already_present_tasks: number;
}

export interface ArchivePreview {
  path: string;
  file_name: string;
  bytes: number;
  integrity: string;
  format: string;
  version: number;
  app_version: string;
  created_at_ms: number;
  counts: { conversations: number; tasks: number; messages: number; attachments: number };
  conversations: ArchivePreviewConversation[];
  study: { conversations: number; messages: number } | null;
  study_payload: unknown | null;
  warnings: string[];
  errors: string[];
}

export interface DataArchiveInfo {
  file: string;
  path: string;
  bytes: number;
  modified_ms: number;
  conversations: number;
  tasks: number;
  messages: number;
  created_at_ms: number | null;
  app_version: string | null;
  sha256: string | null;
  error: string | null;
}

/** One diagnostic log file as listed in Data Controls → Logs. */
export interface LogFileInfo {
  name: string;
  bytes: number;
  modified_ms: number | null;
}

/** Mirrors `ui_data_logs_info` (commands_data.rs + app_log.rs inventory). */
export interface LogsInfo {
  retention_days: number;
  log_dir: string;
  active_log: LogFileInfo | null;
  rotated_log: LogFileInfo | null;
  reports: LogFileInfo[];
  report_count: number;
  total_bytes: number;
}

/** Mirrors the result of `ui_data_logs_delete`. */
export interface LogsDeleteResult {
  cleared_active_log: boolean;
  removed_files: string[];
  errors: string[];
  bytes_freed: number;
  history_recorded: boolean;
}

/** LOC-3: result of one translation request. `backend` names what actually
 *  answered ("local:ollama", "cloud:openai"); empty for cache hits and
 *  protected-only texts (nothing was sent to any provider). */
export interface TranslateOutcome {
  request_id: string;
  text: string;
  backend: string;
  cached: boolean;
  fallback_used: boolean;
  protected_only: boolean;
}

/** LOC-3: configuration-only availability snapshot (no network probe, no
 *  key values — the stored key is reported as a boolean). */
export interface TranslationProbe {
  routing: string;
  consent: boolean;
  local: { runtime: string; url: string; model: string } | null;
  cloud: { provider_id: string; model: string; has_key: boolean } | { error: string } | null;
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
  /** LOC-3: translation engine. */
  translateText: (requestId: string, text: string, targetLocale: string) =>
    invoke<TranslateOutcome>("ui_translate", { requestId, text, targetLocale }),
  translateCancel: (requestId: string) => invoke<boolean>("ui_translate_cancel", { requestId }),
  translationCacheClear: () => invoke<number>("ui_translation_cache_clear"),
  translationProbe: () => invoke<TranslationProbe>("ui_translation_probe"),
  /** .nelanguage packs — install/list/read/remove/export (localization Phase
   *  2/7). Install takes the raw pack bytes (<= 2 MiB) plus the original
   *  file name for diagnostics; the Rust side validates and installs
   *  atomically. Read returns the translations JSON object for the engine. */
  languagePackInstall: (bytes: number[], fileName: string) =>
    invoke<LanguagePackManifest>("ui_language_pack_install", { bytes, fileName }),
  languagePacksList: () => invoke<LanguagePackInfo[]>("ui_language_packs_list"),
  languagePackRead: (locale: string) => invoke<Record<string, string>>("ui_language_pack_read", { locale }),
  languagePackRemove: (id: string) => invoke<void>("ui_language_pack_remove", { id }),
  languagePackExport: (locale: string, displayName: string, payload: { strings: Record<string, string>; translations: Record<string, string>; author: string; description: string }) =>
    invoke<string>("ui_language_pack_export", { locale, displayName, payload }),
  /** OS-forwarded .nelanguage installs (double-click / Open With) queued
   *  while the Languages page was not mounted; drains the queue. */
  languagePackPending: () => invoke<LanguagePackPendingEntry[]>("ui_language_pack_pending"),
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
    /** Captured screenshots sent as images with this question. */
    screenshots?: { dataUrl: string; label: string }[];
  }) => invoke<string>("ui_study_ask", {
    providerId: args.providerId,
    conversationId: args.conversationId,
    question: args.question,
    document: args.document,
    history: args.history,
    screenshots: args.screenshots ?? [],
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
  /** Static provider options plus the on-disk discovered-model cache. */
  catalogue: () => invoke<{
    providers: { slug: string; name: string; kind: string; base_url: string; key_hint: string }[];
    cached: { entries: { provider_id: string; slug: string; name: string; synced_at: number; stale: boolean }[] };
  }>("ui_catalogue"),
  /** Probe a saved API provider and refresh the on-disk model cache. */
  refreshProviders: (id: string) => invoke<{
    status: string;
    message: string;
    models: string[];
    provider_id: string;
  }>("ui_refresh_providers", { id }),
  /** Health check for one specific model of a saved API provider. */
  probeModel: (id: string, slug: string) => invoke<{
    ok: boolean;
    message: string;
    model: string;
    provider_id: string;
  }>("ui_probe_model", { id, slug }),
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
  taskStart: (prompt: string, providerId: string, requestId: string, skillIds: string[] = [], skillBudget = 8192, context: { enabled: boolean; exclude: string[]; exclude_editor?: string[]; consent_token?: string | null } = { enabled: false, exclude: [] }, languageOverride: string | null = null) =>
    invoke<string>("ui_task_start", { prompt, providerId, skillIds, skillBudget, requestId, context, languageOverride }),
  taskStop: () => invoke<void>("ui_task_stop"),
  taskContinue: (taskId: string, providerId: string, prompt: string, requestId: string, context: { enabled: boolean; exclude: string[]; exclude_editor?: string[]; consent_token?: string | null } = { enabled: false, exclude: [] }, skillIds: string[] = [], skillBudget = 8192, languageOverride: string | null = null) =>
    invoke<string>("ui_task_continue", { taskId, providerId, prompt, requestId, context, skillIds, skillBudget, languageOverride }),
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
  /** AIQ-2: measured delivery timelines for recent browser-AI rounds plus
   *  p50/p95/max per delivery path. Metadata only; missing legs come back
   *  null and stay displayed as unavailable (never fabricated). */
  deliveryTimelines: () =>
    invoke<{
      timelines: Array<{
        request_id: string;
        seq: number;
        adapter: string;
        received_ms: number;
        page_marks: Array<{ s: string; t: number }>;
        accept_ms: number | null;
        delivered_ms: number | null;
        via: string;
        text_len: number;
        push_retries: number;
      }>;
      stats: {
        push: { path: string; rounds: number; page_p50: number | null; page_p95: number | null; page_max: number | null; rust_p50: number | null; rust_p95: number | null; rust_max: number | null };
        backstop: { path: string; rounds: number; page_p50: number | null; page_p95: number | null; page_max: number | null; rust_p50: number | null; rust_p95: number | null; rust_max: number | null };
        rejected_rounds: number;
      };
      goal_ms: number;
    }>("ui_delivery_timelines"),
  /** Opens the Neelima GitHub issue form with a prefilled title/body. The URL
   *  is assembled inside Rust (fixed tracker, encoded params) and returned so
   *  the UI can show or copy it if no browser opened. */
  issueReporterOpen: (title: string, detail: string) =>
    invoke<string>("ui_issue_reporter_open", { title, detail }),
  /** AIQ-3A: capabilities for one (provider, model) — all fields carry
   *  provenance; absent evidence stays unknown, never fabricated. */
  aiqCapabilityGet: (providerId: string, model: string) =>
    invoke<import("./aiq/types").AiqCapabilityRecord>("aiq_capability_get", { providerId, model }),
  /** AIQ-3A: record user-declared capabilities (provenance forced to
   *  user-declared inside Rust). */
  aiqCapabilitySet: (providerId: string, model: string, patch: Record<string, unknown>) =>
    invoke<import("./aiq/types").AiqCapabilityRecord>("aiq_capability_set", { providerId, model, patch }),
  /** AIQ-3A: the whole registry with per-record staleness flags. */
  aiqCapabilityList: () =>
    invoke<{ records: Array<import("./aiq/types").AiqCapabilityRecord & { may_be_stale?: boolean }>; stale_after_days: number }>("aiq_capability_list"),
  /** AIQ-3A: record model existence learned from a provider's own listing. */
  aiqCapabilityNoteModels: (providerId: string, models: string[]) =>
    invoke<{ noted: number }>("aiq_capability_note_models", { providerId, models }),
  /** AIQ-3B: measurable context plan (capacity from the registry only;
   *  token numbers are local estimates). */
  aiqContextPlan: (providerId: string, model: string, conversationId: string | null, systemChars: number | null, thinkingLevel: string | null) =>
    invoke<unknown>("aiq_context_plan", { providerId, model, conversationId, systemChars, thinkingLevel }),
  /** AIQ-3B: inspect the deterministic extractive summary (preview only —
   *  the original text always stays in History). */
  aiqContextSummaryPreview: (conversationId: string, keepRecent: number | null) =>
    invoke<{ summary: string; entries_seen: number; keep_recent: number; estimate_tokens: number; source: string }>("aiq_context_summary_preview", { conversationId, keepRecent }),
  /** AIQ-6: start a verification run in a conversation. Returns the run id;
   *  the report lands as a verification_report transcript entry. */
  aiqVerificationStart: (subject: string, conversationId: string) =>
    invoke<string>("aiq_verification_start", { subject, conversationId }),
  /** AIQ-6: cancel a running verification (checked between stages). */
  aiqVerificationCancel: (id: string) =>
    invoke<boolean>("aiq_verification_cancel", { id }),
  /** AIQ-6: cross-session verification history. */
  aiqVerificationHistory: () =>
    invoke<{ records: import("./aiq/types").VerificationRecord[] }>("aiq_verification_history"),
  /** AIQ-5: raw usage events + pricing + budget for a period. The UI builds
   *  the summary itself from the tested `aiq/usage.ts` aggregation. */
  usage_summary: (period: string) =>
    invoke<unknown>("usage_summary", { period }),
  /** AIQ-7 repair decisions (the UI passes the conversation that owns the card). */
  aiq_repair_propose: (proposal: import("./aiq/types").RepairProposal, conversationId: string) =>
    invoke<import("./aiq/types").RepairProposal>("aiq_repair_propose", { proposal, conversationId }),
  aiq_repair_approve: (id: string, conversationId: string) =>
    invoke<import("./aiq/types").RepairProposal>("aiq_repair_approve", { id, conversationId }),
  aiq_repair_decline: (id: string, conversationId: string) =>
    invoke<import("./aiq/types").RepairProposal>("aiq_repair_decline", { id, conversationId }),
  aiq_repair_outcome_from_verification: (verificationId: string, conversationId: string) =>
    invoke<import("./aiq/types").RepairOutcome[]>("aiq_repair_outcome_from_verification", { verificationId, conversationId }),
  /** AIQ-5 pricing store (user-declared entries; historical versions kept). */
  aiq_pricing_set: (entry: unknown) =>
    invoke<unknown>("aiq_pricing_set", { entry }),
  aiq_pricing_list: () =>
    invoke<{ entries: unknown[] }>("aiq_pricing_list"),
  /** AIQ-6 / AIQ-7 command aliases used by the AIQ feature detection. */
  aiq_verification_start: (args: { subject: string; conversationId: string }) =>
    invoke<string>("aiq_verification_start", args),
  aiq_verification_cancel: (id: string) =>
    invoke<boolean>("aiq_verification_cancel", { id }),
  aiq_verification_history: () =>
    invoke<{ records: import("./aiq/types").VerificationRecord[] }>("aiq_verification_history"),
  checkpoints: () => invoke<CheckpointRecord[]>("ui_checkpoint_list"),
  checkpointCreate: (label: string) =>
    invoke<CheckpointRecord>("ui_checkpoint_create", { label }),
  checkpointRestorePreview: (id: string) =>
    invoke<CheckpointRestorePreview>("ui_checkpoint_restore_preview", { id }),
  checkpointRestore: (id: string) => invoke<CheckpointRestoreResult>("ui_checkpoint_restore", { id }),
  historyTasks: () => invoke<TaskMeta[]>("ui_history_tasks"),
  historyOpen: (taskId: string) => invoke<TranscriptEntry[]>("ui_history_open", { taskId }),
  /** A whole conversation as one history: its task records plus the merged,
   *  chronological transcript. One conversation opens as one chat. */
  historyConversation: (conversationId: string) =>
    invoke<{ tasks: TaskMeta[]; entries: TranscriptEntry[] }>("ui_history_open_conversation", { conversationId }),
  /** Transcript-level search: tasks whose persisted entries mention the query. */
  historySearchTranscripts: (q: string) => invoke<TaskMeta[]>("ui_history_search_transcripts", { q }),
  searchTasks: (q: string) => invoke<TaskMeta[]>("ui_search_tasks", { q }),
  diffGet: (taskId: string, entryId: number) => invoke<{ path: string; old: string; new: string }>("ui_diff_get", { taskId, entryId }),
  taskRename: (id: string, title: string) => invoke<{ id: string; title: string }>("ui_task_rename", { id, title }),
  taskDelete: (id: string) => invoke<{ removed: string }>("ui_task_delete", { id }),
  appInfo: () => invoke<any>("ui_app_info"),
  verificationReport: () => invoke<any>("ui_verification_report", {}),
  verificationHistory: () => invoke<{ finished_at_ms: string; verdict: string; app_version: string }[]>("ui_verification_history", {}),
  liveCodeStart: (args: { requestId: string; providerId: string; model: string; prompt: string }) =>
    invoke<void>("ui_live_code_start", { requestId: args.requestId, providerId: args.providerId, model: args.model, prompt: args.prompt }),
  liveCodeStop: (requestId: string) => invoke<boolean>("ui_live_code_stop", { requestId }),
  providerResumeVerification: () => invoke<void>("ui_provider_resume_verification", {}),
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
  // Update check: asks the GitHub releases API about the newest published
  // release. Runs only when the user presses the button in About; nothing is
  // stored and there is no automatic check.
  updateCheck: () =>
    invoke<{
      current: string;
      latest_tag: string | null;
      release_name: string | null;
      published_at: string | null;
      release_url: string | null;
      newer: boolean;
      notes_excerpt: string | null;
      installer_asset: string | null;
      installer_size: number | null;
    }>("ui_update_check"),
  // Sound effects: list the app-data folder, read one file as base64 (decoded
  // locally with the Web Audio API), or reveal the folder.
  soundEffectsList: () => invoke<{ dir: string; files: { file: string; name: string; bytes: number }[] }>("ui_sound_effects_list"),
  soundEffectData: (file: string) => invoke<string>("ui_sound_effect_data", { file }),
  soundEffectsOpenFolder: () => invoke<void>("ui_sound_effects_open_folder"),
  screenshotSave: (dataUrl: string, filename?: string) =>
    invoke<{ ok: boolean; path: string }>("ui_screenshot_save", {
      dataUrl,
      filename,
    }),
  // ------------------------------------------------------------------
  // Data Controls (portable archives, deletion, cloud providers).
  // Types mirror the Rust command results in commands_data.rs.
  // ------------------------------------------------------------------
  dataOverview: () => invoke<{
    tasks: number; conversations: number; messages: number; imported_tasks: number;
    archives: number; exports_dir: string;
  }>("ui_data_overview"),
  dataPickSavePath: (defaultName: string) => invoke<string | null>("ui_data_pick_save_path", { defaultName }),
  dataPickOpenPath: () => invoke<string | null>("ui_data_pick_open_path"),
  dataExport: (args: {
    conversationIds: string[];
    allConversations: boolean;
    studyJson?: string | null;
    destination?: string | null;
  }) => invoke<{ path: string; bytes: number; sha256: string; conversations: number; tasks: number; messages: number; study_included: boolean }>(
    "ui_data_export",
    {
      conversationIds: args.conversationIds,
      allConversations: args.allConversations,
      studyJson: args.studyJson ?? null,
      destination: args.destination ?? null,
    },
  ),
  dataImportPreview: (source: { kind: "path"; path: string } | { kind: "url"; url: string }) =>
    invoke<ArchivePreview>("ui_data_import_preview", { source }),
  dataImportCommit: (path: string, conversationIds: string[]) => invoke<{
    conversations: { original_id: string; new_conversation_id: string; tasks: number; messages: number; task_map: [string, string][] }[];
    tasks_planned: number; tasks_completed: number; messages: number;
    imported_task_ids: string[]; skipped: string[]; errors: string[];
    study: unknown | null;
  }>("ui_data_import_commit", { path, conversationIds }),
  dataArchivesList: () => invoke<DataArchiveInfo[]>("ui_data_archives_list"),
  dataArchiveDelete: (file: string) => invoke<void>("ui_data_archive_delete", { file }),
  dataArchiveReveal: (file: string) => invoke<void>("ui_data_archive_reveal", { file }),
  dataDeleteConversations: (conversationIds: string[], scope?: "local" | "cloud" | "everywhere") => invoke<{
    removed_tasks: string[]; missing: string[]; errors: string[]; scope: string; history_recorded: boolean;
    cloud: { attempted: number; deleted: number; failed: number; errors: string[] };
  }>("ui_data_delete_conversations", { conversationIds, scope: scope ?? "local" }),
  dataDeletionHistory: () => invoke<{
    ts_ms: number; scope: string; provider?: string; targets: string[]; removed: number; failed: number; errors: string[];
  }[]>("ui_data_deletion_history", {}),
  /** Data Controls → Logs: which diagnostic log files exist and their sizes. */
  dataLogsInfo: () => invoke<LogsInfo>("ui_data_logs_info"),
  /** Delete diagnostic logs. With a file name (strictly allowlisted by Rust)
   *  deletes that one rotated archive or error report; with `null` deletes
   *  every log asset — the active application log (frontend console
   *  history), the rotated archive and all error reports. */
  dataLogsDelete: (file?: string | null) => invoke<LogsDeleteResult>("ui_data_logs_delete", { file: file ?? null }),
  dataCloudExportsIndex: () => invoke<{
    provider: string; file_id: string; name: string; conversation_ids: string[]; shared: boolean; uploaded_at_ms: number;
  }[]>("ui_data_cloud_exports_index", {}),
  attachmentIndex: () => invoke<{
    task_id: string; file: string; name: string; mime: string; bytes: number; ts_ms: number;
  }[]>("ui_attachment_index", {}),
  attachmentStore: (args: { taskId: string; name: string; mime: string; bytesBase64: string }) => invoke<{
    file: string; bytes: number; deduplicated: boolean;
  }>("ui_attachment_store", { taskId: args.taskId, name: args.name, mime: args.mime, bytesBase64: args.bytesBase64 }),
  dataWipeConversations: (confirm: string) => invoke<{ removed: string[]; errors: string[] }>(
    "ui_data_wipe_conversations",
    { confirm },
  ),
  cloudConnections: () => invoke<{
    provider: string; name: string; connected: boolean; account: string; client_id: string; expires_at_ms: number;
  }[]>("ui_cloud_connections"),
  cloudConnect: (provider: string, clientId: string, clientSecret?: string | null) =>
    invoke<{ connected: boolean; provider: string; account: string }>(
      "ui_cloud_connect",
      { provider, clientId, clientSecret: clientSecret ?? null },
    ),
  cloudConnectOneDriveStart: (clientId: string) => invoke<{
    device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number; message: string; client_id: string;
  }>("ui_cloud_connect_onedrive_start", { clientId }),
  cloudConnectOneDriveFinish: (clientId: string, deviceCode: string, intervalSecs: number, timeoutSecs: number) =>
    invoke<{ connected: boolean; provider: string; account: string }>(
      "ui_cloud_connect_onedrive_finish",
      { clientId, deviceCode, intervalSecs, timeoutSecs },
    ),
  cloudDisconnect: (provider: string) => invoke<{ disconnected: boolean; provider: string }>(
    "ui_cloud_disconnect",
    { provider },
  ),
  cloudListExports: (provider: string) => invoke<{
    id: string | null; name: string | null; size: any; created: any; shared: boolean; link: string | null; path: string | null;
  }[]>("ui_cloud_list_exports", { provider }),
  cloudUploadExport: (provider: string, file: string, withShare: boolean) => invoke<{
    file_id: string; name: string; bytes: number; shared: boolean; link: string | null; storage: string;
  }>("ui_cloud_upload_export", { provider, file, withShare }),
  cloudDownloadExport: (provider: string, fileId: string) => invoke<{ path: string; bytes: number; provider: string }>(
    "ui_cloud_download_export",
    { provider, fileId },
  ),
  cloudDeleteExport: (provider: string, fileId: string) => invoke<{ deleted: boolean; provider_confirmed: boolean; error?: string }>(
    "ui_cloud_delete_export",
    { provider, fileId },
  ),
  cloudRevokeShare: (provider: string, fileId: string) => invoke<{ revoked: boolean; permissions_removed?: number; error?: string }>(
    "ui_cloud_revoke_share",
    { provider, fileId },
  ),
  cloudImportFromUrl: (url: string) => invoke<{ ok: boolean; path: string; provider: string; bytes: number }>(
    "ui_cloud_import_from_url",
    { url },
  ),
  /** On-demand link-preview metadata for in-chat link cards. The user has to
   *  click "Load preview" first — Neelima never contacts a linked site by
   *  itself, and the fetch goes through the SSRF-guarded Rust client. */
  linkPreview: (url: string) => invoke<{ url: string; title: string; description: string; site: string; image: string; fetched: boolean }>(
    "ui_link_preview",
    { url },
  ),
  /** Open a provider sign-in/verification page. Rust validates the host
   *  allowlist; arbitrary URLs are refused. */
  openProviderPage: (url: string) => invoke<void>("ui_open_provider_page", { url }),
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
