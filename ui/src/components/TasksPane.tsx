// Full-page task history. The rail's Tasks panel remains the quick project /
// recent-task switcher; this view is the reference-aligned history surface and
// reuses the persisted transcript (no second task store).
import { useEffect, useMemo, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import type { TaskMeta, TranscriptEntry } from "../types";
import { taskStatusLabel, taskStatusTone } from "../taskStatus";
import {
  collectExecutions,
  executionStatusLabel,
  executionStatusTone,
  formatExecutionDuration,
  formatExitCode,
  summarizeExecutions,
} from "../executionHistory";
import { summarizeToolCall } from "../approvalSummary";
import { Icon } from "./Icon";
import { Loading } from "./ui/Loading";

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "done", label: "Completed" },
  { value: "running", label: "Running" },
  { value: "cancelled", label: "Interrupted" },
  { value: "error", label: "Failed" },
];

function matchesStatus(task: TaskMeta, status: string): boolean {
  if (status === "all") return true;
  const actual = String(task.status || "").toLowerCase();
  if (status === "done") return ["done", "completed", "success"].includes(actual);
  if (status === "cancelled") return ["cancelled", "interrupted"].includes(actual);
  if (status === "error") return ["error", "failed"].includes(actual);
  return actual === status;
}

function relativeTime(ms: number | null | undefined): string {
  if (!ms) return "—";
  const delta = Date.now() - ms;
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}

function fullDate(ms: number | null | undefined): string {
  return ms ? new Date(ms).toLocaleString() : "—";
}

function durationOf(task: TaskMeta): string {
  if (!task.started_ms || !task.ended_ms || task.ended_ms < task.started_ms) return "—";
  return formatExecutionDuration(task.ended_ms - task.started_ms) || "—";
}

export function TasksPane() {
  const s = useStore();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const tasks = s.tasks;
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tasks.filter((task) => {
      if (!matchesStatus(task, status)) return false;
      if (!needle) return true;
      return `${task.title} ${task.workspace} ${task.provider}`.toLowerCase().includes(needle);
    });
  }, [tasks, query, status]);

  const selected = selectedId ? tasks.find((task) => task.id === selectedId) ?? null : null;

  useEffect(() => {
    if (filtered.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (!selectedId || !filtered.some((task) => task.id === selectedId)) {
      setSelectedId(filtered[0].id);
    }
  }, [filtered, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setEntries([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    cmd.historyOpen(selectedId)
      .then((loaded) => {
        if (!cancelled) setEntries(Array.isArray(loaded) ? loaded : []);
      })
      .catch((error) => {
        if (cancelled) return;
        setEntries([]);
        toast("error", `Could not load this task's history: ${String(error)}`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const list = await cmd.historyTasks();
      setState({ tasks: list });
      if (selectedId) {
        const loaded = await cmd.historyOpen(selectedId);
        setEntries(Array.isArray(loaded) ? loaded : []);
      }
    } catch (error) {
      toast("error", `Could not refresh task history: ${String(error)}`);
    } finally {
      setRefreshing(false);
    }
  };

  const openTask = async (task: TaskMeta) => {
    try {
      const loaded = await cmd.historyOpen(task.id);
      setState({
        entries: Array.isArray(loaded) ? loaded : [],
        openTask: task,
        view: "chat",
        pendingCalls: [],
        taskId: null,
        commandChunks: {},
      });
    } catch (error) {
      toast("error", String(error));
    }
  };

  const executions = collectExecutions(entries, {
    taskId: selected?.id ?? "",
    taskTitle: selected?.title ?? "",
    workspace: selected?.workspace ?? "",
  });
  const summary = summarizeExecutions(executions);

  return (
    <section class="pane page-pane tasks-page" aria-label="Tasks">
      <header class="page-head">
        <div>
          <div class="eyebrow">Workspace history</div>
          <h2 class="page-title">Tasks</h2>
          <p class="page-sub">Review task runs, execution steps, and tool activity.</p>
        </div>
        <div class="page-actions">
          <button class="btn-quiet" disabled={refreshing} onClick={() => void refresh()}>
            <Icon name="refresh" size={14} /> {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </header>

      <div class="filter-bar card">
        <div class="search-field">
          <Icon name="search" size={15} />
          <input
            aria-label="Filter task history"
            placeholder="Filter task history…"
            value={query}
            onInput={(event: any) => setQuery(event.currentTarget.value)}
          />
        </div>
        <select aria-label="Filter task status" value={status} onChange={(event: any) => setStatus(event.currentTarget.value)}>
          {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>

      <div class="tasks-layout">
        <aside class="card task-list" aria-label="Recent tasks">
          <div class="card-head">
            <strong>Recent tasks</strong>
            <span class="micro">{filtered.length} {filtered.length === 1 ? "result" : "results"}</span>
          </div>
          {tasks.length === 0 ? (
            <div class="page-empty">
              <div class="empty-icon"><Icon name="history" size={18} /></div>
              <strong>No tasks yet</strong>
              <p class="small muted">Start a task in chat and it will appear here.</p>
              <button class="btn-quiet" onClick={() => setState({ view: "chat" })}>Start a task</button>
            </div>
          ) : filtered.length === 0 ? (
            <div class="page-empty">
              <strong>No matching tasks</strong>
              <p class="small muted">Clear the filter or choose a different status.</p>
              <button class="btn-quiet" onClick={() => { setQuery(""); setStatus("all"); }}>Clear filters</button>
            </div>
          ) : (
            <div class="task-list-rows">
              {filtered.map((task) => {
                const tone = taskStatusTone(task.status);
                return (
                  <button
                    class={`task-list-row${selected?.id === task.id ? " active" : ""}`}
                    key={task.id}
                    onClick={() => setSelectedId(task.id)}
                    aria-pressed={selected?.id === task.id}
                  >
                    <span class="task-list-main">
                      <strong>{task.title}</strong>
                      <span class="meta">{task.workspace || "No workspace"}</span>
                    </span>
                    <span class={`status-pill ${tone}`}>{taskStatusLabel(task.status)}</span>
                    <span class="task-list-time">{relativeTime(task.started_ms)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        <section class="card task-detail" aria-label="Task detail">
          {!selected ? (
            <div class="page-empty task-detail-empty">
              <div class="empty-icon"><Icon name="layers" size={18} /></div>
              <strong>Select a task</strong>
              <p class="small muted">Choose a recent task to inspect its execution timeline.</p>
            </div>
          ) : (
            <>
              <div class="detail-head">
                <div>
                  <div class="eyebrow">{selected.provider || "Provider not recorded"}</div>
                  <h3>{selected.title}</h3>
                  <p class="meta">{selected.workspace || "No workspace"}</p>
                </div>
                <span class={`status-pill ${taskStatusTone(selected.status)}`}>{taskStatusLabel(selected.status)}</span>
              </div>

              <div class="detail-meta">
                <div><span class="micro">Started</span><strong>{fullDate(selected.started_ms)}</strong></div>
                <div><span class="micro">Duration</span><strong>{durationOf(selected)}</strong></div>
                <div><span class="micro">Iterations</span><strong>{selected.iterations}</strong></div>
                <div><span class="micro">Steps</span><strong>{summary.total}</strong></div>
              </div>

              <div class="detail-actions">
                <button class="btn-ok" onClick={() => void openTask(selected)}>Open task</button>
                <span class="micro">Read-only preview · opening continues in chat</span>
              </div>

              <div class="timeline-head">
                <strong>Execution timeline</strong>
                <div class="exec-summary">
                  {summary.succeeded ? <span class="exec-count ok">{summary.succeeded} succeeded</span> : null}
                  {summary.failed ? <span class="exec-count error">{summary.failed} failed</span> : null}
                  {summary.rejected || summary.refused || summary.cancelled || summary.timedOut ? (
                    <span class="exec-count warn">{summary.rejected + summary.refused + summary.cancelled + summary.timedOut} stopped</span>
                  ) : null}
                </div>
              </div>

              {loading ? (
                <Loading class="task-detail-loading" label="Loading execution steps…" />
              ) : executions.length === 0 ? (
                <p class="dim">No tool or command executions were recorded for this task.</p>
              ) : (
                <ol class="task-timeline">
                  {executions.map((item) => {
                    const tone = executionStatusTone(item.status);
                    const intent = summarizeToolCall(item.tool, item.args, 110);
                    const started = item.started_ms ? new Date(item.started_ms).toLocaleTimeString() : "";
                    const duration = formatExecutionDuration(item.duration_ms);
                    const exit = formatExitCode(item.exit_code);
                    return (
                      <li class={`timeline-step status-${tone || "other"}`} key={item.key}>
                        <span class="timeline-dot" aria-hidden="true" />
                        <div class="timeline-body">
                          <div class="timeline-title">
                            <strong>{item.tool}</strong>
                            <span class="micro">#{item.callId}</span>
                            <span class={`exec-status exec-status-${tone || "other"}`}>{executionStatusLabel(item.status)}</span>
                          </div>
                          <div class="timeline-intent">
                            {intent.action}
                            {intent.target ? <code title={intent.target}>{intent.target}</code> : null}
                          </div>
                          <div class="timeline-meta">
                            {started ? <span>{started}</span> : null}
                            {duration ? <span>{duration}</span> : null}
                            {exit ? <span>{exit}</span> : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </>
          )}
        </section>
      </div>
    </section>
  );
}

export default TasksPane;
