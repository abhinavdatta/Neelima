// Application-wide diagnostic collectors.
//
// Everything here is read-only from the application's point of view: we observe
// console output, runtime errors, custom events and Tauri IPC rejections, and we
// keep bounded rings so an inspection session can never grow without limit. No
// user keystrokes, document text or provider secrets are recorded.

export type DiagnosticLevel = "error" | "warn" | "info" | "debug";
export type DiagnosticSource = "runtime" | "console" | "resource" | "ipc" | "event" | "layout";
export type EventSource = "dom" | "tauri" | "interaction";

export interface DiagnosticEntry {
  id: number;
  level: DiagnosticLevel;
  source: DiagnosticSource;
  subsystem: string;
  message: string;
  detail?: string;
  timestamp: number;
  /** Times the same message repeated inside the dedupe window (1 = once). */
  repeat?: number;
}

export interface AppEventEntry {
  id: number;
  name: string;
  source: EventSource;
  detail?: string;
  timestamp: number;
}

export interface InteractionEntry {
  id: number;
  action: "click" | "pointer" | "key" | "focus";
  target: string;
  timestamp: number;
}

const MAX_ENTRIES = 500;
const MAX_EVENTS = 500;
const MAX_INTERACTIONS = 300;
const MAX_MESSAGE = 600;

/** Fixed-capacity ring that keeps the newest entries. */
export class Ring<T> {
  private items: T[] = [];
  private readonly capacity: number;
  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.floor(capacity));
  }
  push(item: T): void {
    this.items.push(item);
    if (this.items.length > this.capacity) this.items.splice(0, this.items.length - this.capacity);
  }
  clear(): void { this.items = []; }
  get size(): number { return this.items.length; }
  values(): T[] { return [...this.items]; }
  tail(count: number): T[] { return this.items.slice(Math.max(0, this.items.length - count)); }
}

interface Listener { (): void }
const listeners = new Set<Listener>();
let sequence = 0;
let paused = false;

export const errors = new Ring<DiagnosticEntry>(MAX_ENTRIES);
export const events = new Ring<AppEventEntry>(MAX_EVENTS);
export const interactions = new Ring<InteractionEntry>(MAX_INTERACTIONS);

export const diagnosticsMeta = {
  installedAt: 0,
  paused: false,
  ipcInvocations: 0,
  ipcFailures: 0,
  longTasks: [] as number[],
  userAgent: "",
};

function notify() {
  for (const listener of listeners) {
    try { listener(); } catch { /* a failed subscriber must not break collection */ }
  }
}

export function subscribeDiagnostics(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setDiagnosticsPaused(value: boolean) {
  paused = value;
  diagnosticsMeta.paused = value;
  notify();
}

export function diagnosticsPaused(): boolean { return paused; }

function safeText(value: unknown): string {
  if (typeof value === "string") return value.slice(0, MAX_MESSAGE);
  if (value instanceof Error) return `${value.name}: ${value.message}`.slice(0, MAX_MESSAGE);
  try { return JSON.stringify(value)?.slice(0, MAX_MESSAGE) ?? String(value); } catch { return String(value); }
}

export function recordDiagnostic(entry: Omit<DiagnosticEntry, "id" | "timestamp"> & { timestamp?: number }) {
  if (paused) return;
  // ResizeObserver notifications and repeated render failures can fire dozens of
  // times per second. Collapse an identical message inside two seconds into a
  // repeat count so the list stays readable without losing the event.
  const last = errors.tail(1)[0];
  const now = entry.timestamp ?? Date.now();
  if (last && last.message === entry.message && last.source === entry.source && now - last.timestamp < 2000) {
    last.repeat = (last.repeat ?? 1) + 1;
    last.timestamp = now;
    notify();
    return;
  }
  errors.push({
    ...entry,
    message: entry.message.slice(0, MAX_MESSAGE),
    detail: entry.detail?.slice(0, MAX_MESSAGE),
    id: ++sequence,
    timestamp: now,
    repeat: 1,
  });
  notify();
}

export function recordEvent(name: string, source: EventSource, detail?: unknown) {
  if (paused) return;
  events.push({ id: ++sequence, name: name.slice(0, 120), source, detail: detail === undefined ? undefined : safeText(detail), timestamp: Date.now() });
  notify();
}

export function recordInteraction(action: InteractionEntry["action"], target: string) {
  if (paused) return;
  interactions.push({ id: ++sequence, action, target: target.slice(0, 120), timestamp: Date.now() });
}

// The tauri module wraps every command with these so the panel sees real IPC
// counts even though Tauri's own internals object is read-only.
export function recordIpcInvocation(): void {
  diagnosticsMeta.ipcInvocations += 1;
}

export function recordIpcFailure(command: string, error: unknown): void {
  diagnosticsMeta.ipcFailures += 1;
  recordDiagnostic({
    level: "error",
    source: "ipc",
    subsystem: "tauri",
    message: `${command} failed: ${safeText(error)}`,
  });
}

export function clearDiagnostics() {
  errors.clear();
  events.clear();
  interactions.clear();
  diagnosticsMeta.ipcFailures = 0;
  diagnosticsMeta.ipcInvocations = 0;
  diagnosticsMeta.longTasks = [];
  notify();
}

/** Describe an element without leaking its text content in full. */
export function describeTarget(element: Element | null): string {
  if (!element) return "unknown";
  const el = element as HTMLElement;
  const label = el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("data-path") || "";
  const classes = typeof el.className === "string" ? el.className.split(/\s+/).filter(Boolean).slice(0, 3).join(".") : "";
  return `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${classes ? `.${classes}` : ""}${label ? ` "${label.slice(0, 50)}"` : ""}>`;
}

let installed = false;

/** Install the collectors once, before the first render. */
export function installDiagnostics(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  diagnosticsMeta.installedAt = Date.now();
  diagnosticsMeta.userAgent = navigator.userAgent;

  const originalError = console.error.bind(console);
  const originalWarn = console.warn.bind(console);
  console.error = (...args: unknown[]) => {
    recordDiagnostic({ level: "error", source: "console", subsystem: "console", message: args.map(safeText).join(" ") });
    originalError(...args);
  };
  console.warn = (...args: unknown[]) => {
    recordDiagnostic({ level: "warn", source: "console", subsystem: "console", message: args.map(safeText).join(" ") });
    originalWarn(...args);
  };

  window.addEventListener("error", (event) => {
    const target = event.target as HTMLElement | null;
    if (target && target !== (window as unknown as HTMLElement) && target.tagName) {
      recordDiagnostic({
        level: "warn",
        source: "resource",
        subsystem: "assets",
        message: `Failed to load ${target.tagName.toLowerCase()}`,
        detail: (target as HTMLImageElement).src || (target as HTMLLinkElement).href || describeTarget(target),
      });
      return;
    }
    // Chromium raises this when an observer callback schedules more layout than
    // it can deliver in one frame. It is a diagnostic, not a crash.
    const benignObserverLoop = /ResizeObserver loop/i.test(event.message || "");
    recordDiagnostic({
      level: benignObserverLoop ? "debug" : "error",
      source: "runtime",
      subsystem: benignObserverLoop ? "layout" : "frontend",
      message: event.message || "Unhandled error",
      detail: event.error instanceof Error ? event.error.stack : `${event.filename}:${event.lineno}:${event.colno}`,
    });
  }, true);

  window.addEventListener("unhandledrejection", (event) => {
    recordDiagnostic({
      level: "error",
      source: "runtime",
      subsystem: "frontend",
      message: `Unhandled rejection: ${safeText(event.reason)}`,
      detail: event.reason instanceof Error ? event.reason.stack : undefined,
    });
  });

  // Custom application events. We record the name and a short, non-sensitive
  // detail string only; document contents and provider payloads never reach it.
  const dispatch = window.dispatchEvent.bind(window);
  window.dispatchEvent = ((event: Event) => {
    if (event instanceof CustomEvent && typeof event.type === "string" && event.type.startsWith("neelima:")) {
      recordEvent(event.type, "dom", event.detail);
    }
    return dispatch(event);
  }) as typeof window.dispatchEvent;

  // Interaction capture for the recorder view. Text is never read from inputs.
  const capture = (event: Event) => {
    const target = event.target as Element | null;
    if (!target || target === (document.documentElement as unknown as Element)) return;
    if (target.closest(".developer-mode")) return;
    if (event.type === "click") recordInteraction("click", describeTarget(target));
    else if (event.type === "focusin") recordInteraction("focus", describeTarget(target));
    else if (event.type === "keydown") {
      const key = (event as KeyboardEvent).key;
      const safe = key.length === 1 ? "character" : key;
      recordInteraction("key", `${safe} ${describeTarget(target)}`);
    }
  };
  window.addEventListener("click", capture, true);
  window.addEventListener("focusin", capture, true);
  window.addEventListener("keydown", capture, true);

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        diagnosticsMeta.longTasks.push(Math.round(entry.duration));
        if (diagnosticsMeta.longTasks.length > 50) diagnosticsMeta.longTasks.shift();
      }
    });
    observer.observe({ entryTypes: ["longtask"] });
  } catch { /* longtask is not available in every WebView2 build */ }
}

/** Snapshot used by the developer report and the exports. */
export function diagnosticsSnapshot() {
  const heap = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
  return {
    openedAt: diagnosticsMeta.installedAt,
    paused: diagnosticsMeta.paused,
    userAgent: diagnosticsMeta.userAgent,
    ipc: { invocations: diagnosticsMeta.ipcInvocations, failures: diagnosticsMeta.ipcFailures },
    longTasks: [...diagnosticsMeta.longTasks],
    memory: heap ? { used: heap.usedJSHeapSize, total: heap.totalJSHeapSize } : null,
    errors: errors.values(),
    events: events.values(),
    interactions: interactions.values(),
  };
}
