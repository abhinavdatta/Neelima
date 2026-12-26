import { useCallback, useEffect, useState } from "preact/hooks";
import { t } from "../i18n";
import { cmd } from "../tauri";
import { Icon } from "./Icon";

type LogFilter = "all" | "errors" | "warnings";

export default function ConsoleLogsPane() {
  const [logs, setLogs] = useState<string[]>([]);
  const [logPath, setLogPath] = useState<string | null>(null);
  const [previousCrash, setPreviousCrash] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<LogFilter>("all");
  const [query, setQuery] = useState("");
  const [report, setReport] = useState<{ path: string; content: string; log_lines: number } | null>(null);
  const [status, setStatus] = useState("");
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const result = await cmd.diagnosticsRead();
      setLogs(result.logs);
      setLogPath(result.log_path);
      setPreviousCrash(result.previous_session_ended_uncleanly);
    } catch (error) {
      setStatus(`Could not read Neelima logs: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const visibleLogs = logs.filter((line) => {
    const lower = line.toLowerCase();
    if (filter === "errors" && !/\[(error|panic|crash-recovery)\]/i.test(line)) return false;
    if (filter === "warnings" && !/\[(warn|warning)\]/i.test(line)) return false;
    return !query || lower.includes(query.toLowerCase());
  });

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(`${label} copied to clipboard.`);
    } catch (error) {
      setStatus(`Could not copy ${label.toLowerCase()}: ${String(error)}`);
    }
  };

  const createReport = async () => {
    setBusy(true);
    try {
      setReport(await cmd.diagnosticsReport());
      setStatus("A local error report was created. Review it before sharing.");
    } catch (error) {
      setStatus(`Could not create an error report: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  // Deletes every log asset: the visible application log (which includes the
  // persisted frontend console output), the rotated archive and all local
  // error reports. Mirrors the manual deletion in Settings → Data controls →
  // Logs; the same command records the deletion in the deletion history.
  const clearLogs = async () => {
    if (!window.confirm("Delete all application logs? This clears the visible console history, the archived log and every local error report.")) return;
    setBusy(true);
    try {
      const result = await cmd.dataLogsDelete(null);
      setStatus(result.errors.length
        ? `Some logs could not be deleted: ${result.errors.slice(0, 2).join(" · ")}`
        : `Deleted ${result.removed_files.length} file(s) and cleared the application log.`);
      await refresh();
    } catch (error) {
      setStatus(`Could not delete logs: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return <section class="pane diagnostics-page" aria-label={t("logs.titleLong")}>
    <header class="diagnostics-header">
      <div>
        <span class="diagnostics-eyebrow">{t("logs.localDiagnostics")}</span>
        <h1>{t("logs.title")}</h1>
        <p>{t("logs.hint")}</p>
      </div>
      <div class="diagnostics-actions">
        <button type="button" class="btn-quiet" onClick={() => void refresh()} disabled={busy}>
          <Icon name="refresh" size={14} /> {busy ? "Refreshing…" : "Refresh"}
        </button>
        <button type="button" class="btn-ok" onClick={() => void createReport()} disabled={busy}>
          <Icon name="file" size={14} />{t("logs.createReport")}</button>
      </div>
    </header>

    {previousCrash ? <div class="diagnostics-crash-note" role="alert">
      Neelima detected that the previous session did not shut down cleanly. The cause may be a crash or a forced close; the available logs are below.
    </div> : null}

    <section class="diagnostics-card">
      <div class="diagnostics-log-head">
        <div><h2>{t("logs.applicationLog")}</h2><p title={logPath ?? ""}>{logPath ?? "Log path unavailable"}</p></div>
        <div class="diagnostics-actions">
          <button type="button" class="btn-quiet" onClick={() => void copy(logs.join("\n"), "Logs")} disabled={!logs.length}>{t("logs.copyLogs")}</button>
          <button type="button" class="btn-quiet" onClick={() => void clearLogs()} disabled={busy}>{t("logs.clearLogs")}</button>
        </div>
      </div>
      <div class="diagnostics-filter-row">
        <label class="diagnostics-search"><Icon name="search" size={14} /><input aria-label={t("logs.filterLogs")} value={query} placeholder={t("logs.filterPlaceholder")} onInput={(event) => setQuery(event.currentTarget.value)} /></label>
        <div class="diagnostics-filter" role="group" aria-label={t("logs.logLevelFilter")}>
          {(["all", "errors", "warnings"] as LogFilter[]).map((item) => <button type="button" class={filter === item ? "active" : ""} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}
        </div>
        <span class="diagnostics-count">{visibleLogs.length} / {logs.length}</span>
      </div>
      <div class="diagnostics-log-list" role="log" aria-label={t("logs.recentLogs")} aria-live="polite">
        {visibleLogs.length ? visibleLogs.map((line, index) => <pre class={`diagnostics-log-line ${lineClass(line)}`} key={`${index}-${line.slice(0, 40)}`}>{line}</pre>)
          : <div class="diagnostics-empty">{logs.length ? "No log entries match this filter." : "No application logs have been recorded yet."}</div>}
      </div>
    </section>

    {report ? <section class="diagnostics-report" aria-label={t("logs.generatedReport")}>
      <div><strong>{t("logs.reportReady")}</strong><p>{report.log_lines} log entries · {report.path}</p></div>
      <div class="diagnostics-actions">
        <button type="button" class="btn-quiet" onClick={() => void copy(report.path, "Report path")}>{t("logs.copyPath")}</button>
        <button type="button" class="btn-quiet" onClick={() => void copy(report.content, "Error report")}>{t("logs.copyReport")}</button>
      </div>
    </section> : null}

    <p class="diagnostics-privacy">Reports are created locally and are never sent automatically. They may contain error text and file paths; review the report before sharing it.</p>
    <div class="diagnostics-status" role="status" aria-live="polite">{status}</div>
  </section>;
}

function lineClass(line: string): string {
  if (/\[(error|panic|crash-recovery)\]/i.test(line)) return "is-error";
  if (/\[(warn|warning)\]/i.test(line)) return "is-warning";
  return "";
}
