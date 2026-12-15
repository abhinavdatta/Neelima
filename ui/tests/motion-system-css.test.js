// The shared motion layer's CSS contract. Runtime behaviour is covered by
// motion-system-jsdom.test.js and the WebView2 lab; this test catches a layer
// that silently loses its tokens, its universal button rule or reduced motion.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "..", "src", "motion", "motion.css"), "utf8");
const lab = readFileSync(join(here, "..", "src", "motion", "motion-lab.css"), "utf8");
const workspace = readFileSync(join(here, "..", "src", "workspace.css"), "utf8");

test("motion tokens are declared once on the root", () => {
  for (const token of ["--motion-instant", "--motion-fast", "--motion-normal", "--motion-slow", "--motion-ease", "--motion-standard", "--motion-expressive", "--motion-press-scale"]) {
    assert.match(css, new RegExp(`${token}:`), `${token} is part of the contract`);
  }
  assert.match(css, /--motion-press-scale:\s*0\.97;/);
});

test("every enabled native button gets the interaction vocabulary", () => {
  assert.match(css, /#root button:not\(:disabled\):not\(\[data-motion="none"\]\)/);
  assert.match(css, /filter:\s*brightness\(1\.06\)/, "hover feedback");
  assert.match(css, /transform:\s*scale\(var\(--motion-press-scale\)\) !important/, "press feedback");
  assert.match(css, /#root button:focus-visible/, "keyboard focus cue");
  assert.match(css, /#root button:disabled[\s\S]*transform:\s*none !important;[\s\S]*transition:\s*none !important;/, "disabled state is inert");
});

test("the press contract cannot be defeated by a component's own :active rule", () => {
  assert.match(css, /#root button:not\(:disabled\):not\(\[data-motion="none"\]\):active\s*\{[^}]*transform:\s*scale\(var\(--motion-press-scale\)\) !important/);
});

test("indicators animate geometry, not the label layout", () => {
  assert.match(css, /\.motion-indicator\s*\{[^}]*transition:\s*[\s\S]*?transform var\(--motion-normal\)[\s\S]*?width var\(--motion-normal\)/);
  assert.match(css, /\.motion-segmented\.is-dragging \.motion-indicator,[\s\S]*?transition:\s*none/);
  assert.match(css, /\.motion-tabs\[data-variant="bordered"\] \.motion-indicator\s*\{[^}]*height:\s*2px;/, "bordered tabs are an underline");
  assert.match(css, /\.motion-tabs\[data-variant="filled"\]/);
});

test("overlays keep a closing state and restore the surface safely", () => {
  assert.match(css, /\.motion-popover\[data-state="closing"\]/, "popover exit state");
  assert.match(css, /\.motion-dialog-backdrop\[data-state="closing"\]/, "dialog exit state");
  assert.match(css, /\.motion-dialog-backdrop\[data-state="open"\] \.motion-dialog\s*\{[^}]*animation:/, "open dialog ends without a transform");
  assert.match(css, /\.motion-dialog-backdrop\[data-state="closing"\]\s*\{[^}]*pointer-events:\s*none/);
});

test("reduced motion covers both the OS preference and the lab simulation", () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /:root\[data-motion-reduced="true"\]/);
  assert.match(css, /animation-duration:\s*0\.01ms !important/);
  assert.match(css, /transition-duration:\s*0\.01ms !important/);
  assert.match(css, /#root button:not\(:disabled\):hover,[\s\S]*?filter:\s*none;/, "no hover movement when motion is reduced");
});

test("the lab is a separate surface with its own stacking and controls", () => {
  assert.match(lab, /\.motion-lab-backdrop\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?z-index:\s*1250;/);
  assert.match(lab, /\.motion-lab\s*\{[\s\S]*?grid-template-rows:/);
  assert.match(lab, /\.lab-sim-pressed\s*\{[^}]*transform:\s*scale\(0\.97\)/);
});

test("Settings pages and blocks participate in the shared motion layer", () => {
  assert.match(workspace, /@media \(prefers-reduced-motion: no-preference\)[\s\S]*?#app \.settings-panel > section\s*\{[^}]*animation:\s*settings-page-in/);
  assert.match(workspace, /#app \.settings-block\s*\{[^}]*animation:\s*settings-block-in/);
  assert.match(workspace, /#app \.settings-nav button\.active svg\s*\{[^}]*animation:/);
});

test("the phone-width file workspace becomes an editor with a drawer explorer", () => {
  assert.match(workspace, /@media \(max-width: 767px\)[\s\S]*?#app \.fw-explorer\s*\{[^}]*position:\s*absolute/);
  assert.match(workspace, /#app \.fw-mobile-files[\s\S]*?display:\s*grid/);
  assert.match(workspace, /#app \.filetree\.collapsed \.fw-explorer\s*\{\s*display:\s*none/);
  assert.match(workspace, /#app \.fw-mobile-scrim\s*\{[^}]*background:\s*rgb\(0 0 0 \/ \.5\)/);
});
