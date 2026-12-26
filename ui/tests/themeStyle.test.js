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

test("theme style defaults resolve every experimental id to the Original UI", () => {
  const { normalizeThemeStyle, parseThemeStyle, isThemeStyleAvailable, storedThemeStyleIsUnavailable } = mod.exports;
  assert.equal(normalizeThemeStyle(undefined), "material_you");
  assert.equal(normalizeThemeStyle("future_style"), "material_you");
  assert.equal(normalizeThemeStyle("expressive_you"), "material_you");
  // Withdrawn styles keep their persisted ids but resolve to the default, so a
  // settings.json written before the freeze still loads and renders safely.
  assert.equal(parseThemeStyle("liquid_glass"), "liquid_glass");
  assert.equal(parseThemeStyle("material_ui"), "material_ui");
  assert.equal(parseThemeStyle("expressive_you"), "expressive_you");
  assert.equal(parseThemeStyle("future_style"), null);
  assert.equal(normalizeThemeStyle("liquid_glass"), "material_you");
  assert.equal(normalizeThemeStyle("material_ui"), "material_you");
  assert.equal(normalizeThemeStyle("expressive_you"), "material_you");
  assert.equal(isThemeStyleAvailable("liquid_glass"), false);
  assert.equal(isThemeStyleAvailable("material_ui"), false);
  assert.equal(isThemeStyleAvailable("expressive_you"), false);
  assert.equal(isThemeStyleAvailable("material_you"), true);
  assert.equal(storedThemeStyleIsUnavailable("liquid_glass"), true);
  assert.equal(storedThemeStyleIsUnavailable("expressive_you"), true);
  assert.equal(storedThemeStyleIsUnavailable("material_you"), false);
});

test("only Original Neelima UI is offered while the redesign is paused", () => {
  const { THEME_STYLE_OPTIONS, AVAILABLE_THEME_STYLES, UNAVAILABLE_THEME_STYLES } = mod.exports;
  assert.deepEqual(THEME_STYLE_OPTIONS.map((option) => option.id), ["material_you"]);
  assert.deepEqual(THEME_STYLE_OPTIONS.map((option) => option.name), ["Original Neelima UI"]);
  assert.deepEqual(AVAILABLE_THEME_STYLES, ["material_you"]);
  assert.deepEqual(UNAVAILABLE_THEME_STYLES, ["expressive_you", "material_ui", "liquid_glass"]);
});

test("Settings exposes no theme picker and resolves a saved style on close", () => {
  const settings = readFileSync(join(here, "../src/components/SettingsModal.tsx"), "utf8");
  // The Themes section is absent: no option cards and no preview/apply calls.
  assert.doesNotMatch(settings, /THEME_STYLE_OPTIONS\.map/);
  assert.doesNotMatch(settings, /previewThemeStyle\(/);
  assert.doesNotMatch(settings, /chooseThemeStyle\(/);
  assert.doesNotMatch(settings, />Themes<\/button>/);
  // A saved experimental style is still resolved back to the Original UI.
  assert.match(settings, /document\.documentElement\.dataset\.style = normalizeThemeStyle\(s\.settings\?\.theme_style\);/);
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

test("Appearance keeps Mode and palette controls but offers no Themes tab", () => {
  const settings = readFileSync(join(here, "../src/components/SettingsModal.tsx"), "utf8");
  assert.match(settings, /<section class="appearance-settings">/);
  assert.match(settings, /<h4>\{t\("settings\.mode"\)\}<\/h4>/);
  assert.match(settings, /aria-label=\{t\("appearance\.themeMode"\)\}/);
  assert.match(settings, /palette-option-refreshed/);
  assert.doesNotMatch(settings, />Themes<\/button>/);
  assert.doesNotMatch(settings, /theme_style: style/);
});

