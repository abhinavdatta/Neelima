// 3R-2 follow-up: the one startup failure surface. A failed boot used to be a
// toast — gone in a few seconds, with the shell rendered over empty state. This
// states what happened and offers the only recovery that exists (re-read).
//
// Since boot failures are critical by definition (nothing else in the app is
// reachable), the surface also carries the two escalation actions: copy the
// local diagnostics to the clipboard, and report the failure on the Neelima
// GitHub issue tracker with a prefilled form. Both are explicit user steps —
// Neelima itself never transmits anything.
import { useState } from "preact/hooks";
import { t } from "../i18n";
import { Button, EmptyState } from "./ui";
import { cmd } from "../tauri";
import { copyText } from "../chatText";
import { errorDetailForReport, logCopyText, readDiagnostics } from "../errorHelp";

export interface BootFailureProps {
  message: string;
  onRetry: () => void;
}

export function BootFailure(props: BootFailureProps) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const copyDiagnostics = async () => {
    setBusy(true);
    setStatus("");
    try {
      const diagnostics = await readDiagnostics();
      const result = await copyText(logCopyText(diagnostics));
      setStatus(result.ok
        ? `Copied ${diagnostics.logs.length} log lines to the clipboard. Review them before sharing.`
        : "Could not reach the clipboard. The logs remain available in Settings, Console Logs, once startup succeeds.");
    } catch (error) {
      setStatus(`Could not read the local log: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const reportOnGitHub = async () => {
    setBusy(true);
    setStatus("");
    try {
      await cmd.issueReporterOpen(
        "Neelima failed to finish starting",
        errorDetailForReport(`Startup failed: ${props.message}`),
      );
      setStatus("The GitHub issue form opened in your browser. Paste the copied diagnostics into the report if it helps.");
    } catch (error) {
      setStatus(`Could not open the browser (${String(error)}). Open https://github.com/abhinavdatta/Neelima/issues manually and paste the copied diagnostics.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="boot-failure" role="alert" aria-label={t("boot.startupFailed")}>
      <EmptyState
        icon="alert"
        title={t("boot.startupFailedTitle")}
        action={
          <div class="boot-failure-actions">
            <Button variant="primary" onClick={() => props.onRetry()}>{t("boot.retryStartup")}</Button>
            <Button variant="secondary" onClick={() => void copyDiagnostics()} disabled={busy}>{t("boot.copyDiagnostics")}</Button>
            <Button variant="secondary" onClick={() => void reportOnGitHub()} disabled={busy}>{t("boot.reportOnGithub")}</Button>
          </div>
        }
      >
        {props.message}
      </EmptyState>
      {status ? <p class="boot-failure-status" role="status" aria-live="polite">{status}</p> : null}
    </div>
  );
}

export default BootFailure;
