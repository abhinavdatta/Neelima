// Entry points into developer debug mode.
//
// The panel is mounted once by App and stays closed until either the global
// shortcut (Ctrl+Shift+Alt+D) or a Settings → Developer control asks for it. Opening
// or closing it never unmounts the application underneath.

export type DeveloperTab =
  | "overview"
  | "features"
  | "diagnostics"
  | "events"
  | "inspector"
  | "buttons"
  | "menus"
  | "animations"
  | "performance"
  | "tests"
  | "security"
  | "reports";

export const DEVELOPER_OPEN_EVENT = "neelima:developer-open";

export function openDeveloper(tab: DeveloperTab = "overview") {
  if (typeof window === "undefined") return;
  enableDeveloper();
  window.dispatchEvent(new CustomEvent(DEVELOPER_OPEN_EVENT, { detail: { tab } }));
}

const ENABLED_KEY = "neelima.developer.enabled";
const HIDDEN_KEY = "neelima.developer.hidden";

/** Fired when the Developer entry is hidden or revealed, so Settings can drop
 *  or restore the tab and the About instructions without a reload. */
export const DEVELOPER_VISIBILITY_EVENT = "neelima:developer-visibility";

/** The webview's local storage, or null when it is unavailable (private mode,
 *  a test DOM without storage). Never throws into a key handler. */
function storage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

/** Developer mode is off in normal usage; the first explicit invocation arms it. */
export function developerEnabled(): boolean {
  try { return storage()?.getItem(ENABLED_KEY) === "1"; } catch { return false; }
}

export function enableDeveloper(): void {
  try { storage()?.setItem(ENABLED_KEY, "1"); } catch { /* storage can be unavailable */ }
}

export function disableDeveloper(): void {
  try { storage()?.removeItem(ENABLED_KEY); } catch { /* storage can be unavailable */ }
}

/**
 * Visibility is separate from availability: hiding Developer Mode removes its
 * Settings entry and About instructions but leaves the panel, its diagnostics
 * and its saved data untouched. The shortcut still opens it.
 */
export function developerHidden(): boolean {
  try { return storage()?.getItem(HIDDEN_KEY) === "1"; } catch { return false; }
}

export function setDeveloperHidden(hidden: boolean): void {
  try {
    if (hidden) storage()?.setItem(HIDDEN_KEY, "1");
    else storage()?.removeItem(HIDDEN_KEY);
  } catch { /* storage can be unavailable */ }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(DEVELOPER_VISIBILITY_EVENT, { detail: { hidden } }));
  }
}

/** Reveals a hidden Developer entry. Returns true only when it was hidden, so
 *  the caller can confirm the change instead of announcing a no-op. */
export function revealDeveloper(): boolean {
  if (!developerHidden()) return false;
  setDeveloperHidden(false);
  return true;
}
