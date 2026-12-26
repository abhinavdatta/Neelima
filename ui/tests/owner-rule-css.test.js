// Owner rule (re-asserted with v2.9.0): no left-side-only line marks on
// buttons, boxes, pills or cards anywhere in the app — the accent colour
// belongs to the ENTIRE border. v2.8.2 converted the first batch (status
// rows, verdict cards, approval cards, status pills, Study notices, selected
// file rows, activity-rail buttons) and deliberately kept a few rails; the
// owner re-pinned the rule, so the remaining bright marks are converted too.
// This test freezes the conversions so nothing regresses to a one-edge mark.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const read = (rel) => readFileSync(join(uiDir, rel), "utf8");

test("chat tool cards outline their state colour on the whole card", () => {
  const css = read("src/chat-remake.css");
  const block = css.slice(css.indexOf(".activity-body .tool-card {"), css.indexOf(".tool-head"));
  assert.ok(block, "tool-card block exists");
  assert.doesNotMatch(block, /border-left/);
  assert.match(block, /border:\s*1px solid var\(--v-line\);/);
  assert.match(block, /\.tool-card\.status-running\s*\{\s*border-color:\s*var\(--v-accent\);\s*\}/);
  assert.match(block, /\.tool-card\.status-error/);
  assert.match(css, /\.tool-card\.status-error[\s\S]*?\{\s*border-color:\s*var\(--v-danger\);\s*\}/);
});

test("per-chat checkpoint rows use full borders, linked rows outline the accent", () => {
  const css = read("src/chat-remake.css");
  const block = css.slice(css.indexOf("#app .chat-cp-row {"), css.indexOf(".chat-cp-row .chat-cp-main"));
  assert.doesNotMatch(block, /border-left/);
  assert.match(block, /border:\s*1px solid var\(--v-line\);/);
  assert.match(css, /\.chat-cp-row\.linked\s*\{\s*border-color:\s*var\(--v-accent\);/);
  // The legacy layer must not reintroduce a left edge either.
  const legacy = read("src/styles.css");
  assert.doesNotMatch(legacy, /\.chat-cp-row\.linked\s*\{\s*border-left/);
});

test("markdown and rich quote blocks carry a full border instead of a left bar", () => {
  assert.doesNotMatch(read("src/styles.css"), /\.md-blockquote\s*\{[^}]*border-left/);
  assert.match(read("src/styles.css"), /\.md-blockquote\s*\{[^}]*border:\s*1px solid #cfdcd7/);
  assert.doesNotMatch(read("src/verde.css"), /#app \.md-blockquote\s*\{[^}]*border-left/);
  assert.match(read("src/verde.css"), /#app \.md-blockquote\s*\{[^}]*border:\s*1px solid var\(--v-mint-line\)/);
  assert.doesNotMatch(read("src/rich/rich.css"), /\.rich-quote\s*\{[^}]*border-left/);
  assert.match(read("src/rich/rich.css"), /\.rich-quote\s*\{[^}]*border:\s*1px solid/);
  assert.doesNotMatch(read("src/study/study.css"), /\.study-docx-page blockquote\s*\{[^}]*border-left/);
  assert.match(read("src/study/study.css"), /\.study-docx-page blockquote\s*\{[^}]*border:\s*1px solid var\(--v-accent\)/);
  const legal = read("src/verde.css").slice(read("src/verde.css").indexOf(".legal-document-body .md-blockquote {"));
  assert.doesNotMatch(legal.slice(0, legal.indexOf("}")), /border-left/);
  assert.match(legal.slice(0, legal.indexOf("}")), /border:\s*1px solid var\(--v-warn\);/);
});

test("the checkpoints history modal styles match the body portal (BUG-0040 follow-up)", () => {
  const css = read("src/chat-remake.css");
  // The modal is portaled to document.body — OUTSIDE #app — so every
  // .chat-cp-history-* selector must be body-scoped, not #app-scoped.
  // (The regex only matches real rules, never the explanatory comment.)
  assert.doesNotMatch(css, /#app \.chat-cp-history-[a-z-]+\s*\{/);
  assert.match(css, /^\.chat-cp-history-backdrop \{ z-index: 120; \}$/m);
  assert.match(css, /^\.chat-cp-history-modal \{/m);
});
