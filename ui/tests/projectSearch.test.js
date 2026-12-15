// Project search: the walk is bounded, skips generated trees, and reports what
// it actually read. These tests pin the parts a UI promise depends on.
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SEARCH_LIMITS,
  contentMatches,
  filenameMatches,
  isSearchableFile,
  searchWorkspace,
  shouldSkipDirectory,
} from "../src/projectSearch.ts";

function treeFs(files) {
  // files: { "src": ["a.ts", ...], ... } with "" as the root.
  const listings = files;
  return {
    async list(dir) {
      const entries = (listings[dir] ?? []).map((name) =>
        name.endsWith("/")
          ? { name: name.slice(0, -1), dir: true, path: dir ? `${dir}/${name.slice(0, -1)}` : name.slice(0, -1) }
          : { name, dir: false, path: dir ? `${dir}/${name}` : name });
      return { path: dir, entries };
    },
    async read(path) {
      const text = files[`#${path}`];
      if (text === undefined) throw new Error("not a text file");
      return text;
    },
  };
}

test("generated and hidden directories are skipped by name", () => {
  for (const name of ["node_modules", "target", ".git", ".next", "vendor", "dist"]) {
    assert.equal(shouldSkipDirectory(name), true, name);
    assert.equal(shouldSkipDirectory(`src/${name}`), true, `${name} at depth`);
  }
  assert.equal(shouldSkipDirectory("src"), false);
  assert.equal(shouldSkipDirectory("ui/src/components"), false);
});

test("only text kinds are read; binary assets never reach the walker", () => {
  assert.equal(isSearchableFile("src/main.ts"), true);
  assert.equal(isSearchableFile("README.md"), true);
  assert.equal(isSearchableFile("data/file.json"), true);
  assert.equal(isSearchableFile("img/logo.png"), false);
  assert.equal(isSearchableFile("app.exe"), false);
  assert.equal(isSearchableFile("no-extension"), false);
});

test("content matches are per-line, case-insensitive and bounded", () => {
  const limits = { ...DEFAULT_SEARCH_LIMITS, maxPerFile: 2, maxLineLength: 30 };
  const hits = contentMatches("Needle here\nnothing\nNEEDLE again\nneedle third", "needle", limits);
  assert.deepEqual(hits.map((hit) => hit.line), [1, 3], "at most maxPerFile lines");
  assert.equal(hits[0].text, "Needle here");
});

test("file-name matching covers the basename and the relative path", () => {
  assert.equal(filenameMatches("src/components/Sidebar.tsx", "sidebar"), true);
  assert.equal(filenameMatches("src/components/Sidebar.tsx", "components/side"), true);
  assert.equal(filenameMatches("src/components/Sidebar.tsx", "nothing"), false);
  assert.equal(filenameMatches("src/components/Sidebar.tsx", "   "), false);
});

test("a search finds names and contents and skips generated folders", async () => {
  const io = treeFs({
    "": ["src/", "node_modules/", "README.md"],
    src: ["main.ts", "util.ts"],
    node_modules: ["dep.js"],
    "#src/main.ts": "const needle = 1;\n",
    "#src/util.ts": "export const value = 2;\n",
    "#node_modules/dep.js": "needle in a dependency\n",
    "#README.md": "This README mentions the needle once.\n",
  });
  const result = await searchWorkspace(io, "needle");
  assert.deepEqual(result.filenameHits, []);
  assert.deepEqual(
    result.contentHits.map((hit) => `${hit.path}:${hit.line}`),
    // Breadth-first: root files are read before deeper ones.
    ["README.md:1", "src/main.ts:1"],
    "contents of project text files only, never node_modules",
  );
  assert.equal(result.capped.length, 0);
  assert.equal(result.aborted, false);
});

test("a name match is returned without reading a non-text file", async () => {
  const io = treeFs({
    "": ["config.bin"],
    "#config.bin": "\u0000\u0001",
  });
  const result = await searchWorkspace(io, "config");
  assert.deepEqual(result.filenameHits, ["config.bin"]);
  assert.equal(result.filesScanned, 0, "a binary file is named but never read");
});

test("limits are reported instead of silently truncating the tree", async () => {
  const io = treeFs({
    "": ["a.ts", "b.ts", "c.ts"],
    "#a.ts": "match\n",
    "#b.ts": "match\n",
    "#c.ts": "match\n",
  });
  const result = await searchWorkspace(io, "match", { limits: { maxFiles: 1 } });
  assert.equal(result.filesScanned, 1);
  assert.ok(result.capped.some((note) => /first 1 text file/.test(note)), "the cap is stated");
  assert.equal(
    result.capped.filter((note) => /first 1 text file/.test(note)).length,
    1,
    "the cap is stated once, not once per skipped file",
  );
});

test("an aborted search stops walking and says so", async () => {
  const io = treeFs({
    "": ["src/"],
    src: ["a.ts", "b.ts"],
    "#src/a.ts": "needle\n",
    "#src/b.ts": "needle\n",
  });
  const signal = { aborted: false };
  const run = searchWorkspace(io, "needle", { signal });
  signal.aborted = true;
  const result = await run;
  assert.equal(result.aborted, true);
});

test("an empty query never touches the filesystem", async () => {
  let listed = 0;
  const io = {
    async list() { listed += 1; return { path: "", entries: [] }; },
    async read() { throw new Error("unexpected read"); },
  };
  const result = await searchWorkspace(io, "   ");
  assert.equal(listed, 0);
  assert.deepEqual(result.contentHits, []);
});
