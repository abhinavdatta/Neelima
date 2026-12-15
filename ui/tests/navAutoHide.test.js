// The auto-hide decision is pure so the rules can be checked without a window:
// an interaction, a pin, focus inside the rail, an open panel or an open modal
// always keeps the navigation visible.
import test from "node:test";
import assert from "node:assert/strict";
import {
  NAV_HIDE_DEFAULT_MS,
  NAV_HIDE_DELAY_OPTIONS,
  NAV_HIDE_NEVER,
  mayAutoHideNav,
  navHideDelayMs,
  nextRailRevealed,
} from "../src/navAutoHide.ts";

const idle = {
  enabled: true,
  pinned: false,
  hovering: false,
  focusWithin: false,
  panelOpen: false,
  overlayOpen: false,
};

test("an idle Windows rail may hide after the documented default delay", () => {
  assert.equal(mayAutoHideNav(idle), true);
  assert.equal(NAV_HIDE_DEFAULT_MS, 3000);
  assert.equal(navHideDelayMs(undefined), 3000);
});

test("each interaction blocks the hide independently", () => {
  for (const block of ["pinned", "hovering", "focusWithin", "panelOpen", "overlayOpen"]) {
    assert.equal(mayAutoHideNav({ ...idle, [block]: true }), false, block);
  }
});

test("platforms without auto-hide never hide the rail", () => {
  assert.equal(mayAutoHideNav({ ...idle, enabled: false }), false);
});

test("the keyboard shortcut toggles visibility in both directions", () => {
  assert.equal(nextRailRevealed(false), true);
  assert.equal(nextRailRevealed(true), false);
});

test("the offered delays include the default, the documented options and Never", () => {
  assert.deepEqual(NAV_HIDE_DELAY_OPTIONS, [1000, 3000, 5000, 10000, 15000, 20000, 0]);
  assert.equal(NAV_HIDE_NEVER, 0);
});

test("a stored delay is normalised instead of trusted", () => {
  assert.equal(navHideDelayMs(1000), 1000);
  assert.equal(navHideDelayMs(20000), 20000);
  assert.equal(navHideDelayMs(0), 0, "zero is the explicit Never choice");
  assert.equal(navHideDelayMs(-5), 0, "a negative hand-edited value also means Never");
  assert.equal(navHideDelayMs(400), 1000, "below the offered range clamps to one second");
  assert.equal(navHideDelayMs(999999), 60000, "an absurd value clamps to one minute");
  assert.equal(navHideDelayMs(Number.NaN), 3000, "a malformed value falls back to the default");
});

test("numeric strings parse instead of silently collapsing to the default", () => {
  // This used to be the reported bug's shape: a DOM value leaking in as a
  // string turned every non-default selection back into "3 seconds".
  assert.equal(navHideDelayMs("5000"), 5000);
  assert.equal(navHideDelayMs("15000"), 15000);
  assert.equal(navHideDelayMs(" 10000 "), 10000, "surrounding whitespace is trimmed");
  assert.equal(navHideDelayMs("0"), 0, "a string zero is still the explicit Never choice");
  assert.equal(navHideDelayMs("-3000"), 0, "a negative string is Never too");
  assert.equal(navHideDelayMs("banana"), 3000, "an unparseable string falls back to the default");
  assert.equal(navHideDelayMs(""), 3000, "an empty string falls back to the default");
});
