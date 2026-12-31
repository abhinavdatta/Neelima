// Guards for the AIQ-3 capability badges (ui/src/aiq/capabilities.ts).
// Core honesty rules: unknown capabilities stay unknown, configured values
// are user-declared, model-id tags are inferred, browser adapters never get
// an effort control, and the switch warning always carries the
// no-silent-fallback rule.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const bundled = buildSync({
  entryPoints: [join(here, "../src/aiq/capabilities.ts")],
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  legalComments: "none",
  logLevel: "silent",
}).outputFiles[0].text;
const mod = { exports: {} };
new Function("module", "exports", bundled)(mod, mod.exports);
const { capabilityBadges, supportsEffortControl, switchWarningText } = mod.exports;

test("unconfigured capabilities render as unknown, not guessed", () => {
  const badges = capabilityBadges({ id: "api:x", label: "Hosted", model: "some-model", class: "api" });
  const unknown = badges.filter((b) => !b.known).map((b) => b.label);
  assert.ok(unknown.includes("ctx unknown"));
  assert.ok(unknown.includes("effort unknown"));
});

test("configured context and effort are user-declared", () => {
  const badges = capabilityBadges({
    id: "local:ollama", label: "Ollama", model: "qwen3:32b", class: "local",
    num_ctx: 32_768, thinking: "high",
  });
  const ctx = badges.find((b) => b.label === "ctx 33k");
  assert.ok(ctx, `expected a ctx badge, got ${JSON.stringify(badges)}`);
  assert.equal(ctx.provenance, "user-declared");
  const effort = badges.find((b) => b.label === "effort high");
  assert.equal(effort.provenance, "user-declared");
});

test("reasoning-capable api model gets the effort control; web never does", () => {
  assert.equal(supportsEffortControl({ id: "api:x", label: "H", model: "deepseek-r1:32b", class: "api" }), true);
  assert.equal(supportsEffortControl({ id: "api:x", label: "H", model: "gpt-4o-mini", class: "api" }), false);
  assert.equal(supportsEffortControl({ id: "web:w", label: "ChatGPT (browser)", model: "Browser chat", class: "web" }), false);
  assert.equal(supportsEffortControl({ id: "manual", label: "Manual", class: "manual" }), false);
});

test("inferred tags carry the inferred provenance", () => {
  const badges = capabilityBadges({ id: "api:x", label: "H", model: "deepseek-r1", class: "api" });
  const reasoning = badges.find((b) => b.label === "reasoning");
  assert.ok(reasoning);
  assert.equal(reasoning.provenance, "inferred");
});

test("browser session badge is UI-observed", () => {
  const badges = capabilityBadges({ id: "web:w", label: "ChatGPT (browser)", model: "Browser chat", class: "web" });
  const session = badges.find((b) => b.label === "browser session");
  assert.equal(session.provenance, "UI-observed");
});

test("switch warning names the destination and the no-fallback rule", () => {
  const text = switchWarningText(
    { id: "api:a", label: "API provider", model: "deepseek-r1", class: "api" },
    { id: "web:w", label: "ChatGPT (browser)", model: "Browser chat", class: "web" },
  );
  assert.match(text, /ChatGPT \(browser\)/);
  assert.match(text, /No silent fallback/);
  assert.match(text, /logged-in browser session/);
  assert.match(text, /reasoning-effort control/i);
});

test("switch to a local runtime states local processing", () => {
  const text = switchWarningText(
    { id: "api:a", label: "API", model: "gpt-4o", class: "api" },
    { id: "ollama", label: "Ollama", model: "qwen3:32b", class: "local" },
  );
  assert.match(text, /local runtime on this machine/);
});
