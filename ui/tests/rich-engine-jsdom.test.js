// Unified Chat Rendering Engine tests (ui/src/rich).
// Covers: message normalization for every supported content type, SVG
// sanitization, sandboxed HTML artifacts, the highlighter, link cards,
// streaming stability and the shared lightbox. Bundles the real engine with
// esbuild (Tauri stubbed) and mounts it in jsdom, like chat-jsdom.test.js.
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
const outdir = join(uiDir, "..", ".tmp", "rich-engine");
const outfile = join(outdir, "bundle.cjs");

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__richStub = g.__richStub ?? { calls: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    g.__richStub.calls.push({ name: String(prop), args });
    return Promise.resolve(null);
  },
});
export const listen = () => Promise.resolve(() => {});
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
// jsdom + node test runs must flush effects synchronously or the lightbox
// host never registers its event listener.
options.requestAnimationFrame = (fn) => fn();
export { RichMessage, ImageLightboxHost, openLightbox, copyText } from "./src/rich/RichMessage.tsx";
export { normalizeAssistantMessage, normalizeUserMessage, normalizeStoredMessage, safeUrl, RICH_SCHEMA_VERSION } from "./src/rich/types.ts";
export { sanitizeSvg } from "./src/rich/sanitize.ts";
export { highlightCode, isHighlightable } from "./src/rich/highlight.ts";
export { h, render } from "preact";
`;

let bundleMod = null;
async function loadEngine() {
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
    plugins: [tauriStub],
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const key of [
    "document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement",
    "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "URL", "Blob",
    "DOMParser", "XMLSerializer",
  ]) {
    try {
      previous[key] = globalThis[key];
      globalThis[key] = dom.window[key];
    } catch {
      previous[key] = undefined;
    }
  }
  globalThis.window = dom.window;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  const roots = [];
  try {
    await run({
      dom,
      mount: (element) => {
        const root = dom.window.document.createElement("div");
        dom.window.document.body.appendChild(root);
        roots.push(root);
        bundleMod.render(element, root);
        return root;
      },
      doc: () => dom.window.document,
    });
  } finally {
    for (const root of roots) {
      try { bundleMod.render(null, root); } catch { /* detached */ }
      root.remove();
    }
    dom.window.document.body.innerHTML = "";
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

/* ------------------------------ pure logic ------------------------------ */

test("highlighter covers common languages and never throws", async () => {
  const engine = await loadEngine();
  const js = engine.highlightCode("const answer = 42; // final\nfunction call() { return \"ok\" }", "ts");
  const kinds = new Set(js.map((token) => token.type));
  assert.ok(kinds.has("kw"), "const is a keyword");
  assert.ok(kinds.has("num"), "42 is a number");
  assert.ok(kinds.has("str"), "strings are tokenized");
  assert.ok(kinds.has("com"), "// comments are tokenized");
  assert.ok(kinds.has("fn"), "call() is a function call");
  assert.equal(
    js.map((token) => token.text).join(""),
    "const answer = 42; // final\nfunction call() { return \"ok\" }",
    "tokenization preserves the source exactly",
  );
  assert.ok(engine.isHighlightable("python"));
  assert.ok(engine.isHighlightable("rust"));
  assert.ok(!engine.isHighlightable("html"), "html stays plain (no bogus tokens)");
  const plain = engine.highlightCode("anything <script>", "unknown-lang");
  assert.equal(plain.length, 1);
  assert.equal(plain[0].type, "plain");
  assert.equal(engine.highlightCode("", "js").length, 0);
  const oversized = engine.highlightCode("x".repeat(150_000), "js");
  assert.equal(oversized.length, 1, "oversized input degrades to plain");
  // Pathological input cannot spin the scanner and must survive intact.
  const weird = engine.highlightCode("$$((!!>>>{}{}", "js");
  assert.equal(weird.map((t) => t.text).join(""), "$$((!!>>>{}{}");
});

test("normalization maps every supported content type", async () => {
  const engine = await loadEngine();
  const message = engine.normalizeAssistantMessage([
    "# Title",
    "",
    "Paragraph with $x^2$ inline math.",
    "",
    "$$\\frac{1}{2}$$",
    "",
    "```svg",
    "<svg xmlns='http://www.w3.org/2000/svg'><circle r='8'/></svg>",
    "```",
    "",
    "```html-artifact",
    "<button onclick='x()'>Go</button>",
    "```",
    "",
    "```chart",
    "{\"type\":\"bar\",\"values\":[1,2,3]}",
    "```",
    "",
    "```math",
    "E = mc^2",
    "```",
    "",
    "```json",
    "{\"a\":1}",
    "```",
    "",
    "| h1 | h2 |",
    "| --- | --- |",
    "| a | b |",
    "",
    "https://example.com/standalone",
  ].join("\n"), { messageId: "m1" });

  assert.equal(message.schemaVersion, engine.RICH_SCHEMA_VERSION);
  assert.equal(message.id, "m1");
  const types = message.blocks.map((block) => block.type);
  assert.ok(types.includes("math"), "display math block");
  assert.ok(types.includes("svg"), "svg fence block");
  assert.ok(types.includes("html-artifact"), "html artifact fence block");
  assert.ok(types.includes("chart"), "chart fence block");
  assert.ok(types.includes("code"), "plain code fence block");
  assert.ok(
    types.includes("table") || message.blocks.some(
      (block) => block.type === "markdown" && block.ast && block.ast.type === "table",
    ),
    "table renders (as a rich table block or a markdown-table ast)",
  );
  assert.ok(types.includes("link"), "standalone URL becomes a link card");
  assert.ok(types.filter((t) => t === "math").length >= 2, "inline + display math both render");
  assert.equal(
    message.blocks.every((block) => typeof block.id === "string" && block.id.length > 0),
    true,
    "all blocks have stable ids",
  );
});

test("block ids are deterministic so streaming stays stable", async () => {
  const engine = await loadEngine();
  const text = "# Heading\n\nParagraph one.\n\n```js\nconst a = 1;\n```";
  const first = engine.normalizeAssistantMessage(text, { messageId: "s1" });
  const second = engine.normalizeAssistantMessage(text, { messageId: "s1" });
  assert.deepEqual(first.blocks.map((b) => b.id), second.blocks.map((b) => b.id),
    "identical content yields identical ids (React/Preact key stability)");
  // A streaming tail only APPENDS blocks: earlier blocks keep their ids.
  const partial = engine.normalizeAssistantMessage(text + "\n\nMore ", { messageId: "s1" });
  const grown = engine.normalizeAssistantMessage(text + "\n\nMore text.", { messageId: "s1" });
  const shared = first.blocks.map((b) => b.id);
  assert.deepEqual(partial.blocks.slice(0, shared.length).map((b) => b.id), shared,
    "earlier blocks keep their ids while the tail grows");
  assert.equal(grown.blocks.length, partial.blocks.length, "no duplicate block is appended");
});

test("safeUrl allow-list", async () => {
  const engine = await loadEngine();
  assert.equal(engine.safeUrl("https://example.com/x"), "https://example.com/x");
  assert.equal(engine.safeUrl("javascript:alert(1)"), null);
  assert.equal(engine.safeUrl("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
  assert.equal(engine.safeUrl("data:text/html;base64,PHNjcmlwdD4="), null, "non-image data URLs are refused");
  assert.equal(engine.safeUrl("file:///etc/passwd"), null);
  assert.equal(engine.safeUrl(undefined), null);
});

test("SVG sanitizer strips scripts, handlers and external references", async () => {
  const engine = await loadEngine();
  // sanitizeSvg needs DOMParser (browser/webview environment), so it runs
  // inside jsdom; the refuse-early paths below run everywhere.
  await withDom(async () => {
    const dirty = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="10" height="10">
      <script>alert(1)</script>
      <circle r="8" onclick="alert(1)" onload="alert(1)" fill="#22c07d"/>
      <a xlink:href="https://evil.example"><text>go</text></a>
      <image href="https://evil.example/x.png"/>
      <foreignObject><body><img src="x" onerror="alert(1)" /></body></foreignObject>
      <use href="https://evil.example/svg#x"/>
    </svg>`;
    const result = engine.sanitizeSvg(dirty);
    assert.equal(result.ok, true, "a mostly-safe svg still renders");
    const clean = result.markup ?? "";
    assert.doesNotMatch(clean, /script/i);
    assert.doesNotMatch(clean, /onclick/i);
    assert.doesNotMatch(clean, /onload/i);
    assert.doesNotMatch(clean, /evil\.example/);
    assert.doesNotMatch(clean, /foreignObject/i);
    assert.match(clean, /circle/i, "safe shapes survive");
    assert.match(clean, /#22c07d/, "safe attributes survive");
    const malformed = engine.sanitizeSvg("<svg><circle");
    assert.equal(malformed.ok, false);
    assert.ok(malformed.error);
    assert.equal(engine.sanitizeSvg("").ok, false, "empty svg refused");
    assert.equal(engine.sanitizeSvg("<html><body>x</body></html>").ok, false, "non-svg documents refused");
  });
});

test("imported conversations normalize through the same engine", async () => {
  const engine = await loadEngine();
  // An archive row that only carries plain text must normalize exactly like
  // a live assistant reply — no special-casing on the import path.
  const archivedText = "## Imported\n\n```python\nprint('hi')\n```";
  const historical = engine.normalizeStoredMessage(
    { id: "imp-1", role: "assistant", text: archivedText },
    { id: "imp-1", role: "assistant", text: archivedText },
  );
  assert.equal(historical.role, "assistant");
  assert.equal(
    historical.blocks.some((block) => block.type === "code" && block.text.trim() === "print('hi')"),
    true,
    "fenced code survives the import normalization",
  );
  const user = engine.normalizeStoredMessage(null, { id: "u1", role: "user", text: "hello" });
  assert.equal(user.role, "user");
});

/* -------------------------------- jsdom --------------------------------- */

test("the engine renders sandboxed HTML, sanitized SVG, link cards and the lightbox", async () => {
  const engine = await loadEngine();
  await withDom(async ({ dom, mount, doc }) => {
    const { h } = engine;

    // HTML artifact: renders inside a sandboxed iframe (Preview/Source modes).
    const artifactHost = mount(h(engine.RichMessage, {
      text: "```html-artifact\n<p>hi</p>\n```",
      messageId: "ha1",
    }));
    const frame = artifactHost.querySelector("iframe.rich-html-frame");
    assert.ok(frame, "html artifact renders in an iframe");
    assert.equal(frame.getAttribute("sandbox"), "", "default mode is fully sandboxed (no scripts)");
    assert.match(frame.getAttribute("srcdoc") ?? "", /Content-Security-Policy/, "the frame carries its own CSP");
    assert.doesNotMatch(
      frame.getAttribute("srcdoc") ?? "",
      /__TAURI_INTERNALS__/,
      "static mode never includes the internals guard script",
    );
    const sourceButton = [...artifactHost.querySelectorAll("button")].find((b) => b.textContent === "Source");
    assert.ok(sourceButton, "artifact offers Preview/Source switching");
    sourceButton.click();
    await sleep(30);
    assert.match(
      artifactHost.querySelector(".rich-artifact-source")?.textContent ?? "",
      /<p>hi<\/p>/,
      "source mode shows the HTML",
    );

    // SVG block: sanitized before render, never executed.
    const svgHost = mount(h(engine.RichMessage, {
      text: "```svg\n<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script><rect width='4' height='4'/></svg>\n```",
      messageId: "sv1",
    }));
    assert.equal(svgHost.querySelector("script"), null, "svg scripts never enter the DOM");
    assert.ok(svgHost.querySelector(".rich-svg-canvas svg rect"), "sanitized shapes render");

    // Link card: renders without fetching; metadata loads on explicit action.
    const linkHost = mount(h(engine.RichMessage, { text: "https://example.com/post", messageId: "lk1" }));
    const card = linkHost.querySelector(".rich-link-card");
    assert.ok(card, "standalone URL becomes a link card");
    assert.match(card.textContent ?? "", /example\.com/);
    const loadButton = [...card.querySelectorAll("button")].find((b) => b.textContent === "Load preview");
    assert.ok(loadButton, "preview metadata loads on explicit user action only");

    // Streaming: caret renders for partial content.
    const streamHost = mount(h(engine.RichMessage, { text: "Working on it…", messageId: "st1", streaming: true }));
    assert.ok(streamHost.querySelector(".rich-stream-caret"), "streaming shows the caret");

    // Oversized content degrades to text instead of freezing the renderer.
    const bigHost = mount(h(engine.RichMessage, { text: "x".repeat(210_000), messageId: "big1" }));
    assert.match(bigHost.textContent ?? "", /^x+$/, "oversized messages render as raw text");

    // The shared lightbox opens on the dispatched event and Escape closes it.
    mount(h(engine.ImageLightboxHost, {}));
    engine.openLightbox([{ src: "data:image/png;base64,iVBORw0KGgo=", alt: "sample" }], 0);
    await sleep(30);
    const lightbox = doc().querySelector(".rich-lightbox");
    assert.ok(lightbox, "the shared lightbox opens");
    assert.match(lightbox.getAttribute("aria-label") ?? "", /sample/);
    doc().dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await sleep(30);
    assert.equal(doc().querySelector(".rich-lightbox"), null, "Escape closes the lightbox");
  });
});

// v1.1.0 image galleries: runs of consecutive images in one message render as
// a gallery grid, and clicking a thumb opens the lightbox with the WHOLE run
// (arrow keys then navigate every image of the group). Single images and
// remote/broken references keep their plain, honest treatments.
test("v1.1.0 image galleries group consecutive images and drive the shared lightbox", async () => {
  const engine = await loadEngine();
  await withDom(async ({ dom, mount, doc }) => {
    const { h } = engine;
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

    // Three consecutive markdown images become one gallery.
    const galleryHost = mount(h(engine.RichMessage, {
      text: `Here are three views.\n\n![view one](${png})\n\n![view two](${png})\n\n![view three](${png})\n\nDone.`,
      messageId: "gal1",
    }));
    const gallery = galleryHost.querySelector(".rich-image-gallery");
    assert.ok(gallery, "a run of three images renders as a gallery");
    assert.equal(gallery.getAttribute("aria-label"), "Image gallery, 3 images");
    const thumbs = [...gallery.querySelectorAll(".rich-image-gallery-item")];
    assert.equal(thumbs.length, 3, "one gallery thumb per image");
    assert.ok(gallery.querySelector(".rich-image-gallery-count"), "gallery announces its count");

    mount(h(engine.ImageLightboxHost, {}));
    thumbs[1].click();
    await sleep(30);
    const lightbox = doc().querySelector(".rich-lightbox");
    assert.ok(lightbox, "clicking the second thumb opens the lightbox");
    const state = JSON.parse(lightbox.getAttribute("data-lightbox-state") ?? "null");
    assert.equal(state?.images?.length, 3, "the lightbox holds the whole run, not one image");
    assert.equal(state?.index, 1, "the lightbox opens at the clicked index");
    doc().dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await sleep(30);
    assert.equal(doc().querySelector(".rich-lightbox"), null);

    // A single image stays a plain figure — no gallery chrome.
    const singleHost = mount(h(engine.RichMessage, { text: `![only](${png})`, messageId: "gal2" }));
    assert.equal(singleHost.querySelector(".rich-image-gallery"), null, "single images do not gallery");
    assert.ok(singleHost.querySelector(".rich-image-card, .rich-inline-image, .rich-image-btn"), "single image still renders");

    // Text between images breaks the run: no gallery across prose.
    const splitHost = mount(h(engine.RichMessage, { text: `![a](${png})\n\nSome prose between.\n\n![b](${png})`, messageId: "gal3" }));
    assert.equal(splitHost.querySelector(".rich-image-gallery"), null, "prose separates images");
    assert.ok(splitHost.querySelectorAll(".rich-image-btn, .rich-inline-image").length >= 2, "both images still render individually");
  });
});
