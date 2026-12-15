// Viewport fitting for pointer-invoked menus. Pure math, no DOM: these are the
// exact rules ContextMenu applies to every menu it opens.
import test from "node:test";
import assert from "node:assert/strict";
import { fitMenuPosition, MENU_MARGIN } from "../src/developer/diagnostics/bounds.ts";

const viewport = { viewportWidth: 1280, viewportHeight: 800 };

test("a menu near the top-left opens downwards and to the right", () => {
  const fit = fitMenuPosition({ x: 40, y: 30, width: 260, height: 300, ...viewport });
  assert.equal(fit.left, 40);
  assert.equal(fit.top, 30);
  assert.equal(fit.scroll, false);
  assert.equal(fit.adjusted, false);
});

test("a menu near the bottom edge is lifted so its last action stays reachable", () => {
  const fit = fitMenuPosition({ x: 40, y: 790, width: 260, height: 300, ...viewport });
  assert.equal(fit.top, 800 - 300 - MENU_MARGIN);
  assert.equal(fit.scroll, false);
  assert.ok(fit.top + 300 <= 800);
  assert.equal(fit.adjusted, true);
});

test("a menu near the right edge shifts left instead of extending off-screen", () => {
  const fit = fitMenuPosition({ x: 1270, y: 100, width: 300, height: 240, ...viewport });
  assert.equal(fit.left, 1280 - 300 - MENU_MARGIN);
  assert.equal(fit.left + 300, 1280 - MENU_MARGIN);
});

test("a menu near the left edge keeps the margin", () => {
  const fit = fitMenuPosition({ x: -40, y: 100, width: 300, height: 240, ...viewport });
  assert.equal(fit.left, MENU_MARGIN);
});

test("a menu taller than the window caps its height and scrolls at the top margin", () => {
  const fit = fitMenuPosition({ x: 50, y: 120, width: 300, height: 2000, ...viewport });
  assert.equal(fit.scroll, true);
  assert.equal(fit.maxHeight, 800 - MENU_MARGIN * 2);
  assert.equal(fit.top, MENU_MARGIN);
});

test("every edge of a phone viewport keeps a large menu inside", () => {
  const phone = { viewportWidth: 390, viewportHeight: 844 };
  for (const [x, y] of [[2, 2], [388, 2], [2, 842], [388, 842]]) {
    const fit = fitMenuPosition({ x, y, width: 288, height: 620, ...phone });
    assert.ok(fit.left >= 0, `left ${fit.left}`);
    assert.ok(fit.top >= 0, `top ${fit.top}`);
    assert.ok(fit.left + 288 <= 390 + 0.5, `right ${fit.left + 288}`);
    assert.ok(fit.top + Math.min(620, fit.maxHeight) <= 844 + 0.5, `bottom ${fit.top}`);
  }
});

test("zero-sized and nonsense inputs do not move the menu outside the viewport", () => {
  const fit = fitMenuPosition({ x: Number.NaN, y: Number.NaN, width: 0, height: 0, ...viewport });
  assert.ok(Number.isFinite(fit.left) && Number.isFinite(fit.top));
  assert.ok(fit.left >= 0 && fit.top >= 0);
});

test("a shrinking window is respected by re-running the same fit", () => {
  const wide = fitMenuPosition({ x: 900, y: 300, width: 280, height: 320, ...viewport });
  const narrow = fitMenuPosition({ x: 900, y: 300, width: 280, height: 320, viewportWidth: 520, viewportHeight: 500 });
  assert.ok(wide.left + 280 <= 1280);
  assert.ok(narrow.left + 280 <= 520);
});
