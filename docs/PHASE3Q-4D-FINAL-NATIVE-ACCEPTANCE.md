# Phase 3Q-4D — Final native acceptance sweep

Scope: installed-skill workflow, update-diff workflow, toast stacking at short
window heights. Verification-first; two small defects found and corrected.

Acceptance build: isolated identifier `com.neelima.ckptacceptance`
(`.tmp/3q4d/tauri.3q4d.conf.json`), disposable WebView2 profile and disposable
workspace under `%TEMP%`, own CDP port 9376. The shipping profile and the user's
workspace were never opened.

## 1. Root causes of the two defects

### D-1 — Settings → Skills hid the "locally edited" state

`installed()` returns `modified_files` for every installed skill (a managed hash
that no longer matches). The Marketplace pane rendered it; `SkillsPanel` — the
same list inside Settings, where **Check update** also lives — did not render
the field at all. A user who edited a `SKILL.md` saw a clean row there, while an
update would silently preserve the edit and the update dialog itself said
"locally edited; will be preserved".

Evidence (before): same skill, two surfaces —
`.tmp/3q4d/skills-log.json` → `fixture-states-rendered` (`editedMarked: false`),
and `.tmp/3q4d/skills-settings-vs-marketplace.png` (Marketplace shows
"Locally edited files preserved during updates: SKILL.md", Settings showed
nothing; `modifiedWarnings: 0` vs `1`).

Fix: one line in [SkillsPanel.tsx](../ui/src/components/SkillsPanel.tsx) renders
the same `.modified-warning` line the Marketplace uses, with identical wording.
No data, handler or permission change.

### D-2 — the third compact toast was dropped from the accessibility tree

In a short window with a dialog open, the stack keeps the two newest
notifications and removed every older one with `display: none`. A `display:none`
node leaves the accessibility tree, so the notification was not announced either
— the message was silently lost, not just hidden. The project already states the
rule elsewhere (`.sr-only`: "clipped rather than display:none — a display:none
node is not announced").

Fix: [verde.css](../ui/src/verde.css) clips the overflow toast instead
(`position:absolute; 1px; clip-path: inset(50%)`), which keeps it in the live
region and out of the visible stack. Measured natively at 900×560 with Settings
open: 3 toasts in the DOM, 2 in flow (27 px, one line, ellipsis), 1 clipped
(`position:absolute`, `clip-path: inset(50%)`), stack bottom 552 vs dialog bottom
489, action row 435–488 not covered.

## 2. Files changed

| File | Change |
| --- | --- |
| `ui/src/components/SkillsPanel.tsx` | render `modified_files` (D-1) |
| `ui/src/verde.css` | clip the third compact toast instead of `display:none` (D-2) |
| `ui/tests/settings-jsdom.test.js` | new test: Settings skill list reports locally edited files; stub returns `skillsList` fixtures |
| `ui/tests/uiPrimitives.test.js` | compact-stack test now asserts clipped-not-dropped (stricter than the old `display:none` assertion) |
| `ui/tests/toast-css.test.js` | new: stack placement, compact rule, overflow rule, four tones, live region |
| `package.json` | `test:ui` includes `toast-css.test.js` |

No Rust, provider, permission, approval or execution code was touched.

## 3. Installed-skill native results (14/14)

`.tmp/3q4d/skills-log.json`, binary with the D-1 fix.

| Step | Result |
| --- | --- |
| Settings → Skills opens | panel + both fixtures listed |
| fixture states | clean row: no marker; edited row: "Locally edited files preserved during updates: SKILL.md" |
| Inspect (keyboard) | button focused, Enter opens `SKILL.md` (12 lines, heading present) |
| Enable toggle (keyboard) | Space unchecks `Fixture Clean`; survives Refresh |
| Uninstall → Escape | dialog `role=dialog aria-modal=true`, focus starts on **Cancel**, Escape cancels, focus returns to Uninstall, skill still listed |
| Uninstall → Cancel | no removal |
| Uninstall → Confirm | row and folder both gone |
| invalid repo | error toast "Enter a valid public GitHub repository URL.", no preview block, no stuck "Working…" |
| real preview | `anthropics/skills` / `skills/discernment-nudge`: 2 files, 10 492-char SKILL.md, install button enabled |
| install confirm | dialog "Install discernment-nudge? … License: unknown — review the repository before use.", confirm → success toast "Skill ready…", row added, folder on disk |
| Check update (clean) | "Installed vs GitHub preview"; 10 488 chars each side, identical content |
| update approval | Confirm update → success toast, diff closes, bytes unchanged (identical remote) |
| update rejection | local marker present in the **Installed** column and absent from **GitHub preview**; leaving the review wrote nothing (`markerPreserved: true`) |
| external windows | exactly one page target (`http://tauri.localhost/`) — no provider/browser window opened |

## 4. Update-diff native results (10/10)

`.tmp/3q4d/diff-log.json`, `.tmp/3q4d/extra-log.json`.

Review of a pending write to `src/long.ts` (240 lines):

| Check | Result |
| --- | --- |
| header | "Review change", path `src/long.ts`, chip "Writes on apply" |
| sides | Original 242 lines / Proposed 243 lines · +1 line |
| consequence | "Nothing is written until you apply. Cancel keeps the file exactly as it is." |
| distinction | 1 changed line, 1 changed-text span, 2 panes, read-only (`contenteditable=false`), gutters present |
| scroll | `.cm-mergeView` viewport 480 px over 4 621 px; a real wheel moves it (0 → 1 200); at max scroll the last document line (`row240`) is in view at both 1280×800 and 900×560 |
| horizontal | page `scrollWidth == innerWidth` at both sizes; pane horizontal overflow 0 |
| Escape | closes, file unchanged, draft kept (tab still dirty) |
| Cancel | closes, file unchanged |
| Apply | modal closes, toast "Saved src/long.ts", file = exactly the reviewed draft (prefix marker + original body, 6 287 bytes), tab clean, Review & save disabled again |

Focus after close returned to the editor's content node — the review captured
`document.activeElement` at open time, and in this harness the trigger was
clicked programmatically, so the editor (not the button) was focused. A pointer
click focuses the button first and restores to it, which is the 3Q-4B tested path.

## 5. Toast results

`.tmp/3q4d/toasts-log.json`, `.tmp/3q4d/extra-log.json`. All toasts came from
real actions (empty-field validation, invalid custom theme, settings save,
easter egg); nothing was injected into the store.

| Scenario | 1280×800 | 900×560 |
| --- | --- | --- |
| single warn toast | 284×39 at (981, 56); below titlebar, right of rail, inside viewport | compact 256×27, stack bottom 552, 10 px from the viewport edge |
| three simultaneous | 3 visible, tops 56/103/149, 8 px gaps, no overlap, order oldest→newest | with dialog: 2 visible + 1 clipped, no overlap with dialog (bottom 489) or its action row (435–488) |
| semantic levels | success `rgb(53,212,149)` glyph on emerald-tinted border; error `rgb(224,132,132)`; warn `rgb(229,161,61)`; info neutral `rgb(38,49,43)` — four distinct tones, all full-perimeter (no left stripe) | same tokens |
| with a dialog | stack moves below the dialog (`top:auto; bottom:10px`) | two one-line toasts, 12 px font, ellipsis, `Save settings`/`Cancel` clear |
| auto-dismiss | gone after ~6.8 s, no residue | same |
| composer | stack bottom 188 vs composer top 405 — neither the box nor the arrow row is covered | n/a (composer hidden while Settings is open) |
| themes | dark and light measured; pure dark (`data-theme=dark`, `data-theme-variant=pure-dark`) warn border `srgb(.393,.331,.182)` | light |
| reduced motion | duration `1e-06s`, opacity 1, still `display:flex` — the message is never suppressed | same rule |

Screenshots: `toasts-1280-dark-single.png`, `toasts-1280-dark-triple.png`,
`toasts-1280-dark-chat.png`, `toasts-1280-dark-error.png`,
`toasts-1280-dark-levels.png`, `toasts-1280-dark-info.png`,
`toasts-1280-reduced.png`, `toasts-1280-pure-dark.png`,
`toasts-1280-light-triple.png`, `toasts-900x560-dark-dialog.png`,
`toasts-900x560-light-triple.png`, `toasts-900x560-clipped-third.png`.

## 6. Tests and builds

| Check | Result |
| --- | --- |
| `npm run test:ui` | **379 / 379 pass** (was 373: +1 Settings skill state, +5 toast CSS) |
| `tsc --noEmit` | clean |
| `npm run build` (Vite) | exit 0 |
| `tauri build --debug --no-bundle --config .tmp/3q4d/tauri.3q4d.conf.json` | exit 0 (twice; the first attempt only failed because the running app held the exe) |
| adapter suites | 60 / 60 pass |
| `cargo test --lib skills` | 7 / 7 pass, four consecutive runs |
| full Rust suite | not run — no Rust file changed |

One observed failure: the first `cargo test skills` run after stopping the app
reported `local_install_update_preserves_edits_and_recovers_failed_staging`
failing at the update assertion. It did not reproduce in four subsequent runs
(including a diagnostic build that printed the error path, which then passed),
and `skills.rs` is unmodified in this working tree. Recorded as an unexplained
one-off, not as a pass.

## 7. Remaining limitations

- The skill update *approval* was exercised on an unmodified skill (remote ==
  installed), so "applies only the reviewed update" is proven by the file-save
  diff rather than by a skill whose content differs. The edited-skill path was
  verified for *rejection* only.
- License detection reported `unknown` for `anthropics/skills`, whose directory
  carries `LICENSE.txt`; the UI's conservative "review the repository" fallback
  is correct behaviour but the licence is not recognised.
- Toasts: the 6-second auto-dismiss means "four levels at once" was not captured
  in one frame; each level was measured individually plus warn+error together.
  The clipped third toast is present and announced but its text is not visible;
  it disappears with its own 6-second timer.
- Reduced motion was emulated through CDP, not toggled in Windows.
- A real screen reader was not run; the live-region retention is verified
  structurally.
- The one-off Rust skills failure above remains unexplained.
