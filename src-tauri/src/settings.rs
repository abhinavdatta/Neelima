//! Settings — plain JSON file in the app config dir, validated by serde.
//! No telemetry, no accounts, no auto-update pings. `update_check` exists only
//! as an explicit opt-in placeholder that nothing acts on.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::translation::TranslationSettings;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AppMode {
    Coding,
    Study,
}

impl AppMode {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "coding" => Some(Self::Coding),
            "study" => Some(Self::Study),
            _ => None,
        }
    }
}

/// Unknown or malformed values for this optional preference are treated as
/// unset. A future mode must not make the entire settings file look corrupt.
fn deserialize_last_mode<'de, D>(deserializer: D) -> Result<Option<AppMode>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value.as_str().and_then(AppMode::parse))
}

pub const DEFAULT_HOTKEY: &str = "CmdOrCtrl+Alt+Shift+X";
pub const DEFAULT_RESULT_CAP: usize = 30 * 1024;
pub const DEFAULT_MAX_ITERATIONS: u32 = 25;
/// Phase 3Q-2b: remembered Files explorer width (CSS pixels).
pub const DEFAULT_EXPLORER_WIDTH: u32 = 272;
/// Hard bounds for a persisted width. The UI clamps to the window (220–480);
/// these only stop a hand-edited file from collapsing a pane to nothing.
pub const MIN_EXPLORER_WIDTH: u32 = 160;
pub const MAX_EXPLORER_WIDTH: u32 = 1200;
/// Editor preferences owned by the Files surface (Editor Settings), not the
/// application-wide Settings dialog. Persisted here so they survive a restart
/// exactly like the remembered explorer width does.
pub const DEFAULT_EDITOR_FONT_SIZE: u32 = 13;
/// Hard bounds for a hand-edited font size; the UI offers 11–18 only.
pub const MIN_EDITOR_FONT_SIZE: u32 = 10;
pub const MAX_EDITOR_FONT_SIZE: u32 = 22;
/// Windows auto-hide navigation: idle time before the main rail hides. The UI
/// offers 1, 3, 5, 10, 15 and 20 seconds plus "Never" (0).
pub const DEFAULT_NAV_AUTOHIDE_DELAY_MS: u32 = 3000;
pub const MIN_NAV_AUTOHIDE_DELAY_MS: u32 = 1000;
pub const MAX_NAV_AUTOHIDE_DELAY_MS: u32 = 60_000;
/// Terminal docking: remembered height of the bottom drawer (CSS pixels).
pub const DEFAULT_TERMINAL_HEIGHT: u32 = 220;
/// Automatic log expiry: diagnostic logs and local error reports older than
/// this many days are deleted at startup and hourly afterwards. 0 keeps them
/// until the user deletes them in Settings → Data Controls → Logs.
pub use crate::app_log::DEFAULT_LOG_RETENTION_DAYS;
pub use crate::app_log::MAX_LOG_RETENTION_DAYS;
/// Absolute schema bounds for a persisted drawer height. The UI additionally
/// clamps to the live window (leaving workspace room above the drawer).
pub const MIN_TERMINAL_HEIGHT: u32 = 120;
pub const MAX_TERMINAL_HEIGHT: u32 = 800;
/// Step 3: project-context token budgets are bounded at save time so a
/// hand-edited settings file cannot ask for an unbounded prompt.
pub const MIN_CONTEXT_TOKENS: usize = 256;
pub const MAX_CONTEXT_TOKENS: usize = 32_000;
pub const MAX_CONTEXT_FILES: usize = 24;

/// Optimizations: motion/animation level. "full" is the shipped experience;
/// "reduced" and "off" drive the same attribute the reduced-motion media query
/// honours (`data-motion-reduced`), so the whole motion contract collapses to
/// near-instant without a per-component switch. Stored as a plain string so an
/// older settings file never fails to load.
pub const MOTION_LEVELS: [&str; 3] = ["full", "reduced", "off"];
pub const DEFAULT_MOTION_LEVEL: &str = "full";
/// Optimizations: the streaming-reply preview keeps the newest tail of a long
/// reply so the transcript stays cheap while a provider streams. The UI clamps
/// its input; these bounds stop a hand-edited file from asking for a 1 GB
/// preview or a 1-character one.
pub const DEFAULT_STREAM_PREVIEW_CHARS: u32 = 6_000;
pub const MIN_STREAM_PREVIEW_CHARS: u32 = 1_000;
pub const MAX_STREAM_PREVIEW_CHARS: u32 = 50_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum Theme {
    Light,
    #[default]
    Dark,
    PureDark,
    System,
    Custom,
}

/// Design language is orthogonal to the colour mode and palette. Unknown
/// values are ignored so a future style never makes an older installation's
/// settings file unreadable.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ThemeStyle {
    #[default]
    MaterialYou,
    ExpressiveYou,
    MaterialUi,
    LiquidGlass,
}

impl ThemeStyle {
    fn parse(value: &str) -> Option<Self> {
        match value {
            "material_you" => Some(Self::MaterialYou),
            "expressive_you" => Some(Self::ExpressiveYou),
            "material_ui" => Some(Self::MaterialUi),
            "liquid_glass" => Some(Self::LiquidGlass),
            _ => None,
        }
    }
}

/// Visual intensity for Liquid Glass. This only affects frontend materials;
/// it is not an authorization or native rendering setting.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum GlassMaterial {
    #[default]
    Standard,
    Reduced,
    Opaque,
}

fn deserialize_glass_material<'de, D>(deserializer: D) -> Result<GlassMaterial, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(match value.as_str() {
        Some("reduced") => GlassMaterial::Reduced,
        Some("opaque") => GlassMaterial::Opaque,
        _ => GlassMaterial::Standard,
    })
}

fn deserialize_theme_style<'de, D>(deserializer: D) -> Result<ThemeStyle, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value.as_str().and_then(ThemeStyle::parse).unwrap_or_default())
}

/// Appearance is an independent layer over the theme mode. Adding a palette
/// must not add a third mutually exclusive theme, and must never reset the
/// user's light/dark/system preference.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ColorPalette {
    #[default]
    Cosmic,
    Refreshed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum GlowIntensity {
    #[default]
    Off,
    Subtle,
    Enhanced,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AuroraSpeed {
    Calm,
    #[default]
    Normal,
    Lively,
}

impl AuroraSpeed {
    fn parse(value: &str) -> Option<Self> {
        match value {
            "calm" => Some(Self::Calm),
            "normal" => Some(Self::Normal),
            "lively" => Some(Self::Lively),
            _ => None,
        }
    }
}

/// Unknown or malformed values are treated as unset (normal), so a future
/// speed never makes an older installation's settings file look corrupt.
fn deserialize_aurora_speed<'de, D>(deserializer: D) -> Result<AuroraSpeed, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value.as_str().and_then(AuroraSpeed::parse).unwrap_or_default())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AuroraStyle {
    #[default]
    Waves,
    Bloom,
    Flower,
}

impl AuroraStyle {
    fn parse(value: &str) -> Option<Self> {
        match value {
            "waves" => Some(Self::Waves),
            "bloom" => Some(Self::Bloom),
            "flower" => Some(Self::Flower),
            _ => None,
        }
    }
}

/// Unknown or malformed values are treated as unset (waves), so a future style
/// never makes an older installation's settings file look corrupt.
fn deserialize_aurora_style<'de, D>(deserializer: D) -> Result<AuroraStyle, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value.as_str().and_then(AuroraStyle::parse).unwrap_or_default())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AuroraBrightness {
    Dim,
    #[default]
    Normal,
    Bright,
}

impl AuroraBrightness {
    fn parse(value: &str) -> Option<Self> {
        match value {
            "dim" => Some(Self::Dim),
            "normal" => Some(Self::Normal),
            "bright" => Some(Self::Bright),
            _ => None,
        }
    }
}

/// Unknown or malformed values are treated as unset (normal), so a future
/// brightness never makes an older installation's settings file look corrupt.
fn deserialize_aurora_brightness<'de, D>(deserializer: D) -> Result<AuroraBrightness, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value.as_str().and_then(AuroraBrightness::parse).unwrap_or_default())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct CustomCombination {
    pub dominant: String,
    pub secondary: String,
    pub accent: String,
}

impl Default for CustomCombination {
    fn default() -> Self {
        Self {
            dominant: "tanzanite".into(),
            secondary: "lilac".into(),
            accent: "gilded".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppearanceSettings {
    pub palette: ColorPalette,
    pub combination: String,
    pub custom: CustomCombination,
    pub glow: GlowIntensity,
    #[serde(default)]
    pub wallpaper_color: Option<String>,
    /// Ambient aurora waves behind the main panel (ui/src/aurora.css). Ships
    /// enabled for every theme; older profiles without this field load as on
    /// through the struct-level `#[serde(default)]`.
    pub aurora_enabled: bool,
    /// Aurora wave tempo (Settings → Appearance → Aurora). Older profiles
    /// without this field load as normal through the struct default.
    #[serde(default, deserialize_with = "deserialize_aurora_speed")]
    pub aurora_speed: AuroraSpeed,
    /// Aurora motion style (Settings → Appearance → Aurora). Older profiles
    /// without this field load as waves through the struct default.
    #[serde(default, deserialize_with = "deserialize_aurora_style")]
    pub aurora_style: AuroraStyle,
    /// Aurora brightness scale (Settings → Appearance → Aurora). Older
    /// profiles without this field load as normal through the struct default.
    #[serde(default, deserialize_with = "deserialize_aurora_brightness")]
    pub aurora_brightness: AuroraBrightness,
    /// Study Mode interface choice (Settings → Appearance → Study Mode
    /// interface). "classic" keeps the shipped layout; "new" merges the
    /// assistant tabs to Ask / Notes / Info and compacts the reader chrome.
    /// Missing on older profiles loads as classic through the None default.
    #[serde(default)]
    pub study_interface: Option<String>,
}

impl Default for AppearanceSettings {
    fn default() -> Self {
        Self {
            palette: ColorPalette::Cosmic,
            combination: "tanzanite_luxe".into(),
            custom: CustomCombination::default(),
            glow: GlowIntensity::Off,
            wallpaper_color: None,
            aurora_enabled: true,
            aurora_speed: AuroraSpeed::Normal,
            aurora_style: AuroraStyle::Waves,
            aurora_brightness: AuroraBrightness::Normal,
            study_interface: None,
        }
    }
}

/// Chat events that can play a sound. These ids are the only keys the settings
/// validator accepts, so a hand-edited file cannot grow the map without bound.
/// `timer_alarm` fires when a Study countdown expires (StudyMode stopwatch);
/// it must stay in this list because the factory defaults and the settings
/// saved by the UI both carry it (BUG-0039: leaving it out rejected every
/// settings save with "unknown event timer_alarm").
pub const SOUND_EVENT_IDS: [&str; 5] = [
    "task_complete",
    "task_failed",
    "task_stopped",
    "approval_required",
    "timer_alarm",
];

/// Built-in tones the UI synthesizes locally (no audio files ship with the
/// app). A choice is `off`, `builtin:<tone>` or a file name from the
/// `sound-effects` folder in app data.
pub const SOUND_TONES: [&str; 4] = ["chime", "low", "single", "double"];

pub const DEFAULT_SOUND_VOLUME: u8 = 70;

/// Sound preferences for chat events. All fields default, so an older
/// settings.json without this object keeps working (sounds on, built-in tones).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SoundEffectsSettings {
    pub enabled: bool,
    /// Playback volume, 0..=100. Clamped by validation, never an authorization input.
    pub volume: u8,
    #[serde(default)]
    pub events: BTreeMap<String, String>,
}

impl Default for SoundEffectsSettings {
    fn default() -> Self {
        let mut events = BTreeMap::new();
        // Defaults are the WAV files bundled under resources/sounds and seeded
        // into the sound-effects folder at startup. Validation accepts plain
        // folder file names, so a settings file written before the seed ran
        // is still accepted and the sound plays once the folder is populated.
        // Existing settings files carry their own stored choices and are
        // unaffected by these defaults.
        events.insert("task_complete".into(), "Bright chime.wav".into());
        events.insert("approval_required".into(), "Doorbell.wav".into());
        events.insert("task_stopped".into(), "Soft note.wav".into());
        events.insert("task_failed".into(), "Gentle alert.wav".into());
        events.insert("timer_alarm".into(), "Wake up alarm.wav".into());
        Self {
            enabled: true,
            volume: DEFAULT_SOUND_VOLUME,
            events,
        }
    }
}

const REFRESHED_COMBINATIONS: [&str; 8] = [
    "tanzanite_luxe",
    "nebula_galaxy",
    "violet_spectrum",
    "royal_nebula",
    "plum_champagne",
    "cosmic_juniper",
    "violetta_platinum",
    "golden_nebula",
];

const REFRESHED_COLORS: [&str; 9] = [
    "gilded",
    "nebula",
    "galaxy",
    "platinum",
    "tanzanite",
    "violetta",
    "lilac",
    "juniper",
    "champagne",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PermissionMode {
    /// Ask every time (default).
    #[default]
    AskAll,
    /// Auto-approve reads; ask for writes and commands.
    AskWrites,
    /// Auto-approve everything inside the workspace.
    FullAccess,
}

impl PermissionMode {
    pub fn auto_approve_read(&self) -> bool {
        matches!(self, PermissionMode::AskWrites | PermissionMode::FullAccess)
    }
    pub fn auto_approve_write(&self) -> bool {
        matches!(self, PermissionMode::FullAccess)
    }
    pub fn auto_approve_command(&self) -> bool {
        matches!(self, PermissionMode::FullAccess)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebProfile {
    pub id: String,
    pub adapter_id: String,
    pub name: String,
    /// Optional user-selected start URL. The adapter's built-in URL is used
    /// when absent; ui::build_provider checks overrides against its host policy.
    #[serde(default)]
    pub url: Option<String>,
}

/// A per-mode model choice. The key is the mode name (`coding`, `study`);
/// `thinking` is an optional profile/hint forwarded to the provider where
/// supported.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub struct ModelRef {
    pub slug: String,
    pub thinking: Option<String>,
}

impl Default for ModelRef {
    fn default() -> Self {
        ModelRef { slug: String::new(), thinking: None }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalProvider {
    pub url: String,
    /// Per-mode model choice keyed by mode name (`coding`, `study`).
    #[serde(default)]
    pub models: BTreeMap<String, ModelRef>,
    #[serde(default)]
    pub context_chars: Option<usize>,
    #[serde(default)]
    pub temperature: Option<f32>,
    /// C3: Ollama context window for num_ctx (Ollama's small default silently
    /// truncates the preamble). Default 8192.
    #[serde(default)]
    pub num_ctx: Option<u32>,
    /// Step 2 (G): explicit reply deadline for this local runtime, in
    /// seconds. Default 600; validated 10..=3600 at save time.
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

/// A hosted API provider. This is deliberately non-secret: the API key lives
/// in the DPAPI-protected credential store, never here.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApiProviderCfg {
    pub id: String,
    /// `openai`, `anthropic`, `google`, `deepseek`, `nvidia`, `openrouter` or
    /// `custom`.
    pub kind: String,
    pub name: String,
    /// Canonical endpoint. Known providers always overwrite this with their
    /// catalog URL; only `custom` accepts a user-supplied value.
    #[serde(default)]
    pub base_url: Option<String>,
    /// Per-mode model choice keyed by mode name (`coding`, `study`).
    #[serde(default)]
    pub models: BTreeMap<String, ModelRef>,
    #[serde(default)]
    pub max_tokens: Option<u32>,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Providers {
    #[serde(default)]
    pub web: Vec<WebProfile>,
    #[serde(default)]
    pub ollama: Option<LocalProvider>,
    #[serde(default)]
    pub lmstudio: Option<LocalProvider>,
    /// Hosted API providers (official APIs). Keys are not stored here.
    #[serde(default)]
    pub api: Vec<ApiProviderCfg>,
    /// Composer default for hosted API providers (`api:<id>` is derived from
    /// this id). `None` keeps the historical web → local preference order.
    #[serde(default)]
    pub api_default: Option<String>,
}

/// Step 3: how much workspace text may be attached to a task prompt.
/// Budgets are per provider kind because a browser chat and a small local
/// model have very different practical limits; nothing here is a network or
/// embedding setting — selection is lexical and local.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ContextSettings {
    /// Include automatically selected workspace files in a task's first
    /// message. Read-only: it never grants filesystem or approval rights.
    /// SEC-002: defaults to OFF and requires an explicit user opt-in.
    pub enabled: bool,
    /// SEC-002 migration marker: proves `enabled: true` was written by an
    /// explicit settings save, not inherited from a legacy default. A legacy
    /// file with `enabled: true` and no marker is reset to off on load.
    #[serde(default)]
    pub confirmed: bool,
    /// Token budget for browser providers and the manual relay.
    pub web_budget_tokens: usize,
    /// Token budget for Ollama / LM Studio.
    pub local_budget_tokens: usize,
    /// Hard cap on how many files one prompt may carry.
    pub max_files: usize,
}

impl Default for ContextSettings {
    fn default() -> Self {
        ContextSettings {
            enabled: false,
            confirmed: false,
            web_budget_tokens: 6_000,
            local_budget_tokens: 2_500,
            max_files: 12,
        }
    }
}

/// Editor-scoped preferences. These belong to the Files workspace and are
/// edited from the editor's own Settings surface — never from Application
/// Settings, which owns providers, permissions and appearance.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct EditorSettings {
    /// CodeMirror font size in CSS pixels.
    pub font_size: u32,
    /// Soft-wrap long lines. A view preference; it never rewrites a document.
    pub word_wrap: bool,
    /// CodeMirror line-number gutter.
    pub line_numbers: bool,
    /// Whether the Explorer panel starts open on the next visit.
    pub explorer_open: bool,
}

impl Default for EditorSettings {
    fn default() -> Self {
        EditorSettings {
            font_size: DEFAULT_EDITOR_FONT_SIZE,
            word_wrap: false,
            line_numbers: true,
            explorer_open: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceEntry {
    pub id: String,
    pub name: String,
    pub path: String,
}

/// Localization (Phase 1): the application interface language. A BCP-47
/// locale tag; "en-US" is the guaranteed factory fallback. Custom language
/// packs (Phase 2) may introduce more tags, so validation is by SYNTAX, not
/// by a fixed membership list — a legitimate future pack can never be
/// rejected here (the BUG-0039 whitelist lesson, applied in reverse: strict
/// membership only where the set is genuinely closed).
pub const DEFAULT_LANGUAGE: &str = "en-US";

/// The three AI response-language modes (owner localization spec §8). The
/// interface language and the AI response language are deliberately
/// independent preferences.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AiResponseMode {
    /// Detect the language of the user's latest message and request the
    /// response in it. Script-based detection; an undetectable message
    /// (Latin-script languages) gets no instruction at all, so today's
    /// behaviour is preserved byte-for-byte. The least disruptive default.
    #[default]
    MatchMessage,
    /// Always request AI responses in the selected application language.
    ApplicationLanguage,
    /// Always request AI responses in the separately chosen preferred
    /// language, independent of the interface language.
    Preferred,
}

/// How a translated AI response should be displayed once the translation
/// engine (Phase 3) exists. The original is never destructively replaced.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum TranslationDisplay {
    /// Show the original response (today's behaviour).
    #[default]
    Original,
    /// Show the translated response when a translation is available.
    Translated,
    /// Show both, original and translated.
    Both,
}

/// Lenient enum loads: an unknown value from an older/newer build falls back
/// to the default instead of hard-failing the whole settings file (the same
/// contract `deserialize_theme_style` already provides).
fn deserialize_ai_response_mode<'de, D>(deserializer: D) -> Result<AiResponseMode, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(match value.as_str() {
        Some("match_message") => AiResponseMode::MatchMessage,
        Some("application_language") => AiResponseMode::ApplicationLanguage,
        Some("preferred") => AiResponseMode::Preferred,
        _ => AiResponseMode::default(),
    })
}

fn deserialize_translation_display<'de, D>(deserializer: D) -> Result<TranslationDisplay, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(match value.as_str() {
        Some("original") => TranslationDisplay::Original,
        Some("translated") => TranslationDisplay::Translated,
        Some("both") => TranslationDisplay::Both,
        _ => TranslationDisplay::default(),
    })
}

/// AI response-language and translation preferences — independent from the
/// interface language. The mode drives the AI Language Instruction Layer
/// (ai_language.rs) today; the translation toggles persist now and are
/// honoured by the translation engine when it lands in a later phase.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AiLanguageSettings {
    #[serde(default, deserialize_with = "deserialize_ai_response_mode")]
    pub response_mode: AiResponseMode,
    pub preferred_response_language: String,
    /// Translate the user's incoming prompts before they reach the provider.
    pub translate_incoming_prompts: bool,
    /// Translate the AI's outgoing responses before display.
    pub translate_outgoing_responses: bool,
    /// Keep the original response recoverable alongside any translation.
    pub preserve_original_response: bool,
    #[serde(default, deserialize_with = "deserialize_translation_display")]
    pub translation_display: TranslationDisplay,
}

impl Default for AiLanguageSettings {
    fn default() -> Self {
        AiLanguageSettings {
            response_mode: AiResponseMode::MatchMessage,
            preferred_response_language: DEFAULT_LANGUAGE.into(),
            translate_incoming_prompts: false,
            translate_outgoing_responses: false,
            preserve_original_response: true,
            translation_display: TranslationDisplay::Original,
        }
    }
}

/// BCP-47-lite syntax check for locale tags: a 2-8 letter language subtag,
/// then alphanumeric subtags (script, region, variants), capped at 35
/// characters. Not a full BCP-47 grammar — enough to reject junk while
/// accepting every tag a language pack can legitimately carry.
pub fn is_valid_locale_tag(tag: &str) -> bool {
    if tag.is_empty() || tag.len() > 35 {
        return false;
    }
    let mut subtags = tag.split('-');
    let language = match subtags.next() {
        Some(language) if !language.is_empty() => language,
        _ => return false,
    };
    if !(2..=8).contains(&language.len()) || !language.chars().all(|c| c.is_ascii_alphabetic()) {
        return false;
    }
    for subtag in subtags {
        if subtag.is_empty()
            || subtag.len() > 8
            || !subtag.chars().all(|c| c.is_ascii_alphanumeric())
        {
            return false;
        }
    }
    true
}

/// AIQ-4: browser AI consent state. Six independent, separately revocable
/// permissions — they are never combined into one broad consent. Defaults
/// preserve the behavior that existed before this field was introduced
/// (connecting web providers and sending prompts stay available), while every
/// capability the AIQ-4 phase ADDS defaults to OFF: subscription detection,
/// page context, files, and provider UI automation. Missing on older settings
/// files; the container-level serde(default) loads the documented defaults.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct BrowserAiSettings {
    /// Allows Neelima to talk to the browser extension for a provider.
    pub connect_provider: bool,
    /// AIQ-4B: reads only the visible plan text in the provider's own UI.
    /// OFF by default; a detected label is never API access, quota, or
    /// permission to bypass provider limits.
    pub detect_subscription: bool,
    /// Typed prompts may be sent through the logged-in provider session.
    pub send_prompts: bool,
    /// Current page text may be attached to prompts when the user asks.
    pub send_page_context: bool,
    /// Files may be sent when this is on AND the user attaches them.
    pub send_files: bool,
    /// AIQ-4C: operating the provider's UI. Restricted by provider policies;
    /// human-verification walls always pause automation and are never bypassed.
    pub automate_ui: bool,
    /// AIQ-4C: emergency stop. When true, EVERY browser-AI action is refused
    /// regardless of the other permissions, and the status bar shows the
    /// halted state. Revocable instantly from Settings → Safety & Data.
    #[serde(default)]
    pub emergency_stop: bool,
    /// Per-provider policy acknowledgements, keyed by provider id, keeping the
    /// acknowledged policy version and the unix-ms time. Locally stored only.
    pub policy_ack: std::collections::BTreeMap<String, BrowserAiPolicyAck>,
}

impl Default for BrowserAiSettings {
    fn default() -> Self {
        BrowserAiSettings {
            connect_provider: true,
            detect_subscription: false,
            send_prompts: true,
            send_page_context: false,
            send_files: false,
            automate_ui: false,
            emergency_stop: false,
            policy_ack: std::collections::BTreeMap::new(),
        }
    }
}

/// One provider policy acknowledgement record (AIQ-4C).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BrowserAiPolicyAck {
    /// The provider policy version that was acknowledged, e.g. "v2026-09-01".
    pub version: String,
    /// Unix milliseconds when the user acknowledged that version.
    pub at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// UI color theme preference; defaults to Dark to preserve the current appearance.
    pub theme: Theme,
    /// Visual design language, independent of mode and palette.
    #[serde(default, deserialize_with = "deserialize_theme_style")]
    pub theme_style: ThemeStyle,
    /// Liquid Glass material intensity, independent from theme and palette.
    #[serde(default, deserialize_with = "deserialize_glass_material")]
    pub glass_material: GlassMaterial,
    /// Last mode deliberately selected by the user; never an authorization input.
    #[serde(default, deserialize_with = "deserialize_last_mode")]
    pub last_mode: Option<AppMode>,
    /// User-edited JSON token map or CSS :root variable block for Custom theme.
    pub custom_theme: String,
    /// Palette/combination/glow preferences, independent of `theme`.
    pub appearance: AppearanceSettings,
    /// Chat-event sounds. Optional for older settings files.
    pub sound_effects: SoundEffectsSettings,
    /// B3: default AskAll — every risky action needs explicit approval.
    pub permission_mode: PermissionMode,
    pub max_iterations: u32,
    pub result_cap_bytes: usize,
    pub command_timeout_secs: u64,
    /// Overrides the default login shell for the integrated terminal.
    pub shell: Option<String>,
    /// Global emergency-stop hotkey. Kills running commands and halts the loop.
    pub hotkey: String,
    /// Phase 3Q-2b: width of the Files explorer split, in CSS pixels. Stored so
    /// the workspace reopens at the size the user chose. `#[serde(default)]` on
    /// Settings makes an older settings.json (without this field) load cleanly.
    pub explorer_width: u32,
    /// Terminal docking: height of the bottom drawer, in CSS pixels. An older
    /// settings.json without this field loads the default via `serde(default)`.
    pub terminal_height: u32,
    /// Editor-owned preferences (font size, wrap, gutters, explorer state).
    pub editor: EditorSettings,
    /// Windows-style auto-hide navigation: true keeps the main activity rail
    /// permanently visible. Ignored on platforms that never auto-hide.
    pub nav_pinned: bool,
    /// Windows-style auto-hide navigation: idle milliseconds before the main
    /// rail hides. 0 means "never automatically hide". Ignored on platforms
    /// that never auto-hide.
    pub nav_autohide_delay_ms: u32,
    pub workspaces: Vec<WorkspaceEntry>,
    pub active_workspace_id: Option<String>,
    pub providers: Providers,
    /// Step 3: project-context retrieval limits (local, lexical, read-only).
    pub context: ContextSettings,
    /// User-editable allowlist applied to run_command (regex, case-insensitive).
    pub command_allow: Vec<String>,
    /// User-editable denylist applied to run_command (regex, case-insensitive),
    /// ON TOP of the built-in destructive patterns that cannot be removed.
    pub command_deny: Vec<String>,
    /// SEC-001: the browser-extension bridge. When false (the default) Neelima
    /// never creates the native-host pipe/socket, so no local process can
    /// drive the tool layer through it. Read once during setup, so turning it
    /// on takes effect on the next launch; the request handler re-reads it per
    /// request so turning it off takes effect immediately.
    pub browser_bridge_enabled: bool,
    /// Explicit opt-in placeholder. Neelima ships with no update checker; this
    /// flag changes nothing unless a future opt-in build implements one.
    pub update_check_opt_in: bool,
    /// Log retention: diagnostic logs (application log incl. console output,
    /// rotated archive) and local error reports older than this many days are
    /// deleted automatically at startup and hourly afterwards. 0 keeps them
    /// until the user deletes them in Data Controls. Owned by the Logs card
    /// in Settings → Safety & Data → Data controls.
    pub log_retention_days: u32,
    /// Optimizations: motion level for the whole application — "full" (shipped
    /// animations), "reduced" (essential transitions only) or "off" (no
    /// motion). Applied through the same root attribute the OS-level
    /// reduced-motion preference drives, so the motion contract stays single.
    pub motion_level: String,
    /// Optimizations: newest-tail length (characters) of the live streaming
    /// reply preview. Smaller keeps long file-writing replies cheaper; larger
    /// shows more context. The persisted transcript is never truncated by this.
    pub stream_preview_chars: u32,
    /// Optimizations: reduce transparency — lowers blur/refraction strength
    /// and ambient glow opacity on surfaces that opt into the attribute, for
    /// readability and GPU headroom. Does not change layout or content.
    pub reduce_transparency: bool,
    /// Localization: application language (BCP-47 tag, default en-US).
    /// English is the guaranteed fallback whenever a string is missing.
    pub language: String,
    /// Localization: AI response-language and translation preferences.
    pub ai_language: AiLanguageSettings,
    /// LOC-3: translation engine preferences (routing, consent, cache).
    pub translation: TranslationSettings,
    /// AIQ-4: browser AI consent state — six independent permissions plus
    /// per-provider policy acknowledgements. Older settings.json files load
    /// the documented defaults via the container serde(default).
    pub browser_ai: BrowserAiSettings,
    /// AIQ-2: when true, every completed browser-AI round also appends a
    /// measured `delivery_timeline` transcript entry (page + Rust segments).
    /// Default OFF so transcripts stay clean; the ring and the
    /// `ui_delivery_timelines` diagnostics command are always active.
    #[serde(default)]
    pub delivery_diagnostics: bool,
    /// AIQ-5: optional soft budget for estimated costs (USD). None = no
    /// budget configured; the Usage view shows the thresholds only when set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usage_budget_soft: Option<f64>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            theme: Theme::Dark,
            theme_style: ThemeStyle::MaterialYou,
            glass_material: GlassMaterial::Standard,
            last_mode: None,
            custom_theme: String::new(),
            appearance: AppearanceSettings::default(),
            sound_effects: SoundEffectsSettings::default(),
            permission_mode: PermissionMode::AskAll,
            max_iterations: DEFAULT_MAX_ITERATIONS,
            result_cap_bytes: DEFAULT_RESULT_CAP,
            command_timeout_secs: 120,
            shell: None,
            hotkey: DEFAULT_HOTKEY.into(),
            explorer_width: DEFAULT_EXPLORER_WIDTH,
            terminal_height: DEFAULT_TERMINAL_HEIGHT,
            editor: EditorSettings::default(),
            nav_pinned: false,
            nav_autohide_delay_ms: DEFAULT_NAV_AUTOHIDE_DELAY_MS,
            workspaces: Vec::new(),
            active_workspace_id: None,
            providers: Providers::default(),
            context: ContextSettings::default(),
            command_allow: Vec::new(),
            command_deny: Vec::new(),
            browser_bridge_enabled: false,
            update_check_opt_in: false,
            log_retention_days: DEFAULT_LOG_RETENTION_DAYS,
            motion_level: DEFAULT_MOTION_LEVEL.into(),
            stream_preview_chars: DEFAULT_STREAM_PREVIEW_CHARS,
            reduce_transparency: false,
            language: DEFAULT_LANGUAGE.into(),
            ai_language: AiLanguageSettings::default(),
            translation: crate::translation::TranslationSettings::default(),
            browser_ai: BrowserAiSettings::default(),
            delivery_diagnostics: false,
            usage_budget_soft: None,
        }
    }
}

pub struct SettingsStore {
    path: PathBuf,
    inner: Mutex<Settings>,
}

impl SettingsStore {
    pub fn load(config_dir: &Path) -> Result<Self, String> {
        let path = config_dir.join("settings.json");
        let mut settings = match std::fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice::<Settings>(&bytes) {
                Ok(s) => s,
                Err(e) => {
                    let backup = config_dir.join(format!(
                        "settings.corrupt-{}.json",
                        uuid::Uuid::new_v4().simple()
                    ));
                    std::fs::rename(&path, &backup).map_err(|backup_err| {
                        format!(
                            "settings.json is invalid ({e}) and could not be backed up to {}: {backup_err}",
                            backup.display()
                        )
                    })?;
                    if let Err(log_error) = crate::app_log::write(
                        "settings",
                        &format!(
                            "settings.json invalid ({e}); backed up to {} and loaded defaults",
                            backup.display()
                        ),
                    ) {
                        eprintln!(
                            "[settings] settings were backed up, but file logging failed: {log_error}"
                        );
                    }
                    Settings::default()
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Settings::default(),
            Err(e) => return Err(format!("could not read {}: {e}", path.display())),
        };
        if settings.context.enabled && !settings.context.confirmed {
            // SEC-002: an older build shipped `enabled: true` by default. Do not
            // silently keep automatic context on for an existing profile; the
            // user must opt in again with the current UI.
            settings.context.enabled = false;
            if let Err(e) = crate::app_log::write(
                "settings",
                "SEC-002: legacy automatic context reset to off; explicit opt-in required",
            ) {
                eprintln!("[settings] could not log context migration: {e}");
            }
        }
        Ok(SettingsStore {
            path,
            inner: Mutex::new(settings),
        })
    }

    pub fn get(&self) -> Settings {
        self.inner.lock().unwrap().clone()
    }

    /// Run `f` while holding the settings lock. Authoring confirmation uses
    /// this so profile/adapter validation and consent consumption see one
    /// configuration snapshot instead of a clone that can go stale between
    /// validation and consumption.
    pub fn with_locked<T>(&self, f: impl FnOnce(&Settings) -> T) -> T {
        let inner = self.inner.lock().unwrap();
        f(&inner)
    }

    pub fn set(&self, mut next: Settings) -> Result<Settings, String> {
        mark_context_confirmed(&mut next);
        validate_settings(&next)?;
        let mut current = self.inner.lock().unwrap();
        self.save(&next)?;
        *current = next;
        Ok(current.clone())
    }

    pub fn patch<F: FnOnce(&mut Settings)>(&self, f: F) -> Result<Settings, String> {
        let mut current = self.inner.lock().unwrap();
        let mut next = current.clone();
        f(&mut next);
        mark_context_confirmed(&mut next);
        validate_settings(&next)?;
        self.save(&next)?;
        *current = next;
        Ok(current.clone())
    }

    /// Persist a deliberate mode choice only when the value changes.
    pub fn set_last_mode(&self, mode: AppMode) -> Result<bool, String> {
        let mut current = self.inner.lock().unwrap();
        if current.last_mode == Some(mode) {
            return Ok(false);
        }
        let mut next = current.clone();
        next.last_mode = Some(mode);
        validate_settings(&next)?;
        self.save(&next)?;
        *current = next;
        Ok(true)
    }

    fn save(&self, settings: &Settings) -> Result<(), String> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let tmp = self.path.with_extension("json.tmp");
        let bytes = serde_json::to_vec_pretty(settings).map_err(|e| e.to_string())?;
        std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &self.path).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn path(&self) -> PathBuf {
        self.path.clone()
    }
}

/// A sound choice is `off`, one of the built-in tones, or a plain audio file
/// name from the sound-effects folder. Anything else (a path, an executable, a
/// future event id) is refused at save time instead of reaching the player.
fn validate_sound_effects(sound: &SoundEffectsSettings) -> Result<(), String> {
    if sound.volume > 100 {
        return Err("sound_effects.volume must be 0..=100".into());
    }
    for (event, choice) in &sound.events {
        if !SOUND_EVENT_IDS.contains(&event.as_str()) {
            return Err(format!(
                "sound_effects.events has an unknown event \"{event}\""
            ));
        }
        if choice == "off" {
            continue;
        }
        if let Some(tone) = choice.strip_prefix("builtin:") {
            if !SOUND_TONES.contains(&tone) {
                return Err(format!(
                    "sound_effects.events.{event} names an unknown built-in tone"
                ));
            }
            continue;
        }
        if !crate::sound::is_sound_file_name(choice) {
            return Err(format!(
                "sound_effects.events.{event} must be \"off\", a built-in tone or a sound-effects folder file name"
            ));
        }
    }
    Ok(())
}

fn validate_settings(next: &Settings) -> Result<(), String> {
    validate_sound_effects(&next.sound_effects)?;
    if next.custom_theme.len() > 16 * 1024 {
        return Err("custom_theme must be 16 KiB or smaller".into());
    }
    if let Some(color) = &next.appearance.wallpaper_color {
        if color.len() != 7 || !color.starts_with('#') || !color[1..].bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("appearance.wallpaper_color must be a six-digit hex color".into());
        }
    }
    if let Some(interface) = &next.appearance.study_interface {
        if interface != "classic" && interface != "new" {
            return Err("appearance.study_interface must be \"classic\" or \"new\"".into());
        }
    }
    if !REFRESHED_COMBINATIONS.contains(&next.appearance.combination.as_str())
        && next.appearance.combination != "custom"
    {
        return Err("appearance.combination is not a known Refreshed Colors combination".into());
    }
    if next.appearance.combination == "custom" {
        let roles = [
            ("dominant", next.appearance.custom.dominant.as_str()),
            ("secondary", next.appearance.custom.secondary.as_str()),
            ("accent", next.appearance.custom.accent.as_str()),
        ];
        for (role, color) in roles {
            if !REFRESHED_COLORS.contains(&color) {
                return Err(format!("appearance.custom.{role} is not a Refreshed Colors colour"));
            }
        }
        let distinct = roles
            .iter()
            .map(|(_, color)| *color)
            .collect::<std::collections::HashSet<_>>()
            .len();
        if distinct != 3 {
            return Err("appearance.custom roles must use three distinct colours".into());
        }
    }
    if next.max_iterations == 0 || next.max_iterations > 200 {        return Err("max_iterations must be 1..=200".into());
    }
    // Phase 4: this value feeds the command runner's deadline arithmetic, so a
    // hand-edited file cannot ask for an unbounded (or zero) command lifetime.
    if !(1..=86_400).contains(&next.command_timeout_secs) {
        return Err("command_timeout_secs must be 1..=86400".into());
    }
    if next.result_cap_bytes < 1024 || next.result_cap_bytes > 1024 * 1024 {
        return Err("result_cap_bytes must be 1KB..1MB".into());
    }
    // Phase 3Q-2b: a persisted split width must stay a usable pane size.
    if !(MIN_EXPLORER_WIDTH..=MAX_EXPLORER_WIDTH).contains(&next.explorer_width) {
        return Err(format!(
            "explorer_width must be {MIN_EXPLORER_WIDTH}..={MAX_EXPLORER_WIDTH} pixels"
        ));
    }
    // Navigation timing: 0 is the explicit "never" choice; any other value
    // must stay a usable delay rather than a flicker or a multi-minute wait.
    if next.nav_autohide_delay_ms != 0
        && !(MIN_NAV_AUTOHIDE_DELAY_MS..=MAX_NAV_AUTOHIDE_DELAY_MS)
            .contains(&next.nav_autohide_delay_ms)
    {
        return Err(format!(
            "nav_autohide_delay_ms must be 0 (never) or {MIN_NAV_AUTOHIDE_DELAY_MS}..={MAX_NAV_AUTOHIDE_DELAY_MS}"
        ));
    }
    // Editor Settings: a hand-edited file must not produce an unreadable or
    // absurdly large code font.
    if !(MIN_EDITOR_FONT_SIZE..=MAX_EDITOR_FONT_SIZE).contains(&next.editor.font_size) {
        return Err(format!(
            "editor.font_size must be {MIN_EDITOR_FONT_SIZE}..={MAX_EDITOR_FONT_SIZE} pixels"
        ));
    }
    // Terminal docking: the same hand-edited-file protection for the drawer.
    if !(MIN_TERMINAL_HEIGHT..=MAX_TERMINAL_HEIGHT).contains(&next.terminal_height) {
        return Err(format!(
            "terminal_height must be {MIN_TERMINAL_HEIGHT}..={MAX_TERMINAL_HEIGHT} pixels"
        ));
    }
    // Log retention: 0 is the explicit "keep until deleted" choice; every
    // other value must stay a sane expiry window, not an absurd age.
    if next.log_retention_days > MAX_LOG_RETENTION_DAYS {
        return Err(format!(
            "log_retention_days must be 0 (keep until deleted) or 1..={MAX_LOG_RETENTION_DAYS} days"
        ));
    }
    // Optimizations: the motion level must be a known choice, and the stream
    // preview tail a usable length — a hand-edited file must not disable the
    // preview entirely or ask for an unbounded render surface.
    if !MOTION_LEVELS.contains(&next.motion_level.as_str()) {
        return Err(format!(
            "motion_level must be one of: {}",
            MOTION_LEVELS.join(", ")
        ));
    }
    if !(MIN_STREAM_PREVIEW_CHARS..=MAX_STREAM_PREVIEW_CHARS).contains(&next.stream_preview_chars) {
        return Err(format!(
            "stream_preview_chars must be {MIN_STREAM_PREVIEW_CHARS}..={MAX_STREAM_PREVIEW_CHARS} characters"
        ));
    }
    // API provider entries are non-secret config, but a hand-edited file must
    // not smuggle in an unknown kind, an unsafe ID or a plain-HTTP custom host.
    if next.providers.api.len() > crate::api_providers::MAX_API_PROVIDERS {
        return Err(format!(
            "at most {} API providers can be configured",
            crate::api_providers::MAX_API_PROVIDERS
        ));
    }
    for provider in &next.providers.api {
        crate::api_providers::validate_config(provider.clone())
            .map_err(|e| format!("API provider '{}': {e}", provider.name))?;
    }
    if let Some(default) = next.providers.api_default.as_deref() {
        if !next.providers.api.iter().any(|p| p.id == default) {
            return Err("the default API provider no longer exists".into());
        }
    }
    for (name, provider) in [
        ("Ollama", next.providers.ollama.as_ref()),
        ("LM Studio", next.providers.lmstudio.as_ref()),
    ] {
        if let Some(provider) = provider {
            // Local-only rule: a saved endpoint must be loopback. Rejected at
            // save time so a hand-edited settings file can never point the
            // agent's prompts at a hosted AI service.
            crate::providers::ensure_local_endpoint(&provider.url)
                .map_err(|e| format!("{name}: {e}"))?;
            if provider
                .num_ctx
                .is_some_and(|n| !(1..=1_048_576).contains(&n))
            {
                return Err(format!("{name} context window must be 1..=1048576"));
            }
            if provider
                .temperature
                .is_some_and(|t| !t.is_finite() || !(0.0..=2.0).contains(&t))
            {
                return Err(format!("{name} temperature must be 0..=2"));
            }
            if provider
                .timeout_secs
                .is_some_and(|t| !(10..=3600).contains(&t))
            {
                return Err(format!("{name} reply timeout must be 10..=3600 seconds"));
            }
        }
    }
    if !(MIN_CONTEXT_TOKENS..=MAX_CONTEXT_TOKENS).contains(&next.context.web_budget_tokens) {
        return Err(format!(
            "web context budget must be {MIN_CONTEXT_TOKENS}..={MAX_CONTEXT_TOKENS} tokens"
        ));
    }
    if !(MIN_CONTEXT_TOKENS..=MAX_CONTEXT_TOKENS).contains(&next.context.local_budget_tokens) {
        return Err(format!(
            "local context budget must be {MIN_CONTEXT_TOKENS}..={MAX_CONTEXT_TOKENS} tokens"
        ));
    }
    if next.context.max_files == 0 || next.context.max_files > MAX_CONTEXT_FILES {
        return Err(format!(
            "context file limit must be 1..={MAX_CONTEXT_FILES}"
        ));
    }
    for profile in &next.providers.web {
        if let Some(url) = profile.url.as_deref() {
            let parsed = tauri::Url::parse(url)
                .map_err(|_| format!("web provider '{}' has an invalid URL", profile.name))?;
            if parsed.scheme() != "https"
                || parsed.host_str().is_none()
                || !parsed.username().is_empty()
                || parsed.password().is_some()
                || parsed.port().is_some_and(|port| port != 443)
            {
                return Err(format!(
                    "web provider '{}' URL must be HTTPS without credentials or a custom port",
                    profile.name
                ));
            }
        }
    }
    if !is_valid_locale_tag(&next.language) {
        return Err(format!(
            "language must be a BCP-47 locale tag like \"en-US\" or \"hi-IN\", got \"{}\"",
            next.language
        ));
    }
    if !is_valid_locale_tag(&next.ai_language.preferred_response_language) {
        return Err(
            "ai_language.preferred_response_language must be a BCP-47 locale tag".into(),
        );
    }
    // LOC-3: routing/consent/cache bounds. Consent and availability are
    // enforced per request (translation.rs), not here, so a cloud routing
    // configuration can be saved before consent is granted.
    crate::translation::validate_translation_settings(&next.translation)?;
    Ok(())
}

/// A settings write that leaves automatic context enabled is an explicit
/// opt-in, so mark it as confirmed. Reads never infer confirmation: only a
/// loaded marker or this save path counts.
fn mark_context_confirmed(settings: &mut Settings) {
    if settings.context.enabled {
        settings.context.confirmed = true;
    }
}

pub fn always_ask_patterns() -> &'static [&'static str] {
    &[
        // D6: deletes targeting home / parents / outside the workspace /
        // drive roots. Matched case-insensitively.
        r"\brm\s+(-[a-z]+\s+)*(-[a-z]+\s+)+(~|\$HOME|%USERPROFILE%|%HOMEDRIVE%%HOMEPATH%|\$env:USERPROFILE)([/\\\s]|$)",
        r"\brm\s+(-[a-z]+\s+)*(-[a-z]+\s+)+\.\.(\s|/|$)",
        r"\brm\s+(-[a-z]+\s+)*(-[a-z]+\s+)+(/\*|[a-z]:[/\\]?)(\s|$)",
        r"\brm\s+(-[a-z]+\s+)*(-[a-z]+\s+)+(/[a-z]|~?/|\$HOME|\%USERPROFILE%|%HOMEDRIVE%%HOMEPATH%|\$env:USERPROFILE|[a-z]:[/\\]?|\.\.)",
        r"\b(rmdir|rd)\s+(/[sq]\s*)+.*(~|\$HOME|%USERPROFILE%|%HOMEDRIVE%%HOMEPATH%|\$env:USERPROFILE|[a-z]:[/\\]|[a-z]:\s*$|\.\.)",
        r"\b(rmdir|rd)\b[^|;]*(~|\$HOME|%USERPROFILE%|%HOMEDRIVE%%HOMEPATH%|\$env:USERPROFILE|[a-z]:[/\\]|\.\.)[^|;]*(/s|/q|-recurse|-force)",
        r"\bdel\s+(/[qfs]\s*)+.*(~|\$HOME|%USERPROFILE%|%HOMEDRIVE%%HOMEPATH%|\$env:USERPROFILE|[a-z]:[/\\]|\.\.)",
        r"\bdel\b[^|;]*(~|\$HOME|%USERPROFILE%|%HOMEDRIVE%%HOMEPATH%|\$env:USERPROFILE|[a-z]:[/\\]|\.\.)[^|;]*(/s|/q|/f)",
        r"\bremove-item\b.*(-recurse|-force).*(~|\$HOME|%USERPROFILE%|%HOMEDRIVE%%HOMEPATH%|\$env:USERPROFILE|[a-z]:[/\\]|\.\.)",
        r"\bremove-item\b.*(~|\$HOME|%USERPROFILE%|%HOMEDRIVE%%HOMEPATH%|\$env:USERPROFILE|[a-z]:[/\\]|\.\.).*(-recurse|-force)",
        r"\brm\s+-[^ ]*r[^ ]*\s+/\*",
        // Phase 4: the quote is optional because the guard matches a copy of the
        // command with quotes masked; making it optional only ADDS matches.
        r#"\bshutil\.rmtree\b\s*\(\s*(['"])?~?[\w.]*/[a-z]"#,
        // Destructive git
        r"\bgit\s+(push|pull)\b[^|;]*--force\b",
        r"\bgit\s+push\b[^|;]*\s-f(\s|$)",
        r"\bgit\s+reset\s+--hard\b",
        r"\bgit\s+clean\b[^|;]*-f",
        r"\bgit\s+checkout\s+--\s+\.",
        r"\bgit\s+branch\s+-[a-z]*D",
        // Publishing / irreversible installs
        r"\bnpm\s+publish\b",
        r"\bcargo\s+publish\b",
        r"\bpip\s+install\b[^|;]*--(system|break-system-packages)",
        r"\bdocker\s+(system\s+prune|volume\s+rm)\b",
        // Remote auth / secrets
        r"\bssh\b[^|;]*\b(rm|mv)\b",
        r"\bchmod\s+(-R\s+)?777\b",
    ]
}

pub fn default_deny_patterns() -> &'static [&'static str] {
    &[
        r"\brm\s+(-[a-z]*[rf][a-z]*\s+)+/(\s|$)",
        r"\bdel\s+(/[sqf]\s*)+.*[a-z]:\\",
        r"\bformat\s+[a-z]:",
        r"\b(shutdown|reboot|halt|poweroff)\b",
        r"\breg(es?edit)?\s+(add|delete|edit|import|restore)\b",
        r"\bregedit\b",
        r"\bdiskpart\b|\bbcdedit\b|\bmkfs\b",
        r"\bdd\s+if=.*of=/dev/",
        r"(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z|fi)?sh\b",
        r"(iex|invoke-expression)\b",
        // Phase 4: base64-encoded PowerShell payloads. The classic `-enc` form
        // is matched above even with a short token; `-e`/`-ec`/`-enco`/longer
        // aliases only matter when a base64 blob follows, which is what this
        // pattern pins down (so `-ExecutionPolicy` is NOT caught by it).
        r"(powershell|pwsh)\b[^\n]*\s-(e|ec|enc|enco|encoded|encodedcommand)\s+[A-Za-z0-9+/=]{16,}",
        r"(powershell|pwsh)\b.*\s-enc(odedcommand)?(\s|$)",
        r":\(\)\s*\{.*\}\s*;\s*:",
        r"\bchmod\s+-R\s+777\s+/(\s|$)",
        r"\bRemove-Item\b.*-Recurse.*-Force\s+[a-z]:\\(\s|$)",
        r"\btaskkill\s+/f\s+/im\s+(explorer|csrss|wininit|svchost)",
        r"\bmv\b\s+.*\s+/dev/null",
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permissions_default_to_ask_all() {
        let settings = Settings::default();
        assert_eq!(settings.permission_mode, PermissionMode::AskAll);
        assert!(!settings.permission_mode.auto_approve_read());
        assert!(!settings.permission_mode.auto_approve_write());
        assert!(!settings.permission_mode.auto_approve_command());
    }

    #[test]
    fn theme_defaults_for_existing_settings_files() {
        let old_settings = serde_json::json!({ "permission_mode": "ask_all" });
        let settings: Settings = serde_json::from_value(old_settings).unwrap();
        assert_eq!(settings.theme, Theme::Dark);
        assert_eq!(settings.theme_style, ThemeStyle::MaterialYou);
        assert!(settings.custom_theme.is_empty());
        assert_eq!(Settings::default().theme, Theme::Dark);
        assert_eq!(Settings::default().theme_style, ThemeStyle::MaterialYou);
        assert_eq!(settings.last_mode, None);
        assert_eq!(
            serde_json::from_value::<Theme>(serde_json::json!("pure_dark")).unwrap(),
            Theme::PureDark
        );
        assert_eq!(
            serde_json::from_value::<Theme>(serde_json::json!("custom")).unwrap(),
            Theme::Custom
        );
    }

    #[test]
    fn original_neelima_ui_is_the_default_style_on_every_platform() {
        // One compile-time default and no `target_os` branch: a fresh Windows,
        // Linux or macOS install opens on Original Neelima UI, and a withdrawn
        // or unknown id resolves to the same value.
        assert_eq!(ThemeStyle::default(), ThemeStyle::MaterialYou);
        assert_eq!(Settings::default().theme_style, ThemeStyle::MaterialYou);
        assert_eq!(ThemeStyle::parse("material_you"), Some(ThemeStyle::MaterialYou));
        assert_eq!(ThemeStyle::parse("material_ui"), Some(ThemeStyle::MaterialUi));
        assert_eq!(ThemeStyle::parse("liquid_glass"), Some(ThemeStyle::LiquidGlass));
        assert_eq!(ThemeStyle::parse("unknown_style"), None);
    }

    #[test]
    fn theme_style_is_independent_and_unknown_values_fall_back() {
        let settings: Settings = serde_json::from_value(serde_json::json!({
            "theme": "light",
            "theme_style": "liquid_glass",
            "appearance": { "palette": "refreshed" }
        })).unwrap();
        assert_eq!(settings.theme, Theme::Light);
        assert_eq!(settings.theme_style, ThemeStyle::LiquidGlass);
        assert_eq!(settings.appearance.palette, ColorPalette::Refreshed);

        let expressive: Settings = serde_json::from_value(serde_json::json!({
            "theme_style": "expressive_you"
        })).unwrap();
        assert_eq!(expressive.theme_style, ThemeStyle::ExpressiveYou);

        for invalid in [serde_json::json!("future_style"), serde_json::json!(42), serde_json::Value::Null] {
            let settings: Settings = serde_json::from_value(serde_json::json!({ "theme_style": invalid })).unwrap();
            assert_eq!(settings.theme_style, ThemeStyle::MaterialYou);
        }
    }

    #[test]
    fn appearance_defaults_to_cosmic_glass_and_is_optional_for_old_files() {
        let old_settings = serde_json::json!({"theme": "light"});
        let settings: Settings = serde_json::from_value(old_settings).unwrap();
        assert_eq!(settings.appearance.palette, ColorPalette::Cosmic);
        assert_eq!(settings.appearance.combination, "tanzanite_luxe");
        assert_eq!(settings.appearance.glow, GlowIntensity::Off);
        assert_eq!(settings.appearance.custom.dominant, "tanzanite");
        assert_eq!(settings.appearance.custom.secondary, "lilac");
        assert_eq!(settings.appearance.custom.accent, "gilded");
    }

    #[test]
    fn appearance_custom_combination_requires_three_distinct_known_colours() {
        let mut settings = Settings::default();
        settings.appearance.palette = ColorPalette::Refreshed;
        settings.appearance.combination = "custom".into();
        assert!(validate_settings(&settings).is_ok());

        settings.appearance.custom.accent = "lilac".into();
        assert!(validate_settings(&settings).is_err());

        settings.appearance.custom.accent = "not-a-colour".into();
        assert!(validate_settings(&settings).is_err());

        settings.appearance.combination = "unknown_combination".into();
        assert!(validate_settings(&settings).is_err());
    }

    #[test]
    fn sound_effects_default_to_bundled_files_and_survive_old_files() {
        let settings: Settings =
            serde_json::from_value(serde_json::json!({ "theme": "light" })).unwrap();
        assert!(settings.sound_effects.enabled);
        assert_eq!(settings.sound_effects.volume, DEFAULT_SOUND_VOLUME);
        // Defaults name the bundled WAVs seeded into the sound-effects folder
        // at startup; the names must satisfy the same file-name rules the
        // validator applies to user choices.
        assert_eq!(
            settings.sound_effects.events.get("task_complete").map(String::as_str),
            Some("Bright chime.wav")
        );
        assert_eq!(
            settings.sound_effects.events.get("timer_alarm").map(String::as_str),
            Some("Wake up alarm.wav")
        );
        assert!(crate::sound::is_sound_file_name(settings.sound_effects.events["task_complete"].as_str()));
        assert!(validate_settings(&settings).is_ok());
    }

    #[test]
    fn every_factory_default_sound_event_is_in_the_validator_whitelist() {
        // BUG-0039 regression: `timer_alarm` was added to the factory defaults
        // but not to SOUND_EVENT_IDS, so every settings save was rejected with
        // "unknown event timer_alarm". The defaults and the whitelist must
        // never drift apart again: each default key must be whitelisted, and
        // validation of the factory defaults must stay green.
        let defaults = SoundEffectsSettings::default();
        assert!(!defaults.events.is_empty(), "the factory defaults must define at least one event");
        for (event, choice) in &defaults.events {
            assert!(
                SOUND_EVENT_IDS.contains(&event.as_str()),
                "factory default event \"{event}\" is missing from SOUND_EVENT_IDS"
            );
            assert!(
                choice == "off"
                    || choice.starts_with("builtin:")
                    || crate::sound::is_sound_file_name(choice),
                "factory default choice for \"{event}\" is not a valid sound choice"
            );
        }
        let mut settings = Settings::default();
        settings.sound_effects = defaults;
        assert!(validate_settings(&settings).is_ok());
    }

    #[test]
    fn sound_effects_refuse_unknown_choices_and_out_of_range_volume() {
        let mut settings = Settings::default();

        settings
            .sound_effects
            .events
            .insert("task_complete".into(), "../evil.wav".into());
        assert!(validate_settings(&settings).is_err());

        settings
            .sound_effects
            .events
            .insert("task_complete".into(), "builtin:thunder".into());
        assert!(validate_settings(&settings).is_err());

        settings
            .sound_effects
            .events
            .insert("task_complete".into(), "chime.wav".into());
        assert!(validate_settings(&settings).is_ok());

        settings
            .sound_effects
            .events
            .insert("unknown_event".into(), "off".into());
        assert!(validate_settings(&settings).is_err());
        settings.sound_effects.events.remove("unknown_event");

        settings.sound_effects.volume = 101;
        assert!(validate_settings(&settings).is_err());
    }

    #[test]
    fn appearance_round_trips_without_touching_the_theme_mode() {
        let mut settings = Settings::default();
        settings.theme = Theme::Light;
        settings.appearance.palette = ColorPalette::Refreshed;
        settings.appearance.combination = "royal_nebula".into();
        settings.appearance.glow = GlowIntensity::Enhanced;
        let json = serde_json::to_value(&settings).unwrap();
        let restored: Settings = serde_json::from_value(json).unwrap();
        assert_eq!(restored.theme, Theme::Light);
        assert_eq!(restored.appearance.palette, ColorPalette::Refreshed);
        assert_eq!(restored.appearance.combination, "royal_nebula");
        assert_eq!(restored.appearance.glow, GlowIntensity::Enhanced);
    }

    #[test]
    fn invalid_last_mode_is_ignored_without_losing_other_settings() {
        for value in [
            serde_json::json!("future_mode"),
            serde_json::json!(17),
            serde_json::json!({"bad": true}),
        ] {
            let mut input = serde_json::json!({"theme": "light", "custom_theme": "preserve me"});
            input["last_mode"] = value;
            let settings: Settings = serde_json::from_value(input).unwrap();
            assert_eq!(settings.last_mode, None);
            assert_eq!(settings.theme, Theme::Light);
            assert_eq!(settings.custom_theme, "preserve me");
        }
        let known: Settings =
            serde_json::from_value(serde_json::json!({"last_mode": "study"})).unwrap();
        assert_eq!(known.last_mode, Some(AppMode::Study));
    }

    #[test]
    fn repeated_last_mode_selection_does_not_save_again() {
        let dir =
            std::env::temp_dir().join(format!("neelima-mode-settings-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();
        assert!(store.set_last_mode(AppMode::Coding).unwrap());
        let path = store.path();
        let before = std::fs::read(&path).unwrap();
        assert!(!store.set_last_mode(AppMode::Coding).unwrap());
        assert_eq!(std::fs::read(&path).unwrap(), before);
        assert_eq!(store.set_last_mode(AppMode::Study).unwrap(), true);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn local_model_context_and_temperature_are_validated() {
        let dir = std::env::temp_dir().join(format!("neelima-settings-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();
        let mut settings = Settings::default();
        settings.providers.ollama = Some(LocalProvider {
            url: "http://localhost:11434".into(),
            models: BTreeMap::new(),
            context_chars: None,
            temperature: Some(0.7),
            num_ctx: Some(0),
            timeout_secs: None,
        });
        assert!(store.set(settings.clone()).is_err());
        settings.providers.ollama.as_mut().unwrap().num_ctx = Some(8192);
        settings.providers.ollama.as_mut().unwrap().temperature = Some(2.1);
        assert!(store.set(settings.clone()).is_err());
        settings.providers.ollama.as_mut().unwrap().temperature = Some(0.7);
        // Step 2 (G): the reply timeout is validated like the other knobs.
        settings.providers.ollama.as_mut().unwrap().timeout_secs = Some(5);
        assert!(store.set(settings.clone()).is_err());
        settings.providers.ollama.as_mut().unwrap().timeout_secs = Some(300);
        assert!(store.set(settings).is_ok());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn corrupt_settings_are_backed_up_before_defaults_load() {
        let dir =
            std::env::temp_dir().join(format!("neelima-settings-corrupt-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let settings_path = dir.join("settings.json");
        std::fs::write(&settings_path, b"{invalid json").unwrap();

        let store = SettingsStore::load(&dir).unwrap();
        assert_eq!(store.get().hotkey, DEFAULT_HOTKEY);
        assert!(!settings_path.exists());
        assert!(std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(Result::ok)
            .any(|entry| entry
                .file_name()
                .to_string_lossy()
                .starts_with("settings.corrupt-")));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn invalid_patch_does_not_mutate_in_memory_settings() {
        let dir =
            std::env::temp_dir().join(format!("neelima-settings-patch-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();

        assert!(store.patch(|settings| settings.max_iterations = 0).is_err());
        assert_eq!(store.get().max_iterations, DEFAULT_MAX_ITERATIONS);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn settings_can_be_replaced_repeatedly() {
        let dir =
            std::env::temp_dir().join(format!("neelima-settings-repeat-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();

        let first = Settings {
            max_iterations: 30,
            ..Default::default()
        };
        store.set(first).unwrap();
        let second = Settings {
            max_iterations: 40,
            ..Default::default()
        };
        store.set(second).unwrap();

        let persisted: Settings =
            serde_json::from_slice(&std::fs::read(dir.join("settings.json")).unwrap()).unwrap();
        assert_eq!(persisted.max_iterations, 40);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn failed_save_does_not_publish_new_settings_in_memory() {
        let dir =
            std::env::temp_dir().join(format!("neelima-settings-save-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let blocked_path = dir.join("settings.json");
        std::fs::create_dir(&blocked_path).unwrap();
        let store = SettingsStore {
            path: blocked_path,
            inner: Mutex::new(Settings::default()),
        };
        let next = Settings {
            max_iterations: 99,
            ..Default::default()
        };

        assert!(store.set(next).is_err());
        assert_eq!(store.get().max_iterations, DEFAULT_MAX_ITERATIONS);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn legacy_context_opt_in_is_reset_and_new_opt_in_is_persisted() {
        let dir = std::env::temp_dir().join(format!(
            "neelima-settings-context-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let legacy = serde_json::json!({
            "context": {
                "enabled": true,
                "web_budget_tokens": 6000,
                "local_budget_tokens": 2500,
                "max_files": 12
            }
        });
        std::fs::write(dir.join("settings.json"), serde_json::to_vec(&legacy).unwrap()).unwrap();
        let store = SettingsStore::load(&dir).unwrap();
        assert!(!store.get().context.enabled, "legacy context must be off");
        assert!(!store.get().context.confirmed);

        let mut opted_in = store.get();
        opted_in.context.enabled = true;
        store.set(opted_in).unwrap();
        assert!(store.get().context.enabled);
        assert!(store.get().context.confirmed);

        // A restart keeps the deliberate opt-in.
        let reopened = SettingsStore::load(&dir).unwrap();
        assert!(reopened.get().context.enabled);
        assert!(reopened.get().context.confirmed);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn legacy_settings_without_explorer_width_still_load() {
        // A settings.json written before Phase 3Q-2b has no explorer_width.
        // `#[serde(default)]` must fill the documented default rather than
        // failing the load and silently resetting the user's configuration.
        let legacy = serde_json::json!({
            "theme": "dark",
            "permission_mode": "ask_all",
            "max_iterations": 25,
            "result_cap_bytes": DEFAULT_RESULT_CAP,
            "command_timeout_secs": 120,
            "hotkey": DEFAULT_HOTKEY,
            "workspaces": [],
            "update_check_opt_in": false
        });
        let parsed: Settings = serde_json::from_value(legacy).unwrap();
        assert_eq!(parsed.explorer_width, DEFAULT_EXPLORER_WIDTH);
        assert_eq!(parsed.terminal_height, DEFAULT_TERMINAL_HEIGHT);

        // A remembered width/height round-trips through serialization for the UI.
        let saved = Settings {
            explorer_width: 331,
            terminal_height: 314,
            ..Default::default()
        };
        let json = serde_json::to_value(&saved).unwrap();
        assert_eq!(json["explorer_width"], 331);
        assert_eq!(json["terminal_height"], 314);
    }

    #[test]
    fn terminal_height_is_validated() {
        let dir = std::env::temp_dir().join(format!(
            "neelima-settings-terminal-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();

        let ok = Settings {
            terminal_height: 260,
            ..Default::default()
        };
        assert!(store.set(ok).is_ok());

        let too_short = Settings {
            terminal_height: MIN_TERMINAL_HEIGHT - 1,
            ..Default::default()
        };
        assert!(store.set(too_short).is_err());
        // A rejected save must not publish the bad value in memory.
        assert_eq!(store.get().terminal_height, 260);

        let too_tall = Settings {
            terminal_height: MAX_TERMINAL_HEIGHT + 1,
            ..Default::default()
        };
        assert!(store.set(too_tall).is_err());
        assert_eq!(store.get().terminal_height, 260);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn explorer_width_is_validated() {
        let dir =
            std::env::temp_dir().join(format!("neelima-settings-width-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();

        let ok = Settings {
            explorer_width: 220,
            ..Default::default()
        };
        assert!(store.set(ok).is_ok());

        let too_narrow = Settings {
            explorer_width: MIN_EXPLORER_WIDTH - 1,
            ..Default::default()
        };
        assert!(store.set(too_narrow).is_err());
        // A rejected save must not publish the bad value in memory.
        assert_eq!(store.get().explorer_width, 220);

        let too_wide = Settings {
            explorer_width: MAX_EXPLORER_WIDTH + 1,
            ..Default::default()
        };
        assert!(store.set(too_wide).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn nav_autohide_delay_defaults_to_three_seconds_and_is_validated() {
        assert_eq!(
            Settings::default().nav_autohide_delay_ms,
            DEFAULT_NAV_AUTOHIDE_DELAY_MS
        );
        assert_eq!(DEFAULT_NAV_AUTOHIDE_DELAY_MS, 3000);

        let dir = std::env::temp_dir().join(format!(
            "neelima-settings-nav-delay-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();

        // 0 is the explicit "never automatically hide" choice.
        let never = Settings {
            nav_autohide_delay_ms: 0,
            ..Default::default()
        };
        assert!(store.set(never).is_ok());
        assert_eq!(store.get().nav_autohide_delay_ms, 0);

        let ok = Settings {
            nav_autohide_delay_ms: 10_000,
            ..Default::default()
        };
        assert!(store.set(ok).is_ok());

        let too_short = Settings {
            nav_autohide_delay_ms: MIN_NAV_AUTOHIDE_DELAY_MS - 1,
            ..Default::default()
        };
        assert!(store.set(too_short).is_err());
        // A rejected save must not publish the bad value in memory.
        assert_eq!(store.get().nav_autohide_delay_ms, 10_000);

        let too_long = Settings {
            nav_autohide_delay_ms: MAX_NAV_AUTOHIDE_DELAY_MS + 1,
            ..Default::default()
        };
        assert!(store.set(too_long).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn aurora_defaults_to_enabled_and_survives_older_profiles() {
        // The aurora ships on for every theme; a settings.json written before
        // the field existed must load with it on, not silently disabled.
        assert!(Settings::default().appearance.aurora_enabled);
        assert_eq!(Settings::default().appearance.aurora_speed, AuroraSpeed::Normal);
        assert_eq!(Settings::default().appearance.aurora_style, AuroraStyle::Waves);
        assert_eq!(
            Settings::default().appearance.aurora_brightness,
            AuroraBrightness::Normal
        );

        let dir = std::env::temp_dir().join(format!(
            "neelima-settings-aurora-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();

        // A legacy appearance block without the field loads as enabled.
        let legacy = r#"{ "appearance": { "palette": "cosmic", "combination": "tanzanite_luxe" } }"#;
        let path = dir.join("settings.json");
        std::fs::write(&path, legacy).unwrap();
        let loaded: Settings = serde_json::from_str(legacy).unwrap();
        assert!(loaded.appearance.aurora_enabled);
        assert_eq!(loaded.appearance.aurora_speed, AuroraSpeed::Normal);
        let _ = std::fs::remove_file(&path);

        // An explicit off round-trips and persists.
        let store = SettingsStore::load(&dir).unwrap();
        let mut next = store.get();
        next.appearance.aurora_enabled = false;
        assert!(store.set(next).is_ok());
        assert!(!store.get().appearance.aurora_enabled);
        let persisted = std::fs::read_to_string(path).unwrap();
        assert!(persisted.contains("\"aurora_enabled\": false"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn aurora_speed_survives_profiles_and_unknown_values_fall_back() {
        // A settings.json written before the speed field existed loads as
        // normal, and an unrecognised hand-edited value also falls back to
        // normal instead of making the file look corrupt.
        let legacy = r#"{ "appearance": { "palette": "cosmic", "combination": "tanzanite_luxe" } }"#;
        let loaded: Settings = serde_json::from_str(legacy).unwrap();
        assert_eq!(loaded.appearance.aurora_speed, AuroraSpeed::Normal);

        let unknown = r#"{ "appearance": { "palette": "cosmic", "combination": "tanzanite_luxe", "aurora_speed": "turbo" } }"#;
        let loaded: Settings = serde_json::from_str(unknown).unwrap();
        assert_eq!(loaded.appearance.aurora_speed, AuroraSpeed::Normal);

        // Each offered speed round-trips and persists.
        let dir = std::env::temp_dir().join(format!(
            "neelima-settings-aurora-speed-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        let store = SettingsStore::load(&dir).unwrap();
        for (speed, json) in [
            (AuroraSpeed::Calm, "\"aurora_speed\": \"calm\""),
            (AuroraSpeed::Normal, "\"aurora_speed\": \"normal\""),
            (AuroraSpeed::Lively, "\"aurora_speed\": \"lively\""),
        ] {
            let mut next = store.get();
            next.appearance.aurora_speed = speed;
            assert!(store.set(next).is_ok());
            assert_eq!(store.get().appearance.aurora_speed, speed);
            let persisted = std::fs::read_to_string(&path).unwrap();
            assert!(persisted.contains(json));
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn study_interface_defaults_to_classic_and_validates_choices() {
        assert_eq!(Settings::default().appearance.study_interface, None);
        let mut settings = Settings::default();
        settings.appearance.study_interface = Some("new".into());
        assert!(validate_settings(&settings).is_ok());
        settings.appearance.study_interface = Some("compact".into());
        assert!(validate_settings(&settings).is_err());
        let file = r#"{ "appearance": { "palette": "cosmic", "combination": "tanzanite_luxe", "study_interface": "new" } }"#;
        let loaded: Settings = serde_json::from_str(file).unwrap();
        assert_eq!(loaded.appearance.study_interface.as_deref(), Some("new"));
    }

    #[test]
    fn aurora_style_and_brightness_survive_profiles_and_unknown_values_fall_back() {
        // A settings.json written before the fields existed loads as waves at
        // normal brightness, and unrecognised hand-edited values also fall
        // back to those defaults instead of making the file look corrupt.
        let legacy = r#"{ "appearance": { "palette": "cosmic", "combination": "tanzanite_luxe" } }"#;
        let loaded: Settings = serde_json::from_str(legacy).unwrap();
        assert_eq!(loaded.appearance.aurora_style, AuroraStyle::Waves);
        assert_eq!(loaded.appearance.aurora_brightness, AuroraBrightness::Normal);

        let unknown = r#"{ "appearance": { "palette": "cosmic", "combination": "tanzanite_luxe", "aurora_style": "swirl", "aurora_brightness": "blinding" } }"#;
        let loaded: Settings = serde_json::from_str(unknown).unwrap();
        assert_eq!(loaded.appearance.aurora_style, AuroraStyle::Waves);
        assert_eq!(loaded.appearance.aurora_brightness, AuroraBrightness::Normal);

        // Each offered style and brightness round-trips and persists.
        let dir = std::env::temp_dir().join(format!(
            "neelima-settings-aurora-style-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        let store = SettingsStore::load(&dir).unwrap();
        for (style, brightness, style_json, brightness_json) in [
            (AuroraStyle::Waves, AuroraBrightness::Dim, "\"aurora_style\": \"waves\"", "\"aurora_brightness\": \"dim\""),
            (AuroraStyle::Bloom, AuroraBrightness::Normal, "\"aurora_style\": \"bloom\"", "\"aurora_brightness\": \"normal\""),
            (AuroraStyle::Waves, AuroraBrightness::Bright, "\"aurora_style\": \"waves\"", "\"aurora_brightness\": \"bright\""),
        ] {
            let mut next = store.get();
            next.appearance.aurora_style = style;
            next.appearance.aurora_brightness = brightness;
            assert!(store.set(next).is_ok());
            assert_eq!(store.get().appearance.aurora_style, style);
            assert_eq!(store.get().appearance.aurora_brightness, brightness);
            let persisted = std::fs::read_to_string(&path).unwrap();
            assert!(persisted.contains(style_json));
            assert!(persisted.contains(brightness_json));
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn optimizations_fields_load_and_validate() {
        // An older settings.json without the Optimizations fields loads as the
        // shipped defaults (full motion, 6000-character preview, no reduction).
        let legacy = r#"{ "permission_mode": "ask_all" }"#;
        let loaded: Settings = serde_json::from_str(legacy).unwrap();
        assert_eq!(loaded.motion_level, DEFAULT_MOTION_LEVEL);
        assert_eq!(loaded.stream_preview_chars, DEFAULT_STREAM_PREVIEW_CHARS);
        assert!(!loaded.reduce_transparency);

        // The documented levels and a custom preview length validate and persist.
        let dir = std::env::temp_dir().join(format!(
            "neelima-settings-optimizations-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();
        for level in MOTION_LEVELS {
            let mut next = store.get();
            next.motion_level = level.to_string();
            assert!(store.set(next).is_ok(), "level {level} must validate");
        }
        let mut next = store.get();
        next.stream_preview_chars = 12_000;
        assert!(store.set(next).is_ok());
        assert_eq!(store.get().stream_preview_chars, 12_000);
        let mut next = store.get();
        next.reduce_transparency = true;
        assert!(store.set(next).is_ok());
        assert!(store.get().reduce_transparency);

        // A hand-edited file cannot smuggle in an unknown motion level or an
        // out-of-bounds preview length.
        let mut next = store.get();
        next.motion_level = "bouncy".into();
        assert!(store.set(next).is_err());
        let mut next = store.get();
        next.stream_preview_chars = 0;
        assert!(store.set(next).is_err());
        let mut next = store.get();
        next.stream_preview_chars = MAX_STREAM_PREVIEW_CHARS + 1;
        assert!(store.set(next).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn language_defaults_to_english_for_old_settings_files() {
        let old_settings = serde_json::json!({ "permission_mode": "ask_all" });
        let settings: Settings = serde_json::from_value(old_settings).unwrap();
        assert_eq!(settings.language, DEFAULT_LANGUAGE);
        let ai = settings.ai_language;
        // Match My Message mirrors what models already do when they echo the
        // user's language — the least disruptive default for existing users.
        assert_eq!(ai.response_mode, AiResponseMode::MatchMessage);
        assert_eq!(ai.preferred_response_language, DEFAULT_LANGUAGE);
        assert!(!ai.translate_incoming_prompts);
        assert!(!ai.translate_outgoing_responses);
        assert!(ai.preserve_original_response);
        assert_eq!(ai.translation_display, TranslationDisplay::Original);
    }

    #[test]
    fn language_and_ai_language_settings_round_trip() {
        let settings = serde_json::json!({
            "language": "hi-IN",
            "ai_language": {
                "response_mode": "preferred",
                "preferred_response_language": "ja-JP",
                "translate_incoming_prompts": true,
                "translate_outgoing_responses": true,
                "preserve_original_response": false,
                "translation_display": "both"
            }
        });
        let parsed: Settings = serde_json::from_value(settings).unwrap();
        assert_eq!(parsed.language, "hi-IN");
        assert_eq!(parsed.ai_language.response_mode, AiResponseMode::Preferred);
        assert_eq!(parsed.ai_language.preferred_response_language, "ja-JP");
        assert!(parsed.ai_language.translate_incoming_prompts);
        assert!(parsed.ai_language.translate_outgoing_responses);
        assert!(!parsed.ai_language.preserve_original_response);
        assert_eq!(parsed.ai_language.translation_display, TranslationDisplay::Both);
    }

    #[test]
    fn unknown_ai_language_values_fall_back_instead_of_failing_the_file() {
        let settings = serde_json::json!({
            "ai_language": {
                "response_mode": "auto_dubbed_hyperspace",
                "translation_display": "karaoke"
            }
        });
        let parsed: Settings = serde_json::from_value(settings).unwrap();
        assert_eq!(parsed.ai_language.response_mode, AiResponseMode::MatchMessage);
        assert_eq!(parsed.ai_language.translation_display, TranslationDisplay::Original);
        assert_eq!(parsed.ai_language.preferred_response_language, DEFAULT_LANGUAGE);
    }

    #[test]
    fn locale_tag_validation_accepts_real_tags_and_rejects_junk() {
        for tag in ["en-US", "hi-IN", "zh-CN", "pt-BR", "de", "es-419", "sr-Latn-RS"] {
            assert!(is_valid_locale_tag(tag), "{tag} must be accepted");
        }
        for tag in ["", "e", "en_US", "has space", "en-", "-US", "en--US", "123", "&!?", "en-US-_THIS_IS_FAR_TOO_LONG_FOR_ANY_TAG"] {
            assert!(!is_valid_locale_tag(tag), "{tag} must be rejected");
        }
    }

    #[test]
    fn settings_set_refuses_malformed_language_tags() {
        let dir = std::env::temp_dir().join(format!("neelima-language-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();
        let mut next = store.get();
        next.language = "not a locale!".into();
        assert!(store.set(next.clone()).is_err());
        next.language = DEFAULT_LANGUAGE.into();
        next.ai_language.preferred_response_language = "".into();
        assert!(store.set(next).is_err());
        let mut next = store.get();
        next.language = "hi-IN".into();
        next.ai_language.response_mode = AiResponseMode::Preferred;
        next.ai_language.preferred_response_language = "ja-JP".into();
        assert!(store.set(next).is_ok(), "valid tags must save");
        assert_eq!(store.get().language, "hi-IN");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn browser_ai_policy_ack_round_trips_through_save_and_reload() {
        let dir = std::env::temp_dir().join(format!(
            "neelima-browser-ai-ack-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let store = SettingsStore::load(&dir).unwrap();
        let mut next = store.get();
        next.browser_ai.policy_ack.insert(
            "pem2961x9".into(),
            BrowserAiPolicyAck {
                version: crate::webprov::BROWSER_AI_POLICY_VERSION.into(),
                at: 1_767_225_600_000,
            },
        );
        assert!(store.set(next).is_ok(), "a profile-keyed acknowledgement must save");
        drop(store);
        let reloaded = SettingsStore::load(&dir).unwrap();
        let ack = reloaded.get().browser_ai.policy_ack.get("pem2961x9").cloned();
        assert_eq!(
            ack.map(|a| (a.version, a.at)),
            Some((crate::webprov::BROWSER_AI_POLICY_VERSION.to_string(), 1_767_225_600_000))
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
