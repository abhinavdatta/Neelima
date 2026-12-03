// Search: task history search (title + workspace), aligned with the reference
// results page. The backend still owns matching; the segmented control only
// narrows the returned rows to the field the user chose.
import { useMemo, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import type { TaskMeta } from "../types";
import { taskStatusLabel, taskStatusTone } from "../taskStatus";
import { Icon } from "./Icon";

type SearchMode = "title" | "workspace";

export function SearchPane() {
  const s = useStore();
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<SearchMode>("title");
  const [searched, setSearched] = useState(false);

  const run = async () => {
    try {
      const query = q.trim();
      const results = query ? await cmd.searchTasks(query) : await cmd.historyTasks();
      setState({ searchResults: results, searchQuery: query });
      setSearched(true);
    } catch (error) {
      toast("error", String(error));
    }
  };

  const clear = () => {
    setQ("");
    setState({ searchQuery: "", searchResults: [] });
    setSearched(false);
  };

  const source = searched ? s.searchResults : s.tasks;
  const hasTasks = source.length > 0;
  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return source;
    return source.filter((task) => {
      const haystack = mode === "title"
        ? task.title
        : `${task.workspace} ${task.provider}`;
      return haystack.toLowerCase().includes(needle);
    });
  }, [source, q, mode]);

  const open = async (task: TaskMeta) => {
    try {
      const entries = await cmd.historyOpen(task.id);
      setState({
        entries: Array.isArray(entries) ? entries : [],
        openTask: task,
        view: "chat",
        taskId: null,
        pendingCalls: [],
        commandChunks: {},
      });
    } catch (error) {
      toast("error", String(error));
    }
  };

  return (
    <section class="pane page-pane search-page" aria-label="Search">
      <header class="page-head">
        <div>
          <div class="eyebrow">Task history</div>
          <h2 class="page-title">Search</h2>
          <p class="page-sub">Find previous tasks by title and workspace.</p>
        </div>
      </header>

      <section class="card search-card">
        <div class="search-field search-field-lg">
          <Icon name="search" size={17} />
          <input
            autoFocus
            aria-label="Search task titles"
            placeholder={mode === "title" ? "Search task titles…" : "Search workspaces…"}
            value={q}
            onInput={(event: any) => setQ(event.currentTarget.value)}
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key === "Enter") void run();
            }}
          />
          <button class="btn-ok" onClick={() => void run()}>Search</button>
        </div>
        <div class="search-filter-row">
          <div class="segmented" role="group" aria-label="Search field">
            <button
              class={mode === "title" ? "active" : ""}
              aria-pressed={mode === "title"}
              onClick={() => setMode("title")}
            >Title</button>
            <button
              class={mode === "workspace" ? "active" : ""}
              aria-pressed={mode === "workspace"}
              onClick={() => setMode("workspace")}
            >Workspace</button>
          </div>
          <span class="micro">Searches task titles and workspace names only.</span>
        </div>
      </section>

      <section class="card search-results-card">
        <div class="card-head">
          <strong>Matching tasks</strong>
          <span class="micro">{results.length} {results.length === 1 ? "result" : "results"}</span>
        </div>

        {results.length === 0 ? (
          <div class="page-empty">
            <div class="empty-icon"><Icon name="search" size={18} /></div>
            <strong>
              {searched && s.searchQuery
                ? `No tasks matched “${s.searchQuery}”`
                : hasTasks ? "No tasks match this filter" : "No task history yet"}
            </strong>
            <p class="small muted">
              {searched && s.searchQuery
                ? "Try the other field, or clear the search."
                : hasTasks
                  ? "Try the other field, or clear the filter."
                  : "Start a task and its saved run will appear here."}
            </p>
            {searched || hasTasks ? (
              <button class="btn-quiet" onClick={clear}>Clear filters</button>
            ) : (
              <button class="btn-quiet" onClick={() => setState({ view: "chat" })}>Start a task</button>
            )}
          </div>
        ) : (
          <div class="result-list">
            {results.slice(0, 50).map((task) => (
              <button class="result-row" key={task.id} onClick={() => void open(task)} title={task.title}>
                <span class="result-main">
                  <strong>{task.title}</strong>
                  <span class="meta">
                    {task.workspace || "No workspace"} · {new Date(task.started_ms).toLocaleString()}
                  </span>
                </span>
                <span class="result-provider micro">{task.provider || "manual"}</span>
                <span class={`status-pill ${taskStatusTone(task.status)}`}>{taskStatusLabel(task.status)}</span>
                <Icon name="chevron-right" size={15} class="result-arrow" />
              </button>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}

export default SearchPane;
