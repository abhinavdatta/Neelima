// Data Controls → Logs: the diagnostic-log card inside Settings → Safety & Data.
//
// Mounted with the real DataControlsPane, the real ConfirmDialog and the real
// store; only the Tauri command layer is stubbed. Covers the three user-facing
// contract points of the log-retention feature:
//   1. the Logs section lists what exists (sizes, report count) and shows the
//      automatic-expiry radios backed by `settings.log_retention_days`;
//   2. picking an expiry window writes the whole settings object through
//      `settingsSet` and stores the new value;
//   3. "Delete all logs now…" confirms and calls `ui_data_logs_delete` with
//      `null` (delete every log asset), and a per-file delete passes the exact
//      allowlisted file name.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "logs", "data-logs-test");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;
const roots = [];

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__dataStub = g.__dataStub ?? { calls: [], responses: {} };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__dataStub.calls.push({ name, args });
    const respond = g.__dataStub.responses[name];
    if (respond) return Promise.resolve(respond(...args));
    return Promise.resolve(null);
  },
});
export const listen = () => Promise.resolve(() => {});
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { DataControlsPane } from "./src/components/DataControlsPane.tsx";
export { ConfirmDialog } from "./src/components/ui/ConfirmDialog.tsx";
export { getState, setState } from "./src/store.ts";
export { h, render } from "preact";
`;

async function loadBundle() {
  if (bundleMod) return bundleMod;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: { contents: entry, loader: "js", resolveDir: uiDir },
    absWorkingDir: uiDir,
    tsconfig: join(uiDir, "tsconfig.json"),
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    loader: { ".css": "empty" },
    plugins: [tauriStub],
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundleMod = createRequire(import.meta.url)(outfile);
  return bundleMod;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const nextFrame = () =>
  new Promise((resolve) => {
    const raf = globalThis.window?.requestAnimationFrame;
    if (raf) raf(() => resolve());
    else setTimeout(resolve, 0);
  });

async function until(desc, cond, timeoutMs = 2500) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      await cond();
      return;
    } catch (error) {
      last = error;
    }
    await sleep(20);
  }
  throw new Error(`condition not met within ${timeoutMs}ms: ${desc}${last ? ` — ${String(last)}` : ""}`);
}

const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => [...globalThis.document.querySelectorAll(selector)];
const buttonByText = (root, label) =>
  [...root.querySelectorAll("button")].find((el) => (el.textContent || "").trim() === label);
// A real bubbling MouseEvent, not HTMLElement.click(): Preact's delegated
// listener sees the dispatched event but ignores jsdom's synthetic click.
const click = (element) => {
  assert.ok(element, "target element exists");
  element.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
};
// Radios are toggled with a real bubbling "change" event: a dispatched click
// does not run jsdom's activation behaviour, and the handler never reads
// `checked` anyway — the point is that picking a window calls settingsSet.
const chooseRadio = (element) => {
  assert.ok(element, "radio exists");
  element.checked = true;
  element.dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
};

const logsInfoResponse = () => ({
  retention_days: 14,
  log_dir: "C:/AppData/Neelima",
  active_log: { name: "neelima.log", bytes: 4096, modified_ms: Date.now() },
  rotated_log: { name: "neelima.log.1", bytes: 1024, modified_ms: Date.now() - 86400000 },
  reports: [
    { name: "neelima-error-report-111.json", bytes: 2048, modified_ms: Date.now() - 7200000 },
    { name: "neelima-error-report-222.json", bytes: 512, modified_ms: Date.now() - 172800000 },
  ],
  report_count: 2,
  total_bytes: 4096 + 1024 + 2048 + 512,
});

const baseSettings = () => ({
  theme: "dark",
  custom_theme: "",
  permission_mode: "ask_writes",
  max_iterations: 25,
  result_cap_bytes: 30720,
  command_timeout_secs: 120,
  shell: null,
  hotkey: "CmdOrCtrl+Alt+Shift+X",
  workspaces: [{ id: "w1", name: "ws", path: "C:/ws" }],
  active_workspace_id: "w1",
  providers: { web: [], ollama: null, lmstudio: null, api: [], api_default: null },
  context: { enabled: false, confirmed: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 },
  command_allow: [],
  command_deny: [],
  update_check_opt_in: false,
  log_retention_days: 14,
});

const stubResponses = () => {
  globalThis.__dataStub.responses = {
    dataOverview: () => ({ tasks: 0, conversations: 0, messages: 0, imported_tasks: 0, archives: 0, exports_dir: "C:/exports" }),
    dataLogsInfo: () => logsInfoResponse(),
    settingsSet: (next) => next,
    dataLogsDelete: (file) => ({
      cleared_active_log: file === null,
      removed_files: file === null ? ["neelima.log.1", "neelima-error-report-111.json", "neelima-error-report-222.json"] : [file],
      errors: [],
      bytes_freed: 512,
      history_recorded: true,
    }),
  };
};

async function openLogsSection(bundle) {
  bundle.setState({ settings: baseSettings(), tasks: [] });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.DataControlsPane, {}), root);
  await nextFrame();
  await sleep(30);
  await until("logs nav tab", () =>
    assert.ok(qa(".dc-nav button span").find((el) => el.textContent === "Logs"), "Logs tab exists"));
  click(qa(".dc-nav button").find((el) => (el.textContent || "").includes("Logs")));
  await until("logs card", () => assert.ok(q(".dc-card-title h5")?.textContent === "Diagnostic logs", "logs card open"));
  await until("log summary loaded", () =>
    assert.ok([...qa(".dc-card .dc-badge")].some((el) => el.textContent.includes("2 error report(s)")), "log inventory loaded"));
  return root;
}

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const previous = {};
  for (const name of ["document", "window", "localStorage", "CustomEvent", "Event", "MouseEvent", "Node", "Element", "HTMLElement", "HTMLInputElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    try {
      previous[name] = globalThis[name];
      globalThis[name] = dom.window[name];
    } catch {
      previous[name] = undefined;
    }
  }
  globalThis.window = dom.window;
  // The per-row delete uses the bare `confirm(...)` global; stub it so the
  // destructive path can run headlessly.
  previous.confirm = globalThis.confirm;
  globalThis.confirm = () => true;
  try {
    await run(dom);
  } finally {
    for (const root of roots.splice(0)) {
      try { bundleMod?.render(null, root); } catch { /* already detached */ }
      root.remove();
    }
    await sleep(30);
    globalThis.document.body.innerHTML = "";
    if (previousNavigator) Object.defineProperty(globalThis, "navigator", previousNavigator);
    else delete globalThis.navigator;
    for (const name of Object.keys(previous)) {
      if (previous[name] === undefined) delete globalThis[name];
      else globalThis[name] = previous[name];
    }
  }
};

const resetStub = () => {
  globalThis.__dataStub = globalThis.__dataStub ?? { calls: [], responses: {} };
  globalThis.__dataStub.calls.length = 0;
  stubResponses();
};

const callsOf = (name) => globalThis.__dataStub.calls.filter((call) => call.name === name);

test("Logs card lists the diagnostic files and the automatic-expiry radios", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openLogsSection(bundle);

    const badges = qa(".dc-card .dc-badge").map((el) => el.textContent);
    assert.ok(badges.some((text) => text.includes("of diagnostic files")), "total size badge present");
    assert.ok(badges.some((text) => text.includes("application log:")), "active log badge present");
    assert.ok(badges.some((text) => text.includes("archived log:")), "rotated log badge present");

    const radios = qa('input[type="radio"][name="log-retention"]');
    assert.equal(radios.length, 5, "one radio per retention option");
    const checked = radios.find((radio) => radio.checked);
    assert.ok(checked, "the saved window is preselected");
    assert.ok([...qa(".dc-scope label")].find((label) => label.textContent.includes("14 days")), "14 days option labelled");

    assert.ok(buttonByText(globalThis.document, "Delete all logs now…"), "delete-all button present");
    // The rotated archive and both reports appear in the file table.
    const rows = qa(".dc-card table tbody tr").map((row) => row.textContent);
    assert.ok(rows.some((text) => text.includes("neelima.log.1")), "archived log listed");
    assert.ok(rows.some((text) => text.includes("neelima-error-report-111.json")), "report listed");
    assert.ok(rows.some((text) => text.includes("neelima-error-report-222.json")), "second report listed");
  });
});

test("Picking an expiry window saves it through settingsSet", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openLogsSection(bundle);

    const radios = qa('input[type="radio"][name="log-retention"]');
    chooseRadio(radios[0]); // 7 days
    await until("settingsSet called", () =>
      assert.equal(callsOf("settingsSet").length, 1, "settingsSet called once"));
    const saved = callsOf("settingsSet")[0].args[0];
    assert.equal(saved.log_retention_days, 7, "the chosen window is persisted");
    assert.equal(saved.theme, "dark", "the rest of the settings object is sent untouched");

    // The store now carries the saved value, so the radio stays selected.
    assert.equal(bundle.getState().settings.log_retention_days, 7);
    await until("preselection follows", () => {
      const nowChecked = qa('input[type="radio"][name="log-retention"]').find((radio) => radio.checked);
      assert.ok(nowChecked && nowChecked.parentElement.textContent.includes("7 days"));
    });
  });
});

test("Delete all logs confirms and deletes every log asset at once", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openLogsSection(bundle);

    click(buttonByText(globalThis.document, "Delete all logs now…"));
    await until("confirm dialog", () =>
      assert.ok(qa("button").find((el) => (el.textContent || "").trim() === "Delete all logs"), "confirm button shown"));

    click(qa("button").find((el) => (el.textContent || "").trim() === "Delete all logs"));
    await until("delete command ran", () => assert.equal(callsOf("dataLogsDelete").length, 1, "delete called"));
    const [fileArg] = callsOf("dataLogsDelete")[0].args;
    assert.equal(fileArg, null, "bulk deletion passes null (every log asset)");

    // The card reloads its inventory after the deletion.
    await until("inventory refreshed", () => assert.ok(callsOf("dataLogsInfo").length >= 2, "info reloaded"));
  });
});

test("Per-file delete passes the exact allowlisted file name", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openLogsSection(bundle);

    const row = qa(".dc-card table tbody tr").find((tr) => tr.textContent.includes("neelima-error-report-111.json"));
    click([...row.querySelectorAll("button")].find((el) => (el.textContent || "").trim() === "Delete"));
    await until("single delete ran", () => assert.equal(callsOf("dataLogsDelete").length, 1, "delete called"));
    const [fileArg] = callsOf("dataLogsDelete")[0].args;
    assert.equal(fileArg, "neelima-error-report-111.json", "the exact report name is passed");
  });
});

// ---------------------------------------------------------------------------
// BUG-0041: the deletion-history table crashed on every render with
// "TypeError: Cannot read properties of undefined (reading 'length')" — the
// Rust DeletionRecord omitted `errors` when empty (skip_serializing_if), and
// the row read `record.errors.length`. The repeated window.error entries
// flooded the log ("random junk") and the Deletion history button appeared
// dead (stuck on "Loading…"). The frontend now guards both fields and the
// backend always serializes them.
// ---------------------------------------------------------------------------
const openDeletionHistorySection = async (bundle) => {
  bundle.setState({ settings: baseSettings(), tasks: [] });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.DataControlsPane, {}), root);
  await nextFrame();
  await sleep(30);
  await until("deletion history nav tab", () =>
    assert.ok(qa(".dc-nav button span").find((el) => el.textContent === "Deletion history"), "tab exists"));
  click(qa(".dc-nav button").find((el) => (el.textContent || "").includes("Deletion history")));
  await until("history card", () => assert.ok(q(".dc-card-title h5")?.textContent === "Deletion history", "history card open"));
  return root;
};

test("Deletion history renders records whose errors/targets are missing (BUG-0041)", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    // The v2.8.2 wire format: a SUCCESSFUL record serialized without the
    // `errors` key (and, for robustness, this stub also drops `targets`).
    globalThis.__dataStub.responses.dataDeletionHistory = () => ([
      { ts_ms: Date.now() - 1000, scope: "conversations", removed: 2, failed: 0 },
      { ts_ms: Date.now() - 2000, scope: "logs", removed: 0, failed: 0, targets: ["neelima.log.1"] },
      { ts_ms: Date.now() - 3000, scope: "cloud", provider: "dropbox", removed: 0, failed: 1, targets: ["a", "b"], errors: ["boom"] },
    ]);
    await openDeletionHistorySection(bundle);

    await until("history rows render", () => {
      const rows = qa(".dc-card table tbody tr");
      assert.equal(rows.length, 3, "all records render — no render crash");
    });
    const rows = qa(".dc-card table tbody tr").map((row) => row.textContent);
    assert.ok(rows[0].includes("0 target(s)"), "missing targets/errors fall back to empty lists");
    assert.ok(rows[0].includes("conversations"), "scope badge renders");
    assert.ok(rows[1].includes("1 target(s)"), "present targets render when no errors exist");
    assert.ok(rows[2].includes("boom"), "recorded errors are shown");
    assert.ok(rows[2].includes("dropbox"), "provider badge renders");
  });
});

// ---------------------------------------------------------------------------
// BUG-0042: on the Export card the conversation checkboxes were disabled
// whenever nothing was selected, and unchecking "Everything" did nothing —
// so individual chats could never be selected. "Everything" is now an
// explicit flag: while it is on, rows are disabled; unchecking it enables
// them; the export button reflects the selection.
// ---------------------------------------------------------------------------
const exportTasks = () => ([
  { id: "t1", conversation_id: "c1", title: "First chat", started_ms: 1000, provider: "api", import: false },
  { id: "t2", conversation_id: "c2", title: "Second chat", started_ms: 2000, provider: "api", import: false },
]);

test("Export rows are selectable: unchecking Everything enables the checkboxes (BUG-0042)", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    bundle.setState({ settings: baseSettings(), tasks: exportTasks() });
    const root = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(root);
    roots.push(root);
    bundle.render(bundle.h(bundle.DataControlsPane, {}), root);
    await nextFrame();
    await sleep(30);
    click(qa(".dc-nav button").find((el) => (el.textContent || "").includes("Export")));
    await until("export card", () => assert.ok(q(".dc-card-title h5")?.textContent === "Export conversations", "export card open"));

    const rowBoxes = () => qa('.dc-card table tbody input[type="checkbox"]');
    await until("rows render", () => assert.equal(rowBoxes().length, 2, "two conversation rows"));
    assert.equal(rowBoxes()[0].disabled, true, "rows disabled while Everything is on");

    const everything = () => qa(".dc-row .dc-check input[type=\"checkbox\"]")[0];
    assert.equal(everything().checked, true, "Everything starts checked");

    everything().checked = false;
    everything().dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
    await until("rows enabled", () => {
      assert.equal(rowBoxes()[0].disabled, false, "unchecking Everything enables the rows");
      assert.equal(rowBoxes()[1].disabled, false, "both rows enabled");
    });

    rowBoxes()[0].checked = true;
    rowBoxes()[0].dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
    await until("selection reflected on the button", () =>
      assert.ok(buttonByText(globalThis.document, "Export 1 selected…"), "button counts the selection"));

    everything().checked = true;
    everything().dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
    await until("back to everything", () => {
      assert.ok(buttonByText(globalThis.document, "Export archive…"), "button returns to Everything");
      assert.equal(rowBoxes()[0].disabled, true, "rows disabled again");
    });
  });
});
