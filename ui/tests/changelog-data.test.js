// CHANGELOG data integrity: the generated representation
// (ui/src/changelog/releases.generated.ts) must carry EVERY entry from
// CHANGELOG.md verbatim, in the file's original order, with correct
// released/planned/development classification. CHANGELOG.md stays the
// authoritative record; this test is the guarantee that the presentation
// layer cannot drop, merge, rename or summarize history.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outfile = join(repoDir, ".tmp", "changelog-data.cjs");

const bundle = await esbuild.build({
  stdin: {
    contents: `
export {
  CHANGELOG_PREAMBLE,
  CHANGELOG_RELEASES,
  CHANGELOG_SECTION_NOTES,
  type ChangelogRelease,
} from "./src/changelog/releases.generated.ts";
`,
    loader: "ts",
    resolveDir: uiDir,
  },
  absWorkingDir: uiDir,
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
void bundle;
const { CHANGELOG_RELEASES, CHANGELOG_PREAMBLE, CHANGELOG_SECTION_NOTES } = createRequire(import.meta.url)(outfile);

// Independent re-parse of CHANGELOG.md (does not share the generator's code).
const changelogText = readFileSync(join(repoDir, "CHANGELOG.md"), "utf8");
const fileLines = changelogText.split(/\r?\n/);
const fileEntries = [];
for (const line of fileLines) {
  if (line.startsWith("## ")) fileEntries.push({ heading: line.replace(/^##\s+/, "").trim(), lines: [] });
  else if (fileEntries.length && !(line.trim() === "---" || /^\*\*Release policy:/.test(line.trim()))) {
    fileEntries[fileEntries.length - 1].lines.push(line);
  }
}
while (fileEntries.length && fileEntries[fileEntries.length - 1].lines.every((l) => !l.trim())) fileEntries.pop();

test("every `## ` entry in CHANGELOG.md exists in the generated data, in the original order", () => {
  assert.equal(CHANGELOG_RELEASES.length, fileEntries.length,
    `entry count drift: file has ${fileEntries.length}, generated has ${CHANGELOG_RELEASES.length}`);
  for (let index = 0; index < fileEntries.length; index += 1) {
    assert.equal(CHANGELOG_RELEASES[index].heading, fileEntries[index].heading,
      `order/content drift at entry ${index}: "${fileEntries[index].heading}"`);
  }
});

test("entry bodies are verbatim — no summarizing, truncation or reformatting", () => {
  for (let index = 0; index < fileEntries.length; index += 1) {
    // Mirror the generator's exact body rules: skip `---` separators and
    // section-level policy notes, then trim leading/trailing blank lines.
    // Interior blank lines are kept as-is (byte fidelity).
    const fromFile = [...fileEntries[index].lines];
    while (fromFile.length && fromFile[0].trim() === "") fromFile.shift();
    while (fromFile.length && fromFile[fromFile.length - 1].trim() === "") fromFile.pop();
    const generated = CHANGELOG_RELEASES[index].lines;
    assert.deepEqual(generated, fromFile,
      `body of "${CHANGELOG_RELEASES[index].heading}" does not match the file byte-for-byte`);
  }
});

test("historical releases are classified as released, newest first", () => {
  const released = CHANGELOG_RELEASES.filter((entry) => entry.kind === "released");
  // 18 released entries after the 2.x consolidation, plus the six restored
  // v1.1.0–v1.6.0 entries, v2.5.0 (chat remake core), v2.6.0 (live coding
  // from the chatbox), v2.6.1 (fresh-checkout repair), v2.6.2 (study tab
  // groups, Optimizations remake), v2.6.3 (sliding selection box),
  // v2.7.0 (settings-wide card layout, test phases), v2.8.0 (bundled
  // sound effects, SVG-only interface, update check in About), v2.8.1
  // (settings save fixed, timer alarm whitelist), v2.8.2 (accent on
  // the whole border, snapshots modal closes again) and v2.9.0
  // (deletion history and export fixed, structured tab previews,
  // Localization Phase 1) = 34, v2.10.0 translation engine + override = 35,
  // v2.11.0–v2.11.2 (pack installer + window drag + build/config fixes) = 38,
  // v2.11.3 Languages sub-section redesign = 39, v3.0.0 (BUG-0050 ACL
  // grant repair, AIQ presentation layer, manifests 3.0.0) = 40, v3.2.0
  // (AIQ-1 core reliability tracks A–E, BUG-0051…0059) = 41, v3.4.0
  // (AIQ-2 delivery repair, BUG-0060, BUG-0016 resolved) = 42, v3.6.0
  // (AIQ-3 capability registry + context manager) = 43, v3.8.0
  // (AIQ-4 consent enforcement) = 44, v4.0.0 (AIQ-5 usage/cost backend,
  // major rollover per the phase mapping) = 45, v4.2.0 (AIQ-6 in-chat
  // verification engine) = 46, v4.4.0 (AIQ-7 controlled repair) = 47,
  // v4.8.0 (applied remake mockups) = 49.
  assert.equal(released.length, 49);
  assert.equal(released[0].version, "v4.8.0");
  assert.equal(released[1].version, "v4.6.0");
  assert.equal(released[2].version, "v4.4.0");
  assert.equal(released[3].version, "v4.2.0");
  assert.equal(released[4].version, "v4.0.0");
  assert.equal(released[5].version, "v3.8.0");
  assert.equal(released[6].version, "v3.6.0");
  assert.equal(released[7].version, "v3.4.0");
  assert.equal(released[8].version, "v3.2.0");
  assert.equal(released[9].version, "v3.0.0");
  assert.equal(released[10].version, "v2.11.3");
  assert.equal(released[11].version, "v2.11.2");
  assert.equal(released[12].version, "v2.11.1");
  assert.equal(released[13].version, "v2.11.0");
  assert.equal(released[14].version, "v2.10.0");
  assert.equal(released[15].version, "v2.9.0");
  assert.equal(released[16].version, "v2.8.2");

  assert.equal(released[released.length - 1].version, "v0.2.53");
  for (const entry of released) {
    assert.match(entry.heading, /^v\d/);
    assert.doesNotMatch(entry.heading, /^(Upcoming|In development)/);
  }
});

test("no planned releases remain after the 2.x consolidation", () => {
  const planned = CHANGELOG_RELEASES.filter((entry) => entry.kind === "planned");
  assert.equal(planned.length, 0,
    "the planned v1.1.0–v1.6.0 sections were consolidated into released v2.0.0–v2.4.0 and " +
    "then restored as released entries with implementation markers; nothing may present itself as planned anymore");
});

test("the 1.1.0-dev snapshot is consolidated and the manifest move is recorded", () => {
  const dev = CHANGELOG_RELEASES.filter((entry) => entry.kind === "development");
  assert.equal(dev.length, 0,
    "no development-kind entries remain; the v1.1.0-dev snapshot became v2.0.0–v2.4.0");
  const v240 = CHANGELOG_RELEASES.find((entry) => entry.version === "v2.4.0");
  assert.ok(v240, "the v2.4.0 release entry exists");
  assert.match(v240.lines.join("\n"), /1\.0\.0 -> 2\.4\.0/,
    "the manifest version move is recorded inside the release entry");
});

test("the owner-directed restoration restores v1.1.0–v1.6.0 with implementation markers", () => {
  const restored = ["v1.6.0", "v1.5.0", "v1.4.0", "v1.3.0", "v1.2.0", "v1.1.0"];
  for (const version of restored) {
    const entry = CHANGELOG_RELEASES.find((e) => e.version === version);
    assert.ok(entry, `${version} exists as an explicit entry`);
    assert.equal(entry.kind, "released", `${version} is recorded as released, not planned`);
    const body = entry.lines.join("\n");
    assert.match(body, /one of the planned v1\.1\.0–v1\.6\.0|Same provenance as v1\.6\.0/i,
      `${version} carries the restoration provenance note`);
    assert.match(body, /\*\*Implemented\*\*/,
      `${version} marks implemented scope`);
    // The chronological position: every restored entry sits after v2.0.0 and
    // before v1.0.0 in the file order.
    const index = CHANGELOG_RELEASES.indexOf(entry);
    const v200 = CHANGELOG_RELEASES.findIndex((e) => e.version === "v2.0.0");
    const v100 = CHANGELOG_RELEASES.findIndex((e) => e.version === "v1.0.0");
    assert.ok(index > v200 && index < v100, `${version} sits between v2.0.0 and v1.0.0`);
  }
  // Honest markers: the v1.2.0 entry declares its known not-implemented gaps,
  // and v1.4.0 its partial one — restoration must not launder the record.
  const v120 = CHANGELOG_RELEASES.find((e) => e.version === "v1.2.0").lines.join("\n");
  assert.match(v120, /\*\*Not implemented\*\*/, "v1.2.0 keeps its honest not-implemented markers");
  const v140 = CHANGELOG_RELEASES.find((e) => e.version === "v1.4.0").lines.join("\n");
  assert.match(v140, /\*\*Partially implemented\*\*/, "v1.4.0 keeps its honest partial marker");
});

test("v2.5.0 records the chat remake core, per-surface checkpoints and the manifest move", () => {
  const v250 = CHANGELOG_RELEASES.find((entry) => entry.version === "v2.5.0");
  assert.ok(v250, "the v2.5.0 release entry exists");
  const body = v250.lines.join("\n");
  assert.match(body, /agent-activity\s+timeline/, "the chat remake core is recorded");
  assert.match(body, /Checkpoints moved into the chats/, "per-surface checkpoints are recorded");
  assert.match(body, /Settings › Optimizations/, "the Optimizations tab is recorded");
  assert.match(body, /2\.4\.0 -> 2\.5\.0/, "the manifest version move is recorded");
});

test("entries carry no publish timestamps", () => {
  // The dateless restyle removed the **Updated:** meta lines on purpose;
  // the version numbers carry the order, so no entry may carry a timestamp.
  for (const entry of CHANGELOG_RELEASES) {
    assert.equal(entry.dateText, "", `${entry.version} has no timestamp`);
    assert.doesNotMatch(entry.lines.join("\n"), /\*\*(?:Updated|Snapshot):\*\*/,
      `${entry.version} keeps no Updated/Snapshot meta line`);
  }
  const v100 = CHANGELOG_RELEASES.find((entry) => entry.version === "v1.0.0");
  assert.ok(v100);
  assert.match(v100.lines.join("\n"), /Version 1\.0\.0 in the Cargo, Tauri and UI manifests\./);
});

test("the changelog preamble and release policy are preserved", () => {
  assert.match(CHANGELOG_PREAMBLE.join("\n"), /written without dates on purpose/);
  const policy = CHANGELOG_SECTION_NOTES.join("\n");
  assert.match(policy, /implementation, verification and release process are complete/);
});

test("the generated file is fresh (changelog:check is a no-op)", () => {
  const generated = readFileSync(join(uiDir, "src", "changelog", "releases.generated.ts"), "utf8");
  // Cheap freshness probe: the file must contain the LAST entry heading and
  // the FIRST one, meaning it was generated from the current file.
  for (const entry of [fileEntries[0], fileEntries[fileEntries.length - 1]]) {
    assert.ok(generated.includes(JSON.stringify(entry.heading).slice(1, -1)),
      `generated file is missing "${entry.heading}" — run "npm run changelog:generate"`);
  }
});
