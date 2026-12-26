// LOC-3 — translation settings normalization (frontend mirror of the Rust
// validator). Pure node test: no DOM, no Tauri; the module is bundled with
// esbuild the same way the settings-jsdom suite bundles components.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "loc3", "translation-settings");
const outfile = join(outdir, "bundle.cjs");

let mod = null;
async function load() {
  if (mod) return mod;
  await esbuild.build({
    stdin: {
      contents: `export { TRANSLATION_ROUTING_MODES, DEFAULT_TRANSLATION_SETTINGS, normalizeTranslationSettings, cloudRoutingSelected } from "./src/i18n/translationSettings.ts";`,
      loader: "ts",
      resolveDir: uiDir,
    },
    absWorkingDir: uiDir,
    tsconfig: join(uiDir, "tsconfig.json"),
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  mod = createRequire(import.meta.url)(outfile);
  return mod;
}

test("normalize fills documented defaults for missing profiles", async () => {
  const { normalizeTranslationSettings, DEFAULT_TRANSLATION_SETTINGS } = await load();
  assert.deepEqual(normalizeTranslationSettings(null), DEFAULT_TRANSLATION_SETTINGS);
  assert.deepEqual(normalizeTranslationSettings(undefined), DEFAULT_TRANSLATION_SETTINGS);
  assert.equal(DEFAULT_TRANSLATION_SETTINGS.routing, "local_only");
  assert.equal(DEFAULT_TRANSLATION_SETTINGS.cloud_consent, false, "consent defaults OFF");
  assert.equal(DEFAULT_TRANSLATION_SETTINGS.cache_enabled, true);
});

test("normalize clamps numbers into the Rust validator's bounds", async () => {
  const { normalizeTranslationSettings } = await load();
  const clamped = normalizeTranslationSettings({
    cache_max_entries: 5000,
    timeout_secs: 1,
  });
  assert.equal(clamped.cache_max_entries, 1000);
  assert.equal(clamped.timeout_secs, 5);
  const floor = normalizeTranslationSettings({ timeout_secs: 999 });
  assert.equal(floor.timeout_secs, 300);
});

test("normalize refuses unknown routing, provider and manual values", async () => {
  const { normalizeTranslationSettings } = await load();
  assert.equal(normalizeTranslationSettings({ routing: "yolo" }).routing, "local_only");
  assert.equal(normalizeTranslationSettings({ local_provider: "webchat" }).local_provider, null);
  assert.equal(
    normalizeTranslationSettings({ manual_provider: "api:bad id!" }).manual_provider,
    null,
  );
  const ok = normalizeTranslationSettings({
    manual_provider: "api:openrouter",
    routing: "manual",
  });
  assert.equal(ok.manual_provider, "api:openrouter");
});

test("mode list matches the Rust TranslationRoutingMode set", async () => {
  const { TRANSLATION_ROUTING_MODES } = await load();
  assert.deepEqual(
    TRANSLATION_ROUTING_MODES.map((m) => m.id),
    ["local_only", "cloud_only", "local_first", "cloud_first", "manual"],
  );
});

test("cloudRoutingSelected flags exactly the cloud-dependent modes", async () => {
  const { cloudRoutingSelected } = await load();
  assert.equal(cloudRoutingSelected("local_only"), false);
  assert.equal(cloudRoutingSelected("local_first"), false);
  assert.equal(cloudRoutingSelected("cloud_only"), true);
  assert.equal(cloudRoutingSelected("cloud_first"), true);
  assert.equal(cloudRoutingSelected("manual"), false);
});

test("consent survives normalization only when explicitly true", async () => {
  const { normalizeTranslationSettings } = await load();
  assert.equal(normalizeTranslationSettings({ cloud_consent: true }).cloud_consent, true);
  assert.equal(normalizeTranslationSettings({ cloud_consent: "yes" }).cloud_consent, false);
  assert.equal(normalizeTranslationSettings({}).cloud_consent, false);
});
