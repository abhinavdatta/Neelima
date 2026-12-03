// Settings: connect providers (web accounts, official API keys, Ollama,
// LM Studio), permission mode, hotkey, shell, limits. Non-secret settings are
// plain JSON; API keys live in the separate DPAPI-sealed credential store.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import type { AppearanceSettings, ColorPalette, CustomCombination, GlassMaterial, GlowIntensity, Settings, ThemeStyle } from "../types";
import { Icon } from "./Icon";
import { loadLiquidGlassElement } from "../liquidGlass";
import { DEFAULT_CUSTOM_THEME, parseCustomTheme } from "../theme";
import { THEME_PRESETS, activePreset, presetThemeJson, swatchColors } from "../themePresets";
import {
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
  withCombination,
  withCosmicPreset,
  withCustomCombination,
  withGlow,
  withPalette,
  withThemeMode,
} from "../appearance";
import { SkillsPanel } from "./SkillsPanel";
import { ApiProvidersPane } from "./ApiProvidersPane";
import type { LegalPageId } from "../legal/legal";
import { ConfirmDialog } from "./ui";
import { trapTab } from "../focusTrap";
import { isThemeStyleAvailable, normalizeThemeStyle, storedThemeStyleIsUnavailable, THEME_STYLE_OPTIONS, WALLPAPER_ADAPTIVE_THEME_STYLES } from "../themeStyle";

// SEC-002: automatic project context is opt-in. A missing setting must never
// read as enabled in the UI either, even before the backend snapshot arrives.
const DEFAULT_CONTEXT = { enabled: false, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 };

export function SettingsModal({ wallpaperColor }: { wallpaperColor?: string | null } = {}) {
  const s = useStore();
  const [draft, setDraft] = useState<Settings | null>(s.settings);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newAdapter, setNewAdapter] = useState("");
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState("appearance");
  const [appearanceSubTab, setAppearanceSubTab] = useState<"mode" | "themes">("mode");
  const [previewingTheme, setPreviewingTheme] = useState<ThemeStyle | null>(null);
  const [providerSubTab, setProviderSubTab] = useState<"browser" | "api">("browser");
  const [aboutTab, setAboutTab] = useState<"overview" | "changelog">("overview");
  const [legalPage, setLegalPage] = useState<LegalPageId>("terms");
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
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string; danger?: boolean; confirmLabel?: string } | null>(null);
  const ask = (title: string, message: string, danger?: boolean, confirmLabel?: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message, danger, confirmLabel }));
  // Escape must close the confirmation first, not stack a second one behind it.
  const confirmOpen = useRef(false);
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
  const dirty = !!draft && !!s.settings && JSON.stringify(draft) !== JSON.stringify(s.settings);
  const restoreSavedThemeStyle = () => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.style = normalizeThemeStyle(s.settings?.theme_style);
      document.documentElement.dataset.glassMaterial = s.settings?.glass_material || "standard";
    }
    setPreviewingTheme(null);
  };
  const previewThemeStyle = (style: ThemeStyle) => {
    if (style === "liquid_glass") void loadLiquidGlassElement().catch((error) => console.warn("Liquid Glass refraction could not load; using the CSS fallback.", error));
    if (typeof document !== "undefined") document.documentElement.dataset.style = style;
    setPreviewingTheme(style);
  };
  const chooseThemeStyle = (style: ThemeStyle) => {
    setDraft((current) => current ? { ...current, theme_style: style } : current);
    previewThemeStyle(style);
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
    setActiveTab("appearance");
    setAppearanceSubTab("mode");
    restoreFocus.current = document.activeElement as HTMLElement | null;
    document.getElementById("settings-tab-appearance")?.focus();
    return () => {
      const target = restoreFocus.current;
      restoreFocus.current = null;
      queueMicrotask(() => target?.focus?.());
    };
  }, [s.settingsOpen]);
  useEffect(() => {
    if (previewingTheme && s.settingsOpen && typeof document !== "undefined") {
      document.documentElement.dataset.style = previewingTheme;
    }
  }, [previewingTheme, s.settingsOpen, s.settings?.theme, s.settings?.appearance]);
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
  }, [draft?.appearance, draft?.theme, previewingTheme, s.settingsOpen, wallpaperColor, s.settings?.theme, s.settings?.theme_style, s.settings?.appearance, s.settings?.custom_theme]);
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
  const appearance: AppearanceSettings = normalizeAppearance(draft.appearance);
  // The rendered style, not the raw stored id: a withdrawn style must not
  // expose controls that belong to an interface the user is not seeing.
  const renderedThemeStyle = normalizeThemeStyle(draft.theme_style);
  const wallpaperAdaptiveTheme = (WALLPAPER_ADAPTIVE_THEME_STYLES as readonly string[]).includes(renderedThemeStyle);
  const unavailableSavedStyle = storedThemeStyleIsUnavailable(draft.theme_style);
  const chooseGlassMaterial = (glass_material: GlassMaterial) => save({ ...draft, glass_material });
  // A preset is stored as a custom palette, so the picker has to compare the
  // palette itself rather than the theme name.
  const chosenPreset = draft.theme === "custom" ? activePreset(draft.custom_theme) : null;
  const chooseTheme = (theme: Settings["theme"]) =>
    save(withThemeMode({ ...draft, custom_theme: draft.custom_theme || DEFAULT_CUSTOM_THEME }, theme));
  const choosePreset = (id: string) => {
    const preset = THEME_PRESETS.find((item) => item.id === id);
    if (preset) save(withCosmicPreset(draft, presetThemeJson(preset)));
  };
  const choosePalette = (palette: ColorPalette) => save(withPalette(draft, palette));
  const chooseCombination = (combination: string) => save(withCombination(draft, combination));
  const chooseGlow = (glow: GlowIntensity) => save(withGlow(draft, glow));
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
        toast("success", "Wallpaper colors sampled from the image.");
      } finally { URL.revokeObjectURL(source); }
    } catch (error) { toast("error", `Could not sample wallpaper colors: ${String(error)}`); }
  };
  const updateCustomCombination = (patch: Partial<CustomCombination>) => {
    const next = { ...appearance.custom, ...patch };
    if (!isValidCustomCombination(next)) {
      toast("warn", "Choose three different Refreshed Colors for the custom combination.");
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
      setPreviewingTheme(null);
      const providers = await cmd.providersList();
      setState({ providers });
      toast("success", "Settings saved.");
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
      if (!name || !url || !adapter) { toast("warn", "Name, URL and adapter are required."); return; }
    }
    if (preset) {
      // A preset must match its bundled adapter; these ship built-in.
      const ok = s.adapters.some((a: any) => a.id === adapter);
      if (!ok) { toast("error", `Adapter "${adapter}" not found — is the adapters dir set up?`); return; }
    }
    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch { toast("error", "Enter a valid HTTPS URL."); return; }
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

  const settingsTabs = [
    { id: "appearance", label: "Appearance", icon: "spark" },
    { id: "providers", label: "Providers", icon: "grid" },
    { id: "models", label: "Local models", icon: "terminal" },
    { id: "context", label: "Context", icon: "layers" },
    { id: "skills", label: "Skills", icon: "code" },
    { id: "safety", label: "Safety", icon: "shield" },
    { id: "legal", label: "Legal & Open Source", icon: "file" },
    { id: "about", label: "About", icon: "info" },
  ] as const;

  const openLegalDocument = (page: LegalPageId) => {
    setLegalPage(page);
    setActiveTab("legal");
  };

  const activeTabLabel = settingsTabs.find((tab) => tab.id === activeTab)?.label ?? "Settings";
  const appVersion = appInfo?.version || "0.6.19";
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
              <span class="settings-kicker">PREFERENCES</span>
              <h2 id="settings-title">Settings</h2>
              <p>Configure how Neelima works.</p>
            </div>
            <nav class="settings-nav" role="tablist" aria-label="Settings categories" onKeyDown={moveTab}>
            {settingsTabs.map((tab) => (
              <button
                id={`settings-tab-${tab.id}`}
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-label={tab.label}
                aria-controls="settings-panel"
                tabIndex={activeTab === tab.id ? 0 : -1}
                class={activeTab === tab.id ? "active" : ""}
                onClick={() => setActiveTab(tab.id)}
              ><Icon name={tab.icon} size={17} /><span>{tab.label}</span>{tab.id === "providers" && (draft.providers.web.length + (draft.providers.api?.length ?? 0)) > 0 ? <small>{draft.providers.web.length + (draft.providers.api?.length ?? 0)}</small> : null}</button>
            ))}
            </nav>
            <div class="settings-local-note"><span aria-hidden="true">●</span> Settings are stored locally</div>
          </aside>
          <div class="settings-main">
            <div class="settings-topline">
              <span>Preferences <b>/</b> {activeTabLabel}</span>
              <button class="ghost icon-button settings-close" aria-label="Close Settings" onClick={close}><Icon name="close" /></button>
            </div>
          <div id="settings-panel" class="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${activeTab}`} tabIndex={0}>
        {activeTab === "appearance" ? <section class="appearance-settings">
          <SettingsPageHead eyebrow="Interface" title="Appearance">Choose the look and feel of Neelima.</SettingsPageHead>
          <div class="appearance-subtabs" role="tablist" aria-label="Appearance settings">
            <button type="button" role="tab" aria-selected={appearanceSubTab === "mode"} class={appearanceSubTab === "mode" ? "active" : ""} onClick={() => setAppearanceSubTab("mode")}>Mode</button>
            <button type="button" role="tab" aria-selected={appearanceSubTab === "themes"} class={appearanceSubTab === "themes" ? "active" : ""} onClick={() => setAppearanceSubTab("themes")}>Themes</button>
          </div>
          {appearanceSubTab === "mode" ? <div class="appearance-mode-panel" role="tabpanel">
          {/* Two stacked sections: the base mode (cards) first, then the
              preset palette row. They stay separate because they answer
              different questions — white/dark/black/system is the canvas,
              a preset is the paint on top of it. */}
          <div class="settings-block">
            <div class="settings-copy"><h4>Mode</h4><p>Choose the base scheme for the whole app.</p></div>
            <div class="theme-options" role="group" aria-label="Theme mode">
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
                    title="Custom palette"
                    aria-pressed={draft.theme === "custom"}
                    onClick={() => chooseTheme("custom")}
                  >
                    <span class="theme-preview" style={preview ? { background: preview.bg, borderColor: preview.frame } : undefined} aria-hidden="true">
                      <i style={preview ? { background: preview.rail } : undefined} />
                      <i style={preview ? { background: preview.surface } : undefined} />
                      <i style={preview ? { background: preview.accent } : undefined} />
                    </span>
                    <span class="theme-option-label">Custom</span>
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

          <div class="settings-block">
            <div class="settings-copy"><h4>Color palette</h4><p>Choose a semantic palette. This is independent of the mode above, so Refreshed Colors works in Light, Dark, Pure dark, System and Custom.</p></div>
            <div>
              <div class="palette-options" role="group" aria-label="Color palette">
                <button
                  type="button"
                  class={`palette-option palette-option-cosmic ${appearance.palette === "cosmic" ? "selected" : ""}`}
                  aria-pressed={appearance.palette === "cosmic"}
                  onClick={() => choosePalette("cosmic")}
                >
                  <span class="palette-swatch" aria-hidden="true" />
                  <span class="palette-option-copy"><b>Cosmic Glass</b><span>The existing emerald-on-porcelain themes.</span></span>
                </button>
                <button
                  type="button"
                  class={`palette-option palette-option-refreshed ${appearance.palette === "refreshed" ? "selected" : ""}`}
                  aria-pressed={appearance.palette === "refreshed"}
                  onClick={() => choosePalette("refreshed")}
                >
                  <span class="palette-swatch" aria-hidden="true" />
                  <span class="palette-option-copy"><b>Refreshed Colors</b><span>Tanzanite, Lilac and Gilded with eight curated combinations.</span></span>
                </button>
              </div>
              {draft.theme === "custom" && appearance.palette === "refreshed" ? <p class="palette-option-note">Refreshed Colors is painting this Custom-mode window on its dark derivation. Switch to Cosmic Glass to return to your custom theme tokens; the custom theme text is preserved either way.</p> : null}
              {draft.theme === "custom" ? null : <p class="palette-option-note">This choice changes the palette only — it never resets your Light, Dark, Pure dark, System or Custom mode.</p>}
            </div>
          </div>

          {appearance.palette === "refreshed" ? <div class="settings-block">
            <div class="settings-copy"><h4>Color combination</h4><p>Approximate 60 / 30 / 10 roles: dominant surfaces, secondary containers, accent emphasis.</p></div>
            <div>
              <div class="combination-grid" role="group" aria-label="Refreshed Colors combinations">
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
                  <span class="combination-meta"><b>Custom combination</b><span>60 / 30 / 10</span></span>
                  <span class="combination-roles">Choose any three colors. Duplicate roles are blocked.</span>
                </button>
              </div>
              {appearance.combination === CUSTOM_COMBINATION_ID ? <CustomCombinationBuilder custom={appearance.custom} onChange={updateCustomCombination} /> : <p class="palette-option-note">Current: {selectedCombination.name} — {colorName(selectedCombination.dominant)} dominant, {colorName(selectedCombination.secondary)} secondary, {colorName(selectedCombination.accent)} accent.</p>}
            </div>
          </div> : null}

          <div class="settings-block">
            <div class="settings-copy"><h4>Glow effects</h4><p>A separate visual layer. Off keeps the palette unchanged; glow never replaces focus, selection or status indicators.</p></div>
            <div>
              <div class="glow-options" role="group" aria-label="Glow effects">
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

          {draft.theme === "custom" && appearance.palette === "cosmic" ? <div class="settings-block">
            <div class="settings-copy"><h4>Cosmic Glass presets</h4><p>Start from a preset swatch, or open the custom palette below.</p></div>
            <div class="theme-picker">
              <div class="theme-picker-head">
                <span class="theme-picker-label">Presets</span>
                <button
                  type="button"
                  class="theme-restore"
                  onClick={() => save({
                    ...withThemeMode({ ...draft, custom_theme: DEFAULT_CUSTOM_THEME }, "dark"),
                    appearance: { ...DEFAULT_APPEARANCE },
                  })}
                >
                  <Icon name="refresh" size={13} /> Restore default
                </button>
              </div>
              <div class="theme-swatches" role="group" aria-label="Colour theme presets">
                {THEME_PRESETS.map((preset) => {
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
                <button
                  type="button"
                  class={`theme-swatch theme-swatch-custom ${draft.theme === "custom" && !chosenPreset ? "selected" : ""}`}
                  title="Custom palette"
                  aria-label="Custom palette"
                  aria-pressed={draft.theme === "custom" && !chosenPreset}
                  onClick={() => chooseTheme("custom")}
                ><span aria-hidden="true">+</span></button>
              </div>
              <p class="theme-picker-note">
                {chosenPreset
                  ? `${chosenPreset.name} preset — edit the palette below to make it your own.`
                  : draft.theme === "custom"
                    ? "Custom palette — edit the tokens below."
                    : "Presets install as a custom palette, so the mode above stays the canvas."}
              </p>
            </div>
          </div> : null}
          {draft.theme === "custom" ? <div class="settings-block">
            <div class="settings-copy"><h4>Custom palette</h4><p>Define a palette with CSS variables or JSON. These tokens are in control whenever Custom mode uses Cosmic Glass.</p></div>
            <CustomThemeEditor
              value={draft.custom_theme || DEFAULT_CUSTOM_THEME}
              onChange={(custom_theme) => save({ ...draft, custom_theme })}
            />
          </div> : null}
          </div> : <div class="theme-style-panel" role="tabpanel">
            <div class="settings-copy"><h4>Visual theme</h4><p>Choose a design language independently of System, Light, Dark, Pure dark, or Custom mode. Save settings to keep the choice after restarting.</p></div>
            {unavailableSavedStyle ? <p class="theme-picker-note" role="status">Material UI and Minimalistic Aero are not available in this build. Your saved choice is kept and falls back to Original Neelima UI; it returns if those styles are re-enabled.</p> : null}
            <div class="theme-style-grid">
              {THEME_STYLE_OPTIONS.map((option) => {
                const selected = normalizeThemeStyle(draft.theme_style) === option.id;
                const active = normalizeThemeStyle(s.settings?.theme_style) === option.id;
                const previewTheme = draft.theme === "system" ? (window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light") : draft.theme === "pure_dark" || draft.theme === "custom" ? "dark" : draft.theme;
                return <article key={option.id} class={`theme-style-card ${selected ? "selected" : ""}`}>
                  <div class="theme-style-preview" data-style={option.id} data-theme={previewTheme} aria-label={`${option.name} application preview`}>
                    <img src="/theme-demo.png" alt="Neelima app demonstration" loading="lazy" />
                    <div class="theme-style-demo-chat" aria-hidden="true">
                      <div class="theme-style-demo-assistant"><b>NEELIMA</b><span>I reviewed the workspace and found a clear next step.</span></div>
                      <div class="theme-style-demo-user">Show me the changes</div>
                    </div>
                  </div>
                  <div class="theme-style-card-copy"><div><h4>{option.name}</h4><p>{option.description}</p></div>{active ? <span class="theme-style-active">Active</span> : null}</div>
                  <div class="theme-style-actions">
                    <button type="button" onClick={() => previewThemeStyle(option.id)}>{previewingTheme === option.id ? "Previewing" : "Preview"}</button>
                    <button type="button" class="settings-primary-button" aria-pressed={selected} onClick={() => chooseThemeStyle(option.id)}>{selected ? "Selected" : "Use this theme"}</button>
                  </div>
                </article>;
              })}
            </div>
            {isThemeStyleAvailable("liquid_glass") && draft.theme_style === "liquid_glass" ? <div class="settings-block glass-material-block">
              <div class="settings-copy"><h4>Material intensity</h4><p>Choose how much translucency and blur Minimalistic Aero uses. Opaque keeps the same layout with solid surfaces.</p></div>
              <div class="glass-material-options" role="group" aria-label="Minimalistic Aero material intensity">
                {([
                  { id: "standard" as const, label: "Standard", description: "Balanced blur and translucency" },
                  { id: "reduced" as const, label: "Reduced", description: "Less blur and transparency" },
                  { id: "opaque" as const, label: "Opaque", description: "Solid surfaces, no blur" },
                ]).map((material) => <button type="button" class={`glass-material-option ${draft.glass_material === material.id || (!draft.glass_material && material.id === "standard") ? "selected" : ""}`} aria-pressed={(draft.glass_material || "standard") === material.id} onClick={() => chooseGlassMaterial(material.id)}>
                  <b>{material.label}</b><span>{material.description}</span>
                </button>)}
              </div>
            </div> : null}
            {wallpaperAdaptiveTheme ? <div class="settings-block wallpaper-color-block">
              <div class="settings-copy"><h4>Wallpaper colors</h4><p>Mocked Material You follows the current wallpaper automatically on supported desktops. Choose an image to sample its colors locally on other platforms; the image itself is not saved.</p></div>
              <div class="wallpaper-color-controls">
                <label class="settings-secondary-button wallpaper-image-label" for="material-you-wallpaper-image">Choose wallpaper image</label>
                <input id="material-you-wallpaper-image" class="wallpaper-image-input" type="file" accept="image/png,image/jpeg,image/webp,image/avif" onChange={(event) => { const input = event.currentTarget; void sampleWallpaper(input.files?.[0]); input.value = ""; }} />
                {appearance.wallpaper_color ? <><span class="wallpaper-color-swatch" style={{ background: appearance.wallpaper_color }} aria-label={`Sampled wallpaper color ${appearance.wallpaper_color}`} /><span class="wallpaper-color-value">Image seed · {appearance.wallpaper_color}</span><button type="button" class="wallpaper-reset" onClick={() => save({ ...draft, appearance: { ...appearance, wallpaper_color: null } })}>Reset</button></> : wallpaperColor ? <><span class="wallpaper-color-swatch" style={{ background: wallpaperColor }} aria-label={`Current wallpaper color ${wallpaperColor}`} /><span class="wallpaper-color-value">Following wallpaper · {wallpaperColor}</span></> : <span class="wallpaper-color-value">Choose an image if automatic wallpaper colors are unavailable.</span>}
              </div>
            </div> : null}
            <p class="theme-picker-note">Preview changes only the temporary appearance. “Use this theme” changes the unsaved selection; Save settings persists it.</p>
          </div>}
        </section> : null}

        {activeTab === "providers" ? <section>
          <SettingsPageHead eyebrow="Model connections" title="Providers">Manage browser-backed provider sessions and API connections.</SettingsPageHead>
          <div class="settings-subtabs" role="tablist" aria-label="Provider type">
            <button role="tab" type="button" aria-selected={providerSubTab === "browser"} class={providerSubTab === "browser" ? "active" : ""} onClick={() => setProviderSubTab("browser")}>Provider sessions</button>
            <button role="tab" type="button" aria-selected={providerSubTab === "api"} class={providerSubTab === "api" ? "active" : ""} onClick={() => setProviderSubTab("api")}>API providers</button>
          </div>
          {providerSubTab === "browser" ? <>
          <div class="settings-section-title"><h4>Provider sessions</h4><p>Browser sign-in sessions used by supported web providers. Provider windows are only for sign-in; sign-in does not grant API access.</p></div>
          <div class="settings-card">
          {draft.providers.web.length > 0 ? (
            <div class="settings-group-head"><h4>Connected</h4><span class="dim">{draft.providers.web.length} configured</span></div>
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
                  if (dirty) { toast("warn", "Save or cancel your draft changes before opening this provider."); return; }
                  setState({ providerSelected: `web:${p.id}`, view: "provider", settingsOpen: false });
                }}>Sign in</button>
                <div class="danger-actions">
                  <button class="ghost danger" onClick={async () => {
                    if (!(await ask(`Remove ${p.name}?`, `Remove ${p.name} from Neelima's provider list? Its saved browser session data will remain in app data.`, true, "Remove"))) return;
                    save({ ...draft, providers: { ...draft.providers, web: draft.providers.web.filter((x) => x.id !== p.id) } });
                  }}>Remove</button>
                  <button class="ghost danger" disabled={dirty} title={dirty ? "Save or cancel Settings changes first" : "Delete this provider's saved sign-in data"} onClick={async () => {
                    if (!(await ask(`Clear sign-in data for ${p.name}?`, `Clear the saved sign-in data for ${p.name}? You will need to sign in again.`, true, "Clear data"))) return;
                    try { await cmd.providerClearSession(p.id); toast("success", `${p.name} sign-in data cleared.`); }
                    catch (e) { toast("error", `Could not clear sign-in data: ${String(e)}`); }
                  }}>Clear sign-in data</button>
                </div>
              </div>
            </div>
          ))}
          {!adding ? (
            <>
            <div class="settings-group-head settings-group-head-split"><h4>Add a provider</h4></div>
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
            <button class="ghost inline-icon-button" onClick={() => setAdding(true)}><Icon name="add" size={16} /> Connect another (custom URL / adapter)</button>
            </>
          ) : (
            <div class="add-form">
              <input aria-label="Provider display name" placeholder="Display name (e.g. ChatGPT)" value={newName} onInput={(e: any) => setNewName(e.currentTarget.value)} />
              <input aria-label="Provider chat URL" placeholder="Chat URL (HTTPS on adapter's allowed domain)" value={newUrl} onInput={(e: any) => setNewUrl(e.currentTarget.value)} />
              <select aria-label="Provider adapter" value={newAdapter} onChange={(e: any) => setNewAdapter(e.currentTarget.value)}>
                <option value="">Choose adapter…</option>
                {s.adapters.map((a) => <option value={a.id} key={a.id}>{a.name}</option>)}
              </select>
              <div class="row-item">
                <button class="btn-ok" onClick={() => addWebProvider()}>Add</button>
                <button class="ghost" onClick={() => setAdding(false)}>Cancel</button>
                <span class="dim">The URL must stay within the selected adapter's allowed HTTPS domain. No suitable adapter? Use Marketplace → Create with Inspector.</span>
              </div>
            </div>
          )}
          </div>
          </> : <ApiProvidersPane disabled={dirty} />}
        </section> : null}

        {activeTab === "models" ? <section>
          <SettingsPageHead eyebrow="On-device inference" title="Local models">Neelima talks to model servers over localhost. Start the server, save its URL, then test the connection to load its models.</SettingsPageHead>
          <div class="settings-group">
            <div class="settings-group-head"><h4>Ollama</h4><span class="dim">http://localhost:11434</span></div>
            <div class="field-row">
              <span>Endpoint</span>
              <div class="field-controls">
                <input class="grow" aria-label="Ollama URL" placeholder="http://localhost:11434" value={draft.providers.ollama?.url ?? ""}
                  onInput={(e: any) => setDraft({ ...draft, providers: { ...draft.providers, ollama: { ...draft.providers.ollama, url: e.currentTarget.value, model: draft.providers.ollama?.model ?? null } } })}
                  onBlur={() => void save(draft)} onKeyDown={(e: KeyboardEvent) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />
                <select aria-label="Ollama model" value={draft.providers.ollama?.model ?? ""}
                  onChange={(e: any) => save({ ...draft, providers: { ...draft.providers, ollama: { ...draft.providers.ollama, url: draft.providers.ollama?.url ?? "http://localhost:11434", model: e.currentTarget.value || null } } })}>
                  <option value="">model…</option>
                  {localModels.ollama.map((m) => <option key={m}>{m}</option>)}
                </select>
                <button class="ghost" disabled={!!s.settings && (draft.providers.ollama?.url || "http://localhost:11434") !== (s.settings.providers.ollama?.url || "http://localhost:11434")} onClick={() => void testLocal("ollama")}>Test</button>
                {((draft.providers.ollama?.url || "http://localhost:11434") !== (s.settings?.providers.ollama?.url || "http://localhost:11434")) && (
                  <small class="local-status dim">Save the URL before testing this connection.</small>
                )}
                {localStatus.ollama ? <small class="local-status">{localStatus.ollama}</small> : null}
              </div>
            </div>
            <div class="field-row">
              <span>Context window</span>
              <div class="field-controls">
                <input type="number" aria-label="Ollama context window (tokens)" min={1} max={1048576} step={1}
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
              <span>Temperature</span>
              <div class="field-controls">
                <input type="number" aria-label="Ollama temperature" min={0} max={2} step={0.1}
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
              <span>Reply timeout</span>
              <div class="field-controls">
                <input type="number" aria-label="Ollama reply timeout (seconds)" min={10} max={3600} step={10}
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
          <div class="settings-group">
            <div class="settings-group-head"><h4>LM Studio</h4><span class="dim">http://localhost:1234</span></div>
            <div class="field-row">
              <span>Endpoint</span>
              <div class="field-controls">
                <input class="grow" aria-label="LM Studio URL" placeholder="http://localhost:1234" value={draft.providers.lmstudio?.url ?? ""}
                  onInput={(e: any) => setDraft({ ...draft, providers: { ...draft.providers, lmstudio: { ...draft.providers.lmstudio, url: e.currentTarget.value, model: draft.providers.lmstudio?.model ?? null } } })}
                  onBlur={() => void save(draft)} onKeyDown={(e: KeyboardEvent) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />
                <select aria-label="LM Studio model" value={draft.providers.lmstudio?.model ?? ""}
                  onChange={(e: any) => save({ ...draft, providers: { ...draft.providers, lmstudio: { ...draft.providers.lmstudio, url: draft.providers.lmstudio?.url ?? "http://localhost:1234", model: e.currentTarget.value || null } } })}>
                  <option value="">model…</option>
                  {localModels.lmstudio.map((m) => <option key={m}>{m}</option>)}
                </select>
                <button class="ghost" disabled={!!s.settings && (draft.providers.lmstudio?.url || "http://localhost:1234") !== (s.settings.providers.lmstudio?.url || "http://localhost:1234")} onClick={() => void testLocal("lmstudio")}>Test</button>
                {((draft.providers.lmstudio?.url || "http://localhost:1234") !== (s.settings?.providers.lmstudio?.url || "http://localhost:1234")) && (
                  <small class="local-status dim">Save the URL before testing this connection.</small>
                )}
                {localStatus.lmstudio ? <small class="local-status">{localStatus.lmstudio}</small> : null}
              </div>
            </div>
            <div class="field-row">
              <span>Reply timeout</span>
              <div class="field-controls">
                <input type="number" aria-label="LM Studio reply timeout (seconds)" min={10} max={3600} step={10}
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
        </section> : null}

        {activeTab === "context" ? <section>
          <SettingsPageHead eyebrow="Workspace input" title="Context">Before a task is sent, Neelima matches your prompt against workspace file names and text locally and attaches the best files. No embeddings, no network, no index file. These limits decide how much may be attached. Credential files and files that look like they contain secrets are always skipped, and an external provider is only sent context after you confirm the exact excerpts.</SettingsPageHead>
          <div class="settings-group">
          <div class="settings-group-head"><h4>Budget</h4><span class="dim">tokens per task</span></div>
          <div class="field-row">
            <b>Browser providers</b>
            <div class="field-controls">
              <input type="number" aria-label="Browser provider context budget" min={256} max={32000} step={250}
                value={draft.context?.web_budget_tokens ?? DEFAULT_CONTEXT.web_budget_tokens}
                onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), web_budget_tokens: Math.min(32000, Math.max(256, Number(e.currentTarget.value) || DEFAULT_CONTEXT.web_budget_tokens)) } })} />
              <span class="dim">tokens</span>
            </div>
          </div>
          <div class="field-row">
            <b>Local models</b>
            <div class="field-controls">
              <input type="number" aria-label="Local model context budget" min={256} max={32000} step={250}
                value={draft.context?.local_budget_tokens ?? DEFAULT_CONTEXT.local_budget_tokens}
                onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), local_budget_tokens: Math.min(32000, Math.max(256, Number(e.currentTarget.value) || DEFAULT_CONTEXT.local_budget_tokens)) } })} />
              <span class="dim">tokens</span>
            </div>
          </div>
          <div class="field-row">
            <span>Maximum files per prompt</span>
            <input type="number" aria-label="Maximum files per prompt" min={1} max={24} step={1}
              value={draft.context?.max_files ?? DEFAULT_CONTEXT.max_files}
              onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), max_files: Math.min(24, Math.max(1, Number(e.currentTarget.value) || DEFAULT_CONTEXT.max_files)) } })} />
          </div>
          </div>
          <div class="settings-group">
          <div class="settings-group-head"><h4>Defaults</h4></div>
          <div class="field-row">
            <label>
              <input type="checkbox" checked={draft.context?.enabled ?? DEFAULT_CONTEXT.enabled}
                onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), enabled: e.currentTarget.checked } })} /> Attach project context by default (can be changed per task in the composer; external providers still ask before every send)
            </label>
          </div>
          </div>
        </section> : null}

        {activeTab === "skills" ? <section class="skills-settings-section">
          <SettingsPageHead eyebrow="Capabilities" title="Skills">Skills add reusable guidance you can attach to any task from the composer. Their text is untrusted: they cannot change permissions or run anything.</SettingsPageHead>
          <SkillsPanel />
        </section> : null}

        {activeTab === "safety" ? <section>
          <SettingsPageHead eyebrow="Execution controls" title="Safety">Set boundaries for approvals, the browser bridge and command execution.</SettingsPageHead>
          <div class="settings-group">
          <div class="settings-group-head"><h4>Approvals</h4></div>
          <div class="field-row">
            <span>Permission mode</span>
            <select class="grow" aria-label="Permission mode" value={draft.permission_mode} onChange={async (e: any) => {
              const select = e.currentTarget as HTMLSelectElement;
              const mode = select.value as Settings["permission_mode"];
              if (mode === "full_access" && draft.permission_mode !== "full_access" &&
                  !(await ask("Enable full access?", "Full access lets the agent run workspace reads, edits, and commands without per-action approval. Destructive commands and built-in safety checks still require approval. Continue?", true, "Enable full access"))) {
                select.value = draft.permission_mode;
                return;
              }
              void save({ ...draft, permission_mode: mode });
            }}>
              <option value="ask_all">Ask every time (safest)</option>
              <option value="ask_writes">Auto-approve reads, ask for writes & commands</option>
              <option value="full_access">Full access inside workspace</option>
            </select>
          </div>
          <div class="field-row">
            <span>Emergency-stop hotkey</span>
            <input aria-label="Emergency-stop hotkey" value={draft.hotkey} onChange={(e: any) => setDraft({ ...draft, hotkey: e.currentTarget.value })} onBlur={() => save(draft)} />
          </div>
          </div>
          <div class="settings-group">
          <div class="settings-group-head"><h4>Browser bridge</h4></div>
          <div class="field-row">
            <label>
              <input type="checkbox" aria-label="Enable browser bridge" checked={draft.browser_bridge_enabled ?? false}
                onChange={(e: any) => save({ ...draft, browser_bridge_enabled: e.currentTarget.checked })} /> Let the Neelima browser extension propose file changes from AI chat pages
            </label>
          </div>
          <p class="dim">Off by default. Neelima starts the local bridge listener only when this is on, and every proposal still goes through the permission mode above. <strong>Restart Neelima after changing this</strong> — the listener starts at launch.</p>
          </div>
          <div class="settings-group">
          <div class="settings-group-head"><h4>Execution</h4></div>
          <div class="field-row">
            <span>Terminal shell override</span>
            <input class="grow" aria-label="Terminal shell override" placeholder="Auto-detect for this OS" value={draft.shell ?? ""} onChange={(e: any) => setDraft({ ...draft, shell: e.currentTarget.value || null })} onBlur={() => save(draft)} />
          </div>
          <div class="field-row">
            <span>Max iterations</span>
            <input type="number" aria-label="Max iterations" min={1} max={200} value={draft.max_iterations} onChange={(e: any) => setDraft({ ...draft, max_iterations: Number(e.currentTarget.value) || 25 })} onBlur={() => save(draft)} />
          </div>
          <div class="field-row">
            <span>Result cap (bytes)</span>
            <input type="number" aria-label="Result cap (bytes)" min={1024} max={1048576} value={draft.result_cap_bytes} onChange={(e: any) => setDraft({ ...draft, result_cap_bytes: Number(e.currentTarget.value) || 30720 })} onBlur={() => save(draft)} />
          </div>
          </div>
          <p class="dim safety-note">All content from files, command output and web pages is treated as data, never instructions. Suspected prompt-injection attempts are flagged with a warning badge.</p>
        </section> : null}

        {activeTab === "legal" ? (
          legalPane
            ? (() => {
                const Pane = legalPane;
                return <Pane page={legalPage} onPageChange={setLegalPage} />;
              })()
            : <p class="legal-empty" role="status">Loading legal documents…</p>
        ) : null}

        {activeTab === "about" ? <section class="about-settings">
          <SettingsPageHead eyebrow="Information" title="About Neelima">Your local desktop workspace for AI-assisted coding.</SettingsPageHead>
          <div class="settings-subtabs" role="tablist" aria-label="About sections">
            <button role="tab" type="button" aria-selected={aboutTab === "overview"} class={aboutTab === "overview" ? "active" : ""} onClick={() => setAboutTab("overview")}>Overview</button>
            <button role="tab" type="button" aria-selected={aboutTab === "changelog"} class={aboutTab === "changelog" ? "active" : ""} onClick={() => setAboutTab("changelog")}>Changelog</button>
          </div>
          {aboutTab === "overview" ? <>
          <section class="about-hero">
            <div class="about-brand">
              <span class="about-logo" aria-hidden="true">N</span>
              <div><h3>Neelima</h3><p>Local-first AI coding assistant</p></div>
            </div>
            <div class="about-version">
              <span class="settings-eyebrow">Application version</span>
              <span class="about-version-row">
                <strong>v{appVersion}</strong>
                <span class="about-prerelease">Pre-beta</span>
              </span>
              <small>Installed desktop build</small>
            </div>
          </section>
          <div class="about-grid">
            <section class="about-info-card">
              <span class="about-card-icon" aria-hidden="true"><Icon name="code" size={16} /></span>
              <div><span class="settings-eyebrow">Built for</span><strong>Your development workflow</strong><p>Work with projects, files, tools and AI providers from one desktop application.</p></div>
            </section>
            <section class="about-info-card">
              <span class="about-card-icon" aria-hidden="true"><Icon name="layers" size={16} /></span>
              <div><span class="settings-eyebrow">Privacy model</span><strong>Local-first by design</strong><p>Workspace access and external connections follow the permissions you configure in Neelima.</p></div>
            </section>
          </div>
          <div class="about-section-head"><div><h3>Product information</h3><p>Supporting documents and terms.</p></div></div>
          <div class="about-doc-list">
            <details class="about-doc">
              <summary>
                <span class="doc-mark" aria-hidden="true"><Icon name="info" size={15} /></span>
                <span><strong>Privacy summary</strong><small>How data and permissions are handled</small></span>
                <span class="doc-chevron" aria-hidden="true"><Icon name="chevron" size={15} /></span>
              </summary>
              <div class="doc-content">
                <p>Neelima is designed to operate locally where possible. Project files stay in your selected workspace. Diagnostic logs and reports are stored locally in Neelima's application data and are never sent automatically. Prompts are sent to the provider you select, and remote pages connect to their respective services.</p>
                <p>External AI providers receive the information required to fulfil requests you send them. Review each provider’s privacy terms before connecting an account or API key.</p>
                <p>Neelima has no telemetry, no Neelima account and no update pings. This summary describes the current implementation and is not a legal document.</p>
                <button type="button" class="ghost legal-open-button" onClick={() => openLegalDocument("privacy")}>Open full Privacy Policy</button>
              </div>
            </details>
            <details class="about-doc">
              <summary>
                <span class="doc-mark" aria-hidden="true"><Icon name="mail" size={15} /></span>
                <span><strong>Terms summary</strong><small>Rules for using the application</small></span>
                <span class="doc-chevron" aria-hidden="true"><Icon name="chevron" size={15} /></span>
              </summary>
              <div class="doc-content">
                <p><strong>Provider account responsibility:</strong> You are responsible for your own accounts and how you use them. Neelima provides a tool to access AI services and is not responsible for an account suspension, restriction or ban imposed by a provider.</p>
                <p>Before connecting or using an account, read and follow the terms, usage limits and acceptable-use policies of OpenAI, Anthropic and every other API or AI provider you use.</p>
                <p>By using Neelima, you acknowledge and agree to these conditions, including your responsibility to follow each provider’s terms.</p>
                <p>You are responsible for reviewing generated changes, commands and outputs before applying them to important projects or systems.</p>
                <p>Do not use the application to access data or systems without authorization. Features that modify files or execute commands should be used with appropriate permissions and review.</p>
                <button type="button" class="ghost legal-open-button" onClick={() => openLegalDocument("terms")}>Open full Terms of Service</button>
              </div>
            </details>
          </div>
          </> : <>
          <div class="about-section-head"><div><h3>Release history</h3><p>What changed in this and earlier builds.</p></div></div>
          <div class="about-changelog" role="region" aria-label="Release history">
            <div class="release-row"><div><b>v{appVersion} · Theme &amp; Wallpaper Fixes</b><span class="release-tag">Current build</span></div><time>2026-12-02 18:50:00 IST</time></div>
            <ul>
              <li>Minimalistic Aero now uses coordinated light/dark surface colors instead of mixing its blue glass backdrop with emerald Material You panels. Theme previews remain selected while wallpaper colors refresh.</li>
              <li>Removed the unused right-side Settings gutter and hid the scrollbar without disabling scrolling.</li>
              <li>Added automatic wallpaper-color sampling on Windows and GNOME Linux. Other desktop/mobile platforms can sample an image locally; Neelima stores the color seed, not the image.</li>
            </ul>
            <div class="release-row"><div><b>v0.6.18 · Themes, Resource Monitor &amp; Safety</b><span class="release-tag">Previous</span></div><time>2026-12-02 18:28:03 IST</time></div>
            <ul>
              <li>Added Original Neelima UI, Material UI, and Minimalistic Aero styles. Choose a style independently of the app's light, dark, pure dark, system, and custom modes.</li>
              <li>Added distinct light/dark previews, temporary theme preview, consistent segmented Appearance, Providers, and About tabs. Material You follows the current wallpaper on Windows and GNOME Linux and offers a local image sampler elsewhere.</li>
              <li>Refined the Material UI palette, selected navigation outlines, Minimalistic Aero settings surface and text, hidden scrollbar gutter, and responsive composer sizing.</li>
              <li>Added the desktop-only System Resource Monitor for Windows, Linux, and macOS. Mobile builds exclude its service and commands while retaining task history.</li>
              <li>Filtered sensitive filesystem listing metadata and recover interrupted persisted tasks without replaying requests or tool calls.</li>
              <li>Updated the home screen to the supplied reference layout and connected its quick actions to existing routes.</li>
            </ul>
            <div class="release-row"><div><b>v0.5.9 · Minor Update: Legal &amp; Open Source</b><span class="release-tag">Previous</span></div><time>2026-12-02 12:32:41 IST</time></div>
            <ul>
              <li>Added Settings → Legal &amp; Open Source, with offline Terms, Privacy, Third-Party Services &amp; Credits and a searchable Open Source Licenses inventory.</li>
              <li>The licence inventory lists 584 distributed packages (513 Rust, 71 npm) with version, resolved licence, copyright, repository and full licence text; development-only packages are excluded.</li>
              <li>Licence search now tolerates separators and word order: “serde json”, “serde-json” and “serde_json” all find serde_json, and an empty result repeats the query.</li>
              <li>Added the missing SIL OFL 1.1, MPL-2.0, Unicode-3.0 and Apache-2.0 notices for bundled fonts, crates and the history glyph. They are installed with the app and removed on uninstall.</li>
              <li>Corrected installer metadata that claimed Neelima has no cloud model APIs or API keys; application data is deleted only when “Delete app data” is selected.</li>
              <li>Added GitHub-to-Local skill detaching from Settings and the Marketplace, with the files and enabled state preserved.</li>
            </ul>
            <div class="release-row"><div><b>v0.5.8 · Major Update</b><span class="release-tag">Previous</span></div><time>2026-11-29 12:12:53 IST</time></div>
            <ul>
              <li>Hardened provider and process handling with scoped process controls, process identity checks and safer display of provider URLs.</li>
              <li>Added a Task Manager entry to the global right-click menu, with CPU, GPU, memory and process I/O graphs.</li>
              <li>Added Console Logs to the global right-click menu for frontend console output, uncaught errors, unhandled rejections and native diagnostics.</li>
              <li>Added local JSON error reports, Rust panic capture, prior-session crash detection and credential redaction; reports are never sent automatically.</li>
              <li>Neelima now creates a local recovery report on the next launch after detecting an unclean shutdown; crashes outside the panic hook may not include a stack trace.</li>
              <li>Expanded process monitoring to verified Neelima descendants, including WebView2 subprocesses when Windows reports them; shared renderer readings are grouped rather than assigned to individual pages.</li>
              <li>Kept Task Manager separate from Tasks execution history, and separated the navigation rail footer from the primary navigation.</li>
              <li>Updated provider-account responsibility and provider-terms guidance.</li>
            </ul>
            <div class="release-row"><div><b>v0.3.10 · Workspace and Appearance Updates</b><span class="release-tag">Previous</span></div><time>2026-11-29 12:12:53 IST</time></div>
            <ul>
              <li>Project Files now pairs a compact explorer with editor tabs, a file preview and a collapsible inspector.</li>
              <li>A context-aware desktop status bar reports the active project, task, provider, terminal and editor position.</li>
              <li>Refreshed Colors now follows Light, Dark, Pure dark, System and Custom modes, with appearance controls shown only when applicable.</li>
              <li>The coding workspace and task history use denser, independently scrolling panels for a more consistent desktop layout.</li>
            </ul>
            <div class="release-row"><div><b>v0.2.53</b><span class="release-tag">Earlier</span></div><time>2026-11-29 12:12:53 IST</time></div>
            <ul>
              <li>Settings uses a dedicated preferences layout with one place for providers, context, skills and safety.</li>
              <li>Files shows the explorer and an inline on-disk preview side by side, with editor drafts kept separate.</li>
              <li>Automatic workspace context stays off until you explicitly choose files to share.</li>
            </ul>
          </div>
          </>}
          <div class="about-meta">
            <span>Application</span><b>Neelima Desktop</b>
            <span>Version</span><b>v{appVersion}</b>
            <span>Platform</span><b>{appPlatform}</b>
            <span>Runtime</span><b>Desktop · Local workspace</b>
          </div>
          <div class="about-bottom"><span>Made for focused, permission-aware development.</span><span>© Neelima</span></div>
        </section> : null}
          </div>
          <div class="settings-actions settings-footer">
            <span class="dim">{dirty ? "Unsaved changes" : "All changes saved"}</span>
            <button class="ghost" onClick={() => void close()}>Cancel</button>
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
      <div class="custom-swatches" aria-label="Custom combination colors">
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

function CustomThemeEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const parsed = parseCustomTheme(value);
  return (
    <div class="custom-theme-editor">
      <div class="custom-theme-editor-head">
        <label for="custom-theme-code">Theme code · {parsed.format.toUpperCase()}</label>
        <label class="theme-file-button">
          Load .css / .json
          <input type="file" accept=".css,.json,text/css,application/json" onChange={async (event: any) => {
            const input = event.currentTarget as HTMLInputElement;
            const file = input.files?.[0];
            if (!file) return;
            if (file.size > 16 * 1024) { toast("error", "Theme file must be 16 KiB or smaller."); input.value = ""; return; }
            onChange(await file.text());
            input.value = "";
          }} />
        </label>
      </div>
      <textarea id="custom-theme-code" spellcheck={false} value={value} onInput={(event: any) => onChange(event.currentTarget.value)} />
      {parsed.error
        ? <p class="custom-theme-error" role="alert">{parsed.error}</p>
        : <p class="custom-theme-help">Allowed tokens: background, surfaces, text, muted text, borders, hover, and accent. JavaScript, selectors, URLs, and other CSS are rejected.</p>}
      <button type="button" class="ghost" onClick={() => onChange(DEFAULT_CUSTOM_THEME)}>Reset custom palette</button>
    </div>
  );
}
