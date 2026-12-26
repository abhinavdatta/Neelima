/** Data Controls — lives inside Settings → "Safety & Data" as the "Data
 *  controls" sub-tab (merged from the former standalone tab on 2026-12-20;
 *  promoted from an inline block below the execution groups to a proper
 *  sub-tab subsection, matching Providers → Local models and About →
 *  Keyboard shortcuts).
 *
 *  Everything here goes through the `ui_data_*` / `ui_cloud_*` Rust commands
 *  (commands_data.rs). The heavy rules (archive validation, id re-keying,
 *  SSRF guards, DPAPI token storage) live in Rust; this pane only orchestrates
 *  and reports. Deletion always confirms exactly which resources are involved
 *  before touching anything.
 *
 *  Presentation rules for this pane:
 *  - one screen = one job; the section nav on top is the only navigation;
 *  - cloud providers render as full-width cards (status pill on the head row,
 *    connect form or account actions underneath, file table last) so the
 *    drive integrations are visible without hunting through sub-text;
 *  - providers without a verified public API (TeraBox) get an explicit
 *    "link import only" card — never a fake Connect form. */
import { useEffect, useState } from "preact/hooks";
import { cmd, type ArchivePreview, type DataArchiveInfo, type LogsInfo } from "../tauri";
import { setState, toast, useStore } from "../store";
import { Icon } from "./Icon";
import { buttonClass } from "../uiPrimitives";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { importStudyData, readStudyData } from "../study/studyStore";
import type { TaskMeta } from "../types";

type Section = "overview" | "import" | "export" | "cloud" | "delete" | "logs" | "archives" | "history";

const SECTIONS: { id: Section; label: string; icon: "info" | "add" | "save" | "grid" | "close" | "folder" | "file" }[] = [
  { id: "overview", label: "Overview", icon: "info" },
  { id: "import", label: "Import", icon: "add" },
  { id: "export", label: "Export", icon: "save" },
  { id: "cloud", label: "Cloud accounts", icon: "grid" },
  { id: "delete", label: "Delete", icon: "close" },
  { id: "logs", label: "Logs", icon: "file" },
  { id: "archives", label: "Local archives", icon: "folder" },
  { id: "history", label: "Deletion history", icon: "grid" },
];

/** Automatic log expiry choices (days; 0 = keep until deleted manually).
 *  The value is stored in Settings and enforced by the Rust expiry sweep. */
const RETENTION_OPTIONS: { days: number; label: string }[] = [
  { days: 7, label: "7 days" },
  { days: 14, label: "14 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 0, label: "Keep until I delete them" },
];

/** Providers with a verified public API: real OAuth connect lives in Rust. */
const PROVIDERS = [
  {
    id: "google_drive",
    name: "Google Drive",
    host: "drive.google.com",
    mark: "G",
    hint: "Create an OAuth desktop app client ID in Google Cloud Console (APIs & Services, Drive API), then paste it here.",
  },
  {
    id: "dropbox",
    name: "Dropbox",
    host: "dropbox.com",
    mark: "D",
    hint: "Create a scoped app in the Dropbox App Console and paste its app client ID here.",
  },
  {
    id: "onedrive",
    name: "Microsoft OneDrive",
    host: "onedrive.live.com",
    mark: "O",
    hint: "Register a public client in Entra, App registrations, and paste the client ID here. Sign-in uses a device code.",
  },
] as const;

/** Providers without a verified public API: shown honestly, no fake connect.
 *  TeraBox share links are detected by the backend (cloud.rs) and surfaced in
 *  chats and in Import, but files must be downloaded manually. */
const LINK_ONLY_PROVIDERS = [
  {
    id: "terabox",
    name: "TeraBox",
    host: "terabox.com",
    mark: "T",
    note: "TeraBox does not offer a verified public API, so there is no account connection and archives cannot be fetched from TeraBox links automatically — Neelima never fakes unofficial endpoints. TeraBox share links are detected in Import and in chats; download the file from your TeraBox account first, then import it from the Import section.",
  },
] as const;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const power = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** power).toFixed(power === 0 ? 0 : 1)} ${units[power]}`;
}

function formatDate(ms: number | null | undefined): string {
  if (!ms) return "—";
  try {
    return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return "—";
  }
}

/** Group the live task list into conversations the way Rust groups them. */
function groupConversations(tasks: TaskMeta[]): { id: string; title: string; tasks: TaskMeta[]; started: number; provider: string; imported: boolean }[] {
  const groups = new Map<string, TaskMeta[]>();
  for (const task of tasks) {
    const key = task.conversation_id || task.id;
    const list = groups.get(key) ?? [];
    list.push(task);
    groups.set(key, list);
  }
  const out = [...groups.entries()].map(([id, list]) => ({
    id,
    title: [...list].sort((a, b) => a.started_ms - b.started_ms)[0]?.title || "Untitled conversation",
    tasks: [...list].sort((a, b) => a.started_ms - b.started_ms),
    started: Math.min(...list.map((t) => t.started_ms)),
    provider: list[0]?.provider || "",
    imported: list.some((t) => Boolean(t.import)),
  }));
  out.sort((a, b) => b.started - a.started);
  return out;
}

export function DataControlsPane() {
  const s = useStore();
  const [section, setSection] = useState<Section>("overview");
  const [overview, setOverview] = useState<Awaited<ReturnType<typeof cmd.dataOverview>> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // import state
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<ArchivePreview | null>(null);
  const [selectedForImport, setSelectedForImport] = useState<Set<string>>(new Set());
  const [importStudy, setImportStudy] = useState(true);

  // export state
  const [exportIds, setExportIds] = useState<Set<string>>(new Set());
  // BUG-0042 fix: "Everything" used to be implied by an empty selection set,
  // which disabled every row checkbox and made unchecking it a no-op — the
  // rows could never be reached. An explicit flag keeps both paths alive:
  // Everything exports all conversations; unchecking it enables the rows.
  const [exportAll, setExportAll] = useState(true);
  const [exportStudy, setExportStudy] = useState(true);
  const [exportResult, setExportResult] = useState<{ path: string; bytes: number; sha256: string } | null>(null);

  // delete state
  const [deleteIds, setDeleteIds] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [wipeText, setWipeText] = useState("");
  const [confirmWipe, setConfirmWipe] = useState(false);
  // v1.2.0 deletion scope: local-only, cloud-only or delete-everywhere.
  const [deleteScope, setDeleteScope] = useState<"local" | "cloud" | "everywhere">("local");

  // deletion history state (v1.2.0)
  const [deletionHistory, setDeletionHistory] = useState<Awaited<ReturnType<typeof cmd.dataDeletionHistory>> | null>(null);

  // cloud state
  const [connections, setConnections] = useState<Awaited<ReturnType<typeof cmd.cloudConnections>> | null>(null);
  const [clientIds, setClientIds] = useState<Record<string, string>>({});
  const [deviceCode, setDeviceCode] = useState<{ user_code: string; verification_uri: string; client_id: string; device_code: string } | null>(null);
  const [cloudFiles, setCloudFiles] = useState<Record<string, Awaited<ReturnType<typeof cmd.cloudListExports>> | { error: string }>>({});
  const [uploadShare, setUploadShare] = useState(true);

  // archives state
  const [archives, setArchives] = useState<DataArchiveInfo[] | null>(null);
  const [uploadTarget, setUploadTarget] = useState("");

  // logs state (diagnostic logs + automatic expiry)
  const [logsInfo, setLogsInfo] = useState<LogsInfo | null>(null);
  const [confirmLogDelete, setConfirmLogDelete] = useState(false);

  const conversations = groupConversations(s.tasks ?? []);

  const refreshOverview = async () => {
    try { setOverview(await cmd.dataOverview()); } catch (error) { toast("error", `Could not load data overview: ${String(error)}`); }
  };
  const refreshConnections = async () => {
    try { setConnections(await cmd.cloudConnections()); } catch (error) { toast("error", `Could not load cloud accounts: ${String(error)}`); }
  };
  const refreshArchives = async () => {
    try { setArchives(await cmd.dataArchivesList()); } catch (error) { toast("error", `Could not load archives: ${String(error)}`); }
  };
  const refreshLogs = async () => {
    try { setLogsInfo(await cmd.dataLogsInfo()); } catch (error) { toast("error", `Could not load the log overview: ${String(error)}`); }
  };
  const refreshDeletionHistory = async () => {
    try { setDeletionHistory(await cmd.dataDeletionHistory()); } catch (error) { toast("error", `Could not load the deletion history: ${String(error)}`); }
  };

  // The pane mounts with Settings (nested in Safety & Data), so load the
  // overview once up front instead of showing placeholder dots forever.
  useEffect(() => { void refreshOverview(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const loadSection = (next: Section) => {
    setSection(next);
    if (next === "overview") void refreshOverview();
    if (next === "cloud") void refreshConnections();
    if (next === "archives") void refreshArchives();
    if (next === "logs") void refreshLogs();
    if (next === "import") { setPreview(null); setSelectedForImport(new Set()); }
    if (next === "export") { setExportResult(null); setExportIds(new Set()); setExportAll(true); }
    if (next === "delete") { setDeleteIds(new Set()); setWipeText(""); }
    if (next === "history") void refreshDeletionHistory();
  };

  // ---------------------------------------------------------------- import
  const runPreview = async (source: { kind: "path"; path: string } | { kind: "url"; url: string }) => {
    setBusy("import-preview");
    try {
      const result = await cmd.dataImportPreview(source);
      setPreview(result);
      setSelectedForImport(new Set(result.conversations.map((c) => c.id)));
      toast("success", `Archive validated: ${result.conversations.length} conversation(s) found.`);
    } catch (error) {
      setPreview(null);
      toast("error", `Import failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const previewFromFile = async () => {
    try {
      const path = await cmd.dataPickOpenPath();
      if (path) await runPreview({ kind: "path", path });
    } catch (error) {
      toast("error", String(error));
    }
  };

  const previewFromUrl = async () => {
    if (!url.trim()) return;
    await runPreview({ kind: "url", url: url.trim() });
  };

  const commitImport = async () => {
    if (!preview || selectedForImport.size === 0) return;
    setBusy("import-commit");
    try {
      const result = await cmd.dataImportCommit(preview.path, [...selectedForImport]);
      if (result.study && importStudy) {
        const applied = importStudyData(result.study);
        toast("success", `Imported ${result.tasks_completed} task(s) and ${applied.imported} Study conversation(s).`);
      } else {
        toast("success", `Imported ${result.tasks_completed} task(s) across ${result.conversations.length} conversation(s).`);
      }
      if (result.errors.length) toast("error", `${result.errors.length} task(s) could not be imported.`);
      if (result.skipped.length) toast("info", result.skipped.join(" · "));
      setPreview(null);
      setSelectedForImport(new Set());
      void refreshOverview();
      await setState({ tasks: await cmd.historyTasks() });
    } catch (error) {
      toast("error", `Import failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  // ---------------------------------------------------------------- export
  const runExport = async () => {
    if (exportAll ? !s.tasks?.length : exportIds.size === 0) return;
    setBusy("export");
    try {
      const defaultName = `neelima-export-${new Date().toISOString().slice(0, 10)}.nelarchive`;
      const destination = await cmd.dataPickSavePath(defaultName);
      if (destination === null) { setBusy(null); return; }
      const studyJson = exportStudy ? JSON.stringify(readStudyData()) : null;
      const all = exportAll || exportIds.size === 0;
      const result = await cmd.dataExport({
        conversationIds: [...exportIds],
        allConversations: all,
        studyJson,
        destination,
      });
      setExportResult(result);
      toast("success", `Exported ${result.conversations} conversation(s) · ${formatBytes(result.bytes)}`);
      void refreshOverview();
    } catch (error) {
      toast("error", `Export failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  // ---------------------------------------------------------------- delete
  const runDelete = async () => {
    setBusy("delete");
    try {
      const result = await cmd.dataDeleteConversations([...deleteIds], deleteScope);
      const removed = result.removed_tasks.length;
      if (result.scope === "local") {
        toast("success", `Deleted ${removed} task(s) across ${deleteIds.size} conversation(s).`);
      } else {
        const cloud = result.cloud;
        toast(
          "success",
          `Deleted ${removed} task(s) locally · cloud copies: ${cloud.deleted} removed, ${cloud.failed} failed of ${cloud.attempted}.`,
        );
        if (cloud.errors.length) toast("error", cloud.errors.slice(0, 3).join(" · "));
      }
      if (!result.history_recorded) toast("warn", "The deletion history could not be written.");
      if (result.missing.length) toast("info", `${result.missing.length} conversation(s) were already gone.`);
      if (result.errors.length) toast("error", result.errors.slice(0, 3).join(" · "));
      setDeleteIds(new Set());
      setConfirmDelete(false);
      await setState({ tasks: await cmd.historyTasks() });
      if ((s.openTask && deleteIds.has(s.openTask.id)) || (s.taskId && deleteIds.has(s.taskId))) {
        setState({ entries: [], openTask: null, view: "chat" });
      }
      void refreshOverview();
      void refreshDeletionHistory();
    } catch (error) {
      toast("error", `Deletion failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const runWipe = async () => {
    setBusy("wipe");
    try {
      const result = await cmd.dataWipeConversations("DELETE ALL");
      toast("success", `Deleted every conversation (${result.removed.length} task(s)).`);
      if (result.errors.length) toast("error", result.errors.slice(0, 3).join(" · "));
      setConfirmWipe(false);
      setWipeText("");
      await setState({ tasks: await cmd.historyTasks(), entries: [], openTask: null, view: "chat" });
      void refreshOverview();
    } catch (error) {
      toast("error", `Wipe failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  // ------------------------------------------------------------------- logs
  const setRetention = async (days: number) => {
    if (!s.settings) return;
    try {
      const saved = await cmd.settingsSet({ ...s.settings, log_retention_days: days });
      await setState({ settings: saved });
      toast("success", days === 0
        ? "Automatic log expiry is off. Diagnostic logs are kept until you delete them."
        : `Diagnostic logs older than ${days} day(s) are deleted automatically.`);
    } catch (error) {
      toast("error", `The log retention preference was not saved: ${String(error)}`);
    }
  };

  const runLogDeleteAll = async () => {
    setBusy("logs-delete");
    try {
      const result = await cmd.dataLogsDelete(null);
      if (result.errors.length) toast("error", result.errors.slice(0, 3).join(" · "));
      else toast("success", `Deleted ${result.removed_files.length} log file(s) and cleared the application log.`);
      if (!result.history_recorded) toast("warn", "The deletion history could not be written.");
      setConfirmLogDelete(false);
      await refreshLogs();
      void refreshDeletionHistory();
    } catch (error) {
      toast("error", `Log deletion failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const deleteOneLogFile = async (name: string) => {
    setBusy(`log-${name}`);
    try {
      const result = await cmd.dataLogsDelete(name);
      if (result.errors.length) toast("error", result.errors.slice(0, 3).join(" · "));
      else toast("success", `Deleted ${name}.`);
      await refreshLogs();
      void refreshDeletionHistory();
    } catch (error) {
      toast("error", String(error));
    } finally {
      setBusy(null);
    }
  };

  // ----------------------------------------------------------------- cloud
  const connect = async (provider: string) => {
    const clientId = (clientIds[provider] ?? "").trim();
    if (!clientId) { toast("info", "Enter your OAuth client ID first (see the hint under the provider name)."); return; }
    setBusy(`connect-${provider}`);
    try {
      if (provider === "onedrive") {
        const start = await cmd.cloudConnectOneDriveStart(clientId);
        setDeviceCode(start);
        toast("info", `Enter the code ${start.user_code} in the opened page, then keep this window open.`);
        try { await cmd.openProviderPage(start.verification_uri); } catch { /* the URI is shown above; copyable */ }
        const finished = await cmd.cloudConnectOneDriveFinish(clientId, start.device_code, Math.max(3, start.interval), 900);
        toast("success", `OneDrive connected (${finished.account}).`);
        setDeviceCode(null);
      } else {
        const finished = await cmd.cloudConnect(provider, clientId);
        toast("success", `${PROVIDERS.find((p) => p.id === provider)?.name ?? provider} connected (${finished.account}).`);
      }
      await refreshConnections();
    } catch (error) {
      toast("error", `Connection failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async (provider: string) => {
    try {
      await cmd.cloudDisconnect(provider);
      toast("info", "Account disconnected. Revoke Neelima's access on the provider's security page to fully deauthorize the app.");
      await refreshConnections();
    } catch (error) {
      toast("error", String(error));
    }
  };

  const listCloudExports = async (provider: string) => {
    setBusy(`list-${provider}`);
    try {
      const files = await cmd.cloudListExports(provider);
      setCloudFiles((current) => ({ ...current, [provider]: files }));
    } catch (error) {
      setCloudFiles((current) => ({ ...current, [provider]: { error: String(error) } }));
    } finally {
      setBusy(null);
    }
  };

  const uploadArchive = async (provider: string, file: string) => {
    setBusy(`upload-${provider}`);
    try {
      const result = await cmd.cloudUploadExport(provider, file, uploadShare);
      toast("success", result.shared
        ? `Uploaded to ${result.storage} · share link ready.`
        : `Uploaded to ${result.storage}.`);
      await listCloudExports(provider);
    } catch (error) {
      toast("error", `Upload failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const downloadCloudExport = async (provider: string, fileId: string) => {
    setBusy(`download-${provider}`);
    try {
      const result = await cmd.cloudDownloadExport(provider, fileId);
      toast("success", `Downloaded to the local archives folder (${formatBytes(result.bytes)}).`);
      void refreshArchives();
    } catch (error) {
      toast("error", `Download failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const deleteCloudExport = async (provider: string, fileId: string) => {
    setBusy(`cloud-delete-${provider}`);
    try {
      const result = await cmd.cloudDeleteExport(provider, fileId);
      if (result.deleted && result.provider_confirmed) {
        toast("success", "The cloud copy was deleted (provider confirmed).");
      } else {
        toast("error", `The provider did NOT confirm deletion: ${result.error ?? "unknown error"}. The cloud copy may still exist.`);
      }
      await listCloudExports(provider);
    } catch (error) {
      toast("error", `Cloud deletion failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const revokeShare = async (provider: string, fileId: string) => {
    setBusy(`revoke-${provider}`);
    try {
      const result = await cmd.cloudRevokeShare(provider, fileId);
      if (result.revoked) {
        toast("success", `Sharing access revoked (${result.permissions_removed ?? 1} permission(s) removed).`);
      } else {
        toast("error", `Revocation failed: ${result.error ?? "unknown error"}`);
      }
      await listCloudExports(provider);
    } catch (error) {
      toast("error", String(error));
    } finally {
      setBusy(null);
    }
  };

  // -------------------------------------------------------------- archives
  const deleteArchive = async (file: string) => {
    try {
      await cmd.dataArchiveDelete(file);
      toast("success", `Deleted local archive ${file}`);
      void refreshArchives();
    } catch (error) {
      toast("error", String(error));
    }
  };

  const toggle = (set: Set<string>, setter: (next: Set<string>) => void, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    setter(next);
  };

  const cloudFileTable = (providerId: string, providerName: string) => {
    const files = cloudFiles[providerId];
    if (!files) return null;
    if ("error" in files) return <p class="dc-error" role="alert">{files.error}</p>;
    if (files.length === 0) {
      return <p class="dc-muted">No Neelima-managed exports found on this account yet. Upload one from Local archives.</p>;
    }
    return (
      <table class="dc-table">
        <thead><tr><th scope="col">Name</th><th scope="col">Size</th><th scope="col">Created</th><th scope="col">Sharing</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
        <tbody>
          {files.map((file) => (
            <tr key={file.id ?? file.name ?? undefined}>
              <td>{file.name ?? file.id}</td>
              <td>{typeof file.size === "number" ? formatBytes(file.size) : "—"}</td>
              <td>{typeof file.created === "string" ? file.created.slice(0, 10) : "—"}</td>
              <td>{file.link ? <span class="dc-badge ok">link active</span> : <span class="dc-badge">private</span>}</td>
              <td class="dc-actions">
                <button type="button" class={buttonClass("ghost")} disabled={busy !== null} onClick={() => void downloadCloudExport(providerId, file.id!)}>Download</button>
                <button type="button" class={buttonClass("ghost")} disabled={busy !== null || !(file.name ?? "")} title="Upload the local archive with this exact name from this machine's exports folder to the drive" onClick={() => void uploadArchive(providerId, file.name ?? "")}>Re-upload local copy</button>
                {file.link ? <button type="button" class={buttonClass("ghost")} disabled={busy !== null} onClick={() => void revokeShare(providerId, file.id!)}>Revoke link</button> : null}
                <button type="button" class={buttonClass("danger")} disabled={busy !== null} onClick={() => { if (confirm(`Delete "${file.name}" from ${providerName}? This cannot be undone.`)) void deleteCloudExport(providerId, file.id!); }}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const cloudProviderCard = (provider: typeof PROVIDERS[number]) => {
    const connection = connections?.find((c) => c.provider === provider.id);
    const connected = Boolean(connection?.connected);
    return (
      <div class="dc-cloud-card" key={provider.id}>
        <div class="dc-cloud-card-head">
          <span class="dc-cloud-mark" aria-hidden="true">{provider.mark}</span>
          <div class="dc-cloud-title">
            <b>{provider.name}</b>
            <small>{provider.host}</small>
          </div>
          {connected
            ? <span class="dc-pill ok">Connected{connection?.account ? ` · ${connection.account}` : ""}</span>
            : <span class="dc-pill">Not connected</span>}
        </div>
        <p class="dc-cloud-hint">{provider.hint} Neelima requests only the permissions needed for exports. Tokens are stored encrypted for your Windows user and are never shown or exported.</p>
        {!connected ? (
          <div class="dc-cloud-connect">
            {provider.id === "onedrive" && deviceCode ? (
              <div class="dc-device-code">
                <span>Enter this code at the link below: <b>{deviceCode.user_code}</b></span>
                <code>{deviceCode.verification_uri}</code>
                <span>Waiting for you to finish the sign-in…</span>
              </div>
            ) : null}
            <div class="dc-cloud-connect-row">
              <input
                class="dc-input"
                type="text"
                placeholder="OAuth client ID"
                aria-label={`${provider.name} OAuth client ID`}
                value={clientIds[provider.id] ?? ""}
                onInput={(event) => setClientIds((current) => ({ ...current, [provider.id]: (event.target as HTMLInputElement).value }))}
              />
              <button
                type="button"
                class={buttonClass("primary")}
                disabled={busy !== null}
                onClick={() => void connect(provider.id)}
              >
                {busy === `connect-${provider.id}` ? "Connecting…" : "Connect account"}
              </button>
            </div>
          </div>
        ) : (
          <div class="dc-cloud-actions">
            <button type="button" class={buttonClass("ghost")} disabled={busy !== null} onClick={() => void listCloudExports(provider.id)}>
              {busy === `list-${provider.id}` ? "Listing exports…" : "Show Neelima exports on this account"}
            </button>
            <button type="button" class={buttonClass("ghost")} disabled={busy !== null} onClick={() => void disconnect(provider.id)}>Disconnect</button>
          </div>
        )}
        {cloudFileTable(provider.id, provider.name)}
      </div>
    );
  };

  const linkOnlyProviderCard = (provider: typeof LINK_ONLY_PROVIDERS[number]) => (
    <div class="dc-cloud-card dc-cloud-card-info" key={provider.id}>
      <div class="dc-cloud-card-head">
        <span class="dc-cloud-mark alt" aria-hidden="true">{provider.mark}</span>
        <div class="dc-cloud-title">
          <b>{provider.name}</b>
          <small>{provider.host}</small>
        </div>
        <span class="dc-pill info">Link import only</span>
      </div>
      <p class="dc-cloud-hint">{provider.note}</p>
    </div>
  );

  return (
    <section class="data-controls" aria-label="Data controls">
      <div class="dc-head">
        <h4>Portable archives, cloud drives &amp; deletion</h4>
        <p>Own your conversations. Export them as versioned ZIP archives, import archives back as native Neelima chats, keep copies on your own cloud drive, and delete local or cloud data explicitly — settings, API keys and provider tokens are never included or touched.</p>
      </div>

      <div class="dc-nav" role="tablist" aria-label="Data Controls sections">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={section === item.id}
            class={section === item.id ? "active" : ""}
            onClick={() => loadSection(item.id)}
          ><Icon name={item.icon} size={14} /><span>{item.label}</span></button>
        ))}
      </div>

      {section === "overview" ? (
        <div class="dc-card">
          <div class="dc-card-title"><h5>What Neelima stores</h5><p>Conversations live only on this machine, in the app data folder. Exports are plain ZIP archives you fully control.</p></div>
          <div class="dc-stats">
            <div><b>{overview?.conversations ?? "…"}</b><span>conversations</span></div>
            <div><b>{overview?.tasks ?? "…"}</b><span>tasks</span></div>
            <div><b>{overview?.messages ?? "…"}</b><span>messages</span></div>
            <div><b>{overview?.imported_tasks ?? 0}</b><span>imported tasks</span></div>
            <div><b>{overview?.archives ?? 0}</b><span>local archives</span></div>
          </div>
          <p class="dc-muted">Exports folder: <code>{overview?.exports_dir ?? "…"}</code></p>
          <p class="dc-muted">Never exported: settings, API keys, provider tokens, browser sessions. Exports contain conversations only.</p>
        </div>
      ) : null}

      {section === "import" ? (
        <div class="dc-card">
          <div class="dc-card-title"><h5>Import conversations</h5><p>Import a <code>.nelarchive</code> file or a Google Drive / Dropbox / OneDrive share link. Everything is validated and previewed before anything is written; imported conversations become native Neelima chats with fresh IDs and keep their historical provider labels.</p></div>
          <div class="dc-row">
            <button type="button" class={buttonClass("primary")} disabled={busy !== null} onClick={() => void previewFromFile()}>Choose archive file…</button>
            <input
              class="dc-input"
              type="text"
              placeholder="…or paste a Google Drive / Dropbox / OneDrive share link"
              aria-label="Archive share link"
              value={url}
              onInput={(event) => setUrl((event.target as HTMLInputElement).value)}
            />
            <button type="button" class={buttonClass("ghost")} disabled={busy !== null || !url.trim()} onClick={() => void previewFromUrl()}>Fetch link</button>
          </div>
          <p class="dc-muted">TeraBox links are detected but cannot be imported automatically (no verified public download API) — download the file manually and pick it above.</p>
          {preview ? (
            <div class="dc-preview">
              <div class="dc-preview-head">
                <b>{preview.file_name}</b>
                <span class="dc-badge ok">integrity ok</span>
                <span>{formatBytes(preview.bytes)}</span>
                <span>created {formatDate(preview.created_at_ms)}</span>
                <span>archive version {preview.version}{preview.version > 1 ? " (newer than this app)" : ""}</span>
              </div>
              {preview.warnings.length ? <div class="dc-warn" role="status">{preview.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div> : null}
              {preview.conversations.length === 0 ? <p class="dc-error">This archive lists no conversations.</p> : (
                <table class="dc-table">
                  <thead><tr><th scope="col"><span class="visually-hidden">Select</span></th><th scope="col">Conversation</th><th scope="col">Tasks</th><th scope="col">Messages</th><th scope="col">Started</th><th scope="col">Provider</th><th scope="col">Duplicates</th></tr></thead>
                  <tbody>
                    {preview.conversations.map((conversation) => (
                      <tr key={conversation.id}>
                        <td><input type="checkbox" checked={selectedForImport.has(conversation.id)} onChange={() => toggle(selectedForImport, setSelectedForImport, conversation.id)} aria-label={`Import ${conversation.title}`} /></td>
                        <td>{conversation.title}</td>
                        <td>{conversation.tasks}</td>
                        <td>{conversation.messages}</td>
                        <td>{formatDate(conversation.started_ms)}</td>
                        <td>{conversation.provider || "—"}</td>
                        <td>{conversation.already_present_tasks > 0 ? <span class="dc-badge warn">{conversation.already_present_tasks} task(s) exist locally — importing copies them with new IDs</span> : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {preview.study ? (
                <label class="dc-check"><input type="checkbox" checked={importStudy} onChange={(event) => setImportStudy((event.target as HTMLInputElement).checked)} /> Also import {preview.study.conversations} Study conversation(s)</label>
              ) : null}
              <div class="dc-row">
                <button type="button" class={buttonClass("primary")} disabled={busy !== null || selectedForImport.size === 0} onClick={() => void commitImport()}>
                  Import {selectedForImport.size} selected conversation(s)
                </button>
                <button type="button" class={buttonClass("ghost")} onClick={() => setPreview(null)}>Cancel</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === "export" ? (
        <div class="dc-card">
          <div class="dc-card-title"><h5>Export conversations</h5><p>Select conversations (or everything) and choose where to save the archive. Export writes a versioned <code>.nelarchive</code> ZIP with checksums — no settings or credentials are ever included. Cloud upload and share links live under Cloud accounts.</p></div>
          <div class="dc-row">
            <label class="dc-check"><input
              type="checkbox"
              checked={exportAll}
              onChange={(event) => {
                const checked = (event.target as HTMLInputElement).checked;
                setExportAll(checked);
                if (checked) setExportIds(new Set());
              }}
            /> Everything</label>
            <label class="dc-check"><input type="checkbox" checked={exportStudy} onChange={(event) => setExportStudy((event.target as HTMLInputElement).checked)} /> Include Study Mode conversations</label>
          </div>
          <table class="dc-table">
            <thead><tr><th scope="col"><span class="visually-hidden">Select</span></th><th scope="col">Conversation</th><th scope="col">Tasks</th><th scope="col">Started</th><th scope="col">Kind</th></tr></thead>
            <tbody>
              {conversations.length === 0 ? <tr><td colSpan={5}>No conversations yet.</td></tr> : conversations.map((conversation) => (
                <tr key={conversation.id}>
                  <td><input type="checkbox" disabled={exportAll} checked={!exportAll && exportIds.has(conversation.id)} onChange={() => toggle(exportIds, setExportIds, conversation.id)} aria-label={`Export ${conversation.title}`} /></td>
                  <td>{conversation.title}</td>
                  <td>{conversation.tasks.length}</td>
                  <td>{formatDate(conversation.started)}</td>
                  <td>{conversation.imported ? <span class="dc-badge">imported</span> : "native"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div class="dc-row">
            <button type="button" class={buttonClass("primary")} disabled={busy !== null || (!exportAll && exportIds.size === 0)} onClick={() => void runExport()}>
              {busy === "export" ? "Exporting…" : exportAll ? "Export archive…" : `Export ${exportIds.size} selected…`}
            </button>
            <label class="dc-check"><input type="checkbox" checked={uploadShare} onChange={(event) => setUploadShare((event.target as HTMLInputElement).checked)} /> Also request a share link when uploading to a connected drive</label>
          </div>
          {exportResult ? (
            <div class="dc-preview">
              <p><b>Exported:</b> {exportResult.path}</p>
              <p>{formatBytes(exportResult.bytes)} · sha256 <code class="dc-sha">{exportResult.sha256.slice(0, 32)}…</code></p>
              <div class="dc-row">
                <button type="button" class={buttonClass("ghost")} onClick={() => { void navigator.clipboard?.writeText(exportResult.sha256); toast("info", "Archive SHA-256 copied."); }}>Copy checksum</button>
                <button type="button" class={buttonClass("ghost")} onClick={() => { void navigator.clipboard?.writeText(exportResult.path); toast("info", "Path copied."); }}>Copy path</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === "cloud" ? (
        <>
          <div class="dc-intro">
            <p><b>Connect your own cloud drive.</b> Exports are uploaded as files you own on your account — there is no Neelima hosting service. Delete exports and revoke share links right here; Neelima tracks stable provider file IDs, never just filenames. Tokens are stored encrypted for your Windows user and are never shown or exported.</p>
          </div>
          {connections === null ? <p class="dc-muted">Loading accounts…</p> : (
            <div class="dc-cloud-list">
              {PROVIDERS.map((provider) => cloudProviderCard(provider))}
              {LINK_ONLY_PROVIDERS.map((provider) => linkOnlyProviderCard(provider))}
            </div>
          )}
          <div class="dc-note">
            <p><b>About share links.</b> Google Drive and OneDrive links are "anyone with the link can view"; Dropbox links are public view links. Share links are read-only and can be revoked here at any time.</p>
          </div>
        </>
      ) : null}

      {section === "delete" ? (
        <>
          <div class="dc-card">
            <div class="dc-card-title"><h5>Delete conversations</h5><p>Deletion removes the task folder (metadata + transcript) permanently. Selecting a conversation deletes all of its tasks, including continuations.</p></div>
            <table class="dc-table">
              <thead><tr><th scope="col"><span class="visually-hidden">Select</span></th><th scope="col">Conversation</th><th scope="col">Tasks</th><th scope="col">Kind</th></tr></thead>
              <tbody>
                {conversations.length === 0 ? <tr><td colSpan={4}>Nothing to delete.</td></tr> : conversations.map((conversation) => (
                  <tr key={conversation.id}>
                    <td><input type="checkbox" checked={deleteIds.has(conversation.id)} onChange={() => toggle(deleteIds, setDeleteIds, conversation.id)} aria-label={`Delete ${conversation.title}`} /></td>
                    <td>{conversation.title}</td>
                    <td>{conversation.tasks.length}</td>
                    <td>{conversation.imported ? <span class="dc-badge">imported</span> : "native"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div class="dc-row">
              <button type="button" class={buttonClass("danger")} disabled={busy !== null || deleteIds.size === 0} onClick={() => setConfirmDelete(true)}>Delete selected…</button>
            </div>
            <fieldset class="dc-scope" role="radiogroup" aria-label="Deletion scope">
              <legend class="dc-muted">Scope</legend>
              <label><input type="radio" name="delete-scope" checked={deleteScope === "local"} onChange={() => setDeleteScope("local")} /> Local only — remove this machine's copies (default)</label>
              <label><input type="radio" name="delete-scope" checked={deleteScope === "cloud"} onChange={() => setDeleteScope("cloud")} /> Cloud copies — delete cloud exports that contain these conversations (this machine keeps its data)</label>
              <label><input type="radio" name="delete-scope" checked={deleteScope === "everywhere"} onChange={() => setDeleteScope("everywhere")} /> Everywhere — local copies AND every cloud export found in the cloud export index</label>
            </fieldset>
          </div>
          <div class="dc-card dc-danger-block">
            <div class="dc-card-title"><h5>Delete everything</h5><p>Removes every conversation on this machine. Cloud exports are NOT touched — delete those separately under Cloud accounts or Local archives. Type DELETE ALL to confirm.</p></div>
            <div class="dc-row">
              <input class="dc-input" type="text" placeholder="DELETE ALL" aria-label="Type DELETE ALL to confirm wiping every conversation" value={wipeText} onInput={(event) => setWipeText((event.target as HTMLInputElement).value)} />
              <button type="button" class={buttonClass("danger")} disabled={busy !== null || wipeText !== "DELETE ALL"} onClick={() => setConfirmWipe(true)}>Wipe all conversations</button>
            </div>
          </div>
          {confirmDelete ? (
            <ConfirmDialog
              open={confirmDelete}
              title="Delete conversations?"
              message={deleteScope === "local"
                ? `This permanently deletes ${deleteIds.size} conversation(s) and every task inside them from this machine. This cannot be undone. Cloud copies are not affected.`
                : deleteScope === "cloud"
                  ? `This deletes every cloud export found in the cloud export index that contains these ${deleteIds.size} conversation(s). Provider results are reported per archive. This machine's local data stays.`
                  : `This permanently deletes ${deleteIds.size} conversation(s) from this machine AND every cloud export that contains them. Provider results are reported per archive. This cannot be undone.`}
              confirmLabel={deleteScope === "cloud" ? "Delete cloud copies" : deleteScope === "everywhere" ? "Delete everywhere" : "Delete permanently"}
              danger
              onConfirm={() => void runDelete()}
              onCancel={() => setConfirmDelete(false)}
            />
          ) : null}
          {confirmWipe ? (
            <ConfirmDialog
              open={confirmWipe}
              title="Delete ALL conversations?"
              message="This permanently deletes every conversation and task stored on this machine. There is no undo. Archives and cloud exports remain and can still be re-imported."
              confirmLabel="Delete everything"
              danger
              onConfirm={() => void runWipe()}
              onCancel={() => setConfirmWipe(false)}
            />
          ) : null}
        </>
      ) : null}

      {section === "logs" ? (
        <>
          <div class="dc-card">
            <div class="dc-card-title">
              <h5>Diagnostic logs</h5>
              <p>One application log (frontend console output, uncaught errors and native diagnostics), one archived log and local error reports. They stay on this machine and are never uploaded. Old files are deleted automatically; delete them here at any time. Conversations, settings and attachments are never touched by this.</p>
            </div>
            {logsInfo === null ? <p class="dc-muted">Loading…</p> : (() => {
              const rotated = logsInfo.rotated_log;
              return (
                <>
                  <div class="dc-row">
                    <span class="dc-badge">{formatBytes(logsInfo.total_bytes)} of diagnostic files</span>
                    <span class="dc-badge">{logsInfo.report_count} error report(s)</span>
                    <span class="dc-badge">{logsInfo.active_log ? `application log: ${formatBytes(logsInfo.active_log.bytes)}` : "no application log yet"}</span>
                    {rotated ? <span class="dc-badge">archived log: {formatBytes(rotated.bytes)}</span> : null}
                  </div>
                  <fieldset class="dc-scope" role="radiogroup" aria-label="Automatic log expiry">
                    <legend class="dc-muted">Automatic expiry — delete logs after</legend>
                    {RETENTION_OPTIONS.map((option) => (
                      <label key={option.days}>
                        <input type="radio" name="log-retention" checked={(s.settings?.log_retention_days ?? 14) === option.days} onChange={() => void setRetention(option.days)} />
                        {option.label}
                      </label>
                    ))}
                  </fieldset>
                  <div class="dc-row">
                    <button type="button" class={buttonClass("danger")} disabled={busy !== null} onClick={() => setConfirmLogDelete(true)}>Delete all logs now…</button>
                  </div>
                  {rotated || logsInfo.reports.length ? (
                    <table class="dc-table">
                      <thead><tr><th scope="col">File</th><th scope="col">Size</th><th scope="col">Last written</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
                      <tbody>
                        {rotated ? (
                          <tr key={rotated.name}>
                            <td>{rotated.name}</td>
                            <td>{formatBytes(rotated.bytes)}</td>
                            <td>{formatDate(rotated.modified_ms)}</td>
                            <td class="dc-actions">
                              <button type="button" class={buttonClass("danger")} disabled={busy !== null} onClick={() => { if (confirm(`Delete the archived log "${rotated.name}"? The active log is not touched.`)) void deleteOneLogFile(rotated.name); }}>Delete</button>
                            </td>
                          </tr>
                        ) : null}
                        {logsInfo.reports.map((report) => (
                          <tr key={report.name}>
                            <td>{report.name}</td>
                            <td>{formatBytes(report.bytes)}</td>
                            <td>{formatDate(report.modified_ms)}</td>
                            <td class="dc-actions">
                              <button type="button" class={buttonClass("danger")} disabled={busy !== null} onClick={() => { if (confirm(`Delete the error report "${report.name}"?`)) void deleteOneLogFile(report.name); }}>Delete</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : <p class="dc-muted">No archived logs or error reports. Reports are created automatically after a crash, or from the Console Logs pane.</p>}
                </>
              );
            })()}
          </div>
          {confirmLogDelete ? (
            <ConfirmDialog
              open={confirmLogDelete}
              title="Delete all diagnostic logs?"
              message="This clears the application log (including the visible console history), deletes the archived log and every local error report. Conversations, settings and attachments are not touched. This cannot be undone."
              confirmLabel="Delete all logs"
              danger
              onConfirm={() => void runLogDeleteAll()}
              onCancel={() => setConfirmLogDelete(false)}
            />
          ) : null}
        </>
      ) : null}

      {section === "archives" ? (
        <div class="dc-card">
          <div class="dc-card-title"><h5>Local export archives</h5><p>Archives Neelima wrote (or downloaded from a cloud account) live in the exports folder. Import them again anytime — even on another machine.</p></div>
          {archives === null ? <p class="dc-muted">Loading…</p> : archives.length === 0 ? <p class="dc-muted">No local archives yet. Exported archives appear here automatically.</p> : (
            <table class="dc-table">
              <thead><tr><th scope="col">Archive</th><th scope="col">Size</th><th scope="col">Created</th><th scope="col">Contents</th><th scope="col">Integrity</th><th scope="col">Upload to drive</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
              <tbody>
                {archives.map((archive) => (
                  <tr key={archive.file}>
                    <td>{archive.file}</td>
                    <td>{formatBytes(archive.bytes)}</td>
                    <td>{formatDate(archive.created_at_ms ?? archive.modified_ms)}</td>
                    <td>{archive.conversations} conversation(s) · {archive.tasks} task(s) · {archive.messages} message(s)</td>
                    <td>{archive.error ? <span class="dc-badge err">{archive.error}</span> : <span class="dc-badge ok">verified</span>}</td>
                    <td class="dc-actions">
                      <button type="button" class={buttonClass("ghost")} disabled={!archive.file || Boolean(archive.error)} onClick={() => { setSection("import"); void runPreview({ kind: "path", path: archive.path }); }}>Import</button>
                      <button type="button" class={buttonClass("ghost")} onClick={() => void cmd.dataArchiveReveal(archive.file).catch((error) => toast("error", String(error)))}>Reveal</button>
                      <button type="button" class={buttonClass("danger")} onClick={() => { if (confirm(`Delete local archive "${archive.file}"? Conversations already imported stay untouched.`)) void deleteArchive(archive.file); }}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p class="dc-muted">Archives keep their SHA-256 checksum; Neelima verifies it on every import and refuses tampered files.</p>
        </div>
      ) : null}

      {section === "history" ? (
        <div class="dc-card">
          <div class="dc-card-title"><h5>Deletion history</h5><p>Every destructive data operation is recorded here — conversation deletions, wipes, archive deletions and confirmed cloud deletions. The record is append-only evidence.</p></div>
          {deletionHistory === null ? <p class="dc-muted">Loading…</p> : deletionHistory.length === 0 ? <p class="dc-muted">Nothing has been deleted yet. Deletions, wipes and confirmed cloud deletions will be listed here.</p> : (
            <table class="dc-table">
              <thead><tr><th scope="col">When</th><th scope="col">Scope</th><th scope="col">Removed</th><th scope="col">Failed</th><th scope="col">Details</th></tr></thead>
              <tbody>
                {deletionHistory.map((record, index) => {
                  // BUG-0041: older Rust builds omitted `errors`/`targets` for
                  // records where the vec was empty (skip_serializing_if), so
                  // reading `.length` on them crashed every render of this
                  // table with "Cannot read properties of undefined". Guard
                  // both fields — and the backend now always serializes them.
                  const errors = Array.isArray(record.errors) ? record.errors : [];
                  const targets = Array.isArray(record.targets) ? record.targets : [];
                  return (
                    <tr key={`${record.ts_ms}-${index}`}>
                      <td>{formatDate(record.ts_ms)}</td>
                      <td><span class="dc-badge">{record.scope}{record.provider ? ` · ${record.provider}` : ""}</span></td>
                      <td>{record.removed}</td>
                      <td>{record.failed ? <span class="dc-badge err">{record.failed}</span> : "0"}</td>
                      <td class="dc-actions">
                        {errors.length
                          ? <span class="dc-badge err">{errors.slice(0, 2).join(" · ")}</span>
                          : <span class="dc-muted">{targets.length} target(s)</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p class="dc-muted">The history is stored next to your Neelima data (deletions.jsonl). It is never uploaded or exported.</p>
        </div>
      ) : null}
    </section>
  );
}