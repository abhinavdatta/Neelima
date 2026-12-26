# NCR-1B — Neelima v2.8.0 Source Reconciliation and Integration

**Date:** 2026-12-24
**Repository:** `C:\Users\abhi0\Desktop\New folder\zodecpy`
**Branch / commit:** `ncr-1b-integrate-v2.8.0` @ `ac23d2d` (dirty worktree preserved;
no commits, pushes, resets, stashes, reverts or force checkouts were made)
**Owner:** Abhinav Datta
**Scope:** Reconcile the supplied `neelima-source-2.8.0-sounds-svg-updater-2026-12-23.zip`
against the local worktree, preserve the local NCR-1…NCR-4 work, apply the
compatible v2.7.0/v2.8.0 changes, verify the result and record the outcome.

Local source is authoritative. The ZIP was treated as a candidate snapshot.
Local-only files were not deleted, local edits were not overwritten wholesale,
and the personal local documents were not copied from the ZIP. Tool and vendor
names are not used in this report.

**Verdict: INTEGRATED WITH LIMITATIONS.** The v2.7.0 and v2.8.0 scope is
integrated, its automated checks pass, and the desktop application was launched
and exercised in an isolated profile. The ZIP's separate v2.6.x feature
subsystems were intentionally not integrated. See §9 and §12.

---

## 1. Baseline

| Item | State before NCR-1B |
| --- | --- |
| Current branch | `main` @ `ac23d2d` |
| Worktree | Dirty; 194 status entries from the completed NCR-1…NCR-4 work |
| Local manifests | UI and desktop manifests at **2.5.0** (actual local baseline was behind the candidate ZIP) |
| Candidate input | `neelima-source-2.8.0-sounds-svg-updater-2026-12-23.zip` |
| ZIP content | Actually **v2.8.0**, built on top of v2.7.0; includes a separate v2.6.x feature layer |
| Backup | Created and verified before any source change; see §3 |
| Existing tests (recorded baseline) | Rust 763, UI 807, adapters 83, extension 25; UI typecheck clean |
| Local NCR work | NCR-1, NCR-2, NCR-3 and NCR-4 changes present and uncommitted; all retained |

No NCR-5, NCR-6 or NCR-7 work was started.

---

## 2. ZIP inventory and comparison

Extraction produced **872 files**. The comparison used relative paths and
byte comparison against the local tree.

| Measure | Count |
| --- | ---: |
| ZIP files | 872 |
| Local files | 6,769 |
| Identical files | 742 |
| ZIP-only files | 18 |
| Local-only files | 5,915 |
| Different files present on both sides | 112 |

The ZIP contains v2.7.0/v2.8.0 work (Settings card layout, ten Developer test
phases, bundled sounds, SVG-only interface, About update check) together with
v2.6.x feature work. The local tree already contains the NCR-1…NCR-4 changes
and several local design/audit documents that are absent from or different in
the ZIP.

Files intentionally not integrated from the ZIP's v2.6.x layer include the
Study tab groups, chat-remake v2, marketplace remake and sliding-box v2.6.3
files/tests. The ZIP's v2.6.x changelog entries were not added because that
code is not integrated; the local changelog history was preserved. This is a
scope limitation, not a claim that v2.6.x is present.

---

## 3. Backup

The backup was made before changing the worktree, outside the project folder:

`C:\Users\abhi0\Desktop\New folder\zodecpy-ncr1b-backup-20261224`

- Copied 8,081 files.
- Excluded build, dependency and temporary folders (`node_modules`, `target`,
  `dist`, `.tmp`) and local hidden working/attachment folders.
- Verified readable `.git/HEAD`, `package.json` and `BUG_REPORT.md` in the
  backup.
- The backup remains intact after integration.

---

## 4. Integration method and comparison

1. Created integration branch `ncr-1b-integrate-v2.8.0` from `main` at
   `ac23d2d`, preserving the 194 dirty entries.
2. Used file-level three-way merges with base `HEAD` (`ac23d2d`) for files with
   local modifications.
3. Applied only compatible v2.7.0/v2.8.0 changes and the supporting manifests,
   permissions, generated legal/changelog documents and tests.
4. Kept local NCR-1…NCR-4 logic wherever it overlapped the ZIP.
5. Resolved or reported every observed conflict; no uncertain conflict was
   silently discarded.

### Conflict and merge decisions

| File / area | Resolution |
| --- | --- |
| `ui/src/verde.css` | Local side kept for conflicting marketplace CSS; ZIP Settings card and About update CSS added. |
| `ui/src/components/SettingsModal.tsx` | ZIP card layout, ten test phases, About update check and privacy text merged; local NCR-2 model helpers/cards (`modelSlug`, `withModeSlug`, `localModelOptions`) and local `ReleaseHistory` preserved. A duplicate stale "Optimizations" block produced by non-overlapping insertions was removed; only the new card section remains. |
| `ui/src/developer/DeveloperMode.tsx` | ZIP version taken: ten test phases, SVG pass/fail marks and Features view. |
| `ui/src/components/Icon.tsx` | ZIP additions (chevron-up/down, paperclip, minus, download) added; existing `pen` icon kept. |
| `ui/src/soundEffects.ts` | ZIP bundled WAV defaults adopted; local timer-related sound entries kept. |
| `src-tauri/src/settings.rs` | ZIP bundled sound defaults and tests merged with local highlighter/model/test changes. Added the missing `timer_alarm` event to `SOUND_EVENT_IDS` (ZIP defect; see §9). |
| `src-tauri/src/lib.rs` | ZIP `update_check` module/command added and bundled-sound seeding inserted before settings initialization; local watchdog retained. |
| `src-tauri/permissions/app.toml` | Added `ui_update_check` to the allowed command list; the ZIP omitted this permission entry. |
| `ui/tests/{aurora-css,optimizations-jsdom,settings-jsdom}.test.js` | Updated expectations for the new card/switch layout and `Settings, Developer` wording, keeping the local NCR tests. |
| Manifests and generated files | Versions moved to 2.8.0; lockfiles updated through the package managers and Rust check, not hand-edited; legal and changelog generated files regenerated. |

---

## 5. Files added, modified and preserved

### 5.1 Added by NCR-1B

- `scripts/gen_sounds_2_8_0.py`
- `src-tauri/resources/sounds/Bright chime.wav`
- `src-tauri/resources/sounds/Doorbell.wav`
- `src-tauri/resources/sounds/Gentle alert.wav`
- `src-tauri/resources/sounds/Glass ping.wav`
- `src-tauri/resources/sounds/Marimba pop.wav`
- `src-tauri/resources/sounds/Soft note.wav`
- `src-tauri/resources/sounds/Triple ring.wav`
- `src-tauri/resources/sounds/Wake up alarm.wav`
- `src-tauri/resources/sounds/README.md`
- `src-tauri/src/update_check.rs`
- This report: `docs/audits/core-completion/NCR-1B-V2.8-SOURCE-INTEGRATION-2026-12-24.md`

### 5.2 Modified by NCR-1B (46 files)

**Manifests, locks, permissions and generated files:**

`Cargo.lock`, `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`,
`src-tauri/tauri.conf.json`, `src-tauri/gen/schemas/acl-manifests.json`,
`src-tauri/permissions/app.toml`, `ui/package.json`, `ui/package-lock.json`,
`ui/src/changelog/releases.generated.ts`, `ui/src/legal/documents.generated.ts`,
`ui/src/legal/licenses.generated.ts`.

**Rust source:**

`src-tauri/src/lib.rs`, `src-tauri/src/settings.rs`, `src-tauri/src/sound.rs`.

**User interface source:**

`ui/src/components/BootFailure.tsx`, `ui/src/components/ContextPicker.tsx`,
`ui/src/components/FileTree.tsx`, `ui/src/components/Icon.tsx`,
`ui/src/components/MotionLab.tsx`, `ui/src/components/ReleaseHistory.tsx`,
`ui/src/components/SettingsModal.tsx`, `ui/src/components/SkillAuthorDialog.tsx`,
`ui/src/components/TaskManagerPane.tsx`, `ui/src/developer/developer.css`,
`ui/src/developer/DeveloperMode.tsx`,
`ui/src/developer/diagnostics/inspect.ts`, `ui/src/easterEggs.ts`,
`ui/src/errorHelp.ts`, `ui/src/main.tsx`, `ui/src/rich/RichMessage.tsx`,
`ui/src/soundEffects.ts`, `ui/src/study/PracticeLoop.tsx`,
`ui/src/study/StudyDocumentView.tsx`, `ui/src/study/StudyLibrary.tsx`,
`ui/src/styles.css`, `ui/src/tauri.ts`, `ui/src/verde.css`.

**Tests:**

`ui/tests/aurora-css.test.js`, `ui/tests/changelog-data.test.js`,
`ui/tests/optimizations-jsdom.test.js`, `ui/tests/settings-jsdom.test.js`,
`ui/tests/study-workspace.test.js`.

**Changelog, privacy and installer legal:**

`CHANGELOG.md`, `docs/legal/PRIVACY.md`,
`src-tauri/installer/legal/privacy.html`.

### 5.3 Preserved local files

- `NEELIMA_ROADMAP.md` — byte-identical to the pre-integration backup.
- `NEELIMA_WORK_DONE_LOG.md` — byte-identical to the pre-integration backup.
- `BUG_REPORT.md` — byte-identical to the pre-integration backup.
- `PATCH-NOTES.md` — byte-identical to the pre-integration backup and identical
  to the ZIP copy.
- All previous audit reports under `docs/audits/core-completion/` were left in
  place.
- Local-only files were not deleted; the comparison found **0 removed files**.
- The local `CHANGELOG.md` history was kept; only new v2.8.0 and v2.7.0 entries
  were added at the top. Its existing dated history was not replaced by the
  ZIP's restyled file, and the ZIP v2.6.x entries were not added.
- Local NCR-1…NCR-4 source and test files remain in the worktree.

---

## 6. Settings, Developer Mode, changelog and version verification

### Settings

- The v2.7 card layout is present across the Settings pages, with `opt-card`
  styling and the new shared switch anatomy (`role="switch"` and
  `aria-checked`).
- The Optimization page uses the new card layout with the old duplicate legacy
  block removed.
- About contains the "Check for updates" control and status area, and the
  update command is wired through `ui_update_check` with the local privacy
  statement updated.
- NCR-2 model persistence and local model controls were retained; the
  model-reference tests and Settings tests pass.
- Evidence: UI build passes; `settings-jsdom.test.js`,
  `optimizations-jsdom.test.js` and `aurora-css.test.js` pass as part of the
  full UI suite. The live button was not clicked in a desktop session (see §9).

### Developer Mode

- `CHECK_PHASES` contains the original four groups plus the six v2.7.0 feature
  groups: **10 phases** in release-test order.
- The Test phases view, phase cards, feature view, and SVG pass/fail marks are
  present.
- Evidence: UI build passes; developer-access, developer-diagnostics and
  diagnostics tests pass in the full UI suite. The in-app phases were not run
  in a live WebView (see §9).

### Changelog

- Added `v2.8.0` ("Bundled sound effects, SVG-only interface, update check in
  About") and `v2.7.0` ("One card layout for all of Settings, test phases in
  Developer Mode") at the top of `CHANGELOG.md`.
- Regenerated `ui/src/changelog/releases.generated.ts`: **27 releases**.
- `npm run changelog:check` exits 0; `changelog-data.test.js` and the changelog
  assertions in `study-workspace.test.js` pass.
- Local dated history was preserved. v2.6.x ZIP entries were not added because
  the corresponding ZIP code was not integrated.

### Versions

| Location | Version |
| --- | --- |
| `ui/package.json` | 2.8.0 |
| `ui/package-lock.json` | 2.8.0 |
| `src-tauri/Cargo.toml` | 2.8.0 |
| `src-tauri/tauri.conf.json` | 2.8.0 |
| `Cargo.lock` (`neelima`) | 2.8.0 |
| Root `package.json` | no version field (workspace/tooling manifest) |

Generated legal documents and the installer privacy copy were regenerated after
the version and privacy changes; legal checks pass.

### PATCH-NOTES verification

`PATCH-NOTES.md` in the local tree is identical to the ZIP copy and was not
modified. Its recorded fixes were already present locally and were not
reapplied:

- P0-1 model persistence repair (`modelRef` helpers and per-mode model maps).
- P0-2 parked provider pane 90-second idle deadline.
- P1 Aurora gradient instead of blur and hidden-window pause.
- P1 Study PDF reader sliding window and canvas recycling.
- P1 Screenshot editor capture cap and explicit buffer release.
- P2 shared one-second tick.
- Rich-content renderer wiring.
- Study stopwatch clock and keyboard controls.

---

## 7. NCR matrix

| Phase | Status after NCR-1B | Notes |
| --- | --- | --- |
| NCR-1 / NCR-1A baseline reconciliation | Complete (prior work preserved) | Baseline report remains in the audit folder. |
| NCR-1B v2.8.0 source reconciliation | Complete with limitations | This report; v2.7/v2.8 integrated, v2.6.x subsystems omitted. |
| NCR-2 — Core AI and Conversation Reliability | Complete (prior work preserved) | Local model persistence and provider changes retained. |
| NCR-3 — Agent Execution, Task and Permission Reliability | Complete (prior work preserved) | Local execution changes retained. |
| NCR-4 — Data Ownership, Import/Export and Recovery | Complete (prior work preserved) | Local data-control and recovery changes retained. |
| NCR-5 | Not started | Outside this task; no changes made. |
| NCR-6 | Not started | Outside this task; no changes made. |
| NCR-7 | Not started | Outside this task; no changes made. |

---

## 8. Automated verification

Final checks were run on Windows from the repository root.

| Check | Result |
| --- | --- |
| `npm run test:rust` | **Exit 0** — 768 tests passed, 0 failed (686 main library tests plus 82 across the remaining test binaries). Includes new update-check, sound-seeding and settings tests. |
| `npm run test:ui` | **Exit 0** — 807 tests passed, 0 failed, across 95 test files. |
| `npm run test:adapters` | **Exit 0** — 83 tests passed, 0 failed. |
| `npm run test:extension` | **Exit 0** — 25 tests passed, 0 failed. |
| `npm run test:platform` | **Exit 0** — 10 tests passed, 0 failed (also covered by the UI suite). |
| UI build (`tsc --noEmit` plus production bundle) | **Exit 0** — typecheck and build passed; only existing chunk-size and dynamic-import warnings remained. |
| Rust workspace check | **Exit 0** — compiled successfully with pre-existing warnings. |
| `npm run legal:check` | **Exit 0**. |
| `npm run installer:legal:check` | **Exit 0** after regenerating `privacy.html` from the updated privacy document. |
| `npm run changelog:check` | **Exit 0** — generated release data current. |
| `git diff --check` | **Exit 0** — no whitespace errors. |

### Failures found and resolved during integration

1. **ZIP settings validation defect (21 Rust test failures initially):** the
   ZIP's `SoundEffectsSettings::default()` includes `timer_alarm`, but the ZIP's
   `SOUND_EVENT_IDS` allowlist contained only four events. Validation rejected
   every default settings value, which also broke boot-lifecycle tests. Added
   `timer_alarm` to the allowlist; all 768 Rust tests then passed.
2. **UI expectation drift (initial UI run):** five failure reports from four
   stale expectations:
   - `aurora-css.test.js` looked for the old `settings-block` selector;
   - `optimizations-jsdom.test.js` expected "Motion & animations" and old
     button controls;
   - `settings-jsdom.test.js` expected a checkbox for the browser bridge and
     "Settings → Developer" wording.
   Updated the expectations to the new card/switch layout while preserving NCR
   tests; the full UI suite then passed 807/807.
3. **Duplicate Settings section:** the merge initially left both the new card
   Optimization section and the older local Optimization block. Removed the
   stale second block.
4. **Installer legal copy stale:** after the privacy document update,
   `installer:legal:check` reported `privacy.html` out of date. Regenerated it;
   the check then passed.

### Known test-file failure outside the default UI gate

`node --test ui/tests/study-workspace.test.js` reports **1 failure** (8 tests:
7 pass, 1 fail; the related targeted run gave 66 tests: 65 pass, 1 fail). The
failing assertion expects the old
`removeSubject(data, activeSubject.id)` form in `StudyLibrary.tsx`, while the
pre-existing NCR-4 local change uses
`onChange((current) => removeSubject(current, activeSubject.id))`. The
pre-integration backup has the same mismatch; it was not caused by the ZIP and
was left unchanged to avoid an unrelated test rewrite. The default
`npm run test:ui` command does not include `ui/tests/study-workspace.test.js`.

### Tooling note

The repository root has no TypeScript installation, so a root-level
`npx tsc --noEmit -p ui/tsconfig.json` fetches an unrelated package and is not a
valid check. The UI build runs the local `tsc --noEmit` and passed.

---

## 9. Desktop application checks (Phase I)

Phase I was performed on the running desktop application. To protect the
owner's real app data, the normal development command was started with a
temporary configuration override (identifier `com.neelima.ncr1bacceptance`,
product name `Neelima NCR1B`) and a fresh electronic profile. The running binary
was the real development build of this worktree; the real `com.neelima.app`
profile was not opened or modified. The real profile's file list, sizes and
modification times had the same SHA-256 before and after the run
(`802c1662167662a82f9f6e9a46cb69359c991d2a2870a1e79c432f4879260b10`), and its 8
saved task records remained present and readable. The temporary acceptance
profile was deleted after the checks; `target/debug/neelima.exe` was rebuilt
with the default configuration and verified to carry `com.neelima.app`. The
verification logs and screenshots are in
`C:\Users\abhi0\AppData\Local\Temp\ncr1b-phase1`.

| Check | Result | Observation |
| --- | --- | --- |
| Application startup | **Pass** | The development build launched through the normal `npm exec --prefix ui tauri dev` path with the temporary config override. The window opened, showed the mode chooser, and entered Coding Mode. First-start log recorded `copied 8 bundled sound effect(s)`. The isolated `sound-effects` folder received all eight WAV files and the `.bundled-sounds-version` marker; a second launch skipped the copy. |
| Settings navigation and card layout | **Pass** | All ten Settings categories opened without error: Appearance, Sound effects, Optimizations, Providers, Context, Skills, Safety & Data, Developer, Legal & Open Source, About. Each rendered its own panel with the new card anatomy (`.opt-card` counts: Appearance 5, Sounds 3, Optimizations 4, Providers 1, Context 2, Safety & Data 3, Developer 3). No legacy `.settings-block` remained in the panels. The Optimizations page had exactly one section (no duplicate block) with Motion level, Reduce transparency, Aurora ambience and Streaming preview length; switches exposed `role="switch"` and `aria-checked`. Subtabs worked for Providers (Provider sessions, API providers, Local models) and About (Overview, Changelog, Keyboard shortcuts). |
| Settings persistence after restart | **Pass** | In the isolated profile the theme was changed to Light, the sound volume from 70 to 55, and the Ollama model to `ncr1b-demo:latest`; Save settings reported success. The isolated `settings.json` stored `theme: light`, `sound_effects.volume: 55`, the bundled WAV choices, and `providers.ollama.models.coding.slug: ncr1b-demo:latest`. After closing and relaunching the app, the page root had `data-theme="light"`, the Sounds panel showed volume 55, and the Providers, Local models panel showed the saved model selected. |
| Developer Mode and all ten phases | **Pass** | Debug Mode opened from Settings, Developer, Test phases. The Tests view listed **10 phase cards** in order: Shell & navigation, Chat & conversation, Settings & themes, Providers & adapters, Safety & permissions, Data & storage, Page layout, Menus & popups, Accessibility, Motion. With Settings closed and the Coding composer visible, **Run all phases** reported **26 passed, 0 failed, 4 skipped**. The skips were expected and stated their reasons: no custom palette in use, no browser providers configured (two checks), and no menu open. Every status mark rendered as an inline SVG (30 SVG marks, 0 text marks); no emoji appeared. An earlier run made while Settings was still open failed one chat-composer check because Settings hides the composer; the closed-Settings run passed. |
| Changelog display and version | **Pass** | About showed `APPLICATION VERSION v2.8.0` and About information repeated `Version v2.8.0`. The Changelog subtab rendered the release history with both the v2.8.0 entry ("Bundled sound effects, SVG-only interface, update check in About") and the v2.7.0 entry ("One card layout for all of Settings, test phases in Developer Mode"); the generated data contains 27 releases. |
| About update check | **Pass with wording observation** | Pressing "Check for updates" reached the public releases endpoint through the new command and returned a current-release result. The remote latest published release is `1.0.0` and the running build is `2.8.0`, so the newer-version comparison correctly returned false. The status line read `You are up to date (1.0.0).`, which names the remote tag rather than the running version; the comparison is correct but the wording is noted in §10. |
| Provider/model selection persistence | **Pass** | A local loopback test server on port 11434 returned one model from `/api/tags`. Pressing Test in Providers, Local models showed `Connection succeeded · 1 model(s) found.` and populated `ncr1b-demo:latest`. Selecting it and saving wrote the per-mode model map. After restart the saved model remained selected and available in the model dropdown. |
| Main chat creation and message association | **Pass (association); mock termination is explicit** | A temporary workspace was added through the folder chooser (`%TEMP%\ncr1b-phase1\workspace`) and the composer showed `Ollama · ncr1b-demo:latest`. Sending `NCR-1B desktop chat verification message` created one task directory with `meta.json` titled with the prompt, provider `local:Ollama http://localhost:11434 [ncr1b-demo:latest] mode=coding`, and workspace `workspace`. `transcript.jsonl` contained the matching `user_prompt` entry and the assistant reply streamed from the test server, and the same prompt and reply appeared in the conversation view. The test server did not emit the protocol's `DONE:` marker, so the task ended with the app's explicit stalled/error state after three reminders; this is test-server behaviour, not an integration failure. |
| Coding and Study entry points | **Pass** | Coding Mode opened with the project home, workspace status, checkpoints strip and composer. Switching through Change mode opened Study Mode's home with its navigation (Home, Library, Search, Files, Chats, Settings), study stats, focus timer and subject area. Switching back through Change mode returned to Coding Mode with the workspace, composer and saved model intact. |
| Existing user data remains available | **Pass (read-only check)** | The real profile was not opened by the isolated run. Its on-disk state was byte-for-byte unchanged by name/size/time snapshot and its 8 task metadata records remained readable. |

Screenshots reviewed during this phase included the Settings card layout, Sounds,
Providers, About and update status, the Developer Test phases view, and the
Study home. Audio playback itself was not heard; the seeded files and sound
settings were verified on disk and in the UI, but speaker output is a manual
check.

---

## 10. Remaining defects and limitations

1. **Intentional v2.6.x omission:** the ZIP carries separate Study tab groups,
   chat-remake v2, marketplace remake and sliding-box v2.6.3 subsystems. They
   were not merged because they are outside the requested v2.7.0/v2.8.0 scope
   and conflict with the local NCR tree. Their changelog entries were not added.
2. **Two ZIP defects were fixed locally:** missing `ui_update_check` permission
   entry in `permissions/app.toml` and missing `timer_alarm` event id in Rust
   settings validation.
3. **Pre-existing targeted test mismatch:** `ui/tests/study-workspace.test.js`
   has the NCR-4 `StudyLibrary` regex drift described in §8. It is outside the
   default UI gate and remains unchanged.
4. **Local CHANGELOG style retained:** the ZIP's restyled changelog and v2.6.x
   entries were not adopted; local dated history is authoritative.
5. **About update status wording:** when the remote latest release tag is older
   than the running version, the current-release line shows the remote tag
   (`You are up to date (1.0.0).`) rather than the running version
   (`2.8.0`). The newer-version decision is correct; this is a wording issue
   inherited from the ZIP.
6. **Audio playback not heard:** first-start seeding and saved sound settings
   were tested, but actual speaker output was not auditioned.
7. **No commit:** all changes remain uncommitted on the integration branch.

---

## 11. Final Git status

- Branch: `ncr-1b-integrate-v2.8.0`
- Base commit: `ac23d2d` (no commits created)
- Worktree: **141 modified entries and 68 untracked entries** (209 total).
  The untracked entries are shown as collapsed directories/files; they include
  `docs/audits/core-completion/` (which contains this report), the new NCR-1B
  sound and update-check files, and previously untracked NCR work.
- No files were staged, committed, pushed, deployed, reset or deleted as part of
  NCR-1B.
- Backup remains at
  `C:\Users\abhi0\Desktop\New folder\zodecpy-ncr1b-backup-20261224`.

---

## 12. Verdict

**INTEGRATED WITH LIMITATIONS.**

The v2.7.0/v2.8.0 changes are reconciled into the local dirty tree without
losing the NCR-1…NCR-4 work. The final automated gates pass: 768 Rust tests,
807 UI tests, 83 adapter tests, 25 extension tests, 10 platform tests, the UI
typecheck/build, legal checks, installer legal check, changelog check and
whitespace check. Phase I desktop checks passed in an isolated development
profile: startup, Settings card layout across all ten tabs, Settings and
model-selection persistence after restart, ten Developer phases (26 passed,
0 failed, 4 explained skips), changelog and v2.8.0 display, user-triggered
update check, main chat creation/message association, Coding and Study entry
points, and protected real-profile data. Limitations remain: the ZIP's v2.6.x
feature subsystems were intentionally excluded, the pre-existing targeted
`study-workspace.test.js` mismatch remains, the update-status wording names the
remote tag, and speaker output was not heard.
