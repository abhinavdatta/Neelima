// Shared frontend types mirroring the Rust core.
import type { ModelMap } from "./modelRef";
import type { BrowserAiSettings } from "./aiq/browserAi";

export interface WorkspaceEntry { id: string; name: string; path: string }
export interface WebProfile { id: string; adapter_id: string; name: string; url?: string | null }
export interface LocalCfg { url: string; models?: ModelMap | null; model?: string | null; context_chars?: number | null; temperature?: number | null; num_ctx?: number | null; timeout_secs?: number | null }
/** Non-secret hosted API provider config. The key lives in Rust's DPAPI store. */
export interface ApiProviderCfg { id: string; kind: string; name: string; base_url?: string | null; models?: ModelMap | null; model?: string | null; max_tokens?: number | null; timeout_secs?: number | null }
export interface ApiProviderView extends ApiProviderCfg { has_key: boolean }
export interface Adapter {
  id: string; name: string; url: string; built_in: boolean; allowed_domain?: string;
  selectors: { input: string; send_button: string; stop_button?: string | null; messages: string; new_chat?: string | null; logged_in?: string | null; logged_out?: string | null };
  input: { kind: "textarea" | "contenteditable"; max_chars?: number | null };
  quiet_ms: number; response_timeout_ms: number;
}
export type ThemeMode = "light" | "dark" | "pure_dark" | "system" | "custom";
/** Design language is independent of the colour mode and palette. Optional for older settings payloads. */
  export type ThemeStyle = "material_you" | "expressive_you" | "material_ui" | "liquid_glass";
export type GlassMaterial = "standard" | "reduced" | "opaque";
export type ColorPalette = "cosmic" | "refreshed";
export type GlowIntensity = "off" | "subtle" | "enhanced";
/** Aurora wave tempo. Each glow loop divides its base duration by the
 *  speed, so "calm" is the slowest (divisor 1.8) and "lively" the fastest
 *  (0.6); "normal" (1) is the shipped default. */
export type AuroraSpeed = "calm" | "normal" | "lively";
/** Aurora motion style. "waves" is the shipped drift; "bloom" centers each
 *  light on its point and pulses it outward with a faint ring (the bloom
 *  mockup). Both styles share the same hues, per-theme strengths, the copy
 *  above fields, and the speed divisor. */
export type AuroraStyle = "waves" | "bloom" | "flower";
/** Aurora brightness. It scales the per-theme first-stop strength of every
 *  glow (and the chrome tint) without changing the theme's own numbers:
 *  dim 0.55, normal 1, bright 1.45 (capped). Normal is the shipped look. */
export type AuroraBrightness = "dim" | "normal" | "bright";
/** A user-built Refreshed Colors combination. Values are colour names from
 *  the fixed Refreshed Colors collection, never arbitrary CSS. */
export interface CustomCombination {
  dominant: string;
  secondary: string;
  accent: string;
}
/** Appearance is deliberately independent of `theme`: choosing a palette must
 *  not reset the user's light/dark/system preference, and glow is independent
 *  of both. */
/** Study Mode interface choice. "classic" keeps the shipped layout; "new"
 *  merges the assistant tabs to Ask / Notes / Info (v4.8.0 mockup). */
export type StudyInterface = "classic" | "new";

export interface AppearanceSettings {
  palette: ColorPalette;
  combination: string;
  custom: CustomCombination;
  glow: GlowIntensity;
  /** Seed sampled from a wallpaper image selected by the user. */
  wallpaper_color?: string | null;
  /** Ambient aurora glow behind the main panel. Missing on older profiles
   *  loads as on (it is the documented default); false turns it off. */
  aurora_enabled?: boolean;
  /** Aurora wave tempo. Missing on older profiles loads as "normal". */
  aurora_speed?: AuroraSpeed;
  /** Aurora motion style. Missing on older profiles loads as "waves" (the
   *  shipped drift), so existing installs do not change look on upgrade. */
  aurora_style?: AuroraStyle;
  /** Aurora brightness scale. Missing on older profiles loads as "normal". */
  aurora_brightness?: AuroraBrightness;
  /** Study Mode interface (Settings → Appearance). Missing loads as classic. */
  study_interface?: StudyInterface;
}
export type SoundEventId = "task_complete" | "task_failed" | "task_stopped" | "approval_required" | "timer_alarm";
/** Chat-event sounds. A choice is "off", "builtin:<tone>" or a plain file
 *  name from the sound-effects folder in app data (never a path). */
export interface SoundEffectsSettings {
  enabled: boolean;
  volume: number;
  events: Record<string, string>;
}
/** Editor-scoped preferences (Editor Settings), separate from Application
 *  Settings. Optional so older saved payloads and test fixtures still type-check;
 *  Rust fills the documented defaults. */
export interface EditorSettings {
  font_size: number;
  word_wrap: boolean;
  line_numbers: boolean;
  explorer_open: boolean;
}
export interface Settings {
  theme: ThemeMode;
  theme_style?: ThemeStyle;
  /** Liquid Glass material strength; optional for older saved profiles. */
  glass_material?: GlassMaterial;
  last_mode?: "coding" | "study" | null;
  custom_theme: string;
  /** Optional for older settings files; the UI falls back to Cosmic Glass. */
  appearance?: AppearanceSettings;
  /** Optional for older settings files; Rust fills the documented defaults. */
  sound_effects?: SoundEffectsSettings;
  permission_mode: "ask_all" | "ask_writes" | "full_access";
  max_iterations: number;
  result_cap_bytes: number;
  command_timeout_secs: number;
  shell?: string | null;
  hotkey: string;
  /** Phase 3Q-2b: remembered width of the Files explorer split (CSS px). */
  explorer_width?: number;
  /** Editor-owned preferences. Missing on older profiles. */
  editor?: EditorSettings;
  /** Windows auto-hide navigation pin. Ignored on platforms without auto-hide. */
  nav_pinned?: boolean;
  /** Idle milliseconds before the Windows main rail hides; 0 means never.
   *  Ignored on platforms without auto-hide. */
  nav_autohide_delay_ms?: number;
  /** Terminal docking: remembered height of the bottom drawer (CSS px). */
  terminal_height?: number;
  workspaces: WorkspaceEntry[];
  active_workspace_id?: string | null;
  providers: { web: WebProfile[]; ollama?: LocalCfg | null; lmstudio?: LocalCfg | null; api?: ApiProviderCfg[]; api_default?: string | null };
  /// Step 3: local, lexical project-context retrieval limits.
  context?: { enabled: boolean; confirmed?: boolean; web_budget_tokens: number; local_budget_tokens: number; max_files: number };
  command_allow: string[];
  command_deny: string[];
  /** SEC-001: opt-in browser-extension bridge. Off when absent. Enabling it
   *  starts the local listener on the next launch; the backend refuses every
   *  request while it is off. */
  browser_bridge_enabled?: boolean;
  update_check_opt_in: boolean;
  /** Log retention: diagnostic logs (application log incl. console output,
   *  rotated archive) and local error reports older than this many days are
   *  deleted automatically. 0 keeps them until manual deletion in
   *  Data Controls → Logs. */
  log_retention_days?: number;
  /** Optimizations: application motion level — "full" (shipped animations),
   *  "reduced" (essential transitions only) or "off". Optional for older
   *  profiles; a missing value loads as "full". Drives the same root
   *  attribute the OS reduced-motion preference uses. */
  motion_level?: "full" | "reduced" | "off";
  /** Optimizations: newest-tail length (characters) of the live streaming
   *  reply preview. Optional for older profiles; missing loads as 6000. */
  stream_preview_chars?: number;
  /** Optimizations: reduce transparency (lower blur/refraction strength and
   *  ambient glow opacity). Optional for older profiles; missing loads as off. */
  reduce_transparency?: boolean;
  /** Study Mode document highlighter. Only active inside document pages; never outside documents. */
  highlighter: boolean;
  /** Localization: application language (BCP-47 tag, default "en-US").
   *  Optional for older profiles; a missing value loads as "en-US". */
  language?: string;
  /** Localization: AI response-language and translation preferences. Optional
   *  for older profiles; Rust fills the documented defaults. */
  ai_language?: {
    response_mode: "match_message" | "application_language" | "preferred";
    preferred_response_language: string;
    translate_incoming_prompts: boolean;
    translate_outgoing_responses: boolean;
    preserve_original_response: boolean;
    translation_display: "original" | "translated" | "both";
  };
  /** LOC-3: translation engine preferences. Missing on older profiles; Rust
   *  fills the documented defaults (local-only routing, consent off). */
  translation?: TranslationSettings;
  /** AIQ-4: browser AI consent state — six independent permissions plus
   *  per-provider policy acknowledgements. Missing on older profiles; Rust
   *  fills the documented defaults (detect_subscription, page context, files
   *  and UI automation all OFF; connecting and sending prompts preserve the
   *  behavior that existed before this field). */
  browser_ai?: BrowserAiSettings;
}

/** LOC-3: translation engine preferences. Matches Rust
 *  `translation::TranslationSettings`. */
export interface TranslationSettings {
  routing: "local_only" | "cloud_only" | "local_first" | "cloud_first" | "manual";
  /** "ollama" | "lmstudio" | null — which configured local runtime translates. */
  local_provider: "ollama" | "lmstudio" | null;
  local_model: string | null;
  /** Hosted API provider id (`providers.api[*].id`). */
  cloud_provider_id: string | null;
  cloud_model: string | null;
  /** Manual routing selector: "local:ollama" | "local:lmstudio" | "api:<id>". */
  manual_provider: string | null;
  /** Sending ANY text to a hosted provider requires this explicit opt-in. */
  cloud_consent: boolean;
  cache_enabled: boolean;
  cache_max_entries: number;
  timeout_secs: number;
}
export interface CallRecord {
  id: string; tool: string; args: any; status: string; output: string;
  action_id?: string | null;
  started_ms?: number | null;
  duration_ms?: number | null;
  exit_code?: number | null;
}
export interface DiffInfo { path: string; old: string; new: string }
/** Matches Rust `checkpoints::Checkpoint`. UNIT WARNING: `ts` is unix SECONDS
 *  from `ui_checkpoint_list` (git committer time) but MILLISECONDS from
 *  `ui_checkpoint_create`. Normalize with checkpointTimeMs before display. */
export interface CheckpointRecord { id: string; ts: number; label: string; excluded?: string[] }
/** Matches Rust `ui.rs` RestorePreview. */
export interface CheckpointRestorePreview { checkpoint: string; checkpoint_files: number; tracked_files_to_remove: number; excluded?: string[] }
/** Matches Rust `ui.rs` RestoreResult. */
export interface CheckpointRestoreResult { checkpoint: string; backup_checkpoint: string; restored_files: number; removed_files: number }
export interface TranscriptEntry {
  id: number; ts: number; kind: string; text: string;
  calls: CallRecord[]; diff?: DiffInfo | null; injection_warning?: string | null;
  /** Optimistic-echo marker: set ONLY by the frontend on the not-yet-persisted
   *  copy of the user's own message. The reconciler in App.handleEvent swaps
   *  it for the backend entry when the persisted transcript event arrives.
   *  Never sent to or produced by Rust. */
  pending?: boolean;
}
export interface PendingCall { id: string; tool: string; args: any; risk: string; diff?: { path: string; old: string; new: string } }
/** Data Controls provenance: present only on conversations imported from a
 *  `.nelarchive` portable archive. Matches Rust `history::ImportInfo`. */
export interface TaskImportInfo { imported_at: number; archive: string; original_id: string; original_conversation_id: string }
/** Matches Rust `TaskMeta` (serialization is camelCase-free snake_case). */
export interface TaskMeta {
  id: string; title: string; started_ms: number; ended_ms?: number | null; workspace: string; provider: string; status: string; iterations: number;
  /** Conversation grouping key (absent on very old rows — Rust defaults it). */
  conversation_id?: string;
  /** Last activity (ms). Set when a conversation continues in place; history
   *  lists sort by it so an old chat bubbles back to the top on a new message. */
  updated_ms?: number | null;
  /** Present only on conversations reconstructed from a portable archive. */
  import?: TaskImportInfo | null;
}
export type ProviderId = string; // "web:<profile>" | "api:<provider>" | "ollama" | "lmstudio" | "manual"

export type AgentState =
  | "idle" | "waiting_for_ai" | "parsing" | "awaiting_approval" | "executing" | "done" | "error" | "cancelled";
