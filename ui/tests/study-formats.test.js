// Study document formats, Office parsers, HTML sanitising and import limits.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import JSZip from "jszip";
import { JSDOM } from "jsdom";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");

const built = esbuild.buildSync({
  stdin: {
    contents: `
      export * as formats from "./src/study/studyFormats.ts";
      export * as office from "./src/study/officeParsers.ts";
      export * as html from "./src/study/studyHtml.ts";
    `,
    loader: "js",
    resolveDir: uiDir,
  },
  absWorkingDir: uiDir,
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  tsconfig: join(uiDir, "tsconfig.json"),
  logLevel: "silent",
});
const mod = { exports: {} };
new Function("module", "exports", "require", built.outputFiles[0].text)(mod, mod.exports, (name) => {
  if (name === "jszip") return JSZip;
  throw new Error(`Unexpected require: ${name}`);
});
const { formats, office, html } = mod.exports;

const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
globalThis.DOMParser = dom.window.DOMParser;
globalThis.document = dom.window.document;
globalThis.Node = dom.window.Node;

async function zipOf(files) {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(files)) zip.file(path, content);
  return zip.generateAsync({ type: "arraybuffer" });
}

test("format detection covers every Study format and rejects legacy Office files with a clear message", () => {
  const cases = {
    "a.pdf": "pdf", "b.DOCX": "docx", "c.pptx": "pptx", "d.xlsx": "xlsx", "e.csv": "csv",
    "f.txt": "txt", "g.md": "md", "h.markdown": "md", "i.json": "json", "j.rtf": "rtf",
    "k.odt": "odt", "l.odp": "odp", "m.ods": "ods", "n.PNG": "image", "o.jpeg": "image",
    "p.doc": "doc", "q.ppt": "ppt", "r.xls": "xls", "s.zip": "unsupported",
  };
  for (const [name, expected] of Object.entries(cases)) {
    assert.equal(formats.formatFromFileName(name), expected, name);
  }
  assert.equal(formats.isSupportedStudyFormat("docx"), true);
  assert.equal(formats.isSupportedStudyFormat("doc"), false);
  assert.match(formats.formatSupportedMessage("doc", "old.doc"), /Save it as \.docx/);
  assert.match(formats.formatSupportedMessage("unsupported", "x.zip"), /not a format Study Mode can show/);
  assert.equal(formats.documentFormat({ kind: "pdf" }), "pdf");
  assert.equal(formats.documentFormat({ kind: "text" }), "txt");
  assert.equal(formats.documentFormat({ kind: "text", format: "xlsx" }), "xlsx");
  assert.equal(formats.needsStoredBytes("docx"), true);
  assert.equal(formats.needsStoredBytes("csv"), true, "CSV keeps its original bytes for exact columns");
  assert.equal(formats.needsStoredBytes("txt"), false);
});

test("Study files are accepted up to 50 MB and larger files are refused before reading", () => {
  const format = formats.formatFromFileName("notes.pdf");
  assert.equal(formats.MAX_STUDY_FILE_BYTES, 50 * 1024 * 1024);
  assert.equal(formats.validateStudyFile({ name: "notes.pdf", size: 50 * 1024 * 1024 }, format).error, undefined);
  assert.match(formats.validateStudyFile({ name: "big.pdf", size: 50 * 1024 * 1024 + 1 }, format).error, /larger than 50 MB/);
  assert.match(formats.validateStudyFile({ name: "empty.pdf", size: 0 }, format).error, /empty/);
  assert.match(formats.validateStudyFile({ name: "old.doc", size: 100 }, "doc").error, /Save it as \.docx/);
});

test("CSV parsing handles quotes, doubled quotes and line breaks inside fields", () => {
  const rows = formats.parseCsvText('Name,Note\r\n"Ann","said ""hi"""\r\nBob,"line one\nline two"\r\n');
  assert.deepEqual(rows, [
    ["Name", "Note"],
    ["Ann", 'said "hi"'],
    ["Bob", "line one\nline two"],
  ]);
});

test("RTF conversion keeps formatting, skips font tables and escapes markup", () => {
  const rtf = "{\\rtf1\\ansi{\\fonttbl\\f0 Arial;}{\\colortbl;\\red0\\green0\\blue0;}\\f0\\b Bold\\b0  and \\i italic\\i0\\par Second {\\*\\generator Neelima;}line <script>alert(1)</script>}";
  const out = formats.rtfToSafeHtml(rtf);
  assert.match(out, /<strong>Bold<\/strong>/);
  assert.match(out, /<em>italic<\/em>/);
  assert.match(out, /<p>Second line &lt;script&gt;alert\(1\)&lt;\/script&gt;<\/p>/);
  assert.equal(out.includes("<script>"), false);
  assert.equal(out.includes("Arial"), false);
  assert.equal(out.includes("Neelima"), false);
});

test("DOCX HTML sanitising keeps document structure and strips scripts, event handlers and remote resources", () => {
  const dirty = `
    <h1>Title</h1>
    <p onclick="alert(1)">Text <a href="javascript:alert(1)">link</a><script>alert(2)</script></p>
    <img src="https://evil.example/x.png" alt="remote">
    <img src="data:image/png;base64,AAAA" alt="local">
    <iframe src="https://evil.example"></iframe>
    <table><tr><td colspan="2" rowspan="3" onclick="x">Cell</td></tr></table>
    <svg><script>alert(3)</script></svg>
  `;
  const clean = html.sanitizeDocxHtml(dirty);
  assert.match(clean, /<h1>Title<\/h1>/);
  assert.match(clean, /<p>Text link<\/p>/);
  assert.match(clean, /<img src="data:image\/png;base64,AAAA" alt="local">/);
  assert.match(clean, /<td colspan="2" rowspan="3">Cell<\/td>/);
  assert.equal(clean.includes("<script"), false);
  assert.equal(clean.includes("<iframe"), false);
  assert.equal(clean.includes("onclick"), false);
  assert.equal(clean.includes("javascript:"), false);
  assert.equal(clean.includes("https://evil"), false);
  assert.equal(clean.includes("<svg"), false);
});

test("XLSX parsing reads sheets, shared strings, bold styles, formulas, cached values and merged cells", async () => {
  const bytes = await zipOf({
    "xl/workbook.xml": `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Marks" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/></Relationships>`,
    "xl/sharedStrings.xml": `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Name</t></si><si><t>Total</t></si><si><t>Ann</t></si></sst>`,
    "xl/styles.xml": `<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font/><font><b/></font></fonts><cellXfs count="2"><xf fontId="0" numFmtId="0"/><xf fontId="1" numFmtId="0"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
      <row r="1"><c r="A1" t="s" s="1"><v>0</v></c><c r="B1" t="s" s="1"><v>1</v></c></row>
      <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" s="0"><f>SUM(40,2.5)</f><v>42.5</v></c><c r="D2"><v>7</v></c></row>
      <row r="3"><c r="A3" t="inlineStr"><is><t>Merged note</t></is></c><c r="B3"><v>1</v></c></row>
    </sheetData><mergeCells count="1"><mergeCell ref="A3:B3"/></mergeCells></worksheet>`,
  });
  const sheets = await office.parseXlsx(bytes);
  assert.equal(sheets.length, 1);
  const sheet = sheets[0];
  assert.equal(sheet.name, "Marks");
  assert.equal(sheet.columnCount, 4);
  assert.equal(sheet.rows[0][0].text, "Name");
  assert.equal(sheet.rows[0][0].bold, true);
  assert.equal(sheet.rows[1][1].text, "42.5");
  assert.equal(sheet.rows[1][1].formula, "=SUM(40,2.5)");
  assert.equal(sheet.rows[1][2].text, "");
  assert.equal(sheet.rows[1][3].text, "7");
  const merged = sheet.rows[2].find((cell) => cell.text === "Merged note");
  assert.equal(merged.colSpan, 2);
  assert.equal(sheet.rows[2].some((cell) => cell.text === "1" && cell.colSpan === undefined), false);
});

test("PPTX parsing reads slide order, positioned text, formatting and images", async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lGM9WQAAAABJRU5ErkJggg==", "base64");
  const bytes = await zipOf({
    "ppt/presentation.xml": `<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="slides/slide1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide"/></Relationships>`,
    "ppt/slides/slide1.xml": `<?xml version="1.0"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree>
      <p:sp><p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="6096000" cy="1219200"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="3200" b="1"/><a:t>Cells &amp; Tissues</a:t></a:r></a:p><a:p><a:r><a:t>Second line</a:t></a:r></a:p></p:txBody></p:sp>
      <p:pic><p:spPr><a:xfrm><a:off x="0" y="1828800"/><a:ext cx="914400" cy="914400"/></a:xfrm></p:spPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic>
    </p:spTree></p:cSld></p:sld>`,
    "ppt/slides/_rels/slide1.xml.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Target="../media/image1.png" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"/></Relationships>`,
    "ppt/media/image1.png": png,
  });
  const deck = await office.parsePptx(bytes);
  assert.equal(deck.slides.length, 1);
  assert.equal(deck.widthPt, 960);
  assert.equal(deck.slides[0].title, "Cells & Tissues");
  const text = deck.slides[0].elements.find((el) => el.kind === "text");
  assert.ok(text);
  assert.equal(text.paragraphs[0].runs[0].text, "Cells & Tissues");
  assert.equal(text.paragraphs[0].runs[0].bold, true);
  assert.equal(text.paragraphs[0].runs[0].size, 32);
  assert.equal(text.paragraphs[1].runs[0].text, "Second line");
  assert.ok(text.x > 0 && text.x < 1 && text.w > 0 && text.w < 1);
  const image = deck.slides[0].elements.find((el) => el.kind === "image");
  assert.ok(image && image.src.startsWith("data:image/png;base64,"));
});

test("ODS parsing keeps values, formulas and merged-cell spans", async () => {
  const bytes = await zipOf({
    "content.xml": `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:spreadsheet>
      <table:table table:name="Budget"><table:table-row><table:table-cell office:value-type="string"><text:p>Item</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>Cost</text:p></table:table-cell></table:table-row>
      <table:table-row><table:table-cell office:value-type="string" table:number-rows-spanned="1"><text:p>Books</text:p></table:table-cell><table:table-cell office:value-type="currency" office:value="12.5"><text:p>12.50</text:p></table:table-cell></table:table-row>
      <table:table-row><table:table-cell table:number-columns-spanned="2" office:value-type="float" office:value="12.5" table:formula="of:=SUM([B2])"><text:p>12.5</text:p></table:table-cell></table:table-row>
    </table:table></office:spreadsheet></office:body></office:document-content>`,
  });
  const sheets = await office.parseOds(bytes);
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].name, "Budget");
  assert.equal(sheets[0].rows[0][0].text, "Item");
  assert.equal(sheets[0].rows[1][1].text, "12.5");
  assert.equal(sheets[0].rows[2][0].formula, "=SUM([B2])");
  assert.equal(sheets[0].rows[2][0].colSpan, 2);
});

test("ODP parsing positions text and images on slides", async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lGM9WQAAAABJRU5ErkJggg==", "base64");
  const bytes = await zipOf({
    "styles.xml": `<?xml version="1.0"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"><office:styles><style:page-layout><style:page-layout-properties fo:page-width="28cm" fo:page-height="21cm"/></style:page-layout></office:styles></office:document-styles>`,
    "content.xml": `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"><office:body><office:presentation>
      <draw:page draw:name="Slide 1"><draw:frame svg:x="2cm" svg:y="2cm" svg:width="12cm" svg:height="3cm"><draw:text-box><text:p>Hello ODP</text:p></draw:text-box></draw:frame><draw:frame svg:x="15cm" svg:y="6cm" svg:width="5cm" svg:height="5cm"><draw:image xlink:href="Pictures/pic.png"/></draw:frame></draw:page>
    </office:presentation></office:body></office:document-content>`,
    "Pictures/pic.png": png,
  });
  const deck = await office.parseOdp(bytes);
  assert.equal(deck.slides.length, 1);
  assert.ok(Math.abs(deck.widthPt - 793.7) < 1);
  assert.equal(deck.slides[0].title, "Hello ODP");
  const text = deck.slides[0].elements.find((el) => el.kind === "text");
  assert.equal(text.paragraphs[0].runs[0].text, "Hello ODP");
  assert.ok(text.x > 0.05 && text.x < 0.1);
  assert.ok(deck.slides[0].elements.some((el) => el.kind === "image" && el.src.startsWith("data:image/png;base64,")));
});

test("ODT parsing builds safe HTML with headings, spans, lists and tables", async () => {
  const bytes = await zipOf({
    "content.xml": `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><office:body><office:text>
      <text:h text:outline-level="1">Title</text:h>
      <text:p>Hello <text:span text:style-name="Bold">world</text:span> &lt;script&gt;</text:p>
      <text:list><text:list-item><text:p>One</text:p></text:list-item></text:list>
      <table:table><table:table-row><table:table-cell><text:p>Cell</text:p></table:table-cell></table:table-row></table:table>
    </office:text></office:body></office:document-content>`,
  });
  const out = await office.parseOdtHtml(bytes);
  assert.match(out, /<h1>Title<\/h1>/);
  assert.match(out, /<p>Hello <strong>world<\/strong> &lt;script&gt;<\/p>/);
  assert.match(out, /<ul><li>.*One.*<\/li><\/ul>/);
  assert.match(out, /<table><tbody><tr><td>.*Cell.*<\/td><\/tr><\/tbody><\/table>/);
  assert.equal(out.includes("<script>"), false);
});
