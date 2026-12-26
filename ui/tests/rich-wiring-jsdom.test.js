// Rich-content wiring tests: the shared renderer (ui/src/rich) must render
// sanitized SVG, safe HTML artifacts, protected links and gallery lightboxes
// inside chat surfaces. Mounted in jsdom like chat-jsdom.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "rich-wiring");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const mountedRoots = [];

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { RichMessage, ImageLightboxHost, openLightbox } from "./src/rich/RichMessage.tsx";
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

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const key of ["document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement", "KeyboardEvent", "Image", "DOMParser", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    try {
      previous[key] = globalThis[key];
      globalThis[key] = dom.window[key];
    } catch {
      previous[key] = undefined;
    }
  }
  globalThis.window = dom.window;
  dom.window.Element.prototype.scrollIntoView = () => {};
  try {
    await run(dom);
  } finally {
    for (const root of mountedRoots.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* already detached */ }
      root.remove();
    }
    await sleep(20);
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

async function mount(bundle, node) {
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  mountedRoots.push(root);
  bundle.render(node, root);
  await sleep(40);
  return root;
}

const assistantText = (bundle, text) => bundle.h(bundle.RichMessage, { text, messageId: "m1" });

test("SVG blocks render sanitized markup and never keep scripts or outer links", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const svg = [
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'>",
      "<circle cx='10' cy='10' r='8' fill='#10b981' />",
      "<script>alert(1)</script>",
      "<circle onclick='alert(1)' cx='2' cy='2' r='1' />",
      "<a href='https://evil.test'><rect width='4' height='4' /></a>",
      "</svg>",
    ].join("");
    await mount(bundle, assistantText(bundle, "```svg\n" + svg + "\n```"));

    const canvas = q(".rich-svg-canvas");
    assert.ok(canvas, "sanitized SVG renders inline");
    const circle = canvas?.querySelector("circle");
    assert.ok(circle, "drawable shapes survive sanitization");
    assert.equal(canvas?.querySelector("script"), null, "script elements are stripped");
    assert.equal(canvas?.querySelector("a"), null, "external hyperlinks are stripped");
    assert.equal(canvas?.querySelector("circle")?.getAttribute("onclick") ?? "", "", "event handlers are stripped");
    assert.equal(qa(".rich-artifact-actions button").some((b) => b.textContent === "Save SVG"), true, "save-as-SVG action exists");
    assert.equal(qa(".rich-artifact-actions button").some((b) => b.textContent === "Save PNG"), true, "PNG export action exists");
    assert.ok(button("Copy SVG"), "copy-source action exists");
  });
});

test("malformed SVG degrades to an error note plus the original source", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mount(bundle, assistantText(bundle, "```svg\n<svg><path d=</svg>\n```"));
    assert.ok(q(".rich-block-error"), "malformed SVG shows an error note");
    assert.ok(q(".rich-artifact-source code"), "the raw source stays copyable");
    assert.equal(q(".rich-svg-canvas"), null, "nothing unsafe is mounted");
  });
});

function button(label) {
  return qa("button").find((b) => b.textContent === label) ?? null;
}

test("HTML artifacts render in a sandboxed static frame with their own CSP", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mount(bundle, assistantText(bundle, "```html-artifact\n<b>hello</b><script>alert(1)</script>\n```"));
    const frame = q("iframe.rich-html-frame");
    assert.ok(frame, "artifact preview is an iframe");
    assert.equal(frame?.getAttribute("sandbox"), "", "static preview keeps the sandbox without allow-scripts");
    const srcdoc = frame?.getAttribute("srcdoc") ?? "";
    assert.match(srcdoc, /script-src 'none'/, "the frame document carries a no-script CSP");
    assert.match(srcdoc, /connect-src 'none'/, "the frame cannot reach the network");
    assert.ok(button("Source"), "source view toggle exists");
    assert.ok(button("Save HTML"), "save action exists");
    assert.ok(button("Copy HTML"), "copy action exists");
  });
});

test("javascript: links are blocked and https links carry rel protection", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mount(bundle, assistantText(bundle, "[bad](javascript:alert(1)) and [good](https://example.test/ok)"));
    const blocked = q(".rich-link-blocked");
    assert.ok(blocked, "unsafe destinations render as blocked text");
    assert.equal(q(".msg-text a[href^='javascript:']"), null, "no javascript: anchor is ever created");
    const good = q("a.rich-link[href='https://example.test/ok']");
    assert.ok(good, "https links render as anchors");
    assert.match(good?.getAttribute("rel") ?? "", /noopener noreferrer/);
  });
});

test("inline math renders as accessible markup, not LaTeX source", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    await mount(bundle, assistantText(bundle, "Energy is $E=mc^2$ indeed."));
    const math = q(".rich-math");
    assert.ok(math, "inline math block exists");
    assert.equal(math?.getAttribute("role"), "math");
    assert.equal(math?.querySelector("sup")?.textContent, "2", "superscripts render as sup elements");
    assert.match(math?.textContent ?? "", /E=mc/);
  });
});

test("message image groups open one lightbox with keyboard navigation", async () => {
  await withDom(async (dom) => {
    const bundle = await loadBundle();
    const dot = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
    const message = {
      schemaVersion: 1,
      id: "m1",
      role: "assistant",
      source: "assistant",
      blocks: [
        { id: "i1", type: "image", source: "assistant", status: "ready", src: dot, alt: "First" },
        { id: "i2", type: "image", source: "assistant", status: "ready", src: dot, alt: "Second" },
      ],
    };
    const host = bundle.h(bundle.ImageLightboxHost, {});
    const view = bundle.h(bundle.RichMessage, { message });
    const root = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(root);
    mountedRoots.push(root);
    bundle.render(bundle.h("div", null, view, host), root);
    await sleep(60);

    const buttons = qa(".rich-image-btn");
    assert.equal(buttons.length, 2, "both image blocks render");
    buttons[0].click();
    await sleep(60);
    assert.ok(q(".rich-lightbox"), "lightbox opens");
    assert.equal(q(".rich-lightbox-count")?.textContent, "1 / 2", "the lightbox counts the whole message gallery");

    const press = (key) => dom.window.document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    press("ArrowRight");
    await sleep(60);
    assert.equal(q(".rich-lightbox-count")?.textContent, "2 / 2", "arrow keys move through the gallery");
    press("Escape");
    await sleep(60);
    assert.equal(q(".rich-lightbox"), null, "Escape closes the viewer");
  });
});

test("data-URL images render as real images; error blocks degrade gracefully", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    const dot = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    const message = {
      schemaVersion: 1,
      id: "m2",
      role: "assistant",
      source: "assistant",
      blocks: [
        { id: "ok", type: "image", source: "assistant", status: "ready", src: dot, alt: "Pixel" },
        { id: "broken", type: "image", source: "assistant", status: "error", error: "This image reference is not available.", alt: "Gone" },
      ],
    };
    await mount(bundle, bundle.h(bundle.RichMessage, { message }));
    assert.equal(qa(".rich-image-card img").length, 1, "the ready data-URL image renders an img element");
    assert.ok(q(".rich-image-error-card"), "the failed block shows an explain card");
    assert.match(q(".rich-image-error-card")?.textContent ?? "", /Gone/);
  });
});
