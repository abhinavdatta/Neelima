import { render } from "preact";
import { App } from "./App";
import { initEasterEggs } from "./easterEggs";
import { cmd } from "./tauri";
import { installDiagnosticsCapture } from "./diagnostics";

// Install before the first render so startup/initial-render failures are
// captured alongside later console output and unhandled promise rejections.
installDiagnosticsCapture((record) => cmd.diagnosticsLog(record));
render(<App />, document.getElementById("root")!);
initEasterEggs(); // 🥚 cosmetic only — see easterEggs.ts
