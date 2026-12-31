// Guards for the AIQ-4 browser AI consent defaults (ui/src/aiq/browserAi.ts).
// The critical defaults: everything the AIQ-4 phase ADDS is OFF; connecting
// and sending prompts preserve the behavior that existed before the field.
// Unknown saved values fall back to the SAFE default, never to "on".
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const bundled = buildSync({
  entryPoints: [join(here, "../src/aiq/browserAi.ts")],
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  legalComments: "none",
  logLevel: "silent",
}).outputFiles[0].text;
const mod = { exports: {} };
new Function("module", "exports", bundled)(mod, mod.exports);
const { normalizeBrowserAi, BROWSER_AI_PERMISSIONS, BROWSER_AI_POLICY_VERSION } = mod.exports;

test("missing settings load the documented defaults", () => {
  const normalized = normalizeBrowserAi(undefined);
  assert.equal(normalized.connect_provider, true);
  assert.equal(normalized.send_prompts, true);
  assert.equal(normalized.detect_subscription, false, "subscription detection must be OFF by default");
  assert.equal(normalized.send_page_context, false);
  assert.equal(normalized.send_files, false);
  assert.equal(normalized.automate_ui, false);
  assert.equal(normalized.emergency_stop, false, "emergency stop must default OFF");
  assert.deepEqual(normalized.policy_ack, {});
  // The policy version constant must match the Rust gate exactly (a mismatch
  // would re-request acknowledgement on every send or never enforce it).
  assert.equal(BROWSER_AI_POLICY_VERSION, "2026-12-28");
});

test("garbage payloads fall back to safe defaults, never to on", () => {
  const normalized = normalizeBrowserAi({ detect_subscription: "yes", send_files: 1, policy_ack: "junk" });
  assert.equal(normalized.detect_subscription, false);
  assert.equal(normalized.send_files, false);
  assert.deepEqual(normalized.policy_ack, {});
});

test("explicit opt-ins are honored and revocable through the same shape", () => {
  const normalized = normalizeBrowserAi({ detect_subscription: true, send_files: true });
  assert.equal(normalized.detect_subscription, true);
  assert.equal(normalized.send_files, true);
});

test("policy acknowledgements keep version and time", () => {
  const normalized = normalizeBrowserAi({
    policy_ack: { "web:chatgpt": { version: "v2026-09-01", at: 1764000000000 }, broken: null },
  });
  assert.equal(normalized.policy_ack["web:chatgpt"].version, "v2026-09-01");
  assert.equal(normalized.policy_ack["web:chatgpt"].at, 1764000000000);
  assert.equal("broken" in normalized.policy_ack, false);
});

test("exactly six independent permissions are defined, subscription detection off by default", () => {
  assert.equal(BROWSER_AI_PERMISSIONS.length, 6);
  const ids = BROWSER_AI_PERMISSIONS.map((p) => p.id);
  assert.deepEqual(ids, [
    "connect_provider",
    "detect_subscription",
    "send_prompts",
    "send_page_context",
    "send_files",
    "automate_ui",
  ]);
  const sub = BROWSER_AI_PERMISSIONS.find((p) => p.id === "detect_subscription");
  assert.equal(sub.offByDefault, true);
  const automation = BROWSER_AI_PERMISSIONS.find((p) => p.id === "automate_ui");
  assert.equal(automation.restricted, true);
});
