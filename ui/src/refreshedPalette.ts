// Refreshed Colors is an appearance layer, not another ThemeMode. The user's
// light/dark/system/custom choice stays the canvas; this module derives a
// second semantic palette for it and separate glow tokens. All values are
// computed locally from the fixed nine-colour collection.
import type { AppearanceSettings, AuroraBrightness, AuroraSpeed, AuroraStyle, GlowIntensity } from "./types";

export interface RefreshedColor {
  id: string;
  name: string;
  hex: string;
}

export const REFRESHED_COLORS: readonly RefreshedColor[] = [
  { id: "gilded", name: "Gilded", hex: "#B07D38" },
  { id: "nebula", name: "Nebula", hex: "#36139C" },
  { id: "galaxy", name: "Galaxy", hex: "#3B0D7A" },
  { id: "platinum", name: "Platinum", hex: "#8C8D92" },
  { id: "tanzanite", name: "Tanzanite", hex: "#281948" },
  { id: "violetta", name: "Violetta", hex: "#3D097D" },
  { id: "lilac", name: "Lilac", hex: "#602B5B" },
  { id: "juniper", name: "Juniper", hex: "#496C18" },
  { id: "champagne", name: "Champagne", hex: "#9B8053" },
] as const;

const COLOR_BY_ID: Record<string, RefreshedColor> = Object.fromEntries(
  REFRESHED_COLORS.map((color) => [color.id, color]),
);

export interface RefreshedCombination {
  id: string;
  name: string;
  dominant: string;
  secondary: string;
  accent: string;
}

export const REFRESHED_COMBINATIONS: readonly RefreshedCombination[] = [
  { id: "tanzanite_luxe", name: "Tanzanite Luxe", dominant: "tanzanite", secondary: "lilac", accent: "gilded" },
  { id: "nebula_galaxy", name: "Nebula Galaxy", dominant: "galaxy", secondary: "nebula", accent: "champagne" },
  { id: "violet_spectrum", name: "Violet Spectrum", dominant: "galaxy", secondary: "violetta", accent: "platinum" },
  { id: "royal_nebula", name: "Royal Nebula", dominant: "tanzanite", secondary: "nebula", accent: "gilded" },
  { id: "plum_champagne", name: "Plum Champagne", dominant: "tanzanite", secondary: "lilac", accent: "champagne" },
  { id: "cosmic_juniper", name: "Cosmic Juniper", dominant: "galaxy", secondary: "juniper", accent: "gilded" },
  { id: "violetta_platinum", name: "Violetta Platinum", dominant: "tanzanite", secondary: "violetta", accent: "platinum" },
  { id: "golden_nebula", name: "Golden Nebula", dominant: "galaxy", secondary: "champagne", accent: "gilded" },
] as const;

export const CUSTOM_COMBINATION_ID = "custom";

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  palette: "cosmic",
  combination: "tanzanite_luxe",
  custom: { dominant: "tanzanite", secondary: "lilac", accent: "gilded" },
  glow: "off",
  wallpaper_color: null,
  aurora_enabled: true,
  aurora_speed: "normal",
  aurora_style: "waves",
  aurora_brightness: "normal",
};

/** The three wave-speed choices and their CSS divisors (see aurora.css:
 *  loop durations are `calc(<base>s / var(--wave-speed))`). */
export const AURORA_SPEEDS: readonly { id: AuroraSpeed; label: string; divisor: string }[] = [
  { id: "calm", label: "Calm", divisor: "1.8" },
  { id: "normal", label: "Normal", divisor: "1" },
  { id: "lively", label: "Lively", divisor: "0.6" },
] as const;

export function isAuroraSpeed(value: unknown): value is AuroraSpeed {
  return value === "calm" || value === "normal" || value === "lively";
}

/** The CSS `--wave-speed` value for a speed choice; unknown means normal. */
export function auroraSpeedDivisor(value: unknown): string {
  return AURORA_SPEEDS.find((speed) => speed.id === value)?.divisor ?? "1";
}

/** The two motion styles the user can pick (Settings → Appearance → Aurora). */
export const AURORA_STYLES: readonly { id: AuroraStyle; label: string; description: string }[] = [
  { id: "waves", label: "Waves", description: "Drifting curtains of light" },
  { id: "bloom", label: "Bloom", description: "Pulsing orbs with light rings" },
  { id: "flower", label: "Flower", description: "Petal bloom that opens and closes" },
] as const;

export function isAuroraStyle(value: unknown): value is AuroraStyle {
  return value === "waves" || value === "bloom" || value === "flower";
}

/** The `data-aurora-style` value for a style choice; unknown means waves. */
export function auroraStyleValue(value: unknown): AuroraStyle {
  return isAuroraStyle(value) ? value : "waves";
}

/** The three brightness choices and their CSS strength multipliers (see
 *  aurora.css: each glow alpha is `min(0.85, base * var(--aurora-brightness))`). */
export const AURORA_BRIGHTNESSES: readonly { id: AuroraBrightness; label: string; factor: string }[] = [
  { id: "dim", label: "Dim", factor: "0.55" },
  { id: "normal", label: "Normal", factor: "1" },
  { id: "bright", label: "Bright", factor: "1.45" },
] as const;

export function isAuroraBrightness(value: unknown): value is AuroraBrightness {
  return value === "dim" || value === "normal" || value === "bright";
}

/** The CSS `--aurora-brightness` value for a brightness choice; unknown means normal. */
export function auroraBrightnessFactor(value: unknown): string {
  return AURORA_BRIGHTNESSES.find((item) => item.id === value)?.factor ?? "1";
}

export function isRefreshedColorId(value: unknown): value is string {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(COLOR_BY_ID, value);
}

export function refreshedColor(id: string): RefreshedColor {
  return COLOR_BY_ID[id] ?? REFRESHED_COLORS[0];
}

export function refreshedColorHex(id: string): string {
  return refreshedColor(id).hex;
}

/** A custom combination must be three distinct collection colours. */
export function isValidCustomCombination(custom: { dominant: string; secondary: string; accent: string }): boolean {
  return (
    isRefreshedColorId(custom.dominant) &&
    isRefreshedColorId(custom.secondary) &&
    isRefreshedColorId(custom.accent) &&
    new Set([custom.dominant, custom.secondary, custom.accent]).size === 3
  );
}

export function normalizeAppearance(value?: Partial<AppearanceSettings> | null): AppearanceSettings {
  const combination =
    value?.combination === CUSTOM_COMBINATION_ID ||
    REFRESHED_COMBINATIONS.some((item) => item.id === value?.combination)
      ? value!.combination!
      : DEFAULT_APPEARANCE.combination;
  const custom = value?.custom && isValidCustomCombination(value.custom)
    ? { ...value.custom }
    : { ...DEFAULT_APPEARANCE.custom };
  return {
    palette: value?.palette === "refreshed" ? "refreshed" : "cosmic",
    combination,
    custom,
    glow: value?.glow === "subtle" || value?.glow === "enhanced" ? value.glow : "off",
    wallpaper_color: typeof value?.wallpaper_color === "string" && /^#[0-9a-f]{6}$/i.test(value.wallpaper_color)
      ? value.wallpaper_color.toLowerCase() : null,
    // Absent means on: the aurora ships enabled for every theme, and older
    // profiles must not lose it when their settings.json is normalized.
    aurora_enabled: value?.aurora_enabled !== false,
    // Absent or unrecognised means normal (the shipped wave tempo).
    aurora_speed: isAuroraSpeed(value?.aurora_speed) ? value.aurora_speed : "normal",
    // Absent or unrecognised means waves (the shipped drift).
    aurora_style: isAuroraStyle(value?.aurora_style) ? value.aurora_style : "waves",
    // Absent or unrecognised means normal brightness (the shipped look).
    aurora_brightness: isAuroraBrightness(value?.aurora_brightness) ? value.aurora_brightness : "normal",
    // Study Mode interface choice: absent loads as classic, so keep only the
    // two documented values. Dropping it here made the choice impossible to save.
    ...(value?.study_interface === "classic" || value?.study_interface === "new"
      ? { study_interface: value.study_interface }
      : {}),
  };
}

/** Derive a compact Material You palette from a wallpaper sample. */
export function deriveWallpaperTheme(seed: string, mode: "light" | "dark"): Record<string, string> {
  const base = seed.toLowerCase();
  const light = mode === "light";
  const canvas = mix(base, light ? "#ffffff" : "#101216", light ? 0.94 : 0.88);
  const surface = mix(base, light ? "#ffffff" : "#1a1b20", light ? 0.90 : 0.78);
  const raised = mix(base, light ? "#ffffff" : "#24252b", light ? 0.84 : 0.66);
  const accent = mix(base, light ? "#101216" : "#ffffff", light ? 0.34 : 0.72);
  const ink = light ? "#191b20" : "#e5e1e9";
  const muted = light ? "#5e5b63" : "#c5c0ca";
  return {
    "--v-canvas": canvas, "--v-surface": surface, "--v-surface-2": raised,
    "--v-stage": mix(canvas, surface, 0.55),
    "--v-rail": mix(canvas, base, light ? 0.08 : 0.20),
    "--v-ink": ink, "--v-ink-2": light ? "#35343a" : "#d0cbd4",
    "--v-muted": muted, "--v-faint": light ? "#77747c" : "#aaa5af",
    "--v-line": mix(surface, base, light ? 0.20 : 0.42),
    "--v-line-2": mix(surface, base, light ? 0.32 : 0.58),
    "--v-mint-line": mix(surface, base, light ? 0.34 : 0.52),
    "--v-accent": accent, "--v-accent-2": mix(base, light ? "#ffffff" : "#000000", light ? 0.28 : 0.12),
    "--v-accent-fill": mix(canvas, base, light ? 0.18 : 0.34),
    "--v-accent-fill-hover": mix(canvas, base, light ? 0.26 : 0.44),
    "--v-accent-deep": light ? mix(base, "#000000", 0.42) : mix(base, "#ffffff", 0.42),
    "--v-accent-ink": light ? "#ffffff" : "#211c27",
    "--v-mint": mix(base, light ? "#ffffff" : "#ffffff", light ? 0.82 : 0.70),
    "--v-bubble": mix(surface, base, light ? 0.15 : 0.30),
    "--v-bubble-line": mix(surface, base, light ? 0.24 : 0.42),
    "--v-ok": light ? "#32624a" : "#94d7b2", "--v-warn": light ? "#8a5512" : "#efbd69",
    "--v-danger": light ? "#a33f48" : "#ff9ba1",
    "--v-shadow": light ? "0 8px 24px rgb(31 42 68 / .12)" : "0 10px 30px rgb(0 0 0 / .28)",
    "--v-shadow-lg": light ? "0 18px 48px rgb(31 42 68 / .18)" : "0 20px 56px rgb(0 0 0 / .38)",
    "--v-shadow-em": light ? "0 5px 18px color-mix(in srgb, " + accent + " 22%, transparent)" : "0 6px 22px color-mix(in srgb, " + accent + " 32%, transparent)",
    "--v-term-bg": surface, "--v-term-fg": ink, "--v-term-cursor": accent,
    "--v-term-cursor-accent": accent, "--v-term-selection": mix(surface, accent, 0.32),
  };
}

export const WALLPAPER_THEME_TOKENS = [
  "--v-canvas", "--v-surface", "--v-surface-2", "--v-rail", "--v-stage",
  "--v-ink", "--v-ink-2", "--v-muted", "--v-faint", "--v-line", "--v-line-2",
  "--v-mint", "--v-mint-line", "--v-bubble", "--v-bubble-line", "--v-accent",
  "--v-accent-2", "--v-accent-fill", "--v-accent-fill-hover", "--v-accent-deep", "--v-accent-ink",
  "--v-warn", "--v-danger", "--v-shadow", "--v-shadow-lg", "--v-shadow-em",
  "--v-term-bg", "--v-term-fg", "--v-term-cursor", "--v-term-cursor-accent",
  "--v-term-selection",
] as const;

export function resolvedCombination(appearance: AppearanceSettings): RefreshedCombination {
  const normalized = normalizeAppearance(appearance);
  if (normalized.combination === CUSTOM_COMBINATION_ID) {
    return { id: CUSTOM_COMBINATION_ID, name: "Custom combination", ...normalized.custom };
  }
  return REFRESHED_COMBINATIONS.find((item) => item.id === normalized.combination) ?? REFRESHED_COMBINATIONS[0];
}

export function colorName(id: string): string {
  return refreshedColor(id).name;
}

// ---------------------------------------------------------------------------
// Colour maths. The inputs are the fixed palette values above; this is not a
// general CSS colour parser and never accepts renderer-authored colour strings.

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const value = hex.replace("#", "");
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, "0")).join("")}`;
}

/** `weightB` is the share of `b`: mix(a, b, 0) === a, mix(a, b, 1) === b. */
export function mix(a: string, b: string, weightB: number): string {
  const left = parseHex(a);
  const right = parseHex(b);
  const t = Math.min(1, Math.max(0, weightB));
  return toHex([
    left[0] + (right[0] - left[0]) * t,
    left[1] + (right[1] - left[1]) * t,
    left[2] + (right[2] - left[2]) * t,
  ]);
}

export function lighten(hex: string, amount: number): string {
  return mix(hex, "#ffffff", amount);
}

export function darken(hex: string, amount: number): string {
  return mix(hex, "#000000", amount);
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha))})`;
}

export function relativeLuminance(hex: string): number {
  const channels = parseHex(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function readableInk(background: string): string {
  return contrastRatio(background, "#FFFFFF") >= contrastRatio(background, "#1B1026")
    ? "#FFFFFF"
    : "#1B1026";
}

/** Nudge a colour toward black or white until it clears the requested ratio. */
export function ensureContrast(foreground: string, background: string, target = 4.5): string {
  // Pick whichever endpoint can actually reach the target. A mid-tone surface
  // can be impossible to clear with white (for example #926d91 tops out at
  // 4.36:1), so choosing by luminance alone can silently return a value that
  // still fails. Comparing both endpoints keeps the repair honest.
  const direction = contrastRatio("#FFFFFF", background) >= contrastRatio("#000000", background)
    ? "#FFFFFF"
    : "#000000";
  let result = foreground;
  for (let step = 0; step < 32 && contrastRatio(result, background) < target; step += 1) {
    result = mix(result, direction, 0.08);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Semantic tokens.

export const REFRESHED_THEME_TOKENS = [
  "--theme-bg",
  "--theme-sidebar",
  "--theme-surface",
  "--theme-raised",
  "--theme-elevated",
  "--theme-highest",
  "--theme-text",
  "--theme-text-secondary",
  "--theme-muted",
  "--theme-disabled",
  "--theme-accent",
  "--theme-accent-secondary",
  "--theme-selected",
  "--theme-selected-text",
  "--theme-border",
  "--theme-focus",
  "--theme-hover",
  "--theme-success",
  "--theme-warning",
  "--theme-error",
  "--theme-info",
  "--theme-glow-purple",
  "--theme-glow-gold",
  "--theme-glow-teal",
] as const;

export const REFRESHED_VERDE_TOKENS = [
  "--v-canvas",
  "--v-surface",
  "--v-surface-2",
  "--v-rail",
  "--v-stage",
  "--v-ink",
  "--v-ink-2",
  "--v-muted",
  "--v-faint",
  "--v-line",
  "--v-line-2",
  "--v-mint",
  "--v-mint-line",
  "--v-bubble",
  "--v-bubble-line",
  "--v-accent",
  "--v-accent-fill",
  "--v-accent-fill-hover",
  "--v-accent-deep",
  "--v-accent-ink",
  "--v-warn",
  "--v-danger",
  "--v-shadow",
  "--v-shadow-lg",
  "--v-shadow-em",
  "--v-term-bg",
  "--v-term-fg",
  "--v-term-cursor",
  "--v-term-cursor-accent",
  "--v-term-selection",
] as const;

export type RefreshedToken = typeof REFRESHED_THEME_TOKENS[number] | typeof REFRESHED_VERDE_TOKENS[number];
export type RefreshedTokens = Record<RefreshedToken, string>;

const STATUS = {
  dark: { success: "#55d6a1", warning: "#ffc56b", error: "#ff858c", info: "#83b9ff" },
  light: { success: "#137b50", warning: "#8a5a12", error: "#b32638", info: "#245ea8" },
} as const;

export function deriveRefreshedTheme(
  combination: RefreshedCombination,
  mode: "light" | "dark",
): RefreshedTokens {
  const dominant = refreshedColorHex(combination.dominant);
  const secondary = refreshedColorHex(combination.secondary);
  const accent = refreshedColorHex(combination.accent);
  const status = STATUS[mode];

  if (mode === "dark") {
    // Platinum is a metallic supporting colour, never a large dark field. A
    // custom combination may still select it as its dominant role; in that
    // case derive a near-black foundation and keep the metal as an accent.
    const darkBase = combination.dominant === "platinum"
      ? mix(dominant, "#0b0b10", 0.82)
      : dominant;
    const bg = darken(darkBase, 0.06);
    const sidebar = darken(mix(darkBase, secondary, 0.1), 0.12);
    const surface = lighten(mix(darkBase, secondary, 0.18), 0.015);
    const raised = lighten(surface, 0.045);
    const elevated = lighten(surface, 0.08);
    const highest = lighten(surface, 0.115);
    const text = "#f7f1fb";
    const textSecondary = mix(text, secondary, 0.2);
    const muted = ensureContrast(mix(text, secondary, 0.35), surface, 4.5);
    const disabled = mix(muted, surface, 0.4);
    const border = mix(surface, "#ffffff", 0.16);
    const borderStrong = mix(surface, "#ffffff", 0.28);
    // Selected surfaces stay close to the working surface, and the accent text
    // is solved against that tint rather than only the plain surface. A strong
    // secondary wash would make selected navigation and status chips
    // unreadable even though the base surface passed.
    const selected = mix(secondary, surface, 0.88);
    const accentText = ensureContrast(accent, selected, 4.5);
    const accentFill = accent;
    const accentInk = readableInk(accentFill);
    const accentHover = lighten(accentFill, 0.1);
    const selectedBorder = mix(secondary, accent, 0.35);
    const selectedText = ensureContrast(text, selected, 4.5);
    const bubble = lighten(surface, 0.06);
    const bubbleBorder = mix(secondary, accent, 0.25);
    const hover = mix(surface, accent, 0.08);
    const focus = accentText;

    return {
      "--theme-bg": bg,
      "--theme-sidebar": sidebar,
      "--theme-surface": surface,
      "--theme-raised": raised,
      "--theme-elevated": elevated,
      "--theme-highest": highest,
      "--theme-text": text,
      "--theme-text-secondary": textSecondary,
      "--theme-muted": muted,
      "--theme-disabled": disabled,
      "--theme-accent": accent,
      "--theme-accent-secondary": secondary,
      "--theme-selected": selected,
      "--theme-selected-text": selectedText,
      "--theme-border": border,
      "--theme-focus": focus,
      "--theme-hover": hover,
      "--theme-success": status.success,
      "--theme-warning": status.warning,
      "--theme-error": status.error,
      "--theme-info": status.info,
      "--theme-glow-purple": "#a78bfa",
      "--theme-glow-gold": "#d6a85a",
      "--theme-glow-teal": "#2dd4bf",

      "--v-canvas": bg,
      "--v-surface": surface,
      "--v-surface-2": raised,
      "--v-rail": sidebar,
      "--v-stage": bg,
      "--v-ink": text,
      "--v-ink-2": textSecondary,
      "--v-muted": muted,
      "--v-faint": muted,
      "--v-line": border,
      "--v-line-2": borderStrong,
      "--v-mint": selected,
      "--v-mint-line": selectedBorder,
      "--v-bubble": bubble,
      "--v-bubble-line": bubbleBorder,
      "--v-accent": accent,
      "--v-accent-fill": accentFill,
      "--v-accent-fill-hover": accentHover,
      "--v-accent-deep": accentText,
      "--v-accent-ink": accentInk,
      "--v-warn": status.warning,
      "--v-danger": status.error,
      "--v-shadow": "0 2px 12px -6px rgba(0, 0, 0, .55)",
      "--v-shadow-lg": "0 18px 44px -18px rgba(0, 0, 0, .65)",
      "--v-shadow-em": `0 6px 18px -10px ${rgba(accent, 0.55)}`,
      "--v-term-bg": surface,
      "--v-term-fg": text,
      "--v-term-cursor": accentFill,
      "--v-term-cursor-accent": accentInk,
      "--v-term-selection": rgba(accent, 0.26),
    };
  }

  // Light: tint the neutrals from the selected combination rather than reusing
  // the dark surfaces. Platinum and Champagne are only accents here; they never
  // become a large light-mode field.
  const bg = mix(dominant, "#faf6fc", 0.92);
  const sidebar = mix(dominant, "#f4eef7", 0.86);
  const surface = "#ffffff";
  const raised = mix(secondary, "#ffffff", 0.92);
  const elevated = mix(secondary, "#ffffff", 0.87);
  const highest = mix(secondary, "#ffffff", 0.8);
  const text = "#241733";
  const textSecondary = "#4b3b59";
  const muted = ensureContrast(mix(secondary, "#6d5e78", 0.85), surface, 4.5);
  const disabled = mix(muted, "#ffffff", 0.45);
  const border = mix(secondary, "#d8cfe1", 0.35);
  const borderStrong = mix(secondary, "#bfb3cc", 0.45);
  // Solve the accent against the selected surface, not just white: the active
  // rail item and status chips paint accent text on --v-mint. The selected
  // surface stays a very light tint of white, so the same tone still clears
  // 4.5:1 on ordinary white cards.
  const selected = mix(secondary, "#ffffff", 0.94);
  const selectedBorder = mix(secondary, "#c9b8d6", 0.55);
  const accentText = ensureContrast(accent, selected, 4.5);
  const accentFill = accentText;
  const accentInk = readableInk(accentFill);
  const accentHover = darken(accentFill, 0.08);
  const selectedText = ensureContrast(accentText, selected, 4.5);
  const bubble = mix(secondary, "#fbf8fd", 0.94);
  const bubbleBorder = mix(secondary, "#d8cee2", 0.5);
  const hover = mix(secondary, "#f8f4fa", 0.96);
  const focus = accentText;

  return {
    "--theme-bg": bg,
    "--theme-sidebar": sidebar,
    "--theme-surface": surface,
    "--theme-raised": raised,
    "--theme-elevated": elevated,
    "--theme-highest": highest,
    "--theme-text": text,
    "--theme-text-secondary": textSecondary,
    "--theme-muted": muted,
    "--theme-disabled": disabled,
    "--theme-accent": accentFill,
    "--theme-accent-secondary": ensureContrast(secondary, surface, 3),
    "--theme-selected": selected,
    "--theme-selected-text": selectedText,
    "--theme-border": border,
    "--theme-focus": focus,
    "--theme-hover": hover,
    "--theme-success": status.success,
    "--theme-warning": status.warning,
    "--theme-error": status.error,
    "--theme-info": status.info,
    "--theme-glow-purple": "#6d4ac4",
    "--theme-glow-gold": "#8a5a12",
    "--theme-glow-teal": "#0f766e",

    "--v-canvas": bg,
    "--v-surface": surface,
    "--v-surface-2": raised,
    "--v-rail": sidebar,
    "--v-stage": bg,
    "--v-ink": text,
    "--v-ink-2": textSecondary,
    "--v-muted": muted,
    "--v-faint": muted,
    "--v-line": border,
    "--v-line-2": borderStrong,
    "--v-mint": selected,
    "--v-mint-line": selectedBorder,
    "--v-bubble": bubble,
    "--v-bubble-line": bubbleBorder,
    "--v-accent": accentFill,
    "--v-accent-fill": accentFill,
    "--v-accent-fill-hover": accentHover,
    "--v-accent-deep": accentText,
    "--v-accent-ink": accentInk,
    "--v-warn": status.warning,
    "--v-danger": status.error,
    "--v-shadow": "0 2px 12px -6px rgba(40, 25, 72, .14)",
    "--v-shadow-lg": "0 18px 40px -18px rgba(40, 25, 72, .28)",
    "--v-shadow-em": `0 6px 18px -8px ${rgba(accent, 0.5)}`,
    "--v-term-bg": surface,
    "--v-term-fg": text,
    "--v-term-cursor": accentFill,
    "--v-term-cursor-accent": accentInk,
    "--v-term-selection": rgba(accent, 0.22),
  };
}

// ---------------------------------------------------------------------------
// Glow is independent of palette and mode. The purple/gold/teal identity is
// fixed for Refreshed Colors; Cosmic Glass uses its own accent so the glow
// never fights the existing emerald theme.

export const GLOW_TOKENS = [
  "--glow-purple",
  "--glow-gold",
  "--glow-teal",
  "--glow-purple-soft",
  "--glow-gold-soft",
  "--glow-teal-soft",
  "--glow-ring",
  "--glow-blur",
] as const;

export type GlowToken = typeof GLOW_TOKENS[number];
export type GlowTokens = Record<GlowToken, string>;

export interface GlowColors {
  purple: string;
  gold: string;
  teal: string;
}

export function defaultGlowColors(palette: "cosmic" | "refreshed", mode: "light" | "dark", cosmicAccent = "#0ea968"): GlowColors {
  if (palette === "refreshed") {
    return {
      purple: mode === "dark" ? "#a78bfa" : "#6d4ac4",
      gold: mode === "dark" ? "#d6a85a" : "#8a5a12",
      teal: mode === "dark" ? "#2dd4bf" : "#0f766e",
    };
  }
  return {
    purple: cosmicAccent,
    gold: cosmicAccent,
    teal: mode === "dark" ? "#2dd4bf" : "#0f766e",
  };
}

export function glowTokens(level: GlowIntensity, colors: GlowColors): GlowTokens {
  const strength = level === "enhanced" ? 0.34 : level === "subtle" ? 0.16 : 0;
  // A wide, low-opacity halo reads as neon light; a thick hard ring reads as a
  // rectangle outline with square-looking corners. Keep the ring at one pixel
  // and let the layered blur do the work.
  const ring = level === "enhanced" ? 1 : 0;
  const blur = level === "enhanced" ? 32 : level === "subtle" ? 14 : 0;
  return {
    "--glow-purple": colors.purple,
    "--glow-gold": colors.gold,
    "--glow-teal": colors.teal,
    "--glow-purple-soft": rgba(colors.purple, strength),
    "--glow-gold-soft": rgba(colors.gold, strength),
    "--glow-teal-soft": rgba(colors.teal, strength),
    "--glow-ring": `${ring}px`,
    "--glow-blur": `${blur}px`,
  };
}
