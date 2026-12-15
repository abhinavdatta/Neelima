// Bounded collector contract: diagnostics are capped, pausable and clearable so
// an inspection session cannot grow without limit or keep recording after the
// developer asked it to stop.
import test from "node:test";
import assert from "node:assert/strict";
import { Ring, clearDiagnostics, errors, events, recordDiagnostic, recordEvent, setDiagnosticsPaused, subscribeDiagnostics } from "../src/developer/diagnostics/core.ts";

test("a ring keeps only the newest entries", () => {
  const ring = new Ring(3);
  for (let i = 0; i < 6; i += 1) ring.push(i);
  assert.deepEqual(ring.values(), [3, 4, 5]);
  assert.equal(ring.size, 3);
  assert.deepEqual(ring.tail(2), [4, 5]);
});

test("diagnostics are recorded, capped and clearable", () => {
  clearDiagnostics();
  setDiagnosticsPaused(false);
  recordDiagnostic({ level: "error", source: "runtime", subsystem: "frontend", message: "boom" });
  recordDiagnostic({ level: "warn", source: "console", subsystem: "console", message: "careful" });
  assert.equal(errors.size, 2);
  assert.equal(errors.values()[0].message, "boom");
  assert.equal(errors.values()[0].timestamp > 0, true);
  clearDiagnostics();
  assert.equal(errors.size, 0);
  assert.equal(events.size, 0);
});

test("pausing stops collection until resumed", () => {
  clearDiagnostics();
  setDiagnosticsPaused(true);
  recordDiagnostic({ level: "error", source: "runtime", subsystem: "frontend", message: "while paused" });
  recordEvent("neelima:test", "dom", { a: 1 });
  assert.equal(errors.size, 0);
  assert.equal(events.size, 0);
  setDiagnosticsPaused(false);
  recordEvent("neelima:test", "dom", { a: 1 });
  assert.equal(events.size, 1);
  assert.equal(events.values()[0].name, "neelima:test");
});

test("subscribers are notified on collection and can unsubscribe", () => {
  clearDiagnostics();
  let calls = 0;
  const off = subscribeDiagnostics(() => { calls += 1; });
  recordDiagnostic({ level: "info", source: "event", subsystem: "test", message: "one" });
  assert.equal(calls, 1);
  off();
  recordDiagnostic({ level: "info", source: "event", subsystem: "test", message: "two" });
  assert.equal(calls, 1);
  clearDiagnostics();
});

test("long messages are bounded instead of retaining whole payloads", () => {
  clearDiagnostics();
  recordDiagnostic({ level: "error", source: "ipc", subsystem: "tauri", message: "x".repeat(5000) });
  assert.ok(errors.values()[0].message.length <= 600);
  clearDiagnostics();
});
