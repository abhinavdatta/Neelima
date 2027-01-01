// App shell: wires the event channel, restores the active workspace, and renders
// the rail / floating panel / home / composer layout.
import { useEffect, useRef, useState } from "preact/hooks";
import { listen } from "./tauri";
import { cmd } from "./tauri";
import type { BootState } from "./tauri";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getState, setState, toast, useStore, resetTask } from "./store";
import { modelSlug } from "./modelRef";
import { createBootController } from "./boot";
import type { BootController } from "./boot";
import { clearedTaskView, workspaceSwitchClearsTask } from "./workspaceSwitch";
import Sidebar from "./components/Sidebar";
import { GlobalContextMenu } from "./components/GlobalContextMenu";
import { ImageLightboxHost } from "./rich/RichMessage";
import FileTree from "./components/FileTree";
import TitleBar from "./components/TitleBar";
import Chat from "./components/Chat";
import Composer from "./components/Composer";
import ProviderPane from "./components/ProviderPane";
import AutomationsPane from "./components/AutomationsPane";
import MarketplacePane from "./components/MarketplacePane";
import SearchPane from "./components/SearchPane";
import TasksPane from "./components/TasksPane";
import TaskManagerPane from "./components/TaskManagerPane";
import LearningCentre, { LearningCentreHost } from "./components/LearningCentre";
import { UsagePane } from "./components/aiq/UsagePane";
import QualityCenterPane from "./components/aiq/QualityCenterPane";
import { registerFromEntry } from "./aiq/store";
import { isDesktopPlatform, isTauriHost } from "./platform";
import { syncLocaleFromSettings, isRtl, t } from "./i18n";
import { installWindowDragFix } from "./windowDrag";
import { useLocale } from "./i18n/react";
import ConsoleLogsPane from "./components/ConsoleLogsPane";
import SettingsModal from "./components/SettingsModal";
import TerminalPanel from "./components/TerminalPanel";
import StatusBar from "./components/StatusBar";
import DiffModal from "./components/DiffModal";
import ApprovalAnnouncer from "./components/ApprovalAnnouncer";
import BootFailure from "./components/BootFailure";
import { MotionLabHost } from "./components/MotionLabHost";
import { DeveloperMode } from "./developer/DeveloperMode";
import { Icon } from "./components/Icon";
import { workspaceName } from "./shell";
import { DEFAULT_CUSTOM_THEME, parseCustomTheme, THEME_TOKENS } from "./theme";
import { normalizeThemeStyle, WALLPAPER_ADAPTIVE_THEME_STYLES } from "./themeStyle";
import { loadLiquidGlassElement } from "./liquidGlass";
import {
  GLOW_TOKENS,
  REFRESHED_THEME_TOKENS,
  REFRESHED_VERDE_TOKENS,
  auroraBrightnessFactor,
  auroraSpeedDivisor,
  auroraStyleValue,
  deriveRefreshedTheme,
  glowTokens,
  normalizeAppearance,
  resolvedCombination,
  deriveWallpaperTheme,
  WALLPAPER_THEME_TOKENS,
} from "./refreshedPalette";
import { describePushRejection, reduceProviderRequestEvent, reduceStreamEvent } from "./providerStatus";
import { shouldAcceptApprovalEvent } from "./approvalLifecycle";
import { appendAgentChange, parseFileChanged } from "./agentChanges";
import { noteSecretClick } from "./easterEggs";
import { toastIconName, toastToneClass } from "./uiPrimitives";
import { CriticalErrorDialog } from "./components/CriticalErrorDialog";
import { codingBackgroundActivity, commitModeSession, createModeSession, enterMode, normalizeLastMode, returnToModeSelection, taskEventDisposition } from "./modeState";
import { isSilentAuthoringNotification } from "./authoring";
import { initSoundEffects, playSoundEvent, playTaskStateSound } from "./soundEffects";
import { startAuroraSpots } from "./aurora";
import { AuroraFlower } from "./components/AuroraFlower";
import { applyOptimizations } from "./optimizations";
import type { AppMode, CodingRoute } from "./modeState";
import ModeSelection from "./components/ModeSelection";
import StudyMode from "./components/StudyMode";
import BackgroundCodingNotice from "./components/BackgroundCodingNotice";
import "./fonts.css";
import "./styles.css";
import "./verde.css";
import "./refreshed.css";
import "./workspace.css";
import "./rich/rich.css";
import "./rich.css";
import "./themeStyles.css";
import "./aurora.css";
import "./motion/motion.css";
import "./study/study.css";
import "./study/shot.css";
import "./study/mobile/study-mobile.css";
import "./chat-remake.css";
import "./aiq/aiq.css";

let earlyTaskEvents: any[] = [];

export function App() {
  const s = useStore();
  // Localization Phase 5: the shell subscribes to locale switches so every
  // migrated surface re-renders with the active language, and the document
  // direction follows RTL locales (Arabic). Code editors and the terminal
  // keep their own LTR direction at their surfaces.
  const localeTag = useLocale();
  useEffect(() => {
    const dir = isRtl() ? "rtl" : "ltr";
    document.documentElement.dir = dir;
    return () => {
      document.documentElement.dir = "ltr";
    };
  }, [localeTag]);
  // BUG-0036 fix: guard the frameless-window drag chain. While the window is
  // maximized, Tauri's own drag script would poison tao's `dragging` flag and
  // make the window permanently unmovable; this installs the drag-to-restore
  // behaviour instead (and is a no-op when not maximized).
  useEffect(() => installWindowDragFix(), []);
  // AIQ: keep the session registry (Quality Center) in sync with every
  // transcript entry shown or loaded in the chat (live events and history).
  useEffect(() => {
    for (const entry of s.entries) registerFromEntry(entry);
  }, [s.entries]);
  const editorContextWorkspace = useRef<string | null>(null);
  const bootRef = useRef<BootController<BootState> | null>(null);
  const handoffSent = useRef(false);
  // 3R-2 follow-up: startup failure is a state, not a toast that scrolls away.
  // It clears only when an attempt succeeds.
  const [bootError, setBootError] = useState<string | null>(null);
  const [modeSession, setModeSession] = useState(createModeSession);
  const [modePending, setModePending] = useState(false);
  const [systemWallpaperColor, setSystemWallpaperColor] = useState<string | null>(null);
  const systemWallpaperColorRef = useRef<string | null>(null);
  // One transition at a time: a second click must not race a contradictory
  // session mode while Rust is processing the first command.
  const modeTransition = useRef(false);
  // Debug Mode's Features tab requests a mode switch through this event.
  const chooseModeRef = useRef<(mode: "coding" | "study") => void>(() => {});

  // Read the current wallpaper seed for Mocked Material You. On supported
  // desktops this follows OS wallpaper changes while the app remains open;
  // platforms without a public wallpaper-color API keep the local image seed.
  useEffect(() => {
    if (!s.settings || !(WALLPAPER_ADAPTIVE_THEME_STYLES as readonly string[]).includes(normalizeThemeStyle(s.settings.theme_style))) {
      setSystemWallpaperColor(null);
      return;
    }
    let disposed = false;
    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const color = await cmd.wallpaperColor();
        if (!disposed) {
          systemWallpaperColorRef.current = color || null;
          setSystemWallpaperColor(color || null);
        }
      } catch {
        if (!disposed) {
          systemWallpaperColorRef.current = null;
          setSystemWallpaperColor(null);
        }
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 90_000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [s.settings?.theme_style]);


  // CP9: explicit editor context belongs to the workspace it was captured in.
  // Filtering at render/send already prevents a leak; clearing on a workspace
  // change also makes the lifecycle honest and keeps the store from holding
  // another tree's file text indefinitely.
  // CP10: the chat's task view is bound to its workspace too — Rust refuses to
  // switch while a task runs and refuses to continue another tree's task, so a
  // finished transcript must not stay visible under the new workspace name.
  useEffect(() => {
    const previous = editorContextWorkspace.current;
    if (!workspaceSwitchClearsTask(previous, s.activeWorkspacePath)) {
      editorContextWorkspace.current = s.activeWorkspacePath;
      return;
    }
    editorContextWorkspace.current = s.activeWorkspacePath;
    setState({ editorContexts: [], ...clearedTaskView() });
  }, [s.activeWorkspacePath]);

  useEffect(() => {
    const onModeRequest = (event: Event) => {
      const mode = (event as CustomEvent<{ mode?: string }>).detail?.mode;
      if (mode === "coding" || mode === "study") chooseModeRef.current(mode);
    };
    window.addEventListener("neelima:mode-request", onModeRequest);
    return () => window.removeEventListener("neelima:mode-request", onModeRequest);
  }, []);

  useEffect(() => {
    const requested = s.settings?.theme;
    // 3R-2: before the boot read lands, the palette belongs to the Rust
    // document-start seed. Defaulting here (the old `?? "dark"`) repainted a
    // saved light profile dark for a frame and then light again — the seed's
    // flash, inverted.
    if (!requested) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const isPureDark = requested === "pure_dark";
      const isCustom = requested === "custom";
      const resolved = requested === "system" ? (media.matches ? "dark" : "light")
        : isPureDark ? "dark" : isCustom ? "custom" : requested;
      const root = document.documentElement;
      const themeStyle = normalizeThemeStyle(s.settings?.theme_style);
      root.dataset.style = themeStyle;
      root.dataset.glassMaterial = s.settings?.glass_material || "standard";
      if (themeStyle === "liquid_glass") void loadLiquidGlassElement().catch((error) => console.warn("Liquid Glass refraction could not load; using the CSS fallback.", error));
      const appearance = normalizeAppearance(s.settings?.appearance);
      // Pure dark is the dark palette on a true-black canvas; both use the
      // Refreshed dark derivation. Custom mode has no discoverable light/dark
      // value, so Refreshed Colors renders there on its dark derivation while
      // the custom theme still supplies any tokens the palette does not own.
      const paletteMode = resolved === "light" ? "light" : "dark";
      const paletteActive = appearance.palette === "refreshed";
      root.dataset.theme = resolved;
      root.dataset.themeVariant = isPureDark ? "pure-dark" : "";
      root.dataset.palette = appearance.palette;
      root.dataset.combination = appearance.combination;
      root.dataset.glow = appearance.glow;
      // Aurora waves (aurora.css): on for every theme unless switched off in
      // Settings → Appearance → Aurora. Absent settings mean on (the shipped
      // default) at normal tempo; the speed sets the CSS divisor the loop
      // durations are divided by.
      root.dataset.aurora = appearance.aurora_enabled === false ? "off" : "on";
      // Style picks which animation set the CSS runs (waves drift or bloom
      // pulses); both share the same speed divisor and brightness factor.
      root.dataset.auroraStyle = auroraStyleValue(appearance.aurora_style);
      root.style.setProperty("--wave-speed", auroraSpeedDivisor(appearance.aurora_speed));
      root.style.setProperty("--aurora-brightness", auroraBrightnessFactor(appearance.aurora_brightness));
      root.style.colorScheme = resolved === "light" ? "light" : "dark";
      for (const token of [
        ...THEME_TOKENS,
        ...REFRESHED_THEME_TOKENS,
        ...REFRESHED_VERDE_TOKENS,
        ...GLOW_TOKENS,
        ...WALLPAPER_THEME_TOKENS,
      ]) root.style.removeProperty(token);

      let customAccent: string | undefined;
      if (isCustom && !paletteActive) {
        const custom = parseCustomTheme(s.settings?.custom_theme || DEFAULT_CUSTOM_THEME);
        if (!custom.error) {
          for (const [token, color] of Object.entries(custom.colors)) root.style.setProperty(token, color);
          // Glow tokens are rgba-derived; only a six-digit hex accent can be
          // converted locally. Other valid CSS colours fall back to the
          // default accent rather than producing an invalid shadow value.
          const accent = custom.colors["--theme-accent"];
          customAccent = accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : undefined;
        } else {
          root.dataset.theme = "dark";
        }
      } else if (paletteActive) {
        // Refreshed Colors is the stronger, explicit palette choice. In Custom
        // mode it intentionally replaces the user's custom --theme-* tokens so
        // the selected palette is actually visible; switching back to Cosmic
        // Glass restores the custom theme immediately.
        const tokens = deriveRefreshedTheme(resolvedCombination(appearance), paletteMode);
        for (const [token, color] of Object.entries(tokens)) root.style.setProperty(token, color);
      }

      const wallpaperSeed = appearance.wallpaper_color || systemWallpaperColorRef.current;
      if ((themeStyle === "material_ui" || themeStyle === "expressive_you") && wallpaperSeed) {
        const wallpaperTokens = deriveWallpaperTheme(wallpaperSeed, paletteMode);
        for (const [token, color] of Object.entries(wallpaperTokens)) root.style.setProperty(token, color);
      }

      // Glow is its own layer: the same setting works with either palette and
      // with every mode. It never changes the selected palette.
      // Glow follows the active UI's resolved primary color, including
      // wallpaper-derived Material palettes, custom colors, and Aero.
      const primary = getComputedStyle(root).getPropertyValue("--v-accent").trim() || customAccent || "#0ea968";
      const colors = { purple: primary, gold: primary, teal: primary };
      const glow = glowTokens(appearance.glow, colors);
      for (const [token, value] of Object.entries(glow)) root.style.setProperty(token, value);
    };
    apply();
    if (requested === "system") media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [s.settings?.theme, s.settings?.theme_style, s.settings?.custom_theme, s.settings?.appearance]);

  // Optimizations (Settings → Optimizations): the motion level and the
  // transparency reduction land on the document root as attributes the
  // existing motion contract and stylesheet already understand. Runs whenever
  // either saved value changes; a missing value loads as the shipped default.
  useEffect(() => {
    applyOptimizations(document.documentElement, s.settings ? { motion_level: s.settings.motion_level, reduce_transparency: s.settings.reduce_transparency } : undefined);
  }, [s.settings?.motion_level, s.settings?.reduce_transparency, s.settings]);

  // Wallpaper polling updates only wallpaper-adaptive theme color tokens. It must not
  // re-apply the saved design style here, because a theme preview may be active.
  useEffect(() => {
    const root = document.documentElement;
    if (!systemWallpaperColor || !(WALLPAPER_ADAPTIVE_THEME_STYLES as readonly string[]).includes(root.dataset.style || "") || !s.settings) return;
    const requested = s.settings.theme;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const mode = requested === "light" ? "light" : requested === "system" && !media.matches ? "light" : "dark";
    const seed = normalizeAppearance(s.settings.appearance).wallpaper_color || systemWallpaperColor;
    for (const [token, color] of Object.entries(deriveWallpaperTheme(seed, mode))) root.style.setProperty(token, color);
  }, [systemWallpaperColor, s.settings?.theme, s.settings?.theme_style, s.settings?.appearance]);

  // The effect runs after Preact committed the ready shell or BootFailure.
  // The native command performs the single show/focus/close transition.
  useEffect(() => {
    const success = !!s.settings && !bootError;
    const failed = !!bootError && !s.settings;
    if ((!success && !failed) || handoffSent.current) return;
    handoffSent.current = true;
    void cmd.startupHandoff(success).catch((error) => {
      handoffSent.current = false;
      console.error("Could not reveal Neelima after startup", error);
    });
  }, [s.settings, bootError]);

  // Chat sounds need one user gesture before WebView2 lets the audio context
  // start. Register that unlock once for the life of the window.
  useEffect(() => { initSoundEffects(); }, []);
  // Aurora spots: the waves and bloom lights sit on sampled points and move
  // only while they are dimmed (aurora.ts). The flower style stays fixed.
  useEffect(() => startAuroraSpots(), []);

  useEffect(() => {
    let disposed = false;
    // 3R-2: subscribe first, then read the shell state in one call. The gate
    // queues anything emitted while the read is in flight and replays it after
    // the state is applied, instead of those events landing nowhere. The
    // controller keeps one subscription across retries.
    const controller = createBootController<BootState>({
      subscribe: (handler) => listen("evt", (e: any) => handler(e.payload)),
      load: () => cmd.boot(),
      dispatch: handleEvent,
      apply: (boot) => {
        if (disposed) return;
        setBootError(null);
        setState({
          settings: boot.settings,
          workspaces: boot.workspaces,
          activeWorkspace: boot.active,
          activeWorkspacePath: boot.active_workspace_path,
          adapters: boot.adapters,
          providers: boot.providers,
          tasks: boot.tasks,
          providerSelected: inferPreferredProvider(boot.settings, boot.providers),
        });
        // Localization Phase 1: once settings hydrate, the persisted
        // application language wins over the localStorage boot cache.
        syncLocaleFromSettings(boot.settings.language ?? "en-US");
        for (const warning of boot.warnings) toast("warn", warning);
      },
      onSubscribed: (off) => {
        if (disposed) off();
      },
      onError: (error) => {
        if (!disposed) {
          console.error("Application startup failed", error);
          setBootError(String(error));
        }
      },
    });
    bootRef.current = controller;
    void controller.start();

    const onKey = (ev: KeyboardEvent) => {
      if (ev.ctrlKey && ev.key.toLowerCase() === "n") {
        ev.preventDefault();
        resetTask();
      }
    };
    window.addEventListener("keydown", onKey);
    // Independent viewport-fit path: the Rust resize handler re-fits the UI
    // webview, but a missed window-resize event leaves the webview stale and
    // oversized, which pushed centered modals past the visible window edge.
    // The webview's own window-resize event is a second, independent trigger.
    // Outside the Tauri host (plain-browser preview/testing) getCurrentWindow
    // would throw reading __TAURI_INTERNALS__, so there is nothing to listen
    // to and nothing to clean up.
    const unResize = isTauriHost()
      ? getCurrentWindow().onResized(() => {
        cmd.syncViewport().catch(() => {});
      })
      : Promise.resolve(() => {});
    cmd.syncViewport().catch(() => {});
    return () => {
      disposed = true;
      controller.dispose();
      window.removeEventListener("keydown", onKey);
      unResize.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (modeSession.activeMode !== "coding") return;
    const mode = s.view === "provider" && s.providerAuthOpen && !s.settingsOpen ? "provider" : "chat";
    cmd.webviewMode(mode).catch((e) => toast("error", `Could not update the provider view: ${String(e)}`));
  }, [s.view, s.settingsOpen, modeSession.activeMode]);

  useEffect(() => {
    if (modeSession.activeMode !== "coding" || modeSession.coding.lastRoute === s.view) return;
    setModeSession((current) => current.coding.lastRoute === s.view ? current : {
      ...current,
      coding: { ...current.coding, lastRoute: s.view as CodingRoute },
    });
  }, [s.view, modeSession.activeMode]);

  const bootFailed = !!bootError && !s.settings;
  const lastMode = normalizeLastMode(s.settings?.last_mode);
  const codingActivity = codingBackgroundActivity({
    agentState: s.agentState,
    taskId: s.taskId,
    taskStartPending: s.taskStartPending,
    pendingApprovals: s.pendingCalls.length,
    bridgeApproval: !!s.bridgeApproval,
  });

  const beginModeTransition = () => {
    if (modeTransition.current) return false;
    modeTransition.current = true;
    setModePending(true);
    return true;
  };

  const endModeTransition = () => {
    modeTransition.current = false;
    setModePending(false);
  };

  const chooseMode = async (mode: AppMode) => {
    if (!beginModeTransition()) return;
    const label = mode === "coding" ? "Coding" : "Study";
    try {
      const result = await commitModeSession(mode, (next) => cmd.modeSessionSet(next), async () => {
        try {
          await cmd.modeSetLast(mode);
          if (s.settings) setState({ settings: { ...s.settings, last_mode: mode } });
        } catch (error) {
          // Preference persistence is independent: Rust already owns the
          // active mode, so a failed save only loses the next-launch hint.
          toast("warn", `Opened ${label} Mode, but the previous mode could not be saved: ${String(error)}`);
        }
        setModeSession((current) => enterMode(current, mode));
        setState({ sessionMode: mode });
      });
      if (!result.ok) toast("error", `Could not open ${label} Mode: ${String(result.error)}`);
    } finally {
      endModeTransition();
    }
  };

  chooseModeRef.current = (mode) => {
    void chooseMode(mode);
  };

  const returnToSelection = async () => {
    if (!beginModeTransition()) return;
    try {
      const result = await commitModeSession("none", (mode) => cmd.modeSessionSet(mode), () => {
        setModeSession((current) => returnToModeSelection(current, getState().view as CodingRoute));
        setState({ sessionMode: "none" });
        // If a provider child WebView was covering part of Coding, hide it while
        // selection/Study is displayed without closing the provider session.
        cmd.webviewMode("chat").catch(() => {});
        if (codingActivity) toast("info", t("home.backgroundCoding"));
      });
      if (!result.ok) toast("error", `Could not change mode: ${String(result.error)}`);
    } finally {
      endModeTransition();
    }
  };

  const returnToCoding = async () => {
    if (!beginModeTransition()) return;
    try {
      const result = await commitModeSession("coding", (mode) => cmd.modeSessionSet(mode), () => {
        setModeSession((current) => ({
          ...enterMode(current, "coding"),
          coding: { ...current.coding, mounted: true, lastRoute: getState().view as CodingRoute },
        }));
        setState({ sessionMode: "coding" });
      });
      if (!result.ok) toast("error", `Could not return to Coding Mode: ${String(result.error)}`);
    } finally {
      endModeTransition();
    }
  };

  return (
    <GlobalContextMenu>
      {bootFailed ? (
        <CodingExperience bootError={bootError} onRetry={() => {
          handoffSent.current = false;
          setBootError(null);
          void bootRef.current?.retry();
        }} />
      ) : null}
      {!bootFailed && modeSession.coding.mounted ? (
        <div class={`mode-coding-root${modeSession.activeMode === "coding" ? "" : " mode-surface-hidden"}`}>
          {/* Once Coding is first opened, keep its stateful tree mounted while
              Study/selection is visible. This preserves editor drafts, PTYs,
              task-owned approval UI and event subscriptions. */}
          <CodingExperience onReturnToSelection={returnToSelection} />
        </div>
      ) : null}
      {!bootFailed && modeSession.activeMode === null ? (
        <>
          <ModeSelection lastMode={lastMode} pending={modePending} onSelect={chooseMode}
            onReturnToCoding={returnToCoding} codingActivity={codingActivity} />
        </>
      ) : null}
      {!bootFailed && modeSession.activeMode === "study" ? (
        <StudyMode onChangeMode={returnToSelection}
          onReturnToCoding={returnToCoding} codingActivity={codingActivity} />
      ) : null}
      {(modeSession.activeMode === "coding" || modeSession.activeMode === "study" || bootFailed) ? (
        <SettingsModal mode={modeSession.activeMode === "study" ? "study" : "coding"} wallpaperColor={systemWallpaperColor} />
      ) : null}
      {(modeSession.activeMode === "coding" || bootFailed) ? <DiffModal /> : null}
      {/* Shared image viewer for Main Chat, provider chat and Study Mode. */}
      <ImageLightboxHost />
      {/* Learning Centre walkthrough host: always mounted (like the image
          lightbox) so a tutorial survives view changes mid-walkthrough. */}
      <LearningCentreHost />
      {/* Screen-reader only: announces each newly pending approval once (3Q-4B). */}
      <ApprovalAnnouncer />
      {/* Developer-only: absent unless the lab opt-in is present (see host). */}
      <MotionLabHost />
      {/* Developer infrastructure: closed until Ctrl+Shift+Alt+D or Settings → Developer. */}
      <DeveloperMode />
      {/* While the provider sign-in webview is open it paints over the page, so
          ProviderPane shows the same stack in its own strip above the webview.
          Rendering both would announce every notification twice. */}
      {s.view === "provider" && s.providerAuthOpen ? null : (
        <div class="toasts" role="status" aria-live="polite">
          {s.toasts.map((t) => (
            <div class={toastToneClass(t.level, t.help ? "toast-with-help" : undefined)} key={t.id} title={t.text}>
              <span class="toast-icon" aria-hidden="true">
                <Icon name={toastIconName(t.level)} size={12} />
              </span>
              <span class="toast-text">
                <span class="toast-text-main">{t.text}</span>
                {/* Error toasts explain themselves: what happened in plain
                    language, then the fix steps when the classifier knows a
                    common one. Both come from errorHelp.ts, not the call site. */}
                {t.help ? <span class="toast-help-friendly">{t.help.friendly}</span> : null}
                {t.help?.fix?.length ? <span class="toast-help-fix">Try: {t.help.fix.join(" ")}</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}
      {/* Critical errors bypass the toast stack entirely (see store.toast) and
          are reported here, where they can be copied and escalated. */}
      <CriticalErrorDialog />
    </GlobalContextMenu>
  );
}

function CodingExperience({
  bootError = null,
  onRetry,
  onReturnToSelection,
}: {
  bootError?: string | null;
  onRetry?: () => void;
  onReturnToSelection?: () => void;
}) {
  const s = useStore();
  // The Welcome hero must also yield as soon as a send is in flight: the first
  // persisted transcript entry only arrives after the backend's baseline
  // checkpoint snapshot (seconds on a warm workspace, minutes cold), and the
  // composer's optimistic echo takes over the empty screen immediately.
  const showWelcome = !bootError && s.view === "chat" && s.entries.length === 0 && !s.taskStartPending;
  // The Coding store and component tree remain alive across mode switches.
  const showComposer = !bootError && (s.view === "chat" || s.view === "task") && !s.settingsOpen;
  return (
    <>
      <Sidebar />
      <div class="window-shell">
        <main class={`main-panel${showWelcome ? " is-home" : ""}`}>
          {/* Animated aurora (aurora.css), in the three styles of the merged
              mockup: waves, bloom and the petal flower. Three spot carriers
              hold the wave/bloom lights on sampled points (aurora.ts moves
              them on a glow-down); the flower scene is fixed by design.
              Decorative only — aria-hidden, pointer-events none. */}
          <div class="aurora-waves" aria-hidden="true">
            <div class="aurora-spot aurora-spot-1">
              <span class="aurora-wx"><span class="aurora-wy">
                <span class="aurora-glow aurora-glow-1" />
                <span class="aurora-ripple aurora-ripple-1" />
              </span></span>
            </div>
            <div class="aurora-spot aurora-spot-2">
              <span class="aurora-wx"><span class="aurora-wy">
                <span class="aurora-glow aurora-glow-2" />
                <span class="aurora-ripple aurora-ripple-2" />
              </span></span>
            </div>
            <div class="aurora-spot aurora-spot-3">
              <span class="aurora-wx"><span class="aurora-wy">
                <span class="aurora-glow aurora-glow-3" />
                <span class="aurora-ripple aurora-ripple-3" />
              </span></span>
            </div>
            {/* Flower style only: fixed anchor washes behind the petal fan. */}
            <div class="aurora-wash aurora-wash-1" />
            <div class="aurora-wash aurora-wash-2" />
            <div class="aurora-wash aurora-wash-3" />
            <AuroraFlower />
          </div>
          <TitleBar onReturnToModeSelection={onReturnToSelection} />
          {showWelcome ? <Welcome /> : null}
          <section class="content">
            {bootError ? <BootFailure message={bootError} onRetry={onRetry ?? (() => {})} /> : <>
              {s.view === "chat" || s.view === "task" ? <Chat /> : null}
              {s.view === "files" ? <FileTree /> : null}
              {/* v2.6.0: live coding and checkpoints have no navigation views.
                  Live coding is requested from the chatbox and renders inside
                  its chat; checkpoints are embedded per chat (Chat.tsx). */}
              {s.view === "provider" ? <ProviderPane /> : null}
              {s.view === "automations" ? <AutomationsPane /> : null}
              {s.view === "marketplace" ? <MarketplacePane /> : null}
              {s.view === "search" ? <SearchPane /> : null}
              {s.view === "tasks" ? <TasksPane /> : null}
              {s.view === "task-manager" && isDesktopPlatform() ? <TaskManagerPane /> : null}
              {s.view === "console-logs" ? <ConsoleLogsPane /> : null}
              {s.view === "learn" ? <LearningCentre /> : null}
              {s.view === "usage" ? <UsagePane /> : null}
              {s.view === "quality" ? <QualityCenterPane /> : null}
            </>}
          </section>
          {showComposer ? <Composer /> : null}
          <TerminalPanel visible={s.terminalOpen} />
        </main>
        <StatusBar />
      </div>
    </>
  );
}

function Welcome() {
  const s = useStore();
  const project = workspaceName(s.activeWorkspacePath);
  return (
    <section class="welcome">
      <div class="welcome-hero">
        <div class="welcome-mark" aria-hidden="true">N</div>
        {/* seven quick clicks tell you a secret (easterEggs.ts) */}
        <h1 onClick={noteSecretClick}>{t("home.greeting")}</h1>
        <p>{t("home.subtitle")}</p>
        <p class="welcome-context" title={s.activeWorkspacePath ?? undefined}>
          {project
            ? <>{t("home.workingIn")}<b>{project}</b> · private workspace</>
            : "Choose a project folder to give your assistant a place to work."}
        </p>
        <div class="welcome-actions" aria-label={t("home.quickActions")}>
          <button type="button" class="welcome-action" onClick={() => resetTask()}><Icon name="add" size={16} />{t("home.newTask")}</button>
          <button type="button" class="welcome-action" onClick={() => setState({ view: "files" })}><Icon name="folder" size={16} />{t("home.exploreFiles")}</button>
          <button type="button" class="welcome-action" onClick={() => setState({ view: "tasks" })}><Icon name="history" size={16} />{t("home.recentTasks")}</button>
        </div>
      </div>
    </section>
  );
}

function inferPreferredProvider(settings: any, providers: any): string {
  // An explicit API-provider default wins, but only when the provider still
  // exists and (when the redacted list is available) has a saved key.
  const apiDefault = settings?.providers?.api_default as string | null | undefined;
  const configured = Array.isArray(settings?.providers?.api)
    && settings.providers.api.some((p: any) => p.id === apiDefault);
  if (apiDefault && configured) {
    const view = (providers?.api ?? []).find((p: any) => p.id === apiDefault);
    if (!view || view.has_key) return `api:${apiDefault}`;
  }
  if (providers?.web?.length) return `web:${providers.web[0].id}`;
  if (settings?.providers?.ollama && modelSlug(settings?.providers?.ollama)) return "ollama";
  if (settings?.providers?.lmstudio && modelSlug(settings?.providers?.lmstudio)) return "lmstudio";
  // Manual copy/paste relay is an explicit fallback, never the default path.
  return "ollama";
}

// Exported for the mounted tests: the optimistic-echo reconciler is the
// contract that keeps the echo from duplicating the persisted entry.
export function handleEvent(p: any) {
  if (!p || !p.kind) return;
  // 3S-4b-3: a silent authoring run still uses the shared provider bus, so its
  // login/bridge/page notices must not reopen the provider overlay or toast in
  // normal Chat. The authoring dialog subscribes to `evt` itself, so dropping
  // them here removes the duplicate without hiding them from the request that
  // produced them.
  if (isSilentAuthoringNotification(p)) return;
  const st = getState();
  if (p.kind === "task-started") {
    if (typeof p.task_id !== "string") return;
    const matchesPendingRequest = st.taskStartPending && st.taskStartRequestId === p.request_id;
    const matchesAcceptedTask = st.taskId === p.task_id;
    if (matchesPendingRequest || matchesAcceptedTask) {
      setState((current) => ({
        taskId: p.task_id,
        agentState: current.agentState === "idle" ? "waiting_for_ai" : current.agentState,
        streamText: "",
        taskStartedAt: current.taskStartedAt ?? Date.now(),
      }));
      if (matchesPendingRequest) {
        const queued = earlyTaskEvents;
        earlyTaskEvents = [];
        queued.filter((event) => event.task_id === p.task_id).forEach(handleEvent);
      }
    }
    return;
  }
  const taskScopedKinds = new Set([
    "agent-state", "transcript", "approval-request", "command-output", "relay-outbound",
  ]);
  if (taskScopedKinds.has(p.kind)) {
    const disposition = taskEventDisposition(p.task_id, st.taskId, st.taskStartPending, st.view === "task");
    if (disposition === "ignore") return;
    if (disposition === "buffer") {
      // Buffer events until the task-start request ID confirms which task is
      // ours. This prevents late events from an older task being adopted.
      // Contract for any caller of raw ui_task_start (the composer path):
      // set taskStartPending + taskStartRequestId BEFORE invoking, so the
      // emitted task-started event matches here. A caller that skips this
      // store step keeps taskId null, and its approval-request events are
      // dropped on this floor — the approval card never renders. Diagnostics
      // harnesses must either honour this handshake or track the returned
      // task id themselves before the first task-scoped event fires.
      earlyTaskEvents.push(p);
      if (earlyTaskEvents.length > 128) earlyTaskEvents.shift();
      return;
    }
  }
  switch (p.kind) {
    case "bridge-approval-request":
      // Browser-extension write request waiting for the user's decision.
      // Shown as its own card (separate from agent-flow pendingCalls) so the
      // two approval lifecycles never mix.
      setState({
        bridgeApproval: {
          request_id: p.request_id,
          tool: p.tool ?? "unknown",
          args: p.args ?? null,
          site: p.site ?? "generic",
          risk: p.risk ?? "high",
        },
      });
      void playSoundEvent("approval_required");
      break;
    case "agent-state":
      // Chat sound: only a real transition plays, so a repeated "done" event
      // cannot chime twice.
      playTaskStateSound(st.agentState, p.state);
      setState({
        agentState: p.state,
        agentText: p.text ?? null,
        // The live preview belongs only to the model-wait phase; drop it as
        // soon as the loop moves on (the final reply arrives as a transcript).
        ...(p.state === "waiting_for_ai" ? {} : { streamText: "" }),
        taskStartedAt: st.taskStartedAt ?? (p.state === "waiting_for_ai" ? Date.now() : st.taskStartedAt),
      });
      if (p.text) toast(p.state === "error" ? "error" : "info", p.text);
      break;
    case "assistant-stream": {
      // Local model chunks (append). Step 2: chunks carry their request ID —
      // a late chunk from a cancelled/finished request, or one belonging to a
      // different provider/request, is dropped instead of polluting the
      // current preview.
      const chunk = reduceStreamEvent(st.providerRequest, p, "assistant-stream");
      if (chunk && st.agentState === "waiting_for_ai") {
        setState((s2) => ({ streamText: (s2.streamText + chunk.text).slice(-12000) }));
      }
      break;
    }
    // v1.6.0 human verification & session recovery + v1.5.0 attachment
    // progress: the automation PAUSED and is waiting for the user. The card
    // in Chat offers resume; nothing is clicked through automatically.
    case "human-verification-required":
    case "session-expired": {
      if (st.taskId || st.openTask || st.providerRequest) {
        return {
          ...st,
          runtimeNotice: {
            kind: p.kind,
            noticeKind: p.notice_kind,
            noticeDetail: p.notice_detail,
            provider: p.provider,
            at: Date.now(),
          },
        };
      }
      return st;
    }
    case "attachment-progress": {
      if (st.taskId || st.openTask) {
        return {
          ...st,
          runtimeNotice: {
            kind: p.kind,
            noticeDetail: p.notice_detail,
            provider: p.provider,
            at: Date.now(),
          },
        };
      }
      return st;
    }
    case "assistant-partial": {
      // Web provider preview: the page sends the accumulated tail, not a chunk.
      const partial = reduceStreamEvent(st.providerRequest, p, "assistant-partial");
      if (partial && st.agentState === "waiting_for_ai") {
        setState({ streamText: partial.text });
      }
      break;
    }
    case "transcript":
      if (p.entry) setState((s2) => {
        const incoming = p.entry;
        // Optimistic-echo reconciliation: when the persisted copy of the
        // user's own message arrives, drop the pending echo (same kind, same
        // text) and append the persisted entry, keeping today's transcript
        // order. A duplicate id+ts is still skipped like any other replay.
        if (incoming.kind === "user_prompt" && s2.entries.some((e) => e.pending && e.kind === "user_prompt" && e.text === incoming.text)) {
          let removed = false;
          const entries = s2.entries.filter((e) => {
            if (!removed && e.pending && e.kind === "user_prompt" && e.text === incoming.text) {
              removed = true;
              return false;
            }
            return true;
          });
          if (entries.some((entry) => entry.id === incoming.id && entry.ts === incoming.ts)) return {};
          return { entries: [...entries, incoming] };
        }
        return s2.entries.some((entry) => entry.id === incoming.id && entry.ts === incoming.ts)
          ? {}
          : { entries: [...s2.entries, incoming], ...(incoming.kind === "assistant" ? { streamText: "" } : {}) };
      });
      break;
    case "approval-request": {
      // Late-response guard (Checkpoint 5): Rust bundles agent-state
      // `awaiting_approval` with a live queue, so a queue that arrives outside
      // that bundle after the task moved on can only be a late response for an
      // expired/cancelled request. Refuse to recreate a card for it; the pure
      // rule lives in approvalLifecycle.ts (unit-tested).
      const incoming = { pendingCalls: p.pending_calls ?? [], state: p.state ?? null };
      if (shouldAcceptApprovalEvent(incoming, st)) {
        setState({ pendingCalls: incoming.pendingCalls });
        if (incoming.pendingCalls.length > 0) void playSoundEvent("approval_required");
      } else {
        toast(
          "warn",
          "Ignored a late approval queue: the underlying request can no longer be decided. Nothing was auto-approved.",
        );
      }
      break;
    }
    case "file-changed": {
      // CP6: emitted only after a REAL tool success whose disk read-back
      // passed. Accept it only for the workspace currently open; a late event
      // from another tree can never mark or refresh this one, and the bounded
      // dedupe prevents a replayed event from refreshing twice.
      const change = parseFileChanged(p);
      if (!change) break;
      if (!st.activeWorkspacePath || change.workspace !== st.activeWorkspacePath) break;
      setState((s2) => {
        const next = appendAgentChange(s2.agentChanges, change);
        return next === s2.agentChanges
          ? {}
          : { agentChanges: next, agentChangeTick: s2.agentChangeTick + 1 };
      });
      break;
    }
    case "command-output": {
      const key = p.call_id;
      setState((s2) => ({ commandChunks: { ...s2.commandChunks, [key]: (s2.commandChunks[key] ?? "") + p.chunk } }));
      break;
    }
    case "relay-outbound":
      setState({ relayOutbound: p.text });
      break;
    case "provider-login-required":
      toast("warn", p.reason ?? `Please sign into ${p.adapter} in its provider window, then return to Neelima chat.`);
      setState({ view: "provider", providerAuthOpen: true, providerLoginWaiting: true, providerLoginState: p.reason?.toLowerCase().includes("challenge") || p.reason?.toLowerCase().includes("verification") ? "challenge" : "logged_out" });
      // The coding route is retained. The Coding-mode effect opens the provider
      // overlay only when Coding becomes visible, never over Study/selection.
      break;
    case "term-data":
      window.dispatchEvent(new CustomEvent("term-data", { detail: p }));
      break;
    case "term-exit":
      window.dispatchEvent(new CustomEvent("term-exit", { detail: p }));
      break;
    case "notify":
      toast(p.level ?? "info", p.text ?? "");
      break;
    case "provider-mounted":
      setState({ providerMounted: true, providerLoginState: "unknown", providerBridgeError: null, providerLoginReason: null, providerRequest: null, providerEventNote: null, providerEvents: [] });
      break;
    case "provider-unmounted":
      setState({ providerMounted: false, providerLoginState: "unknown", providerBridgeError: null, providerLoginReason: null, providerRequest: null, providerEventNote: null, providerEvents: [] });
      break;
    case "provider-request-state": {
      const patch = reduceProviderRequestEvent(st.providerRequest, p);
      if (!patch) break;
      setState((s2) => ({
        providerRequest: patch.providerRequest,
        providerEventNote: null,
        // Bounded UI-side diagnostic trail: proves which transitions actually
        // reached the frontend. Metadata only.
        providerEvents: [...s2.providerEvents, { state: patch.providerRequest.state, at: patch.providerRequest.at, requestId: patch.providerRequest.requestId }].slice(-20),
        ...(patch.clearStream ? { streamText: "" } : {}),
      }));
      if (patch.toast) toast(patch.toast.level, patch.toast.text);
      break;
    }
    case "assistant-push-rejected":
      // Metadata only: the page's text was dropped by Rust. Record why so the
      // wait card can explain a missing reply instead of silently spinning.
      setState({ providerEventNote: describePushRejection(p) });
      break;
    case "provider-login-unverified":
      setState({ providerLoginReason: p.reason ?? "Provider sign-in could not be verified; a send is still attempted." });
      break;
    case "provider-login-waiting":
      setState({ providerLoginWaiting: true, providerAuthOpen: true, view: "provider" });
      break;
    case "provider-login-state": {
      const returnedToChat = p.state === "logged_in" && getState().view === "provider";
      setState({
        providerLoginState: p.state ?? "unknown",
        providerLoginWaiting: p.state === "logged_out",
        providerBridgeError: p.state === "unknown" ? (p.reason ?? "Page state is unknown") : null,
        providerLoginReason: p.state === "logged_in" ? null : (p.reason ?? null),
        ...(returnedToChat ? { view: "chat" as const, providerAuthOpen: false } : {}),
      });
      if (returnedToChat) toast("success", t("home.backgroundNotice"));
      break;
    }
    case "provider-bridge-unreachable":
      // The chip would keep lying "Waiting for login…" — say what's actually wrong.
      toast("error", `${p.reason ?? `Can't reach ${p.adapter}'s chat`}. Neelima did not submit the prompt. Refresh the provider sign-in window or choose a configured API/local model.`);
      setState({
        providerLoginWaiting: false,
        providerBridgeError: p.reason ?? "Can't reach the embedded provider page",
      });
      break;
    case "adapters-reloaded":
      cmd.adaptersList().then((a) => setState({ adapters: a })).catch(() => {});
      break;
  }
}

export default App;
