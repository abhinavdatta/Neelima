// Developer debug workspace.
//
// A real diagnostic surface: every number below is measured from the rendered
// document, the bounded collectors in diagnostics/core, or a stylesheet scan.
// Nothing is seeded, simulated or marked as passing unless it actually ran.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { Icon, type IconName } from "../components/Icon";
import { cmd } from "../tauri";
import { copyCanvasToClipboard } from "../screenshot/compose";
import {
  clearDiagnostics,
  diagnosticsSnapshot,
  events as eventRing,
  errors as errorRing,
  interactions,
  recordEvent,
  setDiagnosticsPaused,
  subscribeDiagnostics,
  type DiagnosticEntry,
} from "./diagnostics/core";
import {
  CHECK_PHASES,
  FrameSampler,
  controlAudit,
  describeElement,
  openMenuReports,
  runSelfChecks,
  scanLayout,
  type CheckPhase,
  type ElementReport,
  type FrameStats,
  type LayoutDefect,
  type SelfCheck,
} from "./diagnostics/inspect";
import { fitMenuPosition } from "./diagnostics/bounds";
import { openMotionLab } from "../motion/labUnlock";
import { MOTION_DURATIONS, MOTION_EASINGS, PRESS_SCALE } from "../motion";
import { DEVELOPER_OPEN_EVENT, enableDeveloper, revealDeveloper, type DeveloperTab } from "./open";
import "./developer.css";

const TABS: { id: DeveloperTab; label: string; icon: IconName }[] = [
  { id: "overview", label: "Overview", icon: "info" },
  { id: "features", label: "Features", icon: "camera" },
  { id: "diagnostics", label: "Diagnostics", icon: "shield" },
  { id: "events", label: "Events", icon: "layers" },
  { id: "inspector", label: "UI inspector", icon: "search" },
  { id: "buttons", label: "Buttons", icon: "grid" },
  { id: "menus", label: "Context menus", icon: "menu" },
  { id: "animations", label: "Animations", icon: "spark" },
  { id: "performance", label: "Performance", icon: "terminal" },
  { id: "tests", label: "Tests", icon: "check" },
  { id: "security", label: "Security", icon: "lock" },
  { id: "reports", label: "Reports", icon: "file" },
];

const LEVELS = ["all", "error", "warn", "info", "debug"] as const;

function time(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

function ownText(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

export function DeveloperMode() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<DeveloperTab>("overview");
  const [tick, setTick] = useState(0);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const s = useStore();

  // Shortcut + Settings entry. Both preserve the view underneath.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Ctrl+Shift+D is a common browser/editor binding, so the developer
      // workspace asks for Alt as well; holding a key down must not toggle it.
      if (event.repeat) return;
      // Match the physical key as well as the character: on a non-US layout the
      // D key can produce a different `key`, and Shift makes it uppercase.
      const isD = event.code === "KeyD" || event.key.toLowerCase() === "d";
      if (!event.ctrlKey || !event.shiftKey || !event.altKey || !isD) return;
      // No document.hasFocus() gate: a background window never receives the
      // keydown, while the native window can be focused with the DOM focus on
      // its frame. The old gate made the shortcut silently do nothing there.
      event.preventDefault();
      // The same shortcut is the deliberate way back from a hidden entry, just
      // like Android's Developer Options. It also opens the panel as before.
      if (revealDeveloper()) toast("info", "Developer Mode is visible again.");
      setOpen((current) => {
        if (!current) {
          enableDeveloper();
          opener.current = document.activeElement as HTMLElement | null;
        }
        return !current;
      });
    };
    const onRequest = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: DeveloperTab }>).detail;
      if (detail?.tab) setTab(detail.tab);
      opener.current = document.activeElement as HTMLElement | null;
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(DEVELOPER_OPEN_EVENT, onRequest);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(DEVELOPER_OPEN_EVENT, onRequest);
    };
  }, []);

  // Throttled live updates: the panel must not re-render for every frame of a
  // busy animation or every IPC call.
  useEffect(() => {
    if (!open) return;
    let last = 0;
    let pending = 0;
    return subscribeDiagnostics(() => {
      const now = Date.now();
      if (now - last < 250) {
        if (pending) return;
        pending = window.setTimeout(() => { pending = 0; last = Date.now(); setTick((n) => n + 1); }, 260);
        return;
      }
      last = now;
      setTick((n) => n + 1);
    });
  }, [open]);

  const close = () => {
    setOpen(false);
    const target = opener.current;
    opener.current = null;
    queueMicrotask(() => target?.focus?.());
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest(".developer-mode input, .developer-mode textarea")) return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    queueMicrotask(() => panelRef.current?.focus());
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!open) return null;

  return (
    <div class="developer-backdrop" role="presentation" onPointerDown={(event: PointerEvent) => { if (event.target === event.currentTarget) close(); }}>
      <div
        class="developer-mode"
        role="dialog"
        aria-modal="true"
        aria-labelledby="developer-title"
        ref={panelRef}
        tabIndex={-1}
      >
        <header class="dev-head">
          <div class="dev-title">
            <span class="dev-kicker">DEVELOPER</span>
            <h2 id="developer-title">Debug Mode</h2>
            <span class="dev-shortcut" title="Global shortcut">Ctrl+Shift+Alt+D</span>
          </div>
          <div class="dev-head-actions">
            <span class={`dev-live${diagnosticsSnapshot().paused ? " paused" : ""}`}><i aria-hidden="true" />{diagnosticsSnapshot().paused ? "Collection paused" : "Collecting"}</span>
            <button class="ghost icon-button" aria-label="Close debug mode" title="Close (Esc)" onClick={close}><Icon name="close" size={16} /></button>
          </div>
        </header>
        <div class="dev-layout">
          <nav class="dev-nav" role="tablist" aria-label="Developer sections" aria-orientation="vertical">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={tab === entry.id}
                tabIndex={tab === entry.id ? 0 : -1}
                class={tab === entry.id ? "active" : ""}
                onClick={() => setTab(entry.id)}
              >
                <Icon name={entry.icon} size={15} />
                <span>{entry.label}</span>
              </button>
            ))}
          </nav>
          <div class="dev-body" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label} data-tick={tick}>
            {tab === "overview" ? <Overview onGo={setTab} /> : null}
            {tab === "features" ? <FeaturesView onClose={close} /> : null}
            {tab === "diagnostics" ? <DiagnosticsView /> : null}
            {tab === "events" ? <EventsView /> : null}
            {tab === "inspector" ? <InspectorView /> : null}
            {tab === "buttons" ? <ButtonsView /> : null}
            {tab === "menus" ? <MenusView /> : null}
            {tab === "animations" ? <AnimationsView /> : null}
            {tab === "performance" ? <PerformanceView /> : null}
            {tab === "tests" ? <TestsView store={s} /> : null}
            {tab === "security" ? <SecurityView /> : null}
            {tab === "reports" ? <ReportsView /> : null}
          </div>
        </div>
        <footer class="dev-foot">
          <span>{s.view ? `view: ${s.view}` : "no view"} · theme: {s.settings?.theme ?? "—"} · workspace: {s.activeWorkspacePath ? "open" : "none"}</span>
          <span>{errorRing.size} diagnostics · {eventRing.size} events · {interactions.size} interactions</span>
        </footer>
      </div>
    </div>
  );
}

function Overview({ onGo }: { onGo: (tab: DeveloperTab) => void }) {
  const s = useStore();
  const { rows, summary } = controlAudit();
  const defects = scanLayout();
  const errors = errorRing.values();
  const snap = diagnosticsSnapshot();
  return (
    <div class="dev-page">
      <Head title="Overview" copy="Live state of the running application and the diagnostic sources behind this panel." />
      <div class="dev-stats">
        <Stat label="Runtime errors" value={errors.filter((e) => e.level === "error").length} tone={errors.some((e) => e.level === "error") ? "bad" : "ok"} />
        <Stat label="Warnings" value={errors.filter((e) => e.level === "warn").length} tone={errors.some((e) => e.level === "warn") ? "warn" : "ok"} />
        <Stat label="Controls found" value={summary.total} />
        <Stat label="Layout findings" value={defects.length} tone={defects.length ? "warn" : "ok"} />
        <Stat label="IPC calls" value={snap.ipc.invocations} />
        <Stat label="IPC failures" value={snap.ipc.failures} tone={snap.ipc.failures ? "bad" : "ok"} />
      </div>
      <div class="dev-grid">
        <Card title="Runtime">
          <Facts rows={[
            ["View", s.view ?? "—"],
            ["Mode", s.agentState ?? "—"],
            ["Theme", s.settings?.theme ?? "—"],
            ["Workspace", s.activeWorkspacePath ?? "none"],
            ["Task", s.taskId ?? "none"],
            ["Approvals pending", String(s.pendingCalls?.length ?? 0)],
            ["WebView", (snap.userAgent.match(/Edg\/[\d.]+/) ?? [navigator.userAgent.slice(0, 48)])[0]],
            ["Viewport", `${window.innerWidth}×${window.innerHeight} @${devicePixelRatio}x`],
            ["Session opened", time(snap.openedAt)],
          ]} />
        </Card>
        <Card title="Jump to">
          <div class="dev-links">
            <button class="btn-quiet" onClick={() => onGo("features")}><Icon name="camera" size={13} /> Test recent features</button>
            <button class="btn-quiet" onClick={() => onGo("inspector")}><Icon name="search" size={13} /> Inspect an element</button>
            <button class="btn-quiet" onClick={() => onGo("menus")}><Icon name="menu" size={13} /> Context menu bounds</button>
            <button class="btn-quiet" onClick={() => onGo("tests")}><Icon name="check" size={13} /> Run in-app checks</button>
            <button class="btn-quiet" onClick={() => openMotionLab()}><Icon name="spark" size={13} /> Animation laboratory</button>
          </div>
          <p class="dev-note">Debug Mode observes the same document you are using. Opening or closing it does not reload the app, remount the editor or interrupt a task.</p>
        </Card>
      </div>
    </div>
  );
}

function DiagnosticsView() {
  const [level, setLevel] = useState<(typeof LEVELS)[number]>("all");
  const [needle, setNeedle] = useState("");
  const [paused, setPaused] = useState(diagnosticsSnapshot().paused);
  const list = errorRing.values().slice().reverse().filter((entry) => {
    if (level !== "all" && entry.level !== level) return false;
    if (!needle.trim()) return true;
    const hay = `${entry.message} ${entry.subsystem} ${entry.source} ${entry.detail ?? ""}`.toLowerCase();
    return hay.includes(needle.trim().toLowerCase());
  });
  return (
    <div class="dev-page">
      <Head title="Diagnostics" copy="Console output, runtime exceptions, resource failures and IPC rejections, newest first.">
        <button class="btn-quiet" onClick={() => { setDiagnosticsPaused(!paused); setPaused(!paused); }}>{paused ? "Resume" : "Pause"}</button>
        <button class="btn-quiet" onClick={() => clearDiagnostics()}>Clear</button>
      </Head>
      <div class="dev-filters">
        <label class="dev-search"><Icon name="search" size={13} /><input placeholder="Filter messages, subsystem, detail" value={needle} onInput={(e: any) => setNeedle(e.currentTarget.value)} /></label>
        <div class="dev-chips" role="group" aria-label="Severity filter">
          {LEVELS.map((value) => <button key={value} class={`dev-chip${level === value ? " active" : ""}`} aria-pressed={level === value} onClick={() => setLevel(value)}>{value}</button>)}
        </div>
        <span class="dev-count">{list.length} shown</span>
      </div>
      <div class="dev-table-wrap">
        <table class="dev-table">
          <thead><tr><th>Time</th><th>Level</th><th>Source</th><th>Message</th></tr></thead>
          <tbody>
            {list.length === 0 ? <tr><td colSpan={4} class="dev-empty">No diagnostics recorded for this filter.</td></tr> : null}
            {list.slice(0, 300).map((entry) => <DiagnosticRow key={entry.id} entry={entry} />)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DiagnosticRow({ entry }: { entry: DiagnosticEntry }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <tr class={`dev-row level-${entry.level}`} onClick={() => setExpanded(!expanded)}>
        <td class="dev-mono">{time(entry.timestamp)}</td>
        <td><span class={`dev-badge ${entry.level}`}>{entry.level}</span></td>
        <td class="dev-mono">{entry.source} · {entry.subsystem}</td>
        <td class="dev-message">{entry.message}{entry.repeat && entry.repeat > 1 ? <span class="dev-repeat" title="Repeated inside 2s">×{entry.repeat}</span> : null}</td>
      </tr>
      {expanded && entry.detail ? <tr class="dev-detail-row"><td colSpan={4}><pre>{entry.detail}</pre></td></tr> : null}
    </>
  );
}

function EventsView() {
  const [needle, setNeedle] = useState("");
  const [paused, setPaused] = useState(diagnosticsSnapshot().paused);
  const [source, setSource] = useState<"all" | "dom" | "tauri" | "interaction">("all");
  const list = eventRing.values().slice().reverse().filter((entry) => {
    if (source !== "all" && entry.source !== source) return false;
    if (!needle.trim()) return true;
    return `${entry.name} ${entry.detail ?? ""}`.toLowerCase().includes(needle.trim().toLowerCase());
  });
  return (
    <div class="dev-page">
      <Head title="Event inspector" copy="Custom application events, recorded as names plus bounded, non-sensitive detail.">
        <button class="btn-quiet" onClick={() => { setDiagnosticsPaused(!paused); setPaused(!paused); }}>{paused ? "Resume" : "Pause"}</button>
      </Head>
      <div class="dev-filters">
        <label class="dev-search"><Icon name="search" size={13} /><input placeholder="Filter event names" value={needle} onInput={(e: any) => setNeedle(e.currentTarget.value)} /></label>
        <div class="dev-chips" role="group" aria-label="Event source">
          {(["all", "dom", "tauri", "interaction"] as const).map((value) => <button key={value} class={`dev-chip${source === value ? " active" : ""}`} aria-pressed={source === value} onClick={() => setSource(value)}>{value}</button>)}
        </div>
        <button class="btn-quiet" onClick={() => recordEvent("developer:probe", "dom", { source: "manual", at: Date.now() })}>Emit probe</button>
      </div>
      <div class="dev-table-wrap">
        <table class="dev-table">
          <thead><tr><th>Time</th><th>Source</th><th>Event</th><th>Detail</th></tr></thead>
          <tbody>
            {list.length === 0 ? <tr><td colSpan={4} class="dev-empty">No matching events yet. Interaction events appear as you use the app.</td></tr> : null}
            {list.slice(0, 300).map((entry) => (
              <tr key={entry.id} class="dev-row">
                <td class="dev-mono">{time(entry.timestamp)}</td>
                <td class="dev-mono">{entry.source}</td>
                <td class="dev-mono">{entry.name}</td>
                <td class="dev-message">{entry.detail ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function InspectorView() {
  const [report, setReport] = useState<ElementReport | null>(null);
  const [picking, setPicking] = useState(false);
  const [defects, setDefects] = useState<LayoutDefect[]>([]);
  const [overlay, setOverlay] = useState(true);
  const highlight = useRef<HTMLDivElement | null>(null);

  const showOverlay = (rect: { x: number; y: number; width: number; height: number } | null) => {
    let element = highlight.current;
    if (!element) {
      element = document.createElement("div");
      element.className = "dev-highlight";
      document.body.appendChild(element);
      highlight.current = element;
    }
    if (!rect) { element.style.display = "none"; return; }
    element.style.display = overlay ? "block" : "none";
    element.style.left = `${rect.x}px`;
    element.style.top = `${rect.y}px`;
    element.style.width = `${rect.width}px`;
    element.style.height = `${rect.height}px`;
  };

  useEffect(() => () => { highlight.current?.remove(); highlight.current = null; }, []);

  useEffect(() => {
    if (!picking) return;
    const previous = document.body.style.cursor;
    document.body.style.cursor = "crosshair";
    // The panel would otherwise cover the very surface being measured. It fades
    // out of the pointer path for the duration of the pick; Escape cancels and
    // brings it back.
    document.body.classList.add("dev-picking");
    const onMove = (event: PointerEvent) => {
      const element = document.elementFromPoint(event.clientX, event.clientY);
      if (!element || element.closest(".developer-mode")) return;
      const rect = element.getBoundingClientRect();
      showOverlay({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    };
    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const element = document.elementFromPoint(event.clientX, event.clientY);
      if (!element || element.closest(".developer-mode")) return;
      setReport(describeElement(element));
      setPicking(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setPicking(false); };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.body.style.cursor = previous;
      document.body.classList.remove("dev-picking");
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [picking, overlay]);

  return (
    <div class="dev-page">
      <Head title="UI inspector" copy="Select any rendered element to read its real geometry and computed styles.">
        <button class={`btn-quiet${picking ? " active" : ""}`} aria-pressed={picking} onClick={() => setPicking(!picking)}><Icon name="search" size={13} /> {picking ? "Pick an element…" : "Pick element"}</button>
        <button class="btn-quiet" onClick={() => setDefects(scanLayout())}>Scan layout</button>
        <label class="dev-toggle"><input type="checkbox" checked={overlay} onChange={(e: any) => { setOverlay(e.currentTarget.checked); if (!e.currentTarget.checked) showOverlay(null); }} /> Overlay</label>
      </Head>
      {picking ? <p class="dev-note">Hover to measure, click to inspect. Escape cancels.</p> : null}
      <div class="dev-grid">
        <Card title="Selected element">
          {report ? (
            <>
              <p class="dev-element-name"><code>{report.selector}</code> <span>{report.tag}</span></p>
              <p class="dev-path" title={report.path}>{report.path}</p>
              <Facts rows={[
                ["Accessible name", report.name || "—"],
                ["Role", report.role ?? "—"],
                ["Box", `${report.rect.width}×${report.rect.height} at ${report.rect.x},${report.rect.y}`],
                ["Padding", report.styles.padding],
                ["Margin", report.styles.margin],
                ["Border", report.styles.border],
                ["Radius", report.styles.borderRadius],
                ["Font", `${report.styles.fontSize} / ${report.styles.lineHeight}`],
                ["Overflow", report.styles.overflow],
                ["Position", report.styles.position],
                ["Z-index", report.styles.zIndex],
                ["Children", String(report.children)],
              ]} />
            </>
          ) : <p class="dev-empty">Nothing selected yet. Use “Pick element”, then click in the app.</p>}
        </Card>
        <Card title={`Layout findings${defects.length ? ` · ${defects.length}` : ""}`}>
          {defects.length === 0 ? <p class="dev-empty">Run “Scan layout” to measure clipping, overflow, zero-sized controls and off-screen interactions.</p> : (
            <ul class="dev-findings">
              {defects.slice(0, 40).map((defect) => (
                <li key={defect.id} class={`severity-${defect.severity}`}>
                  <button type="button" onClick={() => showOverlay(defect.rect)}>
                    <b>{defect.kind}</b>
                    <code>{defect.selector}</code>
                    <span>{defect.message}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function ButtonsView() {
  const [query, setQuery] = useState("");
  const { rows, summary } = controlAudit();
  const filtered = rows.filter((row) => `${row.label} ${row.className} ${row.kind}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div class="dev-page">
      <Head title="Button & interaction audit" copy={`${summary.total} controls discovered · ${summary.covered} share the hover/press/focus contract · ${summary.disabled} disabled · ${summary.uncovered} not covered.`} />
      <div class="dev-filters">
        <label class="dev-search"><Icon name="search" size={13} /><input placeholder="Filter by label, class or role" value={query} onInput={(e: any) => setQuery(e.currentTarget.value)} /></label>
        <span class="dev-count">{filtered.length} shown</span>
      </div>
      <div class="dev-table-wrap">
        <table class="dev-table">
          <thead><tr><th>#</th><th>Kind</th><th>Label</th><th>Hitbox</th><th>Motion</th><th>Keyboard</th><th>State</th></tr></thead>
          <tbody>
            {filtered.slice(0, 300).map((row) => {
              const element = document.querySelectorAll<HTMLElement>('button, [role="menuitem"], [role="tab"], [role="radio"]')[row.index];
              const rect = element?.getBoundingClientRect();
              return (
                <tr key={`${row.index}-${row.label}`} class="dev-row">
                  <td class="dev-mono">{row.index}</td>
                  <td class="dev-mono">{row.kind}</td>
                  <td class="dev-message">{row.label || "—"}<br /><code class="dev-small">{row.className}</code></td>
                  <td class="dev-mono">{rect ? `${Math.round(rect.width)}×${Math.round(rect.height)}` : "—"}</td>
                  <td><span class={`dev-badge ${row.sharedMotion ? "pass" : "skip"}`}>{row.sharedMotion ? "shared" : "custom"}</span></td>
                  <td><span class={`dev-badge ${row.keyboardActivation ? "pass" : "skip"}`}>{row.keyboardActivation ? "native" : "check"}</span></td>
                  <td class="dev-mono">{row.disabled ? "disabled" : row.tabbable ? "tabbable" : "not tabbable"}</td>
                </tr>
              );
            })}
            {filtered.length === 0 ? <tr><td colSpan={7} class="dev-empty">No controls match.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <p class="dev-note">Coverage describes structure (does the shared selector apply) — it is not an assertion that a CSS state was observed. Use the Animation Laboratory to dispatch real pointer and keyboard input.</p>
    </div>
  );
}

function MenusView() {
  const [reports, setReports] = useState(() => openMenuReports());
  const [fitText, setFitText] = useState<string | null>(null);
  const probeFit = () => {
    const width = 288;
    const height = 420;
    const points = [
      { name: "top-left", x: 2, y: 2 },
      { name: "top-right", x: window.innerWidth - 2, y: 2 },
      { name: "bottom-left", x: 2, y: window.innerHeight - 2 },
      { name: "bottom-right", x: window.innerWidth - 2, y: window.innerHeight - 2 },
    ];
    setFitText(points.map((point) => {
      const fit = fitMenuPosition({ x: point.x, y: point.y, width, height, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight });
      const inside = fit.left >= 0 && fit.top >= 0 && fit.left + width <= window.innerWidth && fit.top + Math.min(height, fit.maxHeight) <= window.innerHeight;
      return `${point.name}: ${inside ? "inside" : "CLIPPED"} at ${fit.left},${fit.top} max ${fit.maxHeight}px${fit.scroll ? " (scrolls)" : ""}`;
    }).join("\n"));
  };
  return (
    <div class="dev-page">
      <Head title="Context menu bounds" copy="Every open menu measured against the live viewport; the shared placement function is also tested at all four edges.">
        <button class="btn-quiet" onClick={() => setReports(openMenuReports())}>Rescan open menus</button>
        <button class="btn-quiet" onClick={probeFit}>Test edge placement</button>
      </Head>
      {fitText ? <pre class="dev-pre">{fitText}</pre> : null}
      <div class="dev-table-wrap">
        <table class="dev-table">
          <thead><tr><th>Menu</th><th>Box</th><th>Viewport</th><th>Clipped</th><th>Scroll</th><th>Actions</th></tr></thead>
          <tbody>
            {reports.length === 0 ? <tr><td colSpan={6} class="dev-empty">No menu is open. Right-click the file explorer or open any menu, then rescan — this panel stays open.</td></tr> : null}
            {reports.map((report, index) => (
              <tr key={`${report.label}-${index}`} class="dev-row">
                <td class="dev-message">{report.label}</td>
                <td class="dev-mono">{report.width}×{report.height} at {report.left},{report.top}</td>
                <td class="dev-mono">{report.viewportWidth}×{report.viewportHeight}</td>
                <td><span class={`dev-badge ${report.clippedLeft || report.clippedRight || report.clippedTop || report.clippedBottom ? "fail" : "pass"}`}>{report.clippedLeft || report.clippedRight || report.clippedTop || report.clippedBottom ? "clipped" : "inside"}</span></td>
                <td class="dev-mono">{report.scrollable ? `yes · max ${report.maxHeight}px` : "no"}</td>
                <td class="dev-mono">{report.reachableActions}/{report.actions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="dev-note">Menus are clamped on open and re-measured on window resize, container scroll and content growth. A menu taller than the window caps its own height and scrolls internally, with overscroll contained.</p>
    </div>
  );
}

function AnimationsView() {
  const { summary } = controlAudit();
  const tokens = Object.entries(MOTION_DURATIONS).map(([name, value]) => `${name}: ${value}ms`).join(" · ");
  const easings = Object.entries(MOTION_EASINGS).map(([name, value]) => `${name}: ${value}`).join("\n");
  return (
    <div class="dev-page">
      <Head title="Animation laboratory" copy="Registered motion primitives and the real control inventory. Interactive tests run in the laboratory, not in this summary.">
        <button class="btn-quiet" onClick={() => openMotionLab()}><Icon name="spark" size={13} /> Open laboratory</button>
      </Head>
      <div class="dev-grid">
        <Card title="Tokens">
          <Facts rows={[
            ["Durations", tokens],
            ["Press scale", String(PRESS_SCALE)],
            ["Reduced motion", window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "system preference is on" : "system preference is off"],
            ["Covered controls", `${summary.covered}/${summary.total}`],
          ]} />
          <pre class="dev-pre">{easings}</pre>
        </Card>
        <Card title="Laboratory coverage">
          <p class="dev-note">The laboratory lists every registered animation, plays it, reports completion state and surfaces failures. Its coverage table is built from the same control audit shown in the Buttons tab, and its motion segment dispatches real pointer drags.</p>
          <p class="dev-muted">Buttons without the shared selector: {summary.uncovered}</p>
        </Card>
      </div>
    </div>
  );
}

function PerformanceView() {
  const sampler = useMemo(() => new FrameSampler(), []);
  const [stats, setStats] = useState<FrameStats | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setStats(sampler.snapshot()), 500);
    return () => window.clearInterval(timer);
  }, [running, sampler]);
  useEffect(() => () => sampler.stop(), [sampler]);
  const snap = diagnosticsSnapshot();
  return (
    <div class="dev-page">
      <Head title="Performance" copy="Frame pacing measured with requestAnimationFrame; heap and long tasks come from the browser where exposed.">
        <button class={`btn-quiet${running ? " active" : ""}`} onClick={() => { if (running) { sampler.stop(); setStats(sampler.snapshot()); } else sampler.start(); setRunning(!running); }}>{running ? "Stop sampling" : "Start sampling"}</button>
      </Head>
      <div class="dev-stats">
        <Stat label="FPS" value={stats?.avgFps ?? "—"} tone={stats && stats.avgFps < 50 ? "warn" : "ok"} />
        <Stat label="Avg frame" value={stats ? `${stats.avgFrameMs}ms` : "—"} />
        <Stat label="p95 frame" value={stats ? `${stats.p95FrameMs}ms` : "—"} />
        <Stat label="Worst frame" value={stats ? `${stats.worstFrameMs}ms` : "—"} />
        <Stat label="Dropped (>50Hz)" value={stats?.droppedFrames ?? "—"} tone={stats && stats.droppedFrames > 0 ? "warn" : "ok"} />
        <Stat label="Samples" value={stats?.samples ?? "—"} />
      </div>
      <div class="dev-grid">
        <Card title="Memory">
          <Facts rows={[
            ["JS heap used", snap.memory ? `${(snap.memory.used / 1048576).toFixed(1)} MB` : "unavailable"],
            ["JS heap total", snap.memory ? `${(snap.memory.total / 1048576).toFixed(1)} MB` : "unavailable"],
            ["Long tasks", snap.longTasks.length ? `${snap.longTasks.length} observed · worst ${Math.max(...snap.longTasks)}ms` : "none observed"],
            ["IPC invocations", String(snap.ipc.invocations)],
            ["IPC failures", String(snap.ipc.failures)],
          ]} />
          <p class="dev-note">Native process CPU and RAM are owned by Rust; this webview cannot read them, so they are reported as unavailable rather than as zero.</p>
        </Card>
        <Card title="Sampling window">
          <Facts rows={[
            ["Running", running ? "yes" : "no"],
            ["Duration", stats ? `${(stats.durationMs / 1000).toFixed(1)}s` : "—"],
            ["Started", stats ? time(stats.startedAt) : "—"],
            ["Interactions", String(interactions.size)],
          ]} />
        </Card>
      </div>
    </div>
  );
}

function TestsView({ store }: { store: ReturnType<typeof useStore> }) {
  const [checks, setChecks] = useState<SelfCheck[] | null>(null);
  const [ranAt, setRanAt] = useState<number | null>(null);
  const [ranPhase, setRanPhase] = useState<CheckPhase | "all" | null>(null);
  const run = (phase: CheckPhase | "all" = "all") => {
    setChecks(runSelfChecks(store));
    setRanPhase(phase);
    setRanAt(Date.now());
  };
  const pass = checks?.filter((c) => c.status === "pass").length ?? 0;
  const fail = checks?.filter((c) => c.status === "fail").length ?? 0;
  const skipped = checks?.filter((c) => c.status === "skipped").length ?? 0;
  return (
    <div class="dev-page">
      <Head title="Test phases" copy="Ten phases walked in release-test order, run against the live app and its stored state. Skipped means not measurable right now, never passed.">
        <button class="btn-quiet" onClick={() => run("all")}><Icon name="play" size={13} /> Run all phases</button>
      </Head>
      <VerificationEngineCard />
      {checks ? (
        <>
          <div class="dev-stats">
            <Stat label="Passed" value={pass} tone="ok" />
            <Stat label="Failed" value={fail} tone={fail ? "bad" : "ok"} />
            <Stat label="Skipped" value={skipped} tone="warn" />
            <Stat label="Ran at" value={time(ranAt ?? Date.now())} />
          </div>
          {ranPhase === "all" || ranPhase === null ? null : (
            <p class="dev-note">Only phase {CHECK_PHASES.findIndex((p) => p.id === ranPhase) + 1} ran in the last pass; the other cards still show their previous result. Run all phases for a full sweep.</p>
          )}
          {CHECK_PHASES.map((phase, index) => {
            const rows = checks.filter((check) => check.group === phase.id);
            const phasePass = rows.filter((c) => c.status === "pass").length;
            const phaseFail = rows.filter((c) => c.status === "fail").length;
            const phaseSkip = rows.filter((c) => c.status === "skipped").length;
            return (
              <Card
                key={phase.id}
                title={`Phase ${index + 1} · ${phase.label}`}
                action={
                  <>
                    <span class="dev-phase-counts">
                      {phasePass ? `${phasePass} ok` : null}
                      {phaseFail ? ` · ${phaseFail} failed` : ""}
                      {phaseSkip ? ` · ${phaseSkip} skipped` : ""}
                      {!phasePass && !phaseFail && !phaseSkip ? "not run" : null}
                    </span>
                    <button class="btn-quiet" onClick={() => run(phase.id)}><Icon name="play" size={12} /> Run</button>
                  </>
                }
              >
                <p class="dev-phase-blurb">{phase.blurb}</p>
                <ul class="dev-checks">
                  {rows.map((check) => (
                    <li key={check.id} class={`status-${check.status}`}>
                      <span class="dev-check-mark" aria-hidden="true">{check.status === "pass" ? <Icon name="check" size={12} /> : check.status === "fail" ? <Icon name="close" size={12} /> : <Icon name="minus" size={12} />}</span>
                      <div><b>{check.label}</b><span>{check.detail}</span></div>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
        </>
      ) : <p class="dev-empty">Run the phases to measure this build. Nothing is pre-filled.</p>}
      <p class="dev-note">The repository's node test suites remain the authoritative regression gate; these in-app phases cover what only the running WebView2 can observe — rendered surfaces, live store values and the real viewport.</p>
    </div>
  );
}

// v1.4.0 — the repository's verification engine (`npm run verify`) writes its
// deterministic report into the app data dir; this card surfaces it. The app
// never runs checks itself — it reports what the engine recorded, including
// "nothing recorded yet".
function VerificationEngineCard() {
  const [report, setReport] = useState<any | null>(null);
  const [history, setHistory] = useState<{ finished_at_ms: string; verdict: string; app_version: string }[] | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  useEffect(() => {
    cmd.verificationReport().then((value: any) => {
      if (value && value.available === false) setUnavailable(String(value.reason ?? "no report"));
      else { setReport(value); setUnavailable(null); }
    }).catch((error) => setUnavailable(String(error)));
    cmd.verificationHistory().then(setHistory).catch(() => setHistory(null));
  }, []);
  return (
    <Card title="Verification engine (repository)">
      {unavailable ? (
        <p class="dev-empty">{unavailable}</p>
      ) : report ? (
        <>
          <div class="dev-stats">
            <Stat label="Verdict" value={report.verdict} tone={report.verdict === "PASS" ? "ok" : report.verdict === "FAIL" ? "bad" : "warn"} />
            <Stat label="Passed" value={report.summary?.pass ?? 0} tone="ok" />
            <Stat label="Failed" value={report.summary?.fail ?? 0} tone={report.summary?.fail ? "bad" : "ok"} />
            <Stat label="Blocked / not run" value={(report.summary?.blocked ?? 0) + (report.summary?.not_run ?? 0)} tone="warn" />
          </div>
          <ul class="dev-checks">
            {(report.checks ?? []).map((check: any) => (
              <li key={check.id} class={`status-${check.state === "PASS" ? "pass" : check.state === "FAIL" ? "fail" : "skipped"}`}>
                <span class="dev-check-mark" aria-hidden="true">{check.state === "PASS" ? <Icon name="check" size={12} /> : check.state === "FAIL" ? <Icon name="close" size={12} /> : <Icon name="minus" size={12} />}</span>
                <div><b>{check.title || check.id}</b><span>{check.state}{check.detail ? ` — ${check.detail}` : ""}</span></div>
              </li>
            ))}
          </ul>
          {history && history.length ? (
            <p class="dev-note">Past runs: {history.slice(0, 5).map((entry) => `${new Date(Number(entry.finished_at_ms)).toISOString().slice(0, 16).replace("T", " ")} · ${entry.verdict}`).join(" · ")}</p>
          ) : null}
        </>
      ) : <p class="dev-empty">Loading the verification report…</p>}
    </Card>
  );
}

function SecurityView() {
  const s = useStore();
  const keys = Object.keys(localStorage).filter((key) => typeof key === "string");
  const snap = diagnosticsSnapshot();
  return (
    <div class="dev-page">
      <Head title="Security diagnostics (read-only)" copy="Only facts this webview can verify. Capabilities and CSP are enforced by Tauri/Rust and are not read here." />
      <div class="dev-grid">
        <Card title="Observed">
          <Facts rows={[
            ["Browser bridge opt-in", s.settings?.browser_bridge_enabled ? "enabled" : "disabled"],
            ["Pending approvals", String(s.pendingCalls?.length ?? 0)],
            ["Provider webviews", s.settings?.providers?.web?.length ? `${s.settings.providers.web.length} configured` : "none"],
            ["IPC surface observed", `${snap.ipc.invocations} calls · ${snap.ipc.failures} rejected`],
            ["Secrets in localStorage", keys.some((k) => /token|secret|password|apikey|api_key/i.test(k)) ? "possible key-like name found" : "no key-like names"],
            ["Origin", location.origin],
            ["CSP meta tag", document.querySelector('meta[http-equiv="Content-Security-Policy"]') ? "present in document" : "not in document (set by the webview/host)"],
          ]} />
        </Card>
        <Card title="Not available here">
          <ul class="dev-plain">
            <li>Tauri capability files and the CSP header are enforced outside this webview.</li>
            <li>Filesystem confinement and approval rules live in Rust; Debug Mode cannot bypass or loosen them.</li>
            <li>No command is executed by this panel. No security setting is modified.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

function ReportsView() {
  const [text, setText] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const build = () => {
    const report = {
      session: `dev-${new Date().toISOString()}`,
      app: { version: "0.6.21", userAgent: navigator.userAgent, origin: location.origin },
      environment: { viewport: `${window.innerWidth}×${window.innerHeight}`, dpr: devicePixelRatio, platform: navigator.platform },
      diagnostics: diagnosticsSnapshot(),
      layout: scanLayout(),
      menus: openMenuReports(),
      controls: controlAudit().summary,
      checks: runSelfChecks(),
    };
    setText(JSON.stringify(report, null, 2));
  };
  const download = () => {
    if (!text) return;
    try {
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `neelima-diagnostics-${Date.now()}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (error) {
      setCopied(`Download failed: ${String(error)}`);
    }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied("Copied report to clipboard."); }
    catch (error) { setCopied(`Clipboard unavailable: ${String(error)}`); }
  };
  return (
    <div class="dev-page">
      <Head title="Reports" copy="Collect the current session into one JSON document. Nothing is uploaded automatically.">
        <button class="btn-quiet" onClick={build}>Generate report</button>
        <button class="btn-quiet" onClick={download} disabled={!text}>Download</button>
        <button class="btn-quiet" onClick={copy} disabled={!text}>Copy</button>
      </Head>
      {copied ? <p class="dev-note" role="status">{copied}</p> : null}
      {text ? <textarea class="dev-report" readOnly value={text} aria-label="Diagnostic report JSON" /> : <p class="dev-empty">No report generated. Reports describe only this panel's own measurements.</p>}
      <p class="dev-note">Reports are generated in memory and exported by you. Persisting them to a dedicated diagnostics directory would need a new Rust command; that is not implemented, so this panel does not claim it.</p>
    </div>
  );
}

function FeaturesView({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const studyActive = s.sessionMode === "study";
  const highlighterOn = s.settings?.highlighter === true;

  const testCanvas = (): HTMLCanvasElement => {
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 140;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas is not available in this window.");
    ctx.fillStyle = "#0a8450";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 20px sans-serif";
    ctx.fillText("Neelima screenshot test", 18, 52);
    ctx.font = "13px sans-serif";
    ctx.fillText(new Date().toLocaleString(), 18, 82);
    ctx.fillText("Developer Mode pipeline check", 18, 108);
    return canvas;
  };

  const saveTestImage = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await cmd.screenshotSave(testCanvas().toDataURL("image/png"), "neelima-devtool-screenshot-test.png");
      setStatus(`Saved test screenshot: ${result.path}`);
    } catch (error) {
      setStatus(`Save failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const copyTestImage = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await copyCanvasToClipboard(testCanvas());
      setStatus("Copied the test screenshot to the clipboard as PNG.");
    } catch (error) {
      setStatus(`Copy failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const toggleHighlighter = async () => {
    if (!s.settings) {
      setStatus("Settings are not loaded yet.");
      return;
    }
    const next = !highlighterOn;
    try {
      const saved = await cmd.settingsSet({ ...s.settings, highlighter: next });
      setState({ settings: saved ?? { ...s.settings, highlighter: next } });
      setStatus(`Document highlighter is now ${next ? "on" : "off"}.`);
    } catch (error) {
      setStatus(`Highlighter setting failed: ${String(error)}`);
    }
  };

  const switchToStudy = () => {
    if (studyActive) {
      setStatus("Study Mode is already active.");
      return;
    }
    window.dispatchEvent(new CustomEvent("neelima:mode-request", { detail: { mode: "study" } }));
    onClose();
  };

  const openScreenshotCapture = () => {
    if (!studyActive) {
      setStatus("Switch to Study Mode with a document open, then start the screenshot capture.");
      return;
    }
    window.dispatchEvent(new CustomEvent("neelima:study-devtool", { detail: { action: "screenshot" } }));
    onClose();
  };

  const openSettingsTab = (tab: string, legalPage?: string, subTab?: string) => {
    window.dispatchEvent(new CustomEvent("neelima:settings-open-tab", { detail: { tab, legalPage, subTab } }));
    onClose();
  };

  return (
    <div class="dev-page">
      <Head title="Recent features" copy="Trigger the newest app features from here to test them. The buttons call the same handlers and commands as the normal interface." />
      {status ? <p class="dev-note" role="status">{status}</p> : null}
      <div class="dev-grid">
        <Card title="Screenshot engine">
          <Facts rows={[
            ["Study Mode", studyActive ? "active" : "not active"],
            ["Capture source", "PDF pages with pdf.js; other formats from the rendered document view"],
            ["Export", "PNG / JPG save, PNG clipboard, PNG Study AI attachment"],
          ]} />
          <div class="dev-links">
            <button class="btn-quiet" disabled={!studyActive} onClick={openScreenshotCapture}><Icon name="camera" size={13} /> Open screenshot capture</button>
            <button class="btn-quiet" disabled={studyActive} onClick={switchToStudy}><Icon name="spark" size={13} /> Switch to Study Mode</button>
            <button class="btn-quiet" disabled={busy} onClick={() => void saveTestImage()}><Icon name="save" size={13} /> Save test PNG</button>
            <button class="btn-quiet" disabled={busy} onClick={() => void copyTestImage()}><Icon name="copy" size={13} /> Copy test PNG</button>
          </div>
          <p class="dev-note">Save and Copy build a small test image in the renderer and use the screenshot engine helpers and the save command. Capture opens the Study Mode dialog and needs an open document (PDF, Word, slides, workbook, text or image).</p>
        </Card>
        <Card title="Document highlighter">
          <Facts rows={[
            ["Saved setting", highlighterOn ? "on" : "off"],
            ["Scope", "Study Mode document pages only"],
          ]} />
          <div class="dev-links">
            <button class="btn-quiet" onClick={() => void toggleHighlighter()}><Icon name="highlighter" size={13} /> {highlighterOn ? "Turn highlighter off" : "Turn highlighter on"}</button>
            <button class="btn-quiet" disabled={studyActive} onClick={switchToStudy}><Icon name="spark" size={13} /> Switch to Study Mode</button>
          </div>
          <p class="dev-note">Writes the same saved setting as the Study reader toolbar button. Turn it on, open a document in Study Mode and select text inside a document page.</p>
        </Card>
        <Card title="Shortcuts and open-source credits">
          <div class="dev-links">
            <button class="btn-quiet" onClick={() => openSettingsTab("about", undefined, "shortcuts")}><Icon name="keyboard" size={13} /> Open Settings, About: Keyboard shortcuts</button>
            <button class="btn-quiet" onClick={() => openSettingsTab("legal", "licences")}><Icon name="file" size={13} /> Open Settings, Open source</button>
            <button class="btn-quiet" onClick={() => openSettingsTab("legal", "third-party")}><Icon name="file" size={13} /> Open Settings, Third-party credits</button>
          </div>
          <p class="dev-note">Opens the shared Settings dialog directly on the selected section, including the shortcut list and the screenshot engine sources.</p>
        </Card>
      </div>
    </div>
  );
}

function Head({ title, copy, children }: { title: string; copy: string; children?: any }) {
  return (
    <div class="dev-page-head">
      <div><h3>{title}</h3><p>{copy}</p></div>
      {children ? <div class="dev-page-actions">{children}</div> : null}
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: any; children: any }) {
  return <section class="dev-card"><div class="dev-card-head"><h4>{title}</h4>{action ? <div class="dev-card-action">{action}</div> : null}</div>{children}</section>;
}

function Facts({ rows }: { rows: [string, string][] }) {
  return <dl class="dev-facts">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd title={value}>{value}</dd></div>)}</dl>;
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: "ok" | "warn" | "bad" }) {
  return <div class={`dev-stat${tone ? ` tone-${tone}` : ""}`}><span>{label}</span><b>{value}</b></div>;
}

export default DeveloperMode;
