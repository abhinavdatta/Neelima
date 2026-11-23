// Terminal palette resolution.
//
// The terminal must belong to Neelima's surface, not to the host console: its
// background, foreground, cursor and selection come from the same semantic
// tokens as the rest of the window, and its ANSI ramp is curated per theme so
// that errors, warnings and successful output stay distinguishable in both
// light and dark.
//
// Kept pure (no DOM, no xterm import) so the mapping can be unit-tested. The
// panel supplies a token reader built on getComputedStyle; a user theme only
// defines --theme-*, so the ramp is chosen from the resolved background's
// luminance rather than from the theme name.

export type TerminalScheme = "light" | "dark";

/** A complete xterm ITheme subset; every field is resolved, never undefined. */
export interface TerminalPalette {
  background: string;
  foreground: string;
  cursor: string;
  cursorAccent: string;
  selectionBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

/** ANSI names in xterm's field order; also the order tests iterate. */
export const ANSI_FIELDS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const;

/** Last-resort ramps, used only when a token is missing (user themes). */
export const ANSI_RAMPS: Record<TerminalScheme, Record<(typeof ANSI_FIELDS)[number], string>> = {
  light: {
    black: "#131815",
    red: "#a62c2c",
    green: "#097046",
    yellow: "#8a5a12",
    blue: "#1f5fa8",
    magenta: "#8a3b8f",
    cyan: "#0f6e73",
    white: "#5b655e",
    brightBlack: "#46514a",
    brightRed: "#c93b3b",
    brightGreen: "#0a8253",
    brightYellow: "#9a6719",
    brightBlue: "#2d78c8",
    brightMagenta: "#a34ea8",
    brightCyan: "#137f85",
    brightWhite: "#26302a",
  },
  dark: {
    black: "#7c8b81",
    red: "#e08484",
    green: "#35d495",
    yellow: "#e5a13d",
    blue: "#7fb2f0",
    magenta: "#d99ae5",
    cyan: "#6fd3d8",
    white: "#e9efe9",
    brightBlack: "#98a79d",
    brightRed: "#f0a0a0",
    brightGreen: "#4fe3a6",
    brightYellow: "#f2b95e",
    brightBlue: "#a3c9f7",
    brightMagenta: "#e8b6f0",
    brightCyan: "#8ee6ea",
    brightWhite: "#ffffff",
  },
};

/** CSS custom property that carries each ANSI slot. */
export const ANSI_TOKEN: Record<(typeof ANSI_FIELDS)[number], string> = {
  black: "--v-term-black",
  red: "--v-term-red",
  green: "--v-term-green",
  yellow: "--v-term-yellow",
  blue: "--v-term-blue",
  magenta: "--v-term-magenta",
  cyan: "--v-term-cyan",
  white: "--v-term-white",
  brightBlack: "--v-term-bright-black",
  brightRed: "--v-term-bright-red",
  brightGreen: "--v-term-bright-green",
  brightYellow: "--v-term-bright-yellow",
  brightBlue: "--v-term-bright-blue",
  brightMagenta: "--v-term-bright-magenta",
  brightCyan: "--v-term-bright-cyan",
  brightWhite: "--v-term-bright-white",
};

export type TokenReader = (token: string, fallback?: string) => string;

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Parse #rgb/#rgba/#rrggbb/#rrggbbaa and rgb()/rgba() (space or comma). */
export function parseColor(value: string): Rgba | null {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return null;
  if (text.startsWith("#")) {
    const hex = text.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const [r, g, b, a] = hex.split("").map((c) => parseInt(c + c, 16));
      return { r, g, b, a: a === undefined ? 1 : a / 255 };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b].some((n) => Number.isNaN(n))) return null;
      return { r, g, b, a };
    }
    return null;
  }
  const match = text.match(/^rgba?\(([^)]+)\)$/);
  if (!match) return null;
  const parts = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((n) => Number.isNaN(n))) return null;
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
}

/** WCAG relative luminance. Unparseable colors contribute 0 (treated dark). */
export function relativeLuminance(value: string): number {
  const color = parseColor(value);
  if (!color) return 0;
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** WCAG contrast ratio between two colors, rounded to two decimals. */
export function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

/** Which curated ramp suits this background. */
export function schemeForBackground(background: string): TerminalScheme {
  return relativeLuminance(background) > 0.35 ? "light" : "dark";
}

/**
 * Resolve a complete palette from CSS tokens. Token values win; a missing
 * token falls back to the ramp selected from the background's luminance, so a
 * user-authored theme (which only defines --theme-*) still gets readable ANSI
 * colors instead of xterm's built-in defaults.
 */
export function terminalTheme(read: TokenReader): TerminalPalette {
  const background = read("--v-term-bg", read("--theme-bg", "#ffffff"));
  const scheme = schemeForBackground(background);
  const ramp = ANSI_RAMPS[scheme];
  const foreground = read("--v-term-fg", read("--theme-text", scheme === "dark" ? "#e9efe9" : "#131815"));

  const palette: TerminalPalette = {
    background,
    foreground,
    cursor: read("--v-term-cursor", read("--theme-accent", ramp.green)),
    cursorAccent: read("--v-term-cursor-accent", background),
    selectionBackground: read("--v-term-selection", scheme === "dark" ? "rgba(53, 212, 149, 0.28)" : "rgba(11, 138, 84, 0.22)"),
    ...ramp,
  };

  for (const field of ANSI_FIELDS) {
    const token = read(ANSI_TOKEN[field], ramp[field]);
    // An empty custom property resolves to "" — keep the curated fallback.
    if (token) palette[field] = token;
  }
  return palette;
}

/** True when every ANSI slot is distinguishable from the background and each other. */
export function paletteDiagnostics(palette: TerminalPalette): {
  minimumAnsiContrast: number;
  duplicateColors: string[];
  foregroundContrast: number;
} {
  const normalized = ANSI_FIELDS.map((field) => String(palette[field]).trim().toLowerCase());
  const seen = new Map<string, number>();
  const duplicateColors: string[] = [];
  normalized.forEach((color, index) => {
    const count = seen.get(color) ?? 0;
    seen.set(color, count + 1);
    if (count === 1) duplicateColors.push(ANSI_FIELDS[index]);
  });
  const minimumAnsiContrast = Math.min(
    ...ANSI_FIELDS.map((field) => contrastRatio(palette[field], palette.background)),
  );
  return {
    minimumAnsiContrast,
    duplicateColors,
    foregroundContrast: contrastRatio(palette.foreground, palette.background),
  };
}
