// Tab hover preview metadata (v2.9.0): the card shows English file facts
// (language, lines, UTF-8 size) instead of dumping raw file text, so a
// document written in any language no longer floods the preview.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "logs", "tab-preview-test");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;

async function loadBundle() {
  if (bundleMod) return bundleMod;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: {
      contents: `export { tabPreviewMeta } from "./src/tabPreview.ts";`,
      loader: "ts",
      resolveDir: uiDir,
    },
    absWorkingDir: uiDir,
    tsconfig: join(uiDir, "tsconfig.json"),
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const doc = (path, draft) => ({ path, draft });

test("the preview reports the programming language, not the file text", async () => {
  const { tabPreviewMeta } = await loadBundle();
  const meta = tabPreviewMeta(doc("src/main.rs", "fn main() {}\n"));
  assert.equal(meta.language, "Rust");
  assert.equal(meta.lines, 2);
  assert.equal(meta.empty, false);
  assert.equal(typeof meta.bytes, "number");
});

test("known extensions map to their language label", async () => {
  const { tabPreviewMeta } = await loadBundle();
  assert.equal(tabPreviewMeta(doc("app.tsx", "x"), ).language, "TypeScript React");
  assert.equal(tabPreviewMeta(doc("README.md", "# hi")).language, "Markdown");
  assert.equal(tabPreviewMeta(doc("style.css", "a{}")).language, "CSS");
});

test("unknown extensions fall back to the uppercase extension, extensionless to plain text", async () => {
  const { tabPreviewMeta } = await loadBundle();
  assert.equal(tabPreviewMeta(doc("data.weird", "1")).language, "WEIRD");
  assert.equal(tabPreviewMeta(doc("Makefile-note", "1")).language, "Plain text");
});

test("UTF-8 byte size counts code points, not characters", async () => {
  const { tabPreviewMeta } = await loadBundle();
  // "é" is 2 bytes in UTF-8, "日" is 3 — the label is metadata only, the
  // content itself never enters the card.
  const meta = tabPreviewMeta(doc("a.txt", "é日"));
  assert.equal(meta.bytes, 5);
  assert.equal(meta.lines, 1);
});

test("an empty draft reports Empty-file state", async () => {
  const { tabPreviewMeta } = await loadBundle();
  const meta = tabPreviewMeta(doc("empty.txt", ""));
  assert.equal(meta.empty, true);
  assert.equal(meta.lines, 0);
  assert.equal(meta.bytes, 0);
});

test("CRLF line endings count as single lines", async () => {
  const { tabPreviewMeta } = await loadBundle();
  const meta = tabPreviewMeta(doc("win.txt", "one\r\ntwo\rthree\nfour"));
  assert.equal(meta.lines, 4);
});
