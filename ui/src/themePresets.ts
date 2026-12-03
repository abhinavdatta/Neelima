// Ready-made colour themes, modelled on the Microsoft Edge theme row: a set of
// two-tone circular swatches next to the light/dark/system modes.
//
// A preset is a complete --theme-* palette applied through the existing
// "custom" theme path. That keeps the backend's validated theme enum small
// (light | dark | pure_dark | system | custom) while still offering many
// palettes, and it means a preset behaves exactly like a hand-written custom
// theme: same storage, same validation, same CSS mapping.
import {
  DEFAULT_CUSTOM_THEME,
  THEME_TOKENS,
  parseCustomTheme,
  type ThemePalette,
  type ThemeToken,
} from "./theme";

export interface ThemePreset {
  id: string;
  name: string;
  colors: Record<ThemeToken, string>;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "emerald",
    name: "Emerald",
    colors: {
      "--theme-bg": "#101613",
      "--theme-surface": "#161d19",
      "--theme-raised": "#1c2420",
      "--theme-text": "#e9efe9",
      "--theme-muted": "#98a79d",
      "--theme-border": "#26312b",
      "--theme-hover": "#212b25",
      "--theme-accent": "#22c07d",
    },
  },
  {
    id: "graphite",
    name: "Graphite",
    colors: {
      "--theme-bg": "#141414",
      "--theme-surface": "#1b1b1b",
      "--theme-raised": "#232323",
      "--theme-text": "#ececec",
      "--theme-muted": "#a2a2a2",
      "--theme-border": "#2f2f2f",
      "--theme-hover": "#262626",
      "--theme-accent": "#d4d4d4",
    },
  },
  {
    id: "midnight",
    name: "Midnight",
    colors: {
      "--theme-bg": "#0e1220",
      "--theme-surface": "#141a2a",
      "--theme-raised": "#1b2233",
      "--theme-text": "#e8ecf7",
      "--theme-muted": "#939db5",
      "--theme-border": "#26304a",
      "--theme-hover": "#1d2438",
      "--theme-accent": "#6b8afd",
    },
  },
  {
    id: "steel",
    name: "Steel",
    colors: {
      "--theme-bg": "#101820",
      "--theme-surface": "#16212b",
      "--theme-raised": "#1d2a36",
      "--theme-text": "#e6eef5",
      "--theme-muted": "#92a3b3",
      "--theme-border": "#27343f",
      "--theme-hover": "#1f2b36",
      "--theme-accent": "#4d9de0",
    },
  },
  {
    id: "slate",
    name: "Slate",
    colors: {
      "--theme-bg": "#151b1f",
      "--theme-surface": "#1c2429",
      "--theme-raised": "#242e34",
      "--theme-text": "#e8eef1",
      "--theme-muted": "#9aa8b0",
      "--theme-border": "#2c373e",
      "--theme-hover": "#222b31",
      "--theme-accent": "#7aa5c4",
    },
  },
  {
    id: "sea",
    name: "Sea",
    colors: {
      "--theme-bg": "#0f1a19",
      "--theme-surface": "#15211f",
      "--theme-raised": "#1c2a27",
      "--theme-text": "#e6f0ec",
      "--theme-muted": "#93a8a1",
      "--theme-border": "#263430",
      "--theme-hover": "#1d2825",
      "--theme-accent": "#2bb3a3",
    },
  },
  {
    id: "forest",
    name: "Forest",
    colors: {
      "--theme-bg": "#0f1712",
      "--theme-surface": "#15211a",
      "--theme-raised": "#1c2a22",
      "--theme-text": "#e8f0e9",
      "--theme-muted": "#97a89c",
      "--theme-border": "#263529",
      "--theme-hover": "#1c2820",
      "--theme-accent": "#4caf50",
    },
  },
  {
    id: "moss",
    name: "Moss",
    colors: {
      "--theme-bg": "#14180f",
      "--theme-surface": "#1b2016",
      "--theme-raised": "#23291d",
      "--theme-text": "#ecefe4",
      "--theme-muted": "#a3ab94",
      "--theme-border": "#2d3324",
      "--theme-hover": "#222819",
      "--theme-accent": "#8bc34a",
    },
  },
  {
    id: "olive",
    name: "Olive",
    colors: {
      "--theme-bg": "#17170f",
      "--theme-surface": "#1e1e14",
      "--theme-raised": "#26261b",
      "--theme-text": "#f0f0e4",
      "--theme-muted": "#a9a996",
      "--theme-border": "#30301f",
      "--theme-hover": "#252515",
      "--theme-accent": "#b5bf4d",
    },
  },
  {
    id: "gold",
    name: "Gold",
    colors: {
      "--theme-bg": "#1a160d",
      "--theme-surface": "#221d12",
      "--theme-raised": "#2b2517",
      "--theme-text": "#f2ecdd",
      "--theme-muted": "#b0a58c",
      "--theme-border": "#342c1c",
      "--theme-hover": "#292314",
      "--theme-accent": "#e0b24a",
    },
  },
  {
    id: "copper",
    name: "Copper",
    colors: {
      "--theme-bg": "#1a1310",
      "--theme-surface": "#221a15",
      "--theme-raised": "#2b211a",
      "--theme-text": "#f3eae4",
      "--theme-muted": "#b5a396",
      "--theme-border": "#352720",
      "--theme-hover": "#2a1f18",
      "--theme-accent": "#d1773a",
    },
  },
  {
    id: "clay",
    name: "Clay",
    colors: {
      "--theme-bg": "#1a1417",
      "--theme-surface": "#221a1e",
      "--theme-raised": "#2b2126",
      "--theme-text": "#f2e9ec",
      "--theme-muted": "#b3a0a6",
      "--theme-border": "#35262c",
      "--theme-hover": "#2a1f24",
      "--theme-accent": "#c46a6a",
    },
  },
  {
    id: "rose",
    name: "Rose",
    colors: {
      "--theme-bg": "#1a1216",
      "--theme-surface": "#22181d",
      "--theme-raised": "#2b1f25",
      "--theme-text": "#f4e9ee",
      "--theme-muted": "#b7a0aa",
      "--theme-border": "#35262d",
      "--theme-hover": "#2a1e24",
      "--theme-accent": "#e0608a",
    },
  },
  {
    id: "wine",
    name: "Wine",
    colors: {
      "--theme-bg": "#170f13",
      "--theme-surface": "#1f1419",
      "--theme-raised": "#281a20",
      "--theme-text": "#f0e6ea",
      "--theme-muted": "#b09aa2",
      "--theme-border": "#322029",
      "--theme-hover": "#261820",
      "--theme-accent": "#a8456f",
    },
  },
  {
    id: "plum",
    name: "Plum",
    colors: {
      "--theme-bg": "#150f19",
      "--theme-surface": "#1c1421",
      "--theme-raised": "#241a2a",
      "--theme-text": "#ede5f2",
      "--theme-muted": "#a89ab2",
      "--theme-border": "#2e2336",
      "--theme-hover": "#25192c",
      "--theme-accent": "#a06ad4",
    },
  },
  {
    id: "violet",
    name: "Violet",
    colors: {
      "--theme-bg": "#120f1c",
      "--theme-surface": "#181428",
      "--theme-raised": "#1f1a33",
      "--theme-text": "#ece8f8",
      "--theme-muted": "#a49dbd",
      "--theme-border": "#282141",
      "--theme-hover": "#201a35",
      "--theme-accent": "#8b6ff5",
    },
  },
];

/** The palette a preset writes into `settings.custom_theme`. */
export function presetThemeJson(preset: ThemePreset): string {
  return JSON.stringify(preset.colors, null, 2);
}

/**
 * The preset whose palette matches `customTheme`, if any. A hand-edited custom
 * theme matches nothing, which is what makes the eyedropper swatch the only
 * selected circle in that case.
 */
export function activePreset(customTheme: string): ThemePreset | null {
  const parsed = parseCustomTheme(customTheme || DEFAULT_CUSTOM_THEME);
  if (parsed.error) return null;
  const normalize = (value?: string) => (value ?? "").trim().toLowerCase();
  return (
    THEME_PRESETS.find((preset) =>
      THEME_TOKENS.every((token) => normalize(parsed.colors[token]) === normalize(preset.colors[token])),
    ) ?? null
  );
}

/** Two-tone swatch colours: the raised tone over the canvas tone. */
export function swatchColors(colors: ThemePalette): { face: string; base: string } {
  return {
    face: colors["--theme-raised"] ?? colors["--theme-surface"] ?? "#1c2420",
    base: colors["--theme-bg"] ?? "#101613",
  };
}

export const DEFAULT_PRESET = THEME_PRESETS[0];
