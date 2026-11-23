// Phase 3Q-3a — pure shell rules: derived dock breakpoint, titlebar context,
// workspace naming and rail labels. No DOM; the mounted contract is separate.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");

const built = esbuild.buildSync({
  entryPoints: [join(uiDir, "src", "shell.ts")],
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
const {
  DOCK_BREAKPOINT,
  MIN_WORKSPACE_WIDTH,
  RAIL_DOCK_WIDTH,
  railPresentation,
  titlebarContext,
  viewLabel,
  workspaceName,
  railPanelTitle,
} = mod.exports;

test("the dock breakpoint is derived from the workspace minimum", () => {
  assert.equal(MIN_WORKSPACE_WIDTH, 544);
  assert.equal(DOCK_BREAKPOINT, 968);
  assert.equal(RAIL_DOCK_WIDTH, 352);
});

test("unknown widths take the safe overlay path", () => {
  assert.equal(railPresentation(Number.NaN), "overlay");
  assert.equal(railPresentation(0), "overlay");
});

test("968 is the exact dock boundary", () => {
  assert.equal(railPresentation(967), "overlay");
  assert.equal(railPresentation(968), "dock");
  assert.equal(railPresentation(1280), "dock");
});

test("an opened task names the titlebar; a continuable chat is not read-only", () => {
  assert.equal(titlebarContext({ view: "chat", workspaceName: "proj", openTaskTitle: "Fix parser" }), "Fix parser");
  assert.doesNotMatch(
    titlebarContext({ view: "chat", workspaceName: "proj", openTaskTitle: "Fix parser" }),
    /read only/,
  );
});

test("a fresh chat falls back to the workspace, then the empty prompt", () => {
  assert.equal(titlebarContext({ view: "chat", workspaceName: "proj", openTaskTitle: null }), "proj");
  assert.equal(titlebarContext({ view: "chat", workspaceName: null, openTaskTitle: null }), "Choose a project to begin");
});

test("non-chat views use their label, and the task view owns read-only", () => {
  assert.equal(titlebarContext({ view: "files", workspaceName: "proj", openTaskTitle: "Fix parser" }), "Project files");
  assert.equal(titlebarContext({ view: "search", workspaceName: "proj", openTaskTitle: null }), "Search your task history");
  assert.equal(titlebarContext({ view: "task", workspaceName: "proj", openTaskTitle: "Fix parser" }), "Fix parser · read only");
  assert.equal(titlebarContext({ view: "task", workspaceName: "proj", openTaskTitle: null }), "Past task · read only");
});

test("workspace names handle both separators and trailing separators", () => {
  assert.equal(workspaceName("C:\\work\\neelima"), "neelima");
  assert.equal(workspaceName("/home/user/neelima/"), "neelima");
  assert.equal(workspaceName("   "), null);
  assert.equal(workspaceName(null), null);
});

test("view labels and rail panel titles are stable", () => {
  assert.equal(viewLabel("files"), "Project files");
  assert.equal(viewLabel("unknown"), "Neelima");
  assert.equal(railPanelTitle("history"), "Projects & recent tasks");
  assert.equal(railPanelTitle("tools"), "Workspace tools");
});
