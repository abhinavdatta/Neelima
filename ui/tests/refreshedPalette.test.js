// The Refreshed Colors contract is local and deterministic: nine fixed colours,
// eight curated combinations, and a light/dark derivation that must stay
// readable. No Tauri command or browser is involved.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { transformSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "../src/refreshedPalette.ts"), "utf8");
const { code } = transformSync(source, { loader: "ts", format: "cjs" });
const mod = { exports: {} };
new Function("module", "exports", "require", code)(mod, mod.exports, () => {
  throw new Error("refreshedPalette.ts must remain runtime-dependency free");
});
const {
  REFRESHED_COLORS,
  REFRESHED_COMBINATIONS,
  DEFAULT_APPEARANCE,
  normalizeAppearance,
  isValidCustomCombination,
  deriveRefreshedTheme,
  resolvedCombination,
  contrastRatio,
  relativeLuminance,
  glowTokens,
  defaultGlowColors,
} = mod.exports;

test("the Refreshed Colors collection keeps all nine exact base colors", () => {
  assert.deepEqual(
    REFRESHED_COLORS.map((color) => [color.name, color.hex]),
    [
      ["Gilded", "#B07D38"],
      ["Nebula", "#36139C"],
      ["Galaxy", "#3B0D7A"],
      ["Platinum", "#8C8D92"],
      ["Tanzanite", "#281948"],
      ["Violetta", "#3D097D"],
      ["Lilac", "#602B5B"],
      ["Juniper", "#496C18"],
      ["Champagne", "#9B8053"],
    ],
  );
});

test("the eight curated combinations have the requested 60/30/10 roles", () => {
  assert.deepEqual(
    REFRESHED_COMBINATIONS.map((item) => [item.name, item.dominant, item.secondary, item.accent]),
    [
      ["Tanzanite Luxe", "tanzanite", "lilac", "gilded"],
      ["Nebula Galaxy", "galaxy", "nebula", "champagne"],
      ["Violet Spectrum", "galaxy", "violetta", "platinum"],
      ["Royal Nebula", "tanzanite", "nebula", "gilded"],
      ["Plum Champagne", "tanzanite", "lilac", "champagne"],
      ["Cosmic Juniper", "galaxy", "juniper", "gilded"],
      ["Violetta Platinum", "tanzanite", "violetta", "platinum"],
      ["Golden Nebula", "galaxy", "champagne", "gilded"],
    ],
  );
});

test("appearance defaults and normalization preserve palette/mode independence", () => {
  assert.equal(DEFAULT_APPEARANCE.palette, "cosmic");
  assert.equal(DEFAULT_APPEARANCE.glow, "off");
  const normalized = normalizeAppearance({
    palette: "refreshed",
    combination: "royal_nebula",
    glow: "enhanced",
  });
  assert.equal(normalized.palette, "refreshed", "palette is independent of mode");
  assert.equal(normalized.combination, "royal_nebula");
  assert.equal(normalized.glow, "enhanced", "glow is independent of palette");
  assert.deepEqual(normalized.custom, DEFAULT_APPEARANCE.custom);
});

test("custom combinations must use three different collection colors", () => {
  assert.equal(
    isValidCustomCombination({ dominant: "tanzanite", secondary: "lilac", accent: "gilded" }),
    true,
  );
  assert.equal(
    isValidCustomCombination({ dominant: "tanzanite", secondary: "lilac", accent: "lilac" }),
    false,
  );
  assert.equal(
    isValidCustomCombination({ dominant: "tanzanite", secondary: "lilac", accent: "#ff00ff" }),
    false,
  );
  const normalized = normalizeAppearance({
    palette: "refreshed",
    combination: "custom",
    custom: { dominant: "lilac", secondary: "lilac", accent: "gilded" },
  });
  assert.equal(normalized.combination, "custom");
  assert.deepEqual(normalized.custom, DEFAULT_APPEARANCE.custom, "invalid custom roles fall back safely");
});

test("every curated combination derives readable light and dark semantic tokens", () => {
  for (const combination of REFRESHED_COMBINATIONS) {
    for (const mode of ["light", "dark"]) {
      const tokens = deriveRefreshedTheme(combination, mode);
      const colorTokens = Object.entries(tokens).filter(([token]) => !token.includes("shadow"));
      for (const [token, value] of colorTokens) {
        assert.match(value, /^(#|rgba?\()/i, `${combination.name}/${mode}: ${token} is a CSS color`);
      }
      for (const [token, value] of Object.entries(tokens)) {
        assert.ok(value.trim().length > 0, `${combination.name}/${mode}: ${token} is populated`);
      }
      const background = tokens["--theme-bg"];
      const surface = tokens["--theme-surface"];
      assert.ok(
        contrastRatio(tokens["--theme-text"], background) >= 7,
        `${combination.name}/${mode}: primary text clears 7:1`,
      );
      assert.ok(
        contrastRatio(tokens["--v-muted"], surface) >= 4.5,
        `${combination.name}/${mode}: muted text clears 4.5:1`,
      );
      assert.ok(
        contrastRatio(tokens["--v-accent-deep"], surface) >= 4.5,
        `${combination.name}/${mode}: accent text clears 4.5:1`,
      );
      assert.ok(
        contrastRatio(tokens["--v-accent-ink"], tokens["--v-accent-fill"]) >= 4.5,
        `${combination.name}/${mode}: accent fill has readable ink`,
      );
      // Selected navigation, status chips and safety notes all paint
      // --v-accent-deep on --v-mint. This pair has to clear normal-text
      // contrast in every combination; the base surface alone is not enough.
      assert.ok(
        contrastRatio(tokens["--v-accent-deep"], tokens["--v-mint"]) >= 4.5,
        `${combination.name}/${mode}: selected-surface text clears 4.5:1`,
      );
      assert.ok(
        contrastRatio(tokens["--v-ink-2"], tokens["--v-bubble"]) >= 4.5,
        `${combination.name}/${mode}: user bubble text clears 4.5:1`,
      );
      assert.ok(
        contrastRatio(tokens["--theme-selected-text"], tokens["--theme-selected"]) >= 4.5,
        `${combination.name}/${mode}: selected text clears 4.5:1`,
      );
      if (mode === "light") {
        assert.ok(relativeLuminance(surface) > 0.8, `${combination.name}: light surface stays near-white`);
        assert.ok(relativeLuminance(background) > 0.75, `${combination.name}: light canvas stays light`);
      } else {
        assert.ok(relativeLuminance(background) < 0.2, `${combination.name}: dark canvas stays dark`);
        assert.notEqual(background, "#8C8D92", "Platinum is never a large dark surface");
        assert.notEqual(surface, "#8C8D92", "Platinum is never a large dark surface");
      }
    }
  }
});

test("Platinum stays an accent even when a custom combination makes it dominant", () => {
  const custom = deriveRefreshedTheme(
    { id: "custom", name: "Custom", dominant: "platinum", secondary: "tanzanite", accent: "gilded" },
    "dark",
  );
  assert.notEqual(custom["--theme-bg"], "#8C8D92");
  assert.notEqual(custom["--theme-surface"], "#8C8D92");
  assert.ok(relativeLuminance(custom["--theme-bg"]) < 0.2, "Platinum never becomes a large dark field");
});

test("resolved custom combination and glow derive from the same appearance model", () => {
  const appearance = normalizeAppearance({
    palette: "refreshed",
    combination: "custom",
    custom: { dominant: "nebula", secondary: "champagne", accent: "gilded" },
    glow: "subtle",
  });
  const combination = resolvedCombination(appearance);
  assert.equal(combination.name, "Custom combination");
  assert.equal(combination.dominant, "nebula");

  const colors = defaultGlowColors("refreshed", "dark");
  const off = glowTokens("off", colors);
  const subtle = glowTokens("subtle", colors);
  const enhanced = glowTokens("enhanced", colors);
  assert.equal(off["--glow-ring"], "0px");
  assert.equal(off["--glow-blur"], "0px");
  assert.match(off["--glow-purple-soft"], /, 0\)$/);
  assert.notEqual(subtle["--glow-blur"], enhanced["--glow-blur"]);
  assert.ok(enhanced["--glow-ring"] > subtle["--glow-ring"]);
  assert.equal(subtle["--glow-purple"], "#a78bfa");
  assert.equal(subtle["--glow-gold"], "#d6a85a");
  assert.equal(subtle["--glow-teal"], "#2dd4bf");
});
