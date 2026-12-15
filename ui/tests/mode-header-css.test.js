// The mode surfaces are the first screen a cold start shows, so they have to
// carry the app's chrome themselves. This locks the shape that was missing in
// the reported build: a full-width header band with the brand and the window
// controls, laid out above the centred content instead of floating over it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const here = new URL("../src/", import.meta.url);
const modeSelection = readFileSync(new URL("components/ModeSelection.tsx", here), "utf8");
const studyMode = readFileSync(new URL("components/StudyMode.tsx", here), "utf8");
const verde = readFileSync(new URL("verde.css", here), "utf8");

// A selector can appear in several blocks (a shared "position: relative" rule,
// the band itself, a narrow-window override), so pick the block that carries
// the declaration under test.
const rule = (selector, needle) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = [...verde.matchAll(new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "gm"))];
  const hit = matches.find((m) => m[2].includes(needle));
  return hit ? hit[2] : null;
};

test("mode selection renders its header as a header, outside the centred content", () => {
  assert.match(modeSelection, /<header class="mode-selection-header">/, "the band is a real header");
  assert.match(modeSelection, /<div class="mode-brand">/, "the brand sits in the band");
  assert.match(modeSelection, /data-tauri-drag-region/, "the band stays draggable");
  assert.match(modeSelection, /<ModeWindowControls \/>/, "window controls stay in the band");
  // The header must not be a child of the centred content block: that is what
  // forced it to float absolutely and read as a missing header.
  const headerIndex = modeSelection.indexOf('class="mode-selection-header"');
  const contentIndex = modeSelection.indexOf('class="mode-selection-content"');
  assert.ok(headerIndex > 0 && contentIndex > 0, "both blocks exist");
  assert.ok(headerIndex < contentIndex, "the header comes before the content block");
  assert.match(
    modeSelection,
    /<\/header>\s*<div class="mode-selection-content">/,
    "the header closes before the content opens, so it is a sibling",
  );
});

test("the mode header is a 48 px band with the titlebar's own surface", () => {
  const band = rule("#app .mode-selection-header", "height: 48px");
  assert.ok(band, "the band rule exists");
  assert.match(band, /height:\s*48px/, "same height as the Coding titlebar");
  assert.match(band, /border-bottom:\s*1px solid var\(--v-line\)/, "one hairline, like the shell");
  assert.match(band, /background:\s*var\(--v-rail\)/, "paints the rail surface instead of the canvas");
  assert.match(band, /padding:\s*0 var\(--panel-gutter\)/, "controls keep the shell gutter");
  assert.match(band, /flex:\s*none/, "the band never shrinks under the content");
  assert.doesNotMatch(band, /position:\s*fixed|top:\s*8px/, "it is in flow, not floating over the canvas");

  const surface = rule("#app .mode-selection", "display: flex");
  assert.ok(surface, "the surface rule exists");
  assert.match(surface, /display:\s*flex/, "header and content stack in one column");
  assert.match(surface, /flex-direction:\s*column/);

  const content = rule("#app .mode-selection-content", "margin: auto");
  assert.ok(content, "the content rule exists");
  assert.match(content, /margin:\s*auto/, "content centres below the band without negative margins");
});

test("Study Mode keeps the same band, so chrome does not change shape between modes", () => {
  assert.match(studyMode, /<header class="mode-surface-header">/, "Study Mode has its own band");
  const band = rule("#app .mode-surface-header", "min-height: 56px");
  assert.ok(band, "the band rule exists");
  assert.match(band, /border-bottom:\s*1px solid var\(--v-line\)/, "same hairline");
  assert.match(band, /display:\s*flex/, "brand left, actions right");
  assert.match(band, /min-height:\s*56px/, "a real band, not a floating logo");
});
