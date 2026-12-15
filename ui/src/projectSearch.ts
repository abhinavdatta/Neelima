// Project-wide filename + content search for the Files activity rail.
//
// The renderer has no filesystem access; this walks the workspace through the
// existing, already-confined Tauri commands (`ui_tree` + `ui_file_text`), the
// same ones the explorer and the native editor use. There is no new backend
// surface and no shell command: a search can only see what the explorer can
// see, and every read obeys the same credential policy.
//
// The walk is deliberately bounded. A repository with a huge or generated tree
// must never freeze the UI or pull gigabytes through IPC, so the search stops at
// documented limits and reports that it stopped rather than implying the whole
// tree was scanned.

export interface SearchEntry {
  name: string;
  dir: boolean;
  path: string;
}

export interface SearchIO {
  /** One directory listing, relative to the workspace root ("" = root). */
  list(dir: string): Promise<{ path: string; entries: SearchEntry[] }>;
  /** Exact on-disk text. Only used for files this module considers text. */
  read(path: string): Promise<string>;
}

export interface SearchLimits {
  maxEntries: number;
  maxFiles: number;
  maxDepth: number;
  maxMatches: number;
  maxPerFile: number;
  maxLineLength: number;
}

export const DEFAULT_SEARCH_LIMITS: SearchLimits = {
  maxEntries: 4000,
  maxFiles: 500,
  maxDepth: 8,
  maxMatches: 200,
  maxPerFile: 5,
  maxLineLength: 200,
};

/** Generated/vendor trees are skipped by name. `.git` and dotfiles are skipped
 *  too: they are not the user's project source and the explorer hides them. */
export const SKIP_DIRS = new Set([
  "node_modules", "bower_components", "target", "dist", "build", "out", "coverage",
  "vendor", "venv", "__pycache__", ".next", ".nuxt", ".turbo", ".cache", ".gradle",
  ".idea", ".vscode", ".svn", "bin", "obj",
]);

/** Text kinds the native editor can read. Binary assets are never fetched. */
const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "mdx", "json", "jsonc", "json5", "toml", "yaml", "yml",
  "xml", "svg", "csv", "log", "rs", "ts", "tsx", "mts", "cts", "js", "jsx", "mjs",
  "cjs", "html", "htm", "css", "scss", "less", "sh", "bash", "ps1", "bat", "py",
  "go", "java", "c", "h", "cpp", "hpp", "cs", "kt", "kts", "rb", "php", "swift",
  "lua", "pl", "r", "sql", "sol", "zig", "vue", "svelte", "dart", "scala", "ex",
  "exs", "erl", "hs", "proto", "graphql", "gql", "ini", "conf", "cfg", "config",
  "properties", "gradle", "tf", "tfvars", "hcl", "tex", "rst", "lock", "editorconfig",
]);

export function fileExtension(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  if (!name.includes(".")) return "";
  return name.slice(name.lastIndexOf(".") + 1).toLowerCase();
}

export function isSearchableFile(path: string): boolean {
  return TEXT_EXTENSIONS.has(fileExtension(path));
}

export function shouldSkipDirectory(dirPath: string): boolean {
  const name = (dirPath.split(/[\\/]/).pop() ?? dirPath).trim().toLowerCase();
  return !name || name.startsWith(".") || SKIP_DIRS.has(name);
}

export interface ContentHit {
  path: string;
  line: number;
  text: string;
}

export interface SearchResult {
  query: string;
  filenameHits: string[];
  contentHits: ContentHit[];
  /** Directories listed and entries looked at. */
  entriesScanned: number;
  filesScanned: number;
  /** Files that contain the query but could not be read (binary/sensitive). */
  readErrors: number;
  /** Human-readable reasons the result is not the whole project. */
  capped: string[];
  aborted: boolean;
  elapsedMs: number;
}

export interface SearchRunOptions {
  limits?: Partial<SearchLimits>;
  /** Cooperative cancellation: set `aborted.value = true` to stop the walk. */
  signal?: { aborted: boolean };
  now?: () => number;
}

/** Lines containing the query, bounded per file. Case-insensitive. */
export function contentMatches(
  content: string,
  query: string,
  limits: Pick<SearchLimits, "maxMatches" | "maxPerFile" | "maxLineLength">,
  alreadyFound = 0,
): { line: number; text: string }[] {
  const needle = query.toLowerCase();
  const out: { line: number; text: string }[] = [];
  if (!needle) return out;
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.toLowerCase().includes(needle)) continue;
    const text = line.trim().slice(0, limits.maxLineLength);
    out.push({ line: index + 1, text });
    if (out.length >= limits.maxPerFile) break;
    if (alreadyFound + out.length >= limits.maxMatches) break;
  }
  return out;
}

export function filenameMatches(path: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return false;
  const name = (path.split(/[\\/]/).pop() ?? path).toLowerCase();
  // A path match is useful for a query like "src/ui", so the whole relative
  // path counts; the basename is just the common case.
  return name.includes(needle) || path.toLowerCase().includes(needle);
}

/**
 * Walk the workspace breadth-first and collect filename and content matches.
 *
 * Breadth-first keeps shallow, user-authored files ahead of deep generated
 * ones, which matters when a limit truncates the result.
 */
export async function searchWorkspace(
  io: SearchIO,
  query: string,
  options: SearchRunOptions = {},
): Promise<SearchResult> {
  const limits: SearchLimits = { ...DEFAULT_SEARCH_LIMITS, ...options.limits };
  const now = options.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const started = now();
  const trimmed = query.trim();
  const result: SearchResult = {
    query: trimmed,
    filenameHits: [],
    contentHits: [],
    entriesScanned: 0,
    filesScanned: 0,
    readErrors: 0,
    capped: [],
    aborted: false,
    elapsedMs: 0,
  };
  if (!trimmed) return result;

  const queue: { path: string; depth: number }[] = [{ path: "", depth: 0 }];
  const listed = new Set<string>();
  let deepest = 0;

  while (queue.length) {
    if (options.signal?.aborted) { result.aborted = true; break; }
    const current = queue.shift()!;
    if (listed.has(current.path)) continue;
    listed.add(current.path);
    if (current.depth > deepest) deepest = current.depth;

    let listing: { path: string; entries: SearchEntry[] };
    try {
      listing = await io.list(current.path);
    } catch {
      continue;
    }

    for (const entry of listing.entries ?? []) {
      if (options.signal?.aborted) { result.aborted = true; break; }
      result.entriesScanned += 1;
      if (result.entriesScanned > limits.maxEntries) {
        result.capped.push(`Stopped after ${limits.maxEntries} files and folders.`);
        break;
      }
      if (entry.dir) {
        if (current.depth + 1 > limits.maxDepth) continue;
        if (shouldSkipDirectory(entry.path)) continue;
        queue.push({ path: entry.path, depth: current.depth + 1 });
        continue;
      }
      if (filenameMatches(entry.path, trimmed)) {
        result.filenameHits.push(entry.path);
        if (result.filenameHits.length >= limits.maxMatches) {
          result.capped.push(`Stopped at ${limits.maxMatches} file-name matches.`);
        }
      }
      if (result.contentHits.length >= limits.maxMatches) continue;
      if (!isSearchableFile(entry.path)) continue;
      if (result.filesScanned >= limits.maxFiles) {
        // One note per search, not one per skipped file: the limit is a property
        // of the result, and repeating it would bury the actual hits.
        if (!result.capped.some((note) => note.startsWith("Searched the contents"))) {
          result.capped.push(`Searched the contents of the first ${limits.maxFiles} text files only.`);
        }
        continue;
      }
      let text: string;
      try {
        text = await io.read(entry.path);
      } catch {
        result.readErrors += 1;
        continue;
      }
      result.filesScanned += 1;
      const hits = contentMatches(text, trimmed, limits, result.contentHits.length);
      for (const hit of hits) {
        if (result.contentHits.length >= limits.maxMatches) break;
        result.contentHits.push({ path: entry.path, line: hit.line, text: hit.text });
      }
      if (result.contentHits.length >= limits.maxMatches && !result.capped.some((note) => note.startsWith("Stopped at"))) {
        result.capped.push(`Stopped at ${limits.maxMatches} content matches.`);
      }
    }
    if (result.entriesScanned > limits.maxEntries) break;
  }

  if (deepest > limits.maxDepth) result.capped.push(`Only folders up to ${limits.maxDepth} levels deep were searched.`);
  result.elapsedMs = Math.max(0, Math.round(now() - started));
  return result;
}
