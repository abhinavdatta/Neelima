import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { projectStartupSnapshot } from "./splashState";
import type { StartupSnapshot } from "./splashState";
import "./splash.css";

const stage = document.querySelector<HTMLElement>("#stage")!;
const support = document.querySelector<HTMLElement>("#support")!;
const failure = document.querySelector<HTMLElement>("#failure")!;
const error = document.querySelector<HTMLElement>("#error")!;
const root = document.querySelector<HTMLElement>("#splash")!;
let lastSequence = -1;
let stopListening: (() => void) | undefined;
let slowTimer: number | undefined;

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
  root.setAttribute("aria-busy", String(view.busy));
  if (view.failed) {
    error.textContent = view.error;
    support.hidden = true;
    document.querySelector<HTMLElement>(".progress")!.hidden = true;
  } else if (view.busy) {
    slowTimer = window.setTimeout(() => {
      support.textContent = "This is taking longer than expected. Startup is still waiting to finish.";
    }, 45_000);
  }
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
    failure.hidden = false;
    error.textContent = String(reason);
    document.querySelector<HTMLElement>(".progress")!.hidden = true;
  }
}

const closeSplash = () => {
  void getCurrentWindow().close();
};
document.querySelector<HTMLButtonElement>("#close")!.addEventListener("click", closeSplash);
document.querySelector<HTMLButtonElement>("#dismiss")!.addEventListener("click", closeSplash);

void start();
window.addEventListener("beforeunload", () => {
  stopListening?.();
  if (slowTimer !== undefined) window.clearTimeout(slowTimer);
}, { once: true });
