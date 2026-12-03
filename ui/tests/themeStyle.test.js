import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { transformSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "../src/themeStyle.ts"), "utf8");
const { code } = transformSync(source, { loader: "ts", format: "cjs" });
const mod = { exports: {} };
new Function("module", "exports", "require", code)(mod, mod.exports, () => ({}));

test("theme style defaults and invalid values preserve Material You", () => {
  const { normalizeThemeStyle, parseThemeStyle, isThemeStyleAvailable, storedThemeStyleIsUnavailable } = mod.exports;
  assert.equal(normalizeThemeStyle(undefined), "material_you");
  assert.equal(normalizeThemeStyle("future_style"), "material_you");
  assert.equal(normalizeThemeStyle("expressive_you"), "expressive_you");
  // Withdrawn styles keep their persisted ids but resolve to the default, so a
  // settings.json written before the withdrawal still loads and renders.
  assert.equal(parseThemeStyle("liquid_glass"), "liquid_glass");
  assert.equal(parseThemeStyle("material_ui"), "material_ui");
  assert.equal(parseThemeStyle("future_style"), null);
  assert.equal(normalizeThemeStyle("liquid_glass"), "material_you");
  assert.equal(normalizeThemeStyle("material_ui"), "material_you");
  assert.equal(isThemeStyleAvailable("liquid_glass"), false);
  assert.equal(isThemeStyleAvailable("material_ui"), false);
  assert.equal(isThemeStyleAvailable("expressive_you"), true);
  assert.equal(storedThemeStyleIsUnavailable("liquid_glass"), true);
  assert.equal(storedThemeStyleIsUnavailable("material_you"), false);
});

test("only Original Neelima UI and Mocked Material You are offered", () => {
  const { THEME_STYLE_OPTIONS, AVAILABLE_THEME_STYLES, UNAVAILABLE_THEME_STYLES } = mod.exports;
  assert.deepEqual(THEME_STYLE_OPTIONS.map((option) => option.id), ["material_you", "expressive_you"]);
  assert.deepEqual(THEME_STYLE_OPTIONS.map((option) => option.name), ["Original Neelima UI", "Mocked Material You"]);
  assert.deepEqual(AVAILABLE_THEME_STYLES, ["material_you", "expressive_you"]);
  assert.deepEqual(UNAVAILABLE_THEME_STYLES, ["material_ui", "liquid_glass"]);
});

test("withdrawn styles expose no picker controls and explain a saved preference", () => {
  const settings = readFileSync(join(here, "../src/components/SettingsModal.tsx"), "utf8");
  // The material-intensity block belongs to Minimalistic Aero only.
  assert.match(settings, /isThemeStyleAvailable\("liquid_glass"\) && draft\.theme_style === "liquid_glass"/);
  // Rendering decisions follow the resolved style, not the raw stored id.
  assert.match(settings, /const renderedThemeStyle = normalizeThemeStyle\(draft\.theme_style\);/);
  assert.match(settings, /storedThemeStyleIsUnavailable\(draft\.theme_style\)/);
  assert.match(settings, /not available in this build/);
});

test("central design tokens cover visual and interaction foundations", () => {
  const tokens = mod.exports.DESIGN_TOKEN_FAMILIES;
  for (const family of ["color", "typography", "spacing", "radius", "elevation", "surface", "blur", "transparency", "focus", "interaction"]) {
    assert.ok(tokens[family]?.length, `${family} tokens are declared`);
  }
  const css = readFileSync(join(here, "../src/themeStyles.css"), "utf8");
  for (const token of ["color-canvas", "typography-font-ui", "spacing-space-1", "radius-radius-md", "elevation-shadow-1", "surface-surface-opacity", "blur-blur-panel", "transparency-alpha-panel", "focus-focus-ring", "interaction-transition-standard"]) {
    assert.match(css, new RegExp(`--ds-${token}:`), `${token} has a shared CSS value`);
  }
});

test("theme styles are scoped and each non-default theme defines component styling", () => {
  // material_ui and liquid_glass rules are retained but unreachable: nothing
  // writes their data-style any more, so they are kept for re-enabling later.
  const css = readFileSync(join(here, "../src/themeStyles.css"), "utf8");
  assert.match(css, /:root\[data-style="expressive_you"\]\s*\{[\s\S]*?--md-sys-color-primary/);
  assert.match(css, /:root\[data-style="material_ui"\][\s\S]*?\.rail-button/);
  assert.match(css, /:root\[data-style="liquid_glass"\][\s\S]*?backdrop-filter/);
  assert.match(css, /:root\[data-style="expressive_you"\][\s\S]*?welcome-hero h1/);
  assert.match(css, /prefers-reduced-motion/);
});

test("Appearance presents independent Mode and Themes tabs with preview and apply controls", () => {
  const settings = readFileSync(join(here, "../src/components/SettingsModal.tsx"), "utf8");
  assert.match(settings, /aria-label="Appearance settings"/);
  assert.match(settings, />Mode<\/button>/);
  assert.match(settings, />Themes<\/button>/);
  assert.match(settings, /THEME_STYLE_OPTIONS\.map/);
  assert.match(settings, /previewThemeStyle\(option\.id\)/);
  assert.match(settings, /chooseThemeStyle\(option\.id\)/);
  assert.match(settings, /theme_style: style/);
});

