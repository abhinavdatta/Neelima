// Study Mode layout contracts and regression guards.
//
// The empty band in Study Mode came from a stale `.study-reader` prose rule
// (max-width: 76ch) that clipped the three-panel workspace wrapper. These
// checks keep the layout rules, PDF text layer and subject deletion controls
// from disappearing again, and pin the current version/manifest consistency.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const read = (path) => readFileSync(join(repoDir, path), "utf8");

test("Study reader no longer clips the workspace to the legacy 76ch prose width", () => {
  const css = read("ui/src/study/study.css");
  assert.equal(/\.study-reader\s*\{[^}]*max-width\s*:\s*76ch/s.test(css), false, "the old .study-reader max-width rule is gone");
  assert.match(css, /\.study-workspace\s*\{[\s\S]*?--study-sidebar-w:\s*clamp\(/, "left panel uses a clamped responsive width");
  assert.match(css, /\.study-workspace\s*\{[\s\S]*?--study-aside-w:\s*clamp\(/, "assistant panel uses a clamped responsive width");
  assert.match(css, /--study-sidebar-track:\s*clamp\(\s*180px,\s*var\(--study-sidebar-w\),\s*320px\s*\)/, "sidebar track clamps stored widths to 180–320 px");
  assert.match(css, /--study-aside-track:\s*clamp\(\s*280px,\s*var\(--study-aside-w\),\s*520px\s*\)/, "assistant track clamps stored widths to 280–520 px");
  assert.match(css, /grid-template-columns:\s*var\(--study-sidebar-track\)\s+4px\s+minmax\(0,\s*1fr\)\s+4px\s+var\(--study-aside-track\)/, "the document workspace takes the remaining width between resizers");
  assert.match(css, /\.study-resizer\s*\{[\s\S]*?cursor:\s*col-resize/, "resizable dividers exist");
  const mode = read("ui/src/components/StudyMode.tsx");
  assert.match(mode, /startPanelResize/, "panel resizing is wired");
  assert.match(css, /\.study-pdf\s*\{[\s\S]*?width:\s*100%[\s\S]*?margin:\s*0 auto/, "the PDF wrapper fills the reader and is centred");
  assert.match(css, /\.study-aside-tabs\s*\{[\s\S]*?flex-wrap:\s*wrap/, "assistant tabs wrap instead of overflowing");
  assert.match(css, /\.study-page-scroll\s*\{[\s\S]*?overflow:\s*auto/, "document area scrolls on its own");
});

test("Study left navigation can hide, reopen and open its own left-click menu", () => {
  const css = read("ui/src/study/study.css");
  assert.match(css, /\.study-workspace\.nav-closed\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s+4px\s+var\(--study-aside-track\)/, "hidden navigation gives its column to the workspace");
  assert.match(css, /\.study-workspace\.nav-closed\.aside-closed\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/, "both panels can be closed together");
  assert.match(css, /\.study-nav-toggle\s*\{[\s\S]*?flex:\s*none/, "reader navigation toggle is styled");
  assert.match(css, /\.study-nav-reopen\s*\{[\s\S]*?position:\s*absolute/, "left-side reopen button is styled");
  assert.match(css, /\.study-sidebar-menu-trigger\s*\{[\s\S]*?opacity:\s*1/, "navigation menu trigger stays visible");
  const mode = read("ui/src/components/StudyMode.tsx");
  assert.match(mode, /nav-closed/);
  assert.match(mode, /Hide navigation/);
  assert.match(mode, /Show navigation/);
  assert.match(mode, /<div class="study-reader-bar">\s*<button[\s\S]*?study-nav-toggle[\s\S]*?<div class="study-zoom-group"/, "reader toggle sits before the zoom group");
  assert.equal(/class="mode-header-actions">\s*<button\s+type="button"\s+class="study-nav-toggle"/.test(mode), false, "header no longer holds the navigation toggle");
  const sidebar = read("ui/src/study/StudySidebar.tsx");
  assert.match(sidebar, /sidebar:navigation/);
  assert.match(sidebar, /Hide navigation/);
});

test("PDF reader renders a selectable pdf.js text layer and fits the page to the window", () => {
  const source = read("ui/src/study/PdfReader.tsx");
  assert.match(source, /new pdfjs\.TextLayer\(/);
  assert.match(source, /getTextContent\(\)/);
  assert.match(source, /ResizeObserver/);
  assert.match(source, /fitScale/);
  assert.match(source, /canvasRef/);
  const css = read("ui/src/study/study.css");
  assert.match(css, /\.study-pdf-sheet \.textLayer\s*\{/, "text layer CSS is present");
  assert.match(css, /\.study-pdf-sheet \.textLayer ::selection\s*\{/, "selection highlight is styled");
  assert.match(css, /\.study-pdf-sheet \.textLayer :is\(span, br\)\s*\{[\s\S]*?user-select:\s*text/, "PDF text can be selected");
});

test("Library can delete a subject from its detail page too, with confirmation", () => {
  const library = read("ui/src/study/StudyLibrary.tsx");
  assert.match(library, /Delete subject/);
  assert.match(library, /Confirm delete subject/);
  assert.match(library, /const deleteActiveSubject = \(\) => \{[\s\S]*?removeSubject\(data, activeSubject\.id\)/);
  assert.match(library, /for \(const document of data\.documents\.filter\(\(item\) => item\.subjectId === activeSubject\.id\)\) \{\s*void deleteStudyFile\(document\.id\);/);
  assert.equal(/if \(document\.kind === "pdf"\) void deleteStudyFile/.test(library), false, "all stored formats are cleaned up, not only PDFs");
  const mobile = read("ui/src/study/mobile/StudyMobileLibrary.tsx");
  assert.match(mobile, /Confirm delete subject/);
  assert.match(mobile, /void deleteStudyFile\(document\.id\)/);
});

test("Study imports use the 50 MB limit, multi-format picker and unified renderer", () => {
  const formats = read("ui/src/study/studyFormats.ts");
  assert.match(formats, /export const MAX_STUDY_FILE_BYTES = 50 \* 1024 \* 1024/);
  const library = read("ui/src/study/StudyLibrary.tsx");
  assert.match(library, /prepareStudyImport/);
  assert.match(library, /accept=\{STUDY_ACCEPT\}/);
  const view = read("ui/src/study/StudyDocumentView.tsx");
  for (const part of ["PdfReader", "DocxView", "DeckView", "WorkbookView", "ImageView", "TextPage"]) {
    assert.ok(view.includes(part), `renderer for ${part} exists`);
  }
  const mode = read("ui/src/components/StudyMode.tsx");
  assert.match(mode, /docViews/, "per-document view state is kept");
  assert.match(mode, /sheetIndex/, "worksheet index is preserved per document");
  assert.match(mode, /StudyDocumentView/);
  assert.equal(mode.includes("<PdfReader"), false, "the desktop reader goes through StudyDocumentView");
});

test("editor tab extras and collapsible sidebar styles exist without touching Coding defaults", () => {
  const css = read("ui/src/workspace.css");
  for (const selector of [
    ".editor-tab-preview",
    ".editor-tab-options",
    ".editor-tab-group-pill",
    ".editor-tab-swatch",
    ".sidebar.rail-collapsed",
    "#app[data-nav-collapsed=\"true\"]",
  ]) {
    assert.ok(css.includes(selector), `${selector} CSS exists`);
  }
  const sidebar = read("ui/src/components/Sidebar.tsx");
  assert.doesNotMatch(sidebar, /rail-collapse/, "the Coding navbar has no collapse button");
  assert.doesNotMatch(sidebar, /Collapse sidebar/, "the Coding navbar has no collapse label");
  const studyMode = read("ui/src/components/StudyMode.tsx");
  assert.match(studyMode, /study-nav-toggle/, "Study Mode keeps its own navigation collapse control");
  const tabs = read("ui/src/components/ui/Tabs.tsx");
  assert.match(tabs, /from "\.\/EditorTabs"/, "Tabs.tsx re-exports the editor tab strip");
  const editorTabs = read("ui/src/components/ui/EditorTabs.tsx");
  assert.match(editorTabs, /editor-tab-preview/);
  assert.match(editorTabs, /editor-tab-options/);
});

test("Study header tabs show a fade cue when they overflow", () => {
  const css = read("ui/src/study/study.css");
  assert.match(css, /\.study-header-tabs\.fade-right\s*\{[\s\S]*?mask-image:\s*linear-gradient/, "right overflow fade exists");
  assert.match(css, /\.study-header-tabs\.fade-left\s*\{[\s\S]*?mask-image:\s*linear-gradient/, "left overflow fade exists");
  const mode = read("ui/src/components/StudyMode.tsx");
  assert.match(mode, /tabFade\.left/);
  assert.match(mode, /tabFade\.right/);
  assert.match(mode, /scrollWidth/);
  assert.match(mode, /ResizeObserver/);
});

test("2.11.2 is the current version and earlier changelog entries stay", () => {
  const pkg = JSON.parse(read("ui/package.json"));
  assert.equal(pkg.version, "2.11.2");
  const lock = JSON.parse(read("ui/package-lock.json"));
  assert.equal(lock.version, "2.11.2");
  assert.equal(lock.packages[""].version, "2.11.2");
  assert.equal(JSON.parse(read("src-tauri/tauri.conf.json")).version, "2.11.2");
  assert.match(read("Cargo.toml"), /^version = "1\.0\.0"$/m);
  assert.match(read("src-tauri/Cargo.toml"), /^version = "2\.11\.2"$/m);
  const changelog = read("CHANGELOG.md");
  assert.match(changelog, /^## v2\.5\.0 — /m);
  assert.match(changelog, /^## v2\.4\.0 — /m);
  assert.match(changelog, /^## v1\.0\.0 — /m);
  assert.match(changelog, /^## v0\.8\.5 — /m);
  assert.match(changelog, /^## v0\.8\.0 — /m);
  assert.match(changelog, /^## v0\.6\.23 — Study practice entry and card list$/m);
  assert.equal(/^## v0\.8\.4/m.test(changelog), false, "the 0.8.4 draft label is not kept");
  assert.ok(existsSync(join(repoDir, "ui/src/study/StudyModelPicker.tsx")));
  const picker = read("ui/src/study/StudyModelPicker.tsx");
  assert.match(picker, /role="listbox"/);
  assert.match(picker, /study-model-option/);
});
