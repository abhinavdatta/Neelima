import type { ThemeStyle } from "./types";

/** Every design-language id the settings schema can persist. This list stays
 *  complete so a settings.json written by an earlier build (or by a build with
 *  a style temporarily withdrawn) still parses instead of being discarded. */
export const THEME_STYLES = ["material_you", "expressive_you", "material_ui", "liquid_glass"] as const satisfies readonly ThemeStyle[];

/** Styles withdrawn from the picker. Their saved id is kept on disk, but the
 *  application resolves it to DEFAULT_THEME_STYLE, so a user who selected one
 *  gets a working interface rather than a style that is no longer offered.
 *  Removing an id from this list re-enables the style with no other change.
 *
 *  Theme development is paused for now: only the Original Neelima UI is drawn.
 *  The experimental implementations remain in the codebase, inactive. */
export const UNAVAILABLE_THEME_STYLES = ["expressive_you", "material_ui", "liquid_glass"] as const satisfies readonly ThemeStyle[];

/** Styles the picker may offer. Derived from the two lists above. */
export const AVAILABLE_THEME_STYLES = THEME_STYLES.filter(
  (style) => !(UNAVAILABLE_THEME_STYLES as readonly string[]).includes(style),
) as readonly ThemeStyle[];

export const DEFAULT_THEME_STYLE: ThemeStyle = "material_you";

/** Styles that follow the desktop wallpaper colour. */
export const WALLPAPER_ADAPTIVE_THEME_STYLES = ["expressive_you", "material_ui"] as const satisfies readonly ThemeStyle[];

export interface ThemeStyleOption {
  id: ThemeStyle;
  name: string;
  description: string;
  shortName: string;
}

const ALL_THEME_STYLE_OPTIONS: readonly ThemeStyleOption[] = [
  {
    id: "material_you",
    name: "Original Neelima UI",
    shortName: "Original UI",
    description: "Neelima’s familiar emerald colors, soft surfaces, and layout.",
  },
  {
    id: "expressive_you",
    name: "Mocked Material You",
    shortName: "Mocked Material You",
    description: "Wallpaper-derived Material 3 color with expressive shapes, clearer emphasis, and fluid controls.",
  },
  {
    id: "material_ui",
    name: "Material UI",
    shortName: "Material UI",
    description: "Crisp surfaces, clear elevation, and confident controls.",
  },
  {
    id: "liquid_glass",
    name: "Minimalistic Aero",
    shortName: "Minimalistic Aero",
    description: "Subtle translucent controls, luminous edges, and restrained blur.",
  },
];

/** What Settings renders. Withdrawn styles stay out of the picker entirely. */
export const THEME_STYLE_OPTIONS: readonly ThemeStyleOption[] = ALL_THEME_STYLE_OPTIONS.filter(
  (option) => !(UNAVAILABLE_THEME_STYLES as readonly string[]).includes(option.id),
);

/** Names for the shared CSS contract. Theme-specific values live in the
 *  scoped theme stylesheet so all application surfaces resolve the same tokens. */
export const DESIGN_TOKEN_FAMILIES = {
  color: ["canvas", "surface", "surface-raised", "text", "text-muted", "border", "accent", "focus", "success", "warning", "danger"],
  typography: ["font-ui", "font-display", "font-mono", "size-label", "size-body", "size-title"],
  spacing: ["space-1", "space-2", "space-3", "space-4", "space-6", "space-8"],
  radius: ["radius-sm", "radius-md", "radius-lg", "radius-dialog", "radius-pill"],
  elevation: ["elevation-1", "elevation-2", "elevation-3", "shadow-1", "shadow-2", "shadow-3"],
  surface: ["surface-opacity", "surface-treatment", "surface-rim"],
  blur: ["blur-panel", "blur-floating"],
  transparency: ["alpha-panel", "alpha-floating"],
  focus: ["focus-width", "focus-offset", "focus-ring"],
  interaction: ["state-hover", "state-pressed", "state-disabled", "transition-fast", "transition-standard"],
} as const;

/** The persisted id, or null when the value is not a design language at all. */
export function parseThemeStyle(value: unknown): ThemeStyle | null {
  return typeof value === "string" && (THEME_STYLES as readonly string[]).includes(value)
    ? value as ThemeStyle
    : null;
}

export function isThemeStyleAvailable(value: unknown): boolean {
  const parsed = parseThemeStyle(value);
  return parsed !== null && !(UNAVAILABLE_THEME_STYLES as readonly string[]).includes(parsed);
}

/** True when settings hold a style this build no longer offers, so Settings can
 *  explain why the saved choice is not the one being shown. */
export function storedThemeStyleIsUnavailable(value: unknown): boolean {
  return parseThemeStyle(value) !== null && !isThemeStyleAvailable(value);
}

/** The style the application actually renders: a saved-but-withdrawn or
 *  unknown value resolves to the default instead of leaving a dead data-style. */
export function normalizeThemeStyle(value: unknown): ThemeStyle {
  return isThemeStyleAvailable(value) ? value as ThemeStyle : DEFAULT_THEME_STYLE;
}
