import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const built = esbuild.buildSync({
  entryPoints: [join(uiDir, "src", "modeState.ts")],
  absWorkingDir: uiDir,
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  tsconfig: join(uiDir, "tsconfig.json"),
  logLevel: "silent",
});
const mod = { exports: {} };
new Function("module", "exports", built.outputFiles[0].text)(mod, mod.exports);
const { codingBackgroundActivity, commitModeSession, createModeSession, enterMode, normalizeLastMode, returnToModeSelection, taskEventDisposition } = mod.exports;

test("first launch has no active or remembered mode and selects neither automatically", () => {
  const session = createModeSession();
  assert.equal(session.activeMode, null);
  assert.equal(session.coding.mounted, false);
  assert.equal(normalizeLastMode(undefined), null);
});

test("only known remembered modes are accepted", () => {
  assert.equal(normalizeLastMode("coding"), "coding");
  assert.equal(normalizeLastMode("study"), "study");
  for (const invalid of [null, 42, {}, "future", "Coding"]) assert.equal(normalizeLastMode(invalid), null);
});

test("a rejected Rust mode transition never commits the visible mode", async () => {
  const order = [];
  let commits = 0;
  const result = await commitModeSession(
    "coding",
    async (mode) => {
      order.push(`send:${mode}`);
      throw new Error("session mode refused");
    },
    () => {
      order.push("commit");
      commits += 1;
    },
  );
  assert.deepEqual(order, ["send:coding"]);
  assert.equal(result.ok, false);
  assert.match(String(result.error), /session mode refused/);
  assert.equal(commits, 0);
});

test("a successful Rust mode transition commits the visible mode exactly once", async () => {
  const order = [];
  const result = await commitModeSession(
    "none",
    async (mode) => { order.push(`send:${mode}`); },
    () => { order.push("commit"); },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(order, ["send:none", "commit"]);
});

test("selecting and returning preserves separate coding and study state", () => {
  let session = enterMode(createModeSession(), "coding");
  session = returnToModeSelection(session, "files");
  session = enterMode(session, "study");
  assert.equal(session.activeMode, "study");
  assert.equal(session.coding.mounted, true);
  assert.equal(session.coding.lastRoute, "files");
  // Study keeps its own route and record. The mode state must not grow a
  // second copy of them, so the state holds only the mode and the Coding slice.
  assert.deepEqual(Object.keys(session).sort(), ["activeMode", "coding"]);
  assert.equal("study" in session, false);
  const returned = enterMode(returnToModeSelection(session, "files"), "coding");
  assert.equal(returned.activeMode, "coding");
  assert.equal(returned.coding.lastRoute, "files");
});

test("late coding task events cannot be adopted by another task", () => {
  assert.equal(taskEventDisposition("old-task", "current-task", false, false), "ignore");
  assert.equal(taskEventDisposition("current-task", "current-task", false, false), "apply");
});

test("events in a pending Coding start are buffered, but unowned events are ignored", () => {
  assert.equal(taskEventDisposition("new-task", null, true, false), "buffer");
  assert.equal(taskEventDisposition("new-task", null, true, true), "ignore");
  assert.equal(taskEventDisposition(null, null, true, false), "ignore");
});

test("background Coding activity and pending approvals stay visible from other modes", () => {
  assert.equal(codingBackgroundActivity({ agentState: "waiting_for_ai", taskId: "task-a", taskStartPending: false, pendingApprovals: 0, bridgeApproval: false }), "running");
  assert.equal(codingBackgroundActivity({ agentState: "awaiting_approval", taskId: "task-a", taskStartPending: false, pendingApprovals: 0, bridgeApproval: false }), "approval");
  assert.equal(codingBackgroundActivity({ agentState: "idle", taskId: null, taskStartPending: false, pendingApprovals: 0, bridgeApproval: false }), null);
});
