export const THEME_TOKENS = [
  "--theme-bg",
  "--theme-surface",
  "--theme-raised",
  "--theme-text",
  "--theme-muted",
  "--theme-border",
  "--theme-hover",
  "--theme-accent",
  // Aurora background hues (see aurora.css). Optional: omitted tokens fall
  // back to the per-theme aurora palette, so older custom themes keep working.
  "--theme-aurora-1",
  "--theme-aurora-2",
  "--theme-aurora-3",
] as const;

export type ThemeToken = typeof THEME_TOKENS[number];
export type ThemePalette = Partial<Record<ThemeToken, string>>;

export const DEFAULT_CUSTOM_THEME = `{
  "--theme-bg": "#101613",
  "--theme-surface": "#161d19",
  "--theme-raised": "#1c2420",
  "--theme-text": "#e9efe9",
  "--theme-muted": "#98a79d",
  "--theme-border": "#26312b",
  "--theme-hover": "#212b25",
  "--theme-accent": "#22c07d",
  "--theme-aurora-1": "#8f7bf0",
  "--theme-aurora-2": "#2fbfa4",
  "--theme-aurora-3": "#67c46a"
}`;

export function parseCustomTheme(source: string): { colors: ThemePalette; error?: string; format: "json" | "css" } {
  const text = source.trim();
  const isJson = text.startsWith("{");
  let values: Record<string, unknown>;
  if (isJson) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { colors: {}, error: "Theme JSON must be an object of color tokens.", format: "json" };
      }
      values = parsed as Record<string, unknown>;
    } catch (error) {
      return { colors: {}, error: `Invalid JSON: ${String(error)}`, format: "json" };
    }
  } else {
    let declarations = text.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    if (declarations.startsWith(":root")) {
      const match = declarations.match(/^:root\s*\{([\s\S]*)\}\s*$/);
      if (!match) return { colors: {}, error: "CSS theme files may contain only a :root { ... } token block.", format: "css" };
      declarations = match[1];
    }
    values = {};
    for (const declaration of declarations.split(";")) {
      const item = declaration.trim();
      if (!item) continue;
      const match = item.match(/^(--theme-[a-z-]+)\s*:\s*(.+)$/);
      if (!match) return { colors: {}, error: "Use only --theme-* color declarations in the CSS theme file.", format: "css" };
      values[match[1]] = match[2].trim();
    }
  }

  const allowed = new Set<string>(THEME_TOKENS);
  const colors: ThemePalette = {};
  for (const [token, value] of Object.entries(values)) {
    if (!allowed.has(token)) return { colors: {}, error: `Unsupported theme token: ${token}`, format: isJson ? "json" : "css" };
    if (typeof value !== "string" || !isSafeColor(value)) {
      return { colors: {}, error: `${token} must be a CSS color value (for example #101116 or rgb(16 17 22)).`, format: isJson ? "json" : "css" };
    }
    colors[token as ThemeToken] = value.trim();
  }
  if (!Object.keys(colors).length) return { colors, error: "Add at least one supported color token.", format: isJson ? "json" : "css" };
  return { colors, format: isJson ? "json" : "css" };
}

/** A `#rrggbb` value for the token, or the fallback when the saved value is
 *  not a plain hex colour. The native colour picker only edits hex, so a
 *  named or rgb() value shows the fallback swatch until the user picks one. */
export function themeColorHex(value: string | undefined, fallback: string): string {
  const text = (value ?? "").trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(text);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text.toLowerCase();
  return fallback;
}

/** Set one token in a saved theme source, keeping its shape: JSON stays JSON
 *  (key order kept), CSS keeps its comments and formatting, and a CSS theme
 *  with no block gets the declaration appended. A source that does not parse
 *  is returned unchanged — the editor already shows why it is invalid, and
 *  silently replacing the user's text would lose their work. */
export function setThemeColor(source: string, token: ThemeToken, value: string): string {
  const parsed = parseCustomTheme(source);
  if (parsed.error) return source;
  if (parsed.format === "json") {
    const values = JSON.parse(source.trim()) as Record<string, unknown>;
    values[token] = value;
    return JSON.stringify(values, null, 2);
  }
  // CSS: replace the declaration in place, or add it to the end of the block.
  const declaration = new RegExp(`(${token}\\s*:\\s*)([^;}]+)`);
  if (declaration.test(source)) return source.replace(declaration, `$1${value}`);
  if (/}\s*$/.test(source)) return source.replace(/}\s*$/, `  ${token}: ${value};\n}`);
  return `${source.trim().replace(/;?$/, ";")}\n${token}: ${value};`;
}

function isSafeColor(value: string): boolean {
  const color = value.trim();
  if (!color || /[;{}]|url\s*\(|var\s*\(|expression\s*\(/i.test(color)) return false;
  if (typeof CSS !== "undefined" && CSS.supports("color", color)) return true;
  return /^#[0-9a-f]{3,8}$/i.test(color)
    || /^(rgb|rgba|hsl|hsla)\([\d\s.,%/+-]+\)$/i.test(color)
    || /^(black|white|transparent|currentcolor|[a-z]{1,20})$/i.test(color);
}
