// The aurora layer contract, asserted on the stylesheet itself (jsdom has no
// layout engine). What must hold: three animated wave glows paint behind the
// main panel for every theme with per-theme strength, custom themes can
// recolor them through the --theme-aurora-* tokens, Settings can turn them
// off entirely and set the wave speed, and the App wiring actually emits
// the data attribute, the speed token and the glow elements.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const aurora = readFileSync(join(here, "..", "src", "aurora.css"), "utf8");
const appSource = readFileSync(join(here, "..", "src", "App.tsx"), "utf8");
const themeSource = readFileSync(join(here, "..", "src", "theme.ts"), "utf8");
const settingsModal = readFileSync(join(here, "..", "src", "components", "SettingsModal.tsx"), "utf8").replace(/\r\n/g, "\n");

const rule = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(aurora);
  return match ? match[2] : null;
};

test("the aurora waves cannot scroll the shell", () => {
  // The glows bleed past the panel on purpose. With `overflow: hidden` the
  // panel stays a scroll container, so focusing a control could scroll it and
  // carry the titlebar off-screen (the reported "missing header"). `clip`
  // makes the shell unscrollable while still clipping the bleed.
  const workspace = readFileSync(join(here, "..", "src", "workspace.css"), "utf8");
  const panel = /#app \.main-panel \{([^}]*)\}/.exec(workspace);
  assert.ok(panel, "the shell rule exists");
  assert.match(panel[1], /overflow:\s*clip/, "the shell never becomes a scroll container");
  assert.doesNotMatch(panel[1], /overflow:\s*hidden/, "hidden would still allow programmatic scrolling");
  assert.match(aurora, /width:\s*130%/, "the violet glow still bleeds for the drift");
});

test("the aurora paints three animated waves behind the main panel", () => {
  const waves = rule("#app .aurora-waves");
  assert.ok(waves, "the waves container rule exists");
  assert.match(waves, /z-index:\s*-1/, "the waves sit behind every panel child");
  assert.match(waves, /pointer-events:\s*none/, "the waves never intercept input");

  const base = rule("#app .aurora-glow");
  assert.ok(base, "the shared glow rule exists");
  // The glow background is already a soft radial gradient fading to
  // transparent, so no filter: blur() may remain on it — a large blur pass
  // forces Chromium to keep a full-size intermediate raster per layer, which
  // was the single largest GPU-process memory cost in the app.
  assert.doesNotMatch(base, /filter:\s*blur/, "a smooth gradient must never pay for a blur pass");
  assert.match(base, /will-change:\s*transform, opacity/, "movement stays on the GPU");

  for (const n of [1, 2, 3]) {
    const glow = rule(`#app .aurora-glow-${n}`);
    assert.ok(glow, `glow ${n} exists`);
    const gradients = glow.match(/radial-gradient\(/g) || [];
    assert.ok(gradients.length >= 1, `glow ${n} paints a radial gradient`);
    assert.match(glow, new RegExp(`animation:\\s*aurora-wave-${n} calc\\(\\d+s / var\\(--wave-speed\\)\\)`), `glow ${n} sways on its own wave loop`);
    assert.match(glow, new RegExp(`aurora-fade-${n} calc`), `glow ${n} breathes on the same clock`);
    assert.match(aurora, new RegExp(`@keyframes aurora-wave-${n}`), `wave ${n} keyframes exist`);
    assert.match(aurora, new RegExp(`@keyframes aurora-fade-${n}`), `fade ${n} keyframes exist`);
  }

  // Anchors are the panel percentages the app has always used, now pinned by
  // left/top on each ellipse instead of gradient positions.
  assert.match(rule("#app .aurora-glow-1"), /left:\s*6%;\s*top:\s*2%/, "the violet glow anchors top-left");
  assert.match(rule("#app .aurora-glow-2"), /left:\s*96%;\s*top:\s*98%/, "the teal glow anchors bottom-right");
  assert.match(rule("#app .aurora-glow-3"), /left:\s*84%;\s*top:\s*34%/, "the green glow anchors mid-right");

  // The three keyframe loops are desynchronised (different durations and
  // negative delays) — that is what makes them read as waves, not one drift.
  assert.match(aurora, /aurora-wave-1 calc\(23s \/ var\(--wave-speed\)\) ease-in-out -4s infinite alternate/);
  assert.match(aurora, /aurora-wave-2 calc\(28s \/ var\(--wave-speed\)\) ease-in-out -13s infinite alternate/);
  assert.match(aurora, /aurora-wave-3 calc\(19s \/ var\(--wave-speed\)\) ease-in-out -8s infinite alternate/);
  assert.match(aurora, /--wave-speed:\s*1/, "the CSS default speed is normal until App sets it");
});

test("the header and footer borrow the aurora's corner colours", () => {
  // Every chrome band: the Coding titlebar and status bar, and the header
  // bands of the mode surfaces that a cold start shows first.
  for (const band of [".titlebar", ".status-bar", ".mode-selection-header", ".mode-surface-header"]) {
    assert.ok(
      aurora.includes(`:root:not([data-aurora="off"]) #app ${band}`),
      `chrome tint covers ${band}`,
    );
    assert.ok(
      aurora.includes(`:root[data-aurora="off"] #app ${band}`),
      `the off switch clears ${band}`,
    );
  }
  assert.match(aurora, /:root:not\(\[data-aurora="off"\]\) #app \.titlebar[\s\S]*?\{/, "the tint block starts at the titlebar");
  assert.match(aurora, /:root:not\(\[data-aurora="off"\]\) #app \.titlebar[\s\S]*?background-image:/, "the tint survives theme-style backgrounds");
  assert.match(aurora, /animation:\s*aurora-bar-drift/, "the chrome follows the wash");
  assert.match(aurora, /--aurora-bar-strength-1/, "the chrome tint has its own per-theme strength");
  assert.match(aurora, /prefers-reduced-motion:\s*reduce[\s\S]*?aurora-bar-drift|prefers-reduced-motion:\s*reduce[\s\S]*?animation:\s*none/, "reduced motion stops the chrome drift");
});

test("each theme gets its own strength, and black stays nearly black", () => {
  const light = rule(":root");
  const dark = rule('[data-theme="dark"]');
  const black = rule('[data-theme-variant="pure-dark"]');
  const custom = rule('[data-theme="custom"]');
  for (const block of [light, dark, black, custom]) {
    assert.ok(block, "a strength block exists");
    assert.match(block, /--aurora-s1/, "the violet strength is set");
  }
  const pct = (block) => Number(/--aurora-s1:\s*\.?(\d+(?:\.\d+)?)/.exec(block)?.[1] ?? NaN);
  const lightStrength = pct(light);
  const darkStrength = pct(dark);
  const blackStrength = pct(black);
  assert.ok(lightStrength > darkStrength, "dark wears a dimmer aurora than light");
  assert.ok(darkStrength > blackStrength, "black (pure-dark) wears the dimmest aurora so OLED stays black");
  // The mockup strengths: light 40/34/26, dark 26/22/16, black 16/13/10.
  assert.match(light, /--aurora-s1:\s*\.40;\s*\n\s*--aurora-s2:\s*\.34;\s*\n\s*--aurora-s3:\s*\.26;/);
  assert.match(dark, /--aurora-s1:\s*\.26;\s*\n\s*--aurora-s2:\s*\.22;\s*\n\s*--aurora-s3:\s*\.16;/);
  assert.match(black, /--aurora-s1:\s*\.16;\s*\n\s*--aurora-s2:\s*\.13;\s*\n\s*--aurora-s3:\s*\.10;/);
});

test("custom themes can recolor the aurora through the theme tokens", () => {
  // Each glow consumes the token with the built-in hue as its fallback, so
  // an omitted token keeps the theme default instead of breaking the layer.
  assert.match(aurora, /var\(--theme-aurora-1,\s*var\(--aurora-hue-1\)\)/);
  assert.match(aurora, /var\(--theme-aurora-2,\s*var\(--aurora-hue-2\)\)/);
  assert.match(aurora, /var\(--theme-aurora-3,\s*var\(--aurora-hue-3\)\)/);
  assert.match(aurora, /color-mix\(in srgb,/, "alpha comes from color-mix, proven in refreshed.css");
  // The mockup RGB triplets are kept for rgba()-style consumers.
  assert.match(aurora, /--aurora-hue-1-rgb:\s*143,\s*123,\s*240/);
  assert.match(aurora, /--aurora-hue-2-rgb:\s*47,\s*191,\s*164/);
  assert.match(aurora, /--aurora-hue-3-rgb:\s*103,\s*196,\s*106/);

  // The custom theme system accepts the tokens and the default theme ships
  // them so the editor shows what can be customized.
  for (const token of ["--theme-aurora-1", "--theme-aurora-2", "--theme-aurora-3"]) {
    assert.ok(themeSource.includes(`"${token}"`), `theme.ts whitelists ${token}`);
    assert.ok(themeSource.includes(token) && /DEFAULT_CUSTOM_THEME/.test(themeSource), `${token} appears in the default custom theme`);
  }
});

test("Settings can switch the aurora off, and App emits the switch", () => {
  const offWaves = rule(':root[data-aurora="off"] #app .aurora-waves');
  assert.ok(offWaves, "the off switch hides the waves container");
  assert.match(offWaves, /opacity:\s*0/, "off fades the waves out");
  assert.match(aurora, /:root\[data-aurora="off"\] #app \.aurora-glow,[\s\S]*?animation:\s*none;/, "off stops the drift");
  assert.match(aurora, /:root\[data-aurora="off"\] #app \.aurora-ripple/, "off hides the bloom rings too");
  assert.match(aurora, /visibility:\s*hidden;/, "off leaves no frozen glow behind");

  assert.match(appSource, /import "\.\/aurora\.css";/, "the layer ships in the bundle");
  assert.match(appSource, /data-aurora|dataset\.aurora/, "App reflects the setting onto <html>");
  assert.match(appSource, /aurora_enabled === false \? "off" : "on"/, "absent settings mean on (shipped default)");
  assert.match(appSource, /--wave-speed/, "App publishes the wave speed onto <html>");
  assert.match(appSource, /auroraSpeedDivisor\(/, "App sets the speed from the saved setting");
  assert.match(appSource, /class="aurora-waves"/, "App mounts the waves container");
  assert.match(appSource, /aurora-glow-1/, "App mounts the violet wave");
  assert.match(appSource, /aurora-glow-2/, "App mounts the teal wave");
  assert.match(appSource, /aurora-glow-3/, "App mounts the green wave");
});

test("the Settings picker offers the aurora on/off choice and wave speed", () => {
  assert.match(settingsModal, /aria-label=\{t\("appearance\.auroraBackground"\)\}/, "the group is labeled");
  assert.match(settingsModal, /chooseAurora\(true\)/, "On saves the enabled flag");
  assert.match(settingsModal, /chooseAurora\(false\)/, "Off saves the disabled flag");
  assert.match(settingsModal, /withAurora\(/, "the choice routes through the pure withAurora helper");
  assert.match(settingsModal, /--theme-aurora-1/, "the note points custom-theme users at the tokens");
  assert.match(settingsModal, /aria-label=\{t\("appearance\.auroraWaveSpeed"\)\}/, "the speed group is labeled");
  assert.match(settingsModal, /chooseAuroraSpeed\(/, "speed saves through the pure withAuroraSpeed helper");
  assert.match(settingsModal, /withAuroraSpeed\(/, "the helper is imported");
  assert.match(settingsModal, /AURORA_SPEEDS/, "the three speeds come from one table");
});

test("Appearance has an Aurora subsection that holds the aurora settings", () => {
  assert.match(settingsModal, /aria-label="Appearance section"/, "Appearance has a subsection tab list");
  assert.match(settingsModal, /setAppearanceSubTab\("aurora"\)/, "the Aurora subsection can be opened");
  assert.match(settingsModal, /appearanceSubTab === "aurora"/, "the Aurora subsection renders its own panel");
  // The on/off and speed controls live inside the subsection, not the main panel.
  const auroraPanel = settingsModal.slice(settingsModal.indexOf('appearanceSubTab === "aurora"'));
  assert.match(auroraPanel, /aria-label=\{t\("appearance\.auroraBackground"\)\}/, "on/off lives in the Aurora subsection");
  assert.match(auroraPanel, /aria-label=\{t\("appearance\.auroraWaveSpeed"\)\}/, "speed lives in the Aurora subsection");
  const mainPanel = settingsModal.slice(0, settingsModal.indexOf('<div class="opt-card-copy"><h4>{t("appearance.auroraBackground")}</h4><p>Animated waves'));
  assert.doesNotMatch(mainPanel, /aria-label=\{t\("appearance\.auroraWaveSpeed"\)\}/, "speed is not duplicated in the main Appearance panel");
  assert.match(settingsModal, /appearance\.openAuroraSettings/, "the main panel links into the subsection");
});

test("the bloom style pulses centered orbs with rings, on the shared speed and brightness", () => {
  // The bloom mockup, adapted to the app layer: same DOM, restyled geometry.
  // Centers are the points just inside the corners (violet 12% 8%, teal
  // 90% 92%, green 84% 34%), the clocks are desynchronised (8s / 10s / 7.5s
  // with negative delays), durations divide by --wave-speed (not a second
  // speed token), and every alpha scales by --aurora-brightness.
  for (const [n, left, top, duration, delay] of [
    [1, "12%", "8%", "8s", ""],
    [2, "90%", "92%", "10s", " -3.5s"],
    [3, "84%", "34%", "7.5s", " -5.5s"],
  ]) {
    const glow = rule(`:root[data-aurora-style="bloom"] #app .aurora-glow-${n}`);
    assert.ok(glow, `bloom glow ${n} exists`);
    assert.ok(glow.includes(`left: ${left};`), `bloom glow ${n} centers horizontally on its point`);
    assert.ok(glow.includes(`top: ${top};`), `bloom glow ${n} centers vertically on its point`);
    assert.match(glow, new RegExp(`animation:\\s*aurora-bloom-${n} calc\\(${duration.replace(".", "\\.")} / var\\(--wave-speed\\)\\) ease-in-out${delay} infinite`), `bloom glow ${n} pulses on its own clock`);
    assert.match(aurora, new RegExp(`@keyframes aurora-bloom-${n}`), `bloom ${n} keyframes exist`);

    const ripple = rule(`:root[data-aurora-style="bloom"] #app .aurora-ripple-${n}`);
    assert.ok(ripple, `bloom ring ${n} exists`);
    assert.match(ripple, new RegExp(`animation:\\s*aurora-ripple-${n} calc`), `ring ${n} rides the bloom clock`);
    assert.match(aurora, new RegExp(`@keyframes aurora-ripple-${n}`), `ring ${n} keyframes exist`);
  }

  // The shared bloom restyle: rounder shape, one-pixel aspect — and, like the
  // waves style, no blur pass on top of an already-smooth gradient.
  const bloomBase = rule(':root[data-aurora-style="bloom"] #app .aurora-glow');
  assert.ok(bloomBase, "the bloom base restyle exists");
  assert.doesNotMatch(bloomBase, /filter:\s*blur/);
  assert.match(bloomBase, /aspect-ratio:\s*1/);

  // Rings are invisible outside bloom style and under the off switch.
  const rippleBase = rule("#app .aurora-ripple");
  assert.ok(rippleBase, "the shared ring rule exists");
  assert.match(rippleBase, /opacity:\s*0/, "rings stay hidden in waves style");
  assert.match(aurora, /:root\[data-aurora="off"\] #app \.aurora-ripple/, "the off switch hides the rings too");
  assert.match(aurora, /prefers-reduced-motion:[\s\S]*?aurora-ripple/, "reduced motion stops the rings");

  // App wiring: the style attribute, the brightness token and the rings.
  assert.match(appSource, /dataset\.auroraStyle/, "App reflects the style onto <html>");
  assert.match(appSource, /auroraStyleValue\(/, "App resolves the style from the saved setting");
  assert.match(appSource, /--aurora-brightness/, "App publishes the brightness onto <html>");
  assert.match(appSource, /auroraBrightnessFactor\(/, "App sets brightness from the saved setting");
  for (const n of [1, 2, 3]) {
    assert.match(appSource, new RegExp(`aurora-ripple-${n}`), `App mounts bloom ring ${n}`);
  }

  // The Settings pickers: style and brightness join on/off and speed in the
  // Aurora subsection, each saved through its pure helper.
  assert.match(settingsModal, /aria-label=\{t\("appearance\.auroraStyle"\)\}/, "the style group is labeled");
  assert.match(settingsModal, /chooseAuroraStyle\(/, "style saves through the pure withAuroraStyle helper");
  assert.match(settingsModal, /withAuroraStyle\(/, "the style helper is imported");
  assert.match(settingsModal, /AURORA_STYLES/, "the two styles come from one table");
  assert.match(settingsModal, /aria-label=\{t\("appearance\.auroraBrightness"\)\}/, "the brightness group is labeled");
  assert.match(settingsModal, /chooseAuroraBrightness\(/, "brightness saves through the pure withAuroraBrightness helper");
  assert.match(settingsModal, /withAuroraBrightness\(/, "the brightness helper is imported");
  assert.match(settingsModal, /AURORA_BRIGHTNESSES/, "the three brightnesses come from one table");
  const auroraPanel = settingsModal.slice(settingsModal.indexOf('appearanceSubTab === "aurora"'));
  assert.match(auroraPanel, /aria-label=\{t\("appearance\.auroraStyle"\)\}/, "style lives in the Aurora subsection");
  assert.match(auroraPanel, /aria-label=\{t\("appearance\.auroraBrightness"\)\}/, "brightness lives in the Aurora subsection");
});

test("the brightness setting scales every aurora alpha, waves and bloom alike", () => {
  // The token default is the shipped look; App overwrites it from settings.
  assert.match(rule(":root"), /--aurora-brightness:\s*1;/, "the CSS default brightness is normal");
  // Waves: first and second stops of each glow.
  for (const n of [1, 2, 3]) {
    const glow = rule(`#app .aurora-glow-${n}`);
    assert.ok(glow, `wave glow ${n} exists`);
    assert.match(glow, /var\(--aurora-s\d\) \* var\(--aurora-brightness\)/, `wave glow ${n} alpha follows the brightness`);
  }
  // Bloom glows and rings: capped scaling so Bright never blows the theme out.
  assert.match(aurora, /min\(\.85, var\(--aurora-s1\) \* var\(--aurora-brightness\)\)/, "bloom alpha is capped");
  // Chrome tint follows the same factor.
  assert.match(aurora, /calc\(var\(--aurora-bar-strength-1\) \* var\(--aurora-brightness\)\)/, "the header tint follows brightness");
  assert.match(aurora, /calc\(var\(--aurora-bar-strength-2\) \* var\(--aurora-brightness\)\)/, "the footer tint follows brightness");
});

test("the style buttons carry live previews of each motion", () => {
  // Each style button shows a miniature live aurora, so the user sees
  // Waves drift and Bloom pulse before picking. The previews reuse the
  // real keyframes and the shared speed / brightness tokens.
  assert.match(settingsModal, /aurora-preview-\$\{style\.id\}/, "each style button mounts its preview window");
  for (const part of ["aurora-preview-violet", "aurora-preview-teal", "aurora-preview-green"]) {
    assert.match(settingsModal, new RegExp(part), `the preview mounts the ${part} light`);
  }

  const box = rule("#app .aurora-preview");
  assert.ok(box, "the preview stage rule exists");
  assert.match(box, /position:\s*absolute/, "the preview fills its button");
  assert.match(box, /inset:\s*0/, "the preview covers the whole button");
  assert.match(box, /overflow:\s*hidden/, "the preview clips its own bleed");
  assert.match(box, /pointer-events:\s*none/, "the preview never blocks the button");
  assert.match(settingsModal, /aurora-style-card/, "the whole style button is the stage");

  // Waves preview: the same wave + fade keyframes as the panel.
  for (const n of [1, 2, 3]) {
    const glow = rule(`#app .aurora-preview-waves .aurora-preview-${["violet", "teal", "green"][n - 1]}`);
    assert.ok(glow, `waves preview light ${n} exists`);
    assert.match(glow, new RegExp(`aurora-wave-${n} calc`), `waves preview light ${n} sways on the panel wave loop`);
    assert.match(glow, new RegExp(`aurora-fade-${n} calc`), `waves preview light ${n} breathes on the panel fade loop`);
  }

  // Bloom preview: orbs pulse from their own centers, one carries a ring.
  for (const [part, duration] of [["violet", "8s"], ["teal", "10s"], ["green", "7.5s"]]) {
    const glow = rule(`#app .aurora-preview-bloom .aurora-preview-${part}`);
    assert.ok(glow, `bloom preview light ${part} exists`);
    assert.match(glow, /transform-origin:/, `bloom preview ${part} pulses from its own center`);
    assert.ok(glow.includes("animation: aurora-preview-bloom calc(" + duration + " / var(--wave-speed))"), `bloom preview ${part} runs on the shared speed`);
  }
  assert.match(aurora, /@keyframes aurora-preview-bloom/, "the preview pulse keyframes exist");
  assert.match(aurora, /@keyframes aurora-preview-ring/, "the preview ring keyframes exist");
  const ring = rule("#app .aurora-preview-bloom .aurora-preview-green::after");
  assert.ok(ring, "the bloom preview green orb carries a ring");
  assert.match(ring, /aurora-preview-ring calc/, "the ring expands on the bloom clock");

  // The previews follow the saved speed and brightness, rest when the
  // aurora is off, and freeze under reduced motion.
  assert.match(aurora, /var\(--aurora-brightness\)/, "preview alphas follow the brightness setting");
  assert.match(aurora, /:root\[data-aurora="off"\] #app \.aurora-preview-violet/, "off rests the previews");
  assert.match(aurora, /prefers-reduced-motion:[\s\S]*?aurora-preview-green::after/, "reduced motion freezes the previews");
});

test("the flower style blooms fixed petals with a wide glow up and down", () => {
  // The merged mockup's third style: a fixed petal fan (never one of the
  // sampled spots), two layers, a breathing core and halo, and a wide
  // open/close range so the flower reads as blooming, not shimmering.
  assert.match(aurora, /:root\[data-aurora-style="flower"\] #app \.aurora-waves \.aurora-flower-scene/, "the flower scene paints only in flower style");

  const petal = rule("#app .aurora-blade");
  assert.ok(petal, "the petal blade rule exists");
  assert.match(petal, /calc\(var\(--petal-a\) \* 45% \* var\(--aurora-brightness\)\)/, "every petal alpha follows the petal strength and the brightness");
  assert.match(petal, /calc\(var\(--cycle, 12s\) \/ var\(--wave-speed\)\)/, "the petals share the one speed divisor");

  // Both petal layers and all nineteen petals carry geometry.
  assert.match(aurora, /--L: 33vmin/, "the outer layer is the wide petal ring");
  assert.match(aurora, /--L: 26vmin/, "the inner layer is the tight petal ring");
  assert.equal((aurora.match(/aurora-petal-layer-1 \.aurora-petal:nth-child/g) || []).length, 10, "the outer fan has ten petals");
  assert.equal((aurora.match(/aurora-petal-layer-2 \.aurora-petal:nth-child/g) || []).length, 9, "the inner fan has nine petals");

  // The glow up / glow down is wide on purpose.
  const bloomStart = aurora.indexOf("@keyframes aurora-petal-bloom");
  const bloom = aurora.slice(bloomStart, aurora.indexOf("@keyframes aurora-core-bloom"));
  assert.ok(bloomStart > 0, "the petal bloom keyframes exist");
  assert.match(bloom, /opacity: \.48/, "a petal dims to under half light");
  assert.match(bloom, /opacity: 1;/, "and opens to full light");
  assert.match(aurora, /@keyframes aurora-core-bloom/, "the core breathes on its own clock");
  assert.match(aurora, /@keyframes aurora-halo-bloom/, "the halo breathes too");
  assert.match(aurora, /@keyframes aurora-flower-drift/, "the fan drifts slowly so it never looks frozen");

  // App mounts the fixed scene once, and the picker offers the third style.
  assert.match(appSource, /AuroraFlower/, "App mounts the petal fan");
  assert.match(appSource, /aurora-wash-1/, "App mounts the fixed anchor washes");
  assert.match(aurora, /#app \.aurora-style-card \.aurora-preview-flower/, "the flower button previews the same fan");
});

test("the waves and bloom lights ride sampled, wandering spots", () => {
  // The merged mockup moves the lights to random, well-spread points and
  // relocates them only while they are dimmed. The flower is exempt.
  assert.match(appSource, /class="aurora-spot aurora-spot-1"/, "App mounts the spot carriers");
  assert.match(appSource, /startAuroraSpots\(\)/, "App starts the sampler");
  assert.match(aurora, /#app \.aurora-spot,\s*#app \.aurora-wx,\s*#app \.aurora-wy \{ display: contents; \}/, "without the script the lights keep their own anchors");
  assert.match(aurora, /:root\[data-aurora-spots="on"\] #app \.aurora-spot \{/, "the sampled point becomes a real box");
  assert.match(aurora, /@keyframes aurora-wander-x/, "the first wander axis exists");
  assert.match(aurora, /@keyframes aurora-wander-y/, "the second wander axis exists");
  assert.match(aurora, /@keyframes aurora-spot-dip/, "the glow-down that hides the move exists");
  assert.match(aurora, /:root\[data-aurora-spots="on"\] #app \.aurora-glow-1 \{ width: 92vmin; \}/, "sampled lights use the mockup geometry");

  const sampler = readFileSync(join(here, "..", "src", "aurora.ts"), "utf8");
  assert.match(sampler, /root\.dataset\.auroraStyle === "flower"/, "the flower never moves");
  assert.match(sampler, /prefers-reduced-motion/, "reduced motion never moves anything");
  assert.match(sampler, /AUTO_MIN_MS = 10_000/, "the auto re-roll starts at ten seconds");
  assert.match(sampler, /AUTO_MAX_MS = 20_000/, "and never waits longer than twenty");
});

test("a custom theme can recolour the aurora from the Custom palette editor", () => {
  // The aurora colours are part of the custom theme: three pickers write
  // --theme-aurora-1/2/3 into the theme code, and every aurora layer reads
  // those tokens, so the waves, the bloom, the flower petals and the chrome
  // tint all follow one choice.
  assert.match(themeSource, /export function setThemeColor\(/, "theme.ts can write one token back into the theme code");
  assert.match(themeSource, /export function themeColorHex\(/, "theme.ts gives the pickers a hex value");
  assert.match(themeSource, /JSON\.parse\(source\.trim\(\)\)/, "a JSON theme keeps its shape");
  assert.match(themeSource, /const declaration = new RegExp/, "a CSS theme is edited in place");

  assert.match(settingsModal, /aria-label=\{t\("appearance\.auroraColors"\)\}/, "the pickers form one labelled group");
  for (const token of ["--theme-aurora-1", "--theme-aurora-2", "--theme-aurora-3"]) {
    assert.ok(settingsModal.includes(token), `the editor offers ${token}`);
  }
  assert.match(settingsModal, /setThemeColor\(value, field\.token/, "a picker writes its token");
  assert.match(settingsModal, /themeColorHex\(parsed\.colors\[field\.token\]/, "a picker shows the saved colour");
  assert.match(settingsModal, /type="color"/, "the control is a real colour picker");
  const styles = readFileSync(join(here, "..", "src", "styles.css"), "utf8");
  assert.match(styles, /\.custom-theme-aurora \{/, "the picker row has its own layout");

  // Every aurora layer reads the custom tokens.
  assert.match(aurora, /--petal-c: color-mix\(in srgb, var\(--theme-aurora-1, var\(--aurora-hue-1\)\)/, "the flower petals follow the custom hues");
  assert.match(aurora, /var\(--theme-aurora-2, var\(--aurora-hue-2\)\)/, "the second hue follows too");
});

test("the aurora pauses every animation while the window is hidden", () => {
  // A hidden or minimized window must not keep the compositor animating an
  // off-screen decorative background. aurora.ts owns the flag on visibilitychange.
  assert.match(
    aurora,
    /:root\[data-aurora-paused="1"\] #app \[class\*="aurora-"\] \{\s*animation-play-state:\s*paused !important;/,
    "the pause rule targets every aurora layer"
  );
  const auroraTs = readFileSync(join(here, "..", "src", "aurora.ts"), "utf8");
  assert.match(auroraTs, /addEventListener\("visibilitychange", onVisibility\)/, "the flag follows document visibility");
  assert.match(auroraTs, /dataset\.auroraPaused = "1"/, "hidden sets the pause flag");
  assert.match(auroraTs, /delete root\.dataset\.auroraPaused/, "visible clears it, cleanup removes the listener");
});
