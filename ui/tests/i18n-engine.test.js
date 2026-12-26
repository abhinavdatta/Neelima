// Localization engine (Phase 1): registry, lookup, fallback, interpolation,
// pluralization, formatting, completeness, RTL, switching and the tag-syntax
// contract shared with the Rust settings validator.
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
const outdir = join(repoDir, ".tmp", "logs", "i18n-engine-test");
const outfile = join(outdir, "bundle.cjs");

let i18n = null;

async function loadI18n() {
  if (i18n) return i18n;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: {
      contents: `
export {
  BUNDLED_LOCALES, getLocale, setLocale, subscribeLocale, syncLocaleFromSettings,
  t, tPlural, formatNumber, formatDate, completeness, isRtl, dirFor, normalizeTag,
} from "./src/i18n/index.ts";
export { CATALOG_KEYS } from "./src/i18n/catalog.ts";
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
  i18n = createRequire(import.meta.url)(outfile);
  return i18n;
}

test("the registry ships ten locales with English first as the fallback", async () => {
  const { BUNDLED_LOCALES } = await loadI18n();
  assert.equal(BUNDLED_LOCALES.length, 10);
  assert.equal(BUNDLED_LOCALES[0].tag, "en-US");
  const tags = BUNDLED_LOCALES.map((locale) => locale.tag);
  for (const required of ["en-US", "hi-IN", "es-ES", "fr-FR", "de-DE", "ja-JP", "zh-CN", "pt-BR", "ru-RU", "ar-SA"]) {
    assert.ok(tags.includes(required), `${required} must be bundled`);
  }
});

test("lookup prefers the active locale and falls back to English, never blank", async () => {
  const mod = await loadI18n();
  mod.setLocale("en-US");
  assert.equal(mod.t("languages.title"), "Languages");
  mod.setLocale("hi-IN");
  assert.equal(mod.t("languages.title"), "भाषाएँ");
  mod.setLocale("en-US");
  assert.equal(mod.t("languages.title"), "Languages");
});

test("interpolation replaces known parameters and keeps unknown placeholders", async () => {
  const { t } = await loadI18n();
  assert.equal(t("common.error", { error: "boom" }), "boom");
  assert.equal(t("common.error"), "{error}");
});

test("plural lookup resolves one/other with the count parameter", async () => {
  const { tPlural } = await loadI18n();
  assert.equal(tPlural("languages.strings.count", 1), "1 string");
  assert.equal(tPlural("languages.strings.count", 3), "3 strings");
  assert.equal(tPlural("languages.strings.count", 1, { count: 1 }), "1 string");
});

test("every bundled locale covers the full catalog — completeness is honest", async () => {
  const mod = await loadI18n();
  assert.equal(mod.CATALOG_KEYS.length > 50, true, "the catalog is non-trivial");
  for (const locale of mod.BUNDLED_LOCALES) {
    const stats = mod.completeness(locale.tag);
    assert.equal(stats.percent, 100, `${locale.tag} covers the migrated catalog`);
    assert.equal(stats.translated, stats.total);
  }
  assert.equal(mod.completeness("zz-ZZ").percent, 0, "unknown locales are 0, not faked");
});

test("setLocale rejects junk and unknown locales; valid switches persist", async () => {
  const { setLocale, getLocale, t } = await loadI18n();
  assert.equal(setLocale("not a tag!"), false);
  assert.equal(setLocale("zz-ZZ"), false, "custom packs arrive in Phase 2 — only bundled tags apply");
  assert.equal(getLocale(), "en-US");
  assert.equal(setLocale("hi-IN"), true);
  assert.equal(t("about.title"), "Neelima के बारे में");
  assert.equal(setLocale("en-US"), true);
  assert.equal(t("about.title"), "About Neelima");
});

test("subscribers are notified exactly once per accepted switch", async () => {
  const { setLocale, subscribeLocale } = await loadI18n();
  let fired = 0;
  const off = subscribeLocale(() => { fired += 1; });
  setLocale("de-DE");
  setLocale("de-DE", );
  setLocale("en-US");
  off();
  setLocale("hi-IN");
  setLocale("en-US");
  assert.equal(fired, 2, "no fire on no-op switch, none after unsubscribe");
});

test("Arabic is flagged right-to-left; the rest of the bundled set is LTR", async () => {
  const { dirFor, isRtl, setLocale } = await loadI18n();
  assert.equal(dirFor("ar-SA"), "rtl");
  assert.equal(dirFor("hi-IN"), "ltr");
  assert.equal(dirFor("he-IL"), "rtl", "RTL by language convention");
  setLocale("ar-SA");
  assert.equal(isRtl(), true);
  setLocale("en-US");
  assert.equal(isRtl(), false);
});

test("the tag syntax contract mirrors the Rust validator", async () => {
  const { normalizeTag } = await loadI18n();
  for (const tag of ["en-US", "hi-IN", "zh-CN", "pt-BR", "de", "es-419"]) {
    assert.equal(normalizeTag(tag), tag);
  }
  for (const tag of ["", "e", "en_US", "has space", "en-", "-US", "123", "&!?"]) {
    assert.equal(normalizeTag(tag), null, `${tag} must be rejected`);
  }
});

test("numbers format through Intl with the active locale", async () => {
  const { formatNumber, setLocale } = await loadI18n();
  setLocale("en-US");
  assert.equal(formatNumber(1234.5), "1,234.5");
  setLocale("de-DE");
  assert.ok(formatNumber(1234.5).includes("1.234,5") || formatNumber(1234.5).includes("1234,5"), "German grouping");
  setLocale("en-US");
});

test("syncLocaleFromSettings accepts bundled tags and falls back safely", async () => {
  const { syncLocaleFromSettings, getLocale } = await loadI18n();
  syncLocaleFromSettings("ja-JP");
  assert.equal(getLocale(), "ja-JP");
  syncLocaleFromSettings("");
  assert.equal(getLocale(), "en-US", "missing settings fall back to English");
  syncLocaleFromSettings("zz-ZZ");
  assert.equal(getLocale(), "en-US");
  syncLocaleFromSettings("en-US");
});
