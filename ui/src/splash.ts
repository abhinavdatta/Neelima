import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { projectStartupSnapshot } from "./splashState";
import type { SplashViewState, StartupSnapshot } from "./splashState";
import "./splash.css";

// Injected by vite.config.ts from src-tauri/tauri.conf.json so the version
// chip shows the real application version, not the UI package version.
declare const __NEELIMA_VERSION__: string;

const stage = document.querySelector<HTMLElement>("#stage")!;
const support = document.querySelector<HTMLElement>("#support")!;
const failure = document.querySelector<HTMLElement>("#failure")!;
const error = document.querySelector<HTMLElement>("#error")!;
const root = document.querySelector<HTMLElement>("#splash")!;
const progress = document.querySelector<HTMLElement>(".progress")!;
const stepper = document.querySelector<HTMLElement>("#boot-steps")!;
const stepRows = new Map<string, HTMLElement>([
  ["core", document.querySelector<HTMLElement>("#boot-step-core")!],
  ["window", document.querySelector<HTMLElement>("#boot-step-window")!],
  ["workspace", document.querySelector<HTMLElement>("#boot-step-workspace")!],
]);
document.querySelector<HTMLElement>("#version-chip")!.textContent = `Neelima v${__NEELIMA_VERSION__}`;
let lastSequence = -1;
let stopListening: (() => void) | undefined;
let slowTimer: number | undefined;

function applySteps(view: SplashViewState) {
  for (const step of view.steps) {
    const row = stepRows.get(step.id);
    if (!row) continue;
    row.classList.remove("done", "active");
    if (step.state !== "pending") row.classList.add(step.state);
  }
}

function apply(snapshot: StartupSnapshot) {
  const view = projectStartupSnapshot(snapshot, lastSequence, matchMedia("(prefers-color-scheme: dark)").matches);
  if (!view) return;
  lastSequence = view.sequence;
  if (slowTimer !== undefined) window.clearTimeout(slowTimer);
  document.documentElement.dataset.theme = view.theme;
  document.documentElement.dataset.themeVariant = view.pureDark ? "pure-dark" : "";
  document.documentElement.style.colorScheme = view.theme;
  stage.textContent = view.stage;
  support.textContent = view.support;
  failure.hidden = !view.failed;
  stepper.hidden = view.failed;
  progress.hidden = view.failed || !view.busy;
  root.setAttribute("aria-busy", String(view.busy));
  applySteps(view);
  if (view.failed) {
    error.textContent = view.error;
    support.hidden = true;
    stage.hidden = true;
  } else if (view.busy) {
    slowTimer = window.setTimeout(() => {
      support.textContent = "This is taking longer than expected. Startup is still waiting to finish.";
    }, 45_000);
  }
}

/** Copy the failure text plus the active phase context so a bug report
 *  starts from the same evidence the splash showed. Clipboard may be
 *  restricted in the splash window; a textarea fallback covers that. */
async function copyDiagnostics() {
  const text = [
    `Neelima startup failed (v${__NEELIMA_VERSION__})`,
    `phase: ${lastSequence >= 0 ? stage.textContent : "unknown"}`,
    `error: ${error.textContent || "not reported"}`,
  ].join("\n");
  const button = document.querySelector<HTMLButtonElement>("#copy-diag")!;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "true");
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    document.body.appendChild(helper);
    helper.select();
    try { document.execCommand("copy"); } catch { /* nothing else to try */ }
    helper.remove();
  }
  button.textContent = "Copied";
  button.disabled = true;
  window.setTimeout(() => { button.textContent = "Copy diagnostics"; button.disabled = false; }, 2400);
}

async function start() {
  // Subscribe first; the snapshot closes the race with progress emitted before
  // the WebView listener existed. Sequence numbers discard stale snapshots.
  stopListening = await listen<StartupSnapshot>("startup-status", (event) => apply(event.payload));
  try {
    apply(await invoke<StartupSnapshot>("ui_startup_status"));
  } catch (reason) {
    stage.textContent = "Neelima could not start";
    support.hidden = true;
    stepper.hidden = true;
    progress.hidden = true;
    failure.hidden = false;
    error.textContent = String(reason);
  }
}

const closeSplash = () => {
  void getCurrentWindow().close();
};
document.querySelector<HTMLButtonElement>("#close")!.addEventListener("click", closeSplash);
document.querySelector<HTMLButtonElement>("#dismiss")!.addEventListener("click", closeSplash);
document.querySelector<HTMLButtonElement>("#copy-diag")!.addEventListener("click", () => { void copyDiagnostics(); });

void start();
window.addEventListener("beforeunload", () => {
  stopListening?.();
  if (slowTimer !== undefined) window.clearTimeout(slowTimer);
}, { once: true });
