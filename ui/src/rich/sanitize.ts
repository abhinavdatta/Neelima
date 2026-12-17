// Strict SVG sanitizer. Input is untrusted model/document text. The SVG is
// parsed as XML, rebuilt from an allow-list and serialized again; scripts,
// event handlers, foreignObject, external references and animation elements
// are never copied into the output.

const SVG_MAX_CHARS = 200_000;
const SVG_MAX_NODES = 2500;
const SVG_MAX_DEPTH = 48;

const ALLOWED_TAGS = new Set([
  "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "defs", "lineargradient", "radialgradient", "stop", "clippath",
  "mask", "marker", "pattern", "title", "desc", "symbol", "use", "filter",
  "fegaussianblur", "feoffset", "feblend", "fecolormatrix", "fecomponenttransfer",
  "feflood", "femerge", "femergenode", "femorphology", "fefunca", "fefuncr",
  "fefuncg", "fefuncb",
]);

const ALLOWED_ATTRS = new Set([
  "viewbox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy",
  "r", "rx", "ry", "d", "points", "fill", "fill-opacity", "fill-rule", "stroke",
  "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray",
  "stroke-dashoffset", "stroke-opacity", "opacity", "transform", "font-size",
  "font-family", "font-weight", "font-style", "text-anchor", "dominant-baseline",
  "dx", "dy", "letter-spacing", "id", "class", "offset", "stop-color",
  "stop-opacity", "gradientunits", "gradienttransform", "patternunits",
  "patterntransform", "clippathunits", "maskunits", "markerwidth", "markerheight",
  "refx", "refy", "orient", "preserveaspectratio", "role", "aria-label",
  "aria-labelledby", "aria-hidden",
]);

const TAG_ALIASES: Record<string, string> = {
  lineargradient: "linearGradient",
  radialgradient: "radialGradient",
  clippath: "clipPath",
  fegaussianblur: "feGaussianBlur",
  feoffset: "feOffset",
  febllend: "feBlend",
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
  viewbox: "viewBox",
};

const ATTR_ALIASES: Record<string, string> = {
  viewbox: "viewBox",
  preserveaspectratio: "preserveAspectRatio",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
  patternunits: "patternUnits",
  patterntransform: "patternTransform",
  clippathunits: "clipPathUnits",
  maskunits: "maskUnits",
  markerwidth: "markerWidth",
  markerheight: "markerHeight",
  refx: "refX",
  refy: "refY",
};

const SAFE_STYLE = /^(?!.*(?:expression\s*\(|javascript:|@import|behavior\s*:|-moz-binding|url\s*\(\s*['"]?\s*(?!#))).{0,600}$/is;

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export interface SvgSanitizeResult {
  ok: boolean;
  markup?: string;
  error?: string;
}

export function sanitizeSvg(source: string): SvgSanitizeResult {
  const input = String(source ?? "").trim();
  if (!input) return { ok: false, error: "The SVG source is empty." };
  if (input.length > SVG_MAX_CHARS) return { ok: false, error: "The SVG is too large to render safely." };
  if (typeof DOMParser === "undefined") return { ok: false, error: "This environment cannot validate SVG." };
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(input, "image/svg+xml");
  } catch {
    return { ok: false, error: "The SVG could not be parsed." };
  }
  if (!doc || doc.getElementsByTagName("parsererror").length > 0) {
    return { ok: false, error: "The SVG is malformed and cannot be shown." };
  }
  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== "svg") return { ok: false, error: "The content is not an SVG document." };

  let nodes = 0;
  let truncated = false;
  const rebuild = (element: Element, depth: number): string => {
    const tag = element.localName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (depth > SVG_MAX_DEPTH || nodes >= SVG_MAX_NODES) { truncated = true; return ""; }
    nodes += 1;
    const outTag = TAG_ALIASES[tag] ?? tag;
    const attrs: string[] = [];
    for (const attr of Array.from(element.attributes)) {
      const rawName = attr.name;
      const name = rawName.toLowerCase();
      const value = attr.value;
      if (name === "xmlns" || name === "xmlns:xlink") {
        if (depth === 0) attrs.push(`xmlns="http://www.w3.org/2000/svg"`);
        continue;
      }
      if (name === "href" || name === "xlink:href") {
        if (value.trim().startsWith("#")) attrs.push(`href="${escapeAttr(value.trim())}"`);
        continue;
      }
      if (name === "style") {
        if (SAFE_STYLE.test(value)) attrs.push(`style="${escapeAttr(value)}"`);
        continue;
      }
      if (name.startsWith("on")) continue;
      if (!ALLOWED_ATTRS.has(name)) continue;
      let safeValue = value;
      if (/(?:javascript:|data:text\/html|vbscript:|expression\s*\()/i.test(safeValue)) continue;
      if (/(?:href|url)/i.test(name) && /https?:/i.test(safeValue)) continue;
      const outName = rawName === "viewBox" ? "viewBox" : (ATTR_ALIASES[name] ?? name);
      attrs.push(`${outName}="${escapeAttr(safeValue)}"`);
    }
    const children = Array.from(element.childNodes).map((child) => {
      if (child.nodeType === 3) return escapeText(child.textContent ?? "");
      if (child.nodeType === 1) return rebuild(child as Element, depth + 1);
      return "";
    }).join("");
    return `<${outTag}${attrs.length ? ` ${attrs.join(" ")}` : ""}>${children}</${outTag}>`;
  };
  const markup = rebuild(root, 0);
  if (!markup) return { ok: false, error: "The SVG contains no safe drawable elements." };
  return { ok: true, markup, ...(truncated ? { error: "The SVG was shortened because it is too complex." } : {}) } as SvgSanitizeResult;
}
