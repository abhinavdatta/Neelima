import { render } from "preact";
import { App } from "./App";
import { initEasterEggs } from "./easterEggs";
import { cmd } from "./tauri";
import { installDiagnosticsCapture } from "./diagnostics";
import { installDiagnostics } from "./developer/diagnostics/core";

// Install before the first render so startup/initial-render failures are
// captured alongside later console output and unhandled promise rejections.
installDiagnosticsCapture((record) => cmd.diagnosticsLog(record));
// Bounded in-app collectors for Developer Mode; installed before first render
// so startup failures are visible in the panel. No data leaves the process.
installDiagnostics();
render(<App />, document.getElementById("root")!);
initEasterEggs(); // 🥚 cosmetic only — see easterEggs.ts
