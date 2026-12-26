// Developer-only animation laboratory.
//
// This is not a product surface. It exists so every shared motion primitive can
// be exercised with real pointer/keyboard input in WebView2, and so the button
// inventory in audit.ts can be read against the running application. It opens
// only from Developer Mode; there is no shortcut and no visible launcher.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./Icon";
import {
  Button,
  Dialog,
  IconButton,
  Menu,
  MotionTabs,
  Popover,
  SegmentedControl,
  SelectionIndicator,
  TabPanels,
  type MenuItem,
  type MotionTabItem,
  type SegmentOption,
} from "./ui";
import {
  MOTION_EASINGS,
  animateElement,
  auditInteractiveElements,
  cancelMotion,
  prefersReducedMotion,
  reducedMotionEnabled,
  springKeyframes,
  summarizeAudit,
  useReducedMotion,
  type AuditSummary,
  type ControlAuditRow,
} from "../motion";
import "../motion/motion-lab.css";

type LabSection = "buttons" | "controls" | "overlays" | "motion" | "audit" | "stress";

const LAB_SECTIONS: MotionTabItem[] = [
  { id: "buttons", label: "Buttons" },
  { id: "controls", label: "Controls" },
  { id: "overlays", label: "Overlays" },
  { id: "motion", label: "Motion" },
  { id: "audit", label: "Coverage" },
  { id: "stress", label: "Stress" },
];

function useLabLog() {
  const [events, setEvents] = useState<string[]>([]);
  const log = useCallback((message: string) => {
    setEvents((current) => [`${new Date().toLocaleTimeString()}  ${message}`, ...current].slice(0, 12));
  }, []);
  return { events, log, clear: () => setEvents([]) };
}

function EventLog({ events }: { events: string[] }) {
  return (
    <ol class="lab-log" aria-live="polite">
      {events.length === 0 ? <li class="lab-muted">No interaction recorded yet.</li> : null}
      {events.map((event, index) => <li key={`${index}-${event}`}>{event}</li>)}
    </ol>
  );
}

// The lab's checkbox controls simulation. It must read the OS preference only;
// `useReducedMotion` reports the effective state, including the lab's own
// data-motion-reduced attribute, which would latch the checkbox on forever.
function useSystemReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => prefersReducedMotion());
  useEffect(() => {
    const query = typeof window === "undefined" ? null : window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

// ---------------------------------------------------------------- buttons

function ButtonLab() {
  const { events, log, clear } = useLabLog();
  const [simulated, setSimulated] = useState<"idle" | "hover" | "pressed" | "disabled" | "loading" | "success" | "error">("idle");
  const [clicks, setClicks] = useState(0);

  const simulateClass = simulated === "hover" ? "lab-sim-hover"
    : simulated === "pressed" ? "lab-sim-pressed"
      : simulated === "success" ? "lab-sim-success"
        : simulated === "error" ? "lab-sim-error" : "";

  return (
    <section class="lab-section">
      <header class="lab-section-head">
        <div>
          <h3>Button interaction contract</h3>
          <p>One vocabulary for every button: hover brightness, immediate press scale, smooth release, visible focus, no motion while disabled.</p>
        </div>
        <code>--motion-press-scale: 0.97</code>
      </header>

      <div class="lab-grid two">
        <div class="lab-card">
          <h4>Variants</h4>
          <div class="lab-row" onPointerDown={() => log("pointerdown on primary")} onPointerUp={() => log("pointerup on primary")}>
            <Button variant="primary" onClick={() => { setClicks((n) => n + 1); log("primary click"); }}>Primary</Button>
            <Button variant="secondary" onClick={() => log("secondary click")}>Secondary</Button>
            <Button variant="ghost" onClick={() => log("ghost click")}>Ghost</Button>
            <Button variant="danger" onClick={() => log("danger click")}>Danger</Button>
            <Button variant="link" onClick={() => log("link click")}>Link</Button>
            <IconButton icon="refresh" label="Refresh" onClick={() => log("icon button click")} />
          </div>
          <p class="lab-muted">Clicks on the primary variant: <b>{clicks}</b>. Press feedback is applied by the universal CSS contract, not by this component.</p>
        </div>

        <div class="lab-card">
          <h4>States</h4>
          <div class="lab-row">
            <Button variant="primary" class={simulateClass} disabled={simulated === "disabled" || simulated === "loading"} onClick={() => log("state demo click")}>
              {simulated === "loading" ? <><span class="lab-spinner" aria-hidden="true" /> Saving…</> : simulated === "success" ? "Saved" : simulated === "error" ? "Failed" : "State demo"}
            </Button>
            <Button variant="secondary" disabled>Disabled</Button>
            <Button variant="secondary" class={clicks % 2 === 0 ? "lab-sim-success" : "lab-sim-error"} onClick={() => { setClicks((n) => n + 1); log("demo result"); }}>
              {clicks % 2 === 0 ? "Success" : "Error"}
            </Button>
          </div>
          <div class="lab-segmented-wrap">
            <SegmentedControl
              ariaLabel="Simulated button state"
              value={simulated}
              onChange={(next) => { setSimulated(next as typeof simulated); log(`simulate ${next}`); }}
              options={[
                { value: "idle", label: "Idle" },
                { value: "hover", label: "Hover" },
                { value: "pressed", label: "Press" },
                { value: "disabled", label: "Disabled" },
                { value: "loading", label: "Loading" },
                { value: "success", label: "Success" },
                { value: "error", label: "Error" },
              ]}
            />
          </div>
        </div>
      </div>

      <div class="lab-card">
        <div class="lab-row spread">
          <h4>Interaction log</h4>
          <Button variant="ghost" onClick={clear}>Clear</Button>
        </div>
        <EventLog events={events} />
      </div>
    </section>
  );
}

// --------------------------------------------------------------- controls

const SEGMENT_OPTIONS: SegmentOption<string>[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "mentions", label: "Mentions" },
  { value: "long", label: "A deliberately longer label" },
];

function ControlsLab() {
  const [segment, setSegment] = useState("all");
  const [count, setCount] = useState(4);
  const [segmentDisabled, setSegmentDisabled] = useState(false);
  const [tab, setTab] = useState("overview");
  const [tabs, setTabs] = useState<MotionTabItem[]>([
    { id: "overview", label: "Overview" },
    { id: "activity", label: "Activity" },
    { id: "settings", label: "Settings" },
  ]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [width, setWidth] = useState(320);

  const visibleOptions = SEGMENT_OPTIONS.slice(0, count);
  const segmentValue = visibleOptions.some((option) => option.value === segment) ? segment : visibleOptions[0]?.value ?? "all";

  return (
    <section class="lab-section">
      <header class="lab-section-head">
        <div>
          <h3>Moving selection and tabs</h3>
          <p>Both controls measure the live target, animate only x/width, and recalculate on resize, font load and option changes.</p>
        </div>
        <code>ResizeObserver + pointer drag</code>
      </header>

      <div class="lab-grid two">
        <div class="lab-card">
          <h4>Segmented control</h4>
          <div class="lab-resizable" style={{ width: `${width}px` }}>
            <SegmentedControl
              ariaLabel="Demo filter"
              options={visibleOptions}
              value={segmentValue}
              onChange={(next) => setSegment(next)}
              disabled={segmentDisabled}
            />
          </div>
          <p class="lab-muted">Selected: <b>{segmentValue}</b>. Drag across the control to select; the marker follows the pointer and commits on release.</p>
          <div class="lab-row">
            <Button variant="secondary" onClick={() => { setCount(count === 4 ? 2 : count === 2 ? 3 : 4); }}>Toggle options ({count})</Button>
            <Button variant="secondary" onClick={() => { setSegmentDisabled(!segmentDisabled); }}>{segmentDisabled ? "Enable" : "Disable"}</Button>
            <Button variant="ghost" onClick={() => { setWidth(width === 320 ? 220 : 320); }}>Resize {width === 320 ? "narrow" : "wide"}</Button>
          </div>
          <p class="lab-muted">Arrow keys move selection with focus. Home/End jump to the ends. Disabled options are skipped.</p>
        </div>

        <div class="lab-card">
          <h4>Filled tabs</h4>
          <MotionTabs items={tabs} value={tab} onChange={setTab} ariaLabel="Demo filled tabs" variant="filled" idPrefix="lab-filled" />
          <div class="lab-tab-body">
            {tabs.map((item) => (
              <div
                key={item.id}
                id={`lab-filled-panel-${item.id}`}
                role="tabpanel"
                aria-labelledby={`lab-filled-${item.id}`}
                hidden={item.id !== tab}
                tabIndex={item.id === tab ? 0 : -1}
              >
                <label class="lab-field">
                  <span>{item.label} draft</span>
                  <input
                    value={drafts[item.id] ?? ""}
                    placeholder={`Type in ${item.label}…`}
                    onInput={(event: any) => setDrafts((current) => ({ ...current, [item.id]: event.currentTarget.value }))}
                  />
                </label>
                <p class="lab-muted">Switch tabs and come back: the draft stays because panels are mounted, not rebuilt.</p>
              </div>
            ))}
          </div>
          <div class="lab-row">
            <Button variant="secondary" onClick={() => setTab(tab === "overview" ? "settings" : "overview")}>Programmatic switch</Button>
            <Button variant="secondary" onClick={() => setTabs([...tabs, { id: `extra-${tabs.length}`, label: `Extra ${tabs.length}` }])}>Add tab</Button>
            <Button variant="ghost" onClick={() => setTabs(tabs.slice(0, 3))}>Reset tabs</Button>
          </div>
        </div>
      </div>

      <div class="lab-card">
        <h4>Bordered tabs</h4>
        <MotionTabs
          items={[{ id: "diff", label: "Diff" }, { id: "checks", label: "Checks" }, { id: "logs", label: "Logs" }]}
          defaultValue="diff"
          ariaLabel="Demo bordered tabs"
          variant="bordered"
          idPrefix="lab-bordered"
        />
      </div>
    </section>
  );
}

// --------------------------------------------------------------- overlays

function OverlaysLab() {
  const { events, log } = useLabLog();
  const [popover, setPopover] = useState(false);
  const [nested, setNested] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [menu, setMenu] = useState(false);
  const [tooltip, setTooltip] = useState(false);
  const [toast, setToast] = useState(false);
  const popAnchor = useRef<HTMLButtonElement | null>(null);
  const nestedAnchor = useRef<HTMLButtonElement | null>(null);
  const menuAnchor = useRef<HTMLButtonElement | null>(null);

  const menuItems: MenuItem[] = [
    { id: "one", label: "Copy summary", icon: "file", onSelect: () => log("menu: copy summary") },
    { id: "two", label: "Open details", icon: "layers", onSelect: () => log("menu: open details") },
    { id: "three", label: "Refresh", icon: "refresh", separatorBefore: true, onSelect: () => log("menu: refresh") },
    { id: "four", label: "Delete", icon: "close", danger: true, disabled: true },
  ];

  return (
    <section class="lab-section">
      <header class="lab-section-head">
        <div>
          <h3>Anchored surfaces</h3>
          <p>Popovers reposition against their anchor, flip at viewport edges, close on outside pointer or Escape, and restore focus.</p>
        </div>
        <code>{"data-state: open -> closing"}</code>
      </header>

      <div class="lab-grid two">
        <div class="lab-card">
          <h4>Popovers</h4>
          <div class="lab-row">
            <button ref={popAnchor} type="button" class="btn-no" aria-expanded={popover} onClick={() => setPopover(!popover)}>Open popover</button>
            <button ref={menuAnchor} type="button" class="btn-no" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>Open menu</button>
          </div>
          <Popover open={popover} anchor={popAnchor} onClose={() => { setPopover(false); setNested(false); }} ariaLabel="Demo popover">
            <p class="lab-popover-copy">This surface is anchored, collision-aware, and kept mounted through its exit transition.</p>
            <button ref={nestedAnchor} type="button" class="btn-no" onClick={() => setNested(!nested)}>Nested popover</button>
            <Popover open={nested} anchor={nestedAnchor} onClose={() => setNested(false)} placement="right" ariaLabel="Nested popover">
              <p class="lab-popover-copy">Escape closes this one first. The outer popover stays open.</p>
            </Popover>
          </Popover>
          <p class="lab-muted">Try outside-click, Escape with the nested surface open, and Tab after opening.</p>
        </div>

        <div class="lab-card">
          <h4>Dialog</h4>
          <div class="lab-row">
            <Button variant="primary" onClick={() => { setDialog(true); log("dialog opened"); }}>Open dialog</Button>
            <Button variant="secondary" onClick={() => setToast(true)}>Show toast</Button>
          </div>
          <p class="lab-muted">The dialog traps Tab, starts on its first control, closes on Escape, and returns focus to the trigger.</p>
          <div class="lab-tooltip-anchor">
            <button type="button" class="btn-no" onMouseEnter={() => setTooltip(true)} onMouseLeave={() => setTooltip(false)} onFocus={() => setTooltip(true)} onBlur={() => setTooltip(false)}>Hover or focus me</button>
            <span class="motion-tooltip" data-open={tooltip} role="tooltip">Shared tooltip surface</span>
          </div>
          {toast ? (
            <div class="lab-toast-slot">
              <div class="toast toast-info motion-toast-enter" role="status">
                <span class="toast-icon" aria-hidden="true"><Icon name="info" size={12} /></span>
                <span class="toast-text">Notification entrance and exit.</span>
                <button type="button" class="ghost icon-button" aria-label="Dismiss" onClick={() => setToast(false)}><Icon name="close" size={12} /></button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div class="lab-card">
        <h4>Menu keyboard contract</h4>
        <p class="lab-muted">Arrow keys move through enabled items, Home/End jump, Enter selects, Escape closes. Disabled rows stay visible but are skipped.</p>
        <Menu open={menu} anchor={menuAnchor} onClose={() => setMenu(false)} items={menuItems} ariaLabel="Demo menu" />
      </div>

      <Dialog
        open={dialog}
        title="Shared dialog"
        onClose={() => { setDialog(false); log("dialog closed"); }}
        footer={<>
          <Button variant="secondary" onClick={() => setDialog(false)}>Cancel</Button>
          <Button variant="primary" dataAutofocus onClick={() => { setDialog(false); log("dialog confirmed"); }}>Confirm</Button>
        </>}
      >
        <p>The dialog body is ordinary content. Its exit transition runs before the surface is removed, and focus returns to the button that opened it.</p>
        <label class="lab-field"><span>Focus trap check</span><input placeholder="Tab cycles inside the dialog" /></label>
      </Dialog>

      <div class="lab-card">
        <div class="lab-row spread"><h4>Overlay log</h4><Button variant="ghost" onClick={() => log("cleared")}>Clear</Button></div>
        <EventLog events={events} />
      </div>
    </section>
  );
}

// ----------------------------------------------------------------- motion

function MotionLabPanel() {
  const reduced = useReducedMotion();
  const target = useRef<HTMLDivElement | null>(null);
  const animation = useRef<Animation | null>(null);
  const runId = useRef(0);
  const [status, setStatus] = useState("idle");
  const [mode, setMode] = useState<"keyframes" | "spring">("keyframes");
  const [duration, setDuration] = useState(320);
  const [easing, setEasing] = useState(MOTION_EASINGS.ease);
  const [stiffness, setStiffness] = useState(280);
  const [damping, setDamping] = useState(28);
  const [mass, setMass] = useState(1);
  const [delay, setDelay] = useState(0);
  const [distance, setDistance] = useState(48);
  const [scale, setScale] = useState(0.96);
  const [opacity, setOpacity] = useState(0.55);
  const [direction, setDirection] = useState<"left" | "right">("right");
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState<"inbox" | "activity">("inbox");
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState(0);
  const selectionRef = useRef<HTMLDivElement | null>(null);

  const frames = useCallback((): Keyframe[] => {
    const sign = direction === "left" ? -1 : 1;
    if (mode === "spring") {
      return springKeyframes({ stiffness, damping, mass, from: 0, to: distance * sign, duration });
    }
    return [
      { offset: 0, opacity: 1, transform: "translate3d(0,0,0) scale(1)" },
      { offset: 0.55, opacity, transform: `translate3d(${distance * sign}px,0,0) scale(${scale})` },
      { offset: 1, opacity: 1, transform: "translate3d(0,0,0) scale(1)" },
    ];
  }, [direction, mode, stiffness, damping, mass, distance, duration, opacity, scale]);

  const play = useCallback(async (times = 1) => {
    const element = target.current;
    if (!element) return;
    const run = ++runId.current;
    cancelMotion(element);
    element.style.opacity = "";
    element.style.transform = "";
    for (let cycle = 0; cycle < times; cycle += 1) {
      if (run !== runId.current) return;
      const current = animateElement(element, frames(), {
        duration,
        delay,
        easing: mode === "spring" ? "linear" : easing,
      });
      if (!current) {
        if (run === runId.current) setStatus(reducedMotionEnabled() ? "reduced-motion: skipped" : "unavailable");
        return;
      }
      animation.current = current;
      setStatus(times > 1 ? `cycle ${cycle + 1}/${times}` : "playing");
      try { await current.finished; } catch { if (run === runId.current) setStatus("cancelled"); }
      if (run !== runId.current) return;
    }
    setStatus("finished");
  }, [delay, duration, easing, frames, mode]);

  useEffect(() => () => cancelMotion(target.current), []);

  const setNumber = (setter: (value: number) => void) => (event: any) => setter(Number(event.currentTarget.value));

  const filtered = ["approval request", "build finished", "search index ready", "terminal attached", "provider sign-in"]
    .filter((item) => item.includes(query.trim().toLowerCase()));

  return (
    <section class="lab-section">
      <header class="lab-section-head">
        <div>
          <h3>Animation parameters</h3>
          <p>These controls affect only the lab target. Production defaults stay in motionConfig.ts.</p>
        </div>
        <span class={`lab-badge${reduced ? " is-reduced" : ""}`}>{reduced ? "Reduced motion" : "Full motion"}</span>
      </header>

      <div class="lab-grid two">
        <div class="lab-card">
          <h4>Playback</h4>
          <div class="lab-stage">
            <div ref={target} class="lab-target">Target</div>
          </div>
          <div class="lab-row">
            <Button variant="primary" onClick={() => void play(1)}>Play</Button>
            <Button variant="secondary" onClick={() => void play(1)}>Replay</Button>
            <Button variant="secondary" onClick={() => { animation.current?.pause(); setStatus("paused"); }}>Pause</Button>
            <Button variant="secondary" onClick={() => { animation.current?.reverse(); setStatus("reversed"); }}>Reverse</Button>
            <Button variant="ghost" onClick={() => { runId.current += 1; animation.current?.cancel(); animation.current = null; cancelMotion(target.current); if (target.current) { target.current.style.cssText = ""; } setStatus("reset"); }}>Reset</Button>
            <Button variant="ghost" onClick={() => void play(3)}>Cycle ×3</Button>
          </div>
          <p class="lab-muted">Status: <b>{status}</b>. Reduced motion replays the end state without animating.</p>
        </div>

        <div class="lab-card">
          <h4>Parameters</h4>
          <div class="lab-controls">
            <label class="lab-field"><span>Mode</span>
              <select value={mode} onChange={(event: any) => setMode(event.currentTarget.value)}>
                <option value="keyframes">Keyframes</option>
                <option value="spring">Spring samples</option>
              </select>
            </label>
            <label class="lab-field"><span>Duration <b>{duration}ms</b></span><input type="range" min="80" max="1200" step="10" value={duration} onInput={setNumber(setDuration)} /></label>
            <label class="lab-field"><span>Easing</span>
              <select value={easing} onChange={(event: any) => setEasing(event.currentTarget.value)}>
                {Object.entries(MOTION_EASINGS).map(([name, value]) => <option key={name} value={value}>{name}</option>)}
              </select>
            </label>
            <label class="lab-field"><span>Stiffness <b>{stiffness}</b></span><input type="range" min="20" max="800" step="10" value={stiffness} onInput={setNumber(setStiffness)} /></label>
            <label class="lab-field"><span>Damping <b>{damping}</b></span><input type="range" min="2" max="80" step="1" value={damping} onInput={setNumber(setDamping)} /></label>
            <label class="lab-field"><span>Mass <b>{mass.toFixed(1)}</b></span><input type="range" min="0.2" max="4" step="0.1" value={mass} onInput={setNumber(setMass)} /></label>
            <label class="lab-field"><span>Delay <b>{delay}ms</b></span><input type="range" min="0" max="400" step="10" value={delay} onInput={setNumber(setDelay)} /></label>
            <label class="lab-field"><span>Distance <b>{distance}px</b></span><input type="range" min="0" max="160" step="2" value={distance} onInput={setNumber(setDistance)} /></label>
            <label class="lab-field"><span>Scale <b>{scale.toFixed(2)}</b></span><input type="range" min="0.8" max="1.1" step="0.01" value={scale} onInput={setNumber(setScale)} /></label>
            <label class="lab-field"><span>Opacity <b>{opacity.toFixed(2)}</b></span><input type="range" min="0" max="1" step="0.01" value={opacity} onInput={setNumber(setOpacity)} /></label>
            <label class="lab-field"><span>Direction</span>
              <select value={direction} onChange={(event: any) => setDirection(event.currentTarget.value)}>
                <option value="right">Right</option>
                <option value="left">Left</option>
              </select>
            </label>
            <Button variant="ghost" onClick={() => { setMode("keyframes"); setDuration(320); setEasing(MOTION_EASINGS.ease); setStiffness(280); setDamping(28); setMass(1); setDelay(0); setDistance(48); setScale(0.96); setOpacity(0.55); setDirection("right"); }}>Reset parameters</Button>
          </div>
        </div>
      </div>

      <div class="lab-grid two">
        <div class="lab-card">
          <h4>Expand / collapse</h4>
          <button type="button" class="btn-no" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Hide details" : "Show details"}</button>
          <div class="motion-expand" data-open={expanded}>
            <div><p class="lab-muted">Grid-row expansion keeps the content mounted, so a form inside does not lose its state.</p></div>
          </div>
        </div>

        <div class="lab-card">
          <h4>Page transition</h4>
          <div class="lab-row">
            <Button variant={page === "inbox" ? "primary" : "secondary"} onClick={() => setPage("inbox")}>Inbox</Button>
            <Button variant={page === "activity" ? "primary" : "secondary"} onClick={() => setPage("activity")}>Activity</Button>
          </div>
          <div class="lab-page-stage">
            <div class={`lab-page${page === "inbox" ? " motion-panel-enter" : ""}`} hidden={page !== "inbox"}>
              <label class="lab-field"><span>Inbox draft</span><input defaultValue="preserved across page changes" /></label>
            </div>
            <div class={`lab-page${page === "activity" ? " motion-panel-enter" : ""}`} hidden={page !== "activity"}>
              <p class="lab-muted">Activity content. The Inbox draft remains in the DOM.</p>
            </div>
          </div>
        </div>
      </div>

      <div class="lab-grid two">
        <div class="lab-card">
          <h4>Search results</h4>
          <label class="lab-field"><span>Filter</span><input value={query} placeholder="Type to filter…" onInput={(event: any) => setQuery(event.currentTarget.value)} /></label>
          <div class="lab-results">
            {filtered.map((item, index) => <div key={`${query}-${item}`} class="lab-result motion-panel-enter" style={{ animationDelay: `${index * 25}ms` }}>{item}</div>)}
            {filtered.length === 0 ? <p class="lab-muted">No results.</p> : null}
          </div>
        </div>

        <div class="lab-card">
          <h4>Selection indicator</h4>
          <div ref={selectionRef} class="lab-pills">
            <SelectionIndicator container={selectionRef} selector=".active" deps={[selection]} />
            {["Inbox", "Mentions", "Drafts", "Archive"].map((label, index) => (
              <button key={label} type="button" class={index === selection ? "active" : ""} onClick={() => setSelection(index)}>{label}</button>
            ))}
          </div>
          <p class="lab-muted">The highlight is measured from the selected pill, so it moves instead of blinking.</p>
          <div class="lab-skeleton-stack" aria-hidden="true">
            <div class="motion-skeleton" style={{ width: "72%", height: "10px" }} />
            <div class="motion-skeleton" style={{ width: "54%", height: "10px" }} />
            <div class="motion-skeleton" style={{ width: "84%", height: "10px" }} />
          </div>
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ audit

function AuditLab() {
  const [rows, setRows] = useState<ControlAuditRow[]>([]);
  const [summary, setSummary] = useState<AuditSummary | null>(null);
  const [events, setEvents] = useState<string[]>([]);

  const scan = useCallback(() => {
    const next = auditInteractiveElements(document.getElementById("root"));
    setRows(next);
    setSummary(summarizeAudit(next));
  }, []);

  useEffect(() => {
    const timer = setTimeout(scan, 50);
    return () => clearTimeout(timer);
  }, [scan]);

  return (
    <section class="lab-section">
      <header class="lab-section-head">
        <div>
          <h3>Interactive coverage</h3>
          <p>Read-only inventory of controls outside the lab. The shared selector covers every enabled native button; disabled controls intentionally suppress press motion.</p>
        </div>
        <Button variant="secondary" onClick={scan}>Rescan</Button>
      </header>

      {summary ? (
        <div class="lab-stat-row">
          <div class="lab-stat"><b>{summary.total}</b><span>controls</span></div>
          <div class="lab-stat"><b>{summary.covered}</b><span>shared motion</span></div>
          <div class="lab-stat"><b>{summary.disabled}</b><span>disabled</span></div>
          <div class="lab-stat"><b>{summary.uncovered}</b><span>uncovered</span></div>
        </div>
      ) : null}

      <div class="lab-card">
        <div class="lab-row spread">
          <h4>Runtime probe</h4>
          <button
            type="button"
            class="btn-no"
            onPointerDown={() => setEvents((current) => ["pointerdown -> pressed", ...current].slice(0, 6))}
            onPointerUp={() => setEvents((current) => ["pointerup -> released", ...current].slice(0, 6))}
            onPointerCancel={() => setEvents((current) => ["pointercancel -> reset", ...current].slice(0, 6))}
            onPointerLeave={() => setEvents((current) => ["pointerleave -> reset", ...current].slice(0, 6))}
            onClick={() => setEvents((current) => ["click -> activation", ...current].slice(0, 6))}
          >
            Probe this button
          </button>
        </div>
        <p class="lab-muted">Press, release outside, cancel, and click are recorded separately so a stuck pressed state is visible.</p>
        <EventLog events={events} />
      </div>

      <div class="lab-card">
        <h4>Inventory</h4>
        <div class="lab-table-wrap">
          <table class="lab-table">
            <thead><tr><th>#</th><th>Control</th><th>Kind</th><th>Shared motion</th><th>Keyboard</th><th>Notes</th></tr></thead>
            <tbody>
              {rows.slice(0, 120).map((row) => (
                <tr key={`${row.index}-${row.label}`} class={row.sharedMotion || row.disabled ? "" : "is-warning"}>
                  <td>{row.index + 1}</td>
                  <td title={row.className}>{row.label}</td>
                  <td>{row.kind}</td>
                  <td>{row.disabled ? "—" : row.sharedMotion ? "yes" : "no"}</td>
                  <td>{row.keyboardActivation ? "yes" : "check"}</td>
                  <td>{row.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 120 ? <p class="lab-muted">Showing 120 of {rows.length}. Narrow the window or use a screen-level audit for the rest.</p> : null}
      </div>
    </section>
  );
}

// ----------------------------------------------------------------- stress

function StressLab() {
  const [rapid, setRapid] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [popover, setPopover] = useState(false);
  const [nested, setNested] = useState(false);
  const [width, setWidth] = useState(300);
  const [optionCount, setOptionCount] = useState(3);
  const [value, setValue] = useState("a");
  const popAnchor = useRef<HTMLButtonElement | null>(null);
  const nestedAnchor = useRef<HTMLButtonElement | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const add = (entry: string) => setLog((current) => [entry, ...current].slice(0, 10));

  return (
    <section class="lab-section">
      <header class="lab-section-head">
        <div>
          <h3>Interrupted interactions</h3>
          <p>These are the combinations that usually leave a marker detached, focus lost or a surface stuck open.</p>
        </div>
      </header>

      <div class="lab-grid two">
        <div class="lab-card">
          <h4>Rapid activation</h4>
          <p class="lab-muted">Click as fast as possible. Activation count must stay in step with real clicks; press feedback must not queue.</p>
          <div class="lab-row">
            <Button variant="primary" onClick={() => setRapid((valueNow) => valueNow + 1)}>Click rapidly</Button>
            <span class="lab-counter">{rapid}</span>
            <Button variant="ghost" onClick={() => setRapid(0)}>Reset</Button>
          </div>
        </div>

        <div class="lab-card">
          <h4>Pointer cancellation</h4>
          <p class="lab-muted">Press and slide off the button. It must release, not stay visually pressed.</p>
          <div class="lab-row">
            <button
              type="button"
              class={`btn-yes${pressed ? " lab-sim-pressed" : ""}`}
              onPointerDown={() => { setPressed(true); add("pointerdown"); }}
              onPointerUp={() => { setPressed(false); add("pointerup"); }}
              onPointerLeave={() => { if (pressed) { setPressed(false); add("pointerleave reset"); } }}
              onPointerCancel={() => { setPressed(false); add("pointercancel reset"); }}
              onClick={() => add("click")}
            >
              Press and drag away
            </button>
            <span class="lab-badge">{pressed ? "pressed" : "released"}</span>
          </div>
        </div>
      </div>

      <div class="lab-grid two">
        <div class="lab-card">
          <h4>Selection under change</h4>
          <p class="lab-muted">Remove the selected option while the marker is settling; select again on resize.</p>
          <div class="lab-resizable" style={{ width: `${width}px` }}>
            <SegmentedControl
              ariaLabel="Stress segments"
              value={value}
              onChange={setValue}
              options={Array.from({ length: optionCount }, (_, index) => ({
                value: String.fromCharCode(97 + index),
                label: `Option ${String.fromCharCode(65 + index)}`,
              }))}
            />
          </div>
          <div class="lab-row">
            <Button variant="secondary" onClick={() => { const next = Math.max(1, optionCount - 1); setOptionCount(next); if (value.charCodeAt(0) - 97 >= next) setValue("a"); }}>Remove option</Button>
            <Button variant="secondary" onClick={() => setOptionCount(Math.min(6, optionCount + 1))}>Add option</Button>
            <Button variant="ghost" onClick={() => setWidth(width === 300 ? 190 : 300)}>Toggle width</Button>
          </div>
        </div>

        <div class="lab-card">
          <h4>Overlay ordering</h4>
          <div class="lab-row">
            <button ref={popAnchor} type="button" class="btn-no" onClick={() => setPopover(!popover)}>Popover</button>
            <Button variant="secondary" onClick={() => setDialog(true)}>Dialog above</Button>
          </div>
          <Popover open={popover} anchor={popAnchor} onClose={() => { setPopover(false); setNested(false); }} ariaLabel="Stress popover">
            <button ref={nestedAnchor} type="button" class="btn-no" onClick={() => setNested(!nested)}>Nested</button>
            <Popover open={nested} anchor={nestedAnchor} onClose={() => setNested(false)} placement="right" ariaLabel="Stress nested popover">
              <p class="lab-popover-copy">Escape closes this surface before the parent.</p>
            </Popover>
          </Popover>
          <p class="lab-muted">Open the dialog while the popover is open: the modal must take focus, and closing it returns focus without reviving the popover.</p>
        </div>
      </div>

      <Dialog open={dialog} title="Stress dialog" onClose={() => setDialog(false)} footer={<Button variant="primary" onClick={() => setDialog(false)}>Done</Button>}>
        <p>Switch tabs, resize the lab, or close a nested popover while this is open. Nothing here touches application state.</p>
      </Dialog>

      <div class="lab-card">
        <div class="lab-row spread"><h4>Stress log</h4><Button variant="ghost" onClick={() => setLog([])}>Clear</Button></div>
        <EventLog events={log} />
      </div>
    </section>
  );
}

// -------------------------------------------------------------------- shell

export function MotionLab({ onClose }: { onClose: () => void }) {
  const [section, setSection] = useState<LabSection>("buttons");
  const [simulateReduced, setSimulateReduced] = useState(false);
  const systemReduced = useSystemReducedMotion();
  const surface = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (simulateReduced || systemReduced) root.dataset.motionReduced = "true";
    else delete root.dataset.motionReduced;
  }, [simulateReduced, systemReduced]);

  useEffect(() => () => { delete document.documentElement.dataset.motionReduced; }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // An overlay inside the lab owns Escape first. The lab closes only when
      // no dialog or popover is currently focused/visible.
      const target = event.target as Element | null;
      if (target?.closest?.(".motion-dialog, .motion-popover")) return;
      if (document.querySelector('.motion-dialog-backdrop[data-state="open"], .motion-popover[data-state="open"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown, true);
    const frame = requestAnimationFrame(() => surface.current?.focus());
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      cancelAnimationFrame(frame);
    };
  }, [onClose]);

  const panels = [
    { id: "buttons", children: <ButtonLab /> },
    { id: "controls", children: <ControlsLab /> },
    { id: "overlays", children: <OverlaysLab /> },
    { id: "motion", children: <MotionLabPanel /> },
    { id: "audit", children: <AuditLab /> },
    { id: "stress", children: <StressLab /> },
  ];

  return (
    <div class="motion-lab-backdrop" role="presentation">
      <div ref={surface} class="motion-lab" role="dialog" aria-modal="true" aria-label="Animation testing mode" tabIndex={-1}>
        <header class="motion-lab-head">
          <div>
            <span class="lab-eyebrow">Developer tool</span>
            <h2>Animation testing mode</h2>
          </div>
          <label class="lab-toggle">
            <input type="checkbox" checked={simulateReduced || systemReduced} disabled={systemReduced} onChange={(event: any) => setSimulateReduced(event.currentTarget.checked)} />
            <span>Simulate reduced motion</span>
          </label>
          <IconButton icon="close" label="Close animation testing mode" onClick={onClose} />
        </header>
        <MotionTabs items={LAB_SECTIONS} value={section} onChange={(id) => setSection(id as LabSection)} ariaLabel="Animation lab sections" idPrefix="lab-section" />
        <div class="motion-lab-body">
          <TabPanels active={section} panels={panels} idPrefix="lab-section" />
        </div>
      </div>
    </div>
  );
}

export default MotionLab;
