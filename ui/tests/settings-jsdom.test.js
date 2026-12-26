// Phase 3Q-3c — Settings and dialogs.
//
// Mounted with the real SettingsModal, the real ConfirmDialog and the real
// store; only the Tauri command layer is stubbed. The layout assertions are
// structural on purpose: jsdom has no layout engine, so the guard is the row
// contract that produced the audited mis-grid (a <select> or <button> placed
// directly in the 180 px label column), not a pixel position.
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
const outdir = join(repoDir, ".tmp", "3q3c", "settings-test");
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
g.__settingsStub = g.__settingsStub ?? { calls: [], settingsSet: async (s) => s };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__settingsStub.calls.push({ name, args });
    if (name === "settingsSet") return g.__settingsStub.settingsSet(args[0]);
    if (name === "skillsList") return Promise.resolve(g.__settingsStub.skills ?? []);
    return Promise.resolve(name === "providersList" ? [] : null);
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
export { SettingsModal } from "./src/components/SettingsModal.tsx";
export { ConfirmDialog } from "./src/components/ui/ConfirmDialog.tsx";
export { getState, setState } from "./src/store.ts";
export { developerHidden, setDeveloperHidden } from "./src/developer/open.ts";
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

// Preact flushes passive effects (including the store subscription) in the next
// animation frame. Awaiting one rAF is deterministic; a fixed sleep is not.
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
const tab = (label) => qa(".settings-nav button").find((el) => (el.textContent || "").trim().startsWith(label));
const key = (target, name, extra = {}) =>
  target.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...extra }));
// A real bubbling MouseEvent, not HTMLElement.click(): Preact's delegated
// listener sees the dispatched event but ignores jsdom's synthetic click.
const click = (element) => {
  assert.ok(element, "target element exists");
  element.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
};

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
  providers: {
    web: [{ id: "web-1", adapter_id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" }],
    ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
    lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
  },
  context: { enabled: false, confirmed: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 },
  command_allow: [],
  command_deny: [],
  update_check_opt_in: false,
});

const adapter = {
  id: "chatgpt",
  name: "ChatGPT",
  url: "https://chatgpt.com/",
  built_in: true,
  allowed_domain: "chatgpt.com",
  selectors: { input: "textarea", send_button: "button", messages: "article" },
  input: { kind: "textarea" },
  quiet_ms: 800,
  response_timeout_ms: 120000,
};

async function openSettings(bundle) {
  bundle.setState({ settings: baseSettings(), adapters: [adapter], settingsOpen: true });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.SettingsModal, {}), root);
  // One macrotask lets the store subscription (a passive effect) attach; without
  // it an Escape that flips store state would not re-render the dialog.
  await nextFrame();
  // Preact defers passive effects (the store subscription) by at most
  // RAF_TIMEOUT = 100 ms when rAF is unavailable; wait out one flush so a
  // store-driven close is observable instead of racing the subscription.
  await sleep(120);
  await until("settings dialog", () => assert.ok(q(".settings-modal"), "settings open"));
  return root;
}

const withDom = async (run) => {
  // A real origin is required for localStorage: jsdom throws on about:blank.
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
  // The navigation auto-hide block is gated on the runtime OS, and the bundled
  // component reads the NODE global navigator (Node.js/24 on Linux here), not
  // jsdom's. Swap in a Windows identity so the gated Settings section renders
  // and its contract is exercised on every dev machine and in CI.
  const windowsNavigator = {
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    platform: "Win32",
    maxTouchPoints: 0,
  };
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: windowsNavigator, configurable: true, writable: true });
  const previous = {};
  for (const name of ["document", "window", "localStorage", "CustomEvent", "Event", "Node", "Element", "HTMLElement", "HTMLButtonElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    try {
      previous[name] = globalThis[name];
      globalThis[name] = dom.window[name];
    } catch {
      previous[name] = undefined;
    }
  }
  globalThis.window = dom.window;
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
  globalThis.__settingsStub = globalThis.__settingsStub ?? { calls: [] };
  globalThis.__settingsStub.calls.length = 0;
  globalThis.__settingsStub.settingsSet = async (s) => s;
};

test("A-6: Settings always reopens on Appearance, whichever tab was open", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    assert.equal(q(".settings-nav button.active").textContent.trim(), "Appearance");
    assert.equal(q(".settings-nav button.active").getAttribute("aria-selected"), "true");

    click(tab("Safety"));
    await until("safety tab", () => assert.equal(q(".settings-nav button.active").textContent.trim(), "Safety & Data"));
    assert.equal(q("#settings-panel").getAttribute("aria-labelledby"), "settings-tab-safety");

    bundle.setState({ settingsOpen: false });
    await until("closed", () => assert.equal(q(".settings-modal"), null));
    bundle.setState({ settingsOpen: true });
    await until("reopened", () => assert.equal(q(".settings-modal") && q(".settings-nav button.active").textContent.trim(), "Appearance"));
  });
});

test("F-3: every Settings row keeps one label cell and one control column", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    // Local models, Data Controls and Shortcuts are merged sections now; the
    // rail only keeps tabs that are still standalone.
    for (const [section, id] of [["Providers", "providers"], ["Context", "context"], ["Safety", "safety"]]) {
      click(tab(section));
      await until(`${section} panel`, () =>
        assert.equal(q("#settings-panel").getAttribute("aria-labelledby"), `settings-tab-${id}`));
      assert.ok(qa(".settings-panel .field-row").length > 0, `${section} has rows to check`);

      for (const row of qa(".settings-panel .field-row")) {
        // The audited bug: 3+ direct children auto-placed a control back into
        // the 180 px label column. A row therefore has a label cell and one
        // control cell — either a single control or a .field-controls wrapper.
        assert.ok(row.children.length <= 2, `${section}: a row has a label cell and one control cell`);
        const label = row.children[0];
        assert.ok(!["SELECT", "BUTTON", "INPUT", "TEXTAREA"].includes(label.tagName),
          `${section}: the first cell is a label, never a control`);
        const controls = row.querySelector(":scope > .field-controls");
        if (controls) {
          assert.ok(row.children[1] === controls, `${section}: the control column is the second cell`);
          for (const control of [...controls.children]) {
            assert.ok(control.closest(".field-controls") === controls, `${section}: controls stay inside the control column`);
          }
        } else if (row.children.length === 2) {
          assert.ok(["INPUT", "SELECT", "TEXTAREA"].includes(row.children[1].tagName),
            `${section}: a single control sits in the control column`);
        }
      }
    }

    // The Local models rows are the ones the audit caught. They live in
    // Providers → "Local models" since the sections were merged.
    click(tab("Providers"));
    await until("providers panel for local models", () =>
      assert.equal(q("#settings-panel").getAttribute("aria-labelledby"), "settings-tab-providers"));
    click(buttonByText(q(".settings-subtabs"), "Local models"));
    await until("local models sub-tab", () => assert.ok(
      [...qa(".settings-subtabs button")].some((el) => el.textContent.trim() === "Local models" && el.getAttribute("aria-selected") === "true")));
    await until("models section title", () => assert.ok(
      [...qa("#settings-panel .settings-section-title h4")].some((el) => el.textContent.includes("Local models"))));
    const testButtons = qa(".settings-panel .field-controls button").filter((el) => el.textContent.trim() === "Test");
    assert.equal(testButtons.length, 2, "both local-model Test buttons live in the control column");
    assert.ok(q('.settings-panel .field-controls select[aria-label="Ollama model"]'), "the model select is in the control column");
  });
});

// 2026-12-20 section merge: local models → Providers, data controls → Safety,
// keyboard shortcuts → About. The rail must not offer the retired tabs and
// every merged pane must still be reachable.
test("Merge-1: local models, data controls and shortcuts live in merged tabs", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    const railLabels = qa(".settings-nav button").map((el) => el.textContent.trim());
    assert.ok(!railLabels.includes("Local models"), "Local models is not a rail tab anymore");
    assert.ok(!railLabels.includes("Data Controls"), "Data Controls is not a rail tab anymore");
    assert.ok(!railLabels.includes("Shortcuts"), "Shortcuts is not a rail tab anymore");
    assert.ok(railLabels.includes("Safety & Data"), "the Safety tab is relabeled Safety & Data");

    // Local models = Providers sub-tab.
    click(tab("Providers"));
    await until("providers panel", () => assert.ok(q(".settings-subtabs")));
    assert.ok(qa(".settings-subtabs button").some((el) => el.textContent.trim() === "Local models"),
      "providers has a Local models sub-tab");

    // Data controls = Safety sub-tab (same subsection pattern as the others).
    click(tab("Safety"));
    await until("safety panel", () => assert.equal(q("#settings-panel").getAttribute("aria-labelledby"), "settings-tab-safety"));
    assert.ok(qa("#settings-panel .settings-subtabs button").some((el) => el.textContent.trim() === "Data controls"),
      "safety has a Data controls sub-tab");
    click(buttonByText(q("#settings-panel .settings-subtabs"), "Data controls"));
    await until("data controls pane", () => assert.ok(q("#settings-panel .data-controls")));
    assert.ok(qa("#settings-panel .dc-nav button").some((el) => el.textContent.includes("Cloud accounts")),
      "the Cloud accounts section is reachable from the Data controls sub-tab");

    // Keyboard shortcuts = About sub-tab.
    click(tab("About"));
    await until("about panel", () => assert.ok(q(".settings-subtabs")));
    assert.ok(qa(".settings-subtabs button").some((el) => el.textContent.trim() === "Keyboard shortcuts"),
      "about has a Keyboard shortcuts sub-tab");
    click(buttonByText(q(".settings-subtabs"), "Keyboard shortcuts"));
    await until("shortcuts rows", () => assert.ok(q("#settings-panel .shortcut-rows")));
    assert.match(q("#settings-panel").textContent, /Reset task/);
  });
});

test("F-4: destructive provider actions are grouped and separated from Sign in", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    click(tab("Providers"));
    await until("providers panel", () => assert.ok(q(".provider-field")));

    const group = q(".provider-field .danger-actions");
    assert.ok(group, "danger actions are grouped");
    const labels = [...group.querySelectorAll("button")].map((el) => el.textContent.trim());
    assert.deepEqual(labels, ["Remove", "Clear sign-in data"]);
    assert.ok([...group.querySelectorAll("button")].every((el) => el.classList.contains("danger")));
    const signIn = buttonByText(q(".provider-field"), "Sign in");
    assert.ok(signIn && !group.contains(signIn), "Sign in stays outside the destructive group");
  });
});

test("F-6: Cancel asks before discarding and keeps the draft when declined", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    click(q(".theme-option-light"));
    await until("dirty draft", () => assert.match(q(".settings-actions").textContent, /Unsaved changes/));

    click(buttonByText(q(".settings-actions"), "Cancel"));
    await until("discard confirm", () => assert.ok(q(".modal-backdrop .modal [id=confirm-title]")));
    assert.match(q("#confirm-title").textContent, /Discard/);

    // Declining the confirmation keeps the dialog and the unsaved draft.
    click(buttonByText(q(".confirm-actions"), "Cancel"));
    await until("confirm closed", () => assert.equal(q("#confirm-title"), null));
    assert.ok(q(".settings-modal"), "settings stay open");
    assert.match(q(".settings-actions").textContent, /Unsaved changes/);
    assert.ok(q(".theme-option-light").classList.contains("selected"), "the draft theme is untouched");

    // Accepting discards the draft and closes.
    click(buttonByText(q(".settings-actions"), "Cancel"));
    await until("second confirm", () => assert.ok(q("#confirm-title")));
    click(buttonByText(q(".confirm-actions"), "Confirm"));
    await until("settings closed", () => assert.equal(q(".settings-modal"), null));
    assert.equal(bundle.getState().settings.theme, "dark", "the stored settings were never mutated");
  });
});

test("Settings save persists the draft and reports the saved state", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    click(q(".theme-option-light"));
    await until("dirty", () => assert.match(q(".settings-actions").textContent, /Unsaved changes/));
    click(buttonByText(q(".settings-actions"), "Save settings"));

    await until("saved", () => assert.match(q(".settings-actions").textContent, /All changes saved/));
    const call = globalThis.__settingsStub.calls.filter((c) => c.name === "settingsSet").at(-1);
    assert.ok(call, "settingsSet was called");
    assert.equal(call.args[0].theme, "light");
    assert.equal(bundle.getState().settings.theme, "light", "the store carries the saved settings");
    assert.equal(q(".theme-option-light").classList.contains("selected"), true);
  });
});

test("Escape closes Settings and returns focus to whatever opened it", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    const trigger = globalThis.document.createElement("button");
    trigger.textContent = "Open Settings";
    globalThis.document.body.appendChild(trigger);
    trigger.focus();

    await openSettings(bundle);
    await until("focus enters the dialog", () =>
      assert.equal(globalThis.document.activeElement?.id, "settings-tab-appearance"));

    key(globalThis.window, "Escape");
    await until("closed by Escape", () => assert.equal(q(".settings-modal"), null));
    await until("focus restored", () => assert.equal(globalThis.document.activeElement, trigger));
  });
});

test("ConfirmDialog: focus starts on Cancel, Escape cancels, Tab stays inside", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    let cancelled = 0;
    let confirmed = 0;
    const host = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(host);
    const render = () =>
      bundle.render(
        bundle.h(bundle.ConfirmDialog, {
          open: true,
          title: "Remove ChatGPT?",
          message: "This removes the provider from the list.",
          danger: true,
          confirmLabel: "Remove",
          onConfirm: () => { confirmed += 1; return true; },
          onCancel: () => { cancelled += 1; },
        }),
        host,
      );
    render();
    await until("dialog", () => assert.ok(q("#confirm-title")));

    await until("focus enters on the safe action", () =>
      assert.equal(globalThis.document.activeElement?.textContent.trim(), "Cancel"));
    assert.equal(q(".confirm-actions .ghost.danger")?.textContent.trim(), "Remove", "the destructive confirm keeps the danger treatment");

    // Escape is handled by the dialog itself and cancels exactly once.
    key(q(".modal"), "Escape");
    await sleep(10);
    assert.equal(cancelled, 1);
    assert.equal(confirmed, 0);

    // Tab from the last control wraps to the first.
    await until("dialog still mounted", () => assert.ok(q(".modal")));
    const buttons = [...q(".modal").querySelectorAll("button")];
    buttons.at(-1).focus();
    key(q(".modal"), "Tab");
    assert.equal(globalThis.document.activeElement, buttons[0], "Tab wraps to the first control");
    key(q(".modal"), "Tab", { shiftKey: true });
    assert.equal(globalThis.document.activeElement, buttons.at(-1), "Shift+Tab wraps to the last control");
  });
});

test("a confirm dialog swallows Escape so an enclosing Settings dialog stays open", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    click(q(".theme-option-light"));
    await until("dirty", () => assert.match(q(".settings-actions").textContent, /Unsaved changes/));
    click(buttonByText(q(".settings-actions"), "Cancel"));
    await until("confirm open", () => assert.ok(q("#confirm-title")));

    key(q(".modal .confirm-actions"), "Escape");
    await sleep(20);
    assert.equal(q("#confirm-title"), null, "the confirmation closed");
    assert.ok(q(".settings-modal"), "Settings did not close behind it");
    assert.match(q(".settings-actions").textContent, /Unsaved changes/, "the draft survived");
  });
});

// 3Q-4A: a Settings control the user cannot name is a control a screen reader
// announces as "edit text, blank". Every field, select, textarea and button in
// the panel must resolve an accessible name from aria-label,
// aria-labelledby, a wrapping <label>, label[for], or its own text.
test("G-1: every Settings control has an accessible name", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    const accessibleName = (el) => {
      const aria = (el.getAttribute("aria-label") || "").trim();
      if (aria) return aria;
      const labelledby = el.getAttribute("aria-labelledby");
      if (labelledby) {
        return labelledby.split(/\s+/)
          .map((id) => globalThis.document.getElementById(id)?.textContent?.trim() ?? "")
          .join(" ")
          .trim();
      }
      const wrapping = el.closest("label");
      if (wrapping) return (wrapping.textContent || "").trim();
      const id = el.getAttribute("id");
      if (id) {
        const explicit = globalThis.document.querySelector(`label[for="${id}"]`);
        if (explicit) return (explicit.textContent || "").trim();
      }
      if (el.tagName === "BUTTON") return (el.textContent || "").trim();
      return "";
    };

    for (const [section, id] of [["Appearance", "appearance"], ["Providers", "providers"], ["Context", "context"], ["Safety", "safety"]]) {
      click(tab(section));
      await until(`${section} panel`, () =>
        assert.equal(q("#settings-panel").getAttribute("aria-labelledby"), `settings-tab-${id}`));
      const controls = qa(".settings-panel input, .settings-panel select, .settings-panel textarea, .settings-panel button");
      assert.ok(controls.length > 0, `${section} has controls to check`);
      const unnamed = controls
        .filter((el) => el.getAttribute("type") !== "hidden")
        .filter((el) => !accessibleName(el))
        .map((el) => `${el.tagName.toLowerCase()}[${el.getAttribute("class") || el.getAttribute("placeholder") || "?"}]`);
      assert.deepEqual(unnamed, [], `${section}: every control has an accessible name`);
    }

    // Local models moved into Providers → "Local models"; the naming contract
    // holds there too.
    click(tab("Providers"));
    await until("providers panel for naming", () =>
      assert.equal(q("#settings-panel").getAttribute("aria-labelledby"), "settings-tab-providers"));
    click(buttonByText(q(".settings-subtabs"), "Local models"));
    await until("local models naming sub-tab", () => assert.ok(
      [...qa(".settings-subtabs button")].some((el) => el.textContent.trim() === "Local models" && el.getAttribute("aria-selected") === "true")));
    {
      const controls = qa(".settings-panel input, .settings-panel select, .settings-panel textarea, .settings-panel button");
      const unnamed = controls
        .filter((el) => el.getAttribute("type") !== "hidden")
        .filter((el) => !accessibleName(el))
        .map((el) => `${el.tagName.toLowerCase()}[${el.getAttribute("class") || el.getAttribute("placeholder") || "?"}]`);
      assert.deepEqual(unnamed, [], "Local models: every control has an accessible name");
    }
  });
});

// 3Q-4A: the trap the accepted 3Q-3c review left open — Tab used to walk out of
// the dialog into the rail behind it while aria-modal="true" was still set.
test("G-2: Tab cycles inside the Settings dialog instead of leaving it", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    const dialog = q(".settings-modal");
    const SEL = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    // Re-query after every key: Preact may replace the nodes it renders, so a
    // node captured before the event is not always the node focus lands on.
    const ends = () => {
      const list = [...dialog.querySelectorAll(SEL)];
      return { first: list[0], last: list[list.length - 1], count: list.length };
    };
    assert.ok(ends().count > 3, "the dialog has a focus cycle");

    ends().last.focus();
    key(globalThis.document.activeElement, "Tab");
    assert.equal(globalThis.document.activeElement, ends().first, "forward Tab wraps to the first control");

    ends().first.focus();
    key(globalThis.document.activeElement, "Tab", { shiftKey: true });
    assert.equal(globalThis.document.activeElement, ends().last, "Shift+Tab wraps to the last control");

    // The trap is element-scoped: every Tab key the dialog receives is kept
    // inside it, which is what makes the keyboard cycle closed. Focus can still
    // be moved out programmatically or by clicking the backdrop (which closes
    // the dialog), and that is documented as the remaining limitation.
    assert.ok(ends().count > 3, "the focus cycle still exists after a wrap");
  });
});

test("3Q-4D: the Settings skill list reports locally edited files, like the marketplace", async () => {
  // The manifest already carries modified_files, and Marketplace renders it. The
  // Settings list — where "Check update" also lives — silently dropped it, so a
  // row looked untouched while an update would preserve an edited file.
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    globalThis.__settingsStub.skills = [
      { id: "edited", name: "Edited skill", description: "d", source_repo: "a/b", branch: "main", source_path: "", license: "MIT", enabled: true, location: "app", origin: "github", can_update: true, modified_files: ["SKILL.md", "notes.md"] },
      { id: "clean", name: "Clean skill", description: "d", source_repo: "a/b", branch: "main", source_path: "", license: "MIT", enabled: true, location: "app", origin: "github", can_update: true, modified_files: [] },
    ];
    await openSettings(bundle);
    click(tab("Skills"));
    await until("both skill rows", () => assert.equal(qa(".installed-skill").length, 2));

    const rows = qa(".installed-skill");
    const edited = rows.find((row) => (row.textContent || "").includes("Edited skill"));
    const clean = rows.find((row) => (row.textContent || "").includes("Clean skill"));
    assert.ok(edited && clean, "both rows render");
    assert.equal(
      edited.querySelector(".modified-warning").textContent,
      "Locally edited files preserved during updates: SKILL.md, notes.md",
    );
    assert.equal(clean.querySelector(".modified-warning"), null, "an untouched skill claims no local edits");
  });
});

test("3S-1: provenance is visible and only GitHub skills offer an update check", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    const row = (overrides) => ({
      name: "Skill",
      description: "d",
      source_repo: "a/b",
      branch: "main",
      source_path: "",
      license: "MIT",
      enabled: true,
      location: "app",
      modified_files: [],
      ...overrides,
    });
    globalThis.__settingsStub.skills = [
      row({ id: "remote", name: "Remote skill", origin: "github", can_update: true }),
      row({ id: "mine", name: "Local skill", source_repo: "", branch: "", origin: "local", can_update: false, update_blocked_reason: "Local skills are edited in place and have no upstream to update from." }),
      // A malformed/legacy row must not inherit updatability from a stale flag.
      row({ id: "legacy", name: "Legacy skill", origin: "unknown", can_update: true, update_blocked_reason: "This skill's manifest has no trustworthy source, so updates are disabled." }),
    ];
    await openSettings(bundle);
    click(tab("Skills"));
    await until("three skill rows", () => assert.equal(qa(".installed-skill").length, 3));

    const find = (name) => qa(".installed-skill").find((el) => (el.textContent || "").includes(name));
    const buttons = (el) => [...el.querySelectorAll("button")].map((b) => b.textContent);

    const remote = find("Remote skill");
    assert.ok(remote, "GitHub row renders");
    assert.equal(remote.querySelector(".skill-origin-chip"), null, "GitHub is the default provenance; no badge needed");
    // 3S-5J-C: an app-library GitHub skill is also detachable; local and
    // unknown rows below must not gain that action.
    assert.deepEqual(buttons(remote), ["Inspect", "Check update", "Detach", "Uninstall"]);

    const mine = find("Local skill");
    assert.ok(mine, "local row renders");
    assert.equal(mine.querySelector(".skill-origin-chip").textContent, "Local");
    assert.match(mine.textContent, /Local skill · app library/);
    assert.deepEqual(buttons(mine), ["Edit", "Inspect", "Uninstall"], "local skills are editable and never offer an upstream update");

    const legacy = find("Legacy skill");
    assert.ok(legacy, "unknown-provenance row renders");
    assert.equal(legacy.querySelector(".skill-origin-chip").textContent, "Unknown source");
    assert.deepEqual(buttons(legacy), ["Inspect", "Uninstall"]);
    assert.match(legacy.textContent, /Source unknown \(recorded source: a\/b\)/);
  });
});

// Refreshed Colors is a palette layer, not a third theme. Choosing it must
// leave the light/dark choice alone; glow is a third, independent preference.
test("Refreshed Colors changes palette and glow without resetting the mode", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    assert.equal(q(".theme-option-dark").classList.contains("selected"), true);
    click(q(".palette-option-refreshed"));
    await until("refreshed palette", () => assert.equal(q(".palette-option-refreshed").classList.contains("selected"), true));
    assert.equal(q(".theme-option-dark").classList.contains("selected"), true, "palette selection did not reset the mode");
    assert.ok(q(".combination-grid"), "combinations are available for Refreshed Colors");

    const findNebula = () => [...globalThis.document.querySelectorAll(".combination-option")]
      .find((el) => el.textContent.includes("Nebula Galaxy"));
    assert.ok(findNebula(), "Nebula Galaxy is offered");
    click(findNebula());
    await until("nebula selected", () => assert.equal(findNebula().getAttribute("aria-pressed"), "true"));

    click(q(".glow-option-enhanced"));
    await until("enhanced selected", () => assert.equal(q(".glow-option-enhanced").getAttribute("aria-pressed"), "true"));
    assert.equal(q(".palette-option-refreshed").classList.contains("selected"), true, "glow did not change the palette");

    click(buttonByText(q(".settings-actions"), "Save settings"));
    await until("saved appearance", () => assert.match(q(".settings-actions").textContent, /All changes saved/));
    const call = globalThis.__settingsStub.calls.filter((c) => c.name === "settingsSet").at(-1);
    assert.ok(call, "settingsSet was called");
    assert.equal(call.args[0].theme, "dark", "the base mode is unchanged");
    assert.deepEqual(call.args[0].appearance, {
      palette: "refreshed",
      combination: "nebula_galaxy",
      custom: { dominant: "tanzanite", secondary: "lilac", accent: "gilded" },
      glow: "enhanced",
      wallpaper_color: null,
      aurora_enabled: true,
      aurora_speed: "normal",
      aurora_style: "waves",
      aurora_brightness: "normal",
    });
    assert.equal(bundle.getState().settings.appearance.glow, "enhanced", "the saved preference reaches the store");
  });
});

test("the custom combination builder blocks duplicate roles and previews 60/30/10", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    click(q(".palette-option-refreshed"));
    await until("refreshed palette", () => assert.ok(q(".combination-custom")));
    click(q(".combination-custom"));
    await until("custom builder", () => assert.ok(q(".custom-combination")));
    assert.equal(globalThis.document.querySelectorAll(".custom-preview i").length, 3, "three role swatches are previewed");
    assert.match(q(".custom-preview-labels").textContent, /60% dominant.*30% secondary.*10% accent/);

    const secondary = q("#custom-role-secondary");
    assert.ok(secondary, "secondary role select exists");
    const duplicate = [...secondary.options].find((option) => option.value === "tanzanite");
    assert.ok(duplicate?.disabled, "a color already used as dominant is disabled for another role");
    secondary.value = "champagne";
    secondary.dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
    await until("custom role saved", () => assert.equal(q("#custom-role-secondary").value, "champagne"));

    click(buttonByText(q(".settings-actions"), "Save settings"));
    await until("saved custom combination", () => assert.match(q(".settings-actions").textContent, /All changes saved/));
    const call = globalThis.__settingsStub.calls.filter((c) => c.name === "settingsSet").at(-1);
    assert.deepEqual(call.args[0].appearance.custom, {
      dominant: "tanzanite",
      secondary: "champagne",
      accent: "gilded",
    });
    assert.equal(call.args[0].appearance.combination, "custom");
  });
});

// SEC-001: the browser bridge is opt-in. A fresh profile starts with it off,
// the toggle is explicit, and the choice reaches the backend through the same
// settings save as everything else (no second settings mechanism).
test("SEC-001: browser bridge is off by default and opt-in is explicit", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    click(tab("Safety"));
    await until("safety tab", () => assert.equal(q("#settings-panel").getAttribute("aria-labelledby"), "settings-tab-safety"));

    // The toggle is the shared switch anatomy (role="switch" + aria-checked),
    // same as every settings switch since the card remake.
    const box = q('[role="switch"][aria-label="Enable browser bridge"]');
    assert.ok(box, "the bridge toggle exists");
    assert.equal(box.getAttribute("aria-checked"), "false", "a fresh profile never starts with the bridge enabled");
    // The listener is created at launch, so the user must be told a restart is
    // required — saving alone does not start it.
    assert.match(q(".settings-panel").textContent, /Restart Neelima after changing this/);

    click(box);
    await until("dirty", () => assert.match(q(".settings-actions").textContent, /Unsaved changes/));

    click(buttonByText(q(".settings-actions"), "Save settings"));
    await until("saved", () => assert.match(q(".settings-actions").textContent, /All changes saved/));

    const call = globalThis.__settingsStub.calls.filter((c) => c.name === "settingsSet").at(-1);
    assert.ok(call, "settingsSet was called");
    assert.equal(call.args[0].browser_bridge_enabled, true, "the opt-in reaches the backend");
    assert.equal(bundle.getState().settings.browser_bridge_enabled, true, "the store carries the saved choice");
  });
});

// Confirming a discard resolves the pending question and must also clear it.
// A resolved prompt left in state used to be rendered again on the next open,
// where it looked like a freshly saved draft was still unsaved.
test("confirming a discard does not resurrect the prompt when Settings reopens", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    click(q(".theme-option-light"));
    await until("dirty draft", () => assert.match(q(".settings-actions").textContent, /Unsaved changes/));
    click(buttonByText(q(".settings-actions"), "Cancel"));
    await until("discard confirm", () => assert.ok(q("#confirm-title")));
    click(buttonByText(q(".confirm-actions"), "Confirm"));
    await until("settings closed", () => assert.equal(q(".settings-modal"), null));

    bundle.setState({ settingsOpen: true });
    await nextFrame();
    await sleep(120);
    await until("settings reopened", () => assert.ok(q(".settings-modal")));
    assert.equal(q("#confirm-title"), null, "no stale discard prompt on reopen");
  });
});

// The Motion Lab easter egg is retired: Settings chrome unlocks nothing now.
// The lab is reached from Settings → Developer, which Developer Mode owns.
test("Settings chrome no longer unlocks the Motion Lab", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    let unlocks = 0;
    const onUnlock = () => { unlocks += 1; };
    globalThis.window.addEventListener("neelima:motion-lab-unlock", onUnlock);
    try {
      const kicker = q(".settings-kicker");
      for (let step = 0; step < 4; step += 1) click(kicker);
      click(q(".settings-local-note"));
      await sleep(80);
      assert.equal(unlocks, 0, "the retired sequence dispatches nothing");
    } finally {
      globalThis.window.removeEventListener("neelima:motion-lab-unlock", onUnlock);
    }
  });
});

// The About page is where a user can find the developer shortcut without
// entering Developer Mode.
test("About states the Developer Mode shortcut with real keycaps", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);
    click(tab("About"));
    await until("about tab", () => assert.ok(q(".about-settings")));

    const hint = q(".about-shortcut");
    assert.ok(hint, "the shortcut card is rendered");
    assert.deepEqual([...hint.querySelectorAll("kbd")].map((k) => k.textContent), ["Ctrl", "Shift", "Alt", "D"]);
    assert.match(hint.textContent, /Developer Mode/);
    assert.match(hint.textContent, /Settings, Developer/);
  });
});

// The changelog is its own About tab, not a collapsible product row. Switching
// tabs must swap the panels without losing the persistent application facts.
test("About keeps the changelog in its own tab", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    click(tab("About"));
    await until("about tab", () => assert.ok(q(".about-settings")));
    const subTabs = qa('.about-settings .settings-subtabs [role="tab"]');
    assert.deepEqual(subTabs.map((el) => el.textContent.trim()), ["Overview", "Changelog", "Keyboard shortcuts", "Languages"]);
    assert.equal(subTabs[0].getAttribute("aria-selected"), "true", "About opens on Overview");
    assert.ok(q(".about-hero"), "the overview keeps the version hero");
    assert.equal(q(".about-changelog"), null, "release notes are not part of the overview");
    assert.equal(q(".languages-settings"), null, "the Languages page is its own sub-tab, not overview content");

    // Localization Phase 1: the Languages sub-tab swaps to the language page.
    const languagesTab = subTabs[3];
    click(languagesTab);
    await until("languages tab", () => assert.ok(q(".languages-settings")));
    assert.equal(qa('.about-settings .settings-subtabs [role="tab"]')[3].getAttribute("aria-selected"), "true");
    assert.ok(q(".lang-row"), "the bundled language picker renders");
    assert.equal(q(".about-hero"), null, "the overview is replaced, not stacked");
    click(subTabs[0]);
    await until("back on overview", () => assert.ok(q(".about-hero")));

    click(subTabs[1]);
    await until("changelog tab", () => assert.ok(q(".about-changelog")));
    assert.equal(qa('.about-settings .settings-subtabs [role="tab"]')[1].getAttribute("aria-selected"), "true");
    assert.match(q(".about-changelog").textContent, /v0\.3\.10/, "earlier releases stay listed");
    assert.match(q(".about-changelog").textContent, /Current build/);
    assert.equal(q(".about-hero"), null, "the overview is replaced, not stacked");
    assert.ok(q(".about-meta"), "application facts remain visible on both tabs");
  });
});

// The auto-hide delay is an Application Settings preference (not Editor
// Settings) and applies to the live rail without waiting for Save.
test("Main Navigation Auto-Hide Delay is labelled, offered and saved immediately", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    const select = q('select[aria-label="Main Navigation Auto-Hide Delay"]');
    assert.ok(select, "the Windows navigation preference is rendered");
    assert.match(q(".appearance-settings").textContent, /Main Navigation Auto-Hide Delay/);
    assert.deepEqual(
      [...select.options].map((option) => option.textContent.trim()),
      ["1 second", "3 seconds", "5 seconds", "10 seconds", "15 seconds", "20 seconds", "Never automatically hide"],
    );
    assert.equal(select.value, "3000", "the documented default is three seconds");

    select.value = "10000";
    select.dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
    await until("delay saved", () => {
      const call = globalThis.__settingsStub.calls.find((entry) => entry.name === "settingsSet");
      assert.ok(call, "settingsSet was called");
      assert.equal(call.args[0].nav_autohide_delay_ms, 10000);
    });
    assert.equal(bundle.getState().settings.nav_autohide_delay_ms, 10000, "the live store carries the new delay");
    assert.equal(q(".settings-modal") != null, true, "the dialog stays open");
  });
});

// Android-style visibility: hiding removes the entry points, the exact shortcut
// restores them, and nothing about the panel or its data is deleted.
test("hiding Developer Mode removes its tab and About card, and revealing restores them", async () => {
  await withDom(async () => {
    const bundle = await loadBundle();
    resetStub();
    await openSettings(bundle);

    click(tab("Developer"));
    await until("developer tab", () => assert.ok(q(".developer-settings")));
    const hide = buttonByText(q(".developer-settings"), "Hide Developer Mode");
    assert.ok(hide, "the hide control is labelled");
    click(hide);

    await until("developer tab removed", () => assert.equal(tab("Developer"), undefined));
    assert.equal(bundle.developerHidden(), true, "the hidden state is persisted");
    assert.equal(q(".developer-settings"), null, "the panel is not left rendered");

    click(tab("About"));
    await until("about tab", () => assert.ok(q(".about-settings")));
    assert.equal(q(".about-shortcut"), null, "the About shortcut card is hidden too");

    // The shortcut path calls revealDeveloper(); the same visibility event
    // restores both entry points without a reload.
    bundle.setDeveloperHidden(false);
    await until("developer tab restored", () => assert.ok(tab("Developer")));
    await until("about card restored", () => assert.ok(q(".about-shortcut")));
    assert.equal(bundle.developerHidden(), false);
  });
});

test("Settings nav renders the sliding selection box and it follows tab clicks", async () => {
  await withDom(async () => {
    await loadBundle();
    await openSettings(bundleMod);

    // The measured highlight the main rail uses is mounted inside the nav.
    const boxes = globalThis.document.querySelectorAll(".settings-nav > .motion-selection-box");
    assert.equal(boxes.length, 1, "exactly one sliding selection box in the Settings nav");
    assert.equal(boxes[0].getAttribute("aria-hidden"), "true", "the box is decorative");

    // Choosing another category moves the active row; the box is a sibling
    // that follows the row's measured geometry (zero rects in jsdom, so the
    // wiring — not pixel maths — is what is pinned here).
    const tabs = [...globalThis.document.querySelectorAll(".settings-nav > button")];
    assert.ok(tabs.length > 2, "several categories are rendered");
    const firstActive = tabs.find((el) => el.classList.contains("active"));
    assert.ok(firstActive, "one row starts active");
    const target = tabs.find((el) => el !== firstActive);
    target.click();
    await until("active row moved", () => assert.ok(
      target.classList.contains("active") && !firstActive.classList.contains("active"),
      "the clicked row becomes the only active one",
    ));
    assert.equal(
      globalThis.document.querySelectorAll(".settings-nav > .motion-selection-box").length,
      1,
      "the box survives the selection change (it slides, it is not re-mounted)",
    );
  });
});
