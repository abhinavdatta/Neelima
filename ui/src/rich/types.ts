// Versioned normalized rich-message representation shared by Main Chat,
// browser/API/local providers and Study Mode. Provider adapters map their real
// payloads into these blocks; renderers never need to know the provider.
import { parseMarkdown, type MarkdownBlock } from "../chatMarkdown";
import { looksLikeSvg } from "./sanitize";

export const RICH_SCHEMA_VERSION = 1 as const;

export type RichSource = "assistant" | "user" | "document" | "provider" | "system";
export type RichStatus = "ready" | "loading" | "error" | "unsupported";

export interface RichBlockBase {
  id: string;
  source: RichSource;
  status: RichStatus;
  messageId?: string;
  conversationId?: string;
  error?: string;
}

export interface RichMarkdownBlock extends RichBlockBase {
  type: "markdown";
  ast: MarkdownBlock;
}
export interface RichTextBlock extends RichBlockBase {
  type: "text";
  text: string;
}
export interface RichCodeBlock extends RichBlockBase {
  type: "code";
  lang: string;
  text: string;
}
export interface RichImageBlock extends RichBlockBase {
  type: "image";
  src?: string;
  alt: string;
  mime?: string;
  width?: number;
  height?: number;
  prompt?: string;
  generationId?: string;
}
export interface RichSvgBlock extends RichBlockBase {
  type: "svg";
  svgSource: string;
  title?: string;
}
export interface RichHtmlArtifactBlock extends RichBlockBase {
  type: "html-artifact";
  html: string;
  title?: string;
  interactive: boolean;
}
export interface RichLinkBlock extends RichBlockBase {
  type: "link";
  url: string;
  label?: string;
  preview?: { title?: string; site?: string; description?: string; image?: string };
}
export interface RichTableBlock extends RichBlockBase {
  type: "table";
  header: string[];
  rows: string[][];
  align?: ("left" | "center" | "right")[];
}
export interface RichChartBlock extends RichBlockBase {
  type: "chart";
  spec: ChartSpec;
}
export interface RichMathBlock extends RichBlockBase {
  type: "math";
  tex: string;
  display: boolean;
}
export interface RichAttachmentBlock extends RichBlockBase {
  type: "attachment";
  name: string;
  mime: string;
  size?: number;
  url?: string;
}
export interface RichUnsupportedBlock extends RichBlockBase {
  type: "unsupported";
  description: string;
  mime?: string;
}

export type RichBlock =
  | RichMarkdownBlock
  | RichTextBlock
  | RichCodeBlock
  | RichImageBlock
  | RichSvgBlock
  | RichHtmlArtifactBlock
  | RichLinkBlock
  | RichTableBlock
  | RichChartBlock
  | RichMathBlock
  | RichAttachmentBlock
  | RichUnsupportedBlock;

export interface NormalizedMessage {
  schemaVersion: typeof RICH_SCHEMA_VERSION;
  id: string;
  conversationId?: string;
  role: "user" | "assistant" | "system";
  source: RichSource;
  blocks: RichBlock[];
  createdAt?: number;
}

export interface ChartSeries {
  name?: string;
  values: number[];
}
export interface ChartSpec {
  type: "bar" | "line" | "pie" | "scatter" | "area" | "histogram";
  title?: string;
  labels?: string[];
  values?: number[];
  series?: ChartSeries[];
  points?: { x: number; y: number; label?: string }[];
  xLabel?: string;
  yLabel?: string;
}

export interface ProviderAttachment {
  id?: string;
  name?: string;
  mime?: string;
  size?: number;
  /** data: or blob: URL for binary content already received by the adapter. */
  dataUrl?: string;
  /** Remote reference returned by a provider. CSP blocks remote image loads. */
  url?: string;
  width?: number;
  height?: number;
  prompt?: string;
  generationId?: string;
}

export interface NormalizeOptions {
  messageId?: string;
  conversationId?: string;
  source?: RichSource;
  attachments?: ProviderAttachment[];
  createdAt?: number;
}

/** Deterministic block id so streaming updates keep the same DOM node. */
export function blockId(messageId: string, index: number, type: string, seed = ""): string {
  let hash = 2166136261;
  const input = `${type}:${seed}`;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${messageId || "msg"}-b${index}-${(hash >>> 0).toString(36)}`;
}

export function safeUrl(raw: string | undefined | null): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (/^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(value)) return value;
  if (/^blob:/i.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") return url.toString();
  } catch { /* relative or malformed */ }
  return null;
}

export function isRemoteImageUrl(value: string | undefined | null): boolean {
  const safe = safeUrl(value);
  return Boolean(safe && /^https?:/i.test(safe));
}

export function parseChartSpec(text: string): ChartSpec | null {
  try {
    const raw = JSON.parse(text) as Partial<ChartSpec> | null;
    if (!raw || typeof raw !== "object") return null;
    const allowed = new Set(["bar", "line", "pie", "scatter", "area", "histogram"]);
    if (typeof raw.type !== "string" || !allowed.has(raw.type)) return null;
    const spec: ChartSpec = { type: raw.type as ChartSpec["type"] };
    if (typeof raw.title === "string") spec.title = raw.title.slice(0, 160);
    if (Array.isArray(raw.labels)) spec.labels = raw.labels.slice(0, 200).map((label) => String(label).slice(0, 80));
    if (Array.isArray(raw.values)) spec.values = raw.values.slice(0, 500).map(Number).map((n) => Number.isFinite(n) ? n : 0);
    if (Array.isArray(raw.series)) {
      spec.series = raw.series.slice(0, 12).map((series: any) => ({
        name: typeof series?.name === "string" ? series.name.slice(0, 80) : undefined,
        values: Array.isArray(series?.values) ? series.values.slice(0, 500).map(Number).map((n: number) => Number.isFinite(n) ? n : 0) : [],
      }));
    }
    if (Array.isArray(raw.points)) {
      spec.points = raw.points.slice(0, 1000).map((point: any) => ({
        x: Number(point?.x) || 0,
        y: Number(point?.y) || 0,
        label: typeof point?.label === "string" ? point.label.slice(0, 80) : undefined,
      }));
    }
    if (typeof raw.xLabel === "string") spec.xLabel = raw.xLabel.slice(0, 80);
    if (typeof raw.yLabel === "string") spec.yLabel = raw.yLabel.slice(0, 80);
    const hasData = Boolean((spec.values && spec.values.length) || (spec.series && spec.series.some((s) => s.values.length)) || (spec.points && spec.points.length));
    return hasData ? spec : null;
  } catch {
    return null;
  }
}

function attachmentBlocks(messageId: string, attachments: ProviderAttachment[] | undefined, startIndex: number, source: RichSource): RichBlock[] {
  const blocks: RichBlock[] = [];
  (attachments ?? []).forEach((attachment, index) => {
    const mime = String(attachment.mime ?? "").toLowerCase();
    const id = attachment.id || blockId(messageId, startIndex + index, "attachment", `${attachment.name ?? ""}:${attachment.dataUrl ?? attachment.url ?? ""}`);
    if (mime.startsWith("image/")) {
      const src = safeUrl(attachment.dataUrl) ?? safeUrl(attachment.url) ?? undefined;
      blocks.push({
        id,
        type: "image",
        source,
        status: src ? "ready" : "error",
        error: src ? undefined : "This image reference is not available.",
        src,
        alt: attachment.name || "Generated image",
        mime,
        width: attachment.width,
        height: attachment.height,
        prompt: attachment.prompt,
        generationId: attachment.generationId,
        messageId,
      });
    } else if (mime === "image/svg+xml") {
      blocks.push({ id, type: "unsupported", source, status: "unsupported", description: "SVG attachment needs its source text.", mime, messageId });
    } else {
      blocks.push({
        id,
        type: "attachment",
        source,
        status: "ready",
        name: attachment.name || "Attachment",
        mime: mime || "application/octet-stream",
        size: attachment.size,
        url: safeUrl(attachment.dataUrl) ?? safeUrl(attachment.url) ?? undefined,
        messageId,
      });
    }
  });
  return blocks;
}

/** Convert Markdown text plus provider attachments into ordered rich blocks. */
export function normalizeAssistantMessage(text: string, options: NormalizeOptions = {}): NormalizedMessage {
  const messageId = options.messageId || `msg-${Date.now().toString(36)}`;
  const source = options.source ?? "assistant";
  const parsed = parseMarkdown(text ?? "", { media: true });
  const blocks: RichBlock[] = [];
  if (parsed.tooLarge) {
    blocks.push({ id: blockId(messageId, 0, "text", "too-large"), type: "text", source, status: "ready", text: text ?? "", messageId });
  } else {
    parsed.blocks.forEach((ast, index) => {
      const base = { id: blockId(messageId, index, ast.type, JSON.stringify(ast).slice(0, 120)), source, status: "ready" as const, messageId };
      if (ast.type === "code") {
        const lang = (ast.lang || "").toLowerCase();
        const trimmed = ast.text.trim();
        if ((lang === "svg" || lang === "xml" || lang === "image/svg+xml") && looksLikeSvg(ast.text)) {
          blocks.push({ ...base, type: "svg", svgSource: ast.text });
          return;
        }
        if ((lang === "html-artifact" || lang === "artifact-html" || lang === "html+artifact") && trimmed) {
          blocks.push({ ...base, type: "html-artifact", html: ast.text, interactive: true });
          return;
        }
        if (lang === "chart" || lang === "chart-json") {
          const spec = parseChartSpec(ast.text);
          if (spec) {
            blocks.push({ ...base, type: "chart", spec });
            return;
          }
        }
        if (lang === "math" || lang === "latex" || lang === "tex") {
          blocks.push({ ...base, type: "math", tex: ast.text, display: true });
          return;
        }
        blocks.push({ ...base, type: "code", lang: ast.lang || "", text: ast.text });
        return;
      }
      if (ast.type === "paragraph") {
        const plain = ast.children.map((node) => node.type === "text" ? node.value : node.type === "break" ? "\n" : "").join("").trim();
        const displayMath = /^\$\$([\s\S]+)\$\$$/.exec(plain) || /^\\\[([\s\S]+)\\\]$/.exec(plain);
        if (displayMath) {
          blocks.push({ ...base, type: "math", tex: displayMath[1].trim(), display: true });
          return;
        }
        // A paragraph that is exactly one URL becomes a link-preview card
        // (metadata is fetched on demand from the card, never eagerly).
        if (/^https?:\/\/\S+$/i.test(plain) && safeUrl(plain)) {
          blocks.push({ ...base, type: "link", url: plain });
          return;
        }
      }
      blocks.push({ ...base, type: "markdown", ast });
    });
  }
  const attachments = attachmentBlocks(messageId, options.attachments, blocks.length, source);
  blocks.push(...attachments);
  return {
    schemaVersion: RICH_SCHEMA_VERSION,
    id: messageId,
    conversationId: options.conversationId,
    role: "assistant",
    source,
    blocks,
    createdAt: options.createdAt,
  };
}

export function normalizeUserMessage(text: string, images: string[] = [], options: NormalizeOptions = {}): NormalizedMessage {
  const messageId = options.messageId || `user-${Date.now().toString(36)}`;
  const blocks: RichBlock[] = [];
  if (text) blocks.push({ id: blockId(messageId, 0, "text", text.slice(0, 80)), type: "text", source: "user", status: "ready", text, messageId });
  images.forEach((src, index) => {
    const safe = safeUrl(src);
    blocks.push({
      id: blockId(messageId, blocks.length + index, "image", src.slice(0, 80)),
      type: "image",
      source: "user",
      status: safe ? "ready" : "error",
      error: safe ? undefined : "This image is not available.",
      src: safe ?? undefined,
      alt: `Pasted image ${index + 1}`,
      mime: /^data:([^;]+)/.exec(src)?.[1] || "image/png",
      messageId,
    });
  });
  return { schemaVersion: RICH_SCHEMA_VERSION, id: messageId, conversationId: options.conversationId, role: "user", source: "user", blocks, createdAt: options.createdAt };
}

/** Migrate any stored rich message (or legacy text) into the current schema. */
export function normalizeStoredMessage(raw: any, fallback: { id?: string; role?: "user" | "assistant" | "system"; text?: string } = {}): NormalizedMessage {
  if (raw && typeof raw === "object" && Array.isArray(raw.blocks)) {
    const blocks = raw.blocks.filter((block: any) => block && typeof block === "object" && typeof block.type === "string").map((block: any, index: number) => ({
      ...block,
      id: typeof block.id === "string" && block.id ? block.id : `b-${index}`,
      source: typeof block.source === "string" ? block.source : (raw.role === "user" ? "user" : "assistant"),
      status: typeof block.status === "string" ? block.status : "ready",
    })) as RichBlock[];
    return {
      schemaVersion: RICH_SCHEMA_VERSION,
      id: typeof raw.id === "string" ? raw.id : (fallback.id || "msg"),
      conversationId: typeof raw.conversationId === "string" ? raw.conversationId : undefined,
      role: raw.role === "user" || raw.role === "system" ? raw.role : "assistant",
      source: typeof raw.source === "string" ? raw.source : (raw.role === "user" ? "user" : "assistant"),
      blocks,
      createdAt: typeof raw.createdAt === "number" ? raw.createdAt : undefined,
    };
  }
  const role = fallback.role ?? (raw && (raw.role === "user" || raw.role === "system") ? raw.role : "assistant");
  const text = fallback.text ?? (raw && typeof raw.text === "string" ? raw.text : "");
  const messageId = fallback.id ?? (raw && typeof raw.id === "string" ? raw.id : undefined);
  return role === "user"
    ? normalizeUserMessage(text, [], { messageId })
    : normalizeAssistantMessage(text, { messageId, source: "assistant" });
}
