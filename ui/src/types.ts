// Shared frontend types mirroring the Rust core.

export interface WorkspaceEntry { id: string; name: string; path: string }
export interface WebProfile { id: string; adapter_id: string; name: string; url?: string | null }
export interface LocalCfg { url: string; model?: string | null; context_chars?: number | null; temperature?: number | null; num_ctx?: number | null; timeout_secs?: number | null }
/** Non-secret hosted API provider config. The key lives in Rust's DPAPI store. */
export interface ApiProviderCfg { id: string; kind: string; name: string; base_url?: string | null; model?: string | null; max_tokens?: number | null; timeout_secs?: number | null }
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
export interface AppearanceSettings {
  palette: ColorPalette;
  combination: string;
  custom: CustomCombination;
  glow: GlowIntensity;
  /** Seed sampled from a wallpaper image selected by the user. */
  wallpaper_color?: string | null;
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
  permission_mode: "ask_all" | "ask_writes" | "full_access";
  max_iterations: number;
  result_cap_bytes: number;
  command_timeout_secs: number;
  shell?: string | null;
  hotkey: string;
  /** Phase 3Q-2b: remembered width of the Files explorer split (CSS px). */
  explorer_width?: number;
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
}
export interface CallRecord {
  id: string; tool: string; args: any; status: string; output: string;
  action_id?: string | null;
  started_ms?: number | null;
  duration_ms?: number | null;
  exit_code?: number | null;
}
export interface DiffInfo { path: string; old: string; new: string }
export interface TranscriptEntry {
  id: number; ts: number; kind: string; text: string;
  calls: CallRecord[]; diff?: DiffInfo | null; injection_warning?: string | null;
}
export interface PendingCall { id: string; tool: string; args: any; risk: string; diff?: { path: string; old: string; new: string } }
export interface TaskMeta { id: string; title: string; started_ms: number; ended_ms?: number | null; workspace: string; provider: string; status: string; iterations: number }
export type ProviderId = string; // "web:<profile>" | "api:<provider>" | "ollama" | "lmstudio" | "manual"

export type AgentState =
  | "idle" | "waiting_for_ai" | "parsing" | "awaiting_approval" | "executing" | "done" | "error" | "cancelled";
