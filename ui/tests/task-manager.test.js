import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "../src/taskManager.ts"), "utf8");
const { code } = await esbuild.transform(source, { loader: "ts", format: "cjs" });
const module = { exports: {} };
new Function("module", "exports", code)(module, module.exports);
const { formatTaskManagerBytes, formatTaskManagerCpu, formatTaskManagerRate, taskManagerChartPath, sortTaskManagerProcesses } = module.exports;

const processes = [
  { id: "a", name: "Neelima", status: "Running", cpu_percent: 12, working_set_bytes: 50 },
  { id: "b", name: "PowerShell", status: "Running", cpu_percent: null, working_set_bytes: null },
  { id: "c", name: "cmd", status: "Unavailable", cpu_percent: 3, working_set_bytes: 100 },
];

test("Task Manager formats CPU and memory without inventing unavailable readings", () => {
  assert.equal(formatTaskManagerBytes(0), "0 B");
  assert.equal(formatTaskManagerBytes(1536), "1.5 KB");
  assert.equal(formatTaskManagerBytes(2 * 1024 * 1024), "2.0 MB");
  assert.equal(formatTaskManagerBytes(3 * 1024 * 1024 * 1024), "3.00 GB");
  assert.equal(formatTaskManagerBytes(null), "Not available");
  assert.equal(formatTaskManagerCpu(10.26), "10.3%");
  assert.equal(formatTaskManagerCpu(null), "Not available");
});

test("process table sorts by CPU, memory, name and status without mutating the snapshot", () => {
  const before = processes.map((row) => row.id);
  assert.deepEqual(sortTaskManagerProcesses(processes, "cpu").map((row) => row.id), ["a", "c", "b"]);
  assert.deepEqual(sortTaskManagerProcesses(processes, "memory").map((row) => row.id), ["c", "a", "b"]);
  assert.deepEqual(sortTaskManagerProcesses(processes, "name", "asc").map((row) => row.name), ["Neelima", "PowerShell", "cmd"].sort((a, b) => a.localeCompare(b)));
  assert.deepEqual(sortTaskManagerProcesses(processes, "status", "asc").map((row) => row.status), ["Running", "Running", "Unavailable"]);
  assert.deepEqual(processes.map((row) => row.id), before);
});

test("resource graphs leave gaps for unavailable values and format disk throughput", () => {
  assert.equal(formatTaskManagerRate(1024), "1.0 KB/s");
  assert.equal(formatTaskManagerRate(null), "Not available");
  assert.equal(taskManagerChartPath([0, 50, 100], 100, 40, 100), "M 0.0,40.0 L 50.0,20.0 L 100.0,0.0");
  assert.equal(taskManagerChartPath([null, 50, null, 100], 100, 40, 100), "M 33.3,20.0 M 100.0,0.0");
  assert.equal(taskManagerChartPath([null, null]), "");
});

test("the global Task Manager entry uses its own route while Tasks stays execution history", () => {
  const menu = readFileSync(join(here, "../src/components/GlobalContextMenu.tsx"), "utf8");
  const app = readFileSync(join(here, "../src/App.tsx"), "utf8");
  const store = readFileSync(join(here, "../src/store.ts"), "utf8");
  assert.match(menu, /label: "Resource Monitor"[\s\S]*?view: "task-manager"/);
  assert.match(menu, /isDesktopPlatform\(\)/);
  assert.match(app, /s\.view === "task-manager" && isDesktopPlatform\(\) \? <TaskManagerPane \/>/);
  assert.match(app, /s\.view === "tasks" \? <TasksPane \/>/);
  assert.match(store, /"task-manager"/);
  const sidebar = readFileSync(join(here, "../src/components/Sidebar.tsx"), "utf8");
  assert.doesNotMatch(sidebar, /aria-label="Task Manager"/);
});

test("the Resource Monitor renders the remake section tabs with shared telemetry", () => {
  const component = readFileSync(join(here, "../src/components/TaskManagerPane.tsx"), "utf8");
  assert.match(component, /"overview" \| "hardware" \| "storage" \| "processes" \| "system" \| "pages" \| "console"/);
  assert.match(component, /Physical memory/);
  assert.match(component, /Storage volumes/);
  assert.match(component, /Network interfaces/);
  assert.match(component, /Search system processes/);
  assert.match(component, /Sort system processes/);
  assert.match(component, /process\.executable_path/);
});

test("inactive Resource Monitor tab panels stay hidden", () => {
  const css = readFileSync(join(here, "../src/workspace.css"), "utf8");
  assert.match(css, /#app \.task-manager-panel\[hidden\] \{ display: none !important; \}/);
});

test("the remake adds sampler controls, a status strip and the Console tab", () => {
  const component = readFileSync(join(here, "../src/components/TaskManagerPane.tsx"), "utf8");
  assert.match(component, /Pause sampling/);
  assert.match(component, /aria-label="Sampling interval"/);
  assert.match(component, /INTERVALS = \[1000, 2000, 5000\]/);
  assert.match(component, /aria-label="Sampler status"/);
  assert.match(component, /<ConsoleLogsPane \/>/);
  assert.match(component, /id="task-panel-console"/);
  // The sampling effect honours pause and the interval choice.
  assert.match(component, /if \(paused\) return;/);
  assert.match(component, /window\.setInterval\(\(\) => void load\(\), intervalMs\)/);
});

test("only a managed terminal-session identifier reaches the existing kill command", () => {
  const component = readFileSync(join(here, "../src/components/TaskManagerPane.tsx"), "utf8");
  assert.match(component, /pendingKill\?\.can_terminate/);
  assert.match(component, /pendingKill\.terminal_session_id/);
  assert.match(component, /cmd\.termKill\(sessionId\)/);
  assert.match(component, /<ConfirmDialog[\s\S]*?Stop session/);
  assert.doesNotMatch(component, /cmd\.taskManagerKill|killProcess\(.*pid/);
});
