// Small, pure appearance helpers shared by Settings and the application shell.
// Keeping these independent of the DOM lets the palette/mode/glow contract be
// tested without a browser and keeps the Settings draft logic explicit.
import type { AppearanceSettings, AuroraBrightness, AuroraSpeed, AuroraStyle, ColorPalette, GlowIntensity, Settings, StudyInterface, ThemeMode } from "./types";
import { normalizeAppearance, resolvedCombination, refreshedColorHex, CUSTOM_COMBINATION_ID } from "./refreshedPalette";

export function appearanceOf(settings: Settings): AppearanceSettings {
  return normalizeAppearance(settings.appearance);
}

export function resolvedAppearanceMode(theme: ThemeMode, prefersDark: boolean): "light" | "dark" | "custom" {
  if (theme === "custom") return "custom";
  if (theme === "system") return prefersDark ? "dark" : "light";
  return theme === "light" ? "light" : "dark";
}

/** Changing the palette never changes the light/dark/system choice. */
export function withPalette(settings: Settings, palette: ColorPalette): Settings {
  return {
    ...settings,
    appearance: { ...appearanceOf(settings), palette },
  };
}

/** Selecting a curated/custom combination lives inside Refreshed Colors. */
export function withCombination(settings: Settings, combination: string): Settings {
  const appearance = appearanceOf(settings);
  return {
    ...settings,
    appearance: {
      ...appearance,
      palette: "refreshed",
      combination: combination === CUSTOM_COMBINATION_ID ? CUSTOM_COMBINATION_ID : combination,
    },
  };
}

/** Editing custom roles keeps the custom combination selected. */
export function withCustomCombination(
  settings: Settings,
  custom: Partial<AppearanceSettings["custom"]>,
): Settings {
  const appearance = appearanceOf(settings);
  return {
    ...settings,
    appearance: {
      ...appearance,
      palette: "refreshed",
      combination: CUSTOM_COMBINATION_ID,
      custom: { ...appearance.custom, ...custom },
    },
  };
}

/** Study Mode interface choice is orthogonal to palette and mode. Classic is
 *  the shipped layout; "new" applies the next time Study Mode opens. */
export function withStudyInterface(settings: Settings, studyInterface: StudyInterface): Settings {
  return {
    ...settings,
    appearance: { ...appearanceOf(settings), study_interface: studyInterface },
  };
}

/** Glow is orthogonal to both palette and mode. */
export function withGlow(settings: Settings, glow: GlowIntensity): Settings {
  return {
    ...settings,
    appearance: { ...appearanceOf(settings), glow },
  };
}

/** The aurora layer is orthogonal to palette and mode too: it renders behind
 *  every theme, and custom themes can recolor it with --theme-aurora-1/2/3. */
export function withAurora(settings: Settings, aurora_enabled: boolean): Settings {
  return {
    ...settings,
    appearance: { ...appearanceOf(settings), aurora_enabled },
  };
}

/** Wave tempo is part of the aurora subsection: it only changes how fast the
 *  glow loops run (`--wave-speed`), never whether the aurora shows. */
export function withAuroraSpeed(settings: Settings, aurora_speed: AuroraSpeed): Settings {
  return {
    ...settings,
    appearance: { ...appearanceOf(settings), aurora_speed },
  };
}

/** Motion style is part of the aurora subsection: it swaps the waves loops
 *  for the bloom pulses (`data-aurora-style`), never whether the aurora shows. */
export function withAuroraStyle(settings: Settings, aurora_style: AuroraStyle): Settings {
  return {
    ...settings,
    appearance: { ...appearanceOf(settings), aurora_style },
  };
}

/** Brightness is part of the aurora subsection: it scales the glow strength
 *  (`--aurora-brightness`) for both styles, never whether the aurora shows. */
export function withAuroraBrightness(settings: Settings, aurora_brightness: AuroraBrightness): Settings {
  return {
    ...settings,
    appearance: { ...appearanceOf(settings), aurora_brightness },
  };
}

/** Choosing a base mode never changes the independent palette or glow choice.
 *  The legacy custom editor owns the visible theme while it is selected; the
 *  saved Refreshed choice is preserved for when the user returns to a built-in
 *  mode. */
export function withThemeMode(settings: Settings, theme: ThemeMode): Settings {
  return {
    ...settings,
    theme,
    appearance: appearanceOf(settings),
  };
}

/** A curated Cosmic Glass preset installs a legacy custom theme. */
export function withCosmicPreset(settings: Settings, customTheme: string): Settings {
  return {
    ...settings,
    theme: "custom",
    custom_theme: customTheme,
    appearance: { ...appearanceOf(settings), palette: "cosmic" },
  };
}

/** Convenience for the swatch preview: the three base colours of the selected
 *  combination, not the derived dark/light surfaces. */
export function combinationBaseColors(settings: Settings): { dominant: string; secondary: string; accent: string } {
  const combination = resolvedCombination(appearanceOf(settings));
  return {
    dominant: refreshedColorHex(combination.dominant),
    secondary: refreshedColorHex(combination.secondary),
    accent: refreshedColorHex(combination.accent),
  };
}
