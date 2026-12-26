// Release History view (Settings → About → Changelog) rendered in jsdom.
// Verifies the presentation rules: full history listed, search,
// expand/collapse, and the official version staying 2.4.0 (the planned
// v1.1.0–v1.6.0 sections and the v1.1.0-dev snapshot were consolidated into
// released v2.0.0–v2.4.0, so no planned/development entries remain).
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const outdir = join(uiDir, "..", ".tmp", "release-history");
const outfile = join(outdir, "bundle.cjs");

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { ReleaseHistory } from "./src/components/ReleaseHistory.tsx";
export { CHANGELOG_RELEASES } from "./src/changelog/releases.generated.ts";
export { h, render } from "preact";
`;

let bundleMod = null;
async function loadView() {
  if (bundleMod) return bundleMod;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: { contents: entry, loader: "js", resolveDir: uiDir },
    absWorkingDir: uiDir,
    tsconfig: join(uiDir, "tsconfig.json"),
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const key of ["document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement"]) {
    try {
      previous[key] = globalThis[key];
      globalThis[key] = dom.window[key];
    } catch {
      previous[key] = undefined;
    }
  }
  globalThis.window = dom.window;
  try {
    const root = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(root);
    await run({ dom, root, doc: () => dom.window.document, view: bundleMod });
  } finally {
    try { bundleMod.render(null, root); } catch { /* detached */ }
    dom.window.document.body.innerHTML = "";
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

test("the release history view lists every entry with correct badges", async () => {
  const view = await loadView();
  await withDom(async ({ root, doc, view: v }) => {
    v.render(v.h(v.ReleaseHistory, { appVersion: "2.5.0" }), root);
    await new Promise((resolve) => setTimeout(resolve, 20));

    const entries = doc().querySelectorAll(".release-entry");
    assert.equal(entries.length, v.CHANGELOG_RELEASES.length, "every changelog entry renders");
    assert.match(doc().querySelector(".release-controls")?.textContent ?? "", /official version 2\.5\.0/,
      "the official released version is stated, never the dev label");

    const text = doc().querySelector(".about-changelog").textContent;
    // Historical releases all present (oldest included).
    assert.match(text, /v1\.0\.0/);
    assert.match(text, /v0\.8\.0/);
    assert.match(text, /v0\.6\.21/);
    assert.match(text, /v0\.3\.10/);
    assert.match(text, /v0\.2\.53/);
    // No planned or development entries remain after the 2.x consolidation.
    assert.doesNotMatch(text, /Planned — not yet released/);
    assert.doesNotMatch(text, /Development snapshot — unreleased/);
    // Current build badge on the newest released entry (v2.5.0).
    const current = [...doc().querySelectorAll(".release-entry")].find((el) =>
      el.querySelector(".release-row")?.textContent.includes("v2.5.0 ·"));
    assert.ok(current, "the v2.5.0 entry is the current build");
    assert.match(current.className, /tone-current/);
    assert.match(current.textContent, /Current build/);
  });
});

test("search filters releases and reports an empty state without losing history", async () => {
  const view = await loadView();
  await withDom(async ({ dom, root, doc, view: v }) => {
    v.render(v.h(v.ReleaseHistory, { appVersion: "2.5.0" }), root);
    await new Promise((resolve) => setTimeout(resolve, 20));

    const search = doc().querySelector("input[aria-label='Search release history']");
    const type = (value) => {
      search.value = value;
      search.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    };

    // Text search hits the entries whose notes contain it.
    type("clipboard");
    await new Promise((resolve) => setTimeout(resolve, 20));
    const matches = doc().querySelectorAll(".release-entry");
    const expected = v.CHANGELOG_RELEASES.filter((entry) =>
      [entry.heading, entry.title, entry.dateText, ...entry.lines].some((line) => line.toLowerCase().includes("clipboard")),
    ).length;
    assert.equal(matches.length, expected, "search matches exactly the entries containing the text");
    assert.match(doc().querySelector(".release-count").textContent, /releases match/);

    type("zzzz-not-a-release");
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(doc().querySelector(".release-empty"), "empty state explains itself");
    assert.match(doc().querySelector(".release-empty").textContent, /full history stays intact/);

    type("");
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(doc().querySelectorAll(".release-entry").length, v.CHANGELOG_RELEASES.length,
      "clearing the search restores the full list");
  });
});

test("entries expand and collapse individually", async () => {
  const view = await loadView();
  await withDom(async ({ root, doc, view: v }) => {
    v.render(v.h(v.ReleaseHistory, { appVersion: "2.5.0" }), root);
    await new Promise((resolve) => setTimeout(resolve, 20));

    const entryFor = (version) =>
      [...doc().querySelectorAll(".release-entry")].find((el) =>
        // Scope to the version row, not the whole entry body: release notes
        // legitimately mention other version numbers ("recorded with v2.5.0"),
        // and a body-text match would return the wrong (newer) entry.
        el.querySelector(".release-row")?.textContent.includes(version));
    const v085 = entryFor("v0.8.5");
    assert.ok(v085, "the v0.8.5 entry exists");
    // Collapsed by default (only the current build entry is open).
    assert.equal(v085.open, false, "historical entries start collapsed");
    assert.equal(v085.hasAttribute("open"), false, "no open attribute while collapsed");
    v085.querySelector("summary").click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(v085.open, true, "clicking the summary expands the entry");
    assert.match(v085.querySelector(".release-body")?.textContent ?? "", /rich-message foundation/);
    v085.querySelector("summary").click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(v085.open, false, "clicking again collapses the entry");
    // Other entries unaffected.
    assert.equal(entryFor("v2.5.0").open, true, "the current build stays open");
  });
});

test("no planned entries remain after the 2.x consolidation", async () => {
  const view = await loadView();
  await withDom(async ({ root, doc, view: v }) => {
    v.render(v.h(v.ReleaseHistory, { appVersion: "2.5.0" }), root);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const planned = [...doc().querySelectorAll(".release-entry")].filter((el) => el.className.includes("tone-planned"));
    assert.equal(planned.length, 0,
      "the planned v1.1.0–v1.6.0 sections were consolidated into released v2.0.0–v2.4.0");
  });
});
