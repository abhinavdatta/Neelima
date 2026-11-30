# Phase 3Q-4C — Motion, reduced motion and the terminal body's focus treatment

Checkpoint: 3Q-4C (third of the 3Q-4 phase). Scope: motion consistency, the reduced-motion policy, and
the terminal focus treatment 3Q-4A left open. No redesign, no palette change, no provider/approval/file
work, no dependency added.

Branch `fix/vite-security`. Nothing committed, pushed, reset or stashed.

---

## 1. Findings and root causes

| # | Finding | Cause |
|---|---|---|
| C-1 | The Verde layer had drifted into three durations (.12s / .14s / .16s) all on plain `ease`, while `styles.css` used a fourth vocabulary (120/140/160/180 ms) plus a prepared-but-unused `--ease-standard` token | Each surface was tuned in place; no scale was ever defined for the design layer, so every new rule copied a nearby number |
| C-2 | Reduced motion covered transitions but **not delays**: the catch-all set `transition-duration`/`animation-duration` to `.001ms` and left `transition-delay`/`animation-delay` untouched | The block was written for the animations that existed then (the easter egg and a loading bar); a delayed transition would still have fired late under `reduce` |
| C-3 | `.main-panel` declared a 400 ms `panel-arrive` slide in `styles.css` **and** `#app .main-panel { animation: none }` in `verde.css` cancelled it | The Verde frameless shell replaced the legacy glass card but left its animation behind: two competing declarations and a dead keyframe set |
| C-4 | The terminal body had **no focus indication at all**. xterm takes focus through its helper textarea, and nothing in the Verde layer responded to that: a keyboard user could not tell whether keystrokes would reach the shell or the composer | The 3Q-3/3Q-4 focus work covered buttons, tabs, menus and dialogs — all of which are their own focus targets. The terminal is a region whose focus lives inside a third-party subtree, so none of those rules applied |

---

## 2. Files changed

| File | Change |
|---|---|
| `ui/src/verde.css` | New motion tokens (`--v-dur-quick: .12s`, `--v-dur-base: .16s`, `--v-ease: cubic-bezier(.2,.6,.3,1)`). All nine Verde `transition:` declarations now use them — same intent, one scale. New terminal focus treatment: `.term-host::after` is a transparent, `pointer-events: none` overlay that takes the accent border + inset glow only under `.term-host:focus-within`. |
| `ui/src/styles.css` | The single reduced-motion policy is kept in place and completed: `animation-delay: 0s !important` and `transition-delay: 0s !important` added, with a comment stating what it deliberately does **not** touch (outlines, box-shadows, colours — focus feedback). Dead `panel-arrive` animation and its `@keyframes` removed from `.main-panel`. |
| `ui/tests/motion-css.test.js` | **New, 8 tests.** The motion contract, read from the real stylesheets. |
| `ui/tests/terminal-focus-css.test.js` | **New, 5 tests.** The terminal focus contract, plus proof that xterm is still the renderer. |
| `package.json` | Both new test files registered in `test:ui`. |

No component code changed: the terminal is still xterm.js + the same PTY, and no JS focus management was
needed for the ring.

---

## 3. Motion and reduced-motion behaviour — before / after

| | Before | After |
|---|---|---|
| Durations in the design layer | .12s, .14s, .16s (ad hoc per rule) | Two tokens: `.12s` quick (colour/border/1px transform), `.16s` base (surface shape/elevation) |
| Easing in the design layer | `ease` keyword, plus an unused `--ease-standard` elsewhere | One shared `cubic-bezier(.2,.6,.3,1)`, used by every Verde transition |
| Delayed transitions under `reduce` | delays untouched (`transition-delay` survived) | `0s !important` on both durations and delays |
| Infinite keyframe animations under `reduce` | shortened but iteration count still 1 — measured live: `stream-pulse` ran `1.4s`/`infinite` | `1e-06s`/`1` (measured), with the two looping indicators keeping a deliberate static state |
| Shell entrance | 400ms slide declared, then cancelled by Verde | single declaration, none — the shell is on screen before first paint |
| Focus rings under `reduce` | preserved | preserved (asserted in the stylesheet test **and** measured live: `outline: solid`, accent colour) |

Native measurement, emulating the OS setting through CDP `Emulation.setEmulatedMedia` (nothing patched in
the page), 1280×800, dark:

| Element | normal | `prefers-reduced-motion: reduce` | restored |
|---|---|---|---|
| `.composer-box` transition | `0.16s, 0.16s` | `1e-06s` | `0.16s, 0.16s` |
| `.rail-button` transition | `0.16s ×3` | `1e-06s` | — |
| `.term-host::after` transition | `0.12s` | `1e-06s` | — |
| `.stream-dot` animation | `stream-pulse 1.4s infinite` | `1e-06s`, 1 iteration | `1.4s infinite` |
| `.rail-button:focus` outline under reduce | — | `solid`, `rgb(34,192,125)` | — |

Dialogs need no reduced-motion special case: they appear with no transition or entrance animation at all
(measured `transition-duration: 0s`, `animation-name: none`), which is also the safest behaviour for a
surface the user must act on.

---

## 4. Terminal focus behaviour — before / after

**Before:** no visual difference between a focused and an unfocused terminal; the only cue was the caret.

**After:** while the terminal holds focus, its region shows a 1 px emerald border plus a soft inset glow,
built from `--v-accent` so all themes follow. Nothing is painted when it does not hold focus, and the
overlay is `pointer-events: none`, so clicks, drags, selection and the scrollbar pass straight through to
xterm. The ring is a pseudo-element on the host, not a border on it, so it cannot resize the xterm viewport
or disturb the fit/resize path.

Native measurements (dark 1280×800):

| Step | `document.activeElement` | `.term-host::after` border |
|---|---|---|
| Terminal opened | `textarea.xterm-helper-textarea` (inside the host) | `rgb(34,192,125)` + inset glow |
| Composer focused | composer textarea, outside the host | `rgba(0,0,0,0)`, `box-shadow: none` |
| Terminal clicked again | helper textarea, inside the host | `rgb(34,192,125)` again |

Themes (ring colour, measured after committing each theme through the real Settings dialog):
light `rgb(14,169,104)`, dark `rgb(34,192,125)`, pure dark (`data-theme="dark"`,
`data-theme-variant="pure-dark"`) `rgb(34,192,125)`.

PTY and rendering preserved: real input typed through `Input.insertText` + Enter echoed
`echo 3q4c-terminal` → `3q4c-terminal` into `.xterm-rows`; a marker set on the `.xterm` node survived rail
and view switches (same instance, same scrollback, 7 rows), and the host resized to 780×180 at 900×560 with
the output intact.

---

## 5. Test and build results

| Check | Command | Result |
|---|---|---|
| TypeScript | `ui/node_modules/.bin/tsc --noEmit` | pass (`TSC_OK`) |
| UI tests | `npm run test:ui` | **373 / 373 pass**, 0 fail (was 360: +8 motion, +5 terminal focus) |
| Vite production build | `npm --prefix ui run build` | exit 0 |
| Tauri debug build | `tauri build --debug --no-bundle --config .tmp/topnav/tauri.topnav.conf.json` | exit 0 |
| Rust tests | — | not run: no Rust file changed |
| Extension tests | — | not run: no browser-extension file changed |

New assertions worth naming, because they fail loudly on the regressions this checkpoint is about:

- exactly one catch-all reduced-motion block, with zeroed durations **and** delays;
- that block never touches `outline`, `box-shadow`, `visibility` or `display` (focus cues stay);
- every Verde `transition:` uses `--v-dur-*` and `--v-ease` — no raw duration, no keyword curve, no delay;
- the duration scale stays ≤ 200 ms;
- durations are declared once on `:root`, never per theme;
- the terminal ring is `:focus-within`-scoped, `pointer-events: none`, token-coloured, and invisible when
  unfocused;
- xterm is still the renderer (`new Terminal(`, `.open(host)`, `term.focus()`);
- the dead `panel-arrive` shell animation cannot come back.

---

## 6. Native verification

Isolated `com.neelima.ckptacceptance` build, disposable WebView2 profile and temp workspace, real input
events plus CDP media emulation for the OS reduced-motion setting; themes switched through the real
Settings dialog.

| Scenario | 1280×800 | 900×560 |
|---|---|---|
| Terminal opened from the titlebar control | focus inside `.term-host`, ring emerald | same, host 780×180 |
| Focus leaves to the composer | ring gone (`rgba(0,0,0,0)`, no shadow) | — |
| Focus returns by clicking the body | ring back | — |
| Input / PTY echo | `3q4c-terminal` echoed | retained after resize |
| Persistence across view switches | same `.xterm` node, output intact | — |
| Reduced motion on → off | durations `1e-06s` → `0.16s`, animation `1.4s infinite` → `1e-06s`/1 → back | — |

Evidence: `.tmp/3q4c/accept-log.json`, `accept.js`, and five screenshots —
`3q4c-1280-dark-terminal-focused.png`, `3q4c-1280-dark-terminal-unfocused.png`,
`3q4c-1280-light-terminal.png`, `3q4c-1280-pure-dark-terminal.png`, `3q4c-900x560-dark-terminal.png`.
The acceptance app was stopped and its PID verified gone.

---

## 7. Remaining limitations

1. **Reduced motion was emulated, not set in Windows.** `Emulation.setEmulatedMedia` feeds the same media
   query the OS setting produces, but nobody toggled the Windows "Animation effects" switch to confirm the
   WebView picks it up from the OS. If that binding ever failed, the emulated test would still pass.
2. **No motion is visible in a still.** The evidence is computed style at both settings plus the stylesheet
   contract, not a recorded animation. A visual check of a transition mid-flight was not performed.
3. **Legacy `styles.css` rules keep their own timings.** The checkpoint harmonised the Verde design layer
   (the layer that wins in the cascade). Older declarations in `styles.css` that Verde overrides were left
   alone rather than migrated, to keep this change bounded — they are superseded, not live.
4. **Custom themes** inherit the same tokens, but only light, dark and pure dark were exercised natively; a
   user-authored `custom_theme` palette was not re-checked for ring contrast.
5. **The terminal ring is 1 px + a soft glow.** At 200 % display scaling it stays 1 px (it is not
   DPR-scaled); it was verified at the default scaling of the acceptance machine only.
