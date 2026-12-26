/** HTML sanitising for rendered Word documents. The allow-list is intentionally
 *  small: only document structure and formatting tags survive, only data:
 *  images are kept, and links lose their target so a document cannot navigate
 *  the app or load a remote resource. */

const ALLOWED_TAGS = new Set([
  "p", "div", "br", "hr", "span", "strong", "b", "em", "i", "u", "s", "del", "ins",
  "sub", "sup", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "table",
  "thead", "tbody", "tfoot", "tr", "td", "th", "caption", "blockquote", "pre",
  "code", "img",
]);
const DROP_TAGS = new Set([
  "script", "style", "iframe", "object", "embed", "link", "meta", "base", "form",
  "input", "button", "textarea", "select", "option", "svg", "math", "template",
  "audio", "video", "source", "canvas", "applet", "frame", "frameset",
]);

export function sanitizeDocxHtml(html: string): string {
  const parser = new DOMParser();
  const source = parser.parseFromString(`<body>${html}</body>`, "text/html");
  const target = globalThis.document.createElement("div");

  const copy = (from: Node, into: Node) => {
    for (const node of Array.from(from.childNodes)) {
      if (node.nodeType === 3) {
        into.appendChild(globalThis.document.createTextNode(node.textContent ?? ""));
        continue;
      }
      if (node.nodeType !== 1) continue;
      const element = node as Element;
      const tag = (element.localName || element.tagName).toLowerCase();
      if (DROP_TAGS.has(tag)) continue;
      if (!ALLOWED_TAGS.has(tag)) {
        // Links keep their text but not their target; unknown tags unwrap.
        copy(element, into);
        continue;
      }
      const clean = globalThis.document.createElement(tag === "a" ? "span" : tag);
      if (tag === "img") {
        const src = element.getAttribute("src") ?? "";
        if (!/^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(src)) continue;
        clean.setAttribute("src", src);
        const alt = element.getAttribute("alt");
        if (alt) clean.setAttribute("alt", alt.slice(0, 300));
      } else if (tag === "td" || tag === "th") {
        const colspan = Number(element.getAttribute("colspan"));
        const rowspan = Number(element.getAttribute("rowspan"));
        if (Number.isFinite(colspan) && colspan > 1 && colspan <= 50) clean.setAttribute("colspan", String(Math.floor(colspan)));
        if (Number.isFinite(rowspan) && rowspan > 1 && rowspan <= 500) clean.setAttribute("rowspan", String(Math.floor(rowspan)));
        const align = element.getAttribute("align");
        if (align === "left" || align === "center" || align === "right") clean.setAttribute("data-align", align);
      } else if (tag === "ol") {
        const start = Number(element.getAttribute("start"));
        if (Number.isFinite(start) && start > 1 && start < 10_000) clean.setAttribute("start", String(Math.floor(start)));
      }
      copy(element, clean);
      into.appendChild(clean);
    }
  };
  copy(source.body, target);
  return target.innerHTML;
}

/** Put every rendered table in a horizontal scroll wrapper so wide Word,
 *  RTF and ODT tables never widen or clip the document card. */
export function wrapTables(root: ParentNode): void {
  const doc = globalThis.document;
  if (!doc) return;
  for (const table of Array.from(root.querySelectorAll("table"))) {
    const parent = table.parentElement;
    if (parent && parent.classList.contains("study-table-scroll")) continue;
    const wrapper = doc.createElement("div");
    wrapper.className = "study-table-scroll";
    table.replaceWith(wrapper);
    wrapper.appendChild(table);
  }
}
