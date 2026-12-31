export type DiagnosticLevel = "debug" | "info" | "log" | "warn" | "error";

export interface DiagnosticRecord {
  at: number;
  level: DiagnosticLevel;
  source: string;
  message: string;
}

const MAX_RECORDS = 1000;
let records: DiagnosticRecord[] = [];
let subscribers = new Set<(record: DiagnosticRecord) => void>();

export function diagnosticRecords(): DiagnosticRecord[] {
  return records.slice();
}

export function subscribeDiagnostics(listener: (record: DiagnosticRecord) => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

export function installDiagnosticsCapture(
  persist: (record: DiagnosticRecord) => Promise<unknown>,
): () => void {
  const restore: Array<() => void> = [];
  const levels: DiagnosticLevel[] = ["debug", "info", "log", "warn", "error"];
  for (const level of levels) {
    const original = console[level].bind(console);
    const method = (...args: unknown[]) => {
      original(...args);
      record(level, "console", args.map(formatValue).join(" "), persist);
    };
    (console as any)[level] = method;
    restore.push(() => { (console as any)[level] = original; });
  }

  const onError = (event: ErrorEvent) => {
    const detail = event.error instanceof Error
      ? `${event.error.name}: ${event.error.message}${event.error.stack ? `\n${event.error.stack}` : ""}`
      : event.message || "Uncaught frontend error";
    record("error", "window.error", `${detail}${event.filename ? ` (${event.filename}:${event.lineno}:${event.colno})` : ""}`, persist);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    record("error", "unhandledrejection", formatValue(event.reason), persist);
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  restore.push(() => window.removeEventListener("error", onError));
  restore.push(() => window.removeEventListener("unhandledrejection", onRejection));

  return () => {
    for (const undo of restore.reverse()) undo();
    subscribers.clear();
  };
}

function record(
  level: DiagnosticLevel,
  source: string,
  rawMessage: string,
  persist: (record: DiagnosticRecord) => Promise<unknown>,
) {
  const item: DiagnosticRecord = {
    at: Date.now(),
    level,
    source,
    message: redact(rawMessage).slice(0, 8 * 1024),
  };
  records = [...records.slice(-(MAX_RECORDS - 1)), item];
  for (const listener of subscribers) listener(item);
  // Diagnostic writes are best-effort and deliberately silent on failure to
  // avoid a recursive console-error loop when the native bridge is unavailable.
  void persist(item).catch(() => {});
}

function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return `${value.name}: ${value.message}${value.stack ? `\n${value.stack}` : ""}`;
  if (value === undefined) return "undefined";
  try {
    const seen = new WeakSet<object>();
    return JSON.stringify(value, (_key, current) => {
      if (current && typeof current === "object") {
        if (seen.has(current)) return "[circular]";
        seen.add(current);
      }
      return current;
    }) ?? String(value);
  } catch {
    return String(value);
  }
}

function redact(value: string): string {
  return value
    .replace(/(api[_ -]?key|authorization|access[_ -]?token|refresh[_ -]?token|password|secret|token)\s*[:=]\s*["']?[^\s,;"'}]+/gi, "$1=[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, "Bearer [redacted]")
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[redacted-key]")
    .replace(/([A-Z]:\\Users\\)[^\\/:*?"<>|\s]+/gi, "$1[redacted]")
    .replace(/(\/Users\/)[^/\s]+/g, "$1[redacted]")
    .replace(/(\/home\/)[^/\s]+/g, "$1[redacted]")
    // AIQ-1 Track D: additional vendor key shapes (Google AI Studio, Groq,
    // Hugging Face, Slack) — mirrors the Rust redactor in app_log.rs.
    .replace(/\b(?:AIza[0-9A-Za-z_-]{30,}|gsk_[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9_-]{10,})\b/g, "[redacted-key]")
    // JSON form: quoted key names whose bare form is already covered.
    .replace(/"(api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password|secret|token)"\s*:\s*"[^"]*"/gi, "\"$1\": \"[redacted]\"");
}
