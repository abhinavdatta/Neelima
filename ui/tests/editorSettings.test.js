// Editor Settings are a separate scope from Application Settings. These tests
// pin the normalization (a hand-edited or partial payload must not break the
// editor) and the defaults the rail relies on.
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_EDITOR_SETTINGS,
  EDITOR_FONT_SIZES,
  editorSettingsEqual,
  normalizeEditorSettings,
} from "../src/editorSettings.ts";

test("a missing editor block falls back to the documented defaults", () => {
  assert.deepEqual(normalizeEditorSettings(undefined), DEFAULT_EDITOR_SETTINGS);
  assert.deepEqual(normalizeEditorSettings(null), DEFAULT_EDITOR_SETTINGS);
  assert.deepEqual(normalizeEditorSettings({}), DEFAULT_EDITOR_SETTINGS);
});

test("the font size is clamped to a readable range", () => {
  assert.equal(normalizeEditorSettings({ font_size: 3 }).font_size, 10);
  assert.equal(normalizeEditorSettings({ font_size: 400 }).font_size, 22);
  assert.equal(normalizeEditorSettings({ font_size: 14.4 }).font_size, 14);
  assert.equal(normalizeEditorSettings({ font_size: Number.NaN }).font_size, DEFAULT_EDITOR_SETTINGS.font_size);
  for (const size of EDITOR_FONT_SIZES) {
    assert.equal(normalizeEditorSettings({ font_size: size }).font_size, size);
  }
});

test("booleans default to the safe, expected state", () => {
  assert.equal(normalizeEditorSettings({}).line_numbers, true);
  assert.equal(normalizeEditorSettings({}).explorer_open, true);
  assert.equal(normalizeEditorSettings({}).word_wrap, false);
  assert.equal(normalizeEditorSettings({ line_numbers: false }).line_numbers, false);
  assert.equal(normalizeEditorSettings({ explorer_open: false }).explorer_open, false);
  assert.equal(normalizeEditorSettings({ word_wrap: true }).word_wrap, true);
});

test("dirty detection compares every editor preference", () => {
  const base = { ...DEFAULT_EDITOR_SETTINGS };
  assert.equal(editorSettingsEqual(base, { ...base }), true);
  assert.equal(editorSettingsEqual(base, { ...base, font_size: 15 }), false);
  assert.equal(editorSettingsEqual(base, { ...base, word_wrap: true }), false);
  assert.equal(editorSettingsEqual(base, { ...base, line_numbers: false }), false);
  assert.equal(editorSettingsEqual(base, { ...base, explorer_open: false }), false);
});
