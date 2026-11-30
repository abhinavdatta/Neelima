# Consolidated phase record

This file preserves the complete source records below in chronological/document order. The original root paths remain as short links to this consolidated record.

---

## Source record: PHASE3Q-4D-FINAL-NATIVE-ACCEPTANCE.md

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

Fix: one line in [SkillsPanel.tsx](../../../ui/src/components/SkillsPanel.tsx) renders
the same `.modified-warning` line the Marketplace uses, with identical wording.
No data, handler or permission change.

### D-2 — the third compact toast was dropped from the accessibility tree

In a short window with a dialog open, the stack keeps the two newest
notifications and removed every older one with `display: none`. A `display:none`
node leaves the accessibility tree, so the notification was not announced either
— the message was silently lost, not just hidden. The project already states the
rule elsewhere (`.sr-only`: "clipped rather than display:none — a display:none
node is not announced").

Fix: [verde.css](../../../ui/src/verde.css) clips the overflow toast instead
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


---

## Source record: PHASE3Q-4D-FOLLOWUP-EDITED-UPDATE.md

# 3Q-4D follow-up — edited-skill update approval & Rust test flake

Isolated build only: identifier `com.neelima.ckptacceptance`
(`.tmp/3q4d-followup/tauri.3q4df.conf.json`), disposable WebView2 profile and
`%TEMP%` workspace, CDP 9378, empty skill library plus one sentinel skill.

> Isolation incident during this follow-up: a `cargo test` run had rebuilt
> `target/debug/neelima.exe` with the **default** config (`com.neelima.app`),
> so the first attempt read and wrote the shipping profile. The skill folder it
> created was removed, the shipping `settings.json` was inspected and contains no
> acceptance data, and `.tmp/3q4d-followup/guard-binary.js` now refuses to launch
> an exe that does not carry the acceptance identifier and no shipping one.
> See "Incident" below.

## Objective A — approving an update to a locally edited skill

`.tmp/3q4d-followup/edited-update-log.json`, 10/10 steps, real GitHub content
(`anthropics/skills → skills/discernment-nudge`, 2 managed files).

### The policy under test

`install_downloaded()` seats a new version in a staging directory seeded from the
installed folder. For each managed file it compares the **on-disk bytes** with the
hash recorded for the *previous upstream* version:

- equal → the file is upstream-unchanged, so the new bytes are written;
- different → the file was edited locally, so the staged copy (the user's version)
  is kept, and the manifest records the **new upstream hash** so the edit stays
  recognisable on later updates.

This is the behaviour the UI promises ("User-edited files will be preserved").
It was verified, not changed.

### Results

| Step | Result |
| --- | --- |
| isolation guard | only the sentinel row is listed; `%APPDATA%\com.neelima.app\skills` does not exist |
| install | `SKILL.md` 10 592 B, `LICENSE.txt` 11 345 B, manifest tracks both hashes |
| local edit + review | Installed column contains the marker, GitHub preview does not; "Confirm update" enabled |
| **approve edited update** | success toast; `SKILL.md` **unchanged** (local edit preserved); `LICENSE.txt` byte-identical to the fetched remote; manifest re-hashes both files to the new upstream; list still shows "Locally edited files preserved during updates: SKILL.md"; no `.install-*`/`.backup-*` left |
| licence check | local `LICENSE.txt` == `raw.githubusercontent.com/.../LICENSE.txt` (11 345 B each) |
| second approval | diff still shows the edit; second update succeeds; marker count stays 1 |
| rejection | Escape leaves the review: `SKILL.md` hash and manifest hash unchanged; the newly added marker survives (nothing written) |
| injected application failure | with an open handle on `SKILL.md`, approval fails with error toast `Access is denied. (os error 5)`; `SKILL.md`, `LICENSE.txt` and the manifest are byte-identical to before; no staging leftovers; skill still listed; review stays open |
| retry after failure | the same approval succeeds once the handle is released; both local edits still present |
| blast radius | workspace file digests unchanged; one page target (`http://tauri.localhost/`) |

So: **approval of an update to a locally edited skill succeeds** and preserves the
edit, while the untouched managed file is refreshed from upstream. Rejection
writes nothing. A failed application leaves the installed skill intact and the
same approval can be retried.

### Finding (not fixed): the failure message

A failed application surfaces the bare OS error — `Access is denied. (os error 5)`
— with no statement that the installed skill was left untouched. Suggested
follow-up (needs approval, it changes production text): wrap the rename error in
`install_downloaded()` with context, e.g. *"Could not replace the installed skill;
the existing copy was left unchanged. (Access is denied.)"*.

## Objective B — the one-off Rust failure

Test: `skills::tests::local_install_update_preserves_edits_and_recovers_failed_staging`
(`src-tauri/src/skills.rs`), unmodified in this working tree.

### Repetition evidence

`.tmp/3q4d-followup/rust-repetitions.log` — **52 runs, 0 failures**:

- 40 × `cargo test --lib skills::tests::local_install_update_preserves -- --test-threads=1`
- 8 × `cargo test --lib skills`
- 4 × `cargo test skills` (all targets)

The original failure did **not** reproduce.

### Mechanism

The test's only environment-sensitive step is the installer's directory
replacement: `fs::rename(target → backup)`, `fs::rename(stage → target)`. On
Windows both fail with `ERROR_ACCESS_DENIED` (os error 5) while any process holds
a handle inside the directory — antivirus/indexer scanning the freshly written
files, for example. There is no retry.

This was demonstrated deterministically, in the same code path, natively: holding
a handle on `SKILL.md` and clicking *Confirm update* produced exactly
`Access is denied. (os error 5)`, aborted before touching the installed copy, and
succeeded on retry after the handle was released (Objective A, "injected
application failure").

So the historical one-off is consistent with a transient sharing violation on the
rename, not with a logic error, and the code degrades safely when it happens. The
original occurrence itself cannot be re-run, so it remains **unresolved** rather
than fixed.

### Suggested follow-ups (not applied)

1. Bounded retry (e.g. 3 attempts, short backoff) around the two directory
   renames in `install_downloaded()`, which is a production behaviour change and
   needs review.
2. Make the test print the error instead of asserting bare `is_ok()`, so a future
   occurrence is diagnosable (`#[cfg(test)]` only).

## Verification run

- `cargo test --lib skills` 7/7 and `cargo test skills` — included in the 52 runs.
- No Rust, UI or adapter source was changed by this follow-up, so the 3Q-4D
  results (`test:ui` 379/379, `tsc`, Vite, Tauri build, adapters 60/60) still
  apply; the acceptance binary was rebuilt with the isolated config and the
  guard passed.
- Native acceptance: the 10 steps above.

## Incident — wrong-identifier binary

Order of events: `cargo test` (Objective B) rebuilt `target/debug/neelima.exe`
without the tauri `--config` override, silently producing the shipping
identifier. The subsequent launch therefore read `%APPDATA%\com.neelima.app` and
installed one skill folder there.

Damage assessment and cleanup:

- Created: `%APPDATA%\com.neelima.app\skills\discernment-nudge` (all entries
  13:15, matching the run) and its parent `skills/` (13:15, empty otherwise).
  Both removed; `skills/` no longer exists.
- `%APPDATA%\com.neelima.app\settings.json` mtime changed at 13:14 (the app
  rewrites settings on load). Content inspected: user's own theme
  (`dark`), permission mode (`full_access`), six original workspaces, no
  acceptance path or token in it. Nothing acceptance-related was added.
- Nothing else in the shipping profile was written by this follow-up.

Prevention: `guard-binary.js` (identifier present, shipping identifier absent)
runs before every launch, the setup seeds a sentinel skill, and the first native
step fails if the sentinel is missing or the shipping skill library exists.


---

## Source record: PHASE3Q-4D-FINAL-VERIFICATION-MIXED-UPDATE.md

# 3Q-4D Final Verification — Upstream-Changed Mixed Skill Update

Date: 2026-11-17
Scope: close the one remaining native acceptance gap on the updated-skill path.
Production code: **unchanged**. Test-source code: **unchanged**.

---

## 1. What was missing

The 3Q-4D follow-up proved that a locally edited `SKILL.md` survives an update, and
that `LICENSE.txt` ends up matching the file served by GitHub's `raw` endpoint. That
is not the same as proving a *mixed* update, where upstream changed a file the user
did **not** edit:

1. install upstream version A,
2. edit `SKILL.md` locally,
3. upstream advances to version B, which changes **both** `SKILL.md` and another
   managed file,
4. approve,
5. edited file preserved byte-for-byte, unedited file replaced by version B.

The earlier report compared the unedited file against "the remote" without showing
that the remote had changed since installation, so step 5 was not demonstrated.

## 2. Why no local git fixture (deviation from the prompt, stated plainly)

`src-tauri/src/skills.rs` has no upstream seam: `api_url()` builds
`https://api.github.com/...`, `raw_url()` builds `https://raw.githubusercontent.com/...`,
and `parse_repo()` accepts only `https://github.com/OWNER/REPO` roots. The preview and
install commands both re-fetch from those hosts, so no local repository, environment
variable or override can serve as the upstream. Adding a seam would be a production
change, which this checkpoint forbids.

Method used instead — deterministic pinning rather than a local fixture:

- **Version A** is an immutable commit SHA (`711d895ce736cbcc5fb0c219ea3f49277f17fa8c`)
  used as the `branch` field, which the API accepts as a tree ref.
- **Version B** is `main`; its bytes are fetched at run time, written to
  `.tmp/3q4d-final-verification/upstream/B/`, hashed, and every assertion compares
  against those recorded bytes — not against a later re-fetch or a live guess.
- Repository used: **`obra/superpowers`**, skill `skills/brainstorming`. The real
  `anthropics/skills` repository was **not** used, per instruction.

The one state edit: after installing version A the manifest's recorded `branch` was
advanced from the pinned SHA to `main`, which is exactly the state a user is in when
the tracked upstream publishes a new commit. Only that field was touched, and it was
edited as **text** so the 64-bit `managed_hashes` were not re-serialised (see §9).

## 3. Fixture — why this pair is a genuine mixed update

| File | A → B | Local edit before approval |
|---|---|---|
| `SKILL.md` | changed (`e1491460…` → `2c9ca71f…`) | yes (marker appended) |
| `visual-companion.md` | changed (`3321a044…` → `6ffcb038…`) | no |
| `scripts/server.cjs` | changed | no |
| `scripts/start-server.sh` | changed | no |
| `scripts/frame-template.html` | unchanged | no |
| `scripts/helper.js` | unchanged | no |
| `scripts/stop-server.sh` | unchanged | no |
| `builder-check-prompt.md` | added in B | — |
| `spec-document-reviewer-prompt.md` | removed in B | no |

## 4. Result — 11/11 native steps passed

`node .tmp/3q4d-final-verification/accept-mixed-update.js`

```
PASS fixture-pinned-and-versions-differ
PASS isolation-guard
PASS install-upstream-version-A
PASS local-edit-one-file
PASS advance-tracked-ref-to-B
PASS preview-shows-upstream-change
PASS approve-mixed-update
PASS manifest-matches-disk-after-approval
PASS rejection-writes-nothing
PASS workspace-and-shipping-untouched
PASS narrow-window-layout

steps=11 failed=0
```

### 4.1 Install at version A

- Preview source line: `obra/superpowers / 711d895c… / skills/brainstorming` — the
  pinned ref, not a branch head.
- Eight files installed; every file's SHA-256 equalled the recorded version-A bytes;
  `managed_hashes` covered the same eight paths; manifest recorded
  `branch = 711d895ce736cbcc5fb0c219ea3f49277f17fa8c`.

### 4.2 Preview at version B

- Column heads: `Installed (locally edited; will be preserved)` / `GitHub preview`.
- Source line: `obra/superpowers / main / skills/brainstorming`.
- Remote column content hashes to version B `SKILL.md` (`2c9ca71f…`); the installed
  column contains the local marker the remote does not.
- File list shows version B's set (8 files), including the added
  `builder-check-prompt.md` and excluding the removed `spec-document-reviewer-prompt.md`.

The update diff is `SKILL.md`-only by design, so the other files' outcomes are proven
at the byte level after approval (§4.3), not from the diff text.

### 4.3 Approval — per-file outcome (exact hashes)

| File | SHA-256 after approval | Verdict |
|---|---|---|
| `SKILL.md` | `813c16be782f67ac4617bc9c5691c939fda60d544a9ef95bf573ef719f9771a0` | **local edit preserved** — identical to pre-approval bytes; differs from both A (`e1491460…`) and B (`2c9ca71f…`) |
| `visual-companion.md` | `6ffcb038b53254bd31debaa15e12dcd4ff24bd63d690e0b644ac6396701cf2e2` | **replaced with version B** (was A `3321a044…`) |
| `scripts/server.cjs` | `763abf96510e0b892a1141397b31aa82ef900cf87ed34dde94bc8782baf4a7ca` | replaced with version B |
| `scripts/start-server.sh` | `314dd68dc00e8dd94c7491aca8a5f004c7fddffc161e2b07482f29f48d13659a` | replaced with version B |
| `scripts/frame-template.html` | `6a8a4e58bd6a44b904e2e3c57de774481d909204597e1498de53f1b2fecc4c4e` | version B (identical content to A) |
| `scripts/helper.js` | `43c6d69954a46ec34a2a262bcc62a9a7e83e839c739f199cb72646d397c686e3` | version B (identical content to A) |
| `scripts/stop-server.sh` | `0b5ccbbd57f62d3ed88993f7940b5ee0e5c0fc9b21c550c623da4f6292e47daf` | version B (identical content to A) |
| `builder-check-prompt.md` | `36d51a4723d6f0a3ce5811a0ea3b3a8424f07533947e1355f5d8cb8cce40c55e` | added from version B |
| `spec-document-reviewer-prompt.md` | absent | removed — unmodified locally, dropped upstream |

- Success toast only: `Skill ready. It is only used for tasks you explicitly select it for.`
  No error toast.
- Manifest after approval: `branch = main`, `managed_hashes` covering exactly version
  B's eight paths, `enabled = true`, `name = brainstorming`.
- Installed list reports `Locally edited files preserved during updates: SKILL.md` and
  nothing else.
- No `.install-*` / `.backup-*` directories remained.

### 4.4 Manifest correctness (not just "files look right")

A fresh `Check update` after approval re-fetched version B and still reported only
`SKILL.md` as locally edited, with the same `will be preserved` head. That confirms the
manifest stored **upstream** hashes for the refreshed files rather than the local bytes
— otherwise the next update would have treated every refreshed file as user-edited.

### 4.5 Rejection writes nothing

Added a second marker, opened the review, dismissed with Escape:

- `SKILL.md` `b272bd88fe96907c4e8edf69f19064d857eacab45220f8fd14e1e15788a062e8`
  before and after.
- `visual-companion.md` `6ffcb038…` before and after.
- `.neelima-skill.json` `e6a5aa3529bc06e5e24f07f67b6365ae2380513cf25dbef2302efc2eb3342731`
  before and after.
- Rejected marker still on disk; no staging/backup directories.

A further review opened purely for screenshots left both hashes unchanged, so previewing
never writes.

### 4.6 Unrelated files

Workspace digests unchanged (`README.md` `12cd2201…`, `notes.txt` `feb9a88f…`,
`src/app.ts` `d15792d5…`). No window or provider surface opened during the run.

## 5. Isolation

- Binary rebuilt with `--config .tmp/3q4d-final-verification/tauri.conf.json`
  (`com.neelima.ckptacceptance`); the guard ran before launch:
  `GUARD OK acceptance build (built 2026-11-17T08:12:13Z, 30 MiB)` — it refuses a binary
  that lacks the acceptance identifier or still contains `com.neelima.app`.
- Sentinel skill `zz-guard` visible; shipping skill library absent.
- `npm --prefix ui run build` (which runs `tsc --noEmit && vite build`) and the Rust
  debug build both succeeded inside `cargo tauri build --debug --no-bundle` (exit 0,
  `build.log`). No test suite was re-run, because no source file changed in this
  checkpoint: `find ui/src src-tauri/src ui/tests src-tauri/tests -newermt '-40 minutes'`
  returned nothing, and the 86 pre-existing uncommitted entries in those directories are
  unchanged from earlier accepted phases. The only additions are the harness under
  `.tmp/3q4d-final-verification/`, this report and one log entry.

## 6. Shipping-profile incident record (accurate version)

The earlier follow-up left one unresolved question. It is recorded here without
softening, because this run's evidence does not retroactively fix it.

**What is established**

- A `cargo test` invocation rebuilt the acceptance exe with the default identifier; the
  next launch therefore read the shipping profile (`%APPDATA%\com.neelima.app`).
- That launch created `skills\discernment-nudge` (and its parent `skills` folder). Both
  were created at 13:15 by that run and were deleted; `com.neelima.app\skills` no longer
  exists.
- The same launch rewrote `settings.json` at 13:14. Its content was inspected afterwards:
  theme `dark`, permission mode `full_access`, the six original workspaces, no acceptance
  path or token. That inspection is a *content* check, not a byte check.
- The mechanism behind that rewrite is now identified (see
  [PHASE3R-1-STARTUP-AUDIT.md](PHASE3R-1-STARTUP-AUDIT.md), finding F1, measured): every
  launch calls `ui_workspace_use`, which patches `active_workspace_id` and saves
  `settings.json` unconditionally, so a start rewrites the file even when the value is
  unchanged. That is a content-preserving rewrite of the same value — which is why the
  inspected content matched — but it still does not establish byte-identity of the file
  as it was before the incident.

**What is not established**

- Whether the rewritten `settings.json` was byte-identical to its pre-incident state.
  No pre-incident hash or byte-for-byte backup existed, so byte-level integrity for that
  file, at that moment, cannot be claimed from evidence.

**What this run adds**

- A genuine pre-run snapshot now exists: `shipping-before-attempt1.json`, captured
  before any build or launch in this session. (`shipping-before.json` is byte-identical
  to it — a later isolated setup recaptured the same tree, the two were compared field by
  field, and the pre-run one was restored over it with a `provenance` note.) A post-run
  snapshot (`shipping-after.json`) was taken after the app was stopped. All **8,640**
  entries are identical: 0 added, 0 removed, 0 changed.
- `settings.json` before = after = `a2c9e9a7fa5c621fea62999b599772f5a4cf5b15adfa7c3e0c76923414eb9626`,
  2,253 bytes, mtime `2026-11-17T07:44:50Z` unchanged — this run did not even rewrite it.
- The snapshot taken before attempt 1 and before attempt 3 are also identical, i.e. no
  shipping drift across the whole session.
- This proves integrity **for this run**. It says nothing about the earlier rewrite.

## 7. Harness defects found (and why they matter)

Both failed attempts were bugs in the test harness, not the product. They are kept as
evidence because one of them accidentally exercised a real branch:

1. **Attempt 1** (`attempt1-harness-json-roundtrip-bug.log`): the script advanced the
   recorded ref with `JSON.parse` → `JSON.stringify`. `managed_hashes` are `u64` values
   above 2^53, so every hash was rounded, every file then looked locally edited, and the
   product correctly preserved all of them. The product's behaviour was right; the
   harness had corrupted its own input. Fixed by editing the manifest as text.
2. **Attempt 2** (`attempt2-assertion-bug.log`): the removed-file assertion compared
   against `undefined` instead of checking the filesystem; the file had in fact been
   removed. Fixed and re-run.

## 8. Remaining limitations

- **External upstream.** A local git fixture is impossible without a production seam.
  Content is pinned (immutable SHA for A) and version B is recorded byte-for-byte in this
  evidence set, but the test does depend on `github.com` reachability at run time, and on
  rate limits (no failures observed; previews and installs completed first try).
- **Tracked ref was advanced by a state edit**, not by upstream actually publishing
  between install and check. The files and hashes are untouched by that edit, and it was
  verified to change only the `branch` field, but it is a simulation of "upstream moved".
- **UI diff is SKILL.md-only.** Changes to other managed files are not shown as diffs in
  the review panel (pre-existing behaviour, not changed here); their outcomes were
  verified at the byte level.
- **Failure-during-apply** (locked file, rollback, retry) was covered by the 3Q-4D
  follow-up, not re-run here.
- **Historical Rust failure** (`local_install_update_preserves_edits_and_recovers_failed_staging`)
  remains **unresolved**: not reproduced in 52 follow-up runs. This checkpoint adds no
  evidence either way, and per instruction no retry or error-message change was made.
- Screen-reader and OS-level reduced-motion checks do not apply to this checkpoint and
  were not re-run.

## 9. Evidence

`.tmp/3q4d-final-verification/`

| File | Contents |
|---|---|
| `run.log` | 11/11 PASS, clean run |
| `verification-log.json` | per-step data: fixture, preview, per-file hashes, manifest, rejection, workspace, shipping |
| `fixture.json` | pinned refs, fetch timestamp, per-file SHA-256 for A and B, added/removed/changed lists |
| `upstream/A/…`, `upstream/B/…` | the exact bytes each assertion compared against |
| `diff-headers-visible-1280x800.png` | installed column labelled *locally edited; will be preserved* beside version B, `Confirm update` enabled |
| `diff-mixed-update-visible-1280x800.png`, `diff-mixed-update-visible-900x560.png` | diff body at both window sizes |
| `list-after-approval-1280x800.png`, `list-after-approval-900x560.png` | installed list after approval (`Locally edited … SKILL.md` only) |
| `shipping-before.json`, `shipping-before-attempt1.json`, `shipping-after.json`, `shipping-diff.json` | pre/post shipping snapshots, 0 differences |
| `build.log`, `setup.log` | isolated build, guard (`GUARD OK`), launch |
| `accept-mixed-update.js`, `setup.js`, `guard-binary.js`, `cdp.js` | the harness that produced the run |
| `attempt1-harness-json-roundtrip-bug.log`, `attempt2-assertion-bug.log` | the two harness defects in §7 |

Window sizes: 1280×800 and 900×560 (`docOverflow = 0`, `listOverflow = 0` at 900×560).
Theme: dark.
