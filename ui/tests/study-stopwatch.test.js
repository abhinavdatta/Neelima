// Study stopwatch face + region-scoped keyboard controls.
//
// The focus timer must read as a stopwatch (ring, sweep, hand, digits), and
// its shortcuts must never hijack typing or native button activation. The
// practice round gets the same discipline: Space/Enter reveal, 1/2/3 grade.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const read = (path) => readFileSync(join(repoDir, path), "utf8");

const built = esbuild.buildSync({
  entryPoints: [join(uiDir, "src", "study", "Stopwatch.tsx")],
  absWorkingDir: uiDir,
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  tsconfig: join(uiDir, "tsconfig.json"),
  logLevel: "silent",
});
const stopwatchMod = { exports: {} };
new Function("module", "exports", built.outputFiles[0].text)(stopwatchMod, stopwatchMod.exports);
const preact = require(require.resolve("preact", { paths: [uiDir] }));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const q = (selector) => globalThis.document.querySelector(selector);
const qa = (selector) => Array.from(globalThis.document.querySelectorAll(selector));

const withDom = async (run) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const previous = {};
  for (const key of ["document", "window", "CustomEvent", "Event", "Node", "Element", "HTMLElement", "KeyboardEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    try {
      previous[key] = globalThis[key];
      globalThis[key] = dom.window[key];
    } catch {
      previous[key] = undefined;
    }
  }
  globalThis.window = dom.window;
  try {
    await run(dom);
  } finally {
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
};

function mountStopwatch(seconds, running, totalSeconds) {
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  preact.render(preact.h(stopwatchMod.exports.StudyStopwatch, { seconds, running, totalSeconds, size: 96, label: "Focus timer" }), root);
  return root;
}

test("the stopwatch face renders digits, ticks, a minute sweep and a hand", async () => {
  await withDom(async () => {
    const root = mountStopwatch(95, true);
    await sleep(10);

    const face = q(".study-stopwatch");
    assert.ok(face, "the stopwatch face mounts");
    assert.equal(face?.getAttribute("role"), "timer");
    assert.match(face?.getAttribute("aria-label") ?? "", /01:35/, "the aria label carries the formatted time");
    assert.match(face?.getAttribute("aria-label") ?? "", /running/);

    assert.equal(q(".study-stopwatch-digits")?.textContent, "01:35", "digits use the shared clock format");
    assert.ok(q(".study-stopwatch-track"), "a ring track exists");
    assert.equal(qa(".study-stopwatch-tick").length, 12, "twelve tick marks exist");
    assert.equal(qa(".study-stopwatch-tick.major").length, 4, "the quarters are major ticks");
    const sweep = q(".study-stopwatch-sweep");
    assert.ok(sweep, "the minute sweep arc exists for a mid-minute time");
    const dash = sweep?.getAttribute("stroke-dasharray") ?? "";
    assert.match(dash, /^[\d.]+ /, "the sweep uses stroke-dasharray progress");
    const hand = q(".study-stopwatch-hand");
    assert.ok(hand, "a second hand exists");
    assert.notEqual(hand?.getAttribute("x2"), "50", "the hand points away from centre at 35 s");
  });
});

test("a countdown dial maps the selected length to one full turn", async () => {
  await withDom(async () => {
    const root = mountStopwatch(30, true, 60);
    await sleep(10);
    const halfHand = q(".study-stopwatch-hand");
    const halfX = Number(halfHand?.getAttribute("x2"));
    const halfY = Number(halfHand?.getAttribute("y2"));
    const halfDash = q(".study-stopwatch-sweep")?.getAttribute("stroke-dasharray") ?? "";
    preact.render(null, root);
    globalThis.document.body.innerHTML = "";

    const long = mountStopwatch(600, true, 1200);
    await sleep(10);
    const longHand = q(".study-stopwatch-hand");
    const longX = Number(longHand?.getAttribute("x2"));
    const longY = Number(longHand?.getAttribute("y2"));
    const longDash = q(".study-stopwatch-sweep")?.getAttribute("stroke-dasharray") ?? "";
    assert.ok(Math.abs(halfX - longX) < 0.01 && Math.abs(halfY - longY) < 0.01, "the same remaining share gives the same hand angle, whatever the length");
    assert.equal(halfDash, longDash, "the sweep shows the remaining share of the selected length");
    assert.notEqual(halfY, 50, "the hand points away from the top at half of the countdown");
    assert.match(read("ui/src/study/StudyHome.tsx"), /totalSeconds=\{remaining !== null \? timer\.targetSeconds : undefined\}/, "the countdown length is passed to the face");
    preact.render(null, long);
    globalThis.document.body.innerHTML = "";
  });
});

test("an idle and a paused face stay calm and honest", async () => {
  await withDom(async () => {
    const idle = mountStopwatch(0, false);
    await sleep(10);
    assert.equal(q(".study-stopwatch-digits")?.textContent, "00:00");
    assert.equal(q(".study-stopwatch-sweep"), null, "no sweep arc at 0 s");
    assert.equal(q(".study-stopwatch.is-running"), null, "idle face is not marked running");
    assert.match(q(".study-stopwatch")?.getAttribute("aria-label") ?? "", /paused/);
    preact.render(null, idle);
    globalThis.document.body.innerHTML = "";

    const hour = mountStopwatch(3925, false);
    await sleep(10);
    assert.equal(q(".study-stopwatch-digits")?.textContent, "1:05:25", "hours use the HH:MM:SS form");
    const hourFace = q(".study-stopwatch");
    assert.match(hourFace?.getAttribute("aria-label") ?? "", /paused/);
    preact.render(null, hour);
    globalThis.document.body.innerHTML = "";
  });
});

test("the face has no CSS animation loops, matching the Study idle-memory rule", () => {
  const css = read("ui/src/study/study.css");
  const start = css.indexOf("#app .study-stopwatch {");
  assert.notEqual(start, -1, "stopwatch styles exist");
  const end = css.indexOf("#app .study-practice-grades .study-kbd-hint", start);
  const block = css.slice(start, end > start ? end : css.length);
  assert.doesNotMatch(block, /animation/, "the stopwatch block declares no animation loops");
  assert.match(block, /--v-accent-deep/, "the running state uses the Verde accent");
});

test("Study Home wires the stopwatch with guarded Space/D/S shortcuts", () => {
  const home = read("ui/src/study/StudyHome.tsx");
  assert.match(home, /<StudyStopwatch[\s\S]*?seconds=\{remaining \?\? elapsed\}[\s\S]*?running=\{running\}/, "the timer card uses the stopwatch face");
  assert.match(home, /<TimerLengthField/, "the user can set a countdown length");
  assert.match(home, /timerRemaining\(timer, now\)/, "the stopwatch shows remaining countdown time");
  assert.doesNotMatch(home, /study-timer-clock/, "the plain digit clock is fully replaced");
  assert.match(home, /onTimerCardKey/, "the timer card has a keyboard handler");
  assert.match(home, /isTypingTarget\(event\.target\)/, "typing targets are guarded");
  assert.match(home, /isActivatableTarget\(event\.target\)/, "button/link activation is guarded");
  assert.match(home, /event\.key === " "/, "Space toggles the timer");
  assert.match(home, /"d" \|\| event\.key === "D"/, "D discards");
  assert.match(home, /"s" \|\| event\.key === "S"/, "S saves");
  assert.match(home, /<kbd>Space<\/kbd>/, "shortcuts are visible on screen");
  assert.match(home, /tabIndex=\{0\}/, "the card region is focusable");
});

test("Practice Loop wires the stopwatch with guarded reveal and grade keys", () => {
  const practice = read("ui/src/study/PracticeLoop.tsx");
  assert.match(practice, /<StudyStopwatch[\s\S]*?seconds=\{remaining \?\? elapsed\}[\s\S]*?size=\{52\}/, "the practice header uses the stopwatch face");
  assert.doesNotMatch(practice, /study-timer-clock/, "the plain digit clock is fully replaced");
  assert.match(practice, /onPracticeKey/, "the round has a keyboard handler");
  assert.match(practice, /isTypingTarget\(event\.target\)/, "the answer textarea is guarded");
  assert.match(practice, /event\.key === "1"\) \{ event\.preventDefault\(\); grade\("again"\)/, "1 grades Again");
  assert.match(practice, /event\.key === "2"\) \{ event\.preventDefault\(\); grade\("good"\)/, "2 grades Good");
  assert.match(practice, /event\.key === "3"\) \{ event\.preventDefault\(\); grade\("easy"\)/, "3 grades Easy");
  assert.match(practice, /<kbd>1<\/kbd> Again/, "grade shortcuts are visible on screen");
});

test("the shared keyboard guard covers every typing and activation target", () => {
  const source = read("ui/src/study/keyboard.ts");
  assert.match(source, /INPUT/, "inputs are typing targets");
  assert.match(source, /TEXTAREA/, "textareas are typing targets");
  assert.match(source, /SELECT/, "selects are typing targets");
  assert.match(source, /isContentEditable/, "editable regions are typing targets");
  assert.match(source, /BUTTON|SUMMARY|DETAILS/, "native activation elements keep their own keys");
});

test("stopwatch styles exist for both Study surfaces and the hint rows", () => {
  const css = read("ui/src/study/study.css");
  for (const rule of [
    "#app .study-stopwatch {",
    "#app .study-stopwatch-digits {",
    "#app .study-stopwatch-sweep {",
    "#app .study-stopwatch-hand {",
    "#app .study-kbd-hint {",
    "#app .study-kbd-hint kbd {",
    "#app .study-practice-grades .study-kbd-hint {",
    "#app .study-timer-length-inputs {",
  ]) {
    assert.ok(css.includes(rule), `missing CSS rule: ${rule}`);
  }
});

test("the timer length field sets minutes and seconds with accessible labels", () => {
  const field = read("ui/src/study/TimerLengthField.tsx");
  assert.match(field, /aria-label="Timer minutes"/);
  assert.match(field, /aria-label="Timer seconds"/);
  assert.match(field, /disabled=\{disabled\}/, "the length cannot be edited while the timer runs");
  assert.match(field, /type="number"/);
  assert.match(field, /00:00|onChange\(mins \* 60 \+ secs\)/, "minutes and seconds become one length");
});

test("the Study surface rings the timer alarm once when the countdown expires", () => {
  const mode = read("ui/src/components/StudyMode.tsx");
  assert.match(mode, /expireTimer/);
  assert.match(mode, /elapsedSeconds\(timer, now\) < timer.targetSeconds/);
  assert.match(mode, /playSoundEvent\("timer_alarm"\)/);
  assert.match(mode, /alarmFiredRef/);
  assert.match(mode, /onTick\(check\)/);
  assert.match(mode, /say\("Countdown finished/, "the end of the countdown is also shown in text");
});

test("Settings lists the timer alarm among the event sounds with the alarm tone", () => {
  const modal = read("ui/src/components/SettingsModal.tsx");
  assert.match(modal, /<h4>\{t\("sounds\.eventSounds"\)\}<\/h4>/);
  // The card renders every SOUND_EVENTS entry, so listing timer_alarm in
  // SOUND_EVENTS is what makes it configurable (and previewable) in Settings.
  assert.match(modal, /SOUND_EVENTS\.map\(\(event\)/);
  assert.match(modal, /updateSoundEvent\(event\.id/);
  assert.match(modal, /previewSound\(event\.id\)/);
  const sound = read("ui/src/soundEffects.ts");
  assert.match(sound, /id: "timer_alarm", label: "Timer alarm"/);
  // The factory default is the bundled WAV seeded into the sound-effects
  // folder (the pre-2.8.0 built-in `builtin:alarm` tone remains selectable).
  assert.match(sound, /timer_alarm: "Wake up alarm\.wav"/);
  assert.match(sound, /id: "alarm", label: "Alarm ring"/);
  assert.match(sound, /alarm: \[/);
});
