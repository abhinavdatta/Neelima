// Desktop status bar: labels are derived from real store fields, and a fact
// the app does not have stays absent instead of being invented.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");

const built = esbuild.buildSync({
  entryPoints: [join(uiDir, "src", "statusBar.ts")],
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
  editorPositionText,
  fileBadge,
  fileKind,
  languageLabel,
  providerLabel,
  taskActivityLabel,
  terminalStateLabel,
} = mod.exports;

test("caret text is 1-based and never shows zero", () => {
  assert.equal(editorPositionText(1, 1), "Ln 1, Col 1");
  assert.equal(editorPositionText(42, 7), "Ln 42, Col 7");
  assert.equal(editorPositionText(0, 0), "Ln 1, Col 1");
  assert.equal(editorPositionText(Number.NaN, -2), "Ln 1, Col 1");
});

test("file badges, language names and icon families come from the path", () => {
  assert.equal(fileBadge("src/components/Button.tsx"), "TSX");
  assert.equal(fileBadge("notes"), "TXT");
  assert.equal(fileBadge("deep/folder/file.py"), "PY");
  assert.equal(languageLabel("src/main.rs"), "Rust");
  assert.equal(languageLabel("README.md"), "Markdown");
  assert.equal(languageLabel("LICENSE"), "Plain text");
  assert.equal(fileKind("src/main.rs"), "code");
  assert.equal(fileKind("package.json"), "data");
  assert.equal(fileKind("styles.css"), "style");
  assert.equal(fileKind("README.md"), "doc");
  assert.equal(fileKind("logo.png"), "image");
  assert.equal(fileKind("LICENSE"), "other");
});

test("task activity is omitted when idle and names a real state otherwise", () => {
  assert.equal(taskActivityLabel("idle", 0), null);
  assert.equal(taskActivityLabel("waiting_for_ai", 0), "Waiting for model");
  assert.equal(taskActivityLabel("executing", 0), "Running tools");
  assert.equal(taskActivityLabel("error", 0), "Task failed");
  assert.equal(taskActivityLabel("cancelled", 0), "Task stopped");
  assert.equal(taskActivityLabel("done", 0), "Task complete");
  assert.equal(taskActivityLabel("awaiting_approval", 1), "Waiting for approval");
  assert.equal(taskActivityLabel("executing", 2), "Waiting for 2 approvals");
});

test("terminal state is hidden while the drawer is closed", () => {
  assert.equal(terminalStateLabel("running", false), null);
  assert.equal(terminalStateLabel("closed", true), null);
  assert.equal(terminalStateLabel("running", true), "Terminal · live");
  assert.equal(terminalStateLabel("connecting", true), "Terminal · starting");
  assert.equal(terminalStateLabel("exited", true), "Terminal · exited");
  assert.equal(terminalStateLabel("error", true), "Terminal · failed");
  assert.equal(terminalStateLabel("noworkspace", true), "Terminal · no project");
});

test("provider label mirrors the composer's selected id", () => {
  const providers = {
    web: [{ id: "w1", name: "ChatGPT" }],
    api: [{ id: "a1", name: "OpenAI", model: "gpt-4.1" }],
  };
  const settings = {
    providers: {
      ollama: { url: "http://localhost:11434", model: "qwen3" },
      lmstudio: { url: "http://localhost:1234", model: "local-7b" },
    },
  };
  assert.equal(providerLabel("web:w1", providers, settings), "ChatGPT");
  assert.equal(providerLabel("api:a1", providers, settings), "OpenAI · gpt-4.1");
  assert.equal(providerLabel("ollama", providers, settings), "Ollama · qwen3");
  assert.equal(providerLabel("lmstudio", providers, settings), "LM Studio · local-7b");
  assert.equal(providerLabel("manual", providers, settings), "Manual relay");
  assert.equal(providerLabel("", providers, settings), "");
});
