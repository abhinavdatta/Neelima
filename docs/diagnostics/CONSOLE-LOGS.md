# Console logs and error reports

Neelima's global right-click menu opens **Console Logs**. The viewer includes frontend `console.debug`, `console.info`, `console.log`, `console.warn` and `console.error` output, uncaught window errors, unhandled promise rejections, and native diagnostic entries written by the Rust application.

## Local storage and reports

- Logs are written to `neelima.log` in Neelima's application data directory. The current log is capped at 1 MiB and the previous file is rotated to `neelima.log.1` at startup.
- **Create error report** writes a JSON report locally. It includes the last 500 log lines, Neelima and Tauri versions, operating system, architecture, process ID, and whether the previous session ended without a clean shutdown.
- The report is not uploaded or sent automatically. The viewer can copy the log or report to the clipboard; inspect it before sharing.
- Known API key, bearer token, secret, password and common home-directory patterns are redacted. Error messages and other paths may still contain private information, so do not treat the report as automatically safe to publish.

## Crash handling limits

The native panic hook records a diagnostic report before Rust panic termination. Neelima also records an active-session marker. If the prior process did not complete a clean exit, the next launch records the recovery event and creates a local JSON recovery report automatically. This helps identify forced termination or crashes that bypass the panic hook, but cannot recover a stack trace from hardware faults, operating-system termination, or a native process abort that occurs before the hook can write.
