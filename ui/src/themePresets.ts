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

const DARK_PRESETS: ThemePreset[] = [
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
      "--theme-aurora-1": "#26c28a",
      "--theme-aurora-2": "#1f8f7a",
      "--theme-aurora-3": "#8fd46a",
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
      "--theme-aurora-1": "#8a94a6",
      "--theme-aurora-2": "#5f6b7a",
      "--theme-aurora-3": "#9aa5b1",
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
      "--theme-aurora-1": "#5f7cff",
      "--theme-aurora-2": "#2fbfa4",
      "--theme-aurora-3": "#7c5cff",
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
      "--theme-aurora-1": "#4d9de0",
      "--theme-aurora-2": "#3fc4c0",
      "--theme-aurora-3": "#7f9de0",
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
      "--theme-aurora-1": "#7aa5c4",
      "--theme-aurora-2": "#5e8fa8",
      "--theme-aurora-3": "#9ab8cc",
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
      "--theme-aurora-1": "#2bb3a3",
      "--theme-aurora-2": "#1f8fa8",
      "--theme-aurora-3": "#6fd4b8",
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
      "--theme-aurora-1": "#4caf50",
      "--theme-aurora-2": "#2e8f5a",
      "--theme-aurora-3": "#a4d46a",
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
      "--theme-aurora-1": "#8bc34a",
      "--theme-aurora-2": "#5da13f",
      "--theme-aurora-3": "#c9e07a",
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
      "--theme-aurora-1": "#b5bf4d",
      "--theme-aurora-2": "#8a9440",
      "--theme-aurora-3": "#d4dc8a",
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
      "--theme-aurora-1": "#e0b24a",
      "--theme-aurora-2": "#c98f2f",
      "--theme-aurora-3": "#f0d489",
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
      "--theme-aurora-1": "#d1773a",
      "--theme-aurora-2": "#a85a30",
      "--theme-aurora-3": "#eda56a",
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
      "--theme-aurora-1": "#c46a6a",
      "--theme-aurora-2": "#9e4f55",
      "--theme-aurora-3": "#e39a8f",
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
      "--theme-aurora-1": "#e0608a",
      "--theme-aurora-2": "#b04470",
      "--theme-aurora-3": "#f29ab4",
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
      "--theme-aurora-1": "#a8456f",
      "--theme-aurora-2": "#7e3355",
      "--theme-aurora-3": "#d4729b",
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
      "--theme-aurora-1": "#a06ad4",
      "--theme-aurora-2": "#7b4aa8",
      "--theme-aurora-3": "#c998ea",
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
      "--theme-aurora-1": "#8b6ff5",
      "--theme-aurora-2": "#6a4fd0",
      "--theme-aurora-3": "#b49aff",
    },
  },
];

// Light presets are deliberately a separate row, not a pale copy of the dark
// set: each is a complete palette with dark ink, a near-white canvas and an
// accent dark enough to carry white button text. The custom theme path maps
// these tokens through Verde, so they behave exactly like the dark presets.
const LIGHT_PRESETS: ThemePreset[] = [
  {
    id: "ivory",
    name: "Ivory",
    colors: {
      "--theme-bg": "#f6f3ec",
      "--theme-surface": "#fbf9f4",
      "--theme-raised": "#fffdf9",
      "--theme-text": "#1f2723",
      "--theme-muted": "#5c6a63",
      "--theme-border": "#ddd7ca",
      "--theme-hover": "#ede8dd",
      "--theme-accent": "#0e7a52",
      "--theme-aurora-1": "#6fa88a",
      "--theme-aurora-2": "#3d9a8b",
      "--theme-aurora-3": "#a8c77a",
    },
  },
  {
    id: "mist",
    name: "Mist",
    colors: {
      "--theme-bg": "#f1f5f9",
      "--theme-surface": "#f8fafc",
      "--theme-raised": "#ffffff",
      "--theme-text": "#1b2530",
      "--theme-muted": "#5b6b7c",
      "--theme-border": "#d5dee8",
      "--theme-hover": "#e7eef5",
      "--theme-accent": "#1d63d8",
      "--theme-aurora-1": "#7fa8dd",
      "--theme-aurora-2": "#58b6c9",
      "--theme-aurora-3": "#a5b8e8",
    },
  },
  {
    id: "sage",
    name: "Sage",
    colors: {
      "--theme-bg": "#f3f7f1",
      "--theme-surface": "#f9fbf7",
      "--theme-raised": "#ffffff",
      "--theme-text": "#1e2a21",
      "--theme-muted": "#5c6e60",
      "--theme-border": "#d6e1d3",
      "--theme-hover": "#e7f0e3",
      "--theme-accent": "#2c7a4b",
      "--theme-aurora-1": "#75ad7c",
      "--theme-aurora-2": "#3f9f86",
      "--theme-aurora-3": "#a9cf7b",
    },
  },
  {
    id: "lavender",
    name: "Lavender",
    colors: {
      "--theme-bg": "#f6f2fb",
      "--theme-surface": "#fbf8fe",
      "--theme-raised": "#ffffff",
      "--theme-text": "#241e31",
      "--theme-muted": "#685e7a",
      "--theme-border": "#e0d7eb",
      "--theme-hover": "#eee7f7",
      "--theme-accent": "#6d3bd1",
      "--theme-aurora-1": "#a78bfa",
      "--theme-aurora-2": "#7c6bd0",
      "--theme-aurora-3": "#c7b8fa",
    },
  },
  {
    id: "sand",
    name: "Sand",
    colors: {
      "--theme-bg": "#f8f2e7",
      "--theme-surface": "#fcf8f0",
      "--theme-raised": "#fffdf8",
      "--theme-text": "#2b241b",
      "--theme-muted": "#71614e",
      "--theme-border": "#e5d8c3",
      "--theme-hover": "#f1e6d4",
      "--theme-accent": "#a64b0a",
      "--theme-aurora-1": "#d79a5a",
      "--theme-aurora-2": "#c07a46",
      "--theme-aurora-3": "#e7c98a",
    },
  },
  {
    id: "rosewater",
    name: "Rosewater",
    colors: {
      "--theme-bg": "#fbf1f4",
      "--theme-surface": "#fdf8fa",
      "--theme-raised": "#ffffff",
      "--theme-text": "#2d1f25",
      "--theme-muted": "#78606a",
      "--theme-border": "#eed7de",
      "--theme-hover": "#f7e7ec",
      "--theme-accent": "#b01b45",
      "--theme-aurora-1": "#e68ba8",
      "--theme-aurora-2": "#ce6b8f",
      "--theme-aurora-3": "#f2b9c8",
    },
  },
];

export const DARK_THEME_PRESETS: ThemePreset[] = DARK_PRESETS;
export const LIGHT_THEME_PRESETS: ThemePreset[] = LIGHT_PRESETS;
export const THEME_PRESETS: ThemePreset[] = [...DARK_PRESETS, ...LIGHT_PRESETS];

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
