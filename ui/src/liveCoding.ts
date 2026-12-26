// v1.3.0 — API Live Coding Workspace core (pure logic).
//
// Parses streamed model output into staged files, renders a line diff for the
// change preview and drives the apply path through the SAME file pipeline the
// editor uses (`ui_file_save` with its mandatory `expected_original`
// baseline), so generated output, editor drafts and saved files stay clearly
// separated. Unit tested by ui/tests/live-coding.test.js.

export interface StagedFile {
  /** Workspace-relative path (validated — never absolute, never escaping). */
  path: string;
  /** The generated content to apply. */
  content: string;
  /** The workspace content at staging time (empty string = new file). */
  original: string;
  /** True when the file does not exist in the workspace yet. */
  isNew: boolean;
  /** Applied with success (the save's verified result). */
  applied: boolean;
}

/** Sanitize a model-suggested path: workspace-relative, no traversal, no
 *  Windows device names, no backslashes. Returns null when unusable. */
export function sanitizeWorkspacePath(raw: string): string | null {
  const path = raw.trim().replace(/\\/g, "/");
  if (!path || path.length > 260) return null;
  if (/^[a-zA-Z]:/.test(path) || path.startsWith("//") || path.startsWith("/")) return null;
  const parts = path.split("/").filter((part) => part.length > 0);
  if (!parts.length) return null;
  for (const part of parts) {
    if (part === "." || part === "..") return null;
    // Windows reserves the device names for ANY extension (com1.md too).
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.[^.]*)?$/i.test(part)) return null;
    if (/[<>:"|?*\u0000-\u001f]/.test(part)) return null;
  }
  return parts.join("/");
}

/** Parse fenced code blocks with a path hint in the fence info string.
 *  Supported forms: ```lang path=src/a.ts, ```src/a.ts, ```lang src/a.ts.
 *  Blocks without a usable path are ignored for staging (they stay in the
 *  stream view as plain markdown). Fenced blocks for `math`/`chart`/`svg`
 *  specializations are never staged. */
export function parseLiveCodeFiles(streamText: string): { path: string; content: string }[] {
  const out: { path: string; content: string }[] = [];
  const fence = /(?:^|\n)([ \t]*)(`{3,}|~{3,})[ \t]*([^\n]*)\n/;
  const rest = streamText;
  let index = 0;
  const seen = new Map<string, number>();
  while (index < rest.length) {
    const match = fence.exec(rest.slice(index));
    if (!match) break;
    const info = (match[3] ?? "").trim();
    const fenceToken = match[2];
    const bodyStart = index + match.index + match[0].length;
    const closing = rest.indexOf("\n" + fenceToken, bodyStart);
    if (closing === -1) break; // unterminated fence: keep waiting (streaming)
    const content = rest.slice(bodyStart, closing);
    index = closing + 1 + fenceToken.length;
    const lower = info.toLowerCase();
    if (["math", "latex", "tex", "chart", "chart-json", "svg", "html-artifact", "artifact-html", "html+artifact"].includes(lower)) continue;
    let candidate: string | null = null;
    const pathEq = /(?:^|\s)path=([^\s]+)/i.exec(info);
    if (pathEq) candidate = pathEq[1];
    if (!candidate) {
      const tokens = info.split(/\s+/).filter(Boolean);
      for (const token of tokens) {
        if (/^(text|txt|code)$/i.test(token)) continue;
        if (/\.[a-z0-9]{1,12}$/i.test(token)) { candidate = token; break; }
      }
    }
    const path = candidate ? sanitizeWorkspacePath(candidate) : null;
    if (!path) continue;
    if (content.trim().length === 0) continue;
    const occurrences = seen.get(path) ?? 0;
    seen.set(path, occurrences + 1);
    // Later blocks for the same path win: the model refined the file.
    const existing = out.find((file) => file.path === path);
    if (existing) existing.content = content;
    else out.push({ path, content });
  }
  return out;
}

/** Simple LCS-based line diff for the change preview. Returns hunks with
 *  stable, bounded output (cap protects the renderer from pathological
 *  inputs — the full content is still what gets applied). */
export interface DiffLine { kind: "same" | "add" | "del"; text: string }

export function diffLines(original: string, staged: string, maxLines = 2000): DiffLine[] {
  const a = original.length ? original.split("\n") : [];
  const b = staged.length ? staged.split("\n") : [];
  // Trim common prefix/suffix first: the O(n*m) table then covers the real
  // change instead of the whole file.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const table: number[][] = Array.from({ length: midA.length + 1 }, () => new Array(midB.length + 1).fill(0));
  for (let i = midA.length - 1; i >= 0; i -= 1) {
    for (let j = midB.length - 1; j >= 0; j -= 1) {
      table[i][j] = midA[i] === midB[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  const push = (kind: DiffLine["kind"], text: string) => {
    if (out.length < maxLines) out.push({ kind, text });
  };
  let i = 0, j = 0;
  for (let k = 0; k < start; k += 1) push("same", a[k]);
  while (i < midA.length && j < midB.length) {
    if (midA[i] === midB[j]) { push("same", midA[i]); i += 1; j += 1; }
    else if (table[i + 1][j] >= table[i][j + 1]) { push("del", midA[i]); i += 1; }
    else { push("add", midB[j]); j += 1; }
  }
  while (i < midA.length) { push("del", midA[i]); i += 1; }
  while (j < midB.length) { push("add", midB[j]); j += 1; }
  for (let k = endA; k < a.length; k += 1) push("same", a[k]);
  return out;
}

/** Summarise a diff for the staged-file list: counts plus a bounded preview. */
export function diffSummary(original: string, staged: string): { added: number; removed: number; same: number } {
  let added = 0, removed = 0, same = 0;
  for (const line of diffLines(original, staged, Number.MAX_SAFE_INTEGER)) {
    if (line.kind === "add") added += 1;
    else if (line.kind === "del") removed += 1;
    else same += 1;
  }
  return { added, removed, same };
}
