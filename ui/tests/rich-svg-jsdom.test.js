// Shared SVG engine regression tests: sanitization, CSS <style> support,
// presentation attributes, references, security and the SVG UI actions.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "rich-svg");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const mountedRoots = [];

// sanitizeSvg uses DOMParser; keep one available for direct sanitizer tests.
const parserDom = new JSDOM("<!doctype html><html><body></body></html>");
globalThis.DOMParser = parserDom.window.DOMParser;

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { RichMessage } from "./src/rich/RichMessage.tsx";
export { sanitizeSvg, looksLikeSvg } from "./src/rich/sanitize.ts";
export { normalizeAssistantMessage, normalizeStoredMessage } from "./src/rich/types.ts";
export { h, render } from "preact";
`;

async function loadBundle() {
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
    logLevel: "silent",
  });
  bundleMod = require(outfile);
  return bundleMod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => Array.from(globalThis.document.querySelectorAll(selector));
const button = (label) => qa("button").find((b) => b.textContent === label) ?? null;

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const key of ["document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement", "KeyboardEvent", "Image", "DOMParser", "Blob", "URL", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "navigator"]) {
    try {
      previous[key] = globalThis[key];
      Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true });
    } catch {
      previous[key] = undefined;
    }
  }
  globalThis.window = dom.window;
  try {
    await run(dom);
  } finally {
    for (const root of mountedRoots.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* already detached */ }
      root.remove();
    }
    await sleep(20);
    for (const key of Object.keys(previous)) {
      try {
        if (previous[key] === undefined) delete globalThis[key];
        else Object.defineProperty(globalThis, key, { value: previous[key], configurable: true, writable: true });
      } catch { /* keep */ }
    }
  }
};

async function mountSvg(bundle, svg, options = {}) {
  const text = "```" + (options.lang || "svg") + "\n" + svg + "\n```";
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mountedRoots.push(root);
  bundle.render(bundle.h(bundle.RichMessage, { text, messageId: "svg-m1" }), root);
  await sleep(40);
  return root;
}

const NAND = `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="140" viewBox="0 0 260 140">
  <style>
    .gate { fill: #e2e8f0; stroke: #1e293b; stroke-width: 2; }
    .line { stroke: #1e293b; stroke-width: 2; fill: none; }
    .label { font-family: sans-serif; font-size: 16px; fill: #1e293b; text-anchor: middle; }
    circle.bubble { fill: #ffffff; stroke: #1e293b; stroke-width: 2; }
  </style>
  <g id="nand">
    <path class="gate" d="M 60 30 L 150 30 A 40 40 0 0 1 150 110 L 60 110 Z" />
    <line class="line" x1="20" y1="50" x2="60" y2="50" />
    <line class="line" x1="20" y1="90" x2="60" y2="90" />
    <circle class="bubble" cx="194" cy="70" r="7" />
    <line class="line" x1="201" y1="70" x2="245" y2="70" />
    <text class="label" x="20" y="44">A</text>
    <text class="label" x="20" y="84">B</text>
    <text class="label" x="214" y="64">Y</text>
  </g>
</svg>`;

/* ------------------------- sanitizer and CSS tests ---------------------- */

test("1. basic SVG keeps presentation attributes", async () => {
  const engine = await loadBundle();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50"><rect x="1" y="2" width="30" height="20" fill="#f00" fill-opacity="0.5" stroke="#00f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="4 2" stroke-dashoffset="1" opacity="0.9" rx="4" transform="translate(2 3)" clip-path="url(#c)" mask="url(#m)" filter="url(#f)" font-family="sans-serif" font-size="12" font-weight="700" text-anchor="middle" dominant-baseline="middle"/></svg>`;
  const result = engine.sanitizeSvg(svg);
  assert.equal(result.ok, true);
  for (const text of ["fill=\"#f00\"", "fill-opacity=\"0.5\"", "stroke=\"#00f\"", "stroke-width=\"3\"", "stroke-linecap=\"round\"", "stroke-linejoin=\"round\"", "stroke-dasharray=\"4 2\"", "stroke-dashoffset=\"1\"", "opacity=\"0.9\"", "rx=\"4\"", "transform=\"translate(2 3)\"", "viewBox=\"0 0 100 50\"", "xmlns=\"http://www.w3.org/2000/svg\""]) {
    assert.ok(result.markup.includes(text), `keeps ${text}`);
  }
});

test("2. CSS <style> block with classes is kept and scoped", async () => {
  const engine = await loadBundle();
  const result = engine.sanitizeSvg(NAND, { scope: "nand1" });
  assert.equal(result.ok, true);
  const markup = result.markup;
  assert.match(markup, /<style>/);
  assert.match(markup, /\[data-neelima-svg="nand1"\] \.gate \{ fill: #e2e8f0; stroke: #1e293b; stroke-width: 2 \}/);
  assert.match(markup, /\[data-neelima-svg="nand1"\] \.line \{/);
  assert.match(markup, /\[data-neelima-svg="nand1"\] \.label \{/);
  assert.match(markup, /\[data-neelima-svg="nand1"\] circle\.bubble \{/);
  assert.match(markup, /data-neelima-svg="nand1"/);
  assert.match(markup, /class="gate"/);
  assert.match(markup, /class="line"/);
  assert.match(markup, /class="label"/);
});

test("3. SVG with multiple CSS classes and inline CSS works together", async () => {
  const engine = await loadBundle();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><style>.box { fill: #abc; stroke: #123; } .thick { stroke-width: 4; }</style><rect class="box thick" style="opacity:0.8; stroke-linejoin: round" width="10" height="10"/></svg>`;
  const result = engine.sanitizeSvg(svg);
  assert.equal(result.ok, true);
  assert.match(result.markup, /class="box thick"/);
  assert.match(result.markup, /style="opacity: 0\.8; stroke-linejoin: round"/);
  assert.match(result.markup, /\.box \{ fill: #abc; stroke: #123 \}/);
  assert.match(result.markup, /\.thick \{ stroke-width: 4 \}/);
});

test("4. dangerous CSS is removed while safe CSS remains", async () => {
  const engine = await loadBundle();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><style>
    @import url("https://evil.test/x.css");
    @font-face { font-family: x; src: url("https://evil.test/f.woff"); }
    .safe { fill: #0f0; }
    .bad-bg { fill: url(https://evil.test/x.svg#a); }
    .bad-expr { width: expression(alert(1)); }
    .bad-js { background: url(javascript:alert(1)); }
    .bad-ext { filter: url("https://evil.test/f.svg#x"); }
    .bad-anim { animation: spin 2s infinite; }
    @media (prefers-color-scheme: dark) { .safe { fill: #000; } }
  </style><rect class="safe" width="5" height="5"/></svg>`;
  const result = engine.sanitizeSvg(svg);
  assert.equal(result.ok, true);
  const markup = result.markup;
  assert.match(markup, /\.safe \{ fill: #0f0 \}/);
  assert.doesNotMatch(markup, /evil\.test/);
  assert.doesNotMatch(markup, /@import/i);
  assert.doesNotMatch(markup, /@font-face/i);
  assert.doesNotMatch(markup, /@media/i);
  assert.doesNotMatch(markup, /expression\s*\(/i);
  assert.doesNotMatch(markup, /javascript:/i);
  assert.doesNotMatch(markup, /animation/i);
  assert.doesNotMatch(markup, /bad-bg|bad-expr|bad-js|bad-ext|bad-anim/);
});

test("5. gradients, defs and internal paint references are preserved", async () => {
  const engine = await loadBundle();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60" viewBox="0 0 60 60"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#0369a1"/></linearGradient></defs><rect width="60" height="60" fill="url(#g1)"/></svg>`;
  const result = engine.sanitizeSvg(svg);
  assert.equal(result.ok, true);
  assert.match(result.markup, /<linearGradient id="g1"/);
  assert.match(result.markup, /fill="url\(#g1\)"/);
  assert.match(result.markup, /stop-color="#0369a1"/);
  const missing = engine.sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5" fill="url(#nope)"/></svg>`);
  assert.equal(missing.ok, true);
  assert.doesNotMatch(missing.markup, /nope/);
});

test("6. clipping paths and masks are preserved", async () => {
  const engine = await loadBundle();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><defs><clipPath id="c"><circle cx="20" cy="20" r="18"/></clipPath><mask id="m"><rect width="40" height="40" fill="#fff"/></mask></defs><g clip-path="url(#c)" mask="url(#m)"><rect width="40" height="40" fill="#f59e0b"/></g></svg>`;
  const result = engine.sanitizeSvg(svg);
  assert.equal(result.ok, true);
  assert.match(result.markup, /<clipPath id="c">/);
  assert.match(result.markup, /clip-path="url\(#c\)"/);
  assert.match(result.markup, /<mask id="m">/);
  assert.match(result.markup, /mask="url\(#m\)"/);
});

test("7. markers, arrows and filters are preserved", async () => {
  const engine = await loadBundle();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#334155"/></marker><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur in="SourceAlpha" stdDeviation="2"/><feOffset dx="1" dy="1" result="o"/><feBlend in="SourceGraphic" in2="o"/></filter></defs><line x1="5" y1="20" x2="90" y2="20" stroke="#334155" stroke-width="2" marker-end="url(#arrow)" filter="url(#shadow)"/></svg>`;
  const result = engine.sanitizeSvg(svg);
  assert.equal(result.ok, true);
  assert.match(result.markup, /<marker id="arrow" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto">/);
  assert.match(result.markup, /marker-end="url\(#arrow\)"/);
  assert.match(result.markup, /<filter id="shadow"/);
  assert.match(result.markup, /stdDeviation="2"/);
  assert.match(result.markup, /filter="url\(#shadow\)"/);
  assert.match(result.markup, /<feColorMatrix|feGaussianBlur/i);
});

test("8. textPath, multiline tspans and math text survive", async () => {
  const engine = await loadBundle();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><defs><path id="p" d="M10 60 Q60 10 110 60"/></defs><text font-family="serif" font-size="14" fill="#111"><tspan x="10" dy="0">Line 1</tspan><tspan x="10" dy="18">f(x) = Σ x² ≤ ∞</tspan><textPath href="#p" startOffset="10%">curve label</textPath></text></svg>`;
  const result = engine.sanitizeSvg(svg);
  assert.equal(result.ok, true);
  assert.match(result.markup, /<tspan x="10" dy="18">f\(x\) = Σ x² ≤ ∞<\/tspan>/);
  assert.match(result.markup, /<textPath href="#p" startOffset="10%">curve label<\/textPath>/);
});

test("9. malformed and unsupported content degrades honestly", async () => {
  const engine = await loadBundle();
  assert.equal(engine.sanitizeSvg("<svg><rect").ok, false);
  const withUnknown = engine.sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg"><bogus/><rect width="4" height="4"/></svg>`);
  assert.equal(withUnknown.ok, true);
  assert.doesNotMatch(withUnknown.markup, /bogus/);
  assert.match(withUnknown.markup, /<rect/);
  assert.equal(engine.sanitizeSvg("<html><body>x</body></html>").ok, false);
});

test("10. malicious scripts, handlers, links and external references are removed", async () => {
  const engine = await loadBundle();
  const dirty = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><script>alert(1)</script><rect width="4" height="4" onclick="alert(1)" onload="alert(1)" fill="#0f0"/><foreignObject><body><img src="x" onerror="alert(1)"/></body></foreignObject><use href="https://evil.test/a.svg#x"/><use href="#missing"/><a href="javascript:alert(1)"><text>x</text></a><text>ok</text></svg>`;
  const result = engine.sanitizeSvg(dirty);
  assert.equal(result.ok, true);
  const markup = result.markup;
  assert.doesNotMatch(markup, /script/i);
  assert.doesNotMatch(markup, /onclick|onload|onerror/i);
  assert.doesNotMatch(markup, /foreignObject/i);
  assert.doesNotMatch(markup, /evil\.test/);
  assert.doesNotMatch(markup, /javascript:/i);
  assert.doesNotMatch(markup, /href="#missing"/);
  assert.match(markup, /<text>ok<\/text>/);
});

test("11. internal <use> references work and unsafe CSS urls are removed", async () => {
  const engine = await loadBundle();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><defs><symbol id="dot"><circle cx="5" cy="5" r="3" fill="#2563eb"/></symbol></defs><use href="#dot" x="2" y="2"/><rect width="4" height="4" style="fill: url(https://evil.test/x); stroke: #000"/></svg>`;
  const result = engine.sanitizeSvg(svg);
  assert.equal(result.ok, true);
  assert.match(result.markup, /<use href="#dot" x="2" y="2"><\/use>/);
  assert.match(result.markup, /<symbol id="dot">/);
  assert.doesNotMatch(result.markup, /evil\.test/);
  assert.doesNotMatch(result.markup, /fill: url/);
  assert.match(result.markup, /stroke: #000/);
});

test("12. SVG detection accepts xml fences, XML prolog and comments", async () => {
  const engine = await loadBundle();
  assert.equal(engine.looksLikeSvg(`<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>`), true);
  assert.equal(engine.looksLikeSvg(`<!-- chart -->\n<svg viewBox="0 0 1 1"></svg>`), true);
  assert.equal(engine.looksLikeSvg(`<div>not svg</div>`), false);
  const normalized = engine.normalizeAssistantMessage("```xml\n<?xml version=\"1.0\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\"><rect width=\"2\" height=\"2\"/></svg>\n```");
  assert.equal(normalized.blocks.some((block) => block.type === "svg"), true, "xml-fenced SVG becomes an SVG block");
  const importedText = "```svg\n<svg xmlns=\"http://www.w3.org/2000/svg\"><circle r=\"2\"/></svg>\n```";
  const imported = engine.normalizeStoredMessage(
    { id: "imp", role: "assistant", text: importedText },
    { id: "imp", role: "assistant", text: importedText },
  );
  assert.equal(imported.blocks.some((block) => block.type === "svg"), true, "imported history uses the same engine");
});

test("13. viewBox-only SVG gets an intrinsic size and keeps aspect ratio", async () => {
  const engine = await loadBundle();
  const result = engine.sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320"><rect width="10" height="10"/></svg>`);
  assert.equal(result.ok, true);
  assert.match(result.markup, /viewBox="0 0 640 320"/);
  assert.match(result.markup, /width="640"/);
  assert.match(result.markup, /height="320"/);
  assert.match(result.markup, /preserveAspectRatio|viewBox/);
});

/* --------------------------- UI and DOM tests --------------------------- */

test("14. NAND gate renders with style block, classes and server-side shapes intact", async () => {
  const engine = await loadBundle();
  await withDom(async () => {
    await mountSvg(engine, NAND);
    const canvas = q(".rich-svg-canvas");
    assert.ok(canvas, "SVG preview canvas exists");
    const svg = canvas.querySelector("svg");
    assert.ok(svg, "SVG preview renders inline");
    assert.equal(svg.getAttribute("viewBox"), "0 0 260 140");
    assert.equal(svg.getAttribute("width"), "260");
    assert.equal(svg.getAttribute("height"), "140");
    const style = canvas.querySelector("style");
    assert.ok(style, "SVG <style> is kept");
    const cssText = style.textContent ?? "";
    assert.match(cssText, /\.gate \{ fill: #e2e8f0; stroke: #1e293b; stroke-width: 2 \}/);
    assert.match(cssText, /\.line \{ stroke: #1e293b; stroke-width: 2; fill: none \}/);
    assert.match(cssText, /\.label \{ font-family: sans-serif; font-size: 16px; fill: #1e293b; text-anchor: middle \}/);
    assert.ok(canvas.querySelector("path.gate"));
    assert.equal(canvas.querySelectorAll("line.line").length, 3);
    assert.ok(canvas.querySelector("circle.bubble"));
    assert.equal(canvas.querySelectorAll("text.label").length, 3);
    assert.equal(canvas.querySelector("text.label")?.textContent, "A");
    assert.equal(canvas.querySelectorAll("text.label")[2]?.textContent, "Y");
    assert.match(cssText, /\[data-neelima-svg="s\d+"\] \.gate/, "CSS selectors are scoped to the SVG root");
  });
});

test("15. Preview, Source, Copy, Save SVG and Expand work and keep the original source", async () => {
  const engine = await loadBundle();
  await withDom(async (dom) => {
    await mountSvg(engine, NAND);
    const root = q(".rich-svg");
    assert.ok(root, "SVG block wraps the preview");
    const sourceButton = button("Source");
    const previewButton = button("Preview");
    assert.ok(sourceButton && previewButton && button("Copy") && button("Save SVG") && button("Expand"));

    sourceButton.click();
    await sleep(30);
    const sourceText = q(".rich-artifact-source code")?.textContent ?? "";
    assert.match(sourceText, /<style>/, "Source shows the original style block");
    assert.match(sourceText, /fill: #e2e8f0/, "Source is not the sanitized copy");
    assert.match(sourceText, /class="gate"/);
    assert.equal(q(".rich-svg-canvas"), null, "source view hides the canvas");

    previewButton.click();
    await sleep(30);
    assert.ok(q(".rich-svg-canvas svg"), "preview returns");

    // Copy uses the original SVG source.
    let copied = "";
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText: async (text) => { copied = text; } },
      configurable: true,
    });
    button("Copy").click();
    await sleep(40);
    assert.match(copied, /<style>/, "Copy copies the original source");

    // Save SVG creates a valid SVG file with the original content.
    let savedBlob = null;
    let savedDownload = "";
    dom.window.URL.createObjectURL = (blob) => { savedBlob = blob; return "blob:svg-test"; };
    dom.window.URL.revokeObjectURL = () => {};
    dom.window.HTMLAnchorElement.prototype.click = function () { savedDownload = this.download; };
    button("Save SVG").click();
    await sleep(40);
    assert.ok(savedBlob, "save creates a blob");
    assert.match(savedDownload, /\.svg$/, "save uses an .svg filename");
    const savedText = await savedBlob.text();
    assert.match(savedText, /<style>/, "saved file keeps original style block");
    assert.match(savedText, /fill: #e2e8f0/);
    assert.doesNotMatch(savedText, /data-neelima-svg/, "saved file is not the scoped render markup");

    // Expand enlarges the view, keeps the same SVG and provides zoom + scroll.
    button("Expand").click();
    await sleep(30);
    assert.ok(q(".rich-svg.is-expanded"), "expanded state is applied");
    assert.ok(q(".rich-svg-zoom"), "zoom controls appear in expanded view");
    assert.equal(q(".rich-svg-zoom-value")?.textContent, "100%");
    button("Reset zoom").click();
    q("[aria-label='Zoom in']").click();
    await sleep(30);
    assert.equal(q(".rich-svg-zoom-value")?.textContent, "125%");
    assert.ok(q(".rich-svg-canvas svg"), "expanded view keeps the SVG");
    q(".rich-svg-canvas").dispatchEvent(new dom.window.Event("scroll"));
    button("Collapse").click();
    await sleep(30);
    assert.equal(q(".rich-svg.is-expanded"), null);
    assert.equal(q(".rich-svg-zoom"), null);
  });
});

test("16. malformed SVG shows an error and keeps the original source available", async () => {
  const engine = await loadBundle();
  await withDom(async () => {
    await mountSvg(engine, "<svg><path d=");
    assert.ok(q(".rich-block-error"), "error note is shown");
    assert.ok(q(".rich-artifact-source code"), "original source is shown");
    assert.equal(q(".rich-svg-canvas"), null, "no unsafe markup is mounted");
  });
});

test("17. SVG browser rendering is theme-neutral and transparent by default", async () => {
  const css = readFileSync(join(uiDir, "src", "rich", "rich.css"), "utf8");
  assert.match(css, /\.rich-svg-canvas \{[^}]*background: var\(--svg-bg, transparent\)/);
  assert.match(css, /\.rich-svg-canvas svg \{[^}]*max-width: 100%; max-height: 360px/);
  assert.doesNotMatch(css, /\.rich-svg-canvas svg \{[^}]*fill:/, "explicit SVG colors are never overridden");
  const engine = await loadBundle();
  const light = engine.sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" fill="#f8fafc" stroke="#0f172a"/></svg>`);
  const dark = engine.sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" fill="#0f172a" stroke="#f8fafc"/></svg>`);
  assert.match(light.markup, /fill="#f8fafc"/);
  assert.match(dark.markup, /fill="#0f172a"/);
});

test("18. two SVG blocks with the same class names get separate CSS scopes", async () => {
  const engine = await loadBundle();
  await withDom(async () => {
    const text = "```svg\n<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><style>.box { fill: #ff0000; }</style><rect class=\"box\" width=\"5\" height=\"5\"/></svg>\n```\n\n```svg\n<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><style>.box { fill: #0000ff; }</style><rect class=\"box\" width=\"5\" height=\"5\"/></svg>\n```";
    const root = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(root);
    mountedRoots.push(root);
    engine.render(engine.h(engine.RichMessage, { text, messageId: "two" }), root);
    await sleep(50);
    const canvases = qa(".rich-svg-canvas");
    assert.equal(canvases.length, 2);
    const scopes = canvases.map((c) => c.querySelector("svg")?.getAttribute("data-neelima-svg"));
    assert.notEqual(scopes[0], scopes[1], "each SVG gets a unique scope id");
    assert.match(canvases[0].querySelector("style")?.textContent ?? "", new RegExp(`\\[data-neelima-svg="${scopes[0]}"\\] \\.box`));
    assert.match(canvases[1].querySelector("style")?.textContent ?? "", new RegExp(`\\[data-neelima-svg="${scopes[1]}"\\] \\.box`));
  });
});
