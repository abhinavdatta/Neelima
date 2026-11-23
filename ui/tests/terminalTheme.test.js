// Verde polish — terminal palette resolution.
//
// The terminal must follow the window's semantic tokens (a palette captured at
// construction is what left a white canvas inside a dark window), and its ANSI
// ramp must stay readable and distinguishable in every theme. These tests cover
// the pure mapping; the xterm wiring is exercised natively.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ANSI_FIELDS,
  ANSI_RAMPS,
  ANSI_TOKEN,
  contrastRatio,
  paletteDiagnostics,
  parseColor,
  relativeLuminance,
  schemeForBackground,
  terminalTheme,
} from "../src/terminalTheme.ts";

const reader = (tokens = {}) => (token, fallback = "") => tokens[token] ?? fallback;

test("token values win over the curated fallback ramp", () => {
  const palette = terminalTheme(reader({
    "--v-term-bg": "#101613",
    "--v-term-fg": "#e9efe9",
    "--v-term-cursor": "#35d495",
    "--v-term-selection": "rgba(53, 212, 149, 0.26)",
    "--v-term-red": "#ff0000",
  }));
  assert.equal(palette.background, "#101613");
  assert.equal(palette.foreground, "#e9efe9");
  assert.equal(palette.cursor, "#35d495");
  assert.equal(palette.selectionBackground, "rgba(53, 212, 149, 0.26)");
  assert.equal(palette.red, "#ff0000", "an explicit ANSI token overrides the ramp");
  assert.equal(palette.green, ANSI_RAMPS.dark.green, "slots without a token keep the ramp");
});

test("a theme with no terminal tokens still resolves a readable ramp", () => {
  // A user-authored theme defines --theme-* only.
  const dark = terminalTheme(reader({ "--theme-bg": "#0b0f0d", "--theme-text": "#dfe7e2", "--theme-accent": "#22c07d" }));
  assert.equal(dark.background, "#0b0f0d");
  assert.equal(dark.foreground, "#dfe7e2");
  assert.deepEqual(
    ANSI_FIELDS.map((field) => dark[field]),
    ANSI_FIELDS.map((field) => ANSI_RAMPS.dark[field]),
    "dark backgrounds inherit the dark ramp",
  );

  const light = terminalTheme(reader({ "--theme-bg": "#fbfbf8", "--theme-text": "#1b1f1c" }));
  assert.deepEqual(
    ANSI_FIELDS.map((field) => light[field]),
    ANSI_FIELDS.map((field) => ANSI_RAMPS.light[field]),
    "light backgrounds inherit the light ramp",
  );
});

test("re-reading after a theme switch yields a different palette, not a stale one", () => {
  // This is the defect the checkpoint fixes: the xterm theme used to be
  // captured once at construction.
  const light = terminalTheme(reader({
    "--v-term-bg": "#ffffff",
    "--v-term-fg": "#131815",
    "--v-term-green": "#097046",
  }));
  const dark = terminalTheme(reader({
    "--v-term-bg": "#161d19",
    "--v-term-fg": "#e9efe9",
    "--v-term-green": "#35d495",
  }));
  assert.notEqual(light.background, dark.background);
  assert.equal(light.background, "#ffffff");
  assert.equal(dark.background, "#161d19");
});

test("empty custom properties fall back instead of producing blank colors", () => {
  const palette = terminalTheme((token, fallback = "") => {
    if (token === "--v-term-bg") return "#ffffff";
    if (token.startsWith("--v-term-")) return ""; // declared but empty
    return fallback;
  });
  for (const field of ANSI_FIELDS) {
    assert.match(palette[field], /^#[0-9a-f]{6}$/i, `${field} must resolve to a color`);
  }
});

test("every ANSI slot is readable on its own background", () => {
  for (const scheme of ["light", "dark"]) {
    const background = scheme === "light" ? "#ffffff" : "#161d19";
    const palette = terminalTheme(reader({ "--v-term-bg": background }));
    const diagnostics = paletteDiagnostics(palette);
    assert.ok(
      diagnostics.minimumAnsiContrast >= 4.5,
      `${scheme}: minimum ANSI contrast ${diagnostics.minimumAnsiContrast} < 4.5`,
    );
    assert.ok(diagnostics.foregroundContrast >= 7, `${scheme}: body text must clear 7:1`);
    assert.deepEqual(diagnostics.duplicateColors, [], `${scheme}: ANSI slots must be distinguishable`);
  }
});

test("errors, warnings and success stay distinguishable in both themes", () => {
  for (const scheme of ["light", "dark"]) {
    const ramp = ANSI_RAMPS[scheme];
    assert.notEqual(ramp.red, ramp.yellow);
    assert.notEqual(ramp.yellow, ramp.green);
    assert.notEqual(ramp.red, ramp.green);
    // Bright variants must still differ from their base slot.
    assert.notEqual(ramp.brightRed, ramp.red);
    assert.notEqual(ramp.brightGreen, ramp.green);
    assert.notEqual(ramp.brightBlue, ramp.blue);
  }
});

test("each ANSI slot has a token name for its ramp position", () => {
  const tokens = new Set(Object.values(ANSI_TOKEN));
  assert.equal(tokens.size, ANSI_FIELDS.length, "every slot maps to a distinct token");
  for (const token of tokens) assert.match(token, /^--v-term-[a-z-]+$/);
});

test("color parsing and luminance match WCAG reference values", () => {
  assert.deepEqual(parseColor("#fff"), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColor("#000000"), { r: 0, g: 0, b: 0, a: 1 });
  assert.deepEqual(parseColor("rgb(18, 52, 86)"), { r: 18, g: 52, b: 86, a: 1 });
  assert.equal(parseColor("not-a-color"), null);
  assert.equal(parseColor(""), null);

  assert.equal(relativeLuminance("#ffffff"), 1);
  assert.equal(relativeLuminance("#000000"), 0);
  assert.equal(contrastRatio("#ffffff", "#000000"), 21);
  assert.equal(contrastRatio("#ffffff", "#ffffff"), 1);
});

test("background luminance, not the theme name, selects the ramp", () => {
  assert.equal(schemeForBackground("#ffffff"), "light");
  assert.equal(schemeForBackground("#fcfdfc"), "light");
  assert.equal(schemeForBackground("#101613"), "dark");
  assert.equal(schemeForBackground("#000000"), "dark");
  // An unparseable value must not be treated as a light background.
  assert.equal(schemeForBackground(""), "dark");
});
