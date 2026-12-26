// NCR-2: per-mode model helpers. Rust persists a `models` map keyed by mode;
// these pure helpers decide what the UI reads and writes for each mode.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "../src/modelRef.ts"), "utf8");
const { code } = transformSync(source, { loader: "ts", format: "cjs" });
const mod = { exports: {} };
new Function("module", "exports", code)(mod, mod.exports);
const { modelSlug, withModeSlug, modelMapFromSlug } = mod.exports;

test("modelSlug reads the mode's own selection, then falls back, then legacy model", () => {
  const provider = { models: { coding: { slug: "gpt-4o" }, study: { slug: "gpt-4o-mini" } } };
  assert.equal(modelSlug(provider, "coding"), "gpt-4o");
  assert.equal(modelSlug(provider, "study"), "gpt-4o-mini");
  assert.equal(modelSlug({ models: { coding: { slug: "gpt-4o" } } }, "study"), "gpt-4o", "configured mode fallback");
  assert.equal(modelSlug({ models: {}, model: "legacy-model" }, "study"), "legacy-model");
  assert.equal(modelSlug({}, "coding"), "");
  assert.equal(modelSlug(null, "coding"), "");
});

test("withModeSlug writes only one mode and preserves the other mode's entry and thinking", () => {
  const provider = {
    models: {
      coding: { slug: "gpt-4o", thinking: "high" },
      study: { slug: "gpt-4o-mini", thinking: null },
    },
  };
  const study = withModeSlug(provider, "study", " gpt-4.1-mini ");
  assert.deepEqual(study.coding, { slug: "gpt-4o", thinking: "high" });
  assert.deepEqual(study.study, { slug: "gpt-4.1-mini", thinking: null });

  const coding = withModeSlug(provider, "coding", "o3");
  assert.deepEqual(coding.coding, { slug: "o3", thinking: "high" }, "thinking profile survives a slug change");
  assert.equal(coding.study.slug, "gpt-4o-mini");

  const cleared = withModeSlug(provider, "study", "");
  assert.equal(cleared.study, undefined, "clearing one mode deletes only that mode");
  assert.equal(cleared.coding.slug, "gpt-4o");
  assert.equal(Object.hasOwn(provider.models, "study"), true, "the source map is not mutated");
});

test("a new provider form seeds both modes, while a legacy save keeps only the current mode", () => {
  assert.deepEqual(modelMapFromSlug("gpt-4o"), {
    coding: { slug: "gpt-4o", thinking: null },
    study: { slug: "gpt-4o", thinking: null },
  });
  assert.deepEqual(modelMapFromSlug("  "), {});
  // A legacy payload without `models` is read for Study Mode and written back
  // for Study Mode only (never copied into coding).
  const legacy = { model: "old-model" };
  assert.equal(modelSlug(legacy, "study"), "old-model");
  const migrated = withModeSlug({ models: {} }, "study", "old-model");
  assert.deepEqual(migrated, { study: { slug: "old-model", thinking: null } });
});
