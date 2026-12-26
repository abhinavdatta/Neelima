// The one surface for critical errors.
//
// A critical error is one the classifier could not explain or could not fix:
// unknown failures, bug-shaped failures ("panic", ACL rejections, corrupted
// state). A six-second toast is the wrong place for those — the user needs
// time, the raw error text, and a way to act. This dialog stays open until it
// is dismissed and offers exactly two actions:
//
//   1. "Copy error log" — the local application log (frontend console output,
//      uncaught errors, native diagnostics) goes to the clipboard. Nothing is
//      sent anywhere by Neelima; the user reviews and pastes it themselves.
//   2. "Report on GitHub" — opens the Neelima issue form with a prefilled
//      title/body. The URL is assembled inside Rust (fixed tracker address),
//      and the prefill contains only the error text, version and OS — never
//      the log — so reporting is a separate, explicit choice from copying.
//
// Copy first, then report: the status line walks the user through that order.
import { useCallback, useRef, useState } from "preact/hooks";
import { cmd } from "../tauri";
import { dismissCriticalError, useStore } from "../store";
import { copyText } from "../chatText";
import { errorDetailForReport, errorHeadline, logCopyText, readDiagnostics } from "../errorHelp";
import { Button, IconButton } from "./ui";
import { trapTab } from "../focusTrap";

export function CriticalErrorDialog() {
  const s = useStore();
  const error = s.criticalError;
  const open = Boolean(error);
  const modal = useRef<HTMLDivElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState<"none" | "copying" | "reporting">("none");

  const dismiss = useCallback(() => {
    setStatus("");
    setBusy("none");
    dismissCriticalError();
  }, []);

  // Focus contract: the dialog appears with focus on "Copy error log" — the
  // first step of the copy-then-report order — Tab is trapped, Escape
  // dismisses, and focus returns to whatever held it before the dialog.
  const onMount = useCallback((node: HTMLDivElement | null) => {
    modal.current = node;
    if (!node) return;
    if (!returnFocus.current) returnFocus.current = document.activeElement as HTMLElement | null;
    node.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);

  if (!open || !error) return null;
  const raw = error.text;

  const copyLog = async () => {
    setBusy("copying");
    setStatus("");
    try {
      const diagnostics = await readDiagnostics();
      const text = logCopyText(diagnostics);
      const result = await copyText(text);
      setStatus(result.ok
        ? `Copied ${diagnostics.logs.length} log lines to the clipboard. Review them before pasting anywhere.`
        : `Could not reach the clipboard (${result.error ?? "write failed"}). The full log is in the Console Logs page under Settings.`);
    } catch (copyError) {
      setStatus(`Could not read the local log: ${String(copyError)}`);
    } finally {
      setBusy("none");
    }
  };

  const reportOnGitHub = async () => {
    setBusy("reporting");
    setStatus("");
    try {
      const url = await cmd.issueReporterOpen(errorHeadline(raw), errorDetailForReport(raw));
      setStatus("The GitHub issue form opened in your browser. Paste the copied error log into the report if it helps — remove anything you do not want to share first.");
      // Keep the URL reachable when no browser could open (rare, but a locked
      // down machine can refuse shell-open): it is returned, not lost.
      void url;
    } catch (reportError) {
      setStatus(`Could not open the browser (${String(reportError)}). Copy the log instead and open ${"https://github.com/abhinavdatta/Neelima/issues"} manually.`);
    } finally {
      setBusy("none");
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    trapTab(event, modal.current);
  };

  return (
    <div class="modal-backdrop" onClick={(event) => { event.stopPropagation(); dismiss(); }}>
      <div
        class="modal critical-error-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="critical-error-title"
        aria-describedby="critical-error-message"
        ref={onMount}
        onKeyDown={onKeyDown}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="modal-head">
          <h2 id="critical-error-title">Neelima hit a problem it could not fix on its own</h2>
          <IconButton icon="close" label="Dismiss the error report" onClick={dismiss} />
        </div>
        <div class="confirm-body critical-error-body">
          <p id="critical-error-message" class="critical-error-friendly">{error.help.friendly}</p>
          <details class="critical-error-raw">
            <summary>Technical details</summary>
            <pre>{raw}</pre>
          </details>
          <div class="critical-error-actions">
            <Button variant="secondary" dataAutofocus onClick={() => void copyLog()} disabled={busy !== "none"}>
              {busy === "copying" ? "Copying…" : "Copy error log"}
            </Button>
            <Button variant="primary" onClick={() => void reportOnGitHub()} disabled={busy !== "none"}>
              {busy === "reporting" ? "Opening…" : "Report on GitHub"}
            </Button>
            <Button variant="secondary" onClick={dismiss}>Dismiss</Button>
          </div>
          <p class="critical-error-privacy">
            Reports stay local: copying and reporting are both your own explicit steps, and the prefill never includes the log itself.
          </p>
          {status ? <p class="critical-error-status" role="status" aria-live="polite">{status}</p> : null}
        </div>
      </div>
    </div>
  );
}

export default CriticalErrorDialog;
