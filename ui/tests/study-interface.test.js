// Study Mode interface choice (v4.8.0): the setting plumbing and the merged
// Info tab contract. Rust validation mirrors these choices in settings.rs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");

test("the appearance settings carry an optional study_interface choice", () => {
  const appearance = read("../src/appearance.ts");
  assert.match(appearance, /export function withStudyInterface/);
  assert.match(appearance, /study_interface: studyInterface/);
  const types = read("../src/types.ts");
  assert.match(types, /export type StudyInterface = "classic" \| "new";/);
  assert.match(types, /study_interface\?: StudyInterface;/);
});

test("Settings offers Classic vs New with the documented apply behaviour", () => {
  const modal = read("../src/components/SettingsModal.tsx");
  assert.match(modal, /Study Mode interface/);
  assert.match(modal, /Applies the next time Study Mode opens/);
  assert.match(modal, /withStudyInterface\(draft, option\.id\)/);
  assert.match(modal, /aria-pressed=\{\(appearance\.study_interface \?\? "classic"\) === option\.id\}/);
});

test("StudyAside merges Details, Related and Annotations into Info for the new interface", () => {
  const aside = read("../src/study/StudyAside.tsx");
  assert.match(aside, /newInterface = false,/);
  assert.match(aside, /TABS_NEW/);
  assert.match(aside, /const activeTab = merged \? "info" : tab;/);
  assert.match(aside, /study-aside-info/);
  assert.match(aside, /Cards and materials/);
  // Classic keeps all five tabs reachable.
  assert.match(aside, /\{ id: "annotations", label: "Annotations" \}/);
});

test("StudyMode projects the interface choice onto the surface and panel", () => {
  const mode = read("../src/components/StudyMode.tsx");
  assert.match(mode, /data-study-interface=/);
  assert.match(mode, /newInterface=\{store\.settings\?\.appearance\?\.study_interface === "new"\}/);
  const rust = read("../../src-tauri/src/settings.rs");
  assert.match(rust, /pub study_interface: Option<String>/);
  assert.match(rust, /appearance\.study_interface must be/);
});
