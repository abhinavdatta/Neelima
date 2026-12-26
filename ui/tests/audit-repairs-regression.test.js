// Application-wide audit (PHASE 1-12) regression pins for the verified repairs:
//   BUG-0004 — the orphaned ui/src/rich.css (highlight tokens, link-card image,
//              bubble image button styles) is imported again by App.tsx;
//   BUG-0006 — the userImageEcho preview map is bounded (data-URL memory);
//   BUG-0007 — ScatterChart tooltips no longer render stray "$" markers;
//   BUG-0005 — the composer key handler carries the IME composition guard.
// The first is behavioural (bundled module), the rest are structural pins in
// the style of the existing CSS contract tests.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");

async function loadEchoModule() {
  const result = await esbuild.build({
    stdin: {
      contents: `export { rememberUserImages, userImagesFor, clearUserImages } from "./src/userImageEcho.ts";`,
      resolveDir: uiDir,
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "__echoMod",
    platform: "node",
    logLevel: "silent",
  });
  return new Function(result.outputFiles[0].text + "\nreturn __echoMod;")();
}

test("echoed paste previews are remembered and attached by prompt", async () => {
  const mod = await loadEchoModule();
  mod.rememberUserImages("prompt one", ["data:image/png;base64,AAA"]);
  assert.deepEqual(mod.userImagesFor("prompt one"), ["data:image/png;base64,AAA"]);
  mod.clearUserImages();
  assert.deepEqual(mod.userImagesFor("prompt one"), []);
});

test("the echo map never exceeds its bound; the oldest prompts are evicted", async () => {
  const mod = await loadEchoModule();
  mod.clearUserImages();
  const first = "first prompt";
  mod.rememberUserImages(first, ["data:image/png;base64,FIRST"]);
  for (let i = 0; i < 40; i++) mod.rememberUserImages(`prompt ${i}`, ["data:image/png;base64,X"]);
  assert.deepEqual(mod.userImagesFor(first), [], "the oldest prompt is evicted once the bound is passed");
  assert.deepEqual(mod.userImagesFor("prompt 39"), ["data:image/png;base64,X"], "the newest prompt survives");
});

test("re-remembering a prompt refreshes its recency instead of duplicating it", async () => {
  const mod = await loadEchoModule();
  mod.clearUserImages();
  const revived = "revived prompt";
  mod.rememberUserImages(revived, ["data:image/png;base64,OLD"]);
  for (let i = 0; i < 32; i++) mod.rememberUserImages(`filler ${i}`, ["data:image/png;base64,X"]);
  mod.rememberUserImages(revived, ["data:image/png;base64,NEW"]);
  for (let i = 32; i < 40; i++) mod.rememberUserImages(`filler ${i}`, ["data:image/png;base64,X"]);
  assert.deepEqual(mod.userImagesFor(revived), ["data:image/png;base64,NEW"], "the refreshed prompt survives");
});

test("App.tsx imports the previously orphaned ui/src/rich.css (BUG-0004)", () => {
  const app = readFileSync(join(uiDir, "src", "App.tsx"), "utf8");
  assert.match(app, /import "\.\/rich\/rich\.css";/, "engine stylesheet still imported");
  assert.match(app, /import "\.\/rich\.css";/, "orphaned highlight/link-card stylesheet imported again");
});

test("ScatterChart tooltips carry no stray $ markers (BUG-0007)", () => {
  const source = readFileSync(join(uiDir, "src", "rich", "RichMessage.tsx"), "utf8");
  assert.doesNotMatch(source, /`\$\{p\.label\}: ` ?\)\}\$\{p\.x\}/, 'old "…: $x, $y" form is gone');
  assert.match(source, /p\.label \? `\$\{p\.label\}: ` : ""\}\{p\.x\}, \{p\.y\}/, "tooltip renders the raw point values");
});

test("the composer key handler guards IME composition Enter (BUG-0005)", () => {
  const composer = readFileSync(join(uiDir, "src", "components", "Composer.tsx"), "utf8");
  const guard = composer.indexOf("onComposerKeyDown");
  const guardBody = composer.slice(guard, composer.indexOf("const send =", guard));
  assert.match(guardBody, /event\.isComposing \|\| event\.keyCode === 229/, "composition marker guard present");
  assert.ok(guardBody.indexOf("isComposing") < guardBody.indexOf("event.key === \"Enter\""), "guard runs before any Enter handling");
});
