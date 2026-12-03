import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDesktopPlatform } from "../src/platform.ts";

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
