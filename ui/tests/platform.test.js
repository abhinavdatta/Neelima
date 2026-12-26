import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDesktopPlatform, isMobilePlatform, platformOs, showsWindowChrome, usesAutoHideNavigation } from "../src/platform.ts";

test("resource monitoring is available on supported desktop platforms", () => {
  for (const nav of [
    { userAgent: "Windows NT 10.0 Win64", platform: "Win32", maxTouchPoints: 0 },
    { userAgent: "X11; Linux x86_64", platform: "Linux x86_64", maxTouchPoints: 0 },
    { userAgent: "Macintosh; Intel Mac OS X", platform: "MacIntel", maxTouchPoints: 0 },
  ]) assert.equal(isDesktopPlatform(nav), true);
});

test("resource monitoring is excluded on Android, iOS, and touch iPadOS", () => {
  for (const nav of [
    { userAgent: "Android 14; Pixel", platform: "Linux armv8l", maxTouchPoints: 5 },
    { userAgent: "iPhone; CPU iPhone OS 18_0", platform: "iPhone", maxTouchPoints: 5 },
    { userAgent: "iPad; CPU OS 18_0", platform: "iPad", maxTouchPoints: 5 },
    { userAgent: "Macintosh; Intel Mac OS X", platform: "MacIntel", maxTouchPoints: 5 },
  ]) assert.equal(isDesktopPlatform(nav), false);
});

test("native window chrome belongs to desktop operating systems only", () => {
  const desktop = { userAgent: "Windows NT 10.0 Win64", platform: "Win32", maxTouchPoints: 0 };
  assert.equal(showsWindowChrome(desktop), true);
  assert.equal(showsWindowChrome({ userAgent: "X11; Linux x86_64", platform: "Linux x86_64", maxTouchPoints: 0 }), true);
  assert.equal(showsWindowChrome({ userAgent: "Android 14; Pixel", platform: "Linux armv8l", maxTouchPoints: 5 }), false);
  assert.equal(showsWindowChrome({ userAgent: "iPhone; CPU iPhone OS 18_0", platform: "iPhone", maxTouchPoints: 5 }), false);
  assert.equal(showsWindowChrome({ userAgent: "iPad; CPU OS 18_0", platform: "iPad", maxTouchPoints: 5 }), false);
});

test("the runtime operating system is identified without a breakpoint", () => {
  const cases = [
    [{ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", platform: "Win32", maxTouchPoints: 0 }, "windows"],
    [{ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", platform: "MacIntel", maxTouchPoints: 0 }, "macos"],
    [{ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", platform: "Linux x86_64", maxTouchPoints: 0 }, "linux"],
    [{ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)", platform: "Linux armv8l", maxTouchPoints: 5 }, "android"],
    [{ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", platform: "iPhone", maxTouchPoints: 5 }, "ios"],
    [{ userAgent: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)", platform: "iPad", maxTouchPoints: 5 }, "ios"],
    // iPadOS reports MacIntel; touch points are the only honest signal.
    [{ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 }, "ios"],
    [{ userAgent: "unknown", platform: "", maxTouchPoints: 0 }, "other"],
  ];
  for (const [nav, expected] of cases) assert.equal(platformOs(nav), expected, nav.userAgent);
});

test("mobile Study is selected only on Android and iOS", () => {
  assert.equal(isMobilePlatform({ userAgent: "Linux; Android 14; Pixel 8", platform: "Linux armv8l", maxTouchPoints: 5 }), true);
  assert.equal(isMobilePlatform({ userAgent: "iPhone; CPU iPhone OS 18_0", platform: "iPhone", maxTouchPoints: 5 }), true);
  assert.equal(isMobilePlatform({ userAgent: "iPad; CPU OS 18_0", platform: "iPad", maxTouchPoints: 5 }), true);
  assert.equal(isMobilePlatform({ userAgent: "Macintosh; Intel Mac OS X", platform: "MacIntel", maxTouchPoints: 5 }), true);
  assert.equal(isMobilePlatform({ userAgent: "Windows NT 10.0 Win64", platform: "Win32", maxTouchPoints: 0 }), false);
  assert.equal(isMobilePlatform({ userAgent: "X11; Linux x86_64", platform: "Linux x86_64", maxTouchPoints: 0 }), false);
});

test("only Windows desktop asks for auto-hiding navigation", () => {
  assert.equal(usesAutoHideNavigation({ userAgent: "Windows NT 10.0 Win64", platform: "Win32", maxTouchPoints: 0 }), true);
  assert.equal(usesAutoHideNavigation({ userAgent: "Macintosh; Intel Mac OS X", platform: "MacIntel", maxTouchPoints: 0 }), false);
  assert.equal(usesAutoHideNavigation({ userAgent: "X11; Linux x86_64", platform: "Linux x86_64", maxTouchPoints: 0 }), false);
  assert.equal(usesAutoHideNavigation({ userAgent: "Android 14; Pixel", platform: "Linux armv8l", maxTouchPoints: 5 }), false);
  assert.equal(usesAutoHideNavigation({ userAgent: "iPad; CPU OS 18_0", platform: "iPad", maxTouchPoints: 5 }), false);
  // A desktop-sized Android tablet is still Android: resolution proves nothing.
  assert.equal(usesAutoHideNavigation({ userAgent: "Android 14; SM-X910", platform: "Linux armv8l", maxTouchPoints: 10 }), false);
});

test("window buttons are gated by the operating system, never by viewport width", () => {
  const titlebar = readFileSync(new URL("../src/components/TitleBar.tsx", import.meta.url), "utf8");
  const mode = readFileSync(new URL("../src/components/ModeWindowControls.tsx", import.meta.url), "utf8");
  assert.match(titlebar, /showsWindowChrome\(\)/);
  assert.match(titlebar, /\{windowChrome \? <>[\s\S]*window-close/);
  assert.match(mode, /if \(!showsWindowChrome\(\)\) return null;/);
  for (const source of [titlebar, mode]) {
    assert.doesNotMatch(source, /innerWidth|matchMedia|max-width/, "resolution must not decide window chrome");
  }
  // One header only: the app draws the titlebar, so the OS must never draw a
  // second caption bar above it. `decorations(true)` anywhere in the window
  // setup would put a native bar over the app chrome.
  const lib = readFileSync(new URL("../../src-tauri/src/lib.rs", import.meta.url), "utf8");
  assert.doesNotMatch(lib, /\.decorations\(true\)/, "no native titlebar above the app titlebar");
  assert.match(lib, /\.decorations\(false\)/, "the windows stay frameless and app-drawn");
});

test("Tauri monitoring state, module, and command are registered only outside mobile builds", () => {
  const lib = readFileSync(new URL("../../src-tauri/src/lib.rs", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../../src-tauri/src/ui.rs", import.meta.url), "utf8");
  assert.match(lib, /#\[cfg\(not\(mobile\)\)\]\s*pub mod task_manager;/);
  assert.match(lib, /#\[cfg\(not\(mobile\)\)\]\s*ui::ui_task_manager_snapshot,/);
  assert.match(lib, /#\[cfg\(not\(mobile\)\)\]\s*app\.manage\(task_manager::TaskManagerState::default\(\)\);/);
  assert.match(ui, /#\[cfg\(not\(mobile\)\)\]\s*#\[tauri::command\]\s*pub fn ui_task_manager_snapshot/);
});

test("settings subsections and appearance use the shared segmented tab treatment", () => {
  const styles = readFileSync(new URL("../src/themeStyles.css", import.meta.url), "utf8");
  assert.match(styles, /#app \.settings-subtabs\s*\{[\s\S]*?display: inline-flex/);
  assert.match(styles, /#app \.settings-subtabs button\.active\s*\{[\s\S]*?box-shadow/);
  assert.match(styles, /#app \.settings-subtabs button\.active::after\s*\{\s*content: none/);
  assert.match(styles, /\.appearance-subtabs \{[\s\S]*?border-radius/);
});

test("marketplace tab panels stay hidden when the hidden attribute is set", () => {
  const verde = readFileSync(new URL("../src/verde.css", import.meta.url), "utf8");
  assert.match(
    verde,
    /#app \.marketplace-pane \[role="tabpanel"\]\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/,
    "the hidden tab panel must override the .page-stack display rule",
  );
});
