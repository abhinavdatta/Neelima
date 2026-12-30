import { useEffect, useMemo, useState } from "preact/hooks";
import { cmd } from "../tauri";
import type { TaskManagerProcess, TaskManagerSnapshot, TaskManagerResources, ProcessSort } from "../taskManager";
import { formatTaskManagerBytes, formatTaskManagerCpu, formatTaskManagerRate, sortTaskManagerProcesses, taskManagerChartPath } from "../taskManager";
import { toast } from "../store";
import { Icon } from "./Icon";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import ConsoleLogsPane from "./ConsoleLogsPane";

type TaskManagerTab = "overview" | "cpu-memory" | "storage-network" | "processes" | "system-processes" | "embedded" | "console";

const TABS: Array<{ id: TaskManagerTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "cpu-memory", label: "CPU & memory" },
  { id: "storage-network", label: "Storage & network" },
  { id: "processes", label: "Processes" },
  { id: "system-processes", label: "System processes" },
  { id: "embedded", label: "Embedded pages" },
  { id: "console", label: "Console" },
];

const INTERVALS = [1000, 2000, 5000];

export default function TaskManagerPane() {
  const [snapshot, setSnapshot] = useState<TaskManagerSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<TaskManagerTab>("overview");
  const [paused, setPaused] = useState(false);
  const [intervalMs, setIntervalMs] = useState(2000);
  const [sort, setSort] = useState<ProcessSort>("cpu");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [selected, setSelected] = useState<string | null>(null);
  const [pendingKill, setPendingKill] = useState<TaskManagerProcess | null>(null);
  const [history, setHistory] = useState<TaskManagerResources[]>([]);
  const [systemProcessQuery, setSystemProcessQuery] = useState("");
  const [systemProcessSort, setSystemProcessSort] = useState<"cpu" | "memory">("cpu");

  const acceptSnapshot = (next: TaskManagerSnapshot) => {
    setSnapshot(next);
    setHistory((current) => [...current, { ...next.resources, cpu_percent: next.system.cpu_percent, memory_bytes: next.system.memory_used_bytes }].slice(-60));
    setError(null);
    setSelected((current) => current && next.processes.some((row) => row.id === current)
      ? current
      : next.processes[0]?.id ?? null);
  };

  const refresh = async () => {
    setBusy(true);
    try {
      const next = await cmd.taskManagerSnapshot();
      acceptSnapshot(next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (paused) return;
    let mounted = true;
    const load = async () => {
      try {
        const next = await cmd.taskManagerSnapshot();
        if (!mounted) return;
        acceptSnapshot(next);
      } catch (cause) {
        if (mounted) setError(String(cause));
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), intervalMs);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [paused, intervalMs]);

  const processes = useMemo(
    () => snapshot ? sortTaskManagerProcesses(snapshot.processes, sort, direction) : [],
    [snapshot, sort, direction],
  );
  const selectedProcess = processes.find((process) => process.id === selected) ?? null;
  const runningCount = snapshot?.processes.filter((process) => process.status === "Running").length ?? 0;
  const systemProcesses = useMemo(() => {
    const query = systemProcessQuery.trim().toLocaleLowerCase();
    return (snapshot?.system.processes ?? [])
      .filter((process) => !query || process.name.toLocaleLowerCase().includes(query) || String(process.pid).includes(query))
      .sort((left, right) => systemProcessSort === "cpu"
        ? (right.cpu_percent ?? -1) - (left.cpu_percent ?? -1)
        : right.memory_bytes - left.memory_bytes)
      .slice(0, 300);
  }, [snapshot, systemProcessQuery, systemProcessSort]);
  const totalMemory = snapshot?.resources.memory_bytes ?? 0;
  const knownMemoryRows = snapshot?.resources.memory_bytes != null;
  const toggleSort = (key: ProcessSort) => {
    if (sort === key) setDirection((value) => value === "asc" ? "desc" : "asc");
    else { setSort(key); setDirection("desc"); }
  };

  const terminate = async () => {
    if (!pendingKill?.can_terminate || pendingKill.terminal_session_id == null) return;
    const sessionId = pendingKill.terminal_session_id;
    setPendingKill(null);
    try {
      await cmd.termKill(sessionId);
      toast("success", "Neelima terminal session stopped.");
      await refresh();
    } catch (cause) {
      toast("error", `Could not stop this terminal session: ${String(cause)}`);
      await refresh();
    }
  };

  const statusLabel = !snapshot ? "Starting" : snapshot.system.cpu_percent != null || snapshot.system.memory_total_bytes != null ? "Monitoring" : "Limited";

  return <section class="pane task-manager-page" aria-label="Neelima Task Manager">
    <header class="task-manager-header tm-head">
      <div>
        <span class="task-manager-eyebrow">Neelima system monitor</span>
        <h1>Task Manager</h1>
        <p>Inspect Neelima, its WebView2 processes and managed terminal sessions.</p>
      </div>
      <div class="tm-actions">
        <button type="button" class={`tm-action${paused ? " paused" : ""}`} onClick={() => setPaused((value) => !value)} aria-pressed={paused}>
          <Icon name={paused ? "play" : "pause"} size={14} /> {paused ? "Resume sampling" : "Pause sampling"}
        </button>
        <div class="tm-seg" role="group" aria-label="Sampling interval">
          {INTERVALS.map((value) => <button key={value} type="button" aria-pressed={intervalMs === value} onClick={() => { setIntervalMs(value); setPaused(false); }}>{value / 1000}s</button>)}
        </div>
        <button class="tm-action" type="button" onClick={() => void refresh()} disabled={busy} aria-label="Refresh Task Manager metrics">
          <Icon name="refresh" size={15} /> {busy ? "Refreshing…" : "Refresh now"}
        </button>
      </div>
    </header>

    <div class="tm-strip" role="status">
      <span class={`tm-chip ${statusLabel === "Monitoring" ? "ok" : statusLabel === "Limited" ? "warn" : "neutral"}`}><i />{statusLabel}</span>
      <span>Updated {snapshot ? new Date(Number(snapshot.sampled_at_ms)).toLocaleTimeString() : "—"}</span>
      <span>{paused ? "Sampling paused" : `Every ${intervalMs / 1000}s`}</span>
      <span>{history.length} samples kept · 2 min window</span>
      <span class="tm-strip-spacer" />
      <span>{snapshot?.active_agent_tasks ?? 0} active agent task{snapshot?.active_agent_tasks === 1 ? "" : "s"}</span>
    </div>

    {error ? <div class="task-manager-error" role="alert"><span>{error}</span><button type="button" onClick={() => void refresh()}>Retry</button></div> : null}

    <nav class="dc-nav tm-tabs" aria-label="Task Manager sections">
      {TABS.map((item) => <button key={item.id} type="button" class={tab === item.id ? "active" : ""} aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>{item.label}</button>)}
    </nav>

    {tab === "overview" ? <div class="tm-panel" role="tabpanel" aria-label="Overview">
      <section class="task-manager-chart-grid" aria-label="Resource usage graphs">
        <MetricChart title="System CPU" value={snapshot?.system.cpu_percent ?? null} values={history.map((item) => item.cpu_percent)} maximum={100} format={formatTaskManagerCpu} />
        <MetricChart title="Memory" value={snapshot?.system.memory_percent ?? null} values={history.map((item) => item.memory_bytes)} maximum={Math.max(1, ...history.map((item) => item.memory_bytes ?? 0))} format={(value) => formatTaskManagerBytes(value)} />
      </section>
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Neelima footprint</h2><p>Aggregated metrics for the tracked process group — the core app, WebView2 hosts and managed terminal sessions.</p></div><span>{runningCount} running</span></div>
        <div class="task-manager-summary">
          <SummaryCard label="Neelima memory" value={knownMemoryRows ? formatTaskManagerBytes(totalMemory) : "Not available"} detail="Tracked process group working set" />
          <SummaryCard label="CPU usage" value={snapshot?.resources.cpu_percent != null ? formatTaskManagerCpu(snapshot.resources.cpu_percent) : "Measuring…"} detail="Tracked Neelima processes" />
          <SummaryCard label="GPU usage" value={formatTaskManagerCpu(snapshot?.resources.gpu_percent ?? null)} detail="Windows GPU engine counters" />
          <SummaryCard label="Disk I/O" value={snapshot ? `${formatTaskManagerRate(snapshot.resources.disk_read_bytes_per_sec)} read` : "Measuring…"} detail={snapshot ? `${formatTaskManagerRate(snapshot.resources.disk_write_bytes_per_sec)} write` : "Process throughput"} />
          <SummaryCard label="Active processes" value={String(runningCount)} detail={`${snapshot?.active_agent_tasks ?? 0} active agent task${snapshot?.active_agent_tasks === 1 ? "" : "s"}`} />
          <SummaryCard label="Embedded pages" value={String(snapshot?.browser_tabs.length ?? 0)} detail="Provider WebView sessions" />
        </div>
      </section>
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>System snapshot</h2><p>{snapshot?.system.cpu_name ?? "CPU details unavailable"} · {snapshot?.system.logical_cores ?? 0} logical cores</p></div><span>Local device</span></div>
        <div class="task-manager-summary">
          <SummaryCard label="System CPU" value={formatTaskManagerCpu(snapshot?.system.cpu_percent ?? null)} detail={snapshot?.system.cpu_frequency_mhz ? `${snapshot.system.cpu_frequency_mhz} MHz` : "Usage warming up"} />
          <SummaryCard label="Physical memory" value={formatTaskManagerBytes(snapshot?.system.memory_used_bytes ?? null)} detail={snapshot ? `${formatTaskManagerCpu(snapshot.system.memory_percent)} used · ${formatTaskManagerBytes(snapshot.system.memory_available_bytes)} available of ${formatTaskManagerBytes(snapshot.system.memory_total_bytes)}` : "Measuring…"} />
          <SummaryCard label="Swap" value={formatTaskManagerBytes(snapshot?.system.swap_used_bytes ?? null)} detail={snapshot ? `${formatTaskManagerCpu(snapshot.system.swap_percent)} used · ${formatTaskManagerBytes(snapshot.system.swap_total_bytes)} total` : "Measuring…"} />
          <SummaryCard label="Network" value={snapshot ? `${formatTaskManagerRate(snapshot.system.network_received_bytes_per_sec)} down` : "Measuring…"} detail={snapshot ? `${formatTaskManagerRate(snapshot.system.network_transmitted_bytes_per_sec)} up · interface totals may overlap` : "Measuring…"} />
        </div>
      </section>
      {snapshot?.limitations.length ? <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Sampler notes</h2><p>Platform limitations the sampler reports alongside every snapshot.</p></div></div>
        {snapshot.limitations.map((limitation) => <p class="task-manager-note" key={limitation}>{limitation}</p>)}
      </section> : null}
      {!snapshot?.metrics_available ? <p class="task-manager-note">Neelima process-group metrics are unavailable on this platform or could not be read. The System processes tab shows available OS-level details.</p> : null}
    </div> : null}

    {tab === "cpu-memory" ? <div class="tm-panel" role="tabpanel" aria-label="CPU and memory">
      <section class="task-manager-chart-grid" aria-label="CPU and memory graphs">
        <MetricChart title="System CPU" value={snapshot?.system.cpu_percent ?? null} values={history.map((item) => item.cpu_percent)} maximum={100} format={formatTaskManagerCpu} />
        <MetricChart title="Memory" value={snapshot?.system.memory_percent ?? null} values={history.map((item) => item.memory_bytes)} maximum={Math.max(1, ...history.map((item) => item.memory_bytes ?? 0))} format={(value) => formatTaskManagerBytes(value)} />
      </section>
      <div class="tm-split">
        <section class="task-manager-section">
          <div class="task-manager-section-head"><div><h2>System resources</h2><p>Per-core utilisation sampled with the system snapshot · {snapshot?.system.cpu_name ?? "CPU details unavailable"} · {snapshot?.system.logical_cores ?? 0} logical cores</p></div><span>{snapshot?.system.cores.length ?? 0} cores</span></div>
          {snapshot?.system.cores.length ? <ul class="tm-core-list">{snapshot.system.cores.map((core, index) => <li key={`${core.name}-${index}`}>
            <span>{core.name || `Core ${index + 1}`}</span>
            <div class="tm-bar"><i style={{ width: `${Math.max(0, Math.min(100, core.usage_percent ?? 0))}%` }} /></div>
            <b>{formatTaskManagerCpu(core.usage_percent)}</b>
          </li>)}</ul> : <p class="task-manager-note">CPU samples are warming up.</p>}
        </section>
        <section class="task-manager-section">
          <div class="task-manager-section-head"><div><h2>Memory</h2><p>Physical memory and page file usage on this machine.</p></div></div>
          <div class="task-manager-summary tm-summary-narrow">
            <SummaryCard label="Physical memory" value={formatTaskManagerBytes(snapshot?.system.memory_used_bytes ?? null)} detail={snapshot ? `${formatTaskManagerCpu(snapshot.system.memory_percent)} used · ${formatTaskManagerBytes(snapshot.system.memory_available_bytes)} available of ${formatTaskManagerBytes(snapshot.system.memory_total_bytes)}` : "Measuring…"} />
            <SummaryCard label="Swap" value={formatTaskManagerBytes(snapshot?.system.swap_used_bytes ?? null)} detail={snapshot ? `${formatTaskManagerCpu(snapshot.system.swap_percent)} used · ${formatTaskManagerBytes(snapshot.system.swap_total_bytes)} total` : "Measuring…"} />
            <SummaryCard label="Neelima memory" value={knownMemoryRows ? formatTaskManagerBytes(totalMemory) : "Not available"} detail="Tracked process group working set" />
            <SummaryCard label="CPU usage" value={snapshot?.resources.cpu_percent != null ? formatTaskManagerCpu(snapshot.resources.cpu_percent) : "Measuring…"} detail="Tracked Neelima processes" />
          </div>
        </section>
      </div>
    </div> : null}

    {tab === "storage-network" ? <div class="tm-panel" role="tabpanel" aria-label="Storage and network">
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Storage volumes</h2><p>Mounted volumes and their current free space.</p></div><span>{snapshot?.system.disks.length ?? 0} volumes</span></div>
        {snapshot?.system.disks.length ? <div class="tm-volume-grid">{snapshot.system.disks.map((disk) => {
          const used = disk.total_bytes - disk.available_bytes;
          const percent = disk.total_bytes > 0 ? Math.round((used / disk.total_bytes) * 100) : 0;
          return <article class="tm-volume" key={`${disk.mount_point}-${disk.name}`}>
            <div class="tm-volume-head"><b>{disk.mount_point || disk.name || "Volume"}</b><small>{disk.file_system || "Filesystem unavailable"}{disk.removable ? " · removable" : ""}</small></div>
            <div class="tm-bar"><i style={{ width: `${percent}%` }} /></div>
            <div class="tm-volume-foot"><span>{formatTaskManagerBytes(used)} used</span><span>{formatTaskManagerBytes(disk.available_bytes)} free of {formatTaskManagerBytes(disk.total_bytes)}</span></div>
          </article>;
        })}</div> : <p class="task-manager-note">No accessible storage volumes were reported.</p>}
        <div class="task-manager-summary tm-summary-narrow">
          <SummaryCard label="Disk I/O" value={snapshot ? `${formatTaskManagerRate(snapshot.resources.disk_read_bytes_per_sec)} read` : "Measuring…"} detail={snapshot ? `${formatTaskManagerRate(snapshot.resources.disk_write_bytes_per_sec)} write · tracked Neelima processes` : "Process throughput"} />
          <SummaryCard label="GPU usage" value={formatTaskManagerCpu(snapshot?.resources.gpu_percent ?? null)} detail="Windows GPU engine counters" />
        </div>
      </section>
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Network interfaces</h2><p>Per-interface throughput sampled each refresh. Interface totals may overlap when multiple adapters carry the same traffic.</p></div><span>{snapshot?.system.network_interfaces.length ?? 0} interfaces</span></div>
        {snapshot?.system.network_interfaces.length ? <div class="task-manager-table-wrap"><table class="task-manager-table">
          <thead><tr><th>Interface</th><th>Received</th><th>Transmitted</th></tr></thead>
          <tbody>{snapshot.system.network_interfaces.map((network) => <tr key={network.name}>
            <td><strong>{network.name}</strong></td>
            <td>{formatTaskManagerRate(network.received_bytes_per_sec)}</td>
            <td>{formatTaskManagerRate(network.transmitted_bytes_per_sec)}</td>
          </tr>)}</tbody>
        </table></div> : <p class="task-manager-note">No network interfaces were reported.</p>}
        <div class="task-manager-summary tm-summary-narrow">
          <SummaryCard label="Network" value={snapshot ? `${formatTaskManagerRate(snapshot.system.network_received_bytes_per_sec)} down` : "Measuring…"} detail={snapshot ? `${formatTaskManagerRate(snapshot.system.network_transmitted_bytes_per_sec)} up` : "Measuring…"} />
        </div>
      </section>
    </div> : null}

    {tab === "processes" ? <div class="tm-panel tm-process-layout" role="tabpanel" aria-label="Processes">
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Processes</h2><p>Neelima, verified child processes and managed terminal sessions.</p></div><span>{processes.length} tracked</span></div>
        <div class="task-manager-table-wrap">
          <table class="task-manager-table">
            <thead><tr>
              <th><button type="button" onClick={() => toggleSort("name")}>Process{sort === "name" ? <Icon name={direction === "asc" ? "chevron-up" : "chevron-down"} size={11} class="task-sort-icon" /> : ""}</button></th>
              <th>PID</th><th>Parent</th><th>Type</th>
              <th><button type="button" onClick={() => toggleSort("cpu")}>CPU{sort === "cpu" ? <Icon name={direction === "asc" ? "chevron-up" : "chevron-down"} size={11} class="task-sort-icon" /> : ""}</button></th>
              <th>GPU</th><th><button type="button" onClick={() => toggleSort("memory")}>Memory{sort === "memory" ? <Icon name={direction === "asc" ? "chevron-up" : "chevron-down"} size={11} class="task-sort-icon" /> : ""}</button></th><th>Disk I/O</th>
              <th>Status</th><th>Actions</th>
            </tr></thead>
            <tbody>{processes.map((process) => <tr
              key={process.id}
              class={selected === process.id ? "selected" : ""}
              onClick={() => setSelected(process.id)}
              aria-selected={selected === process.id}
            >
              <td><strong>{process.name}</strong></td><td>{process.pid}</td><td>{process.parent_pid ?? "—"}</td><td>{process.kind}</td>
              <td>{formatTaskManagerCpu(process.cpu_percent)}</td><td>{formatTaskManagerCpu(process.gpu_percent)}</td><td>{formatTaskManagerBytes(process.working_set_bytes)}</td>
              <td>R {formatTaskManagerRate(process.disk_read_bytes_per_sec)} · W {formatTaskManagerRate(process.disk_write_bytes_per_sec)}</td>
              <td><span class={`task-manager-status ${process.status === "Running" ? "running" : "unavailable"}`}>{process.status}</span></td>
              <td>{process.can_terminate
                ? <button type="button" class="task-manager-danger" onClick={(event) => { event.stopPropagation(); setSelected(process.id); setPendingKill(process); }}>Stop</button>
                : <span class="task-manager-muted">—</span>}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p class="task-manager-note">Stop is available only for Neelima-managed terminal sessions; system processes stay read-only.</p>
      </section>
      <aside class="task-manager-details" aria-label="Process details">
        <div class="task-manager-section-head"><div><h2>Selected process</h2><p>{selectedProcess?.name ?? "Select a process"}</p></div></div>
        {selectedProcess ? <dl>
          <dt>Process ID</dt><dd>{selectedProcess.pid}</dd>
          <dt>Parent PID</dt><dd>{selectedProcess.parent_pid ?? "—"}</dd>
          <dt>Process type</dt><dd>{selectedProcess.kind}</dd>
          <dt>CPU</dt><dd>{formatTaskManagerCpu(selectedProcess.cpu_percent)}</dd>
          <dt>GPU</dt><dd>{formatTaskManagerCpu(selectedProcess.gpu_percent)}</dd>
          <dt>Working set</dt><dd>{formatTaskManagerBytes(selectedProcess.working_set_bytes)}</dd>
          <dt>Private memory</dt><dd>{formatTaskManagerBytes(selectedProcess.private_bytes)}</dd>
          <dt>Disk read</dt><dd>{formatTaskManagerRate(selectedProcess.disk_read_bytes_per_sec)}</dd>
          <dt>Disk write</dt><dd>{formatTaskManagerRate(selectedProcess.disk_write_bytes_per_sec)}</dd>
          <dt>Status</dt><dd>{selectedProcess.status}</dd>
          {selectedProcess.metrics_note ? <><dt>Metric note</dt><dd>{selectedProcess.metrics_note}</dd></> : null}
        </dl> : <p class="task-manager-empty">Process details appear here when you select a row.</p>}
      </aside>
    </div> : null}

    {tab === "system-processes" ? <div class="tm-panel" role="tabpanel" aria-label="System processes">
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>System processes</h2><p>Read-only process details from the local operating system; paths may be unavailable.</p></div><span>{systemProcesses.length} shown / {snapshot?.system.processes.length ?? 0}</span></div>
        <div class="task-manager-system-search"><input type="search" aria-label="Search system processes" placeholder="Filter by process name or PID" value={systemProcessQuery} onInput={(event) => setSystemProcessQuery(event.currentTarget.value)} /><div role="group" aria-label="Sort system processes"><button type="button" aria-pressed={systemProcessSort === "cpu"} onClick={() => setSystemProcessSort("cpu")}>CPU</button><button type="button" aria-pressed={systemProcessSort === "memory"} onClick={() => setSystemProcessSort("memory")}>Memory</button></div></div>
        {systemProcesses.length ? <div class="task-manager-table-wrap"><table class="task-manager-table"><thead><tr><th>Process</th><th>PID</th><th>CPU</th><th>Memory</th><th>Status</th></tr></thead><tbody>{systemProcesses.map((process) => <tr key={process.pid}><td title={process.executable_path ?? "Executable path unavailable"}><strong>{process.name || "Unknown process"}</strong></td><td>{process.pid}</td><td>{formatTaskManagerCpu(process.cpu_percent)}</td><td>{formatTaskManagerBytes(process.memory_bytes)}</td><td>{process.status}</td></tr>)}</tbody></table></div> : <p class="task-manager-empty">No matching system processes.</p>}
      </section>
    </div> : null}

    {tab === "embedded" ? <div class="tm-panel" role="tabpanel" aria-label="Embedded provider pages">
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Embedded provider pages</h2><p>The current Neelima provider WebView session.</p></div><span>{snapshot?.browser_tabs.length ?? 0} open</span></div>
        {snapshot?.browser_tabs.length ? <div class="task-manager-browser-list">{snapshot.browser_tabs.map((tabInfo) => <article class="task-manager-browser-row" key={tabInfo.id}>
          <span class="task-manager-browser-mark"><Icon name="compass" size={17} /></span>
          <div class="task-manager-browser-copy"><strong>{tabInfo.host ?? tabInfo.adapter_id} · WebView2</strong><span>{tabInfo.url || "URL not reported"}</span><small>{tabInfo.profile_id} · {tabInfo.status} · {tabInfo.process_count} processes (PID {tabInfo.process_ids.join(", ") || "unavailable"})</small></div>
          <div class="task-manager-browser-metrics"><span>{formatTaskManagerCpu(tabInfo.cpu_percent)} CPU</span><span>{formatTaskManagerBytes(tabInfo.working_set_bytes)}</span></div>
        </article>)}<p class="task-manager-note">{snapshot.browser_tabs[0].attribution_note}</p></div>
          : <div class="task-manager-empty">No embedded provider page is currently mounted.</div>}
      </section>
    </div> : null}

    {tab === "console" ? <div class="tm-panel tm-console-panel" role="tabpanel" aria-label="Console">
      <ConsoleLogsPane />
    </div> : null}

    <ConfirmDialog
      open={!!pendingKill}
      title="Stop terminal session?"
      message={`This will stop Neelima's managed ${pendingKill?.name ?? "terminal"} session. Any running command in that terminal will end.`}
      confirmLabel="Stop session"
      danger
      onCancel={() => setPendingKill(null)}
      onConfirm={() => { void terminate(); return false; }}
    />
  </section>;
}

function SummaryCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <article class="task-manager-summary-card"><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function MetricChart({ title, value, values, maximum, format, secondaryValues, secondaryLabel }: {
  title: string;
  value: number | null;
  values: Array<number | null>;
  maximum: number;
  format: (value: number | null) => string;
  secondaryValues?: Array<number | null>;
  secondaryLabel?: string;
}) {
  const primaryPath = taskManagerChartPath(values, 320, 90, maximum);
  const secondaryPath = secondaryValues ? taskManagerChartPath(secondaryValues, 320, 90, Math.max(maximum, ...secondaryValues.filter((sample): sample is number => sample != null))) : "";
  return <article class="task-manager-chart">
    <div class="task-manager-chart-head"><span>{title}</span><strong>{format(value)}</strong></div>
    <svg viewBox="0 0 320 90" preserveAspectRatio="none" role="img" aria-label={`${title} usage history`}>
      <line x1="0" y1="89" x2="320" y2="89" class="task-manager-chart-axis" />
      {primaryPath ? <path d={primaryPath} class="task-manager-chart-line" /> : null}
      {secondaryPath ? <path d={secondaryPath} class="task-manager-chart-line secondary" /> : null}
    </svg>
    {secondaryLabel ? <small><i class="task-manager-legend-primary" /> Read <i class="task-manager-legend-secondary" /> {secondaryLabel}</small> : <small>Recent samples · {values.length} kept</small>}
  </article>;
}
