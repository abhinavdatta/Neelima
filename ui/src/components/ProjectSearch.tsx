// Project search panel for the Files activity rail.
//
// It searches file names AND file contents through projectSearch.ts, which walks
// the workspace with the explorer's own Tauri commands. Results are bounded and
// the panel says so; a truncated search never pretends to be complete.
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore } from "../store";
import { cmd } from "../tauri";
import { Icon } from "./Icon";
import { searchWorkspace } from "../projectSearch";
import type { SearchResult } from "../projectSearch";

const DEBOUNCE_MS = 250;

export function ProjectSearch({ onOpen }: { onOpen: (path: string) => void }) {
  const s = useStore();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signal = useRef({ aborted: false });
  const inputRef = useRef<HTMLInputElement>(null);
  const workspace = s.activeWorkspacePath;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    signal.current.aborted = true;
    signal.current = { aborted: false };
    if (!workspace || !trimmed) {
      setResult(null);
      setRunning(false);
      setError(null);
      return;
    }
    const run = signal.current;
    const timer = window.setTimeout(() => {
      setRunning(true);
      setError(null);
      searchWorkspace(
        {
          list: async (dir) => {
            const listing = await cmd.tree(dir);
            return { path: listing.path, entries: listing.entries ?? [] };
          },
          read: async (path) => (await cmd.fileText(path)).content,
        },
        trimmed,
        { signal: run },
      )
        .then((next) => {
          if (run.aborted) return;
          setResult(next);
        })
        .catch((cause) => {
          if (run.aborted) return;
          setError(String(cause));
        })
        .finally(() => {
          if (!run.aborted) setRunning(false);
        });
    }, DEBOUNCE_MS);
    return () => { window.clearTimeout(timer); run.aborted = true; };
  }, [query, workspace]);

  const filenameHits = result?.filenameHits ?? [];
  const contentHits = result?.contentHits ?? [];
  const total = filenameHits.length + contentHits.length;
  const searched = query.trim().length > 0;
  const byFile = new Map<string, { line: number; text: string }[]>();
  for (const hit of contentHits) {
    const bucket = byFile.get(hit.path);
    if (bucket) bucket.push({ line: hit.line, text: hit.text });
    else byFile.set(hit.path, [{ line: hit.line, text: hit.text }]);
  }

  return (
    <div class="fw-search">
      <label class="fw-tree-filter fw-search-field">
        <Icon name="search" size={13} />
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder="Search file names and contents"
          aria-label="Search project files by name and content"
          spellcheck={false}
          onInput={(event: any) => setQuery(event.currentTarget.value)}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Escape" && query) {
              event.stopPropagation();
              setQuery("");
            }
          }}
        />
        {query ? <button type="button" class="ghost icon-button fw-filter-clear" aria-label="Clear project search" onClick={() => setQuery("")}><Icon name="close" size={12} /></button> : null}
      </label>

      <div class="fw-search-status" role="status" aria-live="polite">
        {!workspace
          ? "Open a project folder to search it."
          : running
            ? "Searching…"
            : result && searched
              ? `${total} ${total === 1 ? "result" : "results"} · ${result.filesScanned} ${result.filesScanned === 1 ? "file" : "files"} scanned`
              : searched ? "No results" : "Matches names and file contents."}
      </div>

      <div class="fw-search-results">
        {error ? <div class="ft-error" role="alert"><span>Search failed: {error}</span></div> : null}
        {result?.capped.length ? (
          <ul class="fw-search-capped">
            {result.capped.map((note) => <li key={note}>{note}</li>)}
          </ul>
        ) : null}
        {result?.aborted && searched ? <p class="fw-search-note">Search was replaced by a newer query.</p> : null}

        {!searched ? null : total === 0 && !running && !error ? (
          <div class="ft-empty"><p>Nothing matched “{query.trim()}”.</p></div>
        ) : null}

        {filenameHits.length ? (
          <section class="fw-search-group" aria-label="File-name matches">
            <h4>Files <span>{filenameHits.length}</span></h4>
            {filenameHits.map((path) => (
              <button type="button" class="fw-search-row" key={`name:${path}`} title={path} onClick={() => onOpen(path)}>
                <Icon name="file" size={13} />
                <span class="fw-search-name">{path.split(/[\\/]/).pop()}</span>
                <span class="fw-search-dir">{path}</span>
              </button>
            ))}
          </section>
        ) : null}

        {byFile.size ? (
          <section class="fw-search-group" aria-label="Content matches">
            <h4>In files <span>{contentHits.length}</span></h4>
            {[...byFile.entries()].map(([path, hits]) => (
              <div class="fw-search-file" key={`content:${path}`}>
                <button type="button" class="fw-search-file-head" title={path} onClick={() => onOpen(path)}>
                  <Icon name="file" size={13} />
                  <span class="fw-search-name">{path.split(/[\\/]/).pop()}</span>
                  <span class="fw-search-dir">{path}</span>
                </button>
                {hits.map((hit) => (
                  <button type="button" class="fw-search-hit" key={`${path}:${hit.line}`} title={`Open ${path}`} onClick={() => onOpen(path)}>
                    <span class="fw-search-line">{hit.line}</span>
                    <code>{hit.text}</code>
                  </button>
                ))}
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}

export default ProjectSearch;
