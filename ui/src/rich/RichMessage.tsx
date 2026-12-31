// Shared rich renderer for Main Chat, provider chat surfaces and Study Mode.
// It renders only normalized blocks; untrusted text is always rendered as
// Preact text nodes. SVG goes through sanitizeSvg. HTML artifacts only run in
// a sandboxed iframe with its own restrictive CSP, never in the parent page.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ComponentChildren, JSX } from "preact";
import type { InlineNode, MarkdownBlock, MarkdownAlign } from "../chatMarkdown";
import {
  isRemoteImageUrl,
  normalizeAssistantMessage,
  normalizeStoredMessage,
  normalizeUserMessage,
  safeUrl,
  type ChartSpec,
  type NormalizedMessage,
  type RichBlock,
  type RichHtmlArtifactBlock,
  type RichImageBlock,
  type RichLinkBlock,
  type RichSvgBlock,
  type RichTableBlock,
  type RichChartBlock,
} from "./types";
import { sanitizeSvg } from "./sanitize";
import { highlightCode } from "./highlight";
import { cmd } from "../tauri";
import { Icon } from "../components/Icon";

export interface RichMessageProps {
  text?: string;
  message?: NormalizedMessage;
  messageId?: string;
  conversationId?: string;
  source?: NormalizedMessage["source"];
  images?: string[];
  role?: "user" | "assistant";
  streaming?: boolean;
  class?: string;
}

export function RichMessage(props: RichMessageProps) {
  const message = useMemo(() => {
    if (props.message) return normalizeStoredMessage(props.message);
    const id = props.messageId || `rich-${hashText(props.text ?? "")}`;
    if (props.role === "user" || props.images?.length) {
      return normalizeUserMessage(props.text ?? "", props.images ?? [], { messageId: id, conversationId: props.conversationId });
    }
    return normalizeAssistantMessage(props.text ?? "", { messageId: id, conversationId: props.conversationId, source: props.source ?? "assistant" });
  }, [props.message, props.text, props.images, props.messageId, props.conversationId, props.role, props.source]);
  return (
    <div class={`rich-message ${props.class ?? ""}`} data-rich-schema={message.schemaVersion} data-message-id={message.id}>
      {groupImageRuns(message.blocks).map((node) => "kind" in node && node.kind === "gallery"
        ? <RichImageGalleryView key={node.id} images={node.images} />
        : <RichBlockView key={(node as RichBlock).id} block={node as RichBlock} streaming={props.streaming} />)}
      {props.streaming && <span class="rich-stream-caret" aria-hidden="true" />}
    </div>
  );
}

/** A run of two or more consecutive image blocks in one message renders as a
 *  bounded gallery grid, and the lightbox opens with the whole run so the
 *  arrow keys navigate every image in the group (v1.1.0 image galleries).
 *  Markdown paragraphs that are exactly one loadable image count as image
 *  blocks too, so `![a](…) ![b](…)` sequences group the same way. */
interface RichImageGalleryGroup { kind: "gallery"; id: string; images: RichImageBlock[] }
type RichRenderNode = RichBlock | RichImageGalleryGroup;

function soleMarkdownImage(block: RichBlock): RichImageBlock | null {
  if (block.type !== "markdown" || block.ast.type !== "paragraph") return null;
  if (block.ast.children.length !== 1) return null;
  const node = block.ast.children[0];
  if (node.type !== "image" || !node.destination) return null;
  const safe = safeUrl(node.destination);
  if (!safe || isRemoteImageUrl(safe)) return null;
  return {
    id: block.id,
    type: "image",
    src: safe,
    alt: node.alt || "Image",
    source: block.source,
    status: block.status,
    messageId: block.messageId,
  };
}

function groupImageRuns(blocks: RichBlock[]): RichRenderNode[] {
  const out: RichRenderNode[] = [];
  let run: RichImageBlock[] = [];
  const flush = () => {
    if (run.length >= 2) out.push({ kind: "gallery", id: `${run[0].id}-gallery`, images: run });
    else out.push(...run);
    run = [];
  };
  for (const block of blocks) {
    const imageLike = (block.type === "image" && block.status !== "error" && block.src)
      ? block
      : soleMarkdownImage(block);
    if (imageLike) run.push(imageLike);
    else { flush(); out.push(block); }
  }
  flush();
  return out;
}

function RichImageGalleryView({ images }: { images: RichImageBlock[] }) {
  const valid = images.filter((block) => !!block.src && !!safeUrl(block.src));
  const entries = valid.map((block) => {
    const safe = safeUrl(block.src) as string;
    return { src: safe, alt: block.alt, width: block.width, height: block.height };
  });
  if (valid.length < 2) {
    // A run collapsed by filtering (broken sources) falls back to plain views.
    return <>{valid.map((block) => <RichImageBlockView key={block.id} block={block} />)}</>;
  }
  return (
    <div class="rich-image-gallery" role="group" aria-label={`Image gallery, ${entries.length} images`}>
      {entries.map((entry, index) => (
        <button
          key={entry.src.slice(0, 64) + index}
          type="button"
          class="rich-image-gallery-item"
          aria-label={`Open gallery image ${index + 1} of ${entries.length}: ${entry.alt}`}
          onClick={() => openLightbox(entries, index)}
        >
          <img src={entry.src} alt={entry.alt} loading="lazy" decoding="async" />
        </button>
      ))}
      <span class="rich-image-gallery-count" aria-hidden="true">{entries.length} images</span>
    </div>
  );
}

function hashText(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function RichBlockView({ block, streaming }: { block: RichBlock; streaming?: boolean }) {
  if (block.status === "error" && block.type !== "image" && block.type !== "unsupported") {
    return <div class="rich-block-error" role="note">This part could not be shown: {block.error || "unknown error"}</div>;
  }
  switch (block.type) {
    case "markdown": return <RichMarkdownBlockView ast={block.ast} streaming={streaming} />;
    case "text": return <p class="rich-text">{linkify(block.text)}</p>;
    case "code": return <RichCodeBlockView block={block} />;
    case "image": return <RichImageBlockView block={block} />;
    case "svg": return <RichSvgBlockView block={block} />;
    case "html-artifact": return <RichHtmlArtifactView block={block} />;
    case "link": return <RichLinkCard block={block} />;
    case "table": return <RichDataTable block={block} />;
    case "chart": return <ChartView block={block} />;
    case "math": return <MathView tex={block.tex} display={block.display} />;
    case "attachment": return <RichAttachmentView name={block.name} mime={block.mime} size={block.size} url={block.url} />;
    case "unsupported": return <div class="rich-unsupported" role="note">Unsupported content: {block.description}</div>;
    default: return null;
  }
}

/* ------------------------------- Markdown ------------------------------- */

function RichMarkdownBlockView({ ast, streaming }: { ast: MarkdownBlock; streaming?: boolean }) {
  switch (ast.type) {
    case "paragraph":
      return <p class="rich-paragraph"><RichInline nodes={ast.children} streaming={streaming} /></p>;
    case "heading": {
      const Tag = `h${Math.min(6, Math.max(1, ast.level))}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      return <Tag class={`rich-heading rich-h${ast.level}`}><RichInline nodes={ast.children} streaming={streaming} /></Tag>;
    }
    case "list": {
      const Tag = ast.ordered ? "ol" : "ul";
      return <Tag class="rich-list">{ast.items.map((item, i) => <li key={i}><RichInline nodes={item} streaming={streaming} /></li>)}</Tag>;
    }
    case "blockquote":
      return <blockquote class="rich-quote"><RichInline nodes={ast.children} streaming={streaming} /></blockquote>;
    case "table":
      return <MarkdownTableView ast={ast} streaming={streaming} />;
    case "code":
      return <RichCodeBlockView block={{ type: "code", lang: ast.lang, text: ast.text, id: "md-code", source: "assistant", status: "ready" }} />;
    default:
      return null;
  }
}

function MarkdownTableView({ ast, streaming }: { ast: Extract<MarkdownBlock, { type: "table" }> & { align?: MarkdownAlign[] }; streaming?: boolean }) {
  const copy = () => copyText(toTableText(ast.header.map((cell) => plainInline(cell)), ast.rows.map((row) => row.map((cell) => plainInline(cell)))));
  return (
    <div class="rich-table-wrap">
      <div class="rich-table-tools"><button type="button" class="rich-mini-btn" onClick={copy}>Copy table</button></div>
      <div class="rich-table-scroll">
        <table class="rich-table">
          <thead><tr>{ast.header.map((cell, i) => <th key={i} style={{ textAlign: ast.align?.[i] || "left" }}><RichInline nodes={cell} streaming={streaming} /></th>)}</tr></thead>
          <tbody>{ast.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c} style={{ textAlign: ast.align?.[c] || "left" }}><RichInline nodes={cell} streaming={streaming} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

function plainInline(nodes: InlineNode[]): string {
  return nodes.map((node) => {
    if (node.type === "text" || node.type === "code") return node.value;
    if (node.type === "break") return "\n";
    if (node.type === "image") return node.alt;
    return plainInline(node.children);
  }).join("");
}

function RichInline({ nodes, streaming }: { nodes: InlineNode[]; streaming?: boolean }) {
  return <>{nodes.map((node, i) => <RichInlineNode key={i} node={node} streaming={streaming} />)}</>;
}

function RichInlineNode({ node, streaming }: { node: InlineNode; streaming?: boolean }) {
  switch (node.type) {
    case "text": return <>{renderTextWithMathAndLinks(node.value)}</>;
    case "break": return <br />;
    case "code": return <code class="md-code-inline rich-inline-code">{node.value}</code>;
    case "strong": return <strong><RichInline nodes={node.children} streaming={streaming} /></strong>;
    case "em": return <em><RichInline nodes={node.children} streaming={streaming} /></em>;
    case "link": {
      const url = safeUrl(node.destination);
      const label = <RichInline nodes={node.children} streaming={streaming} />;
      if (!url) {
        return <span class="rich-link-blocked" title="This link was blocked for safety">{label} <span class="rich-link-blocked-note">(blocked link)</span></span>;
      }
      return <a class="md-link rich-link" href={url} target="_blank" rel="noopener noreferrer nofollow" title={url} onClick={(event) => handleLinkClick(event, url)}>{label}</a>;
    }
    case "image": {
      const alt = node.alt || "Image";
      if (!node.destination) return <span class="rich-image-placeholder" role="img" aria-label={alt}>[image: {alt}]</span>;
      const url = safeUrl(node.destination);
      if (!url) return <span class="rich-image-placeholder" role="img" aria-label={alt}>[blocked image: {alt}]</span>;
      if (isRemoteImageUrl(url)) return <RemoteImageCard url={url} alt={alt} />;
      return <InlineImage src={url} alt={alt} />;
    }
    default: return null;
  }
}

function handleLinkClick(event: MouseEvent, url: string) {
  // Anchors with target=_blank and rel=noopener let the host open the system
  // browser. Never navigate the main WebView to an external origin. If the
  // host blocks the new window, copy the safe URL and tell the user.
  event.stopPropagation();
  if (!/^https?:/i.test(url)) return;
  const opened = typeof window !== "undefined" ? window.open(url, "_blank", "noopener,noreferrer") : null;
  event.preventDefault();
  if (!opened) {
    copyText(url);
    announce("Link copied. Your browser did not open from inside the app.");
  }
}

let announceTimer: ReturnType<typeof setTimeout> | undefined;
export function announce(message: string) {
  if (typeof document === "undefined") return;
  let region = document.getElementById("rich-announcer");
  if (!region) {
    region = document.createElement("div");
    region.id = "rich-announcer";
    region.className = "sr-only";
    region.setAttribute("aria-live", "polite");
    document.body.appendChild(region);
  }
  region.textContent = message;
  if (announceTimer) clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { if (region) region.textContent = ""; }, 3000);
}

export function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(text).then(() => { announce("Copied."); return true; }).catch(() => fallbackCopy(text));
    }
  } catch { /* fall through */ }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand?.("copy") ?? false;
    area.remove();
    if (ok) announce("Copied.");
    return ok;
  } catch { return false; }
}

/* ----------------------- Inline text, URLs, math ------------------------ */

const MATH_SYMBOLS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", theta: "θ", lambda: "λ", mu: "μ",
  pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ",
  Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Omega: "Ω", times: "×", cdot: "·", div: "÷", pm: "±",
  mp: "∓", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", equiv: "≡",
  infty: "∞", sum: "∑", prod: "∏", int: "∫", partial: "∂", nabla: "∇", rightarrow: "→", to: "→",
  leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒", degree: "°", angle: "∠", perp: "⊥",
  parallel: "∥", in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", cup: "∪", cap: "∩", forall: "∀",
  exists: "∃", therefore: "∴", ldots: "…", cdots: "⋯", quad: " ", qquad: "  ",
};

function renderTextWithMathAndLinks(value: string): ComponentChildren {
  const parts: ComponentChildren[] = [];
  const mathPattern = /(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$|\\\(([\s\S]+?)\\\)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = mathPattern.exec(value))) {
    if (match.index > last) parts.push(...linkify(value.slice(last, match.index), key));
    key += 10;
    parts.push(<MathView key={`m${key}`} tex={(match[1] ?? match[2] ?? "").trim()} display={false} />);
    last = match.index + match[0].length;
  }
  if (last < value.length) parts.push(...linkify(value.slice(last), key));
  return parts;
}

function linkify(text: string, keyBase = 0): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  const pattern = /https?:\/\/[^\s<>"'`]+/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    let url = match[0];
    const trailing = /[.,;:!?)\]}]+$/.exec(url);
    if (trailing) url = url.slice(0, -trailing[0].length);
    if (match.index > last) out.push(text.slice(last, match.index));
    const safe = safeUrl(url);
    if (safe) {
      out.push(<a key={`l${keyBase}-${match.index}`} class="md-link rich-link" href={safe} target="_blank" rel="noopener noreferrer nofollow" title={safe} onClick={(event) => handleLinkClick(event, safe)}>{url}</a>);
    } else {
      out.push(url);
    }
    if (trailing) out.push(trailing[0]);
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/* ------------------------------- Math ----------------------------------- */

function readGroup(tex: string, start: number): { content: string; end: number } | null {
  let i = start;
  while (i < tex.length && /\s/.test(tex[i])) i += 1;
  if (tex[i] === "{") {
    let depth = 0;
    for (let j = i; j < tex.length; j += 1) {
      if (tex[j] === "{") depth += 1;
      else if (tex[j] === "}") {
        depth -= 1;
        if (depth === 0) return { content: tex.slice(i + 1, j), end: j + 1 };
      }
    }
    return null;
  }
  if (i < tex.length) return { content: tex[i], end: i + 1 };
  return null;
}

function renderTex(tex: string, depth: number, keyPrefix: string): ComponentChildren[] {
  if (depth > 8) return [tex];
  const out: ComponentChildren[] = [];
  let buffer = "";
  const flush = () => { if (buffer) { out.push(buffer); buffer = ""; } };
  let i = 0;
  let key = 0;
  while (i < tex.length) {
    const ch = tex[i];
    if (ch === "\\") {
      const cmdMatch = /^\\([A-Za-z]+)/.exec(tex.slice(i));
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        const after = i + cmdMatch[0].length;
        if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
          const first = readGroup(tex, after);
          const second = first ? readGroup(tex, first.end) : null;
          if (first && second) {
            flush();
            out.push(
              <span class="rich-frac" key={`${keyPrefix}f${key++}`}>
                <span class="rich-frac-num">{renderTex(first.content, depth + 1, `${keyPrefix}n`)}</span>
                <span class="rich-frac-den">{renderTex(second.content, depth + 1, `${keyPrefix}d`)}</span>
              </span>,
            );
            i = second.end;
            continue;
          }
        }
        if (cmd === "sqrt") {
          const group = readGroup(tex, after);
          if (group) {
            flush();
            out.push(<span class="rich-sqrt" key={`${keyPrefix}s${key++}`}><span class="rich-sqrt-sign">√</span><span class="rich-sqrt-body">{renderTex(group.content, depth + 1, `${keyPrefix}r`)}</span></span>);
            i = group.end;
            continue;
          }
        }
        if (cmd === "text" || cmd === "mathrm" || cmd === "mathbf" || cmd === "operatorname") {
          const group = readGroup(tex, after);
          if (group) {
            flush();
            const cls = cmd === "mathbf" ? "rich-tex-bold" : "rich-tex-text";
            out.push(<span class={cls} key={`${keyPrefix}t${key++}`}>{group.content}</span>);
            i = group.end;
            continue;
          }
        }
        if (cmd === "left" || cmd === "right" || cmd === "big" || cmd === "Big" || cmd === "bigl" || cmd === "bigr") {
          i = after;
          continue;
        }
        if (MATH_SYMBOLS[cmd] !== undefined) {
          buffer += MATH_SYMBOLS[cmd];
          i = after;
          continue;
        }
        buffer += cmdMatch[0];
        i = after;
        continue;
      }
      const next = tex[i + 1];
      if (next === "\\") { flush(); out.push(<br key={`${keyPrefix}b${key++}`} />); i += 2; continue; }
      if (next === "," || next === ";" || next === " " || next === ":") { buffer += " "; i += 2; continue; }
      if (next === "{") { buffer += "{"; i += 2; continue; }
      if (next === "}") { buffer += "}"; i += 2; continue; }
      buffer += next ?? "";
      i += 2;
      continue;
    }
    if (ch === "^" || ch === "_") {
      const group = readGroup(tex, i + 1);
      if (group) {
        flush();
        const Tag = ch === "^" ? "sup" : "sub";
        out.push(<Tag key={`${keyPrefix}${ch}${key++}`}>{renderTex(group.content, depth + 1, `${keyPrefix}${ch}`)}</Tag>);
        i = group.end;
        continue;
      }
    }
    if (ch === "{" || ch === "}") { i += 1; continue; }
    buffer += ch;
    i += 1;
  }
  flush();
  return out;
}

export function MathView({ tex, display }: { tex: string; display: boolean }) {
  const source = String(tex ?? "").slice(0, 4000);
  const contents = useMemo(() => renderTex(source, 0, "m"), [source]);
  const Tag = display ? "div" : "span";
  return (
    <Tag class={display ? "rich-math rich-math-display" : "rich-math rich-math-inline"} role="math" aria-label={source} title={source}>
      {contents}
    </Tag>
  );
}

/* ----------------------------- Code & HTML ------------------------------ */

function RichCodeBlockView({ block }: { block: Extract<RichBlock, { type: "code" }> }) {
  const lang = (block.lang || "").toLowerCase();
  const isHtml = lang === "html" || lang === "htm" || lang === "xhtml";
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const [preview, setPreview] = useState(false);
  const copy = () => {
    void (async () => {
      const ok = await copyText(block.text);
      setCopied(ok ? "copied" : "failed");
      setTimeout(() => setCopied("idle"), 1500);
    })();
  };
  const tokens = useMemo(() => highlightCode(block.text, lang), [block.text, lang]);
  return (
    <div class="rich-code-block" data-lang={lang}>
      <div class="rich-code-head">
        <span class="rich-code-lang">{block.lang || "code"}</span>
        <span class="rich-code-actions">
          {isHtml && <button type="button" class="rich-mini-btn" aria-expanded={preview} onClick={() => setPreview((value) => !value)}>{preview ? "Hide safe preview" : "Preview safely"}</button>}
          <button type="button" class="rich-mini-btn" aria-label={`Copy code${copied === "failed" ? " — copy failed" : ""}`} onClick={copy}>{copied === "copied" ? "Copied" : copied === "failed" ? "Copy failed" : "Copy"}</button>
        </span>
      </div>
      <pre class="rich-code-pre"><code>{tokens.map((token, index) => token.type === "plain" ? token.text : <span key={index} class={`hl-${token.type}`}>{token.text}</span>)}</code></pre>
      {isHtml && preview && (
        <SafeHtmlFrame html={block.text} title="Safe HTML preview (scripts disabled)" mode="static" height={300} />
      )}
    </div>
  );
}

function artifactDocument(html: string, interactive: boolean): string {
  // The iframe is sandboxed with a unique origin. Its own CSP blocks network
  // access, frames, forms and (in static mode) all scripts. Interactive mode
  // is opt-in and allows only inline scripts inside that isolated document.
  const csp = interactive
    ? "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; script-src 'unsafe-inline'; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"
    : "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; script-src 'none'; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
  const guard = interactive
    ? `<script>(function(){try{delete window.__TAURI_INTERNALS__;delete window.__TAURI__;delete window.__TAURI_INTERNALS__;}catch(e){} })();</script>`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><style>html,body{margin:0;padding:12px;font-family:system-ui,sans-serif;color:#1b2430;background:#fff;}*{max-width:100%;}</style>${guard}</head><body>${html}</body></html>`;
}

function SafeHtmlFrame({ html, title, mode, height }: { html: string; title: string; mode: "static" | "interactive"; height: number }) {
  const srcDoc = useMemo(() => artifactDocument(html, mode === "interactive"), [html, mode]);
  return (
    <iframe
      class="rich-html-frame"
      title={title}
      sandbox={mode === "interactive" ? "allow-scripts" : ""}
      referrerpolicy="no-referrer"
      srcDoc={srcDoc}
      style={{ height: `${height}px` }}
    />
  );
}

function RichHtmlArtifactView({ block }: { block: RichHtmlArtifactBlock }) {
  const [view, setView] = useState<"preview" | "source">("preview");
  const [interactive, setInteractive] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const height = expanded ? 560 : 320;
  const save = () => {
    const blob = new Blob([block.html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sanitizeFileName(block.title || "artifact")}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const title = block.title || "HTML artifact";
  return (
    <div class={`rich-artifact ${expanded ? "is-expanded" : ""}`}>
      <div class="rich-artifact-head">
        <span class="rich-artifact-title"><span class="rich-artifact-badge">HTML</span>{title}</span>
        <span class="rich-artifact-actions">
          <button type="button" class="rich-mini-btn" aria-pressed={view === "preview"} onClick={() => setView("preview")}>Preview</button>
          <button type="button" class="rich-mini-btn" aria-pressed={view === "source"} onClick={() => setView("source")}>Source</button>
          <button type="button" class="rich-mini-btn" onClick={() => { copyText(block.html); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy"}</button>
          <button type="button" class="rich-mini-btn" onClick={save}>Save HTML</button>
          <button type="button" class="rich-mini-btn" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? "Collapse" : "Expand"}</button>
        </span>
      </div>
      {view === "source" ? (
        <pre class="rich-code-pre rich-artifact-source"><code>{block.html}</code></pre>
      ) : (
        <>
          <div class="rich-artifact-note" role="note">
            {interactive
              ? "Interactive preview is isolated in a sandboxed frame. Scripts can run only inside this frame; network access and app access are blocked."
              : "Safe preview: scripts are disabled. This frame is isolated from the app."}
            {block.interactive && (
              <button type="button" class="rich-mini-btn" aria-pressed={interactive} onClick={() => setInteractive((value) => !value)}>
                {interactive ? "Disable interactions" : "Enable interactions"}
              </button>
            )}
          </div>
          <SafeHtmlFrame html={block.html} title={`${title} preview`} mode={interactive ? "interactive" : "static"} height={height} />
        </>
      )}
    </div>
  );
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "artifact";
}

/* ---------------------------------- SVG --------------------------------- */

let svgScopeCounter = 0;

function withSvgNamespace(source: string): string {
  if (/<svg\b[^>]*\bxmlns\s*=/i.test(source)) return source;
  return source.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
}

function RichSvgBlockView({ block }: { block: RichSvgBlock }) {
  const scopeRef = useRef<string>("");
  if (!scopeRef.current) scopeRef.current = `s${++svgScopeCounter}`;
  const result = useMemo(() => sanitizeSvg(block.svgSource, { scope: scopeRef.current }), [block.svgSource]);
  const [view, setView] = useState<"preview" | "source">("preview");
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const save = () => {
    if (!result.ok) return;
    // Save exports the original, unsanitized source: a clean file that keeps
    // every style, class and viewBox exactly as the author wrote it.
    const blob = new Blob([withSvgNamespace(block.svgSource)], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sanitizeFileName(block.title || "diagram")}.svg`;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const toggleExpanded = () => {
    setExpanded((value) => !value);
    setZoom(1);
  };
  return (
    <div class={`rich-svg ${expanded ? "is-expanded" : ""}`}>
      <div class="rich-artifact-head">
        <span class="rich-artifact-title"><span class="rich-artifact-badge">SVG</span>{block.title || "SVG diagram"}</span>
        <span class="rich-artifact-actions">
          <button type="button" class="rich-mini-btn" aria-pressed={view === "preview"} onClick={() => setView("preview")}>Preview</button>
          <button type="button" class="rich-mini-btn" aria-pressed={view === "source"} onClick={() => setView("source")}>Source</button>
          <button type="button" class="rich-mini-btn" aria-label="Copy SVG source" onClick={() => { copyText(block.svgSource); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy"}</button>
          {result.ok && <button type="button" class="rich-mini-btn" onClick={save}>Save SVG</button>}
          <button type="button" class="rich-mini-btn" aria-expanded={expanded} onClick={toggleExpanded}>{expanded ? "Collapse" : "Expand"}</button>
        </span>
      </div>
      {view === "source" || !result.ok ? (
        <>
          {!result.ok && <div class="rich-block-error" role="note">{result.error || "This SVG cannot be shown safely."}</div>}
          <pre class="rich-code-pre rich-artifact-source"><code>{block.svgSource}</code></pre>
        </>
      ) : (
        <>
          {result.error && <div class="rich-artifact-note" role="note">{result.error}</div>}
          {expanded && (
            <div class="rich-svg-zoom" role="group" aria-label="SVG zoom">
              <button type="button" class="rich-mini-btn" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}>−</button>
              <span class="rich-svg-zoom-value">{Math.round(zoom * 100)}%</span>
              <button type="button" class="rich-mini-btn" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))}>+</button>
              <button type="button" class="rich-mini-btn" onClick={() => setZoom(1)}>Reset zoom</button>
            </div>
          )}
          <div
            class="rich-svg-canvas"
            ref={hostRef}
            data-svg-scope={scopeRef.current}
            style={{ "--rich-svg-zoom": String(zoom) } as any}
            dangerouslySetInnerHTML={{ __html: result.markup || "" }}
          />
        </>
      )}
    </div>
  );
}

/* -------------------------------- Images -------------------------------- */

interface LightboxState {
  images: { src: string; alt: string; width?: number; height?: number }[];
  index: number;
}

export function openLightbox(images: LightboxState["images"], index: number) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("neelima:image-lightbox", { detail: { images, index } }));
}

export function ImageLightboxHost() {
  const [state, setState] = useState<LightboxState | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const returnFocus = useRef<Element | null>(null);
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<LightboxState>).detail;
      if (detail?.images?.length) {
        returnFocus.current = document.activeElement;
        setState({ images: detail.images, index: Math.max(0, Math.min(detail.images.length - 1, detail.index || 0)) });
        setZoom(1);
        setRotation(0);
      }
    };
    window.addEventListener("neelima:image-lightbox", open as EventListener);
    return () => window.removeEventListener("neelima:image-lightbox", open as EventListener);
  }, []);
  useEffect(() => {
    if (!state) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); }
      else if (event.key === "ArrowRight") { event.preventDefault(); step(1); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); step(-1); }
      else if (event.key === "+" || event.key === "=") { event.preventDefault(); setZoom((z) => Math.min(6, z + 0.25)); }
      else if (event.key === "-") { event.preventDefault(); setZoom((z) => Math.max(0.25, z - 0.25)); }
      else if (event.key === "0") { event.preventDefault(); setZoom(1); setRotation(0); }
      else if (event.key === "Tab") {
        const root = dialogRef.current;
        if (!root) return;
        const items = root.querySelectorAll<HTMLElement>("button, [href], [tabindex]:not([tabindex='-1'])");
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey, true);
    queueMicrotask(() => dialogRef.current?.querySelector<HTMLElement>(".rich-lightbox-close")?.focus());
    return () => document.removeEventListener("keydown", onKey, true);
  }, [state]);
  const close = () => {
    setState(null);
    const target = returnFocus.current;
    returnFocus.current = null;
    if (target instanceof HTMLElement && target.isConnected) queueMicrotask(() => target.focus());
  };
  const step = (delta: number) => {
    setState((current) => current ? { ...current, index: (current.index + delta + current.images.length) % current.images.length } : current);
    setZoom(1);
    setRotation(0);
  };
  if (!state) return null;
  const image = state.images[state.index];
  const copyImage = async () => {
    try {
      const response = await fetch(image.src);
      const blob = await response.blob();
      const ClipboardItemCtor = (window as any).ClipboardItem;
      if (!navigator.clipboard?.write || !ClipboardItemCtor) throw new Error("unsupported");
      await navigator.clipboard.write([new ClipboardItemCtor({ [blob.type]: blob })]);
      announce("Image copied.");
    } catch {
      announce("Copy image is not available for this image. Use Save instead.");
    }
  };
  const save = () => {
    const a = document.createElement("a");
    a.href = image.src;
    a.download = sanitizeFileName(image.alt || "image") + (image.src.startsWith("data:image/") ? `.${(/^data:image\/([a-z0-9+.-]+)/i.exec(image.src)?.[1] || "png").replace("jpeg", "jpg")}` : "");
    a.click();
  };
  return (
    <div class="rich-lightbox" role="dialog" aria-modal="true" aria-label={`Image viewer: ${image.alt}`} data-lightbox-state={JSON.stringify(state)} ref={dialogRef} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div class="rich-lightbox-bar">
        <span class="rich-lightbox-title">{image.alt || "Image"} <span class="rich-lightbox-count">{state.index + 1} / {state.images.length}</span></span>
        <span class="rich-lightbox-actions">
          <button type="button" class="rich-mini-btn" onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))} aria-label="Zoom out">−</button>
          <span class="rich-lightbox-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" class="rich-mini-btn" onClick={() => setZoom((z) => Math.min(6, z + 0.25))} aria-label="Zoom in">+</button>
          <button type="button" class="rich-mini-btn" onClick={() => { setZoom(1); setRotation(0); }}>Reset</button>
          <button type="button" class="rich-mini-btn" onClick={() => setRotation((r) => (r + 90) % 360)}>Rotate</button>
          <button type="button" class="rich-mini-btn" onClick={copyImage}>Copy image</button>
          <button type="button" class="rich-mini-btn" onClick={save}>Save</button>
          <button type="button" class="rich-mini-btn rich-lightbox-close" onClick={close} aria-label="Close image viewer">Close</button>
        </span>
      </div>
      <div class="rich-lightbox-stage">
        {state.images.length > 1 && <button type="button" class="rich-lightbox-nav prev" onClick={() => step(-1)} aria-label="Previous image">‹</button>}
        <div class="rich-lightbox-scroll">
          <img src={image.src} alt={image.alt} style={{ transform: `scale(${zoom}) rotate(${rotation}deg)`, maxWidth: zoom === 1 && rotation === 0 ? "92vw" : "none", maxHeight: zoom === 1 && rotation === 0 ? "78vh" : "none" }} draggable={false} />
        </div>
        {state.images.length > 1 && <button type="button" class="rich-lightbox-nav next" onClick={() => step(1)} aria-label="Next image">›</button>}
      </div>
      <div class="rich-lightbox-foot">
        {image.width && image.height ? `${image.width} × ${image.height} px · ` : ""}
        {image.src.startsWith("data:") ? (/^data:([^;,]+)/.exec(image.src)?.[1] || "image") : image.src.startsWith("blob:") ? "Image" : "Local image"}
        {state.images.length > 1 ? " · Use the left and right arrow keys to switch images" : ""}
      </div>
    </div>
  );
}

function InlineImage({ src, alt }: { src: string; alt: string }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [size, setSize] = useState<{ width?: number; height?: number }>({});
  return (
    <span class={`rich-inline-image ${state === "error" ? "is-error" : ""}`}>
      <button
        type="button"
        class="rich-image-btn"
        aria-label={`Open image: ${alt}`}
        disabled={state === "error"}
        onClick={() => openLightbox([{ src, alt, ...size }], 0)}
      >
        {state === "error" ? (
          <span class="rich-image-error">Image could not be loaded: {alt}</span>
        ) : (
          <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            onLoad={(event) => {
              const img = event.currentTarget as HTMLImageElement;
              setState("ready");
              if (img.naturalWidth) setSize({ width: img.naturalWidth, height: img.naturalHeight });
            }}
            onError={() => setState("error")}
          />
        )}
      </button>
      {state === "ready" && <span class="rich-image-meta">{size.width && size.height ? `${size.width} × ${size.height}` : ""}</span>}
    </span>
  );
}

function RemoteImageCard({ url, alt }: { url: string; alt: string }) {
  return (
    <span class="rich-remote-image-card">
      <span class="rich-remote-image-icon" aria-hidden="true"><Icon name="image" size={16} /></span>
      <span class="rich-remote-image-body">
        <span class="rich-remote-image-title">{alt}</span>
        <span class="rich-remote-image-note">Remote images cannot load in the app because of the content security policy. Open the link in your browser instead.</span>
        <a class="md-link rich-link" href={url} target="_blank" rel="noopener noreferrer nofollow" onClick={(event) => handleLinkClick(event, url)}>{url}</a>
        <span class="rich-remote-image-actions">
          <button type="button" class="rich-mini-btn" onClick={() => copyText(url)}>Copy link</button>
        </span>
      </span>
    </span>
  );
}

function RichImageBlockView({ block }: { block: RichImageBlock }) {
  if (block.status === "error" || !block.src) {
    return <div class="rich-image-error-card" role="note">Image not available: {block.alt}{block.error ? ` (${block.error})` : ""}</div>;
  }
  const safe = safeUrl(block.src);
  if (!safe) return <div class="rich-image-error-card" role="note">Image blocked: {block.alt}</div>;
  const size = block.width && block.height ? { width: block.width, height: block.height } : {};
  const src = safe;
  return (
    <figure class="rich-image-card">
      <button type="button" class="rich-image-btn" aria-label={`Open image: ${block.alt}`} onClick={() => openLightbox([{ src, alt: block.alt, ...size }], 0)}>
        <img
          src={src}
          alt={block.alt}
          loading="lazy"
          decoding="async"
          onError={(event) => { const img = event.currentTarget as HTMLImageElement; img.closest("button")?.setAttribute("disabled", "true"); }}
          onLoad={(event) => {
            const img = event.currentTarget as HTMLImageElement;
            if (img.naturalWidth) {
              const meta = img.closest("figure")?.querySelector(".rich-image-caption");
              if (meta && !meta.textContent?.includes("×")) meta.textContent = `${meta.textContent || block.alt} · ${img.naturalWidth} × ${img.naturalHeight}`;
            }
          }}
        />
      </button>
      <figcaption class="rich-image-caption">{block.alt}{block.width && block.height ? ` · ${block.width} × ${block.height}` : ""}{block.generationId ? ` · AI image` : ""}</figcaption>
    </figure>
  );
}

/* ----------------------------- Link preview ----------------------------- */

/** On-demand metadata cache for link cards. Nothing is fetched until the user
 *  clicks "Load preview" — Neelima never contacts a linked site by itself,
 *  and the fetch runs through the SSRF-guarded Rust command, not the
 *  webview. Results are cached per URL for the app session. */
const linkPreviewCache = new Map<string, { title?: string; site?: string; description?: string; image?: string }>();

function RichLinkCard({ block }: { block: RichLinkBlock }) {
  const url = safeUrl(block.url);
  const [preview, setPreview] = useState(block.preview ?? linkPreviewCache.get(block.url));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const host = (() => { try { return new URL(block.url).hostname.replace(/^www\./, ""); } catch { return ""; } })();
  if (!url) return <div class="rich-link-card is-blocked" role="note">Blocked link: {block.label || block.url}</div>;
  const loadPreview = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const metadata = await cmd.linkPreview(block.url);
      // A null/undefined response (backend absent or refusing) must degrade
      // to "no metadata", never crash the renderer from an async handler.
      const next = metadata
        ? { title: metadata.title || undefined, site: metadata.site || undefined, description: metadata.description || undefined, image: metadata.image || undefined }
        : {};
      if (next.title || next.description || next.site) {
        linkPreviewCache.set(block.url, next);
        setPreview(next);
      } else {
        setError("The site returned no preview metadata.");
      }
    } catch (cause) {
      setError(String(cause));
    } finally {
      setLoading(false);
    }
  };
  return (
    <div class="rich-link-card">
      {preview?.image && /^data:image\//i.test(preview.image) ? (
        <img class="rich-link-card-image" src={preview.image} alt="" loading="lazy" />
      ) : null}
      <div class="rich-link-card-body">
        <div class="rich-link-card-site">{(preview?.site || host || "Link").slice(0, 80)}</div>
        <div class="rich-link-card-title">{preview?.title || block.label || url}</div>
        {preview?.description && <div class="rich-link-card-desc">{preview.description.slice(0, 240)}</div>}
        {error && <div class="rich-link-card-error" role="note">Preview unavailable: {error}</div>}
      </div>
      <div class="rich-link-card-actions">
        {!preview?.title ? <button type="button" class="rich-mini-btn" disabled={loading} onClick={() => void loadPreview()}>{loading ? "Loading…" : "Load preview"}</button> : null}
        <a class="rich-mini-btn" href={url} target="_blank" rel="noopener noreferrer nofollow" onClick={(event) => handleLinkClick(event, url)}>Open</a>
        <button type="button" class="rich-mini-btn" onClick={() => copyText(url)}>Copy</button>
      </div>
    </div>
  );
}

/* -------------------------------- Tables -------------------------------- */

function toTableText(header: string[], rows: string[][]): string {
  const esc = (cell: string) => /[\t\n"]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  return [header, ...rows].map((row) => row.map((cell) => esc(String(cell))).join("\t")).join("\n");
}

function RichDataTable({ block }: { block: RichTableBlock }) {
  return <MarkdownTableView ast={{
    type: "table",
    header: block.header.map((cell) => [{ type: "text", value: cell }]),
    rows: block.rows.map((row) => row.map((cell) => [{ type: "text", value: cell }])),
    align: block.align ?? ["left"],
  }} />;
}

/* -------------------------------- Charts -------------------------------- */

const CHART_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899", "#84cc16"];

function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const frac = value / exp;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  return nice * exp;
}

function ChartView({ block }: { block: RichChartBlock }) {
  const [source, setSource] = useState(false);
  const [table, setTable] = useState(false);
  const spec = block.spec;
  const series = spec.series?.length ? spec.series : (spec.values?.length ? [{ name: spec.title || "Values", values: spec.values }] : []);
  if (spec.type === "pie") {
    const total = (spec.values || []).reduce((sum, n) => sum + Math.max(0, n), 0) || 1;
    return (
      <figure class="rich-chart">
        <ChartHeader spec={spec} source={source} table={table} onSource={() => setSource((v) => !v)} onTable={() => setTable((v) => !v)} raw={JSON.stringify(spec, null, 2)} />
        {source ? <pre class="rich-code-pre"><code>{JSON.stringify(spec, null, 2)}</code></pre> : null}
        {!source && (
          <svg viewBox="0 0 640 260" role="img" aria-label={spec.title || "Pie chart"} class="rich-chart-svg">
            {spec.title && <title>{spec.title}</title>}
            <PieChart spec={spec} total={total} />
          </svg>
        )}
        <ChartLegend spec={spec} />
        {table && <ChartTable spec={spec} />}
      </figure>
    );
  }
  return (
    <figure class="rich-chart">
      <ChartHeader spec={spec} source={source} table={table} onSource={() => setSource((v) => !v)} onTable={() => setTable((v) => !v)} raw={JSON.stringify(spec, null, 2)} />
      {source ? <pre class="rich-code-pre"><code>{JSON.stringify(spec, null, 2)}</code></pre> : (
        <svg viewBox="0 0 640 280" role="img" aria-label={spec.title || `${spec.type} chart`} class="rich-chart-svg">
          {spec.title && <title>{spec.title}</title>}
          {spec.type === "scatter" ? <ScatterChart spec={spec} /> : <CartesianChart spec={spec} series={series} />}
        </svg>
      )}
      <ChartLegend spec={spec} />
      {table && <ChartTable spec={spec} />}
    </figure>
  );
}

function ChartHeader({ spec, source, table, onSource, onTable, raw }: { spec: ChartSpec; source: boolean; table: boolean; onSource: () => void; onTable: () => void; raw: string }) {
  return (
    <figcaption class="rich-chart-head">
      <span class="rich-chart-title">{spec.title || `${spec.type[0].toUpperCase()}${spec.type.slice(1)} chart`}</span>
      <span class="rich-chart-actions">
        <button type="button" class="rich-mini-btn" aria-pressed={table} onClick={onTable}>{table ? "Hide data" : "Show data"}</button>
        <button type="button" class="rich-mini-btn" aria-pressed={source} onClick={onSource}>{source ? "Show chart" : "View source"}</button>
        <button type="button" class="rich-mini-btn" onClick={() => copyText(raw)}>Copy JSON</button>
      </span>
    </figcaption>
  );
}

function ChartLegend({ spec }: { spec: ChartSpec }) {
  if (spec.type === "pie") {
    const labels = spec.labels || (spec.values || []).map((_, i) => `Item ${i + 1}`);
    return (
      <div class="rich-chart-legend">
        {labels.map((label, i) => <span key={i}><i style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />{label}</span>)}
      </div>
    );
  }
  const series = spec.series?.length ? spec.series : [{ name: spec.title || "Values", values: spec.values || [] }];
  if (series.length <= 1 && spec.type !== "scatter") return null;
  return (
    <div class="rich-chart-legend">
      {series.map((s, i) => <span key={i}><i style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />{s.name || `Series ${i + 1}`}</span>)}
    </div>
  );
}

function ChartTable({ spec }: { spec: ChartSpec }) {
  const labels = spec.labels || [];
  if (spec.type === "pie") {
    const rows = (spec.values || []).map((value, i) => [labels[i] || `Item ${i + 1}`, value]);
    return <div class="rich-table-scroll"><table class="rich-table"><thead><tr><th>Label</th><th>Value</th></tr></thead><tbody>{rows.map((row, i) => <tr key={i}><td>{row[0]}</td><td>{row[1]}</td></tr>)}</tbody></table></div>;
  }
  if (spec.type === "scatter") {
    return <div class="rich-table-scroll"><table class="rich-table"><thead><tr><th>X</th><th>Y</th><th>Label</th></tr></thead><tbody>{(spec.points || []).map((p, i) => <tr key={i}><td>{p.x}</td><td>{p.y}</td><td>{p.label || ""}</td></tr>)}</tbody></table></div>;
  }
  const series = spec.series?.length ? spec.series : (spec.values?.length ? [{ name: "Values", values: spec.values }] : []);
  return (
    <div class="rich-table-scroll"><table class="rich-table"><thead><tr><th>Label</th>{series.map((s, i) => <th key={i}>{s.name || `Series ${i + 1}`}</th>)}</tr></thead><tbody>{(labels.length ? labels : series[0]?.values.map((_, i) => String(i + 1)) || []).map((label, row) => <tr key={row}><td>{label}</td>{series.map((s, i) => <td key={i}>{s.values[row] ?? ""}</td>)}</tr>)}</tbody></table></div>
  );
}

function CartesianChart({ spec, series }: { spec: ChartSpec; series: { name?: string; values: number[] }[] }) {
  const allValues = spec.type === "histogram" ? (spec.values || []) : series.flatMap((s) => s.values);
  const maxValue = niceMax(Math.max(1, ...allValues));
  const minValue = Math.min(0, ...allValues);
  const width = 600; const height = 230; const left = 48; const bottom = 200; const top = 14; const right = 620;
  const scaleY = (value: number) => bottom - ((value - minValue) / (maxValue - minValue || 1)) * (bottom - top);
  const groups = Math.max(1, ...series.map((s) => s.values.length));
  const groupWidth = (right - left) / groups;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => minValue + (maxValue - minValue) * t);
  const labels = spec.labels || [];
  return (
    <g>
      {ticks.map((tick, i) => <line key={i} x1={left} x2={right} y1={scaleY(tick)} y2={scaleY(tick)} class="rich-chart-grid" />)}
      {ticks.map((tick, i) => <text key={`t${i}`} x={left - 6} y={scaleY(tick) + 4} text-anchor="end" class="rich-chart-axis">{Number.isInteger(tick) ? tick : tick.toFixed(1)}</text>)}
      <line x1={left} x2={logicalRight(spec)} y1={bottom} y2={bottom} class="rich-chart-axis-line" />
      {spec.xLabel && <text x={(left + right) / 2} y={height - 2} text-anchor="middle" class="rich-chart-axis-label">{spec.xLabel}</text>}
      {spec.yLabel && <text x={12} y={(top + bottom) / 2} text-anchor="middle" transform={`rotate(-90 12 ${(top + bottom) / 2})`} class="rich-chart-axis-label">{spec.yLabel}</text>}
      {labels.map((label, i) => <text key={`l${i}`} x={left + groupWidth * (i + 0.5)} y={bottom + 14} text-anchor="middle" class="rich-chart-axis">{label.slice(0, 10)}</text>)}
      {(spec.type === "bar" || spec.type === "histogram") && series.map((s, si) => {
        const barWidth = Math.min(42, (groupWidth * 0.72) / series.length);
        return s.values.map((value, i) => {
          const x = left + groupWidth * i + groupWidth / 2 - (barWidth * series.length) / 2 + barWidth * si;
          const y = Math.min(scaleY(value), bottom);
          const h = Math.max(1, Math.abs(bottom - scaleY(value)));
          return <rect key={`${si}-${i}`} x={x} y={y} width={barWidth} height={h} fill={CHART_COLORS[si % CHART_COLORS.length]} rx="2"><title>{`${labels[i] ?? i + 1}: ${value}`}</title></rect>;
        });
      })}
      {(spec.type === "line" || spec.type === "area") && series.map((s, si) => {
        const points = s.values.map((value, i) => `${left + groupWidth * (i + 0.5)},${scaleY(value)}`).join(" ");
        const area = spec.type === "area" ? `${left + groupWidth * 0.5},${bottom} ${points} ${left + groupWidth * (s.values.length - 0.5)},${bottom}` : "";
        return (
          <g key={si}>
            {spec.type === "area" && <polygon points={area} fill={CHART_COLORS[si % CHART_COLORS.length]} opacity="0.18" />}
            <polyline points={points} fill="none" stroke={CHART_COLORS[si % CHART_COLORS.length]} stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
            {s.values.map((value, i) => <circle key={i} cx={left + groupWidth * (i + 0.5)} cy={scaleY(value)} r="3.5" fill={CHART_COLORS[si % CHART_COLORS.length]}><title>{`${labels[i] ?? i + 1}: ${value}`}</title></circle>)}
          </g>
        );
      })}
    </g>
  );
}

function logicalRight(spec: ChartSpec): number { return 620; }

function ScatterChart({ spec }: { spec: ChartSpec }) {
  const points = spec.points || [];
  const xs = points.map((p) => p.x); const ys = points.map((p) => p.y);
  const minX = Math.min(0, ...xs); const maxX = Math.max(1, ...xs);
  const minY = Math.min(0, ...ys); const maxY = Math.max(1, ...ys);
  const left = 48; const right = 620; const top = 14; const bottom = 220;
  const x = (v: number) => left + ((v - minX) / (maxX - minX || 1)) * (right - left);
  const y = (v: number) => bottom - ((v - minY) / (maxY - minY || 1)) * (bottom - top);
  return (
    <g>
      <line x1={left} x2={right} y1={bottom} y2={bottom} class="rich-chart-axis-line" />
      <line x1={left} x2={left} y1={top} y2={bottom} class="rich-chart-axis-line" />
      {points.map((p, i) => <circle key={i} cx={x(p.x)} cy={y(p.y)} r="4.5" fill={CHART_COLORS[i % CHART_COLORS.length]}><title>{p.label ? `${p.label}: ` : ""}{p.x}, {p.y}</title></circle>)}
      {spec.xLabel && <text x={(left + right) / 2} y={252} text-anchor="middle" class="rich-chart-axis-label">{spec.xLabel}</text>}
      {spec.yLabel && <text x={12} y={(top + bottom) / 2} text-anchor="middle" transform={`rotate(-90 12 ${(top + bottom) / 2})`} class="rich-chart-axis-label">{spec.yLabel}</text>}
    </g>
  );
}

function PieChart({ spec, total }: { spec: ChartSpec; total: number }) {
  const values = (spec.values || []).map((v) => Math.max(0, v));
  const labels = spec.labels || values.map((_, i) => `Item ${i + 1}`);
  let angle = -Math.PI / 2;
  const cx = 300; const cy = 130; const r = 98;
  return (
    <g>
      {values.map((value, i) => {
        const sweep = (value / total) * Math.PI * 2;
        const end = angle + sweep;
        const x1 = cx + r * Math.cos(angle); const y1 = cy + r * Math.sin(angle);
        const x2 = cx + r * Math.cos(end); const y2 = cy + r * Math.sin(end);
        const large = sweep > Math.PI ? 1 : 0;
        const d = values.length === 1
          ? `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`
          : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
        angle = end;
        return <path key={i} d={d} fill={CHART_COLORS[i % CHART_COLORS.length]} stroke="#fff" stroke-width="1.5"><title>{`${labels[i] ?? i + 1}: ${value} (${((value / total) * 100).toFixed(1)}%)`}</title></path>;
      })}
      <text x={cx} y={cy + 5} text-anchor="middle" class="rich-chart-total">{total}</text>
    </g>
  );
}

/* ----------------------------- Attachments ------------------------------- */

function RichAttachmentView({ name, mime, size, url }: { name: string; mime: string; size?: number; url?: string }) {
  const safe = url ? safeUrl(url) : null;
  return (
    <div class="rich-attachment">
      <span class="rich-attachment-icon" aria-hidden="true"><Icon name="paperclip" size={16} /></span>
      <span class="rich-attachment-body">
        <span class="rich-attachment-name">{name}</span>
        <span class="rich-attachment-meta">{mime}{typeof size === "number" ? ` · ${formatBytes(size)}` : ""}</span>
      </span>
      {safe && <a class="rich-mini-btn" href={safe} download={name} target="_blank" rel="noopener noreferrer">Download</a>}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default RichMessage;
