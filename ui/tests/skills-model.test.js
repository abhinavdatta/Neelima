// Phase 3S-1: skill provenance decides update availability.
// Pure module only: the backend owns `origin`/`can_update`; this locks the UI
// contract so a local or unknown skill can never offer an upstream update.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { transformSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));

function load(relative) {
  const source = readFileSync(join(here, "..", "src", relative), "utf8");
  const { code } = transformSync(source, { loader: "ts", format: "cjs" });
  const mod = { exports: {} };
  new Function("module", "exports", code)(mod, mod.exports);
  return mod.exports;
}

const {
  skillOrigin,
  skillOriginLabel,
  skillLocationLabel,
  skillCanCheckUpdate,
  skillSourceLine,
  localSkillProblem,
  localSkillFileAllowed,
  composeSkillMarkdown,
  skillMarkdownName,
  LOCAL_SKILL_LIMITS,
} = load("skills.ts");

const base = {
  id: "sample",
  name: "Sample",
  description: "d",
  source_repo: "acme/demo",
  branch: "main",
  source_path: "skills/sample",
  license: "MIT",
  enabled: true,
  location: "app",
  modified_files: [],
};

test("a GitHub skill keeps its upstream source line and can be updated", () => {
  const skill = { ...base, origin: "github", can_update: true };
  assert.equal(skillOrigin(skill), "github");
  assert.equal(skillCanCheckUpdate(skill), true);
  assert.equal(skillOriginLabel("github"), "GitHub");
  assert.equal(skillSourceLine(skill), "acme/demo · main · app library · license: MIT");
});

test("a local skill is local bookkeeping, never an upstream", () => {
  const skill = { ...base, source_repo: "", branch: "", origin: "local", can_update: false };
  assert.equal(skillOrigin(skill), "local");
  assert.equal(skillCanCheckUpdate(skill), false);
  assert.equal(skillOriginLabel("local"), "Local");
  assert.equal(skillSourceLine(skill), "Local skill · app library · license: MIT");
  assert.equal(skillLocationLabel("workspace"), "workspace");
});

test("a backend row that contradicts its own origin still cannot check updates", () => {
  const skill = { ...base, origin: "local", can_update: true };
  assert.equal(skillCanCheckUpdate(skill), false, "origin and can_update must agree");
  const unknown = { ...base, origin: "unknown", can_update: true };
  assert.equal(skillCanCheckUpdate(unknown), false);
});

test("missing provenance from an older backend is unknown, not GitHub and not local", () => {
  const skill = { ...base };
  assert.equal(skillOrigin(skill), "unknown");
  assert.equal(skillCanCheckUpdate(skill), false);
  assert.equal(skillOriginLabel("unknown"), "Unknown source");
  assert.match(skillSourceLine(skill), /^Source unknown \(recorded source: acme\/demo\)/);
  assert.equal(skillSourceLine({ ...base, source_repo: "" }).startsWith("Source unknown ·"), true);
});

const markdown = (name = "Sample", body = "Body") => `---\nname: ${name}\ndescription: d\n---\n\n${body}`;

test("the local bundle validator mirrors the Rust limits and path rules", () => {
  assert.equal(localSkillProblem({ "SKILL.md": markdown() }), null);
  assert.equal(localSkillProblem({ "x.md": "no skill" }), "A local skill needs a SKILL.md file.");
  assert.equal(
    localSkillProblem({ "SKILL.md": "---\ndescription: d\n---\nbody" }),
    "SKILL.md needs a non-empty `name:` entry in its frontmatter.",
  );
  assert.match(localSkillProblem({ "SKILL.md": markdown(), "CON.txt": "x" }), /reserved on Windows/);
  assert.match(localSkillProblem({ "SKILL.md": markdown(), "a:b.md": "x" }), /without ':'/);
  assert.match(localSkillProblem({ "SKILL.md": markdown(), "notes.md.extra": "x" }), /only Markdown/);
  assert.match(localSkillProblem({ "SKILL.md": markdown(), "run.sh": "x" }), /only Markdown/);
  assert.match(
    localSkillProblem({ "SKILL.md": markdown(), "notes.md": "a", "Notes.md": "b" }),
    /unique regardless of letter case/,
  );
  assert.match(
    localSkillProblem({ "SKILL.md": markdown(), ".neelima-skill.json": "{}" }),
    /reserved for Neelima/,
  );
  const huge = "x".repeat(LOCAL_SKILL_LIMITS.skillMd + 1);
  assert.match(localSkillProblem({ "SKILL.md": markdown("Sample", huge) }), /48 KiB/);
  const many = { "SKILL.md": markdown() };
  for (let i = 0; i < LOCAL_SKILL_LIMITS.files; i += 1) many[`file-${i}.txt`] = "x";
  assert.match(localSkillProblem(many), /at most 50 files/);
});

test("the create form composes frontmatter the validator accepts", () => {
  assert.equal(localSkillFileAllowed("references/notes.md"), true);
  assert.equal(localSkillFileAllowed("data.CSV"), true);
  assert.equal(localSkillFileAllowed("run.sh"), false);
  const composed = composeSkillMarkdown("  Release review ", "Checks a diff", "\n\nSteps here");
  assert.match(composed, /^---\nname: Release review\ndescription: Checks a diff\n---\n\nSteps here$/);
  assert.equal(skillMarkdownName(composed), "Release review");
  assert.equal(localSkillProblem({ "SKILL.md": composed }), null);
});
