// Study document reading fixes: text selection on non-PDF surfaces, clamped
// panel widths, plain-text truncation notice and the DOCX style map, plus the
// sources of the screenshot engine and the Debug Mode feature triggers.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const read = (path) => readFileSync(join(repoDir, path), "utf8");

const bundle = esbuild.buildSync({
  stdin: {
    contents:
      'export * from "./src/study/studyLayout.ts"; export * from "./src/study/studyText.ts";',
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
const outfile = join(mkdtempSync(join(tmpdir(), "neelima-study-fixes-")), "study-fixes.cjs");
writeFileSync(outfile, bundle.outputFiles[0].text);
const fixes = await import(`file://${outfile.replace(/\\/g, "/")}`);
const { clampPanelWidths, panelWidthStyle, dragPanelWidth, splitPlainText, plainTextTruncationNotice } = fixes;

test("every non-PDF Study document surface opts back into text selection", () => {
  const css = read("ui/src/study/study.css");
  const rule = css.match(
    /#app \.study-docx-page,\s*#app \.study-text-page,\s*#app \.study-m-text-page,\s*#app \.study-slide-text,\s*#app \.study-slide-table-wrap,\s*#app \.study-sheet-table\s*\{[^}]*\}/,
  );
  assert.ok(rule, "the selection opt-in rule exists for every document surface");
  assert.match(rule[0], /user-select:\s*text/);

  const dom = new JSDOM(`<!doctype html><html><head><style>${rule[0]}</style></head><body>
    <div id="app">
      <div class="study-docx-page"><p>Paragraph</p></div>
      <div class="study-text-page"><p>Plain paragraph</p></div>
      <div class="study-m-text-page"><p>Mobile paragraph</p></div>
      <div class="study-slide-text"><p>Slide text</p></div>
      <div class="study-slide-table-wrap"><table><tr><td>Slide cell</td></tr></table></div>
      <table class="study-sheet-table"><tr><td>Workbook cell</td></tr></table>
    </div>
  </body></html>`);
  for (const selector of [
    ".study-docx-page",
    ".study-text-page",
    ".study-m-text-page",
    ".study-slide-text",
    ".study-slide-table-wrap",
    ".study-sheet-table",
  ]) {
    const element = dom.window.document.querySelector(selector);
    const computed = dom.window.getComputedStyle(element);
    const value = computed.userSelect || computed.getPropertyValue("user-select");
    assert.equal(value, "text", `${selector} has computed user-select: text`);
  }

  // A Range over a rendered paragraph produces the selected text.
  const paragraph = dom.window.document.querySelector(".study-docx-page p");
  const range = dom.window.document.createRange();
  range.selectNodeContents(paragraph);
  const selection = dom.window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  assert.equal(selection.toString(), "Paragraph");
});

test("panel widths are clamped before they reach inline style and while dragging", () => {
  assert.deepEqual(clampPanelWidths({ left: 900, right: 900 }), { left: 320, right: 520 });
  assert.deepEqual(clampPanelWidths({ left: 20, right: 40 }), { left: 180, right: 280 });
  assert.deepEqual(clampPanelWidths({ left: Number.NaN, right: undefined }), {});
  assert.deepEqual(panelWidthStyle({ left: 900, right: 9000 }), {
    "--study-sidebar-w": "320px",
    "--study-aside-w": "520px",
  });
  assert.deepEqual(panelWidthStyle({}), {});
  assert.equal(dragPanelWidth("left", 999, 1600, 400), 320, "sidebar drag is clamped to 320 px");
  assert.equal(dragPanelWidth("right", 999, 1600, 240), 520, "assistant drag is clamped to 520 px");
  assert.equal(dragPanelWidth("right", 999, 1100, 220), 392, "drag keeps the reading pane at least 480 px wide");

  const mode = read("ui/src/components/StudyMode.tsx");
  assert.match(mode, /panelWidthStyle\(panelWidths\)/, "inline style goes through the clamp helper");
  assert.doesNotMatch(mode, /--study-sidebar-w": `\$\{panelWidths/, "no raw persisted width reaches inline style");
  assert.match(mode, /STUDY_CENTER_MIN/, "reading-pane auto-heal is wired");
  assert.match(mode, /panel widths were reset/);

  const css = read("ui/src/study/study.css");
  assert.match(css, /#app \.study-sidebar\s*\{[\s\S]*?width:\s*clamp\(180px,\s*100%,\s*320px\)/, "sidebar CSS backstop");
  assert.match(css, /#app \.study-aside\s*\{[\s\S]*?width:\s*clamp\(280px,\s*100%,\s*520px\)/, "assistant CSS backstop");
});

test("long plain-text files render fully up to the raised cap and show a notice past it", () => {
  const make = (count) =>
    Array.from({ length: count }, (_, i) => `Paragraph ${i + 1}\ncontinued line ${i + 1}`).join("\n\n");

  const full = splitPlainText(make(900));
  assert.equal(full.total, 900);
  assert.equal(full.paragraphs.length, 900, "900 paragraphs render fully");
  assert.equal(full.truncated, false);
  assert.equal(full.paragraphs[0], "Paragraph 1\ncontinued line 1", "single newlines stay inside a paragraph");

  const capped = splitPlainText(make(5200));
  assert.equal(capped.total, 5200);
  assert.equal(capped.paragraphs.length, 5000);
  assert.equal(capped.truncated, true);
  assert.equal(
    plainTextTruncationNotice(capped.paragraphs.length, capped.total),
    "Showing the first 5000 of 5200 paragraphs — open the file in Coding Mode for the full content.",
  );

  const view = read("ui/src/study/StudyDocumentView.tsx");
  assert.match(view, /splitPlainText\(text\)/);
  assert.match(view, /PLAIN_TEXT_PAGE_CHUNK/);
  assert.match(view, /plainTextTruncationNotice\(paragraphs.length, total\)/);
  assert.match(view, /IntersectionObserver/);
  assert.doesNotMatch(view, /\.slice\(0, 800\)/, "the silent 800-paragraph cut is gone");
  const mobile = read("ui/src/study/mobile/StudyMobileReader.tsx");
  assert.match(mobile, /<StudyPlainTextView/);
  assert.doesNotMatch(mobile, /\.slice\(0, 600\)/, "the silent 600-paragraph mobile cut is gone");
  const css = read("ui/src/study/study.css");
  assert.match(css, /#app \.study-text-page p\s*\{[^}]*white-space:\s*pre-wrap/, "single newlines render in plain-text paragraphs");
});

test("DOCX conversion maps common paragraph styles and the format badge states the limits", () => {
  const importer = read("ui/src/study/studyImport.ts");
  assert.match(importer, /DOCX_STYLE_MAP/);
  assert.match(importer, /p\[style-name='Quote'\] => blockquote/);
  assert.match(importer, /p\[style-name='Intense Quote'\] => blockquote/);
  assert.match(importer, /p\[style-name='Heading 1'\] => h1/);
  assert.match(importer, /convertToHtml\(\{ arrayBuffer: bytes \}, \{ styleMap: DOCX_STYLE_MAP \}\)/);
  const mode = read("ui/src/components/StudyMode.tsx");
  assert.match(mode, /title=\{activeFormat === "docx"/);
  assert.match(mode, /Text boxes, headers and footers, footnotes and comments are not shown/);
});

test("Debug Mode exposes the recent features for testing", () => {
  const developer = read("ui/src/developer/DeveloperMode.tsx");
  assert.match(developer, /id: "features"/);
  assert.match(developer, /function FeaturesView/);
  assert.match(developer, /cmd\.screenshotSave/);
  assert.match(developer, /copyCanvasToClipboard/);
  assert.match(developer, /neelima:study-devtool/);
  assert.match(developer, /neelima:settings-open-tab/);
  assert.match(developer, /neelima:mode-request/);
  const open = read("ui/src/developer/open.ts");
  assert.match(open, /\| "features"/);
  const mode = read("ui/src/components/StudyMode.tsx");
  assert.match(mode, /neelima:study-devtool/);
  const settings = read("ui/src/components/SettingsModal.tsx");
  assert.match(settings, /neelima:settings-open-tab/);
  assert.match(settings, /openDeveloper\("features"\)/);
  const app = read("ui/src/App.tsx");
  assert.match(app, /neelima:mode-request/);
});

test("Open Source lists the screenshot engine sources", () => {
  const pane = read("ui/src/components/LegalPane.tsx");
  assert.match(pane, /Screenshot engine sources/);
  assert.match(pane, /simov\/screenshot-capture/);
  assert.match(pane, /Flameshot/);
  assert.match(pane, /GPL-3\.0-or-later/);
  const doc = read("docs/legal/THIRD-PARTY.md");
  assert.match(doc, /## 8\. Screenshot engine references/);
  assert.match(doc, /simov\/screenshot-capture/);
  assert.match(doc, /No Flameshot code is copied, adapted or bundled/);
});
