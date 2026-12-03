// Pure helpers for the desktop status bar. Keeping the labels and visibility
// rules here means the footer shows only facts the application actually has,
// and the same rules are unit-testable without Tauri or a DOM.
import type { AgentState, Settings } from "./types";

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript React",
  js: "JavaScript",
  jsx: "JavaScript React",
  mjs: "JavaScript",
  cjs: "JavaScript",
  json: "JSON",
  md: "Markdown",
  mdx: "MDX",
  css: "CSS",
  scss: "SCSS",
  html: "HTML",
  htm: "HTML",
  py: "Python",
  rs: "Rust",
  toml: "TOML",
  yml: "YAML",
  yaml: "YAML",
  sh: "Shell",
  ps1: "PowerShell",
  java: "Java",
  c: "C",
  h: "C header",
  cpp: "C++",
  go: "Go",
  rb: "Ruby",
  php: "PHP",
  sql: "SQL",
  xml: "XML",
};

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "bmp"]);
const DATA_EXT = new Set(["json", "jsonc", "yaml", "yml", "toml", "xml", "csv", "lock"]);
const DOC_EXT = new Set(["md", "mdx", "txt", "pdf", "doc", "docx", "rtf"]);
const STYLE_EXT = new Set(["css", "scss", "sass", "less"]);
const CODE_EXT = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "rs", "go", "java", "c", "h",
  "cpp", "rb", "php", "sh", "ps1", "sql", "html", "htm", "vue", "svelte",
]);

/** Coarse file family used only for explorer icon colour. */
export function fileKind(path: string): "code" | "data" | "doc" | "style" | "image" | "other" {
  const ext = fileExtension(path);
  if (IMAGE_EXT.has(ext)) return "image";
  if (DATA_EXT.has(ext)) return "data";
  if (DOC_EXT.has(ext)) return "doc";
  if (STYLE_EXT.has(ext)) return "style";
  if (CODE_EXT.has(ext)) return "code";
  return "other";
}

export function fileExtension(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Short uppercase mark for the explorer row, e.g. TS, PY, MD. */
export function fileBadge(path: string): string {
  const ext = fileExtension(path);
  return (ext || "txt").slice(0, 3).toUpperCase();
}

export function languageLabel(path: string): string {
  const ext = fileExtension(path);
  return LANGUAGE_BY_EXT[ext] ?? (ext ? ext.toUpperCase() : "Plain text");
}

export function editorPositionText(line: number, column: number): string {
  const safeLine = Number.isFinite(line) && line > 0 ? Math.floor(line) : 1;
  const safeColumn = Number.isFinite(column) && column > 0 ? Math.floor(column) : 1;
  return `Ln ${safeLine}, Col ${safeColumn}`;
}

/** Live task state. Idle is deliberately absent so the bar stays compact. */
export function taskActivityLabel(agentState: AgentState, pendingApprovals: number): string | null {
  if (pendingApprovals > 0 || agentState === "awaiting_approval") {
    return pendingApprovals === 1 ? "Waiting for approval" : `Waiting for ${pendingApprovals} approvals`;
  }
  switch (agentState) {
    case "waiting_for_ai":
      return "Waiting for model";
    case "parsing":
      return "Reading reply";
    case "executing":
      return "Running tools";
    case "error":
      return "Task failed";
    case "cancelled":
      return "Task stopped";
    case "done":
      return "Task complete";
    default:
      return null;
  }
}

export type TerminalState = "closed" | "noworkspace" | "connecting" | "running" | "exited" | "error";

export function terminalStateLabel(state: TerminalState, open: boolean): string | null {
  if (!open || state === "closed") return null;
  switch (state) {
    case "noworkspace":
      return "Terminal · no project";
    case "connecting":
      return "Terminal · starting";
    case "running":
      return "Terminal · live";
    case "exited":
      return "Terminal · exited";
    case "error":
      return "Terminal · failed";
  }
}

/** Provider label from the same selected id the composer uses, without
 *  importing the composer component into the shell. */
export function providerLabel(selected: string, providers: any, settings: Settings | null): string {
  if (!selected) return "";
  if (selected.startsWith("web:")) {
    const profile = providers?.web?.find((item: any) => item.id === selected.slice(4));
    return profile?.name ?? "Web provider";
  }
  if (selected.startsWith("api:")) {
    const profile = providers?.api?.find((item: any) => item.id === selected.slice(4));
    return profile ? `${profile.name}${profile.model ? ` · ${profile.model}` : ""}` : "API provider";
  }
  if (selected === "ollama") {
    const model = settings?.providers?.ollama?.model;
    return `Ollama${model ? ` · ${model}` : ""}`;
  }
  if (selected === "lmstudio") {
    const model = settings?.providers?.lmstudio?.model;
    return `LM Studio${model ? ` · ${model}` : ""}`;
  }
  if (selected === "manual") return "Manual relay";
  return "Provider";
}
