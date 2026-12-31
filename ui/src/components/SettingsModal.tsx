// Settings: connect providers (web accounts, official API keys, Ollama,
// LM Studio), permission mode, hotkey, shell, limits. Non-secret settings are
// plain JSON; API keys live in the separate DPAPI-sealed credential store.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import type { AppearanceSettings, AuroraBrightness, AuroraSpeed, AuroraStyle, ColorPalette, CustomCombination, GlowIntensity, Settings } from "../types";
import { BrowserAiSection } from "./aiq/BrowserAiSection";
import type { BrowserAiSettings } from "../aiq/browserAi";
import { Icon } from "./Icon";
import { SegmentedControl } from "./ui/SegmentedControl";
import { DataControlsPane } from "./DataControlsPane";
import { ReleaseHistory } from "./ReleaseHistory";
import { LanguagesPane } from "./LanguagesPane";
import { isRtl, t } from "../i18n";
import { useLocale } from "../i18n/react";
import { DEFAULT_CUSTOM_THEME, parseCustomTheme, setThemeColor, themeColorHex } from "../theme";
import type { ThemeToken } from "../theme";
import { DARK_THEME_PRESETS, LIGHT_THEME_PRESETS, THEME_PRESETS, activePreset, presetThemeJson, swatchColors } from "../themePresets";
import {
  AURORA_BRIGHTNESSES,
  AURORA_SPEEDS,
  AURORA_STYLES,
  CUSTOM_COMBINATION_ID,
  DEFAULT_APPEARANCE,
  REFRESHED_COLORS,
  REFRESHED_COMBINATIONS,
  REFRESHED_THEME_TOKENS,
  REFRESHED_VERDE_TOKENS,
  colorName,
  deriveRefreshedTheme,
  isValidCustomCombination,
  normalizeAppearance,
  refreshedColorHex,
  resolvedCombination,
  deriveWallpaperTheme,
  WALLPAPER_THEME_TOKENS,
} from "../refreshedPalette";
import {
  withAurora,
  withAuroraBrightness,
  withAuroraSpeed,
  withAuroraStyle,
  withCombination,
  withCosmicPreset,
  withCustomCombination,
  withGlow,
  withPalette,
  withStudyInterface,
  withThemeMode,
} from "../appearance";
import { SkillsPanel } from "./SkillsPanel";
import { ApiProvidersPane } from "./ApiProvidersPane";
import type { LegalPageId } from "../legal/legal";
import { ConfirmDialog, SelectionIndicator } from "./ui";
import { trapTab } from "../focusTrap";
import { normalizeThemeStyle } from "../themeStyle";
import { normalizeMotionLevel, STREAM_PREVIEW_DEFAULT_CHARS, STREAM_PREVIEW_MAX_CHARS, STREAM_PREVIEW_MIN_CHARS } from "../optimizations";
import { openMotionLab } from "../motion/labUnlock";
import {
  DEVELOPER_VISIBILITY_EVENT,
  developerEnabled,
  developerHidden,
  disableDeveloper,
  enableDeveloper,
  openDeveloper,
  setDeveloperHidden,
} from "../developer/open";
import { usesAutoHideNavigation } from "../platform";
import { NAV_HIDE_DELAY_OPTIONS, navHideDelayMs } from "../navAutoHide";
import type { SoundEventId, SoundEffectsSettings } from "../types";
import { SOUND_EVENTS, SOUND_TONES, clearSoundCache, normalizeSoundEffects, playSoundEvent } from "../soundEffects";
import { AuroraFlower } from "./AuroraFlower";

// SEC-002: automatic project context is opt-in. A missing setting must never
// read as enabled in the UI either, even before the backend snapshot arrives.
const DEFAULT_CONTEXT = { enabled: false, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 };

export function SettingsModal({ wallpaperColor, mode = "coding" }: { wallpaperColor?: string | null; mode?: "coding" | "study" } = {}) {
  const s = useStore();
  const [draft, setDraft] = useState<Settings | null>(s.settings);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newAdapter, setNewAdapter] = useState("");
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState("appearance");
  const [appearanceSubTab, setAppearanceSubTab] = useState<"main" | "aurora">("main");
  // Providers merges the former "Local models" tab; About merges "Shortcuts".
  const [providerSubTab, setProviderSubTab] = useState<"browser" | "api" | "local">("browser");
  const [aboutTab, setAboutTab] = useState<"overview" | "changelog" | "shortcuts" | "languages">("overview");
  // Safety merges the former "Data controls" tab; it gets the same sub-tab
  // treatment as Providers (Local models) and About (Keyboard shortcuts) so
  // every merged section reads as a real subsection, not appended content.
  const [safetySubTab, setSafetySubTab] = useState<"safety" | "data">("safety");
  // Localization Phase 1: the About surface carries the migrated strings and
  // honours the active locale's text direction. The hook re-renders the
  // dialog when the application language switches.
  useLocale();
  const aboutRtl = isRtl() ? "rtl" : "ltr";
  const aboutHeadEyebrow = t("about.eyebrow");
  const aboutHeadTitle = t("about.title");
  const aboutHeadSubtitle = t("about.subtitle");
  const [legalPage, setLegalPage] = useState<LegalPageId>("terms");
  const [devEnabled, setDevEnabled] = useState(() => developerEnabled());
  const [devHidden, setDevHidden] = useState(() => developerHidden());
  const pendingSettingsTab = useRef<{ tab?: string; legalPage?: LegalPageId; subTab?: string } | null>(null);
  // Settings stays mounted while closed, so re-read the developer flags each
  // time the dialog opens instead of trusting the boot-time snapshot.
  useEffect(() => {
    if (s.settingsOpen) {
      setDevEnabled(developerEnabled());
      setDevHidden(developerHidden());
    }
  }, [s.settingsOpen]);
  // The shortcut can reveal a hidden entry while this dialog is open.
  useEffect(() => {
    const onVisibility = () => setDevHidden(developerHidden());
    window.addEventListener(DEVELOPER_VISIBILITY_EVENT, onVisibility);
    return () => window.removeEventListener(DEVELOPER_VISIBILITY_EVENT, onVisibility);
  }, []);
  // Debug Mode and other entry points can open a specific Settings section
  // (keyboard shortcuts, Open Source, Developer) through this event. Merged
  // tabs accept a subTab: About → shortcuts, Providers → local, Safety → data.
  useEffect(() => {
    const onOpenTab = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: string; legalPage?: LegalPageId; subTab?: string }>).detail;
      if (!detail?.tab) return;
      pendingSettingsTab.current = detail;
      setState({ settingsOpen: true });
    };
    window.addEventListener("neelima:settings-open-tab", onOpenTab);
    return () => window.removeEventListener("neelima:settings-open-tab", onOpenTab);
  }, []);
  // The licence inventory is a few hundred kilobytes of generated data. Load
  // it only when the Legal tab is opened so the app shell stays small.
  const [legalPane, setLegalPane] = useState<null | typeof import("./LegalPane").LegalSettings>(null);
  useEffect(() => {
    if (activeTab !== "legal" || legalPane) return;
    let cancelled = false;
    void import("./LegalPane").then((mod) => {
      if (!cancelled) setLegalPane(() => mod.LegalSettings);
    });
    return () => { cancelled = true; };
  }, [activeTab, legalPane]);
  const [localModels, setLocalModels] = useState<{ ollama: string[]; lmstudio: string[] }>({ ollama: [], lmstudio: [] });
  const [localStatus, setLocalStatus] = useState<{ ollama: string; lmstudio: string }>({ ollama: "", lmstudio: "" });
  const [appInfo, setAppInfo] = useState<{ version?: string; tauri?: string; os?: string } | null>(null);
  // Update check (About panel): idle until the user asks. The result lives
  // only in this dialog's memory — it is never stored or auto-refreshed.
  const [updateState, setUpdateState] = useState<
    | { kind: "idle" }
    | { kind: "checking" }
    | { kind: "error"; message: string }
    | { kind: "current"; tag: string }
    | { kind: "available"; tag: string; name: string | null; published: string | null; url: string; notes: string | null; installer: string | null; size: number | null }
  >({ kind: "idle" });
  const [soundFiles, setSoundFiles] = useState<{ file: string; name: string; bytes: number }[]>([]);
  const [soundDir, setSoundDir] = useState("");
  const [soundError, setSoundError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string; danger?: boolean; confirmLabel?: string } | null>(null);
  const ask = (title: string, message: string, danger?: boolean, confirmLabel?: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message, danger, confirmLabel }));
  // Escape must close the confirmation first, not stack a second one behind it.
  const confirmOpen = useRef(false);
  // The Settings navigation owns a sliding selection rectangle (the same
  // measured highlight the main rail uses): choosing a category slides the
  // bordered box down or up instead of blinking between rows.
  const settingsNavRef = useRef<HTMLElement | null>(null);
  confirmOpen.current = !!confirm;
  const restoreFocus = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Sync the draft only when a NEW settings object arrives (a save). Re-applying
  // the same object on mount used to clobber a change made right after opening.
  const syncedSettings = useRef(s.settings);
  useEffect(() => {
    if (syncedSettings.current === s.settings) return;
    syncedSettings.current = s.settings;
    setDraft(s.settings);
  }, [s.settings]);
  // About reads the running build rather than a hard-coded sample version.
  useEffect(() => {
    if (!s.settingsOpen) return;
    let alive = true;
    void (async () => {
      try {
        const info = await cmd.appInfo?.();
        if (alive && info) setAppInfo(info);
      } catch { /* version is informational; keep the bundled fallback */ }
    })();
    return () => { alive = false; };
  }, [s.settingsOpen]);
  // The sound folder is user-owned: rescan it every time the tab opens so a
  // file dropped while the app runs appears without a restart.
  useEffect(() => {
    if (!s.settingsOpen || activeTab !== "sounds") return;
    void refreshSoundFiles();
  }, [s.settingsOpen, activeTab]);
  const dirty = !!draft && !!s.settings && JSON.stringify(draft) !== JSON.stringify(s.settings);
  // Theme selection is frozen to the Original UI. Experimental styles stay in
  // the codebase but no Settings surface can apply them.
  const restoreSavedThemeStyle = () => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.style = normalizeThemeStyle(s.settings?.theme_style);
      document.documentElement.dataset.glassMaterial = "standard";
    }
  };
  const close = async () => {
    if (dirty && !(await ask("Discard your unsaved Settings changes?", "Your edits to these Settings will be lost. Saved settings stay as they are."))) return;
    setDraft(s.settings);
    restoreSavedThemeStyle();
    setState({ settingsOpen: false });
  };
  // A-6: the dialog always reopens on Appearance, whichever tab was last used.
  // Focus moves into the dialog on open and returns to the trigger on close.
  // Kept separate from the key handler so typing in a field cannot re-run focus.
  // Layout effect on purpose: a passive effect could run after an early click
  // and would then reset the tab the user just chose.
  useLayoutEffect(() => {
    if (!s.settingsOpen) return;
    const pending = pendingSettingsTab.current;
    pendingSettingsTab.current = null;
    const requested = pending?.tab ?? "";
    const hiddenForMode = mode === "study" && (requested === "context" || requested === "skills" || requested === "developer");
    // "models", "data", "shortcuts" and "translation" no longer exist as rail
    // tabs: local models live in Providers, data controls in Safety,
    // shortcuts and the translation engine + tool live in About -> Languages.
    const allowed = ["appearance", "sounds", "providers", "context", "skills", "safety", "developer", "legal", "about"].includes(requested)
      && !hiddenForMode
      && !(requested === "developer" && devHidden);
    const tab = allowed ? requested : "appearance";
    if (pending?.legalPage) setLegalPage(pending.legalPage);
    // The former Translation rail tab moved into About -> Languages; honor
    // old deep links by landing there instead of silently dropping them.
    if (requested === "translation" && pending) {
      pending.subTab = "languages";
    }
    // Deep links into a merged tab may target the sub-tab directly.
    if (tab === "providers" && pending?.subTab) setProviderSubTab(pending.subTab as "browser" | "api" | "local");
    if (tab === "about" && pending?.subTab) setAboutTab(pending.subTab as "overview" | "changelog" | "shortcuts" | "languages");
    if (tab === "safety" && pending?.subTab) setSafetySubTab(pending.subTab as "safety" | "data");
    setActiveTab(tab);
    restoreFocus.current = document.activeElement as HTMLElement | null;
    document.getElementById(`settings-tab-${tab}`)?.focus();
    return () => {
      const target = restoreFocus.current;
      restoreFocus.current = null;
      queueMicrotask(() => target?.focus?.());
    };
  }, [s.settingsOpen]);
  useEffect(() => {
    if (typeof document !== "undefined" && draft) document.documentElement.dataset.glassMaterial = draft.glass_material || "standard";
  }, [draft?.glass_material, s.settingsOpen]);
  useEffect(() => {
    if (typeof document === "undefined" || !draft) return;
    const root = document.documentElement;
    for (const token of new Set([...REFRESHED_THEME_TOKENS, ...REFRESHED_VERDE_TOKENS, ...WALLPAPER_THEME_TOKENS])) root.style.removeProperty(token);
    const saved = s.settings || draft;
    const savedAppearance = normalizeAppearance(saved.appearance);
    const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? true;
    const mode = saved.theme === "light" ? "light" : saved.theme === "system" ? (prefersDark ? "dark" : "light") : "dark";
    if (savedAppearance.palette === "refreshed") {
      for (const [token, color] of Object.entries(deriveRefreshedTheme(resolvedCombination(savedAppearance), mode))) root.style.setProperty(token, color);
    } else if (saved.theme === "custom") {
      const custom = parseCustomTheme(saved.custom_theme || DEFAULT_CUSTOM_THEME);
      if (!custom.error) for (const [token, color] of Object.entries(custom.colors)) root.style.setProperty(token, color);
    }
    const seed = normalizeAppearance(draft.appearance).wallpaper_color || wallpaperColor;
    if ((root.dataset.style === "material_ui" || root.dataset.style === "expressive_you") && seed) {
      for (const [token, color] of Object.entries(deriveWallpaperTheme(seed, mode))) root.style.setProperty(token, color);
    }
  }, [draft?.appearance, draft?.theme, s.settingsOpen, wallpaperColor, s.settings?.theme, s.settings?.theme_style, s.settings?.appearance, s.settings?.custom_theme]);
  useLayoutEffect(() => {
    if (!s.settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || confirmOpen.current) return;
      event.preventDefault();
      void close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [s.settingsOpen, dirty, s.settings]);
  if (!s.settingsOpen || !draft) return null;

  const save = (next: Settings) => setDraft(next);
  // The auto-hide delay applies to the live rail immediately, so it is saved
  // on change rather than waiting for the dialog's Save button. Only this field
  // is written: other unsaved edits in the dialog stay in the draft.
  const applyNavDelay = async (value: number) => {
    const ms = navHideDelayMs(value);
    setDraft((current) => current ? { ...current, nav_autohide_delay_ms: ms } : current);
    if (!s.settings) return;
    try {
      const saved = await cmd.settingsSet({ ...s.settings, nav_autohide_delay_ms: ms });
      // The draft already carries this value, so the sync effect must not treat
      // this save as a reason to discard the dialog's other unsaved edits.
      syncedSettings.current = saved;
      setState({ settings: saved });
      toast("success", ms === 0 ? "Navigation will stay visible." : `Navigation hides after ${ms / 1000} s.`);
    } catch (error) {
      toast("error", `The navigation delay was not saved: ${String(error)}`);
    }
  };
  // Browser AI permissions and policy acknowledgements take effect at once:
  // the backend gate re-reads them before every send, so a change that waited
  // for the Save button would still refuse the next browser chat.
  const applyBrowserAi = async (browserAi: BrowserAiSettings) => {
    const ackChanged =
      JSON.stringify(browserAi.policy_ack ?? {}) !== JSON.stringify(draft.browser_ai?.policy_ack ?? {});
    setDraft((current) => (current ? { ...current, browser_ai: browserAi } : current));
    if (!s.settings) return;
    try {
      const saved = await cmd.settingsSet({ ...s.settings, browser_ai: browserAi });
      syncedSettings.current = saved;
      setState({ settings: saved });
      if (ackChanged) toast("success", "Provider policy acknowledged. Browser sends are allowed when the permissions are on.");
    } catch (error) {
      toast("error", `Browser AI settings were not saved: ${String(error)}`);
    }
  };
  // Function declaration (hoisted) so the tab effect above can call it.
  async function refreshSoundFiles(announce = false) {
    try {
      const result = await cmd.soundEffectsList();
      setSoundDir(result.dir);
      setSoundFiles(result.files);
      setSoundError(null);
      clearSoundCache();
      if (announce) {
        toast("info", result.files.length === 1 ? "1 sound file found." : `${result.files.length} sound files found.`);
      }
    } catch (error) {
      setSoundError(`The sound folder could not be read: ${String(error)}`);
    }
  }
  const appearance: AppearanceSettings = normalizeAppearance(draft.appearance);
  const sounds = normalizeSoundEffects(draft.sound_effects);
  const updateSoundEffects = (patch: Partial<SoundEffectsSettings>) =>
    save({ ...draft, sound_effects: normalizeSoundEffects({ ...sounds, ...patch }) });
  const updateSoundEvent = (event: SoundEventId, choice: string) =>
    updateSoundEffects({ events: { ...sounds.events, [event]: choice } });
  const previewSound = (event: SoundEventId) => {
    void playSoundEvent(event, sounds.events[event] ?? "off", sounds.volume);
  };
  const openSoundFolder = async () => {
    try { await cmd.soundEffectsOpenFolder(); }
    catch (error) { toast("error", `Could not open the sound folder: ${String(error)}`); }
  };
  // About: check the GitHub releases for a newer published version. User
  // triggered only; the app never phones home on its own.
  const runUpdateCheck = async () => {
    setUpdateState({ kind: "checking" });
    try {
      const result = await cmd.updateCheck();
      if (result.newer && result.latest_tag) {
        setUpdateState({
          kind: "available",
          tag: result.latest_tag,
          name: result.release_name,
          published: result.published_at,
          url: result.release_url || "https://github.com/abhinavdatta/Neelima/releases",
          notes: result.notes_excerpt,
          installer: result.installer_asset,
          size: result.installer_size,
        });
      } else {
        setUpdateState({ kind: "current", tag: result.latest_tag || `v${result.current}` });
      }
    } catch (error) {
      setUpdateState({ kind: "error", message: String(error) });
    }
  };
  const openReleasePage = async (url: string) => {
    try { await cmd.openGitHub(url); }
    catch (error) { toast("error", `Could not open the release page: ${String(error)}`); }
  };
  // A preset is stored as a custom palette, so the picker has to compare the
  // palette itself rather than the theme name.
  const chosenPreset = draft.theme === "custom" ? activePreset(draft.custom_theme) : null;
  const chooseTheme = (theme: Settings["theme"]) =>
    save(withThemeMode({ ...draft, custom_theme: draft.custom_theme || DEFAULT_CUSTOM_THEME }, theme));
  const choosePreset = (id: string) => {
    const preset = THEME_PRESETS.find((item) => item.id === id);
    if (preset) save(withCosmicPreset(draft, presetThemeJson(preset)));
  };
  // Dark and light presets are separate rows so the picker reads as two
  // intentional families instead of one long mixed strip of circles.
  const presetSwatches = (presets: typeof THEME_PRESETS, label: string) => (
    <div class="theme-preset-group">
      <span class="theme-preset-group-label">{label}</span>
      <div class="theme-swatches" role="group" aria-label={`${label} colour theme presets`}>
        {presets.map((preset) => {
          const tone = swatchColors(preset.colors);
          const selected = chosenPreset?.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              class={`theme-swatch theme-preset-${preset.id} ${selected ? "selected" : ""}`}
              style={{ "--sw-face": tone.face, "--sw-base": tone.base } as any}
              title={preset.name}
              aria-label={preset.name}
              aria-pressed={selected}
              onClick={() => choosePreset(preset.id)}
            />
          );
        })}
      </div>
    </div>
  );
  const choosePalette = (palette: ColorPalette) => save(withPalette(draft, palette));
  const chooseCombination = (combination: string) => save(withCombination(draft, combination));
  const chooseGlow = (glow: GlowIntensity) => save(withGlow(draft, glow));
  const chooseAurora = (aurora_enabled: boolean) => save(withAurora(draft, aurora_enabled));
  const chooseAuroraSpeed = (aurora_speed: AuroraSpeed) => save(withAuroraSpeed(draft, aurora_speed));
  const chooseAuroraStyle = (aurora_style: AuroraStyle) => save(withAuroraStyle(draft, aurora_style));
  const chooseAuroraBrightness = (aurora_brightness: AuroraBrightness) => save(withAuroraBrightness(draft, aurora_brightness));
  const sampleWallpaper = async (file?: File) => {
    if (!file || !draft) return;
    try {
      const image = new Image();
      const source = URL.createObjectURL(file);
      try {
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error("This image could not be opened."));
          image.src = source;
        });
        const canvas = document.createElement("canvas");
        canvas.width = 24; canvas.height = 24;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Wallpaper colors are unavailable in this window.");
        context.drawImage(image, 0, 0, 24, 24);
        const pixels = context.getImageData(0, 0, 24, 24).data;
        let red = 0, green = 0, blue = 0, count = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] < 96) continue;
          red += pixels[i]; green += pixels[i + 1]; blue += pixels[i + 2]; count++;
        }
        if (!count) throw new Error("No visible colors were found in that image.");
        const hex = `#${[red, green, blue].map((channel) => Math.round(channel / count).toString(16).padStart(2, "0")).join("")}`;
        save({ ...draft, appearance: { ...appearance, wallpaper_color: hex } });
        toast("success", t("appearance.wallpaperColors"));
      } finally { URL.revokeObjectURL(source); }
    } catch (error) { toast("error", `Could not sample wallpaper colors: ${String(error)}`); }
  };
  const updateCustomCombination = (patch: Partial<CustomCombination>) => {
    const next = { ...appearance.custom, ...patch };
    if (!isValidCustomCombination(next)) {
      toast("warn", t("appearance.customColorsHint"));
      return;
    }
    save(withCustomCombination(draft, patch));
  };
  const selectedCombination = resolvedCombination(appearance);
  // Mode cards must preview the palette that is actually selected. Before this
  // they painted fixed Cosmic surfaces, so a Refreshed app showed emerald
  // cards in its own Appearance page.
  const modePreview = (mode: Settings["theme"]) => {
    if (appearance.palette === "refreshed") {
      const light = deriveRefreshedTheme(selectedCombination, "light");
      const dark = deriveRefreshedTheme(selectedCombination, "dark");
      if (mode === "system") {
        const split = (token: "--v-canvas" | "--v-rail" | "--v-surface" | "--v-accent") =>
          `linear-gradient(90deg, ${light[token]} 0 50%, ${dark[token]} 50%)`;
        return {
          frame: light["--v-line-2"],
          bg: split("--v-canvas"),
          rail: split("--v-rail"),
          surface: split("--v-surface"),
          accent: split("--v-accent"),
        };
      }
      const tokens = mode === "light" ? light : dark;
      return {
        frame: tokens["--v-line-2"],
        bg: tokens["--v-canvas"],
        rail: tokens["--v-rail"],
        surface: tokens["--v-surface"],
        accent: tokens["--v-accent"],
      };
    }
    if (mode === "custom") {
      const parsed = parseCustomTheme(draft.custom_theme || DEFAULT_CUSTOM_THEME);
      if (!parsed.error) {
        return {
          frame: parsed.colors["--theme-border"] ?? "#3a4a43",
          bg: parsed.colors["--theme-bg"] ?? "#202d28",
          rail: parsed.colors["--theme-hover"] ?? "#293631",
          surface: parsed.colors["--theme-surface"] ?? "#33433c",
          accent: parsed.colors["--theme-accent"] ?? "#14a866",
        };
      }
    }
    return null;
  };
  const commit = async () => {
    if (saving || !dirty) return;
    if (draft.theme === "custom") {
      const parsed = parseCustomTheme(draft.custom_theme || DEFAULT_CUSTOM_THEME);
      if (parsed.error) { toast("error", parsed.error); return; }
    }
    setSaving(true);
    try {
      const saved = await cmd.settingsSet(draft);
      setState({ settings: saved });
      setDraft(saved);
      const providers = await cmd.providersList();
      setState({ providers });
      toast("success", t("settings.saved"));
    } catch (e) { toast("error", `Settings were not saved: ${String(e)}`); }
    finally { setSaving(false); }
  };

  const addWebProvider = async (presetArg?: { id: string; name: string; url: string } | Event) => {
    // Buttons without arguments pass a click event; treat anything without an
    // `id` field as "use the manual form values".
    const preset = presetArg && typeof presetArg === "object" && "id" in presetArg
      ? (presetArg as { id: string; name: string; url: string })
      : undefined;
    let name = preset?.name ?? "";
    let url = preset?.url ?? "";
    let adapter = preset?.id ?? "";
    if (!preset) {
      name = newName.trim();
      url = newUrl.trim();
      adapter = newAdapter;
      if (!name || !url || !adapter) { toast("warn", t("providers.nameUrlAdapterRequired")); return; }
    }
    if (preset) {
      // A preset must match its bundled adapter; these ship built-in.
      const ok = s.adapters.some((a: any) => a.id === adapter);
      if (!ok) { toast("error", `Adapter "${adapter}" not found — is the adapters dir set up?`); return; }
    }
    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch { toast("error", t("providers.validHttps")); return; }
    const selectedAdapter = s.adapters.find((a: any) => a.id === adapter);
    const allowedHost = String(selectedAdapter?.allowed_domain || "").toLowerCase().replace(/^\.+/, "");
    const host = parsedUrl.hostname.toLowerCase();
    if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password || (parsedUrl.port && parsedUrl.port !== "443") || !allowedHost || !(host === allowedHost || host.endsWith(`.${allowedHost}`))) {
      toast("error", `Use HTTPS on the selected adapter's allowed domain (${allowedHost || "no allowed domain configured"}).`); return;
    }
    const id = `p${Math.random().toString(36).slice(2, 10)}`;
    await save({
      ...draft,
      providers: { ...draft.providers, web: [...draft.providers.web, { id, adapter_id: adapter, name, url }] },
    });
    setAdding(false); setNewName(""); setNewUrl("");
    toast("info", `${name} added to the draft. Save Settings to apply it.`);
  };

  const testLocal = async (kind: "ollama" | "lmstudio") => {
    const defaultUrl = kind === "ollama" ? "http://localhost:11434" : "http://localhost:1234";
    const draftUrl = (draft.providers[kind]?.url || defaultUrl).trim();
    const savedUrl = (s.settings?.providers[kind]?.url || defaultUrl).trim();
    if (draftUrl !== savedUrl) {
      setLocalStatus((current) => ({ ...current, [kind]: "Save the URL before testing this connection." }));
      return;
    }
    try {
      const models = await cmd.modelsLocal(kind);
      setLocalModels((current) => ({ ...current, [kind]: models }));
      const message = models.length ? `Connection succeeded · ${models.length} model(s) found.` : "Connected, but no models were found.";
      setLocalStatus((current) => ({ ...current, [kind]: message }));
      toast("success", message);
    } catch (e) {
      const message = `Connection failed: ${String(e)}`;
      setLocalStatus((current) => ({ ...current, [kind]: message }));
      toast("error", message);
    }
  };

  // The Local models controls used to be a standalone Settings tab. They
  // now live in Providers → "Local models" (merged section); this single
  // copy of the JSX is referenced from the providers pane below.
  const localModelsGroups = (
    <>
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="grid" size={15} /></span>
              <div class="opt-card-copy"><h4>Ollama</h4><p>{t("providers.ollamaDefault")}</p></div>
            </div>
            <div class="field-row">
              <span>{t("providers.endpoint")}</span>
              <div class="field-controls">
                <input class="grow" aria-label={t("providers.ollamaUrl")} placeholder="http://localhost:11434" value={draft.providers.ollama?.url ?? ""}
                  onInput={(e: any) => setDraft({ ...draft, providers: { ...draft.providers, ollama: { ...draft.providers.ollama, url: e.currentTarget.value, model: draft.providers.ollama?.model ?? null } } })}
                  onBlur={() => void save(draft)} onKeyDown={(e: KeyboardEvent) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />
                <select aria-label={t("providers.ollamaModel")} value={draft.providers.ollama?.model ?? ""}
                  onChange={(e: any) => save({ ...draft, providers: { ...draft.providers, ollama: { ...draft.providers.ollama, url: draft.providers.ollama?.url ?? "http://localhost:11434", model: e.currentTarget.value || null } } })}>
                  <option value="">model…</option>
                  {localModels.ollama.map((m) => <option key={m}>{m}</option>)}
                </select>
                <button class="ghost" disabled={!!s.settings && (draft.providers.ollama?.url || "http://localhost:11434") !== (s.settings.providers.ollama?.url || "http://localhost:11434")} onClick={() => void testLocal("ollama")}>{t("common.test")}</button>
                {((draft.providers.ollama?.url || "http://localhost:11434") !== (s.settings?.providers.ollama?.url || "http://localhost:11434")) && (
                  <small class="local-status dim">{t("providers.saveUrlBeforeTest")}</small>
                )}
                {localStatus.ollama ? <small class="local-status">{localStatus.ollama}</small> : null}
              </div>
            </div>
            <div class="field-row">
              <span>{t("providers.contextWindow")}</span>
              <div class="field-controls">
                <input type="number" aria-label={t("providers.ollamaContext")} min={1} max={1048576} step={1}
                  value={draft.providers.ollama?.num_ctx ?? 8192}
                  onChange={(e: any) => save({
                    ...draft,
                    providers: {
                      ...draft.providers,
                      ollama: {
                        ...draft.providers.ollama,
                        url: draft.providers.ollama?.url ?? "http://localhost:11434",
                        model: draft.providers.ollama?.model ?? null,
                        num_ctx: Math.min(1048576, Math.max(1, Number(e.currentTarget.value) || 8192)),
                      },
                    },
                  })} />
                <span class="dim">tokens</span>
              </div>
            </div>
            <div class="field-row">
              <span>{t("providers.temperature")}</span>
              <div class="field-controls">
                <input type="number" aria-label={t("providers.ollamaTemperature")} min={0} max={2} step={0.1}
                  value={draft.providers.ollama?.temperature ?? 0.7}
                  onChange={(e: any) => save({
                    ...draft,
                    providers: {
                      ...draft.providers,
                      ollama: {
                        ...draft.providers.ollama,
                        url: draft.providers.ollama?.url ?? "http://localhost:11434",
                        model: draft.providers.ollama?.model ?? null,
                        temperature: Math.min(2, Math.max(0, Number(e.currentTarget.value) || 0)),
                      },
                    },
                  })} />
                <span class="dim">0 = deterministic, 2 = most random</span>
              </div>
            </div>
            <div class="field-row">
              <span>{t("providers.replyTimeout")}</span>
              <div class="field-controls">
                <input type="number" aria-label={t("providers.ollamaTimeout")} min={10} max={3600} step={10}
                  value={draft.providers.ollama?.timeout_secs ?? 600}
                  onChange={(e: any) => save({
                    ...draft,
                    providers: {
                      ...draft.providers,
                      ollama: {
                        ...draft.providers.ollama,
                        url: draft.providers.ollama?.url ?? "http://localhost:11434",
                        model: draft.providers.ollama?.model ?? null,
                        timeout_secs: Math.min(3600, Math.max(10, Number(e.currentTarget.value) || 600)),
                      },
                    },
                  })} />
                <span class="dim">seconds</span>
              </div>
            </div>
          </div>
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="grid" size={15} /></span>
              <div class="opt-card-copy"><h4>LM Studio</h4><p>{t("providers.lmStudioDefault")}</p></div>
            </div>
            <div class="field-row">
              <span>{t("providers.endpoint")}</span>
              <div class="field-controls">
                <input class="grow" aria-label={t("providers.lmStudioUrl")} placeholder="http://localhost:1234" value={draft.providers.lmstudio?.url ?? ""}
                  onInput={(e: any) => setDraft({ ...draft, providers: { ...draft.providers, lmstudio: { ...draft.providers.lmstudio, url: e.currentTarget.value, model: draft.providers.lmstudio?.model ?? null } } })}
                  onBlur={() => void save(draft)} onKeyDown={(e: KeyboardEvent) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />
                <select aria-label={t("providers.lmStudioModel")} value={draft.providers.lmstudio?.model ?? ""}
                  onChange={(e: any) => save({ ...draft, providers: { ...draft.providers, lmstudio: { ...draft.providers.lmstudio, url: draft.providers.lmstudio?.url ?? "http://localhost:1234", model: e.currentTarget.value || null } } })}>
                  <option value="">model…</option>
                  {localModels.lmstudio.map((m) => <option key={m}>{m}</option>)}
                </select>
                <button class="ghost" disabled={!!s.settings && (draft.providers.lmstudio?.url || "http://localhost:1234") !== (s.settings.providers.lmstudio?.url || "http://localhost:1234")} onClick={() => void testLocal("lmstudio")}>{t("common.test")}</button>
                {((draft.providers.lmstudio?.url || "http://localhost:1234") !== (s.settings?.providers.lmstudio?.url || "http://localhost:1234")) && (
                  <small class="local-status dim">{t("providers.saveUrlBeforeTest")}</small>
                )}
                {localStatus.lmstudio ? <small class="local-status">{localStatus.lmstudio}</small> : null}
              </div>
            </div>
            <div class="field-row">
              <span>{t("providers.replyTimeout")}</span>
              <div class="field-controls">
                <input type="number" aria-label={t("providers.lmStudioTimeout")} min={10} max={3600} step={10}
                  value={draft.providers.lmstudio?.timeout_secs ?? 600}
                  onChange={(e: any) => save({
                    ...draft,
                    providers: {
                      ...draft.providers,
                      lmstudio: {
                        ...draft.providers.lmstudio,
                        url: draft.providers.lmstudio?.url ?? "http://localhost:1234",
                        model: draft.providers.lmstudio?.model ?? null,
                        timeout_secs: Math.min(3600, Math.max(10, Number(e.currentTarget.value) || 600)),
                      },
                    },
                  })} />
                <span class="dim">seconds</span>
              </div>
            </div>
          </div>
    </>
  );

  // Merged sections: local models → Providers, data controls → Safety & Data,
  // keyboard shortcuts → About. The panels move with them; nothing is dropped.
  const allSettingsTabs = [
    { id: "appearance", label: t("settings.tab.appearance"), icon: "spark" },
    { id: "sounds", label: t("settings.tab.sounds"), icon: "play" },
    { id: "optimizations", label: t("settings.tab.optimizations"), icon: "activity" },
    { id: "providers", label: t("settings.tab.providers"), icon: "grid" },
    { id: "context", label: t("settings.tab.context"), icon: "layers" },
    { id: "skills", label: t("settings.tab.skills"), icon: "code" },
    { id: "safety", label: t("settings.tab.safety"), icon: "shield" },
    { id: "developer", label: t("settings.tab.developer"), icon: "terminal" },
    { id: "legal", label: t("settings.tab.legal"), icon: "file" },
    { id: "about", label: t("settings.tab.about"), icon: "info" },
  ] as const;
  // Study Mode uses the same Settings dialog but hides Coding-only categories
  // (project context, skills, developer tools). The panels and their stored
  // values stay intact for Coding. Optimizations stays available everywhere:
  // motion and rendering cost apply to the whole application.
  const studyHiddenTabs: string[] = ["context", "skills", "developer"];
  // Hiding Developer Mode removes its entry from normal Settings navigation;
  // the panel, its diagnostics and its saved data stay intact.
  const settingsTabs = allSettingsTabs.filter((tab) =>
    !(mode === "study" && studyHiddenTabs.includes(tab.id)) && !(tab.id === "developer" && devHidden),
  );
  const hideDeveloperMode = () => {
    setDeveloperHidden(true);
    setDevHidden(true);
    setActiveTab("about");
    toast("info", t("developer.hiddenToast"));
  };

  const openLegalDocument = (page: LegalPageId) => {
    setLegalPage(page);
    setActiveTab("legal");
  };

  const activeTabLabel = settingsTabs.find((tab) => tab.id === activeTab)?.label ?? t("settings.title");
  const appVersion = appInfo?.version || "4.6.0";
  const appPlatform = appInfo?.os ? appInfo.os.toUpperCase() : "Desktop";

  const moveTab = (event: KeyboardEvent) => {
    const currentIndex = settingsTabs.findIndex((tab) => tab.id === activeTab);
    let nextIndex = currentIndex;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") nextIndex = (currentIndex + 1) % settingsTabs.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + settingsTabs.length) % settingsTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = settingsTabs.length - 1;
    else return;
    event.preventDefault();
    const next = settingsTabs[nextIndex];
    setActiveTab(next.id);
    document.getElementById(`settings-tab-${next.id}`)?.focus();
  };

  return (
    <div class="modal-backdrop" onClick={close}>
      <div
        class="modal settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        ref={dialogRef}
        onKeyDown={(event: KeyboardEvent) => trapTab(event, dialogRef.current)}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="settings-layout">
          <aside class="settings-rail">
            <div class="settings-title">
              <span class="settings-kicker">{t("settings.kicker")}</span>
              <h2 id="settings-title">{t("settings.title")}</h2>
              <p>{t("settings.subtitle")}</p>
            </div>
            <nav ref={settingsNavRef} class="settings-nav" role="tablist" aria-label={t("settings.categories")} onKeyDown={moveTab}>
            <SelectionIndicator
              container={settingsNavRef}
              selector="button.active"
              deps={[activeTab, draft.providers.web.length, draft.providers.api?.length ?? 0]}
            />
            {settingsTabs.map((tab) => (
              <button
                id={`settings-tab-${tab.id}`}
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-label={tab.label}
                title={tab.label}
                aria-controls="settings-panel"
                tabIndex={activeTab === tab.id ? 0 : -1}
                class={activeTab === tab.id ? "active" : ""}
                onClick={() => setActiveTab(tab.id)}
              ><Icon name={tab.icon} size={17} /><span>{tab.label}</span>{tab.id === "providers" && (draft.providers.web.length + (draft.providers.api?.length ?? 0)) > 0 ? <small>{draft.providers.web.length + (draft.providers.api?.length ?? 0)}</small> : null}</button>
            ))}
            </nav>
            <div class="settings-local-note"><span aria-hidden="true">●</span> {t("safety.settingsStoredLocally")}</div>
          </aside>
          <div class="settings-main">
            <div class="settings-topline">
              <span>{t("settings.kicker")} <b>/</b> {activeTabLabel}</span>
              <button class="ghost icon-button settings-close" aria-label={t("settings.close")} onClick={close}><Icon name="close" /></button>
            </div>
          <div id="settings-panel" class="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${activeTab}`} tabIndex={0}>
        {activeTab === "appearance" ? <section class="appearance-settings">
          <SettingsPageHead eyebrow="Interface" title={t("settings.tab.appearance")}>{t("appearance.hint")}</SettingsPageHead>
          <div class="settings-subtabs" role="tablist" aria-label="Appearance section">
            <button role="tab" type="button" aria-selected={appearanceSubTab === "main"} class={appearanceSubTab === "main" ? "active" : ""} onClick={() => setAppearanceSubTab("main")}>{t("settings.tab.appearance")}</button>
            <button role="tab" type="button" aria-selected={appearanceSubTab === "aurora"} class={appearanceSubTab === "aurora" ? "active" : ""} onClick={() => setAppearanceSubTab("aurora")}>{t("settings.autorun")}</button>
          </div>
          {appearanceSubTab === "main" ? <>
          <div class="appearance-mode-panel" role="tabpanel">
          {/* Two stacked sections: the base mode (cards) first, then the
              preset palette row. They stay separate because they answer
              different questions — white/dark/black/system is the canvas,
              a preset is the paint on top of it. */}
          <div class="opt-grid">
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="circle" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("settings.mode")}</h4><p>Choose the base scheme for the whole app.</p></div>
            </div>
            <div class="theme-options" role="group" aria-label={t("appearance.themeMode")}>
              {([
                { theme: "light" as const, label: "Light" },
                { theme: "dark" as const, label: "Dark" },
                { theme: "pure_dark" as const, label: "Pure dark" },
                { theme: "system" as const, label: "System" },
              ]).map((mode) => {
                const preview = modePreview(mode.theme);
                return (
                  <button
                    key={mode.theme}
                    type="button"
                    class={`theme-option theme-option-${mode.theme} ${draft.theme === mode.theme ? "selected" : ""}`}
                    title={mode.label}
                    aria-pressed={draft.theme === mode.theme}
                    onClick={() => chooseTheme(mode.theme)}
                  >
                    <span class="theme-preview" style={preview ? { background: preview.bg, borderColor: preview.frame } : undefined} aria-hidden="true">
                      <i style={preview ? { background: preview.rail } : undefined} />
                      <i style={preview ? { background: preview.surface } : undefined} />
                      <i style={preview ? { background: preview.accent } : undefined} />
                    </span>
                    <span class="theme-option-label">{mode.label}</span>
                  </button>
                );
              })}
              {(() => {
                const preview = modePreview("custom");
                return (
                  <button
                    type="button"
                    class={`theme-option theme-option-custom ${draft.theme === "custom" ? "selected" : ""}`}
                    title={t("appearance.customPalette")}
                    aria-pressed={draft.theme === "custom"}
                    onClick={() => chooseTheme("custom")}
                  >
                    <span class="theme-preview" style={preview ? { background: preview.bg, borderColor: preview.frame } : undefined} aria-hidden="true">
                      <i style={preview ? { background: preview.rail } : undefined} />
                      <i style={preview ? { background: preview.surface } : undefined} />
                      <i style={preview ? { background: preview.accent } : undefined} />
                    </span>
                    <span class="theme-option-label">{t("settings.custom")}</span>
                  </button>
                );
              })()}
            </div>
            <p class="theme-picker-note">
              {draft.theme === "system"
                ? "Follows the Windows light or dark appearance."
                : draft.theme === "custom"
                  ? "Custom palette — edit the tokens below."
                  : draft.theme === "pure_dark"
                    ? "Pure dark — true black canvas."
                    : draft.theme === "light"
                      ? "Light — the built-in white palette."
                      : "Dark — the built-in palette."}
            </p>
          </div>

          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="grid" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("appearance.colorPalette")}</h4><p>Choose a semantic palette. This is independent of the mode above, so Refreshed Colors works in Light, Dark, Pure dark, System and Custom.</p></div>
            </div>
            <div>
              <div class="palette-options" role="group" aria-label={t("appearance.colorPalette")}>
                <button
                  type="button"
                  class={`palette-option palette-option-cosmic ${appearance.palette === "cosmic" ? "selected" : ""}`}
                  aria-pressed={appearance.palette === "cosmic"}
                  onClick={() => choosePalette("cosmic")}
                >
                  <span class="palette-swatch" aria-hidden="true" />
                  <span class="palette-option-copy"><b>{t("appearance.cosmicGlass")}</b><span>{t("appearance.refreshedHint")}</span></span>
                </button>
                <button
                  type="button"
                  class={`palette-option palette-option-refreshed ${appearance.palette === "refreshed" ? "selected" : ""}`}
                  aria-pressed={appearance.palette === "refreshed"}
                  onClick={() => choosePalette("refreshed")}
                >
                  <span class="palette-swatch" aria-hidden="true" />
                  <span class="palette-option-copy"><b>{t("appearance.refreshedColors")}</b><span>{t("appearance.refreshedCombosHint")}</span></span>
                </button>
              </div>
              {draft.theme === "custom" && appearance.palette === "refreshed" ? <p class="palette-option-note">Refreshed Colors is painting this Custom-mode window on its dark derivation. Switch to Cosmic Glass to return to your custom theme tokens; the custom theme text is preserved either way.</p> : null}
              {draft.theme === "custom" ? null : <p class="palette-option-note">{t("appearance.paletteNote")}</p>}
            </div>
          </div>

          {appearance.palette === "refreshed" ? <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="layers" size={15} /></span>
              <div class="opt-card-copy"><h4>Color combination</h4><p>{t("settings.colorRoles")}</p></div>
            </div>
            <div>
              <div class="combination-grid" role="group" aria-label={t("appearance.refreshedCombos")}>
                {REFRESHED_COMBINATIONS.map((combination) => {
                  const selected = appearance.combination === combination.id;
                  return (
                    <button
                      key={combination.id}
                      type="button"
                      class={`combination-option ${selected ? "selected" : ""}`}
                      aria-pressed={selected}
                      onClick={() => chooseCombination(combination.id)}
                    >
                      <span class="combination-bars" aria-hidden="true">
                        <i style={{ background: refreshedColorHex(combination.dominant) }} />
                        <i style={{ background: refreshedColorHex(combination.secondary) }} />
                        <i style={{ background: refreshedColorHex(combination.accent) }} />
                      </span>
                      <span class="combination-meta"><b>{combination.name}</b><span>60 / 30 / 10</span></span>
                      <span class="combination-roles">{colorName(combination.dominant)} · {colorName(combination.secondary)} · {colorName(combination.accent)}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  class={`combination-option combination-custom ${appearance.combination === CUSTOM_COMBINATION_ID ? "selected" : ""}`}
                  aria-pressed={appearance.combination === CUSTOM_COMBINATION_ID}
                  onClick={() => chooseCombination(CUSTOM_COMBINATION_ID)}
                >
                  <span class="combination-bars" aria-hidden="true">
                    <i style={{ background: refreshedColorHex(appearance.custom.dominant) }} />
                    <i style={{ background: refreshedColorHex(appearance.custom.secondary) }} />
                    <i style={{ background: refreshedColorHex(appearance.custom.accent) }} />
                  </span>
                  <span class="combination-meta"><b>{t("appearance.customCombination")}</b><span>60 / 30 / 10</span></span>
                  <span class="combination-roles">{t("appearance.duplicateRolesBlocked")}</span>
                </button>
              </div>
              {appearance.combination === CUSTOM_COMBINATION_ID ? <CustomCombinationBuilder custom={appearance.custom} onChange={updateCustomCombination} /> : <p class="palette-option-note">Current: {selectedCombination.name} — {colorName(selectedCombination.dominant)} dominant, {colorName(selectedCombination.secondary)} secondary, {colorName(selectedCombination.accent)} accent.</p>}
            </div>
          </div> : null}

          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="spark" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("appearance.glowEffects")}</h4><p>A separate visual layer. Off keeps the palette unchanged; glow never replaces focus, selection or status indicators.</p></div>
            </div>
            <div>
              <div class="glow-options" role="group" aria-label={t("appearance.glowEffects")}>
                {([
                  { id: "off" as const, label: "Off", description: "No glow" },
                  { id: "subtle" as const, label: "Subtle", description: "Soft luminous edges" },
                  { id: "enhanced" as const, label: "Enhanced", description: "Stronger, still restrained" },
                ]).map((glow) => (
                  <button
                    key={glow.id}
                    type="button"
                    class={`glow-option glow-option-${glow.id} ${appearance.glow === glow.id ? "selected" : ""}`}
                    aria-pressed={appearance.glow === glow.id}
                    onClick={() => chooseGlow(glow.id)}
                  >
                    <span class="glow-dot" aria-hidden="true" />
                    <span><b>{glow.label}</b><br /><span class="dim">{glow.description}</span></span>
                  </button>
                ))}
              </div>
              <p class="glow-note">Purple glows selected navigation and focus; Gilded highlights primary actions; Teal marks AI activity. Destructive and approval actions are never given decorative glow.</p>
            </div>
          </div>

          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="compass" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("appearance.auroraBackground")}</h4><p>A soft ambient color wash behind the main panel — violet and teal, like the reference home screen. It renders with every theme; custom themes can recolor it with the aurora tokens in the theme code. Open the Aurora subsection above to turn it on or off and set the wave speed.</p></div>
            </div>
            <div>
              <p class="palette-option-note">Current: {appearance.aurora_enabled === false ? "Off" : "On"} · {appearance.aurora_style === "bloom" ? "Bloom" : "Waves"} · {appearance.aurora_speed === "calm" ? "Calm" : appearance.aurora_speed === "lively" ? "Lively" : "Normal"} speed · {appearance.aurora_brightness === "dim" ? "Dim" : appearance.aurora_brightness === "bright" ? "Bright" : "Normal"} brightness.</p>
              <button type="button" class="ghost" onClick={() => setAppearanceSubTab("aurora")}>{t("appearance.openAuroraSettings")}</button>
            </div>
          </div>

          {mode === "study" ? <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="book" size={15} /></span>
              <div class="opt-card-copy"><h4>Study Mode interface</h4><p>Choose the Study Mode layout. Applies the next time Study Mode opens — no restart, and stored files, notes and cards are untouched.</p></div>
            </div>
            <div class="study-interface-options" role="group" aria-label="Study Mode interface">
              {([
                { id: "classic" as const, label: "Classic", description: "Today's layout: five assistant panel tabs and the full reader bar." },
                { id: "new" as const, label: "New", description: "The panel keeps Ask / Notes / Info — Details, Related and Annotations merge into Info — with compacted reader chrome." },
              ]).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  class={`study-interface-option ${option.id} ${(appearance.study_interface ?? "classic") === option.id ? "selected" : ""}`}
                  aria-pressed={(appearance.study_interface ?? "classic") === option.id}
                  onClick={() => save(withStudyInterface(draft, option.id))}
                >
                  <span class="study-interface-diagram" aria-hidden="true">
                    <i class="si-a" /><i class="si-b" /><i class={option.id === "new" ? "si-c si-c-new" : "si-c"} />
                  </span>
                  <b>{option.label}</b>
                  <small>{option.description}</small>
                </button>
              ))}
            </div>
          </div> : null}

          {draft.theme === "custom" && appearance.palette === "cosmic" ? <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="pen" size={15} /></span>
              <div class="opt-card-copy"><h4>Cosmic Glass presets</h4><p>{t("appearance.paletteHint")}</p></div>
            </div>
            <div class="theme-picker">
              <div class="theme-picker-head">
                <span class="theme-picker-label">{t("settings.presets")}</span>
                <button
                  type="button"
                  class="theme-restore"
                  onClick={() => save({
                    ...withThemeMode({ ...draft, custom_theme: DEFAULT_CUSTOM_THEME }, "dark"),
                    appearance: { ...DEFAULT_APPEARANCE },
                  })}
                >
                  <Icon name="refresh" size={13} />{t("appearance.restoreDefault")}</button>
              </div>
              <div class="theme-preset-groups">
                {presetSwatches(DARK_THEME_PRESETS, "Dark")}
                {presetSwatches(LIGHT_THEME_PRESETS, "Light")}
                <div class="theme-preset-group">
                  <span class="theme-preset-group-label">{t("settings.custom")}</span>
                  <div class="theme-swatches" role="group" aria-label={t("appearance.customPalette")}>
                    <button
                      type="button"
                      class={`theme-swatch theme-swatch-custom ${draft.theme === "custom" && !chosenPreset ? "selected" : ""}`}
                      title={t("appearance.customPalette")}
                      aria-label={t("appearance.customPalette")}
                      aria-pressed={draft.theme === "custom" && !chosenPreset}
                      onClick={() => chooseTheme("custom")}
                    ><span aria-hidden="true">+</span></button>
                  </div>
                </div>
              </div>
              <p class="theme-picker-note">
                {chosenPreset
                  ? `${chosenPreset.name} preset — edit the palette below to make it your own.`
                  : draft.theme === "custom"
                    ? "Custom palette — edit the tokens below."
                    : "Dark and light presets install as a custom palette, so the mode above stays the canvas."}
              </p>
            </div>
          </div> : null}
          {draft.theme === "custom" ? <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="code" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("appearance.customPalette")}</h4><p>{t("settings.tokensNote")}</p></div>
            </div>
            <CustomThemeEditor
              value={draft.custom_theme || DEFAULT_CUSTOM_THEME}
              onChange={(custom_theme) => save({ ...draft, custom_theme })}
            />
          </div> : null}
          {usesAutoHideNavigation() ? <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="panel-left-close" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("optimizations.navAutoHide")}</h4><p>How long the main navigation stays visible after you stop using it. Move the pointer to the window's left edge to bring it back.</p></div>
            </div>
            <div class="field-row">
              <span>{t("optimizations.hideAfter")}</span>
              <select
                aria-label={t("optimizations.navAutoHide")}
                value={String(navHideDelayMs(draft.nav_autohide_delay_ms))}
                onChange={(event: any) => void applyNavDelay(Number(event.currentTarget.value))}
              >
                {NAV_HIDE_DELAY_OPTIONS.map((ms) => (
                  <option key={ms} value={String(ms)}>
                    {ms === 0 ? "Never automatically hide" : `${ms / 1000} second${ms === 1000 ? "" : "s"}`}
                  </option>
                ))}
                {/* A hand-edited settings.json can hold a valid in-range value
                    that is not one of the offered options (for example 4000).
                    Render it as a custom entry instead of letting the select go
                    blank — a blank select looks like a broken setting. */}
                {!NAV_HIDE_DELAY_OPTIONS.includes(navHideDelayMs(draft.nav_autohide_delay_ms)) ? (
                  <option value={String(navHideDelayMs(draft.nav_autohide_delay_ms))}>
                    {`${navHideDelayMs(draft.nav_autohide_delay_ms) / 1000} seconds (custom)`}
                  </option>
                ) : null}
              </select>
            </div>
            <p class="dim">Pinned navigation ignores this delay. This is a Windows desktop preference; mobile navigation never auto-hides.</p>
          </div> : null}
          </div>
          </div>
          </> : null}

          {appearanceSubTab === "aurora" ? <>
          <div class="opt-grid">
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="compass" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("appearance.auroraBackground")}</h4><p>Animated waves behind the main panel — violet top-left, teal bottom-right, green mid-right. They move slowly on their own loops. The aurora renders with every theme; custom themes can recolor it with the aurora tokens in the theme code.</p></div>
            </div>
            <div>
              <div class="glow-options aurora-options" role="group" aria-label={t("appearance.auroraBackground")}>
                <button
                  type="button"
                  class={`glow-option aurora-option-on ${appearance.aurora_enabled !== false ? "selected" : ""}`}
                  aria-pressed={appearance.aurora_enabled !== false}
                  onClick={() => chooseAurora(true)}
                >
                  <span class="glow-dot aurora-dot" aria-hidden="true" />
                  <span><b>{t("settings.on")}</b><br /><span class="dim">{t("appearance.auroraWavesAllThemes")}</span></span>
                </button>
                <button
                  type="button"
                  class={`glow-option aurora-option-off ${appearance.aurora_enabled === false ? "selected" : ""}`}
                  aria-pressed={appearance.aurora_enabled === false}
                  onClick={() => chooseAurora(false)}
                >
                  <span class="glow-dot" aria-hidden="true" />
                  <span><b>{t("settings.off")}</b><br /><span class="dim">Flat canvas background</span></span>
                </button>
              </div>
              <p class="glow-note">{t("appearance.cosmicGlassHint")}<code>--theme-aurora-1</code>, <code>--theme-aurora-2</code> and <code>--theme-aurora-3</code> in the theme code to recolor the violet, teal and green lights. Leave them out to keep the theme's default aurora.</p>
            </div>
          </div>

          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="play" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("appearance.auroraStyle")}</h4><p>Waves are the shipped drifting curtains of light. Bloom centers each light on its point and pulses it outward with a faint ring. Both use the same colors and strengths, and both follow the speed and brightness below.</p></div>
            </div>
            <div>
              <div class="glow-options aurora-options" role="group" aria-label={t("appearance.auroraStyle")}>
                {AURORA_STYLES.map((style) => {
                  const selected = appearance.aurora_style === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      class={`glow-option aurora-style-card aurora-style-${style.id} ${selected ? "selected" : ""}`}
                      aria-pressed={selected}
                      onClick={() => chooseAuroraStyle(style.id)}
                    >
                      {/* The whole button is the preview: the light runs across
                          its full surface, so the user sees the motion itself. */}
                      <span class={`aurora-preview aurora-preview-${style.id}`} aria-hidden="true">
                        <span class="aurora-preview-violet" />
                        <span class="aurora-preview-teal" />
                        <span class="aurora-preview-green" />
                        {style.id === "flower" ? <AuroraFlower /> : null}
                      </span>
                      <span class="aurora-style-copy"><b>{style.label}</b><span class="dim">{style.description}</span></span>
                    </button>
                  );
                })}
              </div>
              <p class="glow-note">{t("appearance.styleHint")}</p>
            </div>
          </div>

          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="activity" size={15} /></span>
              <div class="opt-card-copy"><h4>Wave speed</h4><p>How fast the three aurora waves drift. Calm takes longer loops; Lively runs the same loops faster. On and Off above still decide whether the aurora shows at all.</p></div>
            </div>
            <div>
              <div class="glow-options aurora-speed-options" role="group" aria-label={t("appearance.auroraWaveSpeed")}>
                {AURORA_SPEEDS.map((speed) => {
                  const selected = appearance.aurora_speed === speed.id;
                  return (
                    <button
                      key={speed.id}
                      type="button"
                      class={`glow-option aurora-speed-${speed.id} ${selected ? "selected" : ""}`}
                      aria-pressed={selected}
                      onClick={() => chooseAuroraSpeed(speed.id)}
                    >
                      <span>[{speed.label}]</span>
                    </button>
                  );
                })}
              </div>
              <p class="glow-note">{t("appearance.speedHint")}</p>
            </div>
          </div>

          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="spark" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("appearance.auroraBrightness")}</h4><p>How strong the aurora light is, on top of the theme. Dim is calmer; Bright makes the wash and the header tint stronger. Normal is the shipped look. On and Off above still decide whether the aurora shows at all.</p></div>
            </div>
            <div>
              <div class="glow-options aurora-speed-options aurora-brightness-options" role="group" aria-label={t("appearance.auroraBrightness")}>
                {AURORA_BRIGHTNESSES.map((brightness) => {
                  const selected = appearance.aurora_brightness === brightness.id;
                  return (
                    <button
                      key={brightness.id}
                      type="button"
                      class={`glow-option aurora-brightness-${brightness.id} ${selected ? "selected" : ""}`}
                      aria-pressed={selected}
                      onClick={() => chooseAuroraBrightness(brightness.id)}
                    >
                      <span>[{brightness.label}]</span>
                    </button>
                  );
                })}
              </div>
              <p class="glow-note">{t("appearance.brightnessHint")}</p>
            </div>
          </div>
          </div>
          </> : null}
        </section> : null}

        {activeTab === "sounds" ? <section class="sound-settings">
          <SettingsPageHead eyebrow="Feedback" title={t("settings.tab.sounds")}>{t("sounds.hint")}</SettingsPageHead>
          <div class="opt-grid">
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="play" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("settings.tab.sounds")}</h4>
                <p>Sounds are feedback only — they never replace the visual status. Mute them here at any time; the per-event choices below are kept.</p>
              </div>
              <button
                type="button"
                role="switch"
                class={`editor-switch${sounds.enabled ? " on" : ""}`}
                aria-checked={sounds.enabled}
                aria-label={t("settings.tab.sounds")}
                title={t("sounds.previewDraft")}
                onClick={() => updateSoundEffects({ enabled: !sounds.enabled })}
              ><span aria-hidden="true" /></button>
            </div>
            {!sounds.enabled ? <p class="opt-hint">{t("sounds.mutedNote")}</p> : null}
            <div class="field-row sound-volume">
              <span>Volume</span>
              <div class="field-controls">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  aria-label={t("sounds.volume")}
                  value={sounds.volume}
                  onInput={(e: any) => updateSoundEffects({ volume: Number(e.currentTarget.value) })}
                />
                <span class="dim">{sounds.volume}%</span>
              </div>
            </div>
          </div>

          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="activity" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("sounds.eventSounds")}</h4>
                <p>{t("sounds.previewNote")}</p>
              </div>
            </div>
            <div class="sound-events">
            {SOUND_EVENTS.map((event) => {
              const choice = sounds.events[event.id] ?? "off";
              const known = choice === "off" || choice.startsWith("builtin:") || soundFiles.some((file) => file.file === choice);
              return (
                <div class="field-row" key={event.id}>
                  <div class="provider-name"><b>{event.label}</b><span class="dim">{event.description}</span></div>
                  <div class="field-controls">
                    <select
                      aria-label={`${event.label} sound`}
                      value={choice}
                      onChange={(e: any) => updateSoundEvent(event.id, e.currentTarget.value)}
                    >
                      <option value="off">{t("settings.off")}</option>
                      {SOUND_TONES.map((tone) => (
                        <option key={tone.id} value={`builtin:${tone.id}`}>{`Built-in: ${tone.label}`}</option>
                      ))}
                      {soundFiles.length > 0 ? (
                        <optgroup label="Your files">
                          {soundFiles.map((file) => (
                            <option key={file.file} value={file.file}>{file.name}</option>
                          ))}
                        </optgroup>
                      ) : null}
                      {!known ? <option value={choice}>{`${choice} (not in the folder)`}</option> : null}
                    </select>
                    <button class="ghost" onClick={() => previewSound(event.id)}>{t("common.preview")}</button>
                  </div>
                </div>
              );
            })}
            </div>
          </div>

          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="folder" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("sounds.soundFolder")}</h4>
                <p>Drop .wav, .mp3, .ogg, .m4a, .flac, .aac or .opus files into this folder. Files stay on your computer. Press Rescan after you add one.</p>
              </div>
            </div>
            <div class="sound-folder">
            <div class="field-row">
              <span>{t("settings.folder")}</span>
              <div class="field-controls"><code class="sound-dir">{soundDir || "App data sound-effects folder"}</code></div>
            </div>
            <div class="row-item">
              <button class="ghost inline-icon-button" onClick={() => void openSoundFolder()}><Icon name="folder" size={16} /> Open folder</button>
              <button class="ghost inline-icon-button" onClick={() => void refreshSoundFiles(true)}><Icon name="refresh" size={16} />{t("sounds.rescanFolder")}</button>
            </div>
            {soundError ? <p class="dim">{soundError}</p> : <p class="dim">{soundFiles.length === 1 ? "1 file found." : `${soundFiles.length} files found.`}</p>}
            </div>
          </div>
          </div>
        </section> : null}

        {activeTab === "optimizations" ? <section class="optimizations-settings">
          <SettingsPageHead eyebrow="Performance" title={t("settings.tab.optimizations")}>Four controls that trade visual cost for speed. They change how Neelima feels and renders — never what it does or what it stores.</SettingsPageHead>

          <div class="opt-grid">
            <div class="opt-card opt-card-wide">
              <div class="opt-card-head">
                <span class="opt-icon" aria-hidden="true"><Icon name="spark" size={15} /></span>
                <div class="opt-card-copy">
                  <h4>{t("appearance.motionLevel")}</h4>
                  <p>{t("appearance.motionHint")}</p>
                </div>
              </div>
              <SegmentedControl
                options={[
                  { value: "full", label: "Full" },
                  { value: "reduced", label: "Reduced" },
                  { value: "off", label: "Off" },
                ]}
                value={normalizeMotionLevel(draft.motion_level)}
                onChange={(value) => save({ ...draft, motion_level: value })}
                ariaLabel="Motion level"
                class="opt-segmented"
              />
              <p class="opt-hint">{
                normalizeMotionLevel(draft.motion_level) === "full"
                  ? "Every animation runs, ambient loops included (shipped default)."
                  : normalizeMotionLevel(draft.motion_level) === "reduced"
                    ? "Ambient loops and pulses stop; entrances and transitions stay."
                    : "Nothing animates; every transition is near-instant."
              }</p>
            </div>

            <div class="opt-card">
              <div class="opt-card-head">
                <span class="opt-icon" aria-hidden="true"><Icon name="layers" size={15} /></span>
                <div class="opt-card-copy">
                  <h4>{t("appearance.reduceTransparency")}</h4>
                  <p>Weaker blur, refraction and glow on glass surfaces for GPU headroom. Layout and controls stay the same.</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  class={`editor-switch${!!draft.reduce_transparency ? " on" : ""}`}
                  aria-checked={!!draft.reduce_transparency}
                  aria-label={t("appearance.reduceTransparency")}
                  title={t("appearance.reduceTransparencyHint")}
                  onClick={() => save({ ...draft, reduce_transparency: !draft.reduce_transparency })}
                ><span aria-hidden="true" /></button>
              </div>
            </div>

            <div class="opt-card">
              <div class="opt-card-head">
                <span class="opt-icon" aria-hidden="true"><Icon name="compass" size={15} /></span>
                <div class="opt-card-copy">
                  <h4>{t("appearance.auroraAmbience")}</h4>
                  <p>{t("appearance.auroraHint")}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  class={`editor-switch${draft.appearance?.aurora_enabled !== false ? " on" : ""}`}
                  aria-checked={draft.appearance?.aurora_enabled !== false}
                  aria-label={t("appearance.auroraAmbience")}
                  title={t("appearance.auroraKeepOrStop")}
                  onClick={() => save(withAurora(draft, draft.appearance?.aurora_enabled === false))}
                ><span aria-hidden="true" /></button>
              </div>
              <p class="opt-hint">{t("appearance.styleInAppearance")}</p>
            </div>

            <div class="opt-card opt-card-wide">
              <div class="opt-card-head">
                <span class="opt-icon" aria-hidden="true"><Icon name="text" size={15} /></span>
                <div class="opt-card-copy">
                  <h4>{t("optimizations.streamingPreview")}</h4>
                  <p>While a reply streams, only its newest part is drawn; the complete reply is always stored once it finishes.</p>
                </div>
                <div class="field-controls opt-stepper">
                  <input
                    type="number"
                    min={STREAM_PREVIEW_MIN_CHARS}
                    max={STREAM_PREVIEW_MAX_CHARS}
                    step={500}
                    aria-label={t("optimizations.streamingPreviewHint")}
                    value={draft.stream_preview_chars ?? STREAM_PREVIEW_DEFAULT_CHARS}
                    onInput={(e: any) => save({
                      ...draft,
                      stream_preview_chars: Math.min(STREAM_PREVIEW_MAX_CHARS, Math.max(STREAM_PREVIEW_MIN_CHARS, Number(e.currentTarget.value) || STREAM_PREVIEW_DEFAULT_CHARS)),
                    })}
                  />
                  <span class="opt-unit">characters</span>
                </div>
              </div>
              <p class="opt-hint">Keeps the newest {(draft.stream_preview_chars ?? STREAM_PREVIEW_DEFAULT_CHARS).toLocaleString()} characters ({STREAM_PREVIEW_MIN_CHARS.toLocaleString()}–{STREAM_PREVIEW_MAX_CHARS.toLocaleString()}).</p>
            </div>
          </div>
        </section> : null}

        {activeTab === "providers" ? <section>
          <SettingsPageHead eyebrow="Model connections" title={t("settings.tab.providers")}>{t("providers.hint")}</SettingsPageHead>
          <div class="settings-subtabs" role="tablist" aria-label={t("providers.providerType")}>
            <button role="tab" type="button" aria-selected={providerSubTab === "browser"} class={providerSubTab === "browser" ? "active" : ""} onClick={() => setProviderSubTab("browser")}>{t("providers.title")}</button>
            <button role="tab" type="button" aria-selected={providerSubTab === "api"} class={providerSubTab === "api" ? "active" : ""} onClick={() => setProviderSubTab("api")}>{t("providers.apiProviders")}</button>
            <button role="tab" type="button" aria-selected={providerSubTab === "local"} class={providerSubTab === "local" ? "active" : ""} onClick={() => setProviderSubTab("local")}>{t("providers.localModels")}</button>
          </div>
          {providerSubTab === "browser" ? <>
          <div class="opt-grid">
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="compass" size={15} /></span>
              <div class="opt-card-copy"><h4>{t("providers.title")}</h4><p>Browser sign-in sessions used by supported web providers. Provider windows are only for sign-in; sign-in does not grant API access.</p></div>
            </div>
          {draft.providers.web.length > 0 ? (
            <div class="settings-group-head"><h4>{t("providers.connected")}</h4><span class="dim">{draft.providers.web.length} configured</span></div>
          ) : null}
          {draft.providers.web.map((p) => (
            <div class="field-row provider-field" key={p.id}>
              <div class="provider-name">
                <b>{p.name}</b>
                <span class="dim">{s.adapters.find((a: any) => a.id === p.adapter_id)?.name ?? p.adapter_id}</span>
              </div>
              <div class="field-controls">
                <span class="spacer" />
                <button class="ghost" onClick={() => {
                  if (dirty) { toast("warn", t("providers.saveBeforeOpen")); return; }
                  setState({ providerSelected: `web:${p.id}`, view: "provider", settingsOpen: false });
                }}>{t("providers.signin")}</button>
                <div class="danger-actions">
                  <button class="ghost danger" onClick={async () => {
                    if (!(await ask(`Remove ${p.name}?`, `Remove ${p.name} from Neelima's provider list? Its saved browser session data will remain in app data.`, true, "Remove"))) return;
                    save({ ...draft, providers: { ...draft.providers, web: draft.providers.web.filter((x) => x.id !== p.id) } });
                  }}>{t("common.remove")}</button>
                  <button class="ghost danger" disabled={dirty} title={dirty ? "Save or cancel Settings changes first" : "Delete this provider's saved sign-in data"} onClick={async () => {
                    if (!(await ask(`Clear sign-in data for ${p.name}?`, `Clear the saved sign-in data for ${p.name}? You will need to sign in again.`, true, "Clear data"))) return;
                    try { await cmd.providerClearSession(p.id); toast("success", `${p.name} sign-in data cleared.`); }
                    catch (e) { toast("error", `Could not clear sign-in data: ${String(e)}`); }
                  }}>{t("providers.clearSignin")}</button>
                </div>
              </div>
            </div>
          ))}
          {!adding ? (
            <>
            <p class="opt-subhead">{t("providers.addProvider")}</p>
            <div class="preset-row">
              <button class="preset" onClick={() => addWebProvider({ id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" })}>
                <b>ChatGPT</b><span class="dim">chatgpt.com</span>
              </button>
              <button class="preset" onClick={() => addWebProvider({ id: "claude", name: "Claude", url: "https://claude.ai/new" })}>
                <b>Claude</b><span class="dim">claude.ai</span>
              </button>
              <button class="preset" onClick={() => addWebProvider({ id: "gemini", name: "Gemini", url: "https://gemini.google.com/app" })}>
                <b>Gemini</b><span class="dim">gemini.google.com</span>
              </button>
            </div>
            <button class="ghost inline-icon-button" onClick={() => setAdding(true)}><Icon name="add" size={16} />{t("providers.connectAnother")}</button>
            </>
          ) : (
            <div class="add-form">
              <input aria-label={t("providers.displayName")} placeholder={t("providers.displayNameExample")} value={newName} onInput={(e: any) => setNewName(e.currentTarget.value)} />
              <input aria-label={t("providers.chatUrl")} placeholder={t("providers.chatUrlHint")} value={newUrl} onInput={(e: any) => setNewUrl(e.currentTarget.value)} />
              <select aria-label={t("providers.adapter")} value={newAdapter} onChange={(e: any) => setNewAdapter(e.currentTarget.value)}>
                <option value="">{t("providers.chooseAdapter")}</option>
                {s.adapters.map((a) => <option value={a.id} key={a.id}>{a.name}</option>)}
              </select>
              <div class="row-item">
                <button class="btn-ok" onClick={() => addWebProvider()}>{t("common.add")}</button>
                <button class="ghost" onClick={() => setAdding(false)}>{t("common.cancel")}</button>
                <span class="dim">The URL must stay within the selected adapter's allowed HTTPS domain. No suitable adapter? Use Marketplace, Create with Inspector.</span>
              </div>
            </div>
          )}
          </div>
          </div>
          </> : providerSubTab === "api" ? <ApiProvidersPane disabled={dirty} /> : <>
          {/* Local models used to be its own tab; merged into Providers so every
              model connection lives in one place. */}
          <div class="settings-section-title"><h4>{t("providers.localModels")}</h4><p>{t("providers.localModelsHint")}</p></div>
          <div class="opt-grid">
          {localModelsGroups}
          </div>
          </>}
        </section> : null}


        {activeTab === "context" ? <section>
          <SettingsPageHead eyebrow="Workspace input" title={t("settings.tab.context")}>Before a task is sent, Neelima matches your prompt against workspace file names and text locally and attaches the best files. No embeddings, no network, no index file. These limits decide how much may be attached. Credential files and files that look like they contain secrets are always skipped, and an external provider is only sent context after you confirm the exact excerpts.</SettingsPageHead>
          <div class="opt-grid">
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="layers" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("optimizations.attachmentBudget")}</h4>
                <p>{t("optimizations.budgetHint")}</p>
              </div>
            </div>
            <p class="opt-subhead">tokens per task</p>
          <div class="field-row">
            <b>{t("providers.browserProviders")}</b>
            <div class="field-controls">
              <input type="number" aria-label={t("optimizations.browserProviderBudget")} min={256} max={32000} step={250}
                value={draft.context?.web_budget_tokens ?? DEFAULT_CONTEXT.web_budget_tokens}
                onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), web_budget_tokens: Math.min(32000, Math.max(256, Number(e.currentTarget.value) || DEFAULT_CONTEXT.web_budget_tokens)) } })} />
              <span class="dim">tokens</span>
            </div>
          </div>
          <div class="field-row">
            <b>{t("providers.localModels")}</b>
            <div class="field-controls">
              <input type="number" aria-label={t("optimizations.localModelBudget")} min={256} max={32000} step={250}
                value={draft.context?.local_budget_tokens ?? DEFAULT_CONTEXT.local_budget_tokens}
                onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), local_budget_tokens: Math.min(32000, Math.max(256, Number(e.currentTarget.value) || DEFAULT_CONTEXT.local_budget_tokens)) } })} />
              <span class="dim">tokens</span>
            </div>
          </div>
          <div class="field-row">
            <span>{t("optimizations.maximumFilesPerPrompt")}</span>
            <input type="number" aria-label={t("optimizations.maximumFilesPerPrompt")} min={1} max={24} step={1}
              value={draft.context?.max_files ?? DEFAULT_CONTEXT.max_files}
              onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), max_files: Math.min(24, Math.max(1, Number(e.currentTarget.value) || DEFAULT_CONTEXT.max_files)) } })} />
          </div>
          </div>
          <div class="opt-card">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="check" size={15} /></span>
              <div class="opt-card-copy">
                <h4>Attach by default</h4>
                <p>Add matched context to every task. You can still detach it per task in the composer, and external providers always ask before the excerpts are sent.</p>
              </div>
              <button
                type="button"
                role="switch"
                class={`editor-switch${draft.context?.enabled ?? DEFAULT_CONTEXT.enabled ? " on" : ""}`}
                aria-checked={draft.context?.enabled ?? DEFAULT_CONTEXT.enabled}
                aria-label={t("optimizations.attachByDefaultLabel")}
                title={t("optimizations.attachByDefault")}
                onClick={() => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), enabled: !(draft.context?.enabled ?? DEFAULT_CONTEXT.enabled) } })}
              ><span aria-hidden="true" /></button>
            </div>
            <p class="opt-hint">{(draft.context?.enabled ?? DEFAULT_CONTEXT.enabled) ? "On — matched files attach to new tasks until you detach them." : "Off — context is only attached when you ask for it in the composer."}</p>
          </div>
          </div>
        </section> : null}

        {activeTab === "skills" ? <section class="skills-settings-section">
          <SettingsPageHead eyebrow="Capabilities" title={t("settings.tab.skills")}>{t("skills.tabHint")}</SettingsPageHead>
          <SkillsPanel />
        </section> : null}

        {activeTab === "safety" ? <section>
          <SettingsPageHead eyebrow="Execution controls" title={t("settings.tab.safety")}>{t("safety.hint")}</SettingsPageHead>
          {/* Data Controls used to be its own rail tab, then sat inline below
              the safety groups behind a plain divider; it now gets the same
              sub-tab subsection as the other merged sections (Providers →
              Local models, About → Keyboard shortcuts). */}
          <div class="settings-subtabs" role="tablist" aria-label={t("safety.subtabHint")}>
            <button role="tab" type="button" aria-selected={safetySubTab === "safety"} class={safetySubTab === "safety" ? "active" : ""} onClick={() => setSafetySubTab("safety")}>{t("settings.subtab.safety")}</button>
            <button role="tab" type="button" aria-selected={safetySubTab === "data"} class={safetySubTab === "data" ? "active" : ""} onClick={() => setSafetySubTab("data")}>{t("settings.subtab.data")}</button>
          </div>
          {safetySubTab === "safety" ? <>
          <div class="opt-grid">
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="shield" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("safety.approvals")}</h4>
                <p>How much the agent may do on its own before it stops to ask. Destructive commands and built-in safety checks ask in every mode.</p>
              </div>
            </div>
          <div class="field-row">
            <span>{t("composer.permissionMode")}</span>
            <select class="grow" aria-label={t("composer.permissionMode")} value={draft.permission_mode} onChange={async (e: any) => {
              const select = e.currentTarget as HTMLSelectElement;
              const mode = select.value as Settings["permission_mode"];
              if (mode === "full_access" && draft.permission_mode !== "full_access" &&
                  !(await ask("Enable full access?", "Full access lets the agent run workspace reads, edits, and commands without per-action approval. Destructive commands and built-in safety checks still require approval. Continue?", true, "Enable full access"))) {
                select.value = draft.permission_mode;
                return;
              }
              void save({ ...draft, permission_mode: mode });
            }}>
              <option value="ask_all">{t("safety.askEveryTime")}</option>
              <option value="ask_writes">{t("safety.autoReads")}</option>
              <option value="full_access">{t("safety.fullAccess")}</option>
            </select>
          </div>
          <div class="field-row">
            <span>Emergency-stop hotkey</span>
            <input aria-label="Emergency-stop hotkey" value={draft.hotkey} onChange={(e: any) => setDraft({ ...draft, hotkey: e.currentTarget.value })} onBlur={() => save(draft)} />
          </div>
          </div>
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="grid" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("safety.browserBridge")}</h4>
                <p>Let the Neelima browser extension propose file changes from AI chat pages. Off by default: the local listener starts only when this is on, and every proposal still goes through the permission mode above. This toggle is only for the browser extension, not the in-app Browser AI providers.</p>
              </div>
              <button
                type="button"
                role="switch"
                class={`editor-switch${!!draft.browser_bridge_enabled ? " on" : ""}`}
                aria-checked={!!draft.browser_bridge_enabled}
                aria-label={t("safety.enableBrowserBridge")}
                title={t("safety.extensionProposeChanges")}
                onClick={() => save({ ...draft, browser_bridge_enabled: !draft.browser_bridge_enabled })}
              ><span aria-hidden="true" /></button>
            </div>
            <p class="opt-hint">{t("safety.restartAfterChange")}</p>
          </div>
          {/* AIQ-4: six independent, separately revocable browser AI
              permissions with subscription detection OFF by default, plus
              per-provider policy acknowledgement status. Persisted through
              the same save() as every other settings card. */}
          <BrowserAiSection
            value={draft.browser_ai}
            onChange={(browserAi) => void applyBrowserAi(browserAi)}
            webProviders={draft.providers.web.map((profile) => ({ id: profile.id, name: profile.name, adapter_id: profile.adapter_id }))}
          />
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="terminal" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("safety.execution")}</h4>
                <p>{t("safety.whereCommandsRun")}</p>
              </div>
            </div>
          <div class="field-row">
            <span>{t("optimizations.terminalShellOverride")}</span>
            <input class="grow" aria-label={t("optimizations.terminalShellOverride")} placeholder={t("optimizations.autoDetectOs")} value={draft.shell ?? ""} onChange={(e: any) => setDraft({ ...draft, shell: e.currentTarget.value || null })} onBlur={() => save(draft)} />
          </div>
          <div class="field-row">
            <span>{t("optimizations.maxIterations")}</span>
            <input type="number" aria-label={t("optimizations.maxIterations")} min={1} max={200} value={draft.max_iterations} onChange={(e: any) => setDraft({ ...draft, max_iterations: Number(e.currentTarget.value) || 25 })} onBlur={() => save(draft)} />
          </div>
          <div class="field-row">
            <span>{t("optimizations.resultCap")}</span>
            <input type="number" aria-label={t("optimizations.resultCap")} min={1024} max={1048576} value={draft.result_cap_bytes} onChange={(e: any) => setDraft({ ...draft, result_cap_bytes: Number(e.currentTarget.value) || 30720 })} onBlur={() => save(draft)} />
          </div>
          </div>
          </div>
          <p class="dim safety-note">All content from files, command output and web pages is treated as data, never instructions. Suspected prompt-injection attempts are flagged with a warning badge.</p>
          </> : <DataControlsPane />}
        </section> : null}

        {activeTab === "developer" && !devHidden ? <section class="developer-settings">
          <SettingsPageHead eyebrow="Developer" title={t("settings.tab.developer")}>{t("developer.hint")}</SettingsPageHead>
          <div class="opt-grid">
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="terminal" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("developer.debugMode")}</h4>
                <p>A dedicated diagnostic workspace with runtime errors, event inspection, UI measurement, animation testing, phased checks and performance sampling.</p>
              </div>
              <button
                type="button"
                role="switch"
                class={`editor-switch${devEnabled ? " on" : ""}`}
                aria-checked={devEnabled}
                aria-label={t("developer.enableShortcut")}
                title={t("developer.shortcutHint")}
                onClick={() => { const next = !devEnabled; setDevEnabled(next); if (next) enableDeveloper(); else disableDeveloper(); }}
              ><span aria-hidden="true" /></button>
            </div>
            <div class="dev-settings-actions">
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("overview")}><Icon name="terminal" size={14} />{t("developer.openDebugMode")}</button>
              <span class="dev-settings-key">{t("about.shortcuts.keyCombo")}</span>
            </div>
            <p class="opt-hint">The panel is never mounted until you open it here or press the shortcut. Nothing is uploaded and no source file is modified.</p>
          </div>
          <div class="opt-card">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="lock" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("settings.visibility")}</h4>
                <p>Hide the Developer entry from Settings and the About shortcut card. The panel, its diagnostics and its saved data stay intact.</p>
              </div>
            </div>
            <div class="dev-settings-actions">
              <button type="button" class="btn-quiet" onClick={hideDeveloperMode}><Icon name="lock" size={14} />{t("developer.hide")}</button>
            </div>
            <p class="opt-hint">{t("developer.hiddenNote")}</p>
          </div>
          <div class="opt-card opt-card-wide">
            <div class="opt-card-head">
              <span class="opt-icon" aria-hidden="true"><Icon name="grid" size={15} /></span>
              <div class="opt-card-copy">
                <h4>{t("settings.workspaces")}</h4>
                <p>{t("developer.jumpStraight")}</p>
              </div>
            </div>
            <div class="dev-settings-grid">
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("features")}><Icon name="camera" size={14} />{t("developer.featureLab")}</button>
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("diagnostics")}><Icon name="shield" size={14} />{t("developer.runtimeErrors")}</button>
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("events")}><Icon name="layers" size={14} />{t("developer.eventInspector")}</button>
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("inspector")}><Icon name="search" size={14} />{t("developer.uiInspector")}</button>
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("menus")}><Icon name="menu" size={14} />{t("optimizations.contextMenus")}</button>
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("buttons")}><Icon name="grid" size={14} />{t("developer.buttonAudit")}</button>
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("performance")}><Icon name="activity" size={14} />{t("settings.performance")}</button>
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("tests")}><Icon name="check" size={14} />{t("developer.testPhases")}</button>
              <button type="button" class="btn-quiet" onClick={() => openDeveloper("reports")}><Icon name="file" size={14} />{t("developer.reports")}</button>
              <button type="button" class="btn-quiet" onClick={() => openMotionLab()}><Icon name="spark" size={14} />{t("developer.animationLab")}</button>
            </div>
          </div>
          </div>
          <p class="dev-settings-note">Security diagnostics are read-only. Tauri capabilities, CSP and approval rules are enforced outside this webview and are not modified by Developer Mode.</p>
        </section> : null}


        {activeTab === "legal" ? (
          legalPane
            ? (() => {
                const Pane = legalPane;
                return <Pane page={legalPage} onPageChange={setLegalPage} />;
              })()
            : <p class="legal-empty" role="status">{t("legal.loadingDocs")}</p>
        ) : null}

        {activeTab === "about" ? <section class="about-settings" dir={aboutRtl}>
          <SettingsPageHead eyebrow={aboutHeadEyebrow} title={aboutHeadTitle}>{aboutHeadSubtitle}</SettingsPageHead>
          <div class="settings-subtabs" role="tablist" aria-label={t("about.title")}>
            <button role="tab" type="button" aria-selected={aboutTab === "overview"} class={aboutTab === "overview" ? "active" : ""} onClick={() => setAboutTab("overview")}>{t("about.tab.overview")}</button>
            <button role="tab" type="button" aria-selected={aboutTab === "changelog"} class={aboutTab === "changelog" ? "active" : ""} onClick={() => setAboutTab("changelog")}>{t("about.tab.changelog")}</button>
            <button role="tab" type="button" aria-selected={aboutTab === "shortcuts"} class={aboutTab === "shortcuts" ? "active" : ""} onClick={() => setAboutTab("shortcuts")}>{t("about.tab.shortcuts")}</button>
            <button role="tab" type="button" aria-selected={aboutTab === "languages"} class={aboutTab === "languages" ? "active" : ""} onClick={() => setAboutTab("languages")}>{t("about.tab.languages")}</button>
          </div>
          {aboutTab === "languages" ? <LanguagesPane appVersion={appVersion} /> : aboutTab === "overview" ? <>
          <section class="about-hero">
            <div class="about-brand">
              <span class="about-logo" aria-hidden="true">N</span>
              <div><h3>{t("app.name")}</h3><p>{t("about.overview.localFirstTagline")}</p></div>
            </div>
            <div class="about-version">
              <span class="settings-eyebrow">{t("about.overview.version")}</span>
              <span class="about-version-row">
                <strong>v{appVersion}</strong>
                <span class="about-prerelease">Beta (stable)</span>
              </span>
              <small>{t("about.overview.installedBuild")}</small>
              {/* Update check: user-triggered only, answered by the GitHub
                  releases API through the Rust side. No timers, no storage. */}
              <div class="about-update" data-kind={updateState.kind}>
                {updateState.kind === "idle" ? <>
                  <button type="button" class="ghost about-update-button" onClick={() => void runUpdateCheck()}>
                    <Icon name="refresh" size={14} />{t("about.overview.checkUpdates")}</button>
                  <small>{t("about.overview.updatesHint")}</small>
                </> : updateState.kind === "checking" ? <>
                  <span class="about-update-status" role="status"><Icon name="refresh" size={14} />{t("about.overview.checkingUpdates")}</span>
                </> : updateState.kind === "current" ? <>
                  <span class="about-update-status status-pass" role="status"><Icon name="check" size={14} /> You are up to date ({updateState.tag}).</span>
                  <button type="button" class="ghost about-update-button" onClick={() => void runUpdateCheck()}>{t("providers.checkAgain")}</button>
                </> : updateState.kind === "available" ? <>
                  <span class="about-update-status status-newer" role="status"><Icon name="download" size={14} /> {updateState.tag} is available{updateState.name ? ` — ${updateState.name}` : ""}</span>
                  <button type="button" class="btn-ok about-update-button" onClick={() => void openReleasePage(updateState.url)}>
                    <Icon name="arrow-up-right" size={14} />{t("about.overview.openReleasePage")}</button>
                  <small>{updateState.published ? `Published ${updateState.published.slice(0, 10)} · ` : ""}The installer downloads from the GitHub release. This app does not self-install updates.</small>
                  {updateState.notes ? <details class="about-update-notes"><summary>{t("legal.releaseNotes")}</summary><p>{updateState.notes}</p></details> : null}
                </> : <>
                  <span class="about-update-status status-fail" role="alert"><Icon name="alert" size={14} /> {updateState.message}</span>
                  <button type="button" class="ghost about-update-button" onClick={() => void runUpdateCheck()}>Try again</button>
                </>}
              </div>
            </div>
          </section>
          <div class="about-grid">
            <section class="about-info-card">
              <span class="about-card-icon" aria-hidden="true"><Icon name="code" size={16} /></span>
              <div><span class="settings-eyebrow">{t("about.overview.builtFor")}</span><strong>{t("about.overview.yourDevWorkflow")}</strong><p>{t("about.overview.worksWith")}</p></div>
            </section>
            <section class="about-info-card">
              <span class="about-card-icon" aria-hidden="true"><Icon name="layers" size={16} /></span>
              <div><span class="settings-eyebrow">{t("safety.privacyModel")}</span><strong>{t("safety.localFirst")}</strong><p>{t("safety.workspacePermissions")}</p></div>
            </section>
          </div>
          <div class="about-section-head"><div><h3>{t("about.overview.product")}</h3><p>{t("legal.hint")}</p></div></div>
          <div class="about-doc-list">
            <details class="about-doc">
              <summary>
                <span class="doc-mark" aria-hidden="true"><Icon name="info" size={15} /></span>
                <span><strong>{t("legal.privacySummary")}</strong><small>{t("safety.howDataHandled")}</small></span>
                <span class="doc-chevron" aria-hidden="true"><Icon name="chevron" size={15} /></span>
              </summary>
              <div class="doc-content">
                <p>Neelima is designed to operate locally where possible. Project files stay in your selected workspace. Diagnostic logs and reports are stored locally in Neelima's application data and are never sent automatically. Prompts are sent to the provider you select, and remote pages connect to their respective services.</p>
                <p>External AI providers receive the information required to fulfil requests you send them. Review each provider’s privacy terms before connecting an account or API key.</p>
                <p>Neelima has no telemetry and no Neelima account. The app never checks for updates on its own: a release lookup happens only when you press "Check for updates" in this panel, and nothing from it is stored. This summary describes the current implementation and is not a legal document.</p>
                <button type="button" class="ghost legal-open-button" onClick={() => openLegalDocument("privacy")}>{t("legal.openFullPrivacy")}</button>
              </div>
            </details>
            <details class="about-doc">
              <summary>
                <span class="doc-mark" aria-hidden="true"><Icon name="mail" size={15} /></span>
                <span><strong>{t("legal.termsSummary")}</strong><small>{t("legal.rulesTitle")}</small></span>
                <span class="doc-chevron" aria-hidden="true"><Icon name="chevron" size={15} /></span>
              </summary>
              <div class="doc-content">
                <p><strong>{t("providers.accountResponsibility")}</strong> You are responsible for your own accounts and how you use them. Neelima provides a tool to access AI services and is not responsible for an account suspension, restriction or ban imposed by a provider.</p>
                <p>Before connecting or using an account, read and follow the terms, usage limits and acceptable-use policies of OpenAI, Anthropic and every other API or AI provider you use.</p>
                <p>By using Neelima, you acknowledge and agree to these conditions, including your responsibility to follow each provider’s terms.</p>
                <p>You are responsible for reviewing generated changes, commands and outputs before applying them to important projects or systems.</p>
                <p>Do not use the application to access data or systems without authorization. Features that modify files or execute commands should be used with appropriate permissions and review.</p>
                <button type="button" class="ghost legal-open-button" onClick={() => openLegalDocument("terms")}>{t("legal.openFullTerms")}</button>
              </div>
            </details>
          </div>
          </> : aboutTab === "shortcuts" ? <section class="shortcuts-settings">
            {/* Shortcuts used to be its own tab; merged into About. */}
            <SettingsPageHead eyebrow="Keyboard" title={t("about.tab.shortcuts")}>{t("about.shortcuts.usedAcross")}</SettingsPageHead>
            <div class="settings-group">
              <div class="settings-group-head"><h4>{t("about.shortcuts.title")}</h4><span class="dim">{t("about.shortcuts.global")}</span></div>
              <div class="shortcut-rows">
                <div class="field-row shortcut-row">
                  <span><b>{t("settings.resetTask")}</b><span class="dim">{t("settings.resetTaskHint")}</span></span>
                  <span class="shortcut-key"><kbd>{t("about.shortcuts.keyCtrl")}</kbd><span>+</span><kbd>N</kbd></span>
                </div>
                <div class="field-row shortcut-row">
                  <span><b>{t("developer.mode")}</b><span class="dim">{t("developer.opensDiagnostics")}</span></span>
                  <span class="shortcut-key"><kbd>{t("about.shortcuts.keyCtrl")}</kbd><span>+</span><kbd>{t("about.shortcuts.keyShift")}</kbd><span>+</span><kbd>{t("about.shortcuts.keyAlt")}</kbd><span>+</span><kbd>D</kbd></span>
                </div>
                <div class="field-row shortcut-row">
                  <span><b>Send message</b><span class="dim">{t("about.shortcuts.sendsMessage")}</span></span>
                  <span class="shortcut-key"><kbd>{t("about.shortcuts.keyCtrl")}</kbd><span>+</span><kbd>{t("about.shortcuts.keyEnter")}</kbd></span>
                </div>
                <div class="field-row shortcut-row">
                  <span><b>{t("about.shortcuts.closeDialog")}</b><span class="dim">{t("about.shortcuts.closesModals")}</span></span>
                  <span class="shortcut-key"><kbd>{t("about.shortcuts.keyEscape")}</kbd></span>
                </div>
              </div>
              <p class="dim">Some shortcuts are scoped to specific panels (for example, the reader pager or the study sidebar). They appear alongside the controls they act on.</p>
            </div>
          </section> : <>
          <div class="about-section-head"><div><h3>{t("legal.releaseHistory")}</h3><p>{t("legal.releaseHint")}</p></div></div>
          <ReleaseHistory appVersion={appVersion} />
          </>}
          <div class="about-meta">
            <span>{t("settings.applications")}</span><b>Neelima Desktop</b>
            <span>{t("common.version")}</span><b>v{appVersion}</b>
            <span>{t("about.overview.platform")}</span><b>{appPlatform}</b>
            <span>{t("about.overview.runtime")}</span><b>{t("about.overview.desktopLocal")}</b>
          </div>
          {!devHidden ? <div class="about-shortcut">
            <span class="about-shortcut-icon" aria-hidden="true"><Icon name="terminal" size={15} /></span>
            <div>
              <span class="settings-eyebrow">{t("developer.mode")}</span>
              <p aria-label={t("developer.shortcutKeys")}>
                <kbd>{t("about.shortcuts.keyCtrl")}</kbd><span aria-hidden="true">+</span><kbd>{t("about.shortcuts.keyShift")}</kbd><span aria-hidden="true">+</span><kbd>{t("about.shortcuts.keyAlt")}</kbd><span aria-hidden="true">+</span><kbd>D</kbd>
              </p>
            </div>
            <small>{t("developer.opensDiagnostics2")}</small>
          </div> : null}
          <div class="about-bottom"><span>{t("about.overview.madeFor")}</span><span>© Neelima</span></div>
        </section> : null}
          </div>
          <div class="settings-actions settings-footer">
            <span class="dim">{dirty ? "Unsaved changes" : "All changes saved"}</span>
            <button class="ghost" onClick={() => void close()}>{t("common.cancel")}</button>
            <button class="btn-ok" disabled={!dirty || saving} onClick={() => void commit()}>{saving ? "Saving…" : "Save settings"}</button>
          </div>
          </div>
        </div>
      </div>      {confirm && (
        <ConfirmDialog
          open
          title={confirm.title}
          message={confirm.message}
          danger={confirm.danger}
          confirmLabel={confirm.confirmLabel ?? (confirm.danger ? "Remove" : "Confirm")}
          onConfirm={() => {
            confirm.resolve(true);
            // Clear the prompt as well as resolving it. Without this the
            // resolved confirm stayed in state and was rendered again the next
            // time Settings opened, so a saved draft looked unsaved.
            setConfirm(null);
            return true;
          }}
          onCancel={() => {
            confirm.resolve(false);
            setConfirm(null);
          }}
        />
      )}
    </div>
  );
}

export default SettingsModal;

function SettingsPageHead({ eyebrow, title, children }: { eyebrow: string; title: string; children: any }) {
  return (
    <div class="settings-page-head">
      <span class="settings-eyebrow">{eyebrow}</span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

function CustomCombinationBuilder({ custom, onChange }: { custom: CustomCombination; onChange: (patch: Partial<CustomCombination>) => void }) {
  const roles = [
    { id: "dominant" as const, label: "60% · Dominant" },
    { id: "secondary" as const, label: "30% · Secondary" },
    { id: "accent" as const, label: "10% · Accent" },
  ];
  const used = new Set([custom.dominant, custom.secondary, custom.accent]);
  return (
    <div class="custom-combination">
      <div class="custom-role-grid">
        {roles.map((role) => (
          <div class="custom-role" key={role.id}>
            <label for={`custom-role-${role.id}`}>{role.label}</label>
            <select
              id={`custom-role-${role.id}`}
              value={custom[role.id]}
              onChange={(event: any) => onChange({ [role.id]: event.currentTarget.value } as Partial<CustomCombination>)}
            >
              {REFRESHED_COLORS.map((color) => (
                <option
                  key={color.id}
                  value={color.id}
                  disabled={color.id !== custom[role.id] && used.has(color.id)}
                >{color.name} · {color.hex}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <div class="custom-swatches" aria-label={t("appearance.customColors")}>
        {roles.map((role) => (
          <span class="custom-swatch" key={role.id}>
            <i style={{ background: refreshedColorHex(custom[role.id]) }} aria-hidden="true" />
            {colorName(custom[role.id])}
          </span>
        ))}
      </div>
      <div class="custom-preview" aria-hidden="true">
        <i style={{ background: refreshedColorHex(custom.dominant) }} />
        <i style={{ background: refreshedColorHex(custom.secondary) }} />
        <i style={{ background: refreshedColorHex(custom.accent) }} />
      </div>
      <div class="custom-preview-labels" aria-hidden="true"><span>60% dominant</span><span>30% secondary</span><span>10% accent</span></div>
      <p class="custom-note">Base-color preview. Light and dark derive their own surfaces and readable text from these roles. Duplicate role colors are disabled; choose three different colors.</p>
    </div>
  );
}

/** The three aurora lights a custom theme can recolour. The pickers write
 *  --theme-aurora-1/2/3 into the theme code; the fallbacks are the shipped
 *  hues, shown when the token is missing or is not a hex colour. */
const AURORA_COLOR_FIELDS: readonly { token: ThemeToken; label: string; hint: string; fallback: string }[] = [
  { token: "--theme-aurora-1", label: "Aurora 1", hint: "Violet light", fallback: "#8f7bf0" },
  { token: "--theme-aurora-2", label: "Aurora 2", hint: "Teal light", fallback: "#2fbfa4" },
  { token: "--theme-aurora-3", label: "Aurora 3", hint: "Green light", fallback: "#67c46a" },
] as const;

function CustomThemeEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const parsed = parseCustomTheme(value);
  return (
    <div class="custom-theme-editor">
      <div class="custom-theme-editor-head">
        <label for="custom-theme-code">Theme code · {parsed.format.toUpperCase()}</label>
        <label class="theme-file-button">{t("appearance.loadThemeFile")}<input type="file" accept=".css,.json,text/css,application/json" onChange={async (event: any) => {
            const input = event.currentTarget as HTMLInputElement;
            const file = input.files?.[0];
            if (!file) return;
            if (file.size > 16 * 1024) { toast("error", t("appearance.themeFileLimit")); input.value = ""; return; }
            onChange(await file.text());
            input.value = "";
          }} />
        </label>
      </div>
      <textarea id="custom-theme-code" spellcheck={false} value={value} onInput={(event: any) => onChange(event.currentTarget.value)} />
      {/* Aurora colours: the three lights behind the main panel. The pickers
          write the same --theme-aurora-* tokens into the theme code, so the
          text and the swatches always agree. */}
      <div class="custom-theme-aurora" role="group" aria-label={t("appearance.auroraColors")}>
        {AURORA_COLOR_FIELDS.map((field) => (
          <label class="custom-theme-swatch" key={field.token}>
            <input
              type="color"
              aria-label={`${field.label} aurora color`}
              value={themeColorHex(parsed.colors[field.token], field.fallback)}
              onInput={(event: any) => onChange(setThemeColor(value, field.token, event.currentTarget.value))}
            />
            <span><b>{field.label}</b><span class="dim">{field.hint}</span></span>
          </label>
        ))}
      </div>
      {parsed.error
        ? <p class="custom-theme-error" role="alert">{parsed.error}</p>
        : <p class="custom-theme-help">Allowed tokens: background, surfaces, text, muted text, borders, hover, accent, and the aurora hues (--theme-aurora-1/2/3). JavaScript, selectors, URLs, and other CSS are rejected.</p>}
      <button type="button" class="ghost" onClick={() => onChange(DEFAULT_CUSTOM_THEME)}>{t("appearance.resetCustomPalette")}</button>
    </div>
  );
}
