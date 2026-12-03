# Phase 0 — Windows multi-WebView spike runs

Two dated Windows self-test runs recorded the same Phase 0 prototype checks. Both reports marked all eleven checks as passing. The runs exercise a two-WebView Tauri window, restricted bridge calls, DOM automation, storage persistence across remounts, window lifecycle operations and a remote HTTPS page.

| Run | Recorded Unix timestamp | Result | Source |
| --- | ---: | --- | --- |
| 1 | 1792097339 | All checks passed | [Full run 1 report](spike-report-windows.md) |
| 2 | 1792097347 | All checks passed | [Full run 2 report](spike-report-windows-run2.md) |

The second run followed the first and checked the storage marker across application restarts. The two original reports are retained for their per-check timings and outputs. These are prototype spike results and do not establish that the same APIs or behavior are part of the current production application.
