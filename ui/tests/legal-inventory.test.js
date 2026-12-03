// Legal & Open Source inventory: pure data and generator guarantees.
//
// The inventory is generated from the lockfiles and checked in, so these tests
// guard three things a future edit could break silently: that only distributed
// packages are listed, that a chosen licence alternative is reported rather
// than over-claimed, and that regenerating with unchanged inputs is a no-op.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");

const bundle = esbuild.buildSync({
  stdin: {
    contents: 'export * from "./src/legal/legal.ts";',
    loader: "js",
    resolveDir: uiDir,
  },
  absWorkingDir: uiDir,
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const outfile = join(mkdtempSync(join(tmpdir(), "neelima-legal-unit-")), "legal.cjs");
// Node's CJS loader needs a real file; mkdtemp keeps it outside the repository.
await import("node:fs").then(({ writeFileSync }) => writeFileSync(outfile, bundle.outputFiles[0].text));
const legal = await import(`file://${outfile.replace(/\\/g, "/")}`);

const {
  LEGAL_PAGES,
  LEGAL_INVENTORY,
  LEGAL_SUMMARY,
  LEGAL_LICENCE_TEXTS,
  documentFor,
  filterLicencePackages,
  isSelectedAlternative,
  licenceLabel,
  licenceOptions,
  licenceTextsFor,
} = legal;

test("every legal page has a bundled document except the generated inventory", () => {
  assert.deepEqual(LEGAL_PAGES.map((page) => page.id), ["terms", "privacy", "third-party", "licences"]);
  for (const page of LEGAL_PAGES.filter((entry) => entry.id !== "licences")) {
    const doc = documentFor(page.id);
    assert.ok(doc, `${page.id} document is bundled`);
    assert.ok(doc.body.length > 1500, `${page.id} has real content`);
    assert.match(doc.version, /^\d+\.\d+/);
    assert.match(doc.status, /Draft/i);
    assert.ok(doc.changes.length > 0, `${page.id} records a change history`);
    assert.doesNotMatch(doc.body, /\[insert|TODO|TBD|<your|XXX/, `${page.id} has no unfilled placeholders`);
  }
  assert.equal(documentFor("licences"), undefined, "the inventory page is generated, not a document");
});

test("inventory lists distributed packages only, in both ecosystems", () => {
  assert.equal(LEGAL_SUMMARY.cargo, 525);
  assert.equal(LEGAL_SUMMARY.npm, 72);
  assert.equal(LEGAL_INVENTORY.length, LEGAL_SUMMARY.cargo + LEGAL_SUMMARY.npm);
  assert.equal(LEGAL_SUMMARY.needsReview, 0, "every listed package resolved to a bundled licence text");
  assert.ok(LEGAL_INVENTORY.every((pkg) => pkg.name && pkg.version));
  assert.deepEqual([...new Set(LEGAL_INVENTORY.map((pkg) => pkg.ecosystem))].sort(), ["cargo", "npm"]);

  // Development-only packages must not be presented as shipped software.
  for (const name of ["esbuild", "jsdom", "typescript"]) {
    assert.equal(
      LEGAL_INVENTORY.some((pkg) => pkg.ecosystem === "npm" && pkg.name === name),
      false,
      `${name} is a development dependency and must not appear`,
    );
  }
  assert.ok(LEGAL_INVENTORY.some((pkg) => pkg.name === "preact"), "a real runtime dependency is listed");
});

test("each package maps to the texts that are actually distributed", () => {
  for (const pkg of LEGAL_INVENTORY) {
    assert.ok(pkg.selected.length > 0, `${pkg.name}@${pkg.version} has a licence`);
    for (const id of pkg.selected) {
      const text = LEGAL_LICENCE_TEXTS.find((entry) => entry.id === id);
      assert.ok(text, `${pkg.name} references bundled text ${id}`);
      assert.ok(text.text.length > 300, `${id} licence text is complete`);
    }
    assert.equal(licenceTextsFor(pkg).length, pkg.selected.length);
  }
});

test("dual-licence expressions record the alternative instead of claiming both", () => {
  const jszip = LEGAL_INVENTORY.find((pkg) => pkg.name === "jszip");
  assert.equal(jszip.licence, "(MIT OR GPL-3.0-or-later)");
  assert.deepEqual(jszip.selected, ["MIT"], "MIT is selected, not the GPL alternative");
  assert.ok(jszip.notes.some((note) => /GPL-3\.0-or-later/.test(note)), "the alternative is disclosed");
  assert.equal(isSelectedAlternative(jszip), true);

  const ident = LEGAL_INVENTORY.find((pkg) => pkg.name === "unicode-ident");
  assert.deepEqual([...ident.selected].sort(), ["MIT", "Unicode-3.0"], "AND expressions require every conjunct");
  assert.equal(ident.notes.some((note) => /Apache-2\.0/.test(note)), true, "the Apache alternative is disclosed");
});

test("an unresolved licence is labelled, not guessed", () => {
  const synthetic = {
    ecosystem: "npm",
    name: "mystery",
    version: "1.0.0",
    licence: "",
    selected: [],
    author: "",
    repository: "",
    copyright: "",
    notes: ["No licence declared in package metadata."],
  };
  assert.equal(licenceLabel(synthetic), "No licence declared");
  assert.equal(licenceLabel({ ...synthetic, licence: "BSD-4-Clause" }), "BSD-4-Clause (unresolved)");
  assert.equal(isSelectedAlternative(synthetic), false);
  assert.deepEqual(licenceTextsFor(synthetic), []);
});

test("search and licence filters are case-insensitive and composable", () => {
  const all = LEGAL_INVENTORY;
  assert.ok(filterLicencePackages(all, { query: "CSSPARSER" }).some((pkg) => pkg.name === "cssparser"));
  assert.ok(filterLicencePackages(all, { query: "  tauri  " }).some((pkg) => pkg.name === "@tauri-apps/api"));
  assert.equal(filterLicencePackages(all, { query: "zzzz-not-a-package" }).length, 0);

  const mpl = filterLicencePackages(all, { licence: "MPL-2.0" });
  assert.equal(mpl.length, 5, "the five MPL-2.0 crates");
  assert.ok(mpl.every((pkg) => pkg.selected.includes("MPL-2.0")));
  assert.deepEqual(filterLicencePackages(all, { licence: "all" }).length, all.length);
  assert.deepEqual(
    filterLicencePackages(all, { query: "jszip", licence: "MIT" }).map((pkg) => pkg.name),
    ["jszip"],
    "both filters apply together",
  );
});

test("search tolerates the separators and word order users actually type", () => {
  const all = LEGAL_INVENTORY;
  // Package names carry `_`, `-`, `.` and `/`; searching them the way they are
  // spoken (".serde json") used to return nothing at all.
  for (const query of ["serde_json", "serde-json", "serde json", "SERDE JSON", " serde   json "]) {
    assert.deepEqual(
      filterLicencePackages(all, { query }).map((pkg) => pkg.name),
      ["serde_json"],
      `"${query}" finds serde_json`,
    );
  }
  assert.ok(filterLicencePackages(all, { query: "tauri apps" }).some((pkg) => pkg.name === "@tauri-apps/api"));
  assert.ok(filterLicencePackages(all, { query: "@tauri apps/api" }).some((pkg) => pkg.name === "@tauri-apps/api"));
  assert.ok(filterLicencePackages(all, { query: "pre act" }).some((pkg) => pkg.name === "preact"));
  assert.ok(filterLicencePackages(all, { query: "unicode 3.0" }).some((pkg) => pkg.name === "unicode-ident"));

  // A licence name is searchable too, and stays scoped to packages that declare it.
  const apache = filterLicencePackages(all, { query: "Apache 2.0" });
  assert.ok(apache.length > 0, "licence-name search returns packages");
  assert.ok(apache.every((pkg) => /apache-2\.0/i.test(pkg.licence)), "only Apache-2.0 packages match");

  // Tolerating separators must not turn a nonsense query into a match.
  assert.equal(filterLicencePackages(all, { query: "zzzz not a package" }).length, 0);
});

test("licence options come from the inventory and stay sorted", () => {
  const options = licenceOptions();
  assert.ok(options.includes("MIT"));
  assert.ok(options.includes("Unicode-3.0"));
  assert.ok(options.includes("CDLA-Permissive-2.0"));
  assert.deepEqual(options, [...options].sort((a, b) => a.localeCompare(b)));
  assert.equal(new Set(options).size, options.length, "no duplicate filters");
});

test("regeneration with unchanged inputs is a no-op", () => {
  const result = spawnSync(process.execPath, [join(repoDir, "scripts", "generate-legal.mjs"), "--check"], {
    cwd: repoDir,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `generator check failed:\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /ok: .*documents\.generated\.ts/);
  assert.match(result.stdout, /ok: .*licenses\.generated\.ts/);
});

test("generated inventory is checked in, not produced at runtime", () => {
  for (const file of ["documents.generated.ts", "licenses.generated.ts"]) {
    const source = readFileSync(join(uiDir, "src", "legal", file), "utf8");
    assert.match(source, /Generated by scripts\/generate-legal\.mjs/);
    assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|\bimport\(/, "generated assets are inert data, not a fetch helper");
  }
});
