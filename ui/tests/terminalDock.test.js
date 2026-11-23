// Terminal docking — pure height arithmetic: bounds, clamping, persisted-value
// recovery, drag direction and the keyboard contract. No DOM or Tauri.
import test from "node:test";
import assert from "node:assert/strict";
import {
  TERMINAL_DEFAULT_HEIGHT,
  TERMINAL_MIN_HEIGHT,
  TERMINAL_MAX_HEIGHT,
  TERMINAL_MIN_WORKSPACE,
  TERMINAL_HEIGHT_STEP,
  TERMINAL_PAGE_STEP,
  terminalBounds,
  clampTerminalHeight,
  normalizeStoredTerminalHeight,
  terminalHeightForDrag,
  terminalHeightForKey,
} from "../src/terminalDock.ts";

test("the default drawer and absolute bounds are the documented values", () => {
  assert.equal(TERMINAL_DEFAULT_HEIGHT, 220);
  assert.equal(TERMINAL_MIN_HEIGHT, 120);
  assert.equal(TERMINAL_MAX_HEIGHT, 800);
  assert.deepEqual(terminalBounds(0), { min: 120, max: 800 });
});

test("a normal window leaves the workspace room above the drawer", () => {
  const bounds = terminalBounds(800);
  assert.deepEqual(bounds, { min: 120, max: 800 - TERMINAL_MIN_WORKSPACE });
});

test("a short window caps the drawer without dropping below the minimum", () => {
  assert.deepEqual(terminalBounds(500), { min: 120, max: 300 });
  assert.deepEqual(terminalBounds(250), { min: 120, max: 120 });
  assert.deepEqual(terminalBounds(TERMINAL_MIN_WORKSPACE), { min: 120, max: 120 });
});

test("the dynamic cap never exceeds the persisted schema maximum", () => {
  assert.equal(terminalBounds(4000).max, 800);
  assert.equal(terminalBounds(Number.NaN).max, 800);
  assert.equal(terminalBounds(Number.POSITIVE_INFINITY).max, 800);
});

test("clamping rounds, bounds and rejects nonsense", () => {
  const bounds = { min: 120, max: 400 };
  assert.equal(clampTerminalHeight(220.6, bounds), 221);
  assert.equal(clampTerminalHeight(50, bounds), 120);
  assert.equal(clampTerminalHeight(9999, bounds), 400);
  assert.equal(clampTerminalHeight(Number.NaN, bounds), TERMINAL_DEFAULT_HEIGHT);
  assert.equal(clampTerminalHeight("300", bounds), TERMINAL_DEFAULT_HEIGHT, "a string is not a height");
});

test("a persisted height from another window or build is normalized", () => {
  assert.equal(normalizeStoredTerminalHeight(9999), TERMINAL_MAX_HEIGHT);
  assert.equal(normalizeStoredTerminalHeight(10), TERMINAL_MIN_HEIGHT);
  assert.equal(normalizeStoredTerminalHeight(undefined), TERMINAL_DEFAULT_HEIGHT);
  assert.equal(normalizeStoredTerminalHeight(null), TERMINAL_DEFAULT_HEIGHT);
  assert.equal(normalizeStoredTerminalHeight(Infinity), TERMINAL_DEFAULT_HEIGHT);
  assert.equal(normalizeStoredTerminalHeight(333), 333);
});

test("dragging the top edge up grows the drawer and stays inside bounds", () => {
  const bounds = { min: 120, max: 600 };
  assert.equal(terminalHeightForDrag(220, 500, 440, bounds), 280, "up increases");
  assert.equal(terminalHeightForDrag(220, 500, 560, bounds), 160, "down decreases");
  assert.equal(terminalHeightForDrag(220, 500, 0, bounds), 600, "a long drag stops at the maximum");
  assert.equal(terminalHeightForDrag(220, 500, 2000, bounds), 120, "and at the minimum");
});

test("keyboard resizing is small-step, paged and absolute", () => {
  const bounds = { min: 120, max: 600 };
  assert.equal(terminalHeightForKey("ArrowUp", 300, bounds), 300 + TERMINAL_HEIGHT_STEP);
  assert.equal(terminalHeightForKey("ArrowDown", 300, bounds), 300 - TERMINAL_HEIGHT_STEP);
  assert.equal(terminalHeightForKey("PageUp", 300, bounds), 300 + TERMINAL_PAGE_STEP);
  assert.equal(terminalHeightForKey("PageDown", 300, bounds), 300 - TERMINAL_PAGE_STEP);
  assert.equal(terminalHeightForKey("Home", 300, bounds), 120);
  assert.equal(terminalHeightForKey("End", 300, bounds), 600);
});

test("keys the separator does not own are left to the page", () => {
  const bounds = { min: 120, max: 600 };
  for (const key of ["Tab", "Enter", "ArrowLeft", "ArrowRight", "a", "Escape"]) {
    assert.equal(terminalHeightForKey(key, 300, bounds), null, `${key} is not a resize key`);
  }
});

test("vertical keys cannot invert or overflow the drawer", () => {
  const bounds = { min: 120, max: 600 };
  let height = 128;
  for (let i = 0; i < 10; i += 1) height = terminalHeightForKey("ArrowDown", height, bounds);
  assert.equal(height, 120);
  for (let i = 0; i < 60; i += 1) height = terminalHeightForKey("ArrowUp", height, bounds);
  assert.equal(height, 600);
});
