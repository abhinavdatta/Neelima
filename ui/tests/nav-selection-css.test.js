// Sliding selection box contract (v2.6.3): the rail and the Settings nav paint
// their active fill through the shared measured rectangle
// (.motion-selection-box, ui/src/components/ui/SelectionIndicator.tsx), not
// through an opaque background on the active button. Three layers historically
// painted over the box (legacy styles.css, verde.css, the material_you rules
// in themeStyles.css), which is why the rail's slide became invisible; these
// guards keep every layer honest so the animation cannot silently regress.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const read = (p) => readFileSync(join(uiDir, p), "utf8");

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Extract the body of the first rule whose selector list contains the given
 *  selector verbatim (selectors may be comma-separated lists). */
function ruleBody(css, selector) {
  const re = new RegExp(`${escapeRe(selector)}(\\s*,[^{]*)?\\s*\\{([\\s\\S]*?)\\}`);
  const match = css.match(re);
  return match ? match[2] : null;
}

test("motion.css mounts the shared box on both the rail and the Settings nav", () => {
  const motion = read("src/motion/motion.css");
  // Geometry + slide timing live on the shared box (its selector starts the
  // rule; the compound `.rail-nav > ...` variant above must not shadow it).
  const box = motion.match(/^\.motion-selection-box\s*\{([\s\S]*?)\}/m)?.[1];
  assert.ok(box, "the shared box rule exists");
  assert.match(box, /transition:\s*[\s\S]*transform\s+var\(--motion-normal\)/, "the box slides on the motion tokens");
  assert.match(box, /pointer-events:\s*none/, "the box never intercepts input");
  // The rail adoption predates Verde; it must keep its fill + hairline.
  const railBox = ruleBody(motion, ".rail-nav > .motion-selection-box");
  assert.ok(railBox, "the rail box rule exists");
  assert.match(railBox, /background:\s*var\(--v-mint/);
  assert.match(railBox, /border-color:\s*var\(--v-mint-line/);
  // The Settings nav adoption (v2.6.3) mirrors it and owns the stacking order.
  assert.match(motion, /#app \.settings-nav \{\s*position:\s*relative/, "the settings nav is the box's positioning context");
  const settingsBox = ruleBody(motion, "#app .settings-nav > .motion-selection-box");
  assert.ok(settingsBox, "the settings nav box rule exists");
  assert.match(settingsBox, /background:\s*var\(--v-mint/);
  assert.match(motion, /#app \.settings-nav > button \{\s*position:\s*relative;\s*z-index:\s*1/, "rows stack above the box");
  // The one available style pack rounds active rows; the box follows the row.
  assert.match(
    motion,
    /:root\[data-style="material_you"\] #app \.rail-nav > \.motion-selection-box,\s*:root\[data-style="material_you"\] #app \.settings-nav > \.motion-selection-box\s*\{[^}]*border-radius:\s*18px/,
    "the box follows the material_you row radius",
  );
});

test("verde.css keeps active rows transparent so the box shows, and keeps text state", () => {
  const verde = read("src/verde.css");
  const railActive = ruleBody(verde, "#app .rail-button.active");
  assert.ok(railActive, "the rail active rule exists");
  assert.match(railActive, /background:\s*transparent/, "no opaque fill over the sliding box");
  assert.match(railActive, /color:\s*var\(--v-accent-deep\)/, "the text state stays (readable with motion off)");
  // Transient panel-open markers (Tools / History) are not the view selection:
  // they keep a static fill and no box.
  const expanded = ruleBody(verde, '#app .rail-button[aria-expanded="true"]');
  assert.ok(expanded, "the aria-expanded rule exists");
  assert.match(expanded, /background:\s*var\(--v-mint\)/, "panel-open rows keep their own static fill");
  const settingsActive = ruleBody(verde, "#app .settings-nav button.active");
  assert.ok(settingsActive, "the settings active rule exists");
  assert.match(settingsActive, /background:\s*transparent/, "no opaque fill over the settings box");
  assert.match(settingsActive, /font-weight:\s*600/, "the active text state stays");
});

test("legacy base styles lose the cascade to verde, in the documented import order", () => {
  const styles = read("src/styles.css");
  assert.match(styles, /\.rail-button\.active[^{]*\{[^}]*background:\s*#fff/, "legacy white fill still present (kept, overridden)");
  const app = read("src/App.tsx");
  const stylesAt = app.indexOf('import "./styles.css"');
  const verdeAt = app.indexOf('import "./verde.css"');
  const motionAt = app.indexOf('import "./motion/motion.css"');
  assert.ok(stylesAt >= 0 && verdeAt > stylesAt && motionAt > verdeAt, "styles < verde < motion import order holds");
});

test("themeStyles material_you no longer paints rail/settings active fills", () => {
  const themes = read("src/themeStyles.css");
  // The wallpaper-accent active block keeps Study nav and the sub-tab strips,
  // but must not list the two surfaces that own a sliding box.
  const block = themes.match(/\/\* Rail and Settings nav are excluded[\s\S]*?\}\n/);
  assert.ok(block, "the exclusion note and reshaped block exist");
  assert.doesNotMatch(block[0], /rail-button\.active/, "rail active is not statically painted");
  assert.doesNotMatch(block[0], /settings-nav button\.active/, "settings active is not statically painted");
  assert.match(block[0], /study-nav-item\.active/, "study nav keeps its static fill");
});

test("refreshed glow gradient rides the box, not the button", () => {
  const refreshed = read("src/refreshed.css");
  assert.match(refreshed, /data-glow="subtle"\] #app \.rail-nav > \.motion-selection-box/, "the gradient targets the box");
  assert.match(refreshed, /data-glow="enhanced"\] #app \.rail-nav > \.motion-selection-box/, "both glow levels target the box");
  assert.match(refreshed, /#app \.study-nav-item\.active[\s\S]{0,200}?linear-gradient\(90deg, var\(--v-mint\)/, "study nav keeps its row gradient");
});
