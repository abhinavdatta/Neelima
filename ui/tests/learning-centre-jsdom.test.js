// Learning Centre tests (ui/src/components/LearningCentre.tsx).
// Bundles the real component with esbuild (Tauri stubbed) and mounts it in
// jsdom: catalogue renders every tutorial, a walkthrough spotlights steps in
// order, keyboard navigation works, finishing records progress, and a
// tutorial's navigation action (open Settings) is undone on exit.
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
const outdir = join(uiDir, "..", ".tmp", "learning-centre");
const outfile = join(outdir, "bundle.cjs");

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__learnStub = g.__learnStub ?? { calls: [] };
export const cmd = new Proxy({}, { get: (_t, prop) => (...args) => { g.__learnStub.calls.push({ name: String(prop), args }); return Promise.resolve(null); } });
export const listen = () => Promise.resolve(() => {});
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
options.requestAnimationFrame = (fn) => fn();
export { default as LearningCentre, LearningCentreHost, LearnInvite, LEARN_TUTORIALS, LEARN_START_EVENT, placeBubble, startTutorial } from "./src/components/LearningCentre.tsx";
export { getState, setState } from "./src/store.ts";
export { h, render } from "preact";
`;

let bundle = null;
async function load() {
  if (bundle) return bundle;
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
  bundle = createRequire(import.meta.url)(outfile);
  return bundle;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body><div id=\"app\"></div></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
  const previous = {};
  for (const key of ["document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "localStorage", "DOMParser", "XMLSerializer"]) {
    try {
      previous[key] = globalThis[key];
      globalThis[key] = dom.window[key];
    } catch {
      previous[key] = undefined;
    }
  }
  globalThis.window = dom.window;
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
  const roots = [];
  try {
    await run({
      dom,
      mount: (element) => {
        const root = dom.window.document.createElement("div");
        dom.window.document.body.appendChild(root);
        roots.push(root);
        bundle.render(element, root);
        return root;
      },
      doc: () => dom.window.document,
    });
  } finally {
    for (const root of roots) {
      try { bundle.render(null, root); } catch { /* detached */ }
      root.remove();
    }
    // The visual jsdom window keeps an animation-frame timer alive; close the
    // window or `node --test` never drains the event loop after the file.
    try { dom.window.close(); } catch { /* already closed */ }
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

test("placeBubble anchors below the target, flips above when there is no room, and centers without a target", async () => {
  const { placeBubble } = await load();
  // Below the target, horizontally centered on it.
  const below = placeBubble({ left: 100, top: 100, width: 200, height: 40, right: 300, bottom: 140 }, { width: 1280, height: 800 });
  assert.equal(below.above, false);
  assert.equal(below.top, 152, "12px below the target");
  assert.equal(below.left, 40, "centered on the target");
  assert.deepEqual(below.rect, { left: 100, top: 100, width: 200, height: 40 });
  // Near the bottom edge: flip above.
  const above = placeBubble({ left: 500, top: 650, width: 200, height: 40, right: 700, bottom: 690 }, { width: 1280, height: 720 });
  assert.equal(above.above, true);
  // The bubble reserves its estimated height (236px) plus the 12px gap above the target.
  assert.equal(above.top, 650 - 236 - 12, "above the target with a 12px gap");
  // Clamped inside the viewport when the target is at the far right.
  const clamped = placeBubble({ left: 1100, top: 100, width: 150, height: 40, right: 1250, bottom: 140 }, { width: 1280, height: 800 });
  assert.equal(clamped.left, 1280 - 320 - 12, "kept 12px from the right edge");
  // No target: centered, with a null rect.
  const centered = placeBubble(null, { width: 1280, height: 800 });
  assert.equal(centered.rect, null);
  assert.equal(centered.left, (1280 - 320) / 2);
  assert.ok(centered.top > 0);
});

test("the catalogue lists every tutorial and marks completed ones", async () => {
  const engine = await load();
  await withDom(async ({ mount }) => {
    localStorage.setItem("nel.learn.v1", JSON.stringify({ "first-message": { completedAt: 1, steps: 4 } }));
    const host = mount(engine.h(engine.LearningCentre, {}));
    await sleep(20);
    const cards = [...host.querySelectorAll(".learn-card")];
    assert.equal(cards.length, engine.LEARN_TUTORIALS.length, "one card per tutorial");
    assert.equal(cards[0].querySelector(".learn-done-tag")?.textContent?.trim(), "Completed", "completed tutorial shows its badge");
    assert.equal(cards[0].querySelector(".learn-start")?.textContent?.trim(), "Restart", "completed tutorial offers Restart");
    assert.ok(host.textContent.includes(`1 of ${engine.LEARN_TUTORIALS.length} completed`), "progress line counts finished tutorials");
    assert.equal(host.querySelectorAll(".learn-overlay").length, 0, "no walkthrough is active before starting");
    for (const tutorial of engine.LEARN_TUTORIALS) {
      assert.ok(tutorial.steps.length >= 2, `${tutorial.id} has several steps`);
      for (const step of tutorial.steps) {
        assert.ok(step.title && step.body, "every step has a title and body");
      }
    }
    // Task B2: the Study Mode tour targets the branch's Study controls.
    const study = engine.LEARN_TUTORIALS.find((t) => t.id === "study-mode-basics");
    assert.ok(study, "the Study Mode tour exists");
    assert.equal(study.steps.length, 4, "the Study Mode tour covers switch, nav, composer, import");
    assert.deepEqual(
      study.steps.map((step) => step.target),
      [".mode-switch-control", ".study-nav-item", ".study-composer", ".study-import-row"],
      "the Study tour's targets are the Study Mode controls"
    );
  });
});

test("a walkthrough spotlights steps in order, supports the keyboard, and skips cleanly", async () => {
  const engine = await load();
  await withDom(async ({ dom, mount, doc }) => {
    const host = mount(engine.h(engine.LearningCentre, {}));
    mount(engine.h(engine.LearningCentreHost, {}));
    await sleep(20);
    const start = [...host.querySelectorAll(".learn-start")].find((b) => b.textContent.includes("Start"));
    start.click();
    await sleep(20);
    // The always-mounted host owns the overlay, so it lives outside the page.
    const overlay = () => doc().querySelector(".learn-overlay");
    assert.ok(overlay(), "the walkthrough overlay opens");
    assert.equal(engine.getState().view, "chat", "starting a tutorial switches to the chat surface");
    assert.equal(overlay().getAttribute("aria-modal"), "true");
    assert.match(overlay().querySelector(".learn-step-count").textContent, /Step 1 of 4/);
    assert.equal(overlay().querySelector("h3").textContent, "Write what you want");
    assert.equal(overlay().querySelector(".learn-back").disabled, true, "Back is disabled on the first step");
    // The composer is not mounted in this harness, so the bubble explains that
    // the control is off screen instead of anchoring to nothing.
    assert.match(overlay().textContent, /not on screen right now/);

    // Next advances; the keyboard works too.
    overlay().querySelector(".learn-next").click();
    await sleep(20);
    assert.match(overlay().querySelector(".learn-step-count").textContent, /Step 2 of 4/);
    doc().dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await sleep(20);
    assert.match(overlay().querySelector(".learn-step-count").textContent, /Step 3 of 4/);
    doc().dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    await sleep(20);
    assert.match(overlay().querySelector(".learn-step-count").textContent, /Step 2 of 4/);
    assert.equal(overlay().querySelector(".learn-back").disabled, false);

    // Escape skips without recording completion.
    doc().dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await sleep(20);
    assert.equal(doc().querySelector(".learn-overlay"), null, "Escape closes the walkthrough");
    assert.equal(JSON.parse(localStorage.getItem("nel.learn.v1") || "{}")["first-message"], undefined, "skipping does not mark the tutorial complete");
  });
});

test("finishing a tutorial records progress and undoes its navigation action", async () => {
  const engine = await load();
  await withDom(async ({ mount, doc }) => {
    engine.setState({ settingsOpen: false });
    const host = mount(engine.h(engine.LearningCentre, {}));
    mount(engine.h(engine.LearningCentreHost, {}));
    await sleep(20);
    // choose-provider opens Settings on step 2 and must close it again on exit.
    const choose = host.querySelectorAll(".learn-card")[1];
    assert.equal(choose.querySelector("h2").textContent, "Choose a provider");
    choose.querySelector(".learn-start").click();
    await sleep(20);
    assert.equal(engine.getState().settingsOpen, false, "Settings stay closed on the first step");
    doc().querySelector(".learn-overlay .learn-next").click();
    await sleep(20);
    assert.equal(engine.getState().settingsOpen, true, "step 2 opens Settings for the learner");
    assert.equal(doc().querySelector(".learn-overlay .learn-step-count").textContent, "Step 2 of 3");
    doc().querySelector(".learn-overlay .learn-next").click();
    await sleep(20);
    doc().querySelector(".learn-overlay .learn-next").click();
    await sleep(20);
    const stored = JSON.parse(localStorage.getItem("nel.learn.v1") || "{}");
    assert.equal(stored["choose-provider"]?.steps, 3, "completion is persisted with the step count");
    assert.equal(engine.getState().settingsOpen, false, "Settings close again when the tutorial finishes");
    const done = doc().querySelector(".learn-done");
    assert.ok(done, "the completion card shows");
    assert.match(done.textContent, /Tutorial complete/);
    done.querySelector(".learn-next").click();
    await sleep(20);
    assert.equal(doc().querySelector(".learn-overlay"), null, "Back to the list closes the completion card");
    assert.match(host.querySelectorAll(".learn-card")[1].textContent, /Completed/, "the card now shows Completed");
  });
});

// Task B2: the Study Mode tour switches surfaces through the app's existing
// mode-request event and restores Coding when it exits.
test("the Study Mode tour switches modes through the mode-request event and restores coding on exit", async () => {
  const engine = await load();
  await withDom(async ({ mount, doc }) => {
    const modes = [];
    window.addEventListener("neelima:mode-request", (event) => modes.push(event.detail?.mode));
    const host = mount(engine.h(engine.LearningCentre, {}));
    mount(engine.h(engine.LearningCentreHost, {}));
    await sleep(20);
    const study = [...host.querySelectorAll(".learn-card")].find((card) => card.textContent.includes("Find your way around Study Mode"));
    assert.ok(study, "the Study tour card is in the catalogue");
    study.querySelector(".learn-start").click();
    await sleep(20);
    // Step 1's action switches to Study Mode.
    assert.deepEqual(modes, ["study"], "step 1 requests Study Mode");
    // onExit restores Coding whether the tour is skipped or finished.
    doc().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await sleep(20);
    assert.deepEqual(modes, ["study", "coding"], "exiting the tour restores Coding Mode");
    assert.equal(doc().querySelector(".learn-overlay"), null, "the overlay closed");
  });
});

// Task B4: a mounted target is spotlighted — placeBubble receives its rect.
test("the walkthrough spotlights a mounted Study target with a real rect", async () => {
  const engine = await load();
  await withDom(async ({ mount, doc }) => {
    const fake = document.createElement("nav");
    fake.innerHTML = '<button type="button" class="study-nav-item">Home</button>';
    document.body.appendChild(fake);
    // jsdom lays out nothing (all rects are 0x0, which placeBubble treats as
    // "no target"), so the mounted control reports a real desktop rect.
    fake.querySelector(".study-nav-item").getBoundingClientRect = () => ({
      left: 100, top: 100, width: 200, height: 40, right: 300, bottom: 140, x: 100, y: 100,
      toJSON: () => ({}),
    });
    mount(engine.h(engine.LearningCentreHost, {}));
    await sleep(20);
    engine.startTutorial("study-mode-basics");
    await sleep(20);
    assert.ok(doc().querySelector(".learn-overlay"), "the overlay opened");
    assert.equal(doc().querySelector(".learn-step-count").textContent, "Step 1 of 4");
    // Advance to the .study-nav-item step; the fake element is mounted, so
    // the spotlight must carry its rect (not the "not on screen" fallback).
    doc().querySelector(".learn-overlay .learn-next").click();
    await sleep(20);
    const spot = doc().querySelector(".learn-spot");
    assert.ok(spot, "the spotlight element renders for a mounted target");
    assert.match(spot.getAttribute("style") ?? "", /left:\s*100px/, "the spot carries the target's rect");
    assert.equal(
      doc().querySelector(".learn-overlay").textContent.includes("not on screen right now"),
      false,
      "a mounted target is anchored, not treated as missing"
    );
    fake.remove();
  });
});

// Task B5: Tab stays inside the walkthrough bubble (shared focus trap).
test("Tab is trapped inside the walkthrough bubble", async () => {
  const engine = await load();
  await withDom(async ({ dom, mount, doc }) => {
    const host = mount(engine.h(engine.LearningCentre, {}));
    mount(engine.h(engine.LearningCentreHost, {}));
    await sleep(20);
    [...host.querySelectorAll(".learn-start")].find((b) => b.textContent.includes("Start")).click();
    await sleep(20);
    const bubble = doc().querySelector(".learn-bubble");
    assert.ok(bubble, "the bubble is open");
    const next = bubble.querySelector(".learn-next");
    const skip = bubble.querySelector(".learn-quiet");
    assert.equal(doc().activeElement, next, "focus starts on Next");
    // Tab from the last focusable wraps to the first; the event is prevented.
    next.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    await sleep(10);
    assert.equal(doc().activeElement, skip, "Tab from the last item wraps to the first");
    // Shift+Tab from the first wraps back to the last.
    skip.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
    await sleep(10);
    assert.equal(doc().activeElement, next, "Shift+Tab from the first item wraps to the last");
  });
});

// Task B5: focus returns to the Start button when the walkthrough exits.
test("focus returns to the Start button when the walkthrough exits", async () => {
  const engine = await load();
  await withDom(async ({ mount, doc }) => {
    const host = mount(engine.h(engine.LearningCentre, {}));
    mount(engine.h(engine.LearningCentreHost, {}));
    await sleep(20);
    const start = [...host.querySelectorAll(".learn-start")].find((b) => b.textContent.includes("Start"));
    start.focus();
    assert.equal(doc().activeElement, start, "the Start button has focus before the walkthrough");
    start.click();
    await sleep(20);
    assert.ok(doc().querySelector(".learn-overlay"), "the walkthrough is running");
    doc().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await sleep(20);
    assert.equal(doc().querySelector(".learn-overlay"), null, "the walkthrough exited");
    assert.equal(doc().activeElement, start, "focus is restored to the Start button");
  });
});

// Task B1: the first-run invitation shows once on a fresh profile.
test("the first-run invitation appears on a fresh profile, starts the tour, and never returns", async () => {
  const engine = await load();
  await withDom(async ({ mount, doc }) => {
    localStorage.clear();
    // Fresh profile: no progress, no tasks.
    const invite = mount(engine.h(engine.LearnInvite, { tasksCount: 0 }));
    await sleep(20);
    assert.ok(doc().querySelector(".learn-invite"), "the invitation shows on a fresh profile");
    // Starting the tour from the invitation runs the walkthrough.
    mount(engine.h(engine.LearningCentreHost, {}));
    invite.querySelector(".learn-invite-actions .learn-next").click();
    await sleep(20);
    assert.ok(doc().querySelector(".learn-overlay"), "the invitation starts the walkthrough");
    assert.match(doc().querySelector(".learn-step-count").textContent, /Step 1 of 4/);

    // Drive the walkthrough to completion ("Never show it again after …
    // completed" — finishing any walkthrough records progress).
    for (let i = 0; i < 4; i++) {
      doc().querySelector(".learn-overlay .learn-next")?.click();
      await sleep(20);
    }
    assert.ok(doc().querySelector(".learn-done"), "the walkthrough finished");
    doc().querySelector(".learn-done .learn-next").click();
    await sleep(20);

    // After completion the invitation never shows again.
    const second = mount(engine.h(engine.LearnInvite, { tasksCount: 0 }));
    await sleep(20);
    assert.equal(second.querySelector(".learn-invite"), null, "recorded progress hides the invitation");
  });
});

test("the first-run invitation stays hidden when dismissed or when tasks already exist", async () => {
  const engine = await load();
  await withDom(async ({ mount, doc }) => {
    localStorage.clear();
    // Tasks already exist: no invitation.
    const withTasks = mount(engine.h(engine.LearnInvite, { tasksCount: 3 }));
    await sleep(20);
    assert.equal(withTasks.querySelector(".learn-invite"), null, "a profile with tasks gets no invitation");
    // Fresh again: dismiss records the flag and hides it for good.
    const fresh = mount(engine.h(engine.LearnInvite, { tasksCount: 0 }));
    await sleep(20);
    assert.ok(fresh.querySelector(".learn-invite"), "a fresh profile sees the invitation");
    fresh.querySelector(".learn-invite-actions .learn-quiet").click();
    await sleep(20);
    assert.equal(doc().querySelector(".learn-invite"), null, "dismissing hides the invitation");
    const again = mount(engine.h(engine.LearnInvite, { tasksCount: 0 }));
    await sleep(20);
    assert.equal(again.querySelector(".learn-invite"), null, "a dismissed invitation never returns");
  });
});
