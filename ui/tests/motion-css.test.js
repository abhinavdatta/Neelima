// Phase 3Q-4C — the motion contract, asserted against the real stylesheets.
//
// Motion is a CSS concern, so it is tested as CSS: the stylesheet is the source
// of truth, and these assertions fail if a later edit reintroduces a stray
// duration, a delayed transition, or a reduced-motion block that quietly turns
// off a focus cue.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = (name) => readFileSync(join(here, "..", "src", name), "utf8");
const styles = src("styles.css");
const verde = src("verde.css");

const REDUCE = "@media (prefers-reduced-motion: reduce)";
const blocks = (css) => {
  // Every reduced-motion block, as text, by brace matching from each occurrence.
  const out = [];
  let index = css.indexOf(REDUCE);
  while (index !== -1) {
    const open = css.indexOf("{", index);
    let depth = 0;
    let end = open;
    for (let i = open; i < css.length; i += 1) {
      if (css[i] === "{") depth += 1;
      else if (css[i] === "}") {
        depth -= 1;
        if (depth === 0) { end = i + 1; break; }
      }
    }
    out.push(css.slice(index, end));
    index = css.indexOf(REDUCE, end);
  }
  return out;
};

const allRules = blocks(`${styles}\n${verde}`).join("\n");

// ---------------------------------------------------------------- reduce policy

test("reduced motion is one app-wide policy with zeroed delays", () => {
  const global = blocks(`${styles}\n${verde}`).filter((block) => /\*, \*::before, \*::after/.test(block));
  assert.equal(global.length, 1, "exactly one catch-all reduced-motion block");
  const rule = global[0];
  assert.match(rule, /animation-duration:\s*\.001ms\s*!important/);
  assert.match(rule, /transition-duration:\s*\.001ms\s*!important/);
  assert.match(rule, /animation-iteration-count:\s*1\s*!important/, "infinite pulses stop");
  assert.match(rule, /animation-delay:\s*0s\s*!important/, "a delayed animation cannot fire late");
  assert.match(rule, /transition-delay:\s*0s\s*!important/, "a delayed transition cannot fire late");
  assert.match(rule, /scroll-behavior:\s*auto\s*!important/);
});

test("the reduced-motion policy never disables a focus cue", () => {
  // Outlines, focus rings and colour shifts are feedback. The catch-all block
  // must only shorten motion — never remove the cue that says "you are here".
  const global = blocks(`${styles}\n${verde}`).find((block) => /\*, \*::before, \*::after/.test(block));
  assert.doesNotMatch(global, /outline:\s*none/);
  assert.doesNotMatch(global, /outline:\s*0/);
  assert.doesNotMatch(global, /box-shadow:\s*none/);
  assert.doesNotMatch(global, /visibility:\s*hidden/);
  assert.doesNotMatch(global, /display:\s*none/);
  // The focus ring itself is defined outside any reduced-motion block.
  assert.match(verde, /#app \*:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--v-accent\)/);
});

test("the infinite loops keep an explicit static reduced-motion state", () => {
  // A stopped animation that keeps its start frame would read as "stuck", so the
  // two looping indicators say what they look like when still.
  assert.match(styles, /prefers-reduced-motion: reduce\)\s*\{\s*html\.party-mode #app \{ animation: none; box-shadow: inset 0 0 0 2px #14a866; \}/);
  assert.match(styles, /prefers-reduced-motion: reduce\)\s*\{\s*\.loading-bar::after \{ animation: none; width: 100%; opacity: \.5; \}/);
});

// --------------------------------------------------------------------- tokens

test("the Verde layer declares one duration scale and one easing curve", () => {
  assert.match(verde, /--v-dur-quick:\s*\.12s;/);
  assert.match(verde, /--v-dur-base:\s*\.16s;/);
  assert.match(verde, /--v-ease:\s*cubic-bezier\(\.2, \.6, \.3, 1\);/);
  const declared = verde.match(/--v-dur-[a-z]+:\s*[^;]+;/g) ?? [];
  assert.equal(declared.length, 2, "two durations, not an ad-hoc ramp");
});

test("every Verde transition uses the tokens, with no delayed or slow feedback", () => {
  const transitions = verde.match(/transition:[^;]+;/g) ?? [];
  assert.ok(transitions.length >= 8, `Verde still declares its transitions (${transitions.length})`);
  for (const rule of transitions) {
    assert.doesNotMatch(rule, /\d+(\.\d+)?m?s\b/, `no raw duration: ${rule}`);
    assert.match(rule, /var\(--v-dur-(quick|base)\)/, `uses the duration scale: ${rule}`);
    assert.match(rule, /var\(--v-ease\)/, `uses the shared curve: ${rule}`);
    // `var(--v-ease)` contains the word "ease", so the token is blanked first.
    const withoutToken = rule.replace(/var\(--v-ease\)/g, "<curve>");
    assert.doesNotMatch(withoutToken, /\b(ease|ease-in|ease-out|ease-in-out|linear|steps)\b/, `no ad-hoc curve: ${rule}`);
  }
  // Nothing in the design layer delays feedback the user is waiting for.
  assert.doesNotMatch(verde, /transition-delay:/);
});

test("no Verde transition is long enough to feel like a wait", () => {
  const quick = Number((verde.match(/--v-dur-quick:\s*([\d.]+)s/) ?? [])[1]);
  const base = Number((verde.match(/--v-dur-base:\s*([\d.]+)s/) ?? [])[1]);
  assert.ok(quick > 0 && quick <= 0.14, `quick duration is near-instant (${quick}s)`);
  assert.ok(base > 0 && base <= 0.2, `base duration stays under 200ms (${base}s)`);
});

test("motion respects the theme layers rather than branching per theme", () => {
  // Durations are declared once on :root, so a theme switch (light, dark, pure
  // dark, custom) cannot change the timing of anything.
  const rootBlock = verde.slice(0, verde.indexOf("}", verde.indexOf(":root")));
  assert.match(rootBlock, /--v-dur-quick/);
  assert.match(rootBlock, /--v-ease/);
  const perTheme = [...verde.matchAll(/\[data-theme[^\]]*\]|\[data-theme-variant[^\]]*\]/g)]
    .map((match) => match.index)
    .filter((index) => index !== undefined);
  for (const index of perTheme) {
    const window = verde.slice(index, index + 600);
    assert.doesNotMatch(window, /--v-dur-(quick|base):/, "durations are not re-declared per theme");
    assert.doesNotMatch(window, /--v-ease:/, "the curve is not re-declared per theme");
  }
});

test("the shell has no duplicate entrance animation", () => {
  // `.main-panel` used to declare a 400ms slide that the Verde layer cancelled
  // on `#app .main-panel`, i.e. two competing declarations and one dead keyframe
  // set. Neither should come back: the shell is on screen before first paint.
  assert.doesNotMatch(styles, /@keyframes\s+panel-arrive/);
  assert.doesNotMatch(styles, /animation:\s*panel-arrive/);
  const mainPanel = styles.slice(styles.indexOf(".main-panel {"), styles.indexOf(".window-shell {"));
  assert.doesNotMatch(mainPanel, /animation:/, "no entrance animation on the shell");
  // And the Verde guard stays, so a future legacy rule cannot reintroduce one.
  assert.match(verde, /#app \.main-panel \{[^}]*animation: none;/);
});
