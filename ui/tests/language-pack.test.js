// .nelanguage security contracts (localization Phase 1): manifest schema,
// format-version and compatibility checks, path-traversal rejection, size
// caps, executable-content rejection. These contracts freeze what the
// Phase 2 import pipeline must enforce.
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
const outdir = join(repoDir, ".tmp", "logs", "language-pack-test");
const outfile = join(outdir, "bundle.cjs");

let pack = null;
async function loadPack() {
  if (pack) return pack;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: {
      contents: `
export {
  LANGUAGE_PACK_FORMAT_VERSION, LANGUAGE_PACK_MAX_TOTAL_BYTES, LANGUAGE_PACK_MAX_FILES,
  validateLanguagePackManifest, parseLanguagePackManifest, validatePackEntries,
  isSafePackPath, checkPackCompatibility, compareVersions,
} from "./src/i18n/languagePack.ts";
`,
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
  pack = createRequire(import.meta.url)(outfile);
  return pack;
}

const manifest = (overrides = {}) => ({
  id: "com.example.hindi-community",
  name: "Hindi Community Pack",
  author: "Neelima Community",
  locale: "hi-IN",
  packVersion: "1.2.0",
  translationFormatVersion: 1,
  minNeelimaVersion: "2.9.0",
  description: "Community Hindi pack",
  ...overrides,
});

const entries = () => [
  { path: "manifest.json", bytes: 300 },
  { path: "translations/hi-IN.json", bytes: 9000 },
  { path: "preview.png", bytes: 40_000 },
  { path: "LICENSE.txt", bytes: 120 },
];

test("a well-formed manifest validates and round-trips its fields", async () => {
  const { validateLanguagePackManifest } = await loadPack();
  const result = validateLanguagePackManifest(manifest());
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.manifest.locale, "hi-IN");
    assert.equal(result.manifest.packVersion, "1.2.0");
    assert.equal(result.manifest.description, "Community Hindi pack");
  }
});

test("broken manifests list every violation", async () => {
  const { validateLanguagePackManifest } = await loadPack();
  const result = validateLanguagePackManifest({ id: "x", name: "", locale: "not a tag", translationFormatVersion: "one" });
  assert.equal(result.ok, false);
  if (!result.ok) {
    const joined = result.errors.join(" | ");
    assert.ok(joined.includes("manifest.id"), "short ids rejected");
    assert.ok(joined.includes("manifest.name"), "missing name rejected");
    assert.ok(joined.includes("manifest.author"), "missing author rejected");
    assert.ok(joined.includes("manifest.locale"), "junk locale rejected");
    assert.ok(joined.includes("translationFormatVersion"), "non-numeric format rejected");
    assert.ok(joined.includes("manifest.packVersion"), "missing pack version rejected");
    assert.ok(joined.includes("manifest.minNeelimaVersion"), "missing minimum version rejected");
  }
});

test("unsupported translation format versions are rejected, not silently loaded", async () => {
  const { validateLanguagePackManifest, LANGUAGE_PACK_FORMAT_VERSION } = await loadPack();
  assert.equal(LANGUAGE_PACK_FORMAT_VERSION, 1);
  for (const version of [0, 2, 99]) {
    const result = validateLanguagePackManifest(manifest({ translationFormatVersion: version }));
    assert.equal(result.ok, false, `format ${version} must be rejected`);
    if (!result.ok) assert.ok(result.errors.join(" ").includes("not supported"));
  }
});

test("parse never throws — malformed JSON becomes an error report", async () => {
  const { parseLanguagePackManifest } = await loadPack();
  const result = parseLanguagePackManifest("{ definitely not json");
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.errors[0].includes("manifest.json is not valid JSON"));
});

test("path traversal is rejected in every disguise", async () => {
  const { isSafePackPath } = await loadPack();
  for (const bad of ["../evil.json", "/etc/passwd", "C:\\evil\\x.json", "a/../../b.json", "", "  ", "a/../b", "good/../..", "x/./y"]) {
    assert.equal(isSafePackPath(bad), false, `${JSON.stringify(bad)} must be rejected`);
  }
  for (const good of ["manifest.json", "translations/hi-IN.json", "preview.png", "a/b/c/LICENSE.txt"]) {
    assert.equal(isSafePackPath(good), true, `${good} must be accepted`);
  }
});

test("executable content is rejected: binaries, scripts and wasm", async () => {
  const { validateLanguagePackManifest, validatePackEntries } = await loadPack();
  const valid = validateLanguagePackManifest(manifest());
  assert.equal(valid.ok, true);
  if (!valid.ok) return;
  const sneaky = entries().concat([
    { path: "tools/helper.exe", bytes: 10 },
    { path: "lib.dll", bytes: 10 },
    { path: "scripts/run.js", bytes: 10 },
    { path: "module.wasm", bytes: 10 },
    { path: "install.sh", bytes: 10 },
  ]);
  const errors = validatePackEntries(sneaky, valid.manifest);
  const joined = errors.join(" | ");
  for (const file of ["helper.exe", "lib.dll", "run.js", "module.wasm", "install.sh"]) {
    assert.ok(joined.includes(file), `${file} must be named as forbidden`);
  }
  assert.ok(joined.includes("executable content is forbidden"));
});

test("the required files must exist inside the pack", async () => {
  const { validateLanguagePackManifest, validatePackEntries } = await loadPack();
  const valid = validateLanguagePackManifest(manifest());
  if (!valid.ok) return assert.fail("manifest must validate");
  const missingManifest = validatePackEntries(entries().filter((e) => e.path !== "manifest.json"), valid.manifest);
  assert.ok(missingManifest.join(" ").includes("manifest.json"));
  const missingTranslations = validatePackEntries(
    entries().filter((e) => e.path !== "translations/hi-IN.json"),
    valid.manifest,
  );
  assert.ok(missingTranslations.join(" ").includes("translations/hi-IN.json"));
});

test("size caps and duplicate paths are enforced", async () => {
  const { validateLanguagePackManifest, validatePackEntries, LANGUAGE_PACK_MAX_TOTAL_BYTES, LANGUAGE_PACK_MAX_FILES } = await loadPack();
  const valid = validateLanguagePackManifest(manifest());
  if (!valid.ok) return assert.fail("manifest must validate");

  const huge = validatePackEntries([{ path: "translations/hi-IN.json", bytes: LANGUAGE_PACK_MAX_TOTAL_BYTES + 1 }], valid.manifest);
  assert.ok(huge.join(" ").includes("the limit is"), "total size capped");

  const many = Array.from({ length: LANGUAGE_PACK_MAX_FILES + 1 }, (_, index) => ({ path: `f${index}.txt`, bytes: 1 }));
  const capped = validatePackEntries(many, valid.manifest);
  assert.ok(capped.join(" ").includes(`the limit is ${LANGUAGE_PACK_MAX_FILES}`), "file count capped");

  const duplicate = validatePackEntries([...entries(), { path: "manifest.json", bytes: 1 }], valid.manifest);
  assert.ok(duplicate.join(" ").includes("duplicate archive path"), "duplicates rejected");
});

test("compatibility honours the format version and the minimum Neelima version", async () => {
  const { checkPackCompatibility, compareVersions } = await loadPack();
  assert.equal(compareVersions("2.9.0", "2.10.0"), -1);
  assert.equal(compareVersions("2.10.0", "2.9.1"), 1);
  assert.equal(compareVersions("2.9.0", "2.9.0"), 0);

  const ok = checkPackCompatibility(manifest(), "2.9.0");
  assert.equal(ok.compatible, true);
  const newer = checkPackCompatibility(manifest({ minNeelimaVersion: "3.0.0" }), "2.9.0");
  assert.equal(newer.compatible, false);
  assert.ok(newer.reason.includes("3.0.0"));
  const wrongFormat = checkPackCompatibility(manifest({ translationFormatVersion: 2 }), "2.9.0");
  assert.equal(wrongFormat.compatible, false);
});
