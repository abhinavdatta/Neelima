import { useEffect, useMemo, useState } from "preact/hooks";
import { cmd } from "../tauri";
import type { TaskManagerProcess, TaskManagerSnapshot, TaskManagerResources, ProcessSort } from "../taskManager";
import { formatTaskManagerBytes, formatTaskManagerCpu, formatTaskManagerRate, sortTaskManagerProcesses, taskManagerChartPath } from "../taskManager";
import { toast } from "../store";
import { Icon } from "./Icon";
import { ConfirmDialog } from "./ui/ConfirmDialog";

export default function TaskManagerPane() {
  const [snapshot, setSnapshot] = useState<TaskManagerSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sort, setSort] = useState<ProcessSort>("cpu");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [selected, setSelected] = useState<string | null>(null);
  const [pendingKill, setPendingKill] = useState<TaskManagerProcess | null>(null);
  const [history, setHistory] = useState<TaskManagerResources[]>([]);
  const [systemProcessQuery, setSystemProcessQuery] = useState("");
  const [systemProcessSort, setSystemProcessSort] = useState<"cpu" | "memory">("cpu");

  const acceptSnapshot = (next: TaskManagerSnapshot) => {
    setSnapshot(next);
    setHistory((current) => [...current, { ...next.resources, cpu_percent: next.system.cpu_percent, memory_bytes: next.system.memory_used_bytes }].slice(-48));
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
    const interval = window.setInterval(() => void load(), 2000);
    return () => { mounted = false; window.clearInterval(interval); };
  }, []);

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

  return <section class="pane task-manager-page" aria-label="Neelima Task Manager">
    <header class="task-manager-header">
      <div><span class="task-manager-eyebrow">Neelima system monitor</span><h1>Task Manager</h1><p>Inspect Neelima, its WebView2 processes and managed terminal sessions.</p></div>
      <button class="task-manager-refresh" type="button" onClick={() => void refresh()} disabled={busy} aria-label="Refresh Task Manager metrics">
        <Icon name="refresh" size={15} /> {busy ? "Refreshing…" : "Refresh"}
      </button>
    </header>

    {error ? <div class="task-manager-error" role="alert"><span>{error}</span><button type="button" onClick={() => void refresh()}>Retry</button></div> : null}

    <div class="task-manager-summary" aria-label="Resource overview">
      <SummaryCard label="System CPU" value={formatTaskManagerCpu(snapshot?.system.cpu_percent ?? null)} detail={snapshot?.system.cpu_name ?? "CPU usage warming up"} />
      <SummaryCard label="Physical memory" value={formatTaskManagerBytes(snapshot?.system.memory_used_bytes ?? null)} detail={snapshot ? `${formatTaskManagerCpu(snapshot.system.memory_percent)} used · ${formatTaskManagerBytes(snapshot.system.memory_available_bytes)} available of ${formatTaskManagerBytes(snapshot.system.memory_total_bytes)}` : "Measuring…"} />
      <SummaryCard label="Swap" value={formatTaskManagerBytes(snapshot?.system.swap_used_bytes ?? null)} detail={snapshot ? `${formatTaskManagerCpu(snapshot.system.swap_percent)} used · ${formatTaskManagerBytes(snapshot.system.swap_total_bytes)} total` : "Measuring…"} />
      <SummaryCard label="Network" value={snapshot ? `${formatTaskManagerRate(snapshot.system.network_received_bytes_per_sec)} down` : "Measuring…"} detail={snapshot ? `${formatTaskManagerRate(snapshot.system.network_transmitted_bytes_per_sec)} up · interface totals may overlap` : "Measuring…"} />
      <SummaryCard label="Neelima memory" value={knownMemoryRows ? formatTaskManagerBytes(totalMemory) : "Not available"} detail="Tracked process group working set" />
      <SummaryCard label="CPU usage" value={snapshot?.resources.cpu_percent != null
        ? formatTaskManagerCpu(snapshot.resources.cpu_percent)
        : "Measuring…"} detail="Tracked Neelima processes" />
      <SummaryCard label="GPU usage" value={formatTaskManagerCpu(snapshot?.resources.gpu_percent ?? null)} detail="Windows GPU engine counters" />
      <SummaryCard label="Disk I/O" value={snapshot ? `${formatTaskManagerRate(snapshot.resources.disk_read_bytes_per_sec)} read` : "Measuring…"} detail={snapshot ? `${formatTaskManagerRate(snapshot.resources.disk_write_bytes_per_sec)} write` : "Process throughput"} />
      <SummaryCard label="Active processes" value={String(runningCount)} detail={`${snapshot?.active_agent_tasks ?? 0} active agent task${snapshot?.active_agent_tasks === 1 ? "" : "s"}`} />
      <SummaryCard label="Embedded pages" value={String(snapshot?.browser_tabs.length ?? 0)} detail="Provider WebView sessions" />
      <SummaryCard label="Overall status" value={!snapshot ? "Starting" : snapshot.system.cpu_percent != null || snapshot.system.memory_total_bytes != null ? "Monitoring" : "Limited"} detail={!snapshot ? "Collecting first sample" : snapshot.system.cpu_percent != null || snapshot.system.memory_total_bytes != null ? "System resources available" : "System resource metrics unavailable"} />
    </div>

    <div class="task-manager-layout">
      <div class="task-manager-main">
        <section class="task-manager-section task-manager-system" aria-label="System resources">
          <div class="task-manager-section-head"><div><h2>System resources</h2><p>{snapshot?.system.cpu_name ?? "CPU details unavailable"} · {snapshot?.system.logical_cores ?? 0} logical cores{snapshot?.system.cpu_frequency_mhz ? ` · ${snapshot.system.cpu_frequency_mhz} MHz` : ""}</p></div><span>Local device</span></div>
          <div class="task-manager-system-grid">
            <div><h3>CPU cores</h3>{snapshot?.system.cores.length ? <ul>{snapshot.system.cores.map((core, index) => <li key={`${core.name}-${index}`}><span>{core.name || `Core ${index + 1}`}</span><b>{formatTaskManagerCpu(core.usage_percent)}</b></li>)}</ul> : <p class="task-manager-note">CPU samples are warming up.</p>}</div>
            <div><h3>Storage volumes</h3>{snapshot?.system.disks.length ? <ul>{snapshot.system.disks.map((disk) => <li key={`${disk.mount_point}-${disk.name}`}><span title={`${disk.file_system || "Filesystem unavailable"}${disk.removable ? " · removable" : ""}`}>{disk.mount_point || disk.name || "Volume"}<small>{disk.file_system || "Filesystem unavailable"}{disk.removable ? " · removable" : ""}</small></span><b>{formatTaskManagerBytes(disk.total_bytes - disk.available_bytes)} / {formatTaskManagerBytes(disk.total_bytes)}</b></li>)}</ul> : <p class="task-manager-note">No accessible storage volumes were reported.</p>}</div>
            <div><h3>Network interfaces</h3>{snapshot?.system.network_interfaces.length ? <ul>{snapshot.system.network_interfaces.map((network) => <li key={network.name}><span>{network.name}</span><b>down {formatTaskManagerRate(network.received_bytes_per_sec)} · up {formatTaskManagerRate(network.transmitted_bytes_per_sec)}</b></li>)}</ul> : <p class="task-manager-note">No network interfaces were reported.</p>}</div>
          </div>
        </section>
        <section class="task-manager-chart-grid" aria-label="Resource usage graphs">
          <MetricChart title="System CPU" value={snapshot?.system.cpu_percent ?? null} values={history.map((item) => item.cpu_percent)} maximum={100} format={formatTaskManagerCpu} />
          <MetricChart title="GPU" value={snapshot?.resources.gpu_percent ?? null} values={history.map((item) => item.gpu_percent)} maximum={100} format={formatTaskManagerCpu} />
          <MetricChart title="Memory" value={snapshot?.resources.memory_bytes ?? null} values={history.map((item) => item.memory_bytes)} maximum={Math.max(1, ...history.map((item) => item.memory_bytes ?? 0))} format={formatTaskManagerBytes} />
          <MetricChart title="Disk I/O" value={snapshot?.resources.disk_read_bytes_per_sec ?? null} values={history.map((item) => item.disk_read_bytes_per_sec)} maximum={Math.max(1, ...history.map((item) => item.disk_read_bytes_per_sec ?? 0))} format={formatTaskManagerRate} secondaryValues={history.map((item) => item.disk_write_bytes_per_sec)} secondaryLabel="Write" />
        </section>
        <section class="task-manager-section">
          <div class="task-manager-section-head"><div><h2>Processes</h2><p>Neelima, verified child processes and managed terminal sessions</p></div><span>{processes.length} tracked</span></div>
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
          {!snapshot?.metrics_available ? <p class="task-manager-note">Neelima process-group metrics are unavailable on this platform or could not be read. The System processes list shows available OS-level details.</p> : null}
        </section>

        <section class="task-manager-section">
          <div class="task-manager-section-head"><div><h2>System processes</h2><p>Read-only process details from the local operating system; paths may be unavailable.</p></div><span>{systemProcesses.length} shown / {snapshot?.system.processes.length ?? 0}</span></div>
          <div class="task-manager-system-search"><input type="search" aria-label="Search system processes" placeholder="Filter by process name or PID" value={systemProcessQuery} onInput={(event) => setSystemProcessQuery(event.currentTarget.value)} /><div role="group" aria-label="Sort system processes"><button type="button" aria-pressed={systemProcessSort === "cpu"} onClick={() => setSystemProcessSort("cpu")}>CPU</button><button type="button" aria-pressed={systemProcessSort === "memory"} onClick={() => setSystemProcessSort("memory")}>Memory</button></div></div>
          {systemProcesses.length ? <div class="task-manager-table-wrap"><table class="task-manager-table"><thead><tr><th>Process</th><th>PID</th><th>CPU</th><th>Memory</th><th>Status</th></tr></thead><tbody>{systemProcesses.map((process) => <tr key={process.pid}><td title={process.executable_path ?? "Executable path unavailable"}><strong>{process.name || "Unknown process"}</strong></td><td>{process.pid}</td><td>{formatTaskManagerCpu(process.cpu_percent)}</td><td>{formatTaskManagerBytes(process.memory_bytes)}</td><td>{process.status}</td></tr>)}</tbody></table></div> : <p class="task-manager-empty">No matching system processes.</p>}
        </section>
        <section class="task-manager-section">
          <div class="task-manager-section-head"><div><h2>Embedded provider pages</h2><p>The current Neelima provider WebView session</p></div><span>{snapshot?.browser_tabs.length ?? 0} open</span></div>
          {snapshot?.browser_tabs.length ? <div class="task-manager-browser-list">{snapshot.browser_tabs.map((tab) => <article class="task-manager-browser-row" key={tab.id}>
            <span class="task-manager-browser-mark"><Icon name="compass" size={17} /></span>
            <div class="task-manager-browser-copy"><strong>{tab.host ?? tab.adapter_id} · WebView2</strong><span>{tab.url || "URL not reported"}</span><small>{tab.profile_id} · {tab.status} · {tab.process_count} processes (PID {tab.process_ids.join(", ") || "unavailable"})</small></div>
            <div class="task-manager-browser-metrics"><span>{formatTaskManagerCpu(tab.cpu_percent)} CPU</span><span>{formatTaskManagerBytes(tab.working_set_bytes)}</span></div>
          </article>)}<p class="task-manager-note">{snapshot.browser_tabs[0].attribution_note}</p></div>
            : <div class="task-manager-empty">No embedded provider page is currently mounted.</div>}
        </section>
      </div>

      <aside class="task-manager-details" aria-label="Process details">
        <div class="task-manager-section-head"><div><h2>Details</h2><p>{selectedProcess?.name ?? "Select a process"}</p></div></div>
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
        {snapshot?.limitations.map((limitation) => <p class="task-manager-note" key={limitation}>{limitation}</p>)}
        <small class="task-manager-sampled">Updated {snapshot ? new Date(Number(snapshot.sampled_at_ms)).toLocaleTimeString() : "—"} · refreshes every 2 seconds while open</small>
      </aside>
    </div>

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
    {secondaryLabel ? <small><i class="task-manager-legend-primary" /> Read <i class="task-manager-legend-secondary" /> {secondaryLabel}</small> : <small>Recent samples · 2 sec interval</small>}
  </article>;
}
