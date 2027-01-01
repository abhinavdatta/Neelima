import { useEffect, useMemo, useState } from "preact/hooks";
import { cmd } from "../tauri";
import type { TaskManagerProcess, TaskManagerSnapshot, TaskManagerResources, ProcessSort } from "../taskManager";
import { formatTaskManagerBytes, formatTaskManagerCpu, formatTaskManagerRate, sortTaskManagerProcesses, taskManagerChartPath } from "../taskManager";
import { toast } from "../store";
import { Icon, type IconName } from "./Icon";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import ConsoleLogsPane from "./ConsoleLogsPane";

/** Resource Monitor — remade presentation of TaskManagerPane (v4.8.0 mockup).
 *  Section tabs replace the single long page: Overview, CPU & memory,
 *  Storage & network, Processes, System processes, Embedded pages and the
 *  Console (diagnostics) tab, so the console now lives inside this page. */
type SectionTab = "overview" | "hardware" | "storage" | "processes" | "system" | "pages" | "console";

const TABS: Array<{ id: SectionTab; label: string; icon: IconName }> = [
  { id: "overview", label: "Overview", icon: "activity" },
  { id: "hardware", label: "CPU & memory", icon: "cpu" },
  { id: "storage", label: "Storage & network", icon: "drive" },
  { id: "processes", label: "Processes", icon: "layers" },
  { id: "system", label: "System processes", icon: "list" },
  { id: "pages", label: "Embedded pages", icon: "globe" },
  { id: "console", label: "Console", icon: "terminal" },
];

const INTERVALS = [1000, 2000, 5000];

export default function TaskManagerPane() {
  const [snapshot, setSnapshot] = useState<TaskManagerSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<SectionTab>("overview");
  const [paused, setPaused] = useState(false);
  const [intervalMs, setIntervalMs] = useState(2000);
  const [samples, setSamples] = useState(0);
  const [sort, setSort] = useState<ProcessSort>("cpu");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [selected, setSelected] = useState<string | null>(null);
  const [pendingKill, setPendingKill] = useState<TaskManagerProcess | null>(null);
  const [history, setHistory] = useState<TaskManagerResources[]>([]);
  const [systemProcessQuery, setSystemProcessQuery] = useState("");
  const [systemProcessSort, setSystemProcessSort] = useState<"cpu" | "memory">("cpu");

  const acceptSnapshot = (next: TaskManagerSnapshot) => {
    setSnapshot(next);
    setSamples((count) => count + 1);
    setHistory((current) => [...current, { ...next.resources, cpu_percent: next.system?.cpu_percent ?? null, memory_bytes: next.system?.memory_used_bytes ?? null }].slice(-48));
    setError(null);
    const nextProcesses = next.processes ?? [];
    setSelected((current) => current && nextProcesses.some((row) => row.id === current)
      ? current
      : nextProcesses[0]?.id ?? null);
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
    const interval = window.setInterval(() => void load(), intervalMs);
    return () => { mounted = false; window.clearInterval(interval); };
  }, [paused, intervalMs]);

  // A degraded sampler can omit any snapshot section. Every read below goes
  // through these normalized views, so the pane renders honest placeholders
  // ("Not available", zero counts) instead of crashing on a partial payload.
  const system = snapshot?.system;
  const resources = snapshot?.resources;
  const systemProcessRows = system?.processes ?? [];
  const browserTabs = snapshot?.browser_tabs ?? [];
  const limitations = snapshot?.limitations ?? [];
  const processes = useMemo(
    () => snapshot?.processes ? sortTaskManagerProcesses(snapshot.processes, sort, direction) : [],
    [snapshot, sort, direction],
  );
  const selectedProcess = processes.find((process) => process.id === selected) ?? null;
  const runningCount = (snapshot?.processes ?? []).filter((process) => process.status === "Running").length;
  const systemProcesses = useMemo(() => {
    const query = systemProcessQuery.trim().toLocaleLowerCase();
    return systemProcessRows
      .filter((process) => !query || process.name.toLocaleLowerCase().includes(query) || String(process.pid).includes(query))
      .sort((left, right) => systemProcessSort === "cpu"
        ? (right.cpu_percent ?? -1) - (left.cpu_percent ?? -1)
        : right.memory_bytes - left.memory_bytes)
      .slice(0, 300);
  }, [systemProcessRows, systemProcessQuery, systemProcessSort]);
  const totalMemory = resources?.memory_bytes ?? 0;
  const knownMemoryRows = resources?.memory_bytes != null;
  const monitoring = !!snapshot && (system?.cpu_percent != null || system?.memory_total_bytes != null);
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

  const updatedText = snapshot ? `Updated ${new Date(Number(snapshot.sampled_at_ms)).toLocaleTimeString()}` : "Updated —";

  return <section class="pane task-manager-page" aria-label="Neelima Task Manager">
    <header class="task-manager-header">
      <div>
        <span class="task-manager-eyebrow">Neelima system monitor</span>
        <h1>Task Manager</h1>
        <p>Inspect Neelima, its WebView2 processes and managed terminal sessions.</p>
      </div>
      <div class="task-manager-actions">
        <button type="button" aria-pressed={paused}
          class={"task-manager-hbtn" + (paused ? " paused" : "")}
          onClick={() => setPaused((value) => !value)}>
          <Icon name={paused ? "play" : "pause"} size={14} />
          {paused ? "Resume sampling" : "Pause sampling"}
        </button>
        <div class="task-manager-seg" role="group" aria-label="Sampling interval">
          {INTERVALS.map((ms) => <button type="button" key={ms} aria-pressed={intervalMs === ms}
            onClick={() => { setIntervalMs(ms); setPaused(false); }}>{ms / 1000}s</button>)}
        </div>
        <button class="task-manager-hbtn" type="button" onClick={() => void refresh()} disabled={busy} aria-label="Refresh Task Manager metrics">
          <Icon name="refresh" size={14} /> {busy ? "Refreshing…" : "Refresh now"}
        </button>
      </div>
    </header>

    {error ? <div class="task-manager-error" role="alert"><span>{error}</span><button type="button" onClick={() => void refresh()}>Retry</button></div> : null}

    <div class="task-manager-strip" aria-label="Sampler status">
      <span class={`task-manager-chip ${paused ? "warn" : monitoring ? "ok" : "limited"}`}>
        <i aria-hidden="true" />{paused ? "Paused" : monitoring ? "Monitoring" : "Starting"}
      </span>
      <span>{updatedText}</span>
      <span>{paused ? "sampling paused" : `every ${intervalMs / 1000}s`} · {samples} sample{samples === 1 ? "" : "s"} · 48 kept · window ≈ {(48 * intervalMs / 1000 / 60).toFixed(0)} min</span>
      <span class="task-manager-strip-spacer" />
      <span class="task-manager-chip limited"><i aria-hidden="true" />Live system data</span>
    </div>

    <div class="task-manager-tabs" role="tablist" aria-label="Task Manager sections">
      {TABS.map((entry) => <button key={entry.id} type="button" role="tab" id={`task-tab-${entry.id}`}
        aria-selected={tab === entry.id} aria-controls={`task-panel-${entry.id}`}
        class={tab === entry.id ? "active" : ""}
        onClick={() => setTab(entry.id)}>
        <Icon name={entry.icon} size={14} /><span>{entry.label}</span>
      </button>)}
    </div>

    <div class="task-manager-panel" id="task-panel-overview" role="tabpanel" aria-label="Overview" hidden={tab !== "overview"}>
      <div class="task-manager-summary">
        <SummaryCard label="System CPU" value={formatTaskManagerCpu(system?.cpu_percent ?? null)} detail={system?.cpu_name ?? "CPU usage warming up"} />
        <SummaryCard label="Physical memory" value={formatTaskManagerBytes(system?.memory_used_bytes ?? null)} detail={snapshot ? `${formatTaskManagerCpu(system?.memory_percent ?? null)} used · ${formatTaskManagerBytes(system?.memory_available_bytes ?? null)} available of ${formatTaskManagerBytes(system?.memory_total_bytes ?? null)}` : "Measuring…"} />
        <SummaryCard label="Swap" value={formatTaskManagerBytes(system?.swap_used_bytes ?? null)} detail={snapshot ? `${formatTaskManagerCpu(system?.swap_percent ?? null)} used · ${formatTaskManagerBytes(system?.swap_total_bytes ?? null)} total` : "Measuring…"} />
        <SummaryCard label="Network" value={snapshot ? `${formatTaskManagerRate(system?.network_received_bytes_per_sec ?? null)} down` : "Measuring…"} detail={snapshot ? `${formatTaskManagerRate(system?.network_transmitted_bytes_per_sec ?? null)} up · interface totals may overlap` : "Measuring…"} />
        <SummaryCard label="Neelima memory" value={knownMemoryRows ? formatTaskManagerBytes(totalMemory) : "Not available"} detail="Tracked process group working set" />
        <SummaryCard label="CPU usage" value={resources?.cpu_percent != null ? formatTaskManagerCpu(resources.cpu_percent) : "Measuring…"} detail="Tracked Neelima processes" />
        <SummaryCard label="GPU usage" value={formatTaskManagerCpu(resources?.gpu_percent ?? null)} detail="Windows GPU engine counters" />
        <SummaryCard label="Disk I/O" value={snapshot ? `${formatTaskManagerRate(resources?.disk_read_bytes_per_sec ?? null)} read` : "Measuring…"} detail={snapshot ? `${formatTaskManagerRate(resources?.disk_write_bytes_per_sec ?? null)} write` : "Process throughput"} />
        <SummaryCard label="Active processes" value={String(runningCount)} detail={`${snapshot?.active_agent_tasks ?? 0} active agent task${snapshot?.active_agent_tasks === 1 ? "" : "s"}`} />
        <SummaryCard label="Embedded pages" value={String(browserTabs.length)} detail="Provider WebView sessions" />
        <SummaryCard label="Overall status" value={!snapshot ? "Starting" : monitoring ? "Monitoring" : "Limited"} detail={!snapshot ? "Collecting first sample" : monitoring ? "System resources available" : "System resource metrics unavailable"} />
      </div>

      <div class="task-manager-chart-grid">
        <MetricChart title="System CPU" value={system?.cpu_percent ?? null} values={history.map((item) => item.cpu_percent)} maximum={100} format={formatTaskManagerCpu} />
        <MetricChart title="Memory" value={resources?.memory_bytes ?? null} values={history.map((item) => item.memory_bytes)} maximum={Math.max(1, ...history.map((item) => item.memory_bytes ?? 0))} format={formatTaskManagerBytes} />
        <MetricChart title="GPU" value={resources?.gpu_percent ?? null} values={history.map((item) => item.gpu_percent)} maximum={100} format={formatTaskManagerCpu} />
        <MetricChart title="Disk I/O" value={resources?.disk_read_bytes_per_sec ?? null} values={history.map((item) => item.disk_read_bytes_per_sec)} maximum={Math.max(1, ...history.map((item) => item.disk_read_bytes_per_sec ?? 0))} format={formatTaskManagerRate} secondaryValues={history.map((item) => item.disk_write_bytes_per_sec)} secondaryLabel="Write" />
      </div>

      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Neelima footprint</h2><p>Aggregated metrics for the tracked process group — the core app, WebView2 hosts and managed terminal sessions.</p></div><span>{samples} sample{samples === 1 ? "" : "s"}</span></div>
        <p class="task-manager-note task-manager-footprint-note">
          {snapshot ? `Working set ${formatTaskManagerBytes(resources?.memory_bytes ?? null)} · CPU ${formatTaskManagerCpu(resources?.cpu_percent ?? null)} · GPU ${formatTaskManagerCpu(resources?.gpu_percent ?? null)} · disk ${formatTaskManagerRate(resources?.disk_read_bytes_per_sec ?? null)} read / ${formatTaskManagerRate(resources?.disk_write_bytes_per_sec ?? null)} write` : "Waiting for the first sample."}
        </p>
      </section>

      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Sampler notes</h2><p>Platform limitations the sampler reports alongside every snapshot.</p></div></div>
        <div class="task-manager-limit-notes">
          {(limitations.length ? limitations : ["Sampler notes appear with the first snapshot."]).map((limitation) => <p class="task-manager-note" key={limitation}>{limitation}</p>)}
        </div>
      </section>
    </div>

    <div class="task-manager-panel" id="task-panel-hardware" role="tabpanel" aria-label="CPU and memory" hidden={tab !== "hardware"}>
      <div class="task-manager-hw-grid">
        <section class="task-manager-section">
          <div class="task-manager-section-head"><div><h2>Processor</h2><p>{system?.cpu_name ?? "CPU details unavailable"} · {system?.logical_cores ?? 0} logical cores{system?.cpu_frequency_mhz ? ` · ${system.cpu_frequency_mhz} MHz` : ""}</p></div><span>Per-core utilisation</span></div>
          <div class="task-manager-system-grid">
            <div><h3>CPU cores</h3>{system?.cores?.length ? <ul>{system.cores.map((core, index) => <li key={`${core.name}-${index}`}><span>{core.name || `Core ${index + 1}`}</span><b>{formatTaskManagerCpu(core.usage_percent)}</b></li>)}</ul> : <p class="task-manager-note">CPU samples are warming up.</p>}</div>
          </div>
        </section>
        <section class="task-manager-section">
          <div class="task-manager-section-head"><div><h2>Memory</h2><p>Physical memory and page file usage on this machine.</p></div><span>System totals</span></div>
          <div class="task-manager-mblock-wrap">
            <div class="task-manager-mblock">
              <div class="task-manager-mblock-head"><b>Physical memory</b><span>{formatTaskManagerCpu(system?.memory_percent ?? null)} used</span></div>
              <div class="task-manager-bar"><i style={`width:${Math.min(100, system?.memory_percent ?? 0)}%`} /></div>
              <div class="task-manager-mblock-foot"><span>{formatTaskManagerBytes(system?.memory_used_bytes ?? null)} used</span><span>{formatTaskManagerBytes(system?.memory_available_bytes ?? null)} available of {formatTaskManagerBytes(system?.memory_total_bytes ?? null)}</span></div>
            </div>
            <div class="task-manager-mblock">
              <div class="task-manager-mblock-head"><b>Swap</b><span>{formatTaskManagerCpu(system?.swap_percent ?? null)} used</span></div>
              <div class="task-manager-bar"><i style={`width:${Math.min(100, system?.swap_percent ?? 0)}%`} /></div>
              <div class="task-manager-mblock-foot"><span>{formatTaskManagerBytes(system?.swap_used_bytes ?? null)} used</span><span>{formatTaskManagerBytes(system?.swap_total_bytes ?? null)} total</span></div>
            </div>
          </div>
        </section>
      </div>
    </div>

    <div class="task-manager-panel" id="task-panel-storage" role="tabpanel" aria-label="Storage and network" hidden={tab !== "storage"}>
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Storage volumes</h2><p>Locally mounted volumes reported by the sampler.</p></div><span>{system?.disks?.length ?? 0} volume{(system?.disks?.length ?? 0) === 1 ? "" : "s"}</span></div>
        {system?.disks?.length ? <div class="task-manager-vol-grid">{system.disks.map((disk) => <article class="task-manager-vol" key={`${disk.mount_point}-${disk.name}`}>
          <div class="task-manager-vol-head"><b title={`${disk.file_system || "Filesystem unavailable"}${disk.removable ? " · removable" : ""}`}>{disk.mount_point || disk.name || "Volume"}</b><small>{disk.file_system || "Filesystem unavailable"}{disk.removable ? " · removable" : ""}</small></div>
          <div class="task-manager-bar"><i style={`width:${Math.min(100, disk.total_bytes > 0 ? (disk.total_bytes - disk.available_bytes) / disk.total_bytes * 100 : 0)}%`} /></div>
          <div class="task-manager-vol-foot"><span>{formatTaskManagerBytes(disk.total_bytes - disk.available_bytes)} used</span><span>{formatTaskManagerBytes(disk.total_bytes)} total</span></div>
        </article>)}</div> : <p class="task-manager-note task-manager-pad-note">No accessible storage volumes were reported.</p>}
      </section>
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Network interfaces</h2><p>Per-interface throughput sampled each refresh.</p></div><span>{system?.network_interfaces?.length ?? 0} interface{(system?.network_interfaces?.length ?? 0) === 1 ? "" : "s"}</span></div>
        {system?.network_interfaces?.length ? <div class="task-manager-table-wrap"><table class="task-manager-table"><thead><tr><th>Interface</th><th class="num">Received</th><th class="num">Transmitted</th></tr></thead><tbody>{system.network_interfaces.map((network) => <tr key={network.name}><td><strong>{network.name}</strong></td><td class="num">{formatTaskManagerRate(network.received_bytes_per_sec)}</td><td class="num">{formatTaskManagerRate(network.transmitted_bytes_per_sec)}</td></tr>)}</tbody></table></div> : <p class="task-manager-note task-manager-pad-note">No network interfaces were reported.</p>}
        <p class="task-manager-note task-manager-pad-note">Interface totals may overlap when multiple adapters carry the same traffic.</p>
      </section>
    </div>

    <div class="task-manager-panel" id="task-panel-processes" role="tabpanel" aria-label="Processes" hidden={tab !== "processes"}>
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
        {!snapshot?.metrics_available ? <p class="task-manager-note task-manager-pad-note">Neelima process-group metrics are unavailable on this platform or could not be read. The System processes list shows available OS-level details.</p> : null}
      </section>
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Selected process</h2><p>Metrics for the row selected above.</p></div><span>{selectedProcess?.name ?? "—"}</span></div>
        {selectedProcess ? <dl class="task-manager-detail-grid">
          <div><dt>Process ID</dt><dd>{selectedProcess.pid}</dd></div>
          <div><dt>Parent PID</dt><dd>{selectedProcess.parent_pid ?? "—"}</dd></div>
          <div><dt>Process type</dt><dd>{selectedProcess.kind}</dd></div>
          <div><dt>CPU</dt><dd>{formatTaskManagerCpu(selectedProcess.cpu_percent)}</dd></div>
          <div><dt>GPU</dt><dd>{formatTaskManagerCpu(selectedProcess.gpu_percent)}</dd></div>
          <div><dt>Working set</dt><dd>{formatTaskManagerBytes(selectedProcess.working_set_bytes)}</dd></div>
          <div><dt>Private memory</dt><dd>{formatTaskManagerBytes(selectedProcess.private_bytes)}</dd></div>
          <div><dt>Disk read</dt><dd>{formatTaskManagerRate(selectedProcess.disk_read_bytes_per_sec)}</dd></div>
          <div><dt>Disk write</dt><dd>{formatTaskManagerRate(selectedProcess.disk_write_bytes_per_sec)}</dd></div>
          <div><dt>Status</dt><dd>{selectedProcess.status}</dd></div>
          {selectedProcess.metrics_note ? <div class="task-manager-detail-wide"><dt>Metric note</dt><dd>{selectedProcess.metrics_note}</dd></div> : null}
        </dl> : <p class="task-manager-note task-manager-pad-note">Process details appear here when you select a row.</p>}
      </section>
    </div>

    <div class="task-manager-panel" id="task-panel-system" role="tabpanel" aria-label="System processes" hidden={tab !== "system"}>
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>System processes</h2><p>Read-only process details from the local operating system; paths may be unavailable.</p></div><span>{systemProcesses.length} shown / {systemProcessRows.length}</span></div>
        <div class="task-manager-system-search"><input type="search" aria-label="Search system processes" placeholder="Filter by process name or PID" value={systemProcessQuery} onInput={(event) => setSystemProcessQuery(event.currentTarget.value)} /><div role="group" aria-label="Sort system processes"><button type="button" aria-pressed={systemProcessSort === "cpu"} onClick={() => setSystemProcessSort("cpu")}>CPU</button><button type="button" aria-pressed={systemProcessSort === "memory"} onClick={() => setSystemProcessSort("memory")}>Memory</button></div></div>
        {systemProcesses.length ? <div class="task-manager-table-wrap"><table class="task-manager-table"><thead><tr><th>Process</th><th>PID</th><th>CPU</th><th>Memory</th><th>Status</th></tr></thead><tbody>{systemProcesses.map((process) => <tr key={process.pid}><td title={process.executable_path ?? "Executable path unavailable"}><strong>{process.name || "Unknown process"}</strong></td><td>{process.pid}</td><td>{formatTaskManagerCpu(process.cpu_percent)}</td><td>{formatTaskManagerBytes(process.memory_bytes)}</td><td>{process.status}</td></tr>)}</tbody></table></div> : <p class="task-manager-empty">No matching system processes.</p>}
      </section>
    </div>

    <div class="task-manager-panel" id="task-panel-pages" role="tabpanel" aria-label="Embedded pages" hidden={tab !== "pages"}>
      <section class="task-manager-section">
        <div class="task-manager-section-head"><div><h2>Embedded provider pages</h2><p>The current Neelima provider WebView session.</p></div><span>{browserTabs.length} open</span></div>
        {browserTabs.length ? <div class="task-manager-browser-list">{browserTabs.map((tab) => <article class="task-manager-browser-row" key={tab.id}>
          <span class="task-manager-browser-mark"><Icon name="compass" size={17} /></span>
          <div class="task-manager-browser-copy"><strong>{tab.host ?? tab.adapter_id} · WebView2</strong><span>{tab.url || "URL not reported"}</span><small>{tab.profile_id} · {tab.status} · {tab.process_count} processes (PID {tab.process_ids.join(", ") || "unavailable"})</small></div>
          <div class="task-manager-browser-metrics"><span>{formatTaskManagerCpu(tab.cpu_percent)} CPU</span><span>{formatTaskManagerBytes(tab.working_set_bytes)}</span></div>
        </article>)}<p class="task-manager-note">{browserTabs[0]?.attribution_note}</p></div>
          : <div class="task-manager-empty">No embedded provider page is currently mounted.</div>}
      </section>
    </div>

    <div class="task-manager-panel task-manager-panel--console" id="task-panel-console" role="tabpanel" aria-label="Console" hidden={tab !== "console"}>
      <ConsoleLogsPane />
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
    {secondaryLabel ? <small><i class="task-manager-legend-primary" /> Read <i class="task-manager-legend-secondary" /> {secondaryLabel}</small> : <small>Recent samples · {Math.round(48 * 2)}s window at the 2s interval</small>}
  </article>;
}
