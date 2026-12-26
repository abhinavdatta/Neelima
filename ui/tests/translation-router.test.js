// Translation engine architecture contracts (localization Phase 1): routing
// order per preference, the explicit local-only consent guard, and honest
// unavailability. No backend performs any call in Phase 1 — these tests pin
// the rules Phase 3 adapters must obey.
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
const outdir = join(repoDir, ".tmp", "logs", "translation-router-test");
const outfile = join(outdir, "bundle.cjs");

let router = null;
async function loadRouter() {
  if (router) return router;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: {
      contents: `export { orderBackends, routingAllows, pickBackend } from "./src/i18n/translation.ts";`,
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
  router = createRequire(import.meta.url)(outfile);
  return router;
}

const kinds = [
  { id: "cloud-a", kind: "cloud" },
  { id: "local-a", kind: "local" },
  { id: "cloud-b", kind: "cloud" },
];

test("routing orders the categories per the explicit preference", async () => {
  const { orderBackends } = await loadRouter();
  assert.deepEqual(orderBackends(kinds, "local_first").map((b) => b.id), ["local-a", "cloud-a", "cloud-b"]);
  assert.deepEqual(orderBackends(kinds, "cloud_first").map((b) => b.id), ["cloud-a", "cloud-b", "local-a"]);
  assert.deepEqual(orderBackends(kinds, "local_only").map((b) => b.id), ["local-a"]);
  assert.deepEqual(orderBackends(kinds, "cloud_only").map((b) => b.id), ["cloud-a", "cloud-b"]);
});

test("a local-only preference can never be routed to a cloud backend", async () => {
  const { routingAllows } = await loadRouter();
  assert.equal(routingAllows("local_only", "cloud"), false, "consent guard blocks cloud under local_only");
  assert.equal(routingAllows("local_only", "local"), true);
  assert.equal(routingAllows("cloud_only", "local"), false);
  assert.equal(routingAllows("cloud_first", "local"), true, "mixed preferences allow both, in order");
});

test("pickBackend skips unavailable backends and reports honest unavailability", async () => {
  const { pickBackend } = await loadRouter();
  const backend = (id, kind, available) => ({ id, kind, label: id, available: async () => (typeof available === "function" ? available() : available), translate: async () => { throw new Error("not implemented in Phase 1"); } });
  const candidates = [backend("cloud-a", "cloud", false), backend("local-a", "local", true)];
  const picked = await pickBackend(candidates, "cloud_first");
  assert.equal(picked?.id, "local-a", "falls through the unavailable cloud backend");

  const none = await pickBackend([backend("cloud-a", "cloud", false)], "cloud_only");
  assert.equal(none, null, "no usable backend means none — never a silent fallback");

  const throwing = await pickBackend([backend("broken", "local", () => { throw new Error("boom"); })], "local_first");
  assert.equal(throwing, null, "an availability probe that throws counts as unavailable");
});

test("a local-only routing never picks a cloud backend even when it is the only one", async () => {
  const { pickBackend } = await loadRouter();
  const cloudOnly = [{ id: "cloud-a", kind: "cloud", label: "cloud", available: async () => true, translate: async () => ({ text: "", backendId: "cloud-a", kind: "cloud", targetLocale: "de" }) }];
  const picked = await pickBackend(cloudOnly, "local_only");
  assert.equal(picked, null, "explicit local-only must not silently use the cloud");
});
