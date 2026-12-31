// Strict SVG sanitizer. Input is untrusted model/document text. The SVG is
// parsed as XML, rebuilt from an allow-list and serialized again; scripts,
// event handlers, foreignObject, external references and animation elements
// are never copied into the output.
//
// Safe <style> blocks and inline style attributes are kept so CSS classes,
// presentation attributes and inheritance work, but every CSS rule and value
// is validated. Selectors are scoped to the SVG root so CSS cannot leak into
// the app shell, at-rules are dropped, and only internal url(#id) references
// to ids inside the same sanitized SVG are allowed.

const SVG_MAX_CHARS = 200_000;
const SVG_MAX_NODES = 2500;
const SVG_MAX_DEPTH = 48;
const SVG_MAX_CSS_CHARS = 40_000;
const SVG_MAX_CSS_RULES = 400;
const SVG_ROOT_MARKER = "data-neelima-svg";

const ALLOWED_TAGS = new Set([
  "svg", "g", "defs", "symbol", "use", "style", "title", "desc",
  "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "textpath",
  "lineargradient", "radialgradient", "stop", "clippath", "mask", "pattern", "marker",
  "filter", "fegaussianblur", "feoffset", "feblend", "fecolormatrix",
  "fecomponenttransfer", "feflood", "femerge", "femergenode", "femorphology",
  "fefunca", "fefuncr", "fefuncg", "fefuncb", "fedropshadow",
]);

const ALLOWED_ATTRS = new Set([
  // Geometry and structure
  "viewbox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy",
  "r", "rx", "ry", "fx", "fy", "fr", "d", "points", "pathlength", "transform",
  "id", "class", "role", "aria-label", "aria-labelledby", "aria-hidden",
  "preserveaspectratio", "version", "baseprofile", "overflow",
  // Paint and presentation
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-linecap",
  "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset", "stroke-opacity",
  "stroke-miterlimit", "opacity", "color", "color-interpolation",
  "color-interpolation-filters", "paint-order", "vector-effect", "shape-rendering",
  "text-rendering", "overflow", "clip-path", "clip-rule", "mask", "filter",
  "marker-start", "marker-mid", "marker-end", "markerunits",
  // Typography
  "font-family", "font-size", "font-weight", "font-style", "font-variant",
  "font-stretch", "text-anchor", "dominant-baseline", "alignment-baseline",
  "baseline-shift", "dx", "dy", "letter-spacing", "word-spacing", "text-decoration",
  "textlength", "lengthadjust", "writing-mode", "direction", "unicode-bidi",
  // Gradients, patterns, clipping, masks, markers
  "offset", "stop-color", "stop-opacity", "gradientunits", "gradienttransform",
  "spreadmethod", "patternunits", "patterncontentunits", "patterntransform",
  "clippathunits", "maskunits", "maskcontentunits", "markerwidth", "markerheight",
  "refx", "refy", "orient",
  // Text on paths
  "startoffset", "method", "spacing", "side",
  // Filters
  "in", "in2", "result", "stddeviation", "mode", "type", "values", "operator",
  "k1", "k2", "k3", "k4", "slope", "intercept", "amplitude", "exponent",
  "tablevalues", "xchannelselector", "ychannelselector", "basefrequency",
  "numoctaves", "seed", "radius", "edgemode", "preservealpha", "filterunits",
  "primitiveunits", "flood-color", "flood-opacity", "lighting-color",
]);

const TAG_ALIASES: Record<string, string> = {
  lineargradient: "linearGradient",
  radialgradient: "radialGradient",
  clippath: "clipPath",
  textpath: "textPath",
  fegaussianblur: "feGaussianBlur",
  feoffset: "feOffset",
  feblend: "feBlend",
  fecolormatrix: "feColorMatrix",
  fecomponenttransfer: "feComponentTransfer",
  feflood: "feFlood",
  femerge: "feMerge",
  femergenode: "feMergeNode",
  femorphology: "feMorphology",
  fefunca: "feFuncA",
  fefuncr: "feFuncR",
  fefuncg: "feFuncG",
  fefuncb: "feFuncB",
  fedropshadow: "feDropShadow",
};

const ATTR_ALIASES: Record<string, string> = {
  viewbox: "viewBox",
  preserveaspectratio: "preserveAspectRatio",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
  spreadmethod: "spreadMethod",
  patternunits: "patternUnits",
  patterncontentunits: "patternContentUnits",
  patterntransform: "patternTransform",
  clippathunits: "clipPathUnits",
  maskunits: "maskUnits",
  maskcontentunits: "maskContentUnits",
  markerwidth: "markerWidth",
  markerheight: "markerHeight",
  markerunits: "markerUnits",
  refx: "refX",
  refy: "refY",
  pathlength: "pathLength",
  textlength: "textLength",
  lengthadjust: "lengthAdjust",
  startoffset: "startOffset",
  stddeviation: "stdDeviation",
  tablevalues: "tableValues",
  xchannelselector: "xChannelSelector",
  ychannelselector: "yChannelSelector",
  basefrequency: "baseFrequency",
  numoctaves: "numOctaves",
  edgemode: "edgeMode",
  preservealpha: "preserveAlpha",
  filterunits: "filterUnits",
  primitiveunits: "primitiveUnits",
};

const ID_RE = /^[A-Za-z_][\w.-]{0,64}$/;
const CSS_PROP_RE = /^-?[a-z][a-z0-9-]{0,40}$/i;
const BLOCKED_CSS_PROPS = new Set(["behavior", "-moz-binding", "content"]);
const BLOCKED_CSS_VALUE = /(?:expression\s*\(|javascript\s*:|vbscript\s*:|behavior\s*:|-moz-binding|@import|@charset|@namespace|@font-face)/i;
const BLOCKED_SCHEME = /\b(?:https?|ftp|file|data|blob)\s*:/i;

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function stripSvgPreamble(source: string): string {
  return String(source ?? "")
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/^(?:<\?xml[\s\S]*?\?>\s*)+/i, "")
    .replace(/^(?:<!--[\s\S]*?-->\s*)*/g, "")
    .replace(/^<!DOCTYPE[^>\[]*>\s*/i, "")
    .trim();
}

/** Detect whether fence text is an SVG document (allows XML prolog/comments). */
export function looksLikeSvg(source: string): boolean {
  return /^<svg[\s>]/i.test(stripSvgPreamble(source));
}

/**
 * Validate and normalize url(...) references in an attribute value. Only
 * internal url(#id) references to ids inside the same SVG are allowed.
 */
function sanitizeAttrRefs(value: string, ids: Set<string>): string | null {
  if (BLOCKED_SCHEME.test(value)) return null;
  if (/(?:javascript|vbscript)\s*:/i.test(value)) return null;
  if (/(?:expression\s*\(|-moz-binding|behavior\s*:)/i.test(value)) return null;
  let ok = true;
  const cleaned = value.replace(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (_match, _quote, ref: string) => {
    const trimmed = ref.trim();
    const id = trimmed.replace(/^#/, "");
    if (!trimmed.startsWith("#") || !ID_RE.test(id) || !ids.has(id)) {
      ok = false;
      return "";
    }
    return `url(#${id})`;
  });
  const leftover = value.replace(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, " ");
  if (!ok || /url\s*\(/i.test(leftover)) return null;
  return cleaned;
}

function sanitizeCssValue(raw: string, ids: Set<string>): string | null {
  const value = raw.trim();
  if (!value || value.length > 400) return null;
  if (/[<>{};\\&]/.test(value)) return null;
  if (BLOCKED_CSS_VALUE.test(value)) return null;
  if (BLOCKED_SCHEME.test(value)) return null;
  let ok = true;
  const cleaned = value.replace(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (_match, _quote, ref: string) => {
    const trimmed = ref.trim();
    const id = trimmed.replace(/^#/, "");
    if (!trimmed.startsWith("#") || !ID_RE.test(id) || !ids.has(id)) {
      ok = false;
      return "";
    }
    return `url(#${id})`;
  });
  const leftover = value.replace(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, " ");
  if (!ok || /url\s*\(/i.test(leftover)) return null;
  const result = cleaned.replace(/\s*!important\s*$/i, "").trim();
  return result || null;
}

function sanitizeDeclarations(body: string, ids: Set<string>): string {
  const out: string[] = [];
  for (const part of body.split(";")) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    if (!CSS_PROP_RE.test(prop) || BLOCKED_CSS_PROPS.has(prop)) continue;
    if (/^(?:animation|transition)(?:-|$)/.test(prop)) continue;
    const value = sanitizeCssValue(part.slice(colon + 1), ids);
    if (value === null) continue;
    out.push(`${prop}: ${value}`);
  }
  return out.join("; ");
}

/** Validate and scope a selector list to the SVG root marker. */
function scopeSelectorList(header: string, scope: string): string | null {
  if (!header || header.length > 600) return null;
  if (/[{};<@\\&]/.test(header)) return null;
  if (/(?:url\s*\(|expression\s*\(|javascript\s*:)/i.test(header)) return null;
  const parts = header.split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length || parts.length > 80) return null;
  const marker = `[${SVG_ROOT_MARKER}="${scope}"]`;
  const scoped: string[] = [];
  for (const sel of parts) {
    if (sel.length > 300) return null;
    if (/^(?:svg|:root)(?=$|[\s.#:[>+~])/i.test(sel)) {
      scoped.push(sel.replace(/^(?:svg|:root)/i, marker));
    } else if (sel.startsWith(">") || sel.startsWith("+") || sel.startsWith("~")) {
      scoped.push(`${marker} ${sel}`);
    } else {
      scoped.push(`${marker} ${sel}`);
    }
  }
  return scoped.join(", ");
}

/** Keep safe qualified CSS rules only; all at-rules are dropped. */
function sanitizeStyleSheet(css: string, ids: Set<string>, scope: string): string {
  if (!css || css.length > SVG_MAX_CSS_CHARS) return "";
  const text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  if (/[<\\]/.test(text)) return "";
  const rules: string[] = [];
  let i = 0;
  let guard = 0;
  while (i < text.length && rules.length < SVG_MAX_CSS_RULES && guard++ < 5000) {
    while (i < text.length && /\s/.test(text[i])) i += 1;
    if (i >= text.length) break;
    if (text[i] === "}") { i += 1; continue; }
    const brace = text.indexOf("{", i);
    if (brace < 0) break;
    const header = text.slice(i, brace).trim();
    let depth = 1;
    let j = brace + 1;
    while (j < text.length && depth > 0) {
      if (text[j] === "{") depth += 1;
      else if (text[j] === "}") depth -= 1;
      j += 1;
    }
    if (depth !== 0) break;
    const body = text.slice(brace + 1, j - 1);
    i = j;
    if (!header || header.startsWith("@")) continue;
    const selector = scopeSelectorList(header, scope);
    if (!selector) continue;
    const declarations = sanitizeDeclarations(body, ids);
    if (!declarations) continue;
    rules.push(`${selector} { ${declarations} }`);
  }
  return rules.join(" ");
}

function viewBoxSize(value: string | null): { width: string; height: string } | null {
  if (!value) return null;
  const match = /^\s*-?[\d.]+\s*-?[\d.]+\s+([\d.]+)\s+([\d.]+)\s*$/.exec(value);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!(width > 0) || !(height > 0)) return null;
  return { width: match[1], height: match[2] };
}

export interface SvgSanitizeOptions {
  /** Unique scope id for CSS selectors inside this SVG render. */
  scope?: string;
}

export interface SvgSanitizeResult {
  ok: boolean;
  markup?: string;
  error?: string;
}

export function sanitizeSvg(source: string, options: SvgSanitizeOptions = {}): SvgSanitizeResult {
  const input = String(source ?? "").trim();
  if (!input) return { ok: false, error: "The SVG source is empty." };
  if (input.length > SVG_MAX_CHARS) return { ok: false, error: "The SVG is too large to render safely." };
  if (typeof DOMParser === "undefined") return { ok: false, error: "This environment cannot validate SVG." };
  const scope = (options.scope || "1").replace(/[^A-Za-z0-9_-]/g, "") || "1";
  const parseInput = stripSvgPreamble(input);
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(parseInput, "image/svg+xml");
  } catch {
    return { ok: false, error: "The SVG could not be parsed." };
  }
  if (!doc || doc.getElementsByTagName("parsererror").length > 0) {
    return { ok: false, error: "The SVG is malformed and cannot be shown." };
  }
  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== "svg") return { ok: false, error: "The content is not an SVG document." };

  const ids = new Set<string>();
  for (const element of Array.from(doc.getElementsByTagName("*"))) {
    const tag = element.localName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) continue;
    const id = element.getAttribute("id");
    if (id && ID_RE.test(id)) ids.add(id);
  }

  let nodes = 0;
  let truncated = false;
  const rebuild = (element: Element, depth: number): string => {
    const tag = element.localName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (depth > SVG_MAX_DEPTH || nodes >= SVG_MAX_NODES) { truncated = true; return ""; }
    nodes += 1;

    if (tag === "style") {
      const css = sanitizeStyleSheet(element.textContent ?? "", ids, scope);
      return css ? `<style>${css}</style>` : "";
    }

    const outTag = TAG_ALIASES[tag] ?? tag;
    const attrs: string[] = [];
    let hasWidth = false;
    let hasHeight = false;
    for (const attr of Array.from(element.attributes)) {
      const rawName = attr.name;
      const name = rawName.toLowerCase();
      const value = attr.value;
      if (name === "xmlns" || name === "xmlns:xlink") {
        if (depth === 0) attrs.push(`xmlns="http://www.w3.org/2000/svg"`);
        continue;
      }
      if (name === "href" || name === "xlink:href") {
        const trimmed = value.trim();
        if (trimmed.startsWith("#")) {
          const id = trimmed.slice(1);
          if (ID_RE.test(id) && ids.has(id)) attrs.push(`href="#${id}"`);
        }
        continue;
      }
      if (name === "style") {
        const decls = sanitizeDeclarations(value, ids);
        if (decls) attrs.push(`style="${escapeAttr(decls)}"`);
        continue;
      }
      if (name.startsWith("on")) continue;
      if (name.startsWith("data-") && name !== SVG_ROOT_MARKER) continue;
      if (!ALLOWED_ATTRS.has(name)) continue;
      if (name === "id") {
        if (!ID_RE.test(value)) continue;
        attrs.push(`id="${escapeAttr(value)}"`);
        continue;
      }
      if (name === "class") {
        if (!/^[A-Za-z_][\w\s.-]{0,300}$/.test(value.trim())) continue;
        attrs.push(`class="${escapeAttr(value.trim())}"`);
        continue;
      }
      const safeValue = sanitizeAttrRefs(value, ids);
      if (safeValue === null) continue;
      if (tag === "svg" && depth === 0) {
        if (name === "width") hasWidth = true;
        if (name === "height") hasHeight = true;
      }
      const outName = ATTR_ALIASES[name] ?? name;
      attrs.push(`${outName}="${escapeAttr(safeValue)}"`);
    }

    if (depth === 0) {
      attrs.unshift(`${SVG_ROOT_MARKER}="${scope}"`);
      // Give viewBox-only SVGs an intrinsic size so preview and expanded
      // rendering keep the original aspect ratio.
      const size = viewBoxSize(root.getAttribute("viewBox"));
      if (size) {
        if (!hasWidth) attrs.push(`width="${size.width}"`);
        if (!hasHeight) attrs.push(`height="${size.height}"`);
      }
    }

    const children = Array.from(element.childNodes).map((child) => {
      if (child.nodeType === 3 || child.nodeType === 4) return escapeText(child.textContent ?? "");
      if (child.nodeType === 1) return rebuild(child as Element, depth + 1);
      return "";
    }).join("");
    return `<${outTag}${attrs.length ? ` ${attrs.join(" ")}` : ""}>${children}</${outTag}>`;
  };

  const markup = rebuild(root, 0);
  if (!markup) return { ok: false, error: "The SVG contains no safe drawable elements." };
  return { ok: true, markup, ...(truncated ? { error: "The SVG was shortened because it is too complex." } : {}) } as SvgSanitizeResult;
}
