import test from "node:test";
import assert from "node:assert/strict";
import { projectStartupSnapshot } from "../src/splashState.ts";

function snapshot(overrides = {}) {
  return {
    phase: "initializing",
    message: "Starting Neelima",
    sequence: 1,
    error: null,
    theme: "dark",
    handoff_complete: false,
    ...overrides,
  };
}

test("startup snapshot projects actual stage and indeterminate progress state", () => {
  const state = projectStartupSnapshot(snapshot({ phase: "booting", message: "Loading application state" }));
  assert.equal(state.stage, "Loading application state");
  assert.equal(state.support, "Loading your saved workspace and application state");
  assert.equal(state.busy, true);
  assert.equal(state.failed, false);
});

test("all saved themes map without duplicating custom palette validation", () => {
  assert.equal(projectStartupSnapshot(snapshot({ theme: "dark" })).theme, "dark");
  assert.equal(projectStartupSnapshot(snapshot({ theme: "light" })).theme, "light");
  assert.equal(projectStartupSnapshot(snapshot({ theme: "pure_dark" })).pureDark, true);
  assert.equal(projectStartupSnapshot(snapshot({ theme: "custom" })).theme, "dark");
  assert.equal(projectStartupSnapshot(snapshot({ theme: "system" }), -1, true).theme, "dark");
  assert.equal(projectStartupSnapshot(snapshot({ theme: "system" }), -1, false).theme, "light");
});

test("native failure surfaces recovery guidance and stops busy presentation", () => {
  const state = projectStartupSnapshot(snapshot({ phase: "failed", error: "settings unavailable" }));
  assert.equal(state.failed, true);
  assert.equal(state.busy, false);
  assert.equal(state.error, "settings unavailable");
});

test("completed failure handoff is not shown as a splash error and stale snapshots are ignored", () => {
  const done = snapshot({ phase: "failed", handoff_complete: true, sequence: 4 });
  assert.equal(projectStartupSnapshot(done).failed, false);
  assert.equal(projectStartupSnapshot(snapshot({ sequence: 4 }), 4), null);
  assert.equal(projectStartupSnapshot(snapshot({ sequence: 3 }), 4), null);
});

test("the boot stepper mirrors the real startup phases", () => {
  const labels = () => projectStartupSnapshot(snapshot()).steps.map((step) => step.label);
  assert.deepEqual(labels(), ["Initializing core", "Preparing the application window", "Loading your workspace"]);
  const states = (phase) => projectStartupSnapshot(snapshot({ phase })).steps.map((step) => step.state);
  assert.deepEqual(states("initializing"), ["active", "pending", "pending"]);
  assert.deepEqual(states("native_ready"), ["done", "active", "pending"]);
  assert.deepEqual(states("main_loading"), ["done", "active", "pending"]);
  assert.deepEqual(states("booting"), ["done", "done", "active"]);
  assert.deepEqual(states("ready"), ["done", "done", "done"]);
  assert.deepEqual(states("failed"), ["pending", "pending", "pending"]);
});
