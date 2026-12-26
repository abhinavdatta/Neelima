// Developer access contract: one hidden shortcut, one developer entry point for
// the animation laboratory, and no second unlock gesture competing with it.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const read = (path) => readFileSync(join(here, "../src", path), "utf8");

const labUnlock = read("motion/labUnlock.ts");
const settings = read("components/SettingsModal.tsx");
const host = read("components/MotionLabHost.tsx");
const developer = read("developer/DeveloperMode.tsx");
const open = read("developer/open.ts");
const app = read("App.tsx");

test("the retired Settings click sequence is gone", () => {
  assert.doesNotMatch(labUnlock, /noteMotionLabSecret|resetMotionLabSecret|MOTION_LAB_STEP_MS/);
  assert.doesNotMatch(settings, /noteMotionLabSecret|resetMotionLabSecret|MOTION_LAB_STEP_MS/);
  assert.doesNotMatch(settings, /motion-lab|MOTION_LAB_UNLOCK_EVENT/);
  // The eyebrow and local-storage note are now plain text, not unlock steps.
  assert.match(settings, /settings-kicker">\{t\("settings\.kicker"\)\}</);
  assert.match(settings, /settings-local-note"><span/);
});

test("the animation laboratory is reachable only from Developer Mode", () => {
  assert.match(labUnlock, /export function openMotionLab/);
  assert.equal((labUnlock.match(/export /g) ?? []).length, 2, "only the event name and the opener are exported");
  assert.match(settings, /import \{ openMotionLab \} from "\.\.\/motion\/labUnlock"/);
  assert.match(settings, /onClick=\{\(\) => openMotionLab\(\)\}/);

  assert.match(host, /addEventListener\(MOTION_LAB_UNLOCK_EVENT/);
  assert.match(host, /if \(!open\) return null;/);
  assert.match(host, /lazy\(\(\) => import\("\.\/MotionLab"\)/);
  assert.match(app, /<MotionLabHost \/>/);
});

test("Developer Mode requires Ctrl + Shift + Alt + D and ignores held keys", () => {
  assert.match(developer, /event\.repeat\) return;/);
  assert.match(developer, /event\.ctrlKey \|\| !event\.shiftKey \|\| !event\.altKey/);
  assert.match(developer, /Ctrl\+Shift\+Alt\+D/);
  assert.match(settings, /about\.shortcuts\.keyCombo|developer\.hiddenToast/);
});

test("the shortcut is layout-independent and reveals a hidden entry", () => {
  // The physical key is matched too, so a non-US layout or Shift's uppercase
  // character cannot make the shortcut silently do nothing.
  assert.match(developer, /event\.code === "KeyD"/);
  assert.match(developer, /revealDeveloper\(\)/);
  assert.match(developer, /Developer Mode is visible again/);
  // A background window never receives the keydown. The old document.hasFocus()
  // gate blocked the shortcut when the native window was focused but the DOM
  // focus sat on its frame.
  assert.doesNotMatch(developer, /document\.hasFocus\(\)\) return;/);
});

test("hiding Developer Mode removes its entry points without deleting it", () => {
  // Visibility is its own persisted state, separate from availability.
  assert.match(open, /HIDDEN_KEY/);
  assert.match(open, /export function developerHidden/);
  assert.match(open, /export function setDeveloperHidden/);
  assert.match(open, /export function revealDeveloper/);
  assert.match(open, /DEVELOPER_VISIBILITY_EVENT/);

  assert.match(settings, /\{t\("developer\.hide"\)\}/);
  assert.match(settings, /settingsTabs = allSettingsTabs\.filter/);
  assert.match(settings, /tab\.id === "developer" && devHidden/);
  assert.match(settings, /activeTab === "developer" && !devHidden/);
  assert.match(settings, /!devHidden \? <div class="about-shortcut">/);
  // The panel and its diagnostics are never gated on visibility.
  assert.match(app, /<DeveloperMode \/>/);
});

test("About states the shortcut at the bottom of the page", () => {
  assert.match(settings, /class="about-shortcut"/);
  // The keycaps are localized through the shortcut key names (the literal D
  // key stays as-is in every language).
  assert.match(settings, /<kbd>\{t\("about\.shortcuts\.keyCtrl"\)\}<\/kbd>/);
  assert.match(settings, /<kbd>\{t\("about\.shortcuts\.keyShift"\)\}<\/kbd>/);
  assert.match(settings, /<kbd>\{t\("about\.shortcuts\.keyAlt"\)\}<\/kbd>/);
  assert.match(settings, /<kbd>D<\/kbd>/);
  assert.match(settings, /about-shortcut[\s\S]*about-bottom/, "the hint sits above the About footer");
});
