# Neelima — Work Done Log

This log starts on 2026-12-14. It records delivery facts from that date on. It does not
replace the earlier records and it does not edit them:

- `CHANGELOG.md` — released behaviour, with times.
- `docs/history/WORK-LOG-2026-10-19.md` and `docs/history/NEELIMA_PROJECT_LOG_2026-10-20.md`
  — the long delivery history.
- `docs/phases/**` — phase reports and their acceptances.

Rules used in this log: an entry names what was changed, what was checked and what was not
checked. A build or a passing test is not acceptance. Work is attributed to the repository
owner.

---

## 2026-12-23 (v2.6.3) — sliding selection box restored on the rail, adopted by the Settings nav

**Type:** owner request: "Add fluid animations for the buttons like sliding animation moving from button to button when selected (the app has already code for it. It's just not being used anymore)… in the nav bar and also in the settings where it had sliding animations when one button is pressed to another (not scroll but the rectangular box on the borders of the button slide down)". Additive only; no resets, no reverts.

### Diagnosis (read-only audit first)
- The machinery exists and the rail still wires it: `SelectionIndicator` (`ui/src/components/ui/SelectionIndicator.tsx`) mounts one absolutely-positioned `.motion-selection-box` inside `.rail-nav`, measures the `.rail-button.active` row via `getBoundingClientRect` + `translate3d`, re-measures on resize/class mutations, and slides on `--motion-normal`/`--motion-expressive` (motion.css lines ~470-490). The same measured approach powers the shared `SegmentedControl` and Motion Lab.
- The animation was invisible because three later style layers painted opaque active fills on the button itself, covering the box: legacy `styles.css` (`background: #fff` + dark `#4a6159`), Verde (`#app .rail-button.active { background: var(--v-mint) }`), and the material_you wallpaper-accent block in `themeStyles.css` (id+4 specificity `color-mix` fill). The Settings nav never mounted the indicator.

### Fix — the fill moved onto the box, per layer
- `verde.css`: `.rail-button.active` / `[aria-current="page"]` → transparent background + hairline, keep `--v-accent-deep` text (state survives motion off). `[aria-expanded="true"]` rows (Tools/History panel-open markers) keep their static mint fill — they are not the view selection and have no box.
- `themeStyles.css`: the material_you/expressive/material_ui wallpaper-accent active block no longer lists `.rail-button.active` / `.settings-nav button.active`; Study nav and the sub-tab strips keep their static fill (no sliding box on those surfaces).
- `refreshed.css`: the opt-in glow gradient moved from the active button to `.rail-nav > .motion-selection-box`, so the tint slides with the highlight; the glow halo box-shadow stays on the button. The Study nav gradient was preserved (restored after an over-broad edit — caught in review).
- `motion.css`: new Settings-nav adoption block — `#app .settings-nav` is the positioning context, rows stack at z-index 1, the box paints the mint fill + mint-line hairline at z-index 0, and the box follows the material_you row radius (18px).
- `SettingsModal.tsx`: `settingsNavRef` + `SelectionIndicator` mounted inside `.settings-nav`, `selector="button.active"`, deps on the active tab (keyboard `moveTab` and the class mutation observer re-measure automatically).

### Guards and verification
- New `ui/tests/nav-selection-css.test.js` (5 tests): motion.css box rules + slide tokens; Verde active transparency + text state; `aria-expanded` static fill preserved; legacy cascade order pinned (styles < verde < motion import order); themeStyles exclusions; refreshed gradient on the box.
- Settings jsdom suite gained a test: exactly one `.motion-selection-box` inside `.settings-nav`, decorative (`aria-hidden`), and it survives tab switches (slides, never re-mounts).
- Visual check from the shipped stylesheets in Chromium, light and dark: box on the selected rail row and Settings row, static fill on the expanded Tools row, glow variants untouched in code and pinned by tests. Harness kept out of the tree (`work/harness/selection-harness.html`).
- `tsc --noEmit` clean; `vite build` green; full UI suite 785 tests — 784 pass, 1 fail (the recorded cargo-blocked legal-generator probe, `spawnSync cargo ENOENT`, §11 — unchanged environmental limitation).
- NOT checked: the real Tauri window on Windows (no Rust toolchain / GUI here); the in-app slide should be confirmed on the next Windows run.

### Records
- BUG-0038 recorded and fixed (the covered rail indicator).
- Manifests 2.6.2 → 2.6.3 (Cargo, lockfile line, Tauri, UI, UI lockfile); `CHANGELOG.md` v2.6.3 entry; `changelog:generate` refreshed (29 releases) and `changelog:check` passes; `changelog-data.test.js` count 28 → 29 with newest pin v2.6.3; `study-workspace.test.js` version pin re-pointed (including its `src-tauri/Cargo.toml` regex, which the v2.6.2 pass had left at 2.6.2).

---

## 2026-12-23 (v2.6.2) — Study tab groups with hover previews + memory estimates, Optimizations remake, design-token sweep

**Type:** owner-requested continuation ("the work stopped suddenly please continue") plus three new owner requests: Chromium-style tab grouping in the Study Mode header with tab previews showing resource (RAM) consumption, a remake of the text-heavy Optimizations tab, and applying the zip's design rules plus a sweep for surfaces missing them. Additive only; no resets, no reverts; unrelated uncommitted work untouched.

### 1. Study Mode header tab grouping (Chromium-style) — implemented
- Persistence: `StudyData.tabGroups` (id/name/color/collapsed/memberIds) with tolerant normalize in `ui/src/study/studyData.ts` — members pruned to existing documents, empty groups retired, one group per document, cap 8. `removeDocument` now prunes group membership the same way it nulls card/conversation links. Group colors reuse `SUBJECT_COLORS` (the existing Study palette; no new hues).
- Mutations: `createTabGroup`, `assignDocumentsToTabGroup`, `renameTabGroup`, `setTabGroupColor`, `setTabGroupCollapsed`, `removeTabGroup` (pure, `StudyChange` pattern).
- Menus (`ui/src/study/studyMenu.ts`): tab context menu gains "Add to new group…" / "Move to group" / "Remove from group" (strip only; Library/search menus unchanged); group chip menu offers collapse/expand, rename, recolor (named colors), close all tabs in group, remove group (danger).
- Strip render (`ui/src/components/StudyMode.tsx` via `ui/src/study/tabStrip.ts`): groups first, then ungrouped tabs; collapse to a chip; per-group member counts; `closeGroupTabs` mirrors `closeTab` view-state cleanup.
- CSS (`ui/src/study/study.css`): hairline group bands, dot + mono count chip, tokens only; documented in `docs/design-system/COMPONENT_GUIDELINES.md` (Verified, v2.6.2).

### 2. Tab hover preview cards with memory estimate — implemented
- `StudyTabPreviewCard`: title/format, pages or slides, file size, subject, group, snippet, and "≈ N KB estimated" memory line with an explaining tooltip. Dwell-opened (380 ms) on hover or keyboard focus, viewport-clamped, `pointer-events: none`, z-index 90 (below menus at 140), entrance fade suppressed by `prefers-reduced-motion` and `data-motion-reduced`.
- The estimate is honest by construction: UTF-16 bytes of material text + notes + extracted page text, per-page cache cost, fixed 180 KB rendered-view baseline (`tabStrip.ts` constants); labelled as an estimate on every surface, because the WebView exposes no real per-tab allocation. Verified in `study-tab-groups.test.js` against exact byte arithmetic.

### 3. Settings → Optimizations remake — implemented
- Four compact performance cards replace the four prose blocks: icon chip + title + one-line copy + control; the shared `SegmentedControl` (motion levels), the app's standard `role="switch"` / `.editor-switch` anatomy (reduce transparency, Aurora ambience), and a mono stepper (streaming preview chars). Same draft/Save flow, same persisted fields (`motion_level`, `reduce_transparency`, `stream_preview_chars`, `appearance.aurora_enabled`), same Rust validation. Long rationale moved to tooltips. Grid collapses to one column under 720 px.
- `ui/tests/optimizations-jsdom.test.js` updated to the new markup; all original guarantees kept (three levels, save round-trip, clamp bounds, motion-contract mapping).

### 4. Design-token sweep — implemented on touched surfaces
- `chat-remake.css`: 3× `color: #fff` on accent-filled buttons → `--v-accent-ink`.
- `workspace.css`: editor tab-group create button `#fff` → `--v-accent-ink`; `.live-coding-error` raw `#d9a35f` border/text → `color-mix(--v-warn 55%, --v-line)` / `--v-warn`; `.staged-*` delete colors `#d97b5f` → `--v-danger`.
- Audited and intentionally left (documented exceptions per `DESIGN_ENFORCEMENT.md`): document paper surfaces in `study.css` (PDF sheet, slide canvas), editor tab color-coding palette (`--tab-color`, a user-facing multi-hue feature), masks (`#000`, invisible), splash (pre-theme), legacy token families (`styles.css`, `themeStyles.css` — migration is a separate reviewed change), Motion Lab dark fallbacks.

### 5. Version and records
- Manifests 2.6.1 → 2.6.2: `src-tauri/Cargo.toml`, `Cargo.lock` (package line), `src-tauri/tauri.conf.json`, `ui/package.json`, `ui/package-lock.json` (both fields).
- `CHANGELOG.md` v2.6.2 entry added; `npm run changelog:generate` refreshed `releases.generated.ts` (28 releases) and `changelog:check` passes.
- `ui/tests/changelog-data.test.js`: released count 27 → 28, newest pin → v2.6.2.
- BUG-0037 recorded and fixed: the manifest version-pin test in `ui/tests/study-workspace.test.js` still asserted 2.5.0 — it was failing on the delivered v2.6.1 tree already; re-pinned to 2.6.2 (test-record update, not a behaviour change).
- New test file `ui/tests/study-tab-groups.test.js` (9 tests) registered in `npm run test:ui`.

### What was checked and what was not
- Checked by execution: `tsc --noEmit` clean; `vite build` green; full UI suite 779 tests — 778 pass, 1 fail (the recorded cargo-blocked legal-generator probe, `spawnSync cargo ENOENT` — no Rust toolchain in this verification environment; unchanged from v2.5.0/v2.6.0/v2.6.1 records). New/updated suites re-run individually: study-tab-groups 9/9, optimizations 5/5, changelog-data 10/10, study-workspace 8/8.
- Checked visually: the Study header strip (expanded group, collapsed chip, ungrouped tab), the hover preview card and the Optimizations tab were rendered from the shipped stylesheets (`verde.css`, `study.css`, `workspace.css`, `motion.css`) in a Chromium harness in light and dark themes and inspected (harness kept out of the deliverable tree under `work/harness/`).
- NOT checked: the real Tauri window on Windows (no Rust toolchain / no GUI here), `cargo build`/`cargo test`, and the Windows E2E path. The in-app behaviour of grouping/preview should be confirmed on the next Windows run.

---

## 2026-12-23 (v2.6.1) — owner-request audit: all 2026-12-22 items verified present and green; fresh-checkout test bootstrap repaired

**Type:** owner-directed re-analysis of all previously sent messages and prompts against the delivered v2.6.0 tree ("apply to the code anything that was skipped or not implemented"). Additive only; no resets, no reverts, no source behaviour changes.

### What was audited (read-only, then verified by execution)

Every owner-directed item from 2026-12-22 was checked against the actual code, not against plan documents:

1. **Chat remake** — confirmed in `ui/src/components/Chat.tsx` / `styles.css` / `motion.css` (open-typography assistant rendering, single agent-activity timeline, slim pills, floating capsule composer, staggered entrance on motion tokens).
2. **Live coding from the chatbox** — confirmed: `capsule-chip-live` in `Composer.tsx` toggles the per-chat flag, sends route into `ui/src/liveCodingSession.ts` (never `taskStart`), the session card renders at the end of its own chat's transcript and is cancelled/scoped on conversation switch; the standalone engine test (`ui/tests/live-coding.test.js`) still passes.
3. **Per-chat checkpoint restore** — confirmed: `ChatCheckpoints` embedded at the end of each transcript, listing only that conversation's `checkpoint <id>` entries, one-click Snapshot, previewed + confirmed + backed-up restore, full-history `CheckpointsPane` opened in a modal from the same section.
4. **Navigation cleanup** — confirmed: the rail renders Home / Project / Browser / Search / Tools / Tasks with an explicit in-source note that Live coding and Checkpoints have no navigation views; the `View` type has no `live-coding`/`checkpoints` members; `shell-jsdom.test.js` asserts the rail and the global menu contain neither.
5. **Marketplace remake** — confirmed: `MarketplacePane.tsx` (hero with counts, pill section tabs, featured source tiles, inline GitHub add form, installed-skills card grid), reachable from Tools → "Plugin marketplace", same backend commands.
6. **Optimizations tab** — confirmed: Settings → Optimizations backed by `ui/src/optimizations.ts` and Rust-validated persisted fields (`motion_level` with `MOTION_LEVELS`, `reduce_transparency`, `stream_preview_chars`) in `src-tauri/src/settings.rs`.
7. **Mandatory AI accuracy disclaimer** — confirmed with the exact required wording ("AI can make mistakes. Treat responses as reference material, not verified facts. Verify important information independently.") rendered once above the composer, presentation-only (`Composer.tsx`).
8. **Changelog/version reconciliation** — confirmed: v1.1.0–v1.6.0 restored entries, v2.0.0–v2.6.0 chain, manifests coherent at 2.6.0 before this round.

### What was found skipped and repaired (v2.6.1)

1. **BUG-0036 (fixed):** a fresh `npm install && npm run test:ui` could not run — the root manifest never declared `esbuild`, which every UI test needs to bundle the TSX sources. It had only ever been installed ad hoc. Fixed by adding `esbuild` to root `devDependencies`; lockfile regenerated. This is the one code-level gap the audit found in the v2.6.0 delivery.
2. **Cargo.lock staleness (fixed):** the committed lockfile still recorded the local `neelima` package at 2.5.0 after the 2.6.0 manifest bump. Aligned to 2.6.1; cargo would produce the same line on the next build. No dependency changes.
3. **Test records updated (test-only):** `ui/tests/changelog-data.test.js` expected release count 26 -> 27 with v2.6.1 newest; `ui/tests/release-history-jsdom.test.js` entry lookup scoped to the version row so a note that mentions "v2.5.0" in its body can no longer make the lookup return the wrong entry.
4. **Manifests** moved 2.6.0 → 2.6.1 (Cargo, Tauri, UI, lockfiles) with the v2.6.1 changelog entry above.

### Verification (clean environment, Linux, Node v24, dependencies restored from manifests)

- `npm run test:ui`: 770 tests — **769 pass / 1 fail**; the single failure is the pre-existing cargo-blocked legal-generator probe (`spawnSync cargo ENOENT`, BUG_REPORT §11 environment limitation), byte-identical in cause to the failure recorded with v2.5.0/v2.6.0.
- Adapter runtime suites 83/83; browser extension suites 25/25.
- `tsc --noEmit` clean; `vite build` green (advisory chunk-size warnings only).
- `npm run changelog:check` passes after regenerating `ui/src/changelog/releases.generated.ts`.
- Legal licence inventory unaffected (it does not embed the application version).

### Not verified here (unchanged, honestly recorded)

- Rust `cargo test` — no Rust toolchain in this environment. No Rust source changed in v2.6.1; the pending Windows `cargo test` closure for the v2.5.0 `settings.rs` validation additions remains exactly as recorded in BUG_REPORT §11.
- Playwright browser smoke and visual regression (engine BLOCKED state, unchanged), native desktop acceptance, live provider runs — all as recorded in `docs/verification/latest.md`.

---

## 2026-12-22 (v2.6.0 chat remake) — live coding from the chatbox, per-chat checkpoints, marketplace remake

**Type:** owner-directed implementation after the owner reported the chat UI "really broken and ugly", live coding/checkpoints still appearing in the navigation rail, and requesting a marketplace remake.

What was done:

- Removed the "Live coding" and "Checkpoints" rail buttons (`Sidebar.tsx`) and the Checkpoints item from the global context menu. The `View` type no longer contains `"live-coding"`/`"checkpoints"`; `App.tsx` no longer renders those views; the titlebar label map was updated. The rail is now Home / Project / Browser / Search / Tools / Tasks.
- New live-coding session engine `ui/src/liveCodingSession.ts`: singleton session state (providers, stream, staged files, request id) with the terminal-once `live-code` event contract, request-id filtering, checkpoint-before-apply, guarded restore, and explicit chat-scoping (`setActiveChatLiveCoding`, `resetLiveSessionForChatSwitch`). Sends route through it from the composer's new "Live coding" chip (`Composer.tsx`): with the chip on, a send calls `liveCodeStart` (never `taskStart`), refuses concurrent streams, and clears the chatbox on success. Skills/attachments/editor context are explicitly refused in this mode with guidance instead of being silently dropped.
- `LiveCodingPane.tsx` rebuilt as a view over the engine with an `embedded` mode: rendered inside the chat that started the session (end of that transcript, keyed by conversation id), it shows status, provider/model selects, Stop, Apply-all, staged diffs, its checkpoints section, and hides the prompt row because the chatbox drives prompts. Unmount cancels an in-flight stream. The standalone form is retained for the engine contract test.
- `Chat.tsx`: transcript wrapped in a readable column (`.chat-column`); the embedded live-coding card and the per-chat checkpoints section render at the end of the transcript; a conversation-keyed effect resets the live-coding session when the chat actually changes (ref-guarded so activation inside a chat is not reset on mount).
- `ChatCheckpoints.tsx`: "Full history" now opens the unchanged `CheckpointsPane` in an in-chat modal instead of navigating to a removed route; section restyled as a slim meta strip.
- Chat presentation remake in a new top-layer stylesheet `ui/src/chat-remake.css` (imported last in `App.tsx`): open-typography assistant messages (no heavy card), quiet accent user bubble, slim agent-activity timeline with left-rail tool rows and coloured running/error rails, slim done/error pills, floating composer capsule with focus ring, staggered transcript entrance, embedded live-coding card styling, checkpoint strip styling. All token-driven; ambient pulses gated by `data-motion-ambient`, entrances by `data-motion-reduced`; no new dependency.
- Mandatory AI accuracy disclaimer (P5, exact mandated wording) added once above the composer in `Composer.tsx` and above the Study chat composer (`StudyAside.tsx`), as non-interactive presentation that is never stored or focused.
- Marketplace remade (`MarketplacePane.tsx`, same commands): hero with counts, pill tabs, featured source tiles + review warning row, inline "Add from GitHub" form, installed-skills card grid shelf, adapters/inspector sections restyled.
- Tests: new `ui/tests/chat-remake-v2-jsdom.test.js` (5 mounted tests: chip scoping, engine routing without `taskStart`, embedded card with checkpoints and no prompt row, conversation switch ends the session, exact disclaimer placement/wording, in-chat checkpoints + full-history modal); `shell-jsdom.test.js` updated to assert the rail and global menu contain no Live-coding/Checkpoints entries; `changelog-data.test.js` release count updated for v2.6.0.

Checks:

- `npx tsc --noEmit` and `npm --prefix ui run build`: green.
- `node --test ui/tests/chat-remake-v2-jsdom.test.js`: 5/5 pass. `chat-remake-jsdom.test.js` 5/5 (engine contract incl. checkpoint-before-fileSave ordering). `checkpoints-pane-jsdom.test.js` + `shell-jsdom.test.js`: 17/17.
- `npm run test:ui`: 769/770 — the only failure is the recorded cargo-blocked legal-generator probe (`spawnSync cargo ENOENT`; no Rust toolchain in this environment; BUG_REPORT §11), the same pre-existing environment limitation recorded in the v2.5.0 entry.
- `npm run changelog:generate`: 26 releases parsed; `changelog-data.test.js` + `release-history-jsdom.test.js` 14/14.
- Visual check in light and dark themes with static DOM harnesses against the real stylesheets (`scripts/uiview/`): transcript, timeline, embedded live-coding card, checkpoints strip, disclaimer, marketplace hero/tiles/shelf all render correctly in both themes.
- Not checked in this environment: Windows `cargo build`/`cargo test` closure (no Rust toolchain here), and the Tauri runtime itself — the UI work is verified by mounted DOM tests plus the static visual harness, not by a running desktop app.

---

## 2026-12-22 (chat transcript redesign + source zip) — Chat UI cleanup, source archive

**Type:** owner-directed design fix after live UI comparison tests ("chats ui look too ugly") plus source zip packaging.

What was done:

- Redesigned the Coding chat transcript in `ui/src/verde.css` and `ui/src/components/Chat.tsx`. `.chat` is now a centred single-column grid (`minmax(0, 860px)`) so every message, notice, checkpoint and activity row shares one reading edge.
- Assistant replies are full-column `--v-surface` hairline cards with a 15px radius, hairline border, soft shadow and a `.msg-head` header (mint `N` avatar tile, Space Grotesk author name, mono uppercase "Assistant" label). `.msg-text` is 13.5px with 1.68 line-height, and rich-message first/last margins are trimmed.
- User bubbles stay mint on the right (`justify-self: end`, max-width `min(78%, 640px)`), with a soft shadow.
- System rows are now `--v-surface-2` note cards with a 3px left rule. Protocol malformed-tool notices use `.sys-row-danger` with an alert icon and `role="alert"`; `.done-row` uses ok surface/line and `.err-row` uses the danger tint.
- Checkpoints and agent-activity panels inside `.chat` use `--v-surface`, `--v-line` and `--v-r-md` to match the message cards. A `max-width: 640px` rule tightens chat padding and widens the user bubble to 88%.
- Updated `docs/design-system/COMPONENT_GUIDELINES.md` section 13 with the new transcript column, card, header, note-row and responsive rules.
- Verified live in the rebuilt app in light and dark themes, at 390px width (no horizontal overflow), and confirmed the Coding home is unchanged.
- Built `neelima-source-2026-12-22.zip` from the working tree using the same exclusions as the previous source archives (no `.git`, `node_modules`, `target`, `.tmp`, `.neelima`, `dist`, `ui/dist`, `backups`, `.cloud-attachments` or old zip files).

Checks:

- `node --test ui/tests/chat-jsdom.test.js ui/tests/chat-remake-jsdom.test.js`: 14/14 pass.
- `npm --prefix ui run build` passes (includes `tsc --noEmit`); `cargo build --manifest-path src-tauri/Cargo.toml` passes.
- `npm run test:ui`: full suite pass (see terminal output).
- Not checked by a dedicated automated visual baseline: the Playwright baseline script remains unavailable; light/dark/mobile chat screenshots were reviewed manually in `.tmp/ui-compare/shots/` (`26`–`30`).
- Note: `ui/tests/rich-wiring-jsdom.test.js` (not part of `test:ui`) still has 3 pre-existing failures expecting the older local RichMessage copy/PNG buttons; unrelated to this change.

---

## 2026-12-22 (live UI comparison tests) — Desktop app run, Marketplace tab bug fixed

**Type:** owner-directed live UI run and comparison tests after the v2.5.0 merge and Marketplace redesign.

What was done:

- Ran the rebuilt desktop app (`target/debug/neelima.exe`) with WebView2 debugging enabled and drove the real UI through the DevTools protocol.
- Compared and checked: mode picker, Coding home + composer capsule, permission/Ideas/model/slash popups, Tools → Marketplace (Skills, Provider adapters, light and dark, 760px and 390px widths), Settings → Optimizations, Settings → Providers → API Providers with the model Combobox open, and Study Mode (reader, Home, Library, 390px width). No console exceptions; no horizontal overflow at the tested widths.
- **Bug found and fixed:** both Marketplace tab panels use the `hidden` attribute, but `.page-stack { display: flex }` overrode the browser `[hidden]` rule, so the Skills panel stayed visible on the Provider adapters tab. Added a scoped `#app .marketplace-pane [role="tabpanel"][hidden] { display: none !important; }` rule in `ui/src/verde.css` and a guard test in `ui/tests/platform.test.js`.
- Rebuilt `ui/dist` and `target/debug/neelima.exe`, relaunched the app, and retested: only the active Marketplace panel renders (`display: none` for the hidden panel, `flex` for the active one).
- Image comparison against the old reference screens: dark Marketplace vs `docs/screenshots/3q1-12-marketplace.png` = 88.2% changed pixels; Coding home vs `docs/screenshots/3q1-01-home-welcome.png` = 99.9% changed pixels. The new UI is intentionally different from those old designs. Screenshots are in `.tmp/ui-compare/shots/`.

Checks:

- `node --test ui/tests/platform.test.js`: 10/10 pass (including the new hidden-panel guard).
- `npm --prefix ui run build` passes; `cargo build --manifest-path src-tauri/Cargo.toml` passes.
- `npm run test:ui` pass after the fix (see terminal output).

---

## 2026-12-22 (later) — Local UI redesign restored, Marketplace rebuilt on Verde, v2.5.0 ZIP applied

**Type:** owner-directed restoration after ZIP snapshots (v11–v16 and v2.5.0) overwrote local UI work. No resets or reverts; every newer ZIP feature is kept.

What was done:

- Restored the local Verde redesign from the local backup: chatbox/capsule pill, chatbox popup listboxes, `/` skill picker, Combobox model picker (`Combobox` export in `ui/src/components/ui/index.ts`, per-mode model picker in `ApiProvidersPane`, Study model picker plus redesigned project/permission/Ideas/editor menus in `Composer`), the Study desktop/mobile redesign (`study.css`, `study-mobile.css`, `StudyMode`, `StudyHome`, `PdfReader`, `PracticeLoop`, `StudyLibrary`, `StudySidebar`, `studyData`, mobile Study components), aurora gradient/pause work, screenshot capture cap and timer alarm sound. Restored matching tests (`api-providers`, `aurora-css`, `study-data`) and the design-doc sections (Chatbox popup boxes, Combobox).
- Applied the v2.5.0 ZIP content: chat remake core (activity timeline in `Chat`, per-surface checkpoints with `ChatCheckpoints`/`checkpointActions`), Optimizations settings and tab (`optimizations.ts`, `SettingsModal`, Rust settings fields/validation/test), motion wave (`motion.css`), 2.5.0 manifests, restored v1.1.0–v1.6.0 changelog entries and docs. Kept the local verification engine (visual-regression check, Windows shell quote fix) and local test timeout fixes. The ZIP's Rust files reverted local compile fixes (`Wry`/`WRY`, visibility, derives), so only the real Optimizations hunks from `settings.rs` were applied on top of the compile-fixed tree; the stale ZIP version assertion in `study-workspace.test.js` was updated to 2.5.0 instead.
- Rebuilt the Marketplace (Tools) UI on the design system: page header, bordered tabs, hairline cards, labelled 36px token fields, status chips, shared empty state, adapter rows, Inspector steps and skill rows. Added the Verde CSS under `.marketplace-pane`, replaced the legacy raw-hex marketplace/skills block in `styles.css`, and documented the surface in `COMPONENT_GUIDELINES.md` and `RESPONSIVE_DESIGN.md` (existing 767px breakpoint).
- Tokenized the new v2.5.0 chat-remake CSS (checkpoints, activity timeline, approval state, runtime notice) to `--v-*` tokens.

Checks:

- `npx tsc --noEmit` clean.
- `npm run test:ui` **769/769** after regenerating `licenses.generated.ts` with `npm run legal:generate`; `legal-inventory` 10/10.
- `npm run legal:check`, `npm run changelog:check`, `npm --prefix ui run build` pass.
- `cargo check --manifest-path src-tauri/Cargo.toml` passes; `cargo test --lib optimizations_fields_load_and_validate` passes.
- Not checked: the restored Marketplace, chat popup menus and Study surfaces were NOT visually inspected in the running app this round.

---

## 2026-12-22 (latest) — v2.5.0: chat remake core applied, per-surface checkpoints, Optimizations tab, motion wave, v1.1.0–v1.6.0 restored

**Type:** owner-directed implementation round ("the chat remake was not applied to
this. the check points must be in the chats for their own specific chats which also
includes the live coding. there is no optimization tab nor fluent and fluid animations
in the app. the version 1.1.0 to 1.6.0 in the changelog is missing … try to find them
and reimplement them"). This message is recorded as the owner's Gate D authorization
for the CI core (roadmap §12.11, updated additively). Git state audited before any
write; no resets, stashes or reverts; all prior work preserved; the dedicated
Checkpoints page and every existing surface kept.

What was done:

- **Changelog restoration (the version question answered in the record).** The six
  planned v1.1.0–v1.6.0 entries are restored in `CHANGELOG.md` as explicit released
  entries placed chronologically between v2.0.0 and v1.0.0, each with a provenance
  note and per-scope-bullet implementation markers. The audit behind the markers:
  v1.1.0, v1.3.0, v1.5.0, v1.6.0 fully implemented (verified against source in the
  recorded changelog-verification audit and re-spot-checked in this round);
  v1.2.0 implemented with its honestly recorded gaps kept visible (`neelima://`
  deep-link not implemented, automatic cloud sync deliberately not built, OneDrive
  live-tenant unverified, TeraBox provider limitation); v1.4.0 partial (screenshot
  capture yes, automated visual-regression comparison not built). `v2.5.0` added for
  this round; manifests (Cargo, Tauri, UI, lockfiles) moved 2.4.0 → 2.5.0; the
  `SettingsModal` version fallback updated. `scripts/restore_versions_changelog.py`
  records the exact edit (checked by `changelog-data.test.js` + `changelog:check`).
- **Chat remake core (CI-3/CI-4/CI-5 essence) in `ui/src/components/Chat.tsx`.**
  Consecutive tool-call transcript entries now render as ONE collapsible
  agent-activity timeline (summary "N steps · running/completed/failed counts",
  tools chip, pulsing indicator while running, collapsed-but-inspectable when
  finished; presentation-only — the transcript, its ordering and every detail card
  are unchanged). Approval cards gained a "Pending decision" state chip; message
  actions now appear on hover or keyboard focus instead of cluttering every row.
  The approval/bridge/provider-wait/verdict wiring is untouched.
- **Per-surface checkpoints.** New shared module `ui/src/checkpointActions.ts`
  (timestamp normalization, guarded snapshot, previewed + confirmed + backed-up
  restore) now backs three surfaces: the dedicated Checkpoints page (refactored to
  the shared helpers, UI unchanged), the new `ChatCheckpoints` section embedded in
  the chat transcript (conversation-linked checkpoints read from the persisted
  transcript's `checkpoint <id>` entries — never inferred — plus the most recent
  workspace snapshots, a Snapshot control, and Full history navigation), and the
  live-coding pane, which now (a) carries the same checkpoints section and (b)
  captures a `before live coding apply` checkpoint before every apply pass (one per
  pass; an agent-running refusal is guidance and never blocks the apply).
- **Optimizations tab (Settings → Optimizations).** New persisted settings
  `motion_level` ("full"|"reduced"|"off"), `stream_preview_chars` (1,000–50,000,
  default 6,000) and `reduce_transparency` (bool) — Rust `settings.rs` struct +
  defaults + save-time validation + tests; applied at runtime by
  `ui/src/optimizations.ts` through the root attributes the existing motion
  contract already understands (`data-motion-ambient="off"` pauses ambient loops;
  `data-motion-reduced="true"` collapses everything to near-instant, the same
  attribute the OS preference drives). The tab exposes motion level, reduce
  transparency, streaming preview length and an Aurora ambience on/off that reuses
  the existing appearance setting. The streaming preview tail now follows
  `stream_preview_chars` (transcript never truncated).
- **Fluid motion (motion wave in `ui/src/motion/motion.css`).** Shared soft-pulse
  for running/stream indicators, one consistent entrance for every main-content
  pane on navigation, small stagger for checkpoint rows. Everything honours
  reduced motion (OS preference authoritative over both Optimizations levels);
  no new dependency.

Checks (all runnable in this sandbox):

- `npx tsc --noEmit` clean.
- `npm run test:ui` **766 pass / 1 fail** — the single failure remains the
  recorded cargo-blocked `legal-inventory` probe (environment, in BUG_REPORT §11,
  not an application regression).
- New suites: `ui/tests/chat-remake-jsdom.test.js` (5 tests: grouping/collapse,
  running expansion, per-chat checkpoints incl. snapshot + confirmed restore,
  no-workspace behaviour, live-coding checkpoint-before-apply ordering) and
  `ui/tests/optimizations-jsdom.test.js` (5 tests: tab presence, persistence
  round-trip, clamp, level mapping, bounds) — 10/10 green.
- `npm run test:adapters` **83/83**, `npm run test:extension` **25/25**.
- `changelog-data.test.js` + `release-history-jsdom.test.js` updated to pin the
  restored structure (25 released entries, newest v2.5.0, current-build badge on
  v2.5.0, restored-entry provenance + honest markers); `npm run changelog:generate`
  + `changelog:check` ok.
- Rust: new `optimizations_fields_load_and_validate` test in `settings.rs`; NOT run
  here (no cargo) — needs one Windows `cargo test` run with the other pending
  Rust evidence (recorded limitation).

Not checked / remaining gaps (unchanged by this round):

- The remaining Conversational Interface 2.0 milestones (CI-1/CI-2 formal
  contracts, CI-6–CI-11) are NOT STARTED and still follow the Gate C proposal.
- The three honestly-marked scope gaps inside the restored v1.x entries
  (`neelima://` deep link, automatic cloud sync, visual-regression comparison)
  are still open — they are recorded, not silently dropped.
- Windows `cargo test` closure for all pending Rust-side evidence (BUG-0008,
  BUG-0014, the new settings tests).

---

## 2026-12-22 — Core Completion programme: version split v2.0.0–v2.4.0 and Prompt 1 baseline reconciliation

**Type:** owner-directed version consolidation + read-only reconciliation round
(Prompt 1 of the "NEELIMA — Core Development and Product Completion" brief).
Application source deltas are limited to: `CHANGELOG.md` consolidation, four version
manifests, one version-fallback constant in `ui/src/components/SettingsModal.tsx`, and
two changelog test files updated to pin the new structure. No feature code was
changed; no resets, stashes or reverts were performed (git state audited before any
write).

What was done:

- **Version split (owner instruction: "update the version to 2.0.0 to 2.4.0 … split
  the versions … with the features added now in changelog history").** The planned
  v1.1.0–v1.6.0 changelog scope entries and the unreleased `v1.1.0-dev` development
  snapshot were consolidated into five released entries: **v2.0.0** (unified
  conversation rendering, lifecycle and navigation), **v2.1.0** (portable archives,
  cloud integration and deletion controls), **v2.2.0** (API Live Coding Workspace and
  Verification Engine), **v2.3.0** (browser attachments, human verification and
  session recovery), **v2.4.0** (error guidance, log retention and audit remediation).
  A provenance note in the changelog preamble records the consolidation; every
  historical entry below v2.0.0 is unchanged; implementation dates from the former
  snapshot subsections are preserved inside the entries. Claims were grounded against
  the recorded snapshot (LaTeX/math rendering verified in `ui/src/rich` source before
  being claimed; known gaps — OneDrive live tenant, TeraBox, deep-link, no automatic
  sync — carried into v2.1.0's entry verbatim).
- **Manifests:** `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`,
  `ui/package.json`, `Cargo.lock` (neelima package) moved 1.0.0 → **2.4.0**;
  `SettingsModal.tsx` version fallback updated to match.
- **Changelog data regenerated** (`npm run changelog:generate` → 18 released,
  0 planned, 0 development; `changelog:check` ok) and the two changelog test suites
  (`changelog-data.test.js`, `release-history-jsdom.test.js`) updated to pin the
  consolidated structure — released count 18, newest v2.4.0, no planned or
  development-kind entries, the v1.0.0 historical timestamp test unchanged.
- **Prompt 1 deliverables:** `docs/audits/core-completion/P1-BASELINE-RECONCILIATION-2026-12-22.md`
  (updated defect classification; implementation-vs-roadmap delta matrix; dependency
  and architecture problem list; prioritized remediation plan mapping every open BUG
  id to the programme prompt that will close it; regression test plan; acceptance
  criteria check). `BUG_REPORT.md` gained additive §15 (fresh test execution table,
  version-split record, remediation assignment); sections 1–14 untouched.
  `NEELIMA_ROADMAP.md` gained §14 (programme record: prompt states, version
  consolidation, Gate interaction for §12/§13) and §10 items 10/11 gained programme
  pointers.
- **Fresh verification executed this round (Linux sandbox, no cargo):**
  `test:ui` **754 pass / 1 fail** — the one failure is the documented
  `legal-inventory.test.js:177` `cargo metadata` environment block, not an
  application bug; `test:adapters` **83/83**; `test:extension` **25/25** (after
  reinstalling the recycled sandbox's empty `node_modules`); `tsc --noEmit` clean;
  changelog suites **12/12**.

Not checked / not claimed:

- Rust `cargo test`/`cargo check` (no toolchain here) — BUG-0008/BUG-0014 Windows
  closure and all pending Rust evidence remain open, recorded as P0 in the P1 plan.
- Windows runtime, installer, live provider OAuth, and the browser-bridge live E2E —
  all remain unverified by design of this environment.
- No application runtime was launched; the version bump is verified by tests and
  generated data, not by a packaged build.

Next (per the owner's execution order):

1. Prompt 2 — Core AI and Conversation Reliability: audit Main Chat, Coding Mode,
   Study Mode, history, streaming, model selection, provider integration,
   attachments and persistence; close the assigned FE defects (BUG-0013, BUG-0019,
   BUG-0021, BUG-0022, BUG-0023, BUG-0033, BUG-0034); verify the prompt's end-to-end
   acceptance scenario. Prompt 2 must not begin until this entry is reviewed.
2. The P0 Windows `cargo test` closure run should be recorded on the build machine
   alongside Prompt 2.

## 2026-12-22 (later) — Browser Extension 2.0: Gate C architecture proposal drafted

**Type:** planning document only. No application source file was created, edited or run;
no milestone was implemented; historical entries are untouched. Gate D remains **not
granted**.

What was done:

- `docs/ext/EXT2-ARCHITECTURE-PROPOSAL-2026-12-22.md` created (Gate C draft for owner
  review), grounded in the Gate B audit. Contents: layered architecture with an explicit
  kept-vs-added table (the existing content scripts, service worker, protocol, native
  host, pipe router and the single `approve_and_execute` execution path are kept; all
  EXT-1..3 capability is additive inside `browser_bridge.rs`/`native_host.rs`); protocol
  evolution policy (v1 stays, additive operations advertised via `bridge.capabilities`,
  reserved `task.status`/`task.cancel` activated in EXT-3, `workspace.list` stays
  reserved until EXT-7, one additive-optional `origin` field in EXT-2 for BUG-0027);
  connection health state machine with bounded backoff and honest `outcome_unknown`
  restart semantics; two concrete options for the BUG-0026 authenticated-IPC decision
  (installer-issued shared token validated before the first protocol byte — recommended
  — vs. documented acceptance of the session boundary); Mode A mapped onto the existing
  `AskAll` default; Mode B as a backend-owned `SessionGrant` (workspace-bound operation
  classes, proposed 15 min default / 8 h cap expiry, desktop-UI-only issuance,
  per-operation revalidation, immediate revocation, scope never leaked through
  `bridge.capabilities`, dies with the fail-closed bridge switch); capability
  separation table over the existing 8-tool allowlist with execute still excluded;
  desktop-side external-disclosure consent flow (audit concern 12) recorded in the
  action ledger; unified task lifecycle mapped onto existing primitives with `paused`
  deferred rather than invented; durable-idempotency recommendation (Q2); testing plan
  per layer with the real-Windows Chrome/Edge Phase 13 script as the EXT-1 acceptance
  artifact (audit F5 gap); seven open questions (Q1–Q7) for the owner; milestone
  mapping to audit evidence.
- `NEELIMA_ROADMAP.md` §13.11 Gate C state updated additively to "Proposal drafted,
  awaiting owner review" with the document path; the recommended execution order line
  now includes reviewing Q1–Q7. §10 Outstanding decisions item 11 extended to name the
  Gate C proposal review. Nothing else in the roadmap was altered.

Checked in this round:

- Git state audited before any write (no reset/clean/stash/revert performed; pre-existing
  uncommitted work left untouched).
- Proposal facts spot-checked against source: `ALLOWED_TOOLS` (8 file tools,
  `browser_bridge.rs:54`), `APPROVAL_TIMEOUT` 120 s and `IDEMPOTENCY_RING` 200
  (`browser_bridge.rs:51,68`), `PermissionMode::{AskAll,AskWrites,FullAccess}` with
  `AskAll` default (`settings.rs:382,642`), 256 KiB `MAX_BYTES` (`protocol.js:8`),
  reserved operations and SEC-001 liveness-only `bridge.status`
  (`browser-extension/docs/NATIVE-HOST-PROTOCOL.md`), BUG-0026/BUG-0027 records in
  `BUG_REPORT.md`.
- The Gate B audit (`docs/audits/ext2/EXT2-BROWSER-EXTENSION-AUDIT-2026-12-22.md`) was
  re-read in full and found complete; its evidence and limits stand as recorded there.

Not checked / not claimed:

- No build, test, native run or browser run was made this round (documentation only), so
  no new verification evidence was produced; the audit's verification limits (live
  Windows E2E never run, Rust suites reported not re-run) remain open and are exactly
  what EXT-1 acceptance must close.
- The proposal is a draft: it accepts nothing, implements nothing, and its Q1–Q7
  recommendations bind no one until the owner decides.

Next:

1. Owner reviews the Gate B audit and the Gate C proposal (Q1–Q7).
2. On approval of the EXT-1..3 scope and explicit Gate D authorization: implement
   EXT-1 → EXT-2 → EXT-3, each with its own tests and the Windows end-to-end
   demonstration, before any EXT-4+ feature work.

## 2026-12-22 (later) — Browser Extension 2.0: roadmap initiative (Gate A) and Phase 0 extension audit (Gate B)

**Type:** planning + read-only audit. No application source file was created, edited or
run beyond the extension test suite re-run; no milestone was implemented; historical
entries are untouched.

What was done:

- `NEELIMA_ROADMAP.md` §13 added: **"Neelima Browser Extension 2.0 — Unified Browser
  Companion (proposed, 2026-12-22)"** — a standalone initiative recorded from the owner's
  unified upgrade brief, deliberately separate from §12 (Conversational Interface 2.0).
  It captures the three-in-one product (AI-to-desktop bridge, browser assistant,
  developer companion), the architecture principle (extension is the interface, desktop
  is the authority, no second execution architecture), the ten feature modules, the
  dependency table verified against recorded state, a new `EXT-0`…`EXT-11` identifier
  namespace (checked conflict-free against Study-N, 3Q/3R/3S, DS-0, Appearance-1,
  Merge-1, BUG-xxxx and CI-x), twelve milestones mapped to the brief's phases 0–11 with
  EXT-0 marked DONE-as-audit and every other milestone NOT STARTED, the EXT-1→EXT-2→EXT-3
  first release gate, binding security/privacy rules (both permission modes on one
  backend infrastructure, workspace confinement, external-disclosure consent, no second
  engines, no credentials in extension storage), testing requirements, the eight
  acceptance checkpoints, deliverables and gates A–E. §10 Outstanding decisions gained
  item 11 (accept the Gate B audit, approve the EXT-1..3 scope, authorize Gate D).
- `docs/audits/ext2/EXT2-BROWSER-EXTENSION-AUDIT-2026-12-22.md` created (Gate B,
  read-only): full inspection of `browser-extension/**` (manifest, background service
  worker, protocol, content scripts, scan scheduler, result relay, popup, options,
  README, BUILD-STATUS, protocol/threat-model/testing docs), `native-host/**` (host
  binary + Windows/Linux/macOS manifests), `src-tauri/src/browser_bridge.rs` and
  `src-tauri/src/native_host.rs` (pipe server, SEC-001 gates, shared approval path),
  `scripts/install-bridge.*` and `package-browser-extension.ps1`, plus reconciliation
  with `BUG_REPORT.md` and `docs/audits/FEATURE-VERIFICATION-2026-12-18.md`.

What the audit verified (source, this date):

- The brief's target pipeline already exists end to end in code: page → provider/generic
  content scripts (guard keys, shared debounced scan scheduler, explicit click only) →
  MV3 service worker (HTTPS origin + enabled-site + tab-identity validation, schema
  validation with fresh extension-minted request IDs, 4 s duplicate window,
  metadata-only bounded history) → `com.neelima.browser_bridge` native host
  (length-prefixed v1 JSON, 256 KiB caps, stderr-only logging) → Windows named pipe /
  Unix socket inside the Tauri app (fail-closed `browser_bridge_enabled` re-checked per
  request, peer-image check before the first byte, message-mode framing) → one shared
  `approve_and_execute` path (tool allowlist without `run_command`, typed args
  validation, workspace binding, risk→approval mapping shared with the agent route,
  120 s approval window with waiter-before-emit, unified action ledger, in-memory
  idempotency ring) → capped result relay to the requesting tab with insertion only on
  an explicit user click. Extension ID derivation from the manifest `key` re-computed
  and matches the origin pinned in the Windows native-messaging manifest.
- All 14 "previously reported concerns" from the brief re-checked with per-item verdicts:
  12 not observed / not applicable against current source (approval batching, protocol
  mismatch, duplicate submissions, trusted extension settings, stale docs, and so on);
  1 open requirement (external-disclosure consent — becomes EXT-2 scope); registration
  and IPC verdicts are source-level only because no Windows host was available.
- Test re-run in this sandbox: `npm run test:extension` → **25/25 pass** after installing
  dev dependencies (the two initial failures were the sandbox's missing `jsdom` module —
  environment, not code). Rust-side results (124 pass) remain **reported**, not re-run:
  no `cargo` in this sandbox. A live Windows registered-browser round trip remains
  **never verified** in any record — the largest implemented-vs-verified gap, and the
  acceptance artifact EXT-1 must produce.
- Recorded defects carried into §13 scope: BUG-0026 (Unix socket peer-credential gap;
  Windows pipe image check is explicitly not authentication), BUG-0027 (approval card
  shows extension-supplied `site`, not a verified origin), non-durable idempotency
  (documented in-memory ring), deprecated `execCommand('insertText')` in the result
  relay, three near-identical provider scripts to be registry-ised in EXT-4, and no
  side panel / session-approval / disclosure-consent / task-lifecycle surfaces at all
  (greenfield for EXT-2..EXT-8).

Decisions:

- §13 is recorded as proposed; all milestones except the EXT-0 audit remain NOT STARTED.
- No implementation of EXT-1 or any later milestone was started: Gate D is **not
  granted**, matching the brief's staged recommendation (roadmap → audit → approval →
  milestone-by-milestone implementation) and the roadmap §9 acceptance rules.
- The brief's "Phase 1–3 first release gate" recommendation is recorded verbatim as the
  EXT-1→EXT-2→EXT-3 gate in §13.5.

Checked in this round:

- `npm run test:extension` (25/25, mocked Native Messaging) — re-run, passed.
- Extension-ID derivation cross-check — re-run, matched.
- No build, no native run, no network request against live providers (sandbox limits,
  stated in the audit).

Not checked:

- Windows native messaging E2E, Chrome/Edge registry effects, live provider websites,
  service-worker suspension behaviour, Rust test re-run (no cargo).

Next:

1. Owner review of the Gate B audit; decision on §10 item 11 (accept audit, approve
   EXT-1..3 scope, authorize Gate D).
2. If authorized: EXT-1 produces the first live Windows registered-browser verification,
   then EXT-2 (Mode B + disclosure consent) and EXT-3 (unified task engine).
3. Conversational Interface 2.0 (§12) Gate C review remains separately open.

## 2026-12-22 — Conversational Interface 2.0: roadmap initiative (Gate A), chat-UI architecture audit (Gate B) and Gate C proposal draft

**Type:** planning + read-only architecture audit. No application source file was created,
edited or run; no milestone was started or accepted; historical entries below are untouched.

What was done:

- `NEELIMA_ROADMAP.md` §12 added: **"Neelima Conversational Interface 2.0 — Unified Hybrid
  Chat Experience"** as a standalone proposed initiative (deliberately not inside Adaptive
  Design System 2.0, which has no canonical record per §5, and not inside the Study
  initiative), with a new `CI-1`…`CI-11` identifier namespace (checked conflict-free against
  the roadmap, work log, changelog and bug report). All eleven milestones are recorded
  **NOT STARTED**. The section records the objective, the scope (three presentation types —
  normal conversation, thinking/activity timeline, permission cards — unified rendering
  architecture, state lifecycle, composer, desktop/mobile adaptation, motion, accessibility,
  performance), the dependencies (with the honest note that "Adaptive Design System 2.0" has
  no canonical repository record, so the operative dependency is the implemented
  token/motion infrastructure), testing requirements, safety rules, acceptance rules,
  deliverables and the five execution gates A–E. CI-11 (Conversation Export and Document
  Generation: PDF/MD/TXT/DOCX/HTML/JSON/CSV, export scope selection, content preservation,
  local-only generation, no chain-of-thought or secrets in exports) is recorded after CI-10
  per the brief. §10 gained outstanding-decision item 10 (approve the Gate C proposal /
  grant Gate D).
- Gate B audit (read-only) written to
  `docs/audits/ci2/CI2-CHAT-UI-ARCHITECTURE-AUDIT-2026-12-22.md`: full inventory of chat
  surfaces (`Chat.tsx`, the `ui/src/rich/` engine, `StudyAside`, `StudyMobileChat`,
  `LiveCodingPane`, `Composer`, `VerdictCard`, `DiffModal`), the single-parser /
  one-legacy-renderer situation (`ChatMarkdown` kept only for the Legal pane), the
  event/data-model map (one untyped `evt` envelope; `TranscriptEntry.kind` a free string;
  three separate conversation data models), the approval flow (`ApprovalCard` /
  `BridgeApprovalCard` / native `confirm.rs`; every decision round-trips through
  `ui_approve`; no per-call "always allow" exists), motion/theme state (motion contract in
  `ui/src/motion/`; three theme styles withdrawn by record; no global animation-disable
  setting), performance findings (no component `memo()`, no virtualization, whole-tail
  streaming re-parse) and 12 ranked architectural risks with file/line evidence.
- Gate C proposal drafted for owner review at
  `docs/ci/CI2-ARCHITECTURE-PROPOSAL-2026-12-22.md`: typed `ConversationItem` presentation
  model built by pure adapters over the three existing data sources (persistence formats
  untouched — no transcript migration), a `ConversationTimeline` component architecture with
  the rich engine extended and never replaced, one `PermissionCard` family over the two
  existing backend decision contracts (no frontend bypass; approve-once/scope requires a
  Rust authorization design first), a derived `ConversationPhase` lifecycle, motion/glass
  direction on the existing motion system, a performance plan (memoization, scoped store
  subscriptions, virtualization, streaming delta parse), a 9-stage test-first migration
  strategy, an explicit will-not-change list and 7 numbered open questions (Q1–Q7) for the
  owner. The proposal authorizes nothing.

Checked in this round:

- Key audit claims re-verified by hand against the sources before publishing:
  `ui/src/types.ts:143` (`TranscriptEntry`, `kind: string`); `src-tauri/src/agent.rs`
  `AgentEvent` (`kind: String` envelope); `ui/src/themeStyle.ts:15`
  (`UNAVAILABLE_THEME_STYLES`); `ui/src/components/Chat.tsx` `Entry` dispatcher and
  `ApprovalCard` (L238) / `BridgeApprovalCard` (L290) / `ProviderWaitCard` (L330) /
  `StreamPreview` (L385); `ChatMarkdown` production consumers (only `LegalPane.tsx`); and
  the absence of component-level `memo(` in `ui/src` (zero hits).
- The edited roadmap was re-read around both edit boundaries (§10 item 10 inserted, §11
  body unchanged, §12 appended; file now 930 lines).
- No build or test run was made: no application file changed, so there is nothing to
  compile; the audit and the proposal are static documents.

Not checked:

- No runtime, native or installer verification exists or is claimed for this entry (no
  code was written).
- Gates C (owner review), D (implementation authorization) and E (acceptance) are open.
- The audit's line numbers reflect the working tree as inspected on 2026-12-22 and will
  drift with future edits.

Next:

1. Owner reviews the Gate C proposal and answers Q1–Q7 (or approves as-is).
2. Owner grants or withholds Gate D; if granted, CI-2 starts with the formal CI-1 audit
   pass and the `ui/src/conversation/` contracts, each step with tests.
3. Milestones stay NOT STARTED in the roadmap until then.

---

## 2026-12-22 — Diagnostic log retention: automatic expiry + manual deletion in Data Controls

**Type:** new feature (log lifecycle). No historical entries touched.

Problem: the diagnostic files accumulated without bound. `neelima-error-report-*.json`
(one per crash, panic, unclean session or user-requested report) were never cleaned up;
the size-based rotation in `app_log::init` only ever ran once per process, so a
long-running session could still grow `neelima.log` past its 1 MB cap; and there was no
user-facing way to delete any of it.

What was done:

- `src-tauri/src/app_log.rs` rewritten around `Mutex<Option<File>>` so the live handle can
  be closed/reopened atomically under the log lock (the swap makes rename/delete safe on
  Windows). New: write-time size rotation (`LOG_BYTES` counter; rotation retries
  transparently if a scanner holds the file), `sweep_expired`/`sweep_dir` (whole-file
  expiry of `neelima.log.1` and every `neelima-error-report-*.json` by mtime),
  line-level expiry inside the active log (undatable lines are always kept),
  `clear_active_log` (delete + recreate + audit marker), `clear_all_logs`,
  `delete_log_file` (strict name allowlist — only `neelima.log.1` and
  `neelima-error-report-*.json`; separators and `..` refused), `file_inventory`, and
  `start_retention_timer` (hourly daemon thread; re-reads the preference each tick).
- Retention is a real setting: `log_retention_days` in `Settings` (serde default 14,
  validated 0..=365 in `validate_settings`, 0 = keep until deleted manually). Synced into
  `app_log` at startup (`lib.rs` native setup: set + immediate sweep + timer start) and on
  every successful `ui_settings_set` (`ui.rs`).
- Data Controls gained a "Logs" section (Settings → Safety & Data → Data controls):
  summary badges (total size, report count, active/archived log), automatic-expiry radios
  (7/14/30/90 days, keep-until-deleted), a file table (archived log + every report with
  per-file delete), and "Delete all logs now…" behind a ConfirmDialog.
- The Console Logs pane gained a "Clear logs" button using the same backend command.
- New commands `ui_data_logs_info` and `ui_data_logs_delete` in `commands_data.rs`:
  registered in `lib.rs`, allow-listed in `permissions/app.toml` (ACL parity re-verified:
  137 registered = 137 granted), and every deletion is recorded in the append-only
  deletion history under the new `DELETION_SCOPE_LOGS` ("logs") scope.
- Unit tests (5 new in `app_log.rs`): line-timestamp parsing, line expiry cutoffs, strict
  deletable-name allowlist, whole-file sweep (expired vs. fresh vs. disabled), and one
  lifecycle test covering init → write → forced rotation → clear → clear-all → sweep →
  inventory → single-file refusal (the only test allowed to call `init`, which
  initializes process-global OnceLocks once).

Checked in this round:

- `npx tsc --noEmit` exit 0. Full `npm run test:ui`: 736 pass / 1 fail, the fail being
  `legal-inventory.test.js` "regeneration with unchanged inputs is a no-op" which spawns
  `cargo` (`spawnSync cargo ENOENT`) — environment-only failure, unrelated to this change.
- New `ui/tests/data-logs-jsdom.test.js` (4 tests) passes: card inventory renders, expiry
  radio writes `settingsSet` with the chosen window, bulk delete confirms and passes
  `null`, per-file delete passes the exact file name. Added to `test:ui`.
- ACL parity check re-run against the parsed lists (both new commands present on both
  sides).

Not checked:

- `cargo check`/`cargo test` were not run in this environment (no Rust toolchain); the
  Rust changes are reviewed by hand but not compiled here. Native verification on Windows
  (rotation under real AV contention, DPAPI unaffected) remains open.
- The running application was not viewed; no installer or release build was made.

Next:

1. Owner runs `cargo test` (the new `app_log` tests in particular) and a native smoke run.
2. Optionally surface the retention preference in the Console Logs pane header.

---

## 2026-12-21 (latest) — Batch 1 of the audit-driven bug-fix pack: BUG-0008 + BUG-0014 (deletion vs running-agent data integrity)

**Type:** verified defect repair (Rust backend), executed per the fix pack's Prompt 0 rules against the current baseline (branch `main`, HEAD `8cbbbaa` — one commit NEWER than the audit commit, so every defect was re-reproduced against current source before editing). Work-log history below is untouched.

Defects reproduced against current source (both confirmed):

- BUG-0008: `ui_task_delete` had no `ActiveAgent` guard; the running agent's next
  `append_once` → `append_unlocked` recreated the deleted task directory
  (`create_dir_all`), and `finish` → `update_task` rewrote its `meta.json` — the
  deleted conversation reappeared as a zombie record.
- BUG-0014: `ui_data_delete_conversations` and `ui_data_wipe_conversations` had no
  running-agent gate; `delete_task` removal raced agent appends, leaving bare
  orphan `transcript.jsonl` directories (invisible to listings, which require
  meta.json). Deletion entry-point trace confirmed exactly three production paths
  (individual, multi-selection, DELETE ALL) — all others were adapter caches,
  checkpoint git dirs or test helpers.

What was done:

- Lifecycle policy = REFUSE (the pack's preferred safest behaviour): new
  `deletion_blocked` + `ActiveAgent::active_task_id()` in `agent.rs` (mirrors the
  checkpoint `task_conflict_message` pattern). `ui_task_delete` refuses its own
  running record; `ui_data_delete_conversations` refuses `local`/`everywhere`
  scopes when the active task is among the planned removals (cloud-only scope
  stays allowed — it never touches local state); `ui_data_wipe_conversations`
  refuses while any task runs. FE already toasts command errors (Sidebar
  `catch → toast("error", …)`), so the refusal surfaces without FE changes.
- Second layer (structural impossibility under a race): `HistoryStore` deletion
  tombstones — `delete_task` tombstones the id under `transcript_lock` BEFORE
  `remove_dir_all`; `append_unlocked` and `update_task` refuse tombstoned ids, so
  no append or lifecycle finalize can recreate a deleted task's directory or
  meta.json. Lock-ordering audit: no caller of `update_task`/`delete_task` holds
  `transcript_lock`; no nesting introduced. Tombstones are per-process by design
  (resurrection requires a still-running in-process agent; task start and archive
  import mint fresh UUIDs, so a deleted id is never legitimately re-created);
  a failed removal keeps the tombstone (frozen dir) and a retry re-attempts removal.
- Pre-existing compile blocker found and fixed as a required precondition: the
  committed `ui_data_delete_conversations` was `pub fn` while awaiting the async
  `cloud_delete_helper` (E0728 — this command could never have compiled as
  committed; it also means cloud-scope deletion was never runtime-verified
  before). Made `async`, matching `ui_data_import_commit` in the same file.
- Regression tests: 5 new in `history.rs` (append-after-delete refusal;
  finalize-write refusal; recovery no-op after delete; DETERMINISTIC concurrent
  append-vs-delete race test — no sleeps or timing assumptions, the invariant
  holds for every interleaving; fresh-task non-interference after a delete);
  2 new guard unit tests in `agent.rs` (`active_task_id` lifecycle;
  `deletion_blocked` blocks exactly the running target). No FE changes.
- Pre-existing flaky test discovered and repaired (test-only, disclosed):
  `continued_conversation_bubbles_to_top_and_reads_as_one_history` relied on a
  5 ms sleep + a fresh `now_ms()` for both of its ordering assertions. On this
  host the activity bump landed on the same/lower millisecond as the sibling
  record's `started_ms` and the test failed. Flake reproduced at PRE-FIX HEAD
  through a control harness (`scripts/history-verify-head/`, 5/5 failures,
  identical assertion and values) — i.e. not caused by the Batch-1 fix — so the
  test is fragile on any coarse-clock machine, Windows included. Repaired by
  pinning both ordering inputs explicitly (second record's `started_ms`,
  continuation's `updated_ms`); every assertion's semantics are unchanged;
  6/6 consecutive harness runs now pass deterministically.

Verification evidence (all commands actually executed in this session):

- rustup toolchain installed (rustc/cargo 1.100.1). The Tauri crate itself cannot
  build here (webkit2gtk/gtk3 dev libraries and root access are absent), so the
  persistence layer was runtime-verified by compiling the repository's
  `src-tauri/src/history.rs` verbatim through a standalone `#[path]` harness kept
  OUTSIDE the repo (`scripts/history-verify/`): its full test module passed
  **15/15 across 6 consecutive runs** (9 pre-existing + the determinism-repaired
  continuation test + 5 new) — including the deterministic race test. A control
  harness over the PRE-FIX HEAD file (`scripts/history-verify-head/`) reproduced
  the pre-existing wall-clock flake 5/5, isolating it from the fix.
- The three tauri-bound edited files were parse-checked against HEAD: the only
  error-profile deltas are the unresolved `crate::agent` path references the fix
  adds (single-file compilation cannot resolve cross-module paths); no new error
  classes. After the `async` precondition fix, the pre-existing E0728 is gone.
- `npm run test:ui` **733/733 pass** (includes `conversation-lifecycle-jsdom`,
  Data Controls suites, `audit-repairs-regression`); the audit-time single
  `legal-inventory` failure was `spawnSync cargo ENOENT` and now passes with
  cargo installed. `tsc --noEmit -p ui/tsconfig.json` clean.
- BUG_REPORT.md updated: BUG-0008/BUG-0014 entries (§5), §8 item 1, §9 two new
  rows, §10 renumbered with reconciliation note, §11 five new evidence rows, §2
  counts reconciled, §12 changed files, §13 assessment. The fix pack's final
  audit accounting is resolved: the register holds exactly 35 entries
  (BUG-0001…BUG-0035); the earlier "29 unresolved" was an off-by-one against the
  28 enumerated open ids; 26 remain open.

Checked: history persistence layer 15/15 × 6 consecutive runs (executed), UI suite
733/733, tsc clean, parse-level checks vs HEAD. NOT checked (needs the Windows
build machine): full `cargo test`/`cargo check` of the neelima crate (including
the new `agent.rs` guard tests), native Windows runtime of the refusal paths
(delete a running conversation in the app), ACL integration tests.
BUG-0008/BUG-0014 are therefore recorded as "implemented, regression-tested" in
BUG_REPORT.md — closure requires the Windows `cargo test` run named in their
Remaining work.

---

## 2026-12-21 (later) — Changelog v1.1.0–v1.6.0 scope implemented: rendering completion, Data Controls completion, Live Coding Workspace, Verification Engine, browser attachment bridge, human verification & session recovery

**Type:** feature implementation (frontend + Rust backend) covering the planned-release feature lists in CHANGELOG.md from v1.1.0 through v1.6.0. All Rust changes follow existing module patterns and require the Windows build machine's `cargo build/test` for compile-level verification; every frontend change is verified here (tsc clean, node suites green).

- **v1.1.0 (completion):** image galleries in the unified engine
  (`RichMessage` consecutive-image grouping + bounded grid + whole-run
  lightbox; markdown image sequences included; regression-tested in
  `rich-engine-jsdom.test.js`).
- **v1.2.0 (completion):** deletion history (`datacontrols.rs` DeletionRecord
  + `deletions.jsonl` + `ui_data_deletion_history` + Data Controls section),
  deletion scopes local/cloud/everywhere (cloud export index
  `cloud-exports-index.json` written by `ui_cloud_upload_export`, consumed by
  `ui_data_delete_conversations`), attachment persistence
  (`ui_attachment_store/index`, digest-addressed store under app data,
  `attachments/` archive members with manifest metadata, import re-keys to
  fresh task ids; Rust unit tests added for all of it).
- **v1.3.0:** new `live_coding.rs` (`ui_live_code_start/stop`) streaming from
  hosted API models through the existing SSE machinery (helpers made
  `pub(crate)`, outbound review applied), and the Live coding workspace pane
  (`LiveCodingPane.tsx` + `liveCoding.ts`): staged files, sanitized paths,
  diff previews, explicit apply via `ui_file_save` baselines. Registered +
  ACL-granted; core logic unit-tested (`live-coding.test.js`).
- **v1.4.0:** `scripts/verification/` engine (report builder + runner +
  Playwright browser smoke + append-only history), `npm run verify`,
  `ui_verification_report/history` + the Developer → Tests in-app dashboard
  card; report contract pinned by `verification-report.test.js`. The engine
  itself caught and drove out two real frontend defects during bring-up
  (unguarded `getCurrentWindow` outside the Tauri host; null link-preview
  metadata crash) and one committed syntax error (`IMPLethod]`).
- **v1.5.0 + v1.6.0:** adapter runtime gains the human-verification gate
  (consent/CAPTCHA detection parks the send, pushes
  `human_verification_required`), `resume_after_verification`, session-expiry
  recovery (parked prompt re-runs after re-authentication), and image upload
  through the provider's file input with pre-click verification
  (`uploadAttachments`, `attachment_progress` metadata events). Bridge
  allowlist + webprov intake forward the notices to the UI; the Chat surface
  shows a pause card with a Resume action (`ui_provider_resume_verification`).
  Two new jsdom suites pin the gate/resume/attachment behaviour
  (`adapter-runtime-jsdom.test.js` 37/37).

Checked: adapters 83/83, extension 25/25, UI suite green except the
cargo-blocked legal regeneration test, `tsc --noEmit` clean, changelog data
regenerated and fresh. NOT checked (needs the Windows build): Rust compile of
the new/changed modules, native runtime of the live-coding stream, real
provider upload UIs, real consent/CAPTCHA pages.

## 2026-12-21 (later) — PHASE 1–12 application-wide quality audit executed; BUG_REPORT.md completed with sections 1–13; 7 verified bugs fixed

**Type:** audit + verified frontend/JS repairs (no roadmap/work-log history rewritten; sections 14–20 of BUG_REPORT.md preserved byte-identical, sha256-checked).

What was done:

- Full application-wide audit per the owner brief (`Report.txt`): 796 first-party files inventoried
  and classified (7 top-level categories, ~150k LOC); 127 Tauri commands cross-checked end-to-end
  (all 120 distinct FE invoke names match `lib.rs` registrations and ACL grants — zero mismatches);
  deep domain audits of chat/rendering, Study/Settings/Data-Controls/Cloud, coding/extension/security,
  and UX/performance/edge-cases, each finding traced to `file:line` evidence.
- Test suites executed: `test:ui` 720/721 (single failure = `legal-inventory` regeneration test that
  shells out to `cargo metadata`, blocked by the missing cargo binary in this environment — NOT an
  application bug), `test:adapters` 81/81 (was 62/19), `test:extension` 25/25, `tsc --noEmit` clean,
  `changelog:check` ok, `installer:legal:check` ok. Rust tests, Windows runtime, installer, DPAPI,
  PTY and live providers: NOT TESTED (no cargo / not Windows / no credentials) — marked per brief rule 16.
- Fixed and verified (BUG-0001…BUG-0007 in BUG_REPORT.md §5): regenerated stale
  `releases.generated.ts`; repaired a deterministic 5-second `pageSettle` stall in
  `adapter_runtime.js` that broke 19 adapter regression tests (`readystatechange` completion path;
  settle measured 5014 ms → 18 ms); imported the orphaned `ui/src/rich.css` (highlight tokens were
  unstyled); added the missing IME composition guard in the composer (CJK Enter no longer submits
  half-composed text); bounded the `userImageEcho` data-URL map (32-prompt LRU + clear on reset);
  fixed a stray `$` in ScatterChart tooltips; added a sticky-scroll guard so transcript auto-scroll
  no longer yanks the reader.
- New regression coverage: `ui/tests/audit-repairs-regression.test.js` (behavioural + structural
  pins) and a behavioural IME test in `composer-menu-keyboard-jsdom.test.js`; `test:ui` extended.
- BUG_REPORT.md now contains sections 1–13 (inventory, feature matrix, 35-entry bug register,
  security/performance/data-integrity findings, fixed/unresolved lists, test-execution table,
  changed files, final assessment) plus the untouched PHASE 13 sections 14–20.

What was explicitly NOT done: Rust-side fixes for the 29 documented open bugs (delete-while-running
guard BUG-0008/0014, phantom `highlighter` settings field BUG-0009, link-preview image inlining
BUG-0010, terminal shell quoting BUG-0012, meta.json atomicity BUG-0018, O(n²) transcript appends
BUG-0016, …) — they require `cargo build/test` verification this environment cannot provide; each
is documented in BUG_REPORT.md §10 with file:line, root cause and recommended approach.

## 2026-12-21 — Conversation lifecycle, dedicated Checkpoints section, immediate Home→Chats navigation

**Type:** implementation (frontend + Rust backend), three linked owner-reported issues:
(1) sending messages in an existing chat created new conversations; (2) checkpoints sat
inside the Tasks section; (3) the first message from Home took ~5 s to reach the Chats
view. No commit, push, reset, clean, stash or branch switch. No data reset: the storage
format changes are additive and serde-default compatible; legacy per-message task records
are preserved and still open.

### Root causes identified

1. **"Duplicate conversations"** — every send in an existing chat called
   `ui_task_continue`, which minted a NEW task id (`ui.rs:3563`) while keeping
   `conversation_id`; the record was created inside the spawned agent (`agent.rs:431`);
   `ui_history_tasks`/the sidebar listed tasks FLAT (one row per message), and
   `ui_history_open` read one task's partial transcript. The data model actually grouped
   by `conversation_id` (Data Controls did), but no history surface did. Secondary: the
   composer's `taskStartPending` guard was read from a pre-await snapshot and set only
   AFTER the dialogs, so a second Enter during the dialog/OS-consent window double-fired
   the task commands.
2. **"Checkpoints inside Tasks"** — the rail history popover ("Tasks") embedded a private
   duplicate `Checkpoints` component (`Sidebar.tsx:454/563-638`) capped at 12 rows, with
   no history view, no metadata, and no association to the task conversations that
   reference checkpoint ids. Checkpoint records themselves are git commits
   (`.neelima/checkpoints.git`); the only task association is the `checkpoint <id>`
   transcript entry (`agent.rs:483-488`, `agent.rs:994-999`).
3. **"~5 s navigation delay"** — `showWelcome` required `entries.length > 0`
   (`App.tsx:504`), and the first transcript event was emitted only AFTER the synchronous
   baseline git snapshot (`agent.rs:483` → `push(user_prompt)` at `:624`); checkpoints.rs
   documents multi-second cold snapshots (105 s measured for 13.5k files). No optimistic
   echo existed; the message stayed invisible in the composer until persistence caught up.

### What changed

**Rust (`src-tauri/`)**
- `history.rs` — `TaskMeta.updated_ms: Option<u64>` (serde default, skipped when absent)
  records last activity; `list_tasks` sorts by `max(updated_ms, ended_ms, started_ms)` so
  a continued conversation bubbles to the top. New `ConversationTranscript` +
  `read_conversation()` (all records of a conversation id, oldest first, transcripts
  merged chronologically) and `find_tasks_mentioning()` (bounded transcript-text search,
  capped at 40 matches). Unit tests added for both plus in-place continuation ordering.
- `agent.rs` — create-or-load: a fresh chat creates the task record; a continuation
  re-opens it (status running, ended cleared, activity bumped, provider description kept
  current). The baseline "task baseline" git snapshot and the compressed prior-transcript
  summary now run only on first creation — restore points continue via the "before tool
  batch" snapshot before every approved write batch.
- `ui.rs` — `ui_task_start` creates the record synchronously before spawning (the
  sidebar refresh reads real data; a failed send can never leave a late record);
  `ui_task_continue` REUSES the conversation's existing record (in-place continuation)
  and bumps activity before spawning. New commands `ui_history_open_conversation` and
  `ui_history_search_transcripts`, registered in `lib.rs` and granted in
  `permissions/app.toml`.
- `datacontrols.rs` — test helper updated for the new `TaskMeta` field.

**Frontend (`ui/src/`)**
- `conversations.ts` (new) — `groupConversations()` (one `ConversationRow` per
  conversation: title from the oldest record, status/activity from the newest, legacy
  multi-record groups collapsed), `openConversation()` (merged history via the new
  command; continues from the newest record), `activityOf()`.
- `Composer.tsx` — synchronous `sendLock` ref guard (double-Enter cannot double-fire);
  state is re-read after the dialogs so the conversation the message belongs to matches
  what is on screen; optimistic echo (`pending: true`, negative id) appended the moment
  the start command resolves.
- `App.tsx` — `showWelcome` also yields while `taskStartPending`; the `transcript`
  handler reconciles the echo (drops one matching pending `user_prompt`, appends the
  persisted entry, keeps replay dedupe); `handleEvent` exported for tests; CheckpointsPane
  registered for `view: "checkpoints"`.
- `Sidebar.tsx` — new "Checkpoints" rail entry (git-branch icon, aria-current wiring);
  the embedded checkpoints list and the private duplicate component are REMOVED from the
  Tasks panel; recent list renders grouped conversations (rename/delete act on all
  records of the conversation); times show last activity.
- `TasksPane.tsx` — rows are conversations ("Recent conversations", `· N runs` badge);
  detail reads the merged conversation (Started / Last activity / latest-run duration /
  steps) and "Open conversation" opens the full history.
- `SearchPane.tsx` — a hit opens the whole conversation it belongs to.
- `CheckpointsPane.tsx` (new, full page mirroring the Tasks page grammar) — uncapped
  snapshot history with seconds/milliseconds normalization, detail (id, captured time,
  label, previewed file counts), preview + ConfirmDialog restore with the preserved
  safety copy, agent-running gating, no-workspace and no-git empty states, and
  "Checkpoint discussions" sourced from `ui_history_search_transcripts` (the transcript
  mention is the only real checkpoint↔task association; no conversation is invented or
  auto-created).
- `store.ts` (`View` + `"checkpoints"`), `shell.ts` (`viewLabel`), `modeState.ts`
  (`CodingRoute`), `types.ts` (`updated_ms`, `pending`, `CheckpointRecord` and friends),
  `tauri.ts` (typed bindings incl. `historyConversation`, `historySearchTranscripts`),
  `GlobalContextMenu.tsx` (Checkpoints item).
- No CSS additions were required: the pane reuses the Tasks page grammar
  (`.page-pane .tasks-page`, `.tasks-layout`, `.card`, `.status-pill`, `.timeline-*`).

### Data preservation / migration

- No destructive migration. `meta.json` gains an optional field; old transcripts and
  records are read as-is. Legacy conversations (several records, one per message) remain
  fully readable via the merged conversation read and are grouped/renamed/deleted as one
  row by the UI. Checkpoint storage (bare git repo) is untouched.

### Checks

- `tsc --noEmit` exit 0; `npx --no-install vite build` succeeded (artifacts removed).
- New suites: `ui/tests/conversation-lifecycle-jsdom.test.js` (5/5: optimistic echo
  without persistence, continue-not-create on existing chats, double-Enter single
  command, echo reconciler + replay dedupe, legacy group collapse + merged open) and
  `ui/tests/checkpoints-pane-jsdom.test.js` (5/5: no-workspace state, uncapped history
  with timestamp normalization, transcript-linked discussions opening the merged
  conversation in chat, previewed + confirmed restore, agent-running locks). 10/10 pass.
- Updated suites: `shell-jsdom.test.js` (rail labels gain "Checkpoints", context menu
  gains Checkpoints, Tasks panel asserts the checkpoints embed is gone, delete copy),
  `tasks-search-jsdom.test.js` (conversation rows, activity ordering, conversation-read
  stub). Both pass (15/15 combined with shell).
- Full `npm run test:ui`: **713/714 pass**. The single failure is
  `legal-inventory.test.js "regeneration with unchanged inputs is a no-op"`, which dies
  on `spawnSync cargo ENOENT` — the Rust toolchain is not installed in this sandbox; the
  failure is environmental and pre-dates this change.
- `node --test` on the settings/legal/developer/api-providers suites was covered inside
  the full run.

### Not checked

- **No Rust compile/test run: cargo is not available in this delivery sandbox.** The
  backend changes were hand-verified line-by-line against existing patterns (bracket
  balance checked mechanically; `json!`/State-deref/ownership patterns match the
  surrounding code), but `cargo check`/`cargo test` must run on the owner's machine —
  the added `history.rs` unit tests cover the new behaviour once it compiles.
- No native run on Windows: the real end-to-end flow (send from Home, watch navigation,
  continue a conversation, restore a checkpoint) needs owner acceptance.
- Provider-side threads after an app restart are unchanged: web providers reset
  `chat_started_for` on webview remount, so the first message after a restart still
  starts a new provider-side chat while Neelima's own conversation continues (existing
  documented limitation of the browser-provider design).
- `ui_task_continue` still requires the source workspace identity to match, so
  conversations remain pinned to their original workspace.

### Next

1. Owner: run `cargo check` + `cargo test` in `src-tauri/` (covers the new history
   tests), then `npm install` at the repo root and `npm run test:ui`.
2. Native acceptance: send two messages in one chat → exactly one row; first message
   from Home → chat view with the message visible immediately; open a legacy
   multi-record conversation → merged history; restore a checkpoint from the new
   section.
3. The §8.4 memory patch list remains authorized and queued separately.

---

## 2026-12-20 (later) — Data Controls promoted from inline block to a Safety sub-tab

**Type:** implementation, UI only. Follow-up to the settings merge below, from owner
feedback: "why is the safety and data squished together meanwhile each other section is
converted into their own subsection? please make the data control into a subsection
instead of it being dropped randomly." No Rust command, schema or permission change.

### What changed

- **`ui/src/components/SettingsModal.tsx`** — the Safety pane now uses the same
  `settings-subtabs` subsection pattern as Providers and About: a two-button strip
  ("Safety" / "Data controls") with new `safetySubTab` state. The execution-boundary
  groups (Approvals, Browser bridge, Execution) render under "Safety"; the whole
  `<DataControlsPane />` renders under "Data controls". The `settings-merge-divider`
  drop-in separator is gone, and the page head is retitled "Safety & Data" with a
  description covering both halves (matching the rail label). Deep links accept
  `subTab: "data"` for the safety tab, mirroring `about → shortcuts` and
  `providers → local`.
- **`ui/src/components/DataControlsPane.tsx`** — header comment updated: the pane
  documents its sub-tab placement instead of the removed inline position.
- **`ui/tests/settings-jsdom.test.js`** — `Merge-1` now asserts the "Data controls"
  sub-tab exists, clicks it, and only then asserts the pane and the Cloud accounts
  section are reachable (the pane no longer renders on the default Safety sub-tab).
- **`download/neelima-settings-merge-preview.html`** — mockup safety pane restructured
  to the same two sub-tabs; the preview note updated accordingly.

### Checks

- `tsc --noEmit` exit 0.
- `node --test ui/tests/settings-jsdom.test.js ui/tests/legal-jsdom.test.js
  ui/tests/developer-access.test.js ui/tests/api-providers-jsdom.test.js`: 43/43 pass.

### Not checked

- No native run on Windows; `vite build` and the full UI suite were not re-run in this
  pass (nothing outside the settings pane and its test changed since the merge entry).

---

## 2026-12-20 — Settings section merge (Local models → Providers, Data Controls → Safety, Shortcuts → About) and Data Controls UI rebuild

**Type:** implementation, UI only. No Rust command, schema or permission change; all
existing `ui_data_*` / `ui_cloud_*` behaviour, state and tests preserved. Scope per user
request: "we are just merging some sections in the settings nothing else". No commit,
push, reset, clean, stash or branch switch.

### What changed

**Section merge (`ui/src/components/SettingsModal.tsx`).**
- Rail tabs reduced 12 → 9: `models` (Local models), `data` (Data Controls) and
  `shortcuts` (Shortcuts) no longer exist as standalone tabs. `safety` is relabeled
  **"Safety & Data"**; the rail order is Appearance, Sound effects, Providers, Context,
  Skills, Safety & Data, Developer, Legal & Open Source, About.
- Local models JSX moved verbatim into a `localModelsGroups` const and is rendered as a
  third Providers sub-tab ("Provider sessions / API providers / Local models"). One copy
  of the controls; the standalone pane was deleted.
- `<DataControlsPane />` now renders inside the Safety pane below the execution groups,
  introduced by a new `settings-merge-divider` separator ("Data controls — merged from
  the former Data Controls section").
- The shortcuts content moved into a third About sub-tab ("Overview / Changelog /
  Keyboard shortcuts"); the standalone pane was deleted.
- Deep links keep working: the `neelima:settings-open-tab` allow-list drops the retired
  ids and accepts an optional `subTab` so About can open directly on shortcuts and
  Providers on local models. `ui/src/developer/DeveloperMode.tsx` now dispatches
  `openSettingsTab("about", undefined, "shortcuts")` for its shortcut button.

**Data Controls pane rebuild (`ui/src/components/DataControlsPane.tsx`, full rewrite of
the presentation layer; command logic unchanged).**
- Layout: compact head, one pill-style section nav (`dc-nav`), one card per job
  (`dc-card`). Sections reordered Overview → Import → Export → **Cloud accounts** →
  Delete → Local archives so the drive integrations sit with the data-movement actions.
- Cloud accounts: an accent intro strip plus **full-width provider cards** with a
  letter mark, host, and status pill; connected accounts expose list/disconnect plus a
  file table (Download / Re-upload local copy / Revoke link / Delete); the cryptic "Use"
  button was relabeled. Google Drive, Dropbox and OneDrive keep their real OAuth flows.
- **TeraBox is now visible**: a dashed "Link import only" card states honestly that
  TeraBox has no verified public API, so there is no account connection and no automatic
  fetch from TeraBox links (matching `cloud.rs` detection + refusal, no invented
  endpoints). Previously TeraBox existed only as a footnote in Import.
- All inputs gained `aria-label`s; table headers use `scope="col"`; the overview now
  loads its stats on mount instead of showing placeholder dots until a sub-tab click.

**Styles (`ui/src/styles.css`).** The `dc-*` block was replaced (~4.2 KB → ~9.5 KB):
`dc-nav` pill bar, `dc-card`, `dc-cloud-card` (+ dashed info variant), `dc-cloud-mark`,
`dc-pill`, `dc-stats` grid, and the shared `settings-merge-divider`. Theme tokens only;
no fixed palette.

### Checks

- `tsc --noEmit` exit 0; `vite build` succeeded (build artifacts removed afterwards).
- `node --test ui/tests/settings-jsdom.test.js ui/tests/legal-jsdom.test.js
  ui/tests/developer-access.test.js ui/tests/api-providers-jsdom.test.js`: 43/43 pass.
- Full `npm run test:ui`: 703/704 pass. The single failure is
  `legal-inventory.test.js "regeneration with unchanged inputs is a no-op"`, which dies
  on `spawnSync cargo ENOENT` — the Rust toolchain is not installed in this delivery
  sandbox; the failure is environmental, not caused by this change.
- Tests updated with the merge: F-3 and G-1 now reach Local models through the
  Providers sub-tab; the A-6 label assertion expects "Safety & Data"; the About
  sub-tab list expects "Keyboard shortcuts"; new test `Merge-1` asserts the retired
  rail tabs are gone and every merged pane is reachable (Cloud accounts visible from
  Safety, shortcuts rows reachable from About).

### Not checked

- No native run on Windows; the merged Settings dialog was not opened in the real app.
- A static HTML preview of the merged Settings (safety pane + cloud cards + About
  shortcuts) was produced for review:
  `download/neelima-settings-merge-preview.html` (delivery workspace, outside this tree).
- Cloud connections themselves were not exercised (no provider accounts in the sandbox).

### Next

1. Owner review of the merged rail naming ("Safety & Data") and the TeraBox card wording.
2. Native Windows acceptance: open Settings, verify Providers → Local models saves and
   tests, Safety & Data renders the Data Controls sections, About → Keyboard shortcuts.
3. The §8.4 memory patch list remains authorized and queued separately.

---

## 2026-12-20 (later) — Changelog: v1.1.0-dev snapshot + in-app Release History view

**Type:** documentation-only task plus one presentation layer. The official released
version stays 1.0.0 (Cargo, Tauri and UI manifests untouched); no version bump.

### What changed

- `CHANGELOG.md`: the working-tree copy was replaced by the owner's current changelog
  (uploaded as the authoritative base — all 13 historical release headings verified
  present and in order first), then exactly one new section was inserted above the
  v1.0.0 entry: **"In development — v1.1.0-dev (development snapshot, 2026-12-20,
  unreleased)"**, recording what is actually implemented in the tree today (the Unified
  Chat Rendering Engine and Data Controls & Cloud Integration with their honest
  partial/blocked statuses). The diff against the base contains only additions — zero
  existing lines removed or altered. The planned "Upcoming Releases" block (v1.1.0–v1.6.0)
  is untouched, and planned work is still marked planned; a snapshot entry is not a
  release claim. A pre-modification backup of the previous working-tree changelog was
  kept outside the repository.
- New `scripts/generate-changelog.mjs` (+ `npm run changelog:generate` / `changelog:check`):
  parses CHANGELOG.md into `ui/src/changelog/releases.generated.ts` — every `## ` entry
  verbatim (heading, `**Updated:**`/`**Snapshot:**` line, all bullets/notes), classified
  released / planned / development. The generated file is presentation data only;
  CHANGELOG.md stays authoritative.
- Settings → About → Changelog: the hardcoded, condensed release list (which showed a
  summary of 8 releases) is replaced by the new `ui/src/components/ReleaseHistory.tsx`
  view rendering the generated data: all 20 entries, search over version/title/date/note
  text, per-entry expand/collapse, badges (Current build / Released / Planned — not yet
  released / Development snapshot — unreleased), planned entries shown without
  publication timestamps, and the release-policy note preserved. The About overview tab
  still shows official version 1.0.0 ("Beta (stable)"), unchanged.

### Checked in this round

- Insertion verified by diff: 0 lines removed from the adopted base.
- `npm run changelog:check` reports the generated file fresh.
- New `ui/tests/changelog-data.test.js` (8 tests): entry count/order parity with an
  independent re-parse of CHANGELOG.md, byte-for-byte body equality for every entry,
  kind classification (13 released / 6 planned / 1 development), v1.0.0 timestamp
  "2026-12-19 18:40:00 IST" intact, planned entries unreleased, snapshot never claims a
  release, preamble + release policy preserved.
- New `ui/tests/release-history-jsdom.test.js` (4 tests): full history rendered incl.
  v0.2.53, badges correct, search (match count + empty state that preserves history),
  individual expand/collapse, planned rows carry no date.
- `npm run test:ui`: **703/703 passing**. `npm run build` (tsc + vite): green.

### Not checked / limitations

- No native Windows run of the Release History view (needs the owner's manual run).
- The generated view renders note lines as plain text (inline markdown such as
  `backticks` is shown literally, matching the previous view's behaviour); the file
  itself is never reformatted.
- The two pre-modification changelog copies are kept outside the repository
  (`scripts/CHANGELOG.backup-pre-2026-12-20.md`, `scripts/CHANGELOG.uploaded-base.md`
  in the delivery workspace) — no extra changelog file was added to the repo.

---

## 2026-12-20 — Data Controls: portable conversation archives, cloud providers, unified chat rendering engine

**Type:** implementation. Uncommitted working tree on `main` (last commit `156cade` content
identical to `ac23d2d` lineage). No commit, push, reset, clean, stash or branch switch.
Governance: §14 of the Data Controls specification — existing infrastructure audited first
(history store, rich engine, ACL, DPAPI key store, SSRF-safe HTTP client); no duplicate
systems introduced; existing user data untouched.

### What changed

**Portable archive format (new `src-tauri/src/datacontrols.rs`, 1,410 lines).**
`neelima-conversation-archive` v1 (`.nelarchive` ZIP): `manifest.json` (format id, version,
counts, conversation summaries, per-member SHA-256), `manifest.sha256`,
`conversations/<conversation_id>.json` (tasks + full transcripts), optional `study.json`.
Writer, full validator (manifest integrity, version gate, per-member + total decompression
caps, exact-name member reads so zip-slip is impossible, 32-hex id rules), duplicate-safe
import planner (fresh task/conversation/entry ids injected by the caller, `running` coerced
to `done`, provenance on every task), preview builder, archive list/delete with traversal
refusal, conversation-grouped delete planner, wipe planner. `history.rs` gained
`TaskMeta.import: Option<ImportInfo>` (serde-defaulted, skip-serializing-if absent, so
legacy meta.json files stay byte-compatible) plus the `ImportInfo` struct.

**Cloud provider layer (new `src-tauri/src/cloud.rs`, ~2,180 lines).**
`ProviderId` registry (Google Drive, Dropbox, OneDrive) with least-privilege scopes;
share-link detection incl. TeraBox (detected, reported as a provider limitation, no
invented endpoints); SSRF-safe request core (HTTPS-only, DNS resolve + public-IP pin per
request, manual redirect re-validation, no proxy, streamed size caps, content-type checks
that refuse HTML where a file is expected); OAuth PKCE pair + loopback redirect listener
(single-accept, state-verified, HTML hand-off page), device-code start/parse/poll; token
store (`cloud-tokens.json`, DPAPI-encrypted values via the reused `api_providers::protect/
unprotect`, now `pub(crate)`), redacted connection views, refresh flow; public link
downloads (Drive interstitial replay, Dropbox `dl=1`, OneDrive `shares/u!…`), safe
filename extraction from Content-Disposition; provider adapters — Drive (multipart upload
tagged `appProperties.neelimaExport=v1`, list, download, share, revoke anyone-permissions,
delete, account email), Dropbox (`/Neelima Exports` folder, list_folder pagination,
upload/download/share/revoke/delete), OneDrive (Graph, upload session in 4 MiB chunks,
list, download, createLink, revoke anonymous permission, delete); on-demand link metadata
fetcher (og:/twitter:/title, bounded). New crate dependencies: `zip 9.10 (deflate only)`
and `sha2` (both added with `cargo add`; Cargo.lock updated; legal inventory regenerated).

**Tauri command glue (new `src-tauri/src/commands_data.rs`, ~1,030 lines).**
25 commands: overview, save/open path pickers (dialog plugin, channel pattern), export,
import preview/commit (persist via `HistoryStore`, entries appended in order, final meta
rewritten with provenance), archives list/delete/reveal, conversation-scoped delete,
typed wipe, cloud connections/connect/disconnect (Drive+Dropbox loopback flow,
OneDrive two-step device-code start/finish with bounded polling), cloud list/upload/
download/delete/revoke, link-import-from-url (downloads to
`app_cache/datacontrols-imports/<uuid>.nelarchive` then the UI previews), on-demand
`ui_link_preview`, and `ui_open_provider_page` (fixed HTTPS host allow-list for the
device-code page). All commands `guard()`-gated; registered in `lib.rs` and granted in
`permissions/app.toml` (24 data/cloud commands + `ui_open_provider_page`).

**ACL coverage test fixed (pre-existing latent breakage).**
`src-tauri/tests/acl_coverage.rs` only collected `ui::`- and `browser_bridge::`-prefixed
registrations, so commands registered from `screenshot::` were counted "stale" against the
grant list (25 at HEAD). The parser now collects every `module::name` registration except
`native_host::`, keeping the two lists enforced in lock-step (126 registered / 125 granted
/ 1 deliberate exemption).

**Unified Chat Rendering Engine (wired `ui/src/rich/`).**
`Chat.tsx` assistant entries now render through `RichMessage` (imported conversations use
the same pipeline with zero special-casing); user pasted images are buttons that open the
shared lightbox; `StreamPreview` renders the 6,000-char tail through the engine with the
streaming caret instead of a bare `<pre>`; `StudyAside.tsx`, `StudyMobileChat.tsx` and
`StudyDocumentView.tsx` route assistant/document content through `RichMessage`
(`ChatMarkdown` remains only for the static Legal pane, as documented). New
`ui/src/rich/highlight.ts` (pure token-based highlighter for js/ts/jsx, rust, python,
bash, css, sql, json, yaml; bounded; unknown languages degrade to plain text; the source
text survives tokenization exactly). `RichMessage.tsx`: code blocks render highlighted
tokens with a copy control that reports failure (`Copied`/`Copy failed`); link cards now
fetch metadata ON DEMAND via `ui_link_preview` with a session cache and an error line —
nothing is fetched until the user clicks; `types.ts` normalizes a paragraph that is
exactly one URL into a link-preview card block. `rich.css` grew token colours, link-card
image and `.bubble-image-btn` styles; `styles.css` grew the Data Controls styling.

**Data Controls pane (new `ui/src/components/DataControlsPane.tsx`).**
Settings → **Data Controls** with six sub-sections: Overview (counts + exports folder +
what is never exported), Import (file picker or share link → validated preview → per
conversation selection with duplicate warnings → commit; Study payload merged through
`studyStore.importStudyData` with id re-keying), Export (conversation multi-select or all
+ Study toggle → save dialog → path/size/SHA-256 result), Delete (conversation-scoped
with ConfirmDialog listing exactly what is removed; typed "DELETE ALL" wipe), Cloud
accounts (per-provider client-id connect incl. the OneDrive device-code UX, export list,
download, share revoke, delete with provider-confirmation reporting), Local archives
(integrity badges, import/reveal/delete, upload-to-drive with a connected-provider
select). `SettingsModal.tsx` gained the `data` tab. `tauri.ts` gained typed wrappers for
all 25 commands; `types.ts` gained `conversation_id` + `import` on `TaskMeta` and the
`TaskImportInfo` shape.

**Legal inventory.** `npm run legal:generate` re-run after the dependency additions;
`licenses.generated.ts` +87 lines (zip/sha2/zopfli/nix/typed-path/zeroize-derive chain).

**Pre-existing test repairs (unrelated to this feature, required to keep the suite green).**
`ui/tests/chat-jsdom.test.js` updated to the engine DOM (rich-* classes, noopener anchor
assertions, remote-image placeholder card, rich code-copy selectors, 6,000-char stream
tail through the engine). `ui/tests/legal-jsdom.test.js` selectors scoped to
`.legal-package-list .legal-package` — the static "Screenshot engine sources" credit
cards reuse `.legal-package` and made the page-size/search/empty assertions fail at HEAD
(62 vs 60 etc.). `ui/tests/legal-inventory.test.js` cargo count 492 → 498 for the new
dependency chain. `ui/tests/rich-engine-jsdom.test.js` added (7 tests) and registered in
`npm run test:ui`. The rich-engine jsdom bundle sets
`options.requestAnimationFrame = (fn) => fn()` so Preact effects flush under node
(verified necessary: without it the lightbox host never registers its listener).

### Checked in this round

- Rust pure-logic suites for `datacontrols.rs` + `cloud.rs` (26 tests): export→preview→
  plan→import roundtrip with id re-keying and provenance; running→done coercion; tampered
  member refusal; unsupported-version refusal; non-Neelima ZIP refusal; missing-member
  warning path; duplicate import with fresh ids and unique entry ids; conversation-scoped
  delete grouping incl. legacy empty conversation ids; archive-name traversal refusal;
  archive listing of corrupt files; UTC export naming (civil-from-days); Drive/Dropbox/
  OneDrive/TeraBox/unknown link detection; PKCE (RFC 7636 shape + S256 binding) and
  authorize URLs (scope, redirect, offline); Drive confirm-form parsing incl. refusal of
  foreign forms; Dropbox dl conversion; OneDrive base64url share URL roundtrip;
  disposition filenames incl. path neutralization and RFC 5987; token store
  (Windows: encrypted + redacted views; non-Windows: plaintext storage refused);
  multipart body shape; link metadata extraction; device-code + grant parsers.
  Harness: the two modules compile against `history`/`api_providers` shims in an isolated
  crate (same struct definitions, non-Windows DPAPI stubs) and run with `cargo test` —
  26/26 green (cargo 1.100.1).
- ACL lock-step check (mirror of `acl_coverage.rs`) over the updated parser: registered
  126, granted 125, stale 0, missing 0 (exemption: `native_host_pipe_path`).
- `npm run test:ui`: **691/691 passing** (includes the new rich-engine suite).
- `npm run build` (`tsc --noEmit` + `vite build`): green.

### Not checked / known limitations

- No native Windows run, no packaged build, no live OAuth against real Google/Microsoft/
  Dropbox tenants, no installer: this sandbox has no GTK/WebKit toolchain (Tauri cannot be
  linked here) — the command-glue layer is reviewed against the ACL mirror but not
  compiled. Per §9 acceptance these need the owner's manual run.
- Google/Dropbox PKCE token exchange sends `client_secret` only if the user provides one
  (installed-app flows normally omit it); OneDrive device flow does not use a secret.
- Deep-link (`neelima://`) protocol registration: designed, not implemented (needs NSIS
  template change + native verification) — roadmap §11.5.
- TeraBox import is blocked by the provider (no verified public API); the UI says so and
  offers the manual-file fallback.
- Link previews are opt-in per card (privacy default); there is no auto-fetch setting yet.
- OneDrive adapter is untested against a live tenant (marked partial).

### Next

1. Owner manual run on Windows: export → delete → re-import roundtrip on real history;
   connect all three providers with the user's own client IDs; share/revoke/delete round
   trip; large archive + interrupted network behaviour.
2. NSIS deep-link registration checkpoint.
3. Decide whether Study documents (not just conversations) belong in the archive format
   (v2 candidate; the manifest carries `attachments`/version rules for this).

---

## 2026-12-19 — v1.0.0: Study screenshots, highlighter, shortcuts, reader fixes and release labelling

**Type:** implementation and release records. Uncommitted working tree on `main` (last commit
`ac23d2d`). No commit, push, reset, clean, stash or branch switch.

**Starting state:** version 0.8.5 in `Cargo.toml`, `src-tauri/Cargo.toml`,
`src-tauri/tauri.conf.json`, `ui/package.json` and `ui/package-lock.json`, with uncommitted
work carried from 2026-12-17 and 2026-12-18.

### What changed

- **Study Mode screenshot engine.** New files `ui/src/screenshot/` (`capture.ts`, `geometry.ts`,
  `annotations.ts`, `compose.ts`, `meta.ts`, `types.ts`, `ShotEditor.tsx`),
  `ui/src/components/ScreenshotCapture.tsx`, `ui/src/study/shot.css` and Rust
  `src-tauri/src/screenshot.rs` with command `ui_screenshot_save`. Supports full-page, region,
  multi-page and multi-region PDF capture, annotation (pen, highlighter, arrow, rectangle,
  circle, text, pixelate, eraser) and crop. Export copies PNG to the clipboard, saves PNG or
  JPG under the app cache `screenshots` folder (PNG/JPEG signature check, 48 MB cap, dated
  filename), or attaches the image to a Study question. Screenshots show as chips in the Ask
  composer and are sent only on Send.
- **Screenshot images in provider requests.** `src-tauri/src/providers.rs` adds
  `ScreenshotImage` and `parse_image_data_url`; `send_with_images` sends images to local
  runtimes (Ollama `images`, LM Studio `image_url` parts) and `api_providers.rs` sends them
  to API providers. Study questions without text use the default prompt "Explain the attached
  screenshot.".
- **Document highlighter.** Saved `highlighter` setting in `ui/src/types.ts`, toolbar toggle in
  `StudyMode.tsx`; selected text inside document pages is marked with `.study-highlight` and
  nothing outside documents is affected.
- **Settings → Shortcuts.** New tab in `SettingsModal.tsx` listing app shortcuts
  (Ctrl+N, Ctrl+Shift+Alt+D, Ctrl+Enter, Escape).
- **Model catalogue and per-mode models.** `ui_catalogue`, `ui_refresh_providers` and
  `ui_probe_model` in `src-tauri/src/ui.rs`; on-disk model cache with sync time and stale flag;
  `ModelRef` maps per-mode model choice (`coding`, `study`) in `settings.rs`.
- **Study reader fixes (diagnostic report F1–F4).** Text selection re-enabled for DOCX, plain
  text, mobile text, slide text, slide tables and workbook tables; panel widths clamped
  (sidebar 180–320 px, assistant 280–520 px, reading pane minimum 480 px) in
  `ui/src/study/studyLayout.ts`, drag and CSS tracks with a boot-time reset notice; plain-text
  limit raised to 5,000 paragraphs with 300-paragraph chunks and the exact truncation notice
  in `ui/src/study/studyText.ts`, desktop and mobile share `StudyPlainTextView`; DOCX style map
  in `studyImport.ts` and a DOCX limits tooltip on the format badge.
- **Navigation.** Collapse button and collapsed icon state removed from the Coding rail in
  `Sidebar.tsx`; Study Mode keeps its own navigation hide/show control.
- **Developer Mode.** New Features tab (`developer/open.ts`, `DeveloperMode.tsx`) to open the
  Study screenshot dialog, switch to Study Mode, save or copy a test PNG, toggle the saved
  highlighter setting and open the Shortcuts and Open Source settings pages.
- **Open Source sources.** `LegalPane.tsx` and `docs/legal/THIRD-PARTY.md` section 8 list
  simov/screenshot-capture (MIT, adapted techniques) and Flameshot (GPL-3.0-or-later,
  reference only, no code copied or bundled). Legal documents and licence inventory
  regenerated (492 Rust, 71 npm packages).
- **Version and release records.** Version bumped to 1.0.0 in `Cargo.toml`,
  `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `ui/package.json`,
  `ui/package-lock.json` and the `neelima` entry in `Cargo.lock`. `CHANGELOG.md` adds the
  v1.0.0 entry and keeps v0.8.5 and earlier entries unchanged. Settings → About now shows the
  build as **Beta (stable)** instead of Pre-beta, and its release list adds the v1.0.0 row.
  README current version updated. Roadmap updated with 1.0.0 status and open items.
- **Tests.** New `ui/tests/study-document-fixes.test.js`; updated `study-workspace.test.js`,
  `legal-inventory.test.js` (Rust package count 492).

### Checked in this round

- `npm run legal:generate` and `npm run legal:check` exit 0; generated files match inputs.
- `npx tsc --noEmit` in `ui/` exit 0.
- `node --test ui/tests/study-document-fixes.test.js ui/tests/study-workspace.test.js
  ui/tests/developer-access.test.js ui/tests/legal-inventory.test.js` — 29 pass, 1 fail
  (hardcoded Rust package count 488); count updated to 492 and rerun with `legal-inventory`,
  `settings-jsdom` and `navAutoHide-jsdom`: 36 pass, 0 fail.
- `npm --prefix ui run build` exit 0 after the version changes.
- `git diff --check` exit 0 (only the pre-existing CRLF notice for `ui/src/study/study.css`).

### Not checked

- The native Tauri window was not launched this round. Screenshot capture, annotation,
  clipboard copy, PNG/JPG save, highlighter marks, drag clamping, DOCX style conversion and
  the new Settings tabs were not clicked through on screen.
- Full `test:ui`, `test:adapters`, `test:rust` and `test:extension` suites were not rerun in
  this round; the 2026-12-18 feature verification report covers the 0.8.5 baseline.
- Legal documents remain drafts pending legal review. The installer was not rebuilt for
  1.0.0 and the native install/upgrade/uninstall checks stay unverified.
- Mobile targets do not exist in the tree and no device run was done.

### Next

1. Owner manual run of the 1.0.0 build: Study PDF screenshot flow, highlighter, Settings →
   Shortcuts, provider model refresh and per-mode choice, long TXT/DOCX reading, panel drag
   and restart persistence.
2. Owner accepts or rejects which Study checkpoints the 1.0.0 features close.
3. Rebuild the Windows installer for 1.0.0 and run the Stage 5A manual install/uninstall
   checks; legal review of Privacy and Terms remains open.

---

## 2026-12-17 — DS-0 / Appearance-1 reconciliation, Windows installer Stage 5A and Study Mode drag fix

**Type:** read-only design-system reconciliation, then owner-approved Windows installer
Stage 5A implementation, installer guidelines and dark palette pass, plus Study Mode header
drag-region fix. No commit, push, reset, clean, stash or branch switch. Application titlebar,
navigation, settings, themes, CSP, Tauri capabilities/permissions, version and app icon are
unchanged.

**Starting state:** branch `main`, HEAD
`fa679369ba20b3a0c01c38007a427a2ca026576f`, clean working tree, version 0.8.5 in
`Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `ui/package.json` and
`ui/package-lock.json`.

### What changed

- Added the read-only reconciliation report
  `docs/audits/appearance-1/DS-0-APPEARANCE-1-RECONCILIATION-2026-12-17.md`. It records the
  documentation conflicts, repository baseline, token contradictions, theme matrix, platform
  capability matrix, Liquid Glass feasibility, Appearance-1 audit and Appearance-2
  recommendations as Verified / Inconsistency / Proposed / Unverified / Blocked. The old
  `APPEARANCE-1-AUDIT.md` is preserved and superseded as history.
- Added `scripts/generate-installer-legal.mjs` and root scripts `installer:legal` and
  `installer:legal:check`. It renders `docs/legal/PRIVACY.md` and `docs/legal/TERMS.md` into
  local HTML pages without adding legal text; it does not change the draft status.
- Added `src-tauri/installer/legal/privacy.html` and `terms.html` (generated local copies).
- Added `src-tauri/icons/installer.ico` (emerald "N" installer/uninstaller icon, 7 sizes),
  `src-tauri/installer/sidebar.bmp` (164 × 314, 24-bit) and `src-tauri/installer/header.bmp`
  (150 × 57, 24-bit; regenerated as a dark Verde header in the follow-up, SHA-256
  `2ef52f69d962475b415fe0c119bed76920d0649dbde6817bfe6dc411e51dc22d`). Existing blue app icon
  files are untouched.
- Added `src-tauri/installer/installer.nsi`, based on the Tauri CLI 2.13.1 template. Stage 5A
  changes: Welcome title/copy with draft legal links that open the local HTML pages; dark
  Verde MUI2 palette (`MUI_BGCOLOR "101613"`, `MUI_TEXTCOLOR "E9EFE9"`, dark install-details
  colours), dark custom Installation options page, Welcome primary button **Continue**
  (restored to **Next >** on leave), accent `#35D495` legal links; per-machine/upgrade note on
  the directory page; custom Installation options page with Desktop and Start Menu shortcut
  checkboxes (default on; `/NS` still suppresses both) and requirement notes; Finish copy and
  Launch Neelima; uninstall confirmation wording, **Remove Neelima** button text, Tauri's
  existing application-data checkbox and data deletion behaviour preserved; uninstall
  completion copy. No hooks, no fake progress, no telemetry, no new network calls, no new
  data deletion.
- Added `docs/design-system/INSTALLER_GUIDELINES.md`: normative installer architecture, data
  safety, dark Verde visual rules, screen/copy rules, legal handling, accessibility, working
  reference and change checklist.
- Fixed Study Mode window dragging: `.mode-drag-region` now covers the mode header
  (`inset: 0; cursor: move`), header child rows pass pointer events through to the drag
  region, and interactive controls re-enable pointer events. Added CSS guard test
  `ui/tests/mode-header-css.test.js`.
- Updated `src-tauri/tauri.conf.json` `bundle.windows.nsis` with `template`, `installerIcon`,
  `uninstallerIcon`, `headerImage`, `uninstallerHeaderImage` and `sidebarImage`. `installMode`
  (perMachine), English language, WebView2 `downloadBootstrapper`, `bundle.icon`, CSP and
  version are unchanged.
- Updated `docs/design-system/INSTALLER_DESIGN.md` (Stage 5A implemented record and dark
  palette validation), `INSTALLER_GUIDELINES.md`, `ICONOGRAPHY_AND_ASSETS.md`, `README.md`,
  `DESIGN_ENFORCEMENT.md`, `AGENTS.md`, the DS-0 reconciliation addendum,
  `NEELIMA_ROADMAP.md` (design-system/installer status only) and this log.

### Checked in this round

- Baseline before Stage 5A edits: `npm --prefix ui run build` exit 0 (13.19 s);
  `npm run test:ui` 674 tests, 674 pass; `npm run test:adapters` 81 tests, 81 pass;
  `cargo check --manifest-path src-tauri/Cargo.toml` exit 0 (41.69 s); `npm run legal:check`
  exit 0 (before the installer legal generator changes).
- `node scripts/generate-installer-legal.mjs --check` and `npm run installer:legal:check`
  exit 0; generated HTML matches the authoritative draft Markdown.
- Quick NSIS-only bundle check after the palette pass: `npx --prefix ui tauri bundle --bundles nsis`
  exit 0 (`.tmp/installer-build/bundle-check.log`).
- Final release build: `npx --prefix ui tauri build --bundles nsis` exit 0, release compile
  11m 03s, UI build 8.04 s. Produced `target/release/bundle/nsis/Neelima_0.8.5_x64-setup.exe`
  (5,390,383 bytes, SHA-256
  `9772cdc2681dd55a71e18a07cc419aec81cf4711daca19f6183f65366d3445b7`). No NSIS warnings or
  errors; only the pre-existing Cargo workspace-profile warning for `native-host/Cargo.toml`.
- Inspected the final installer with 7-Zip: NSIS-3 Unicode, LZMA solid; x86 NSIS
  installer/uninstaller stubs and x64 0.8.5 application payload (expected for Tauri NSIS);
  embedded legal HTML matches the generated files byte for byte; embedded sidebar and dark
  header BMPs match the source assets (SHA-256 `d5ffe613…` and `2ef52f69…`); local build
  signature status is NotSigned.
- `node --test ui/tests/mode-header-css.test.js`: 4 tests, 4 pass, 0 fail.
  `npm run test:ui`: 675 tests, 675 pass, 0 fail, 52.7 s. `npm run test:adapters`: 81 tests,
  81 pass, 0 fail, 20.1 s. `npm run legal:check`, `npm run installer:legal:check`, JSON parse
  of the config/package files and `git diff --check` all exit 0.

### Not checked

- The built installer was not executed. Fresh install, upgrade over an existing install,
  UAC approve/cancel, WebView2 bootstrap, shortcut creation/removal, launch after finish,
  uninstall with and without **Delete the application data**, silent `/S`, DPI 100/150/200%,
  high contrast and screen reader behaviour are **Unverified**.
- Legal documents remain `1.0-draft.2` ("Draft — pending legal review", "Not yet in force");
  legal review is still required. No acceptance checkbox or acceptance store was added.
- The installer was not Authenticode-signed locally; signing remains in the release workflow
  and was not exercised in this round.
- The Study Mode drag fix was verified by CSS guard test and the production build, but not
  by an interactive window drag on screen.
- No installer screenshots were captured. Fully custom Stage 5B pages and Appearance-2 were
  not started.

### Next

1. Manual Windows 11 verification of the built Stage 5A installer (install, upgrade,
   shortcuts, launch, uninstall with and without application-data deletion) and an
   interactive Study Mode window-drag check.
2. Legal review of `docs/legal/PRIVACY.md` and `docs/legal/TERMS.md`.
3. Owner review of the reconciliation report and the open decisions in `NEELIMA_ROADMAP.md`
   §10 before any fully custom Stage 5B page or Appearance-2 work.

---

## 2026-12-15 — Study workspace layout and first Study answer path

**Type:** implementation. The owner asked to build the reference layout.

### What changed

- Study Mode now opens as a conversation-first workspace: sidebar (scope, New chat, Home,
  Library, Search, Files/Chats, file tree, Settings), centre reader (document tabs, zoom,
  page pager, PDF or text page) and a right panel (Ask, Notes, Details, Related,
  Annotations).
- `ui/src/components/StudyMode.tsx` is the orchestrator. New Study components:
  `StudySidebar.tsx`, `StudyAside.tsx`, `StudyHome.tsx`, `StudyLibrary.tsx`, `PdfReader.tsx`,
  `studyFiles.ts` (IndexedDB for PDF bytes), `studyChat.ts` (provider list and prompt turns).
- `studyData.ts`: documents carry `kind` (text/PDF), `pages` and `notes`; Study conversations
  and messages are stored under the same local Study record and survive a restart. Old records
  read as text with empty notes.
- New Rust command `ui_study_ask` (`src-tauri/src/ui.rs`, registered in `lib.rs`, granted in
  `permissions/app.toml`). It requires the runtime mode to be Study, accepts only Study inputs
  (question, earlier turns, one document), reuses `build_provider` / `Provider::send` /
  `wait_reply` and the outbound review, and refuses web sessions and the manual relay. There is
  no workspace, tool, skill, approval or checkpoint in this path.
- One reply returns per question; token streaming and stop are not implemented yet.
- Settings modal: new `mode` prop. Study opens the same dialog and hides Context, Skills and
  Developer; Coding is unchanged. A dedicated Study settings tab is not added yet.
- PDF pages are drawn with the bundled pdfjs-dist from bytes kept in the renderer IndexedDB
  store; extracted text still powers questions. A missing PDF is reported, not invented.
- Annotations tab is present with an honest empty state; highlights are not built.
- CSS: new workspace block at the end of `study.css`, Verde tokens only, with narrow-window
  rules. Layout uses the light/dark theme tokens, not a hard-coded light theme.

### Checks

- `npm --prefix ui run build` — exit 0.
- `npm run test:ui` — 660 tests, 0 fail, after the Settings tab filter kept the existing source
  pattern; `study-data.test.js` extended with conversation and document tests.
- `cargo check --manifest-path src-tauri/Cargo.toml` — exit 0.
- `cargo test --test acl_coverage --test ui_command_acl` — 8 passed (command ACL in lock-step).

### Runtime check (debug build, CDP)

- Entered Study Mode in the debug build (window 1123 × 702). Layout: sidebar 232 px, reader
  centre 507 px, Ask panel 384 px; no horizontal overflow.
- Added a subject, reached Library, pasted material, opened it in the reader, typed a note,
  opened Settings from Study. Settings showed Appearance, Sound effects, Providers, Local
  models, Safety, Legal & Open Source, About: Context, Skills and Developer were absent.
- Screenshots: `docs/screenshots/neelima-study-reader.png`,
  `neelima-study-notes.png`, `neelima-study-library.png`, `neelima-study-settings.png`.
- No API provider key or local model was configured in this session, so a live Study answer
  was not produced; the composer showed the honest “No model set up” state with a Settings
  link. The PDF page path was not exercised with a real PDF file in this run.
- The check subject was deleted afterwards; the Study record is back to empty.

### Not done

- Token-by-token streaming and stop for Study answers.
- Rust-owned `StudyStore` and the `localStorage` migration; conversations still live in the
  local Study record.
- Study settings tab; highlights; real citations; a study answer has no page citation yet.
- Mobile target verification: no mobile target exists in this repository.

---

## 2026-12-14 — Study direction correction: conversation-first audit and proposal

**Type:** read-only audit and documentation. No application source, dependency, version or
`.tmp/` evidence changed. No commit, push, reset or branch switch.

### What the owner directed

Study Mode must be a persistent, ChatGPT-style conversational learning workspace. The current
subject-and-timer dashboard must not define the finished experience. The master prompt asks
for an audit and design proposal first, then checkpoint-by-checkpoint implementation.

### Audit findings (verified in source)

1. There is no provider-only ask path. The only working AI path is `ui_task_start` →
   `agent::run`, which requires a Coding `Workspace`, project context, skills, a checkpoint
   snapshot, a tool nonce and approvals. The Phase 3R-4A audit forbids Study from using it.
   A new mode-gated Study request path is required before any chat UI can work.
2. `ChatMarkdown` supports paragraphs, headings, lists, quotes, tables and code. Links are
   plain text, and images are deliberately rendered as `[image: alt]` with no `src`, so no
   network request. There is no math, SVG or gallery support. Rich rendering is missing
   infrastructure, not a style gap.
3. Settings is one global modal with ten tabs, and `App` mounts it only in Coding mode. Study
   Mode has no Settings entry point at all. There is no mode-aware tab list and no Study
   settings group. This is the settings-parity gap.
4. Study has no Rust command surface; its record is WebView `localStorage` under
   `neelima.study.v1`, with no conversations or messages.
5. `tauri.conf.json` bundles NSIS only, and `src-tauri/gen` has no `android` or `apple`
   project. No mobile target exists to verify, so no mobile acceptance can be claimed.
6. `Composer.tsx` (887 lines) and `Chat.tsx` are bound to the Coding store and context. Their
   interaction patterns are reusable; the components are not.

### Decisions recorded

- One application, one provider runtime, one request lifecycle; a separate mode-gated Study
  request path assembles only Study context.
- Study owns its conversations and domain data in app data; Coding history is untouched.
- The conversation is the primary surface; Study Home, library, reader, practice and settings
  are supporting destinations that keep the conversation alive.
- One settings system: a Study tab plus a mode-aware tab list, not a second modal.
- Recorded checkpoint order changes: Study-1 sub-checkpoints 1A–1F (conversation foundation)
  now precede Study-2. History is preserved; the change is stated, not hidden.

### Documents

- New: `docs/study/STUDY-CONVERSATION-ARCHITECTURE-2026-12-14.md` — audit, target information
  architecture, desktop and mobile layouts, settings mapping, data ownership, security rules,
  dependency graph, checkpoint mapping and the 20 acceptance tests mapped to checkpoints.
- `NEELIMA_ROADMAP.md`: development direction and Study-1 sub-checkpoint table added; the
  earlier Study-0..Study-9 entries are unchanged.
- This log entry.

### Not done, on purpose

No chat UI, no study command, no store move and no settings tab were built. The engine must
work first; a composer without a working answer would be the nonfunctional prototype the
direction forbids.

### Next

Owner review of the proposal, then Study-1C (Rust Study request path), 1D (conversation model
and store with migration), 1E (conversation surface), 1F (settings parity).

---

## 2026-12-14 — Study foundation cleanup (C1–C3) and Sound effects layout

**Type:** application source change, tests, native verification. No version bump,
no Rust command surface, no PDF reader, no AI feature.
**Starting state:** branch `checkpoint/3s4b-closure`, HEAD `f9e173e`, version 0.6.23.

### C1 — unused Study mode state removed

- `ui/src/modeState.ts`: `ModeSessionState.study` removed, including its
  initialiser. It was never written after creation; `StudyMode` kept its route
  in local state, so the prop always carried a null `subjectId`.
- `ui/src/components/StudyMode.tsx`: the `study` prop and its route lookup are
  gone; the surface starts on the overview.
- `ui/src/App.tsx`: passes no `study` prop.
- `ui/tests/mode-state.test.js`: the assertion that pinned the slice now
  asserts the opposite contract - the mode state holds only `activeMode` and
  `coding`, and no `study` key exists.

### C2 — Study store folded into the surface

- `ui/src/study/studyStore.ts` now exports only `readStudyData()` and
  `writeStudyData(data)`. The module singleton, the listener set,
  `subscribeStudyData` and `useStudyData` are deleted.
- `StudyMode` owns the record in `useState` and writes through `update`, which
  writes storage once per change and returns the validated value.
- `PracticeLoop` takes an `onChange` callback instead of importing a writer, so
  exactly one component holds the live record.
- Preserved: subject management and colours, material import and paste, timer
  start/pause/resume/discard/save, stale-timer recovery, notes, session history,
  statistics, validation, duplicate-name refusal and delete cascades.

### C3 — one document text limit

- `MAX_DOCUMENT_TEXT` is now 24,000 characters, matching
  `attachments.MAX_ATTACHMENT_TEXT_CHARS`.
- Text saved under the earlier 60,000-character limit is still read at that size
  (`MAX_STORED_DOCUMENT_TEXT`), so lowering the limit does not cut existing
  material. Only new text is held to 24,000.
- `addDocument` refuses text over the limit with a clear message instead of
  slicing it.
- `attachments.ts` exposes `extractAttachment()`, which reports `truncated`, so
  a PDF, DOCX or text file longer than the extractor limit is refused and
  explained instead of imported as a prefix. `extractAttachmentText()` keeps the
  previous return value for the Coding attachment path, so that path is
  unchanged.
- The import card states the character limit; the paste field counts characters
  and is bounded by the same number.
- New tests: exact-limit material accepted, over-limit refused with no record,
  30,000-character legacy material read whole, extraction truncation flag on a
  small file, a large file and an exact-limit file.

### Sound effects page — real cause found and layout changed

The page was still broken because `themeStyles.css` sets
`:root[data-style="…"] #app .settings-block` to a 190 px + 1fr grid and loads
*after* `styles.css`. The earlier sound rules had equal specificity, so the theme
rule won and every tile returned to two columns with the copy in the narrow rail
and the controls crushed beside it. The earlier layout probe missed this because
its test page had no `data-style` attribute.

- The page is now a single stacked column: Sounds, Event sounds, Sound folder.
- Every sound rule is scoped `#app .settings-panel > section.sound-settings …`,
  which is one element more specific than the theme rule, so it wins on any
  theme style.
- The bento spans, the 1000 px two-column rules and the 700 px one-column rule
  are deleted; the stack is the only layout.
- On/Off stay side by side inside their tile; volume, event selects and folder
  controls take the full tile width.

### Verification (this pass)

- `npm --prefix ui run build` exit 0 (also after the CSS change).
- `node --test ui/tests/study-data.test.js` 20/20 pass.
- `node --test ui/tests/attachments.test.js` 5/5 pass.
- `node --test ui/tests/mode-state.test.js` 8/8 pass.
- `npm run test:ui` 660/660 pass, exit 0, both before and after the CSS change.
- `npm run legal:check` exit 0 (no dependency change).
- Rust unchanged; no Rust test run needed.
- Native run: `tauri build` exit 0, then the release exe was driven over CDP to
the real UI. Sound page measured in the running window: panel 828 px, three
tiles all 760 px wide, stacked at y = 217, 459, 901, `display: flex`, no
horizontal overflow; On/Off 359 px each, four selects 649 px each.
- Study run in the same window: subject created, card added, Practice on a
subject with nothing due showed "Nothing is due yet. This round takes every
card." and started a full round; the round finished after one grade and offered
Save only because it had reviewed a card.
- Screenshots: `docs/screenshots/neelima-0623-sound-stacked.png`,
  `neelima-0623-study-home.png`, `-study-subject.png`, `-study-cards.png`,
  `-study-practice-prompt.png`, `-study-practice-answer.png`,
  `-study-round-finished.png`.

### Not verified

- Sound playback was not heard; only the layout was seen.
- The app was driven programmatically, not by hand. A person has not yet used
  the page.

---

## 2026-12-14 — v0.6.23 practice entry fix, cleanup and release

**Type:** application source change, documentation and a release build.
**Starting state:** branch `checkpoint/3s4b-closure`, HEAD `f9e173e`, version 0.6.22.

### Reported defect

Pressing Practice on a subject with no cards due opened the practice screen on
“Round finished” with 0 cards reviewed, and offered to save a session.

### Changed

- `ui/src/components/StudyMode.tsx`: one `openPractice` entry point. Nothing due
  starts a full round and says so; zero cards refuses and asks for a card. The
  review timer now starts here, once, and reuses a paused timer. Removed the
  timer-sync effect that only existed for the old in-round start. Card and paste
  drafts, and a pending delete confirmation, reset when another subject opens.
- `ui/src/study/PracticeLoop.tsx`: the round no longer touches the timer and no
  longer starts one on mount. Deleted the effect that pruned deleted cards from
  the queue (no card can be deleted while a round is open). A round with no card
  shows “Nothing to practise” and offers no save. Save appears only after one
  card was graded, and the screen says when the round is saved. Dropped a
  duplicated progress span.
- `ui/src/study/studyData.ts`: `CARD_BOX_DAYS`, `PRACTICE_DUE_LIMIT` and
  `PRACTICE_ALL_LIMIT` are internal; nothing outside the module used them.
- `ui/src/study/study.css`: card answers are no longer clipped to four lines.
- Version 0.6.23 in `Cargo.toml`, `src-tauri/Cargo.toml`,
  `src-tauri/tauri.conf.json`, `ui/package.json`, `ui/package-lock.json` and the
  `SettingsModal` fallback. `npm run legal:generate` refreshed
  `licenses.generated.ts` (it still carried 0.6.20 and lacked the PSF-2.0 entry).

### Checks

- `npm --prefix ui run build` exit 0.
- `node --test ui/tests/study-data.test.js` 18/18 pass.
- `npm run test:ui` 656/657. The one failure was
  `approval-announcements.test.js` “a newly pending approval is announced once”
  (2000 ms timeout). That file passes 10/10 when run alone; it does not touch
  Study code. Recorded as a flake, not fixed and not weakened.
- `npm run legal:generate` exit 0, then `npm run legal:check` exit 0.
- `CARGO_BUILD_JOBS=2 npm exec --prefix ui tauri build` exit 0, 6 min 10 s.

### Artifacts

| File | Size | SHA-256 |
| --- | --- | --- |
| `target/release/neelima.exe` | 12,975,104 B | `bdf040ab125a3ade4764616b2b6d66a2854b181ea2babab9812bf67aa7513795` |
| `target/release/bundle/nsis/Neelima_0.6.23_x64-setup.exe` | 5,281,343 B | `efcb861b6a26af2ade9bb69a95adcd22fcc57b1fb1c855450857fa8489b22f61` |

Built 2026-12-14 20:48:32 IST. The release executable was started for the owner
to try.

### Not verified

The practice screen was not clicked through by the agent. The owner is the first
to see the new entry-point behaviour in the running app.

---

## 2026-12-14 — Roadmap reconciliation and Study Mode formalisation

**Type:** documentation only. No application source, dependency, version, permission or
`.tmp/` evidence was changed. No commit, push, reset, clean, stash or branch switch.

**Starting state:** branch `checkpoint/3s4b-closure`, HEAD `f9e173e`, 120 changed or untracked
paths, 41,732 files in `.tmp/`, version 0.6.22 in `Cargo.toml`, `src-tauri/Cargo.toml`,
`src-tauri/tauri.conf.json` and `ui/package.json`.

### What was inspected

- Expected roadmap files `NEELIMA_ROADMAP.md` and `NEELIMA_WORK_DONE_LOG.md`: **neither
  existed**. Phase status was held in `docs/phases/README.md`, releases in `CHANGELOG.md`.
- Study implementation: `ui/src/study/studyData.ts`, `studyStore.ts`, `study.css`,
  `PracticeLoop.tsx`, `ui/src/components/StudyMode.tsx`, `ui/tests/study-data.test.js`.
- Mode architecture: `ui/src/modeState.ts`, `App.tsx` mode transitions, `ModeSelection.tsx`,
  `ui/src/components/GlobalContextMenu.tsx` (`data-platform`), `ui/src/platform.ts`,
  `ui/tests/mode-state.test.js`.
- Rust: `session_mode.rs`, `ui_mode_session_set` / `ui_mode_set_last` in `ui.rs`,
  `skill_author.rs` consent invalidation on a mode change.
- Design and platform: `verde.css` tokens, `study.css` and `styles.css` mobile rules,
  `workspace.css` dock band, `attachments.ts` (PDF/DOCX/text extraction limits).
- Records: `docs/phases/README.md`, `PHASE3R-4A-MODE-SELECTION-AUDIT.md`,
  `PHASE3S-CONSOLIDATED-IMPLEMENTATION.md`, `CHANGELOG.md`, the historical work log.

### Findings recorded

1. The four-phase sequence in the reconciliation brief (3R → 4 → 5 → 6) has no repository
   record. "Phase 4" already labels execution-security hardening in the Rust sources, and
   "Phase 6 packaging" appears once, in `scripts/package-windows.ps1`. Phase 5 has no record.
   No missing requirement was reconstructed; the phases are logged as unreconciled.
2. 3R-4E remains partial (native panel not re-run). 3S-5 remains in progress with local detach
   dry runs, export/import and 3S-6 not authorized.
3. `ModeSessionState.study` in `ui/src/modeState.ts` is never written outside its initialiser,
   so the `study` prop in `StudyMode` always receives a null `subjectId`. The route it appears
   to restore is held in local component state instead.
4. `ui/src/study/studyStore.ts` is an external store with a listener set and a hook, used by
   exactly two components. A plain `useState` in the Study surface keeps the same behaviour.
5. Sound settings CSS (`ui/src/styles.css:2171-2255`) is internally consistent and correctly
   scoped; no rule needs removal. It was not viewed in the running app this round.
6. No repository record defines an "Adaptive Design System 2.0". Study uses the existing Verde
   tokens, so this is not a blocker, but the name should not be used as if it were a record.
7. The Study foundation has no Rust command surface. Study data lives in WebView
   `localStorage` under `neelima.study.v1`, which will not hold PDF files or a real reader.

### Decisions

- Study Mode is formally established as a dedicated initiative with nine checkpoints
  (Study-1 to Study-9) and a completed Study-0 assessment. It begins ahead of its original
  planned position; the historical sequence is preserved, nothing renumbered.
- The checkpoints are proposed planning milestones. They are not accepted or implemented.
- The PDF viewer, highlighter and "explain this" feature are assigned to Study-3 and Study-4.
  They were not started, per the reconciliation brief.
- The proposed cuts C1 (remove the Study slice), C2 (replace the Study external store) and C3
  (align the two text caps) are written down and **not applied**.

### Documents created

- `NEELIMA_ROADMAP.md` — canonical roadmap, milestone state, sequencing conflicts, Study
  initiative with dependencies and acceptance criteria, desktop/mobile boundaries, security
  requirements, outstanding decisions.
- `NEELIMA_WORK_DONE_LOG.md` — this log.
- `docs/study/STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md` — fresh-eyes assessment, verified
  versus reported claims, proposed cuts, reader/tutoring design, risks.

### Checked in this round

- Read the files above. No build, test, native run or network request was made, because no
  application file changed.
- Previous round's evidence stands as reported: UI build exit 0, 657 UI tests passing, 18 of
  them Study data tests. Not re-run here.

### Not checked

- The Study surface and the sound page were not viewed in the running application.
- No native acceptance run exists for any Study screen.
- The installed application remains 0.6.22; no new build was made.

### Next

1. Owner decision on C1–C3.
2. Study-1: Rust Study boundary and app-data persistence with migration from
   `neelima.study.v1`.
3. Study-2, then Study-3 (reader and highlighter), then Study-4 ("explain this").

---

## 2026-12-23 (v2.7.0) — settings-wide card layout, Developer Mode test phases, dateless changelog

**Type:** owner request: "Can the same remake for the optimization tab applied to every setting section in neelima? try to update the developer mode by adding more test phases. Also can you build me a prompt for deepseek to apply this zip file to the code in my pc without breaking the app. Do not make the changelogs sound like it's made by Ai, remove time stamps and dates if possible." Additive only; no resets, no reverts.

### Changed
- `ui/src/verde.css`: the Optimizations card CSS was generalized — `.opt-grid` / `.opt-card` / `.opt-card-head` / `.opt-icon` / `.opt-card-copy` / `.opt-hint` / `.opt-subhead` etc. lost the `.optimizations-settings` scoping so any settings section can opt in; added compact field-row rules inside cards and a small mono subhead divider.
- `ui/src/components/SettingsModal.tsx`: Appearance (main + Aurora), Sounds, Providers (sessions + local models), Context, Safety and Developer sections were rebuilt on the shared card anatomy. Sound On/Off, Context attach-by-default, browser-bridge, Debug Mode shortcut: checkboxes/big option buttons became the shared switch anatomy (`role="switch"`, `.editor-switch`), same handlers and persisted fields. The Settings → Developer "In-app checks" button label became "Test phases". API providers pane, Data Controls, Skills and Legal keep their own list/document layouts (documented in the changelog entry).
- `ui/src/developer/diagnostics/inspect.ts`: `SelfCheck.group` widened to `CheckPhase` (10 phases); `runSelfChecks(store?)` gained `runStoreChecks` — 16 new checks over shell, chat, settings, providers, safety and data, all reading the live store snapshot and DOM at call time; unmeasurable surfaces report skipped with the reason.
- `ui/src/developer/DeveloperMode.tsx`: Tests tab rebuilt as ten phase cards with per-phase counts and per-phase Run buttons; `Card` gained an optional head action; store snapshot passed in.
- `ui/src/developer/developer.css`: phase-card head/action/blurb rules.
- `CHANGELOG.md`: full dateless rewrite (no `**Updated:**`/`**Snapshot:**` lines, no dates in prose, plainer voice, honest status markers kept); `scripts/generate-changelog.mjs` unchanged (dates were already optional); `ui/src/changelog/releases.generated.ts` regenerated (30 released entries); `ui/src/components/ReleaseHistory.tsx` renders the date element only when a date exists.
- `docs/DEEPSEEK-APPLY-PROMPT.md` added: paste-ready DeepSeek prompt for applying the zip onto the owner's Windows copy with git/folder safety nets, overlay rules, verification order and rollback.
- Manifests 2.6.3 -> 2.7.0: `ui/package.json`, `ui/package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, root `Cargo.lock` (`neelima` package line).
- Legal inventory regenerated (version bump changes the embedded app version).

### Tests updated to the new reality
- `ui/tests/settings-jsdom.test.js` SEC-001: bridge toggle asserted as `role="switch"` + `aria-checked` instead of the old checkbox.
- `ui/tests/aurora-css.test.js`: main-panel boundary marker moved to the new card markup.
- `ui/tests/changelog-data.test.js`: 30 released entries, newest v2.7.0, per-entry timestamp-free assertion, new policy/provenance matchers.
- `ui/tests/study-workspace.test.js`: version pin moved to 2.7.0.

### Checked
- `tsc --noEmit` clean; `vite build` green; full UI suite 785/785; extension suites 25/25; adapter suites 83/83; `changelog:check` ok; `legal:generate --check` ok (cargo toolchain installed in the sandbox for it).
- Visual check: settings card harness (real verde.css + stand-in controls) screenshotted in Chromium, light and dark; cards, switches, segmented control, subheads, wide/2-col grids all render as intended (harness + screenshots under `work/harness/`).

### Not checked
- The real Tauri window was not launched in this Linux sandbox; `cargo test` for the Rust side was not run here (Windows run remains the authoritative Rust evidence).
- The remade sections were verified in the DOM harness with real stylesheets, not inside the running app.

### Delivered
- `neelima-source-2.7.0-settings-cards-test-phases-*.zip`, `DEEPSEEK-APPLY-PROMPT.md` (repo docs + download copy), delivery report, two harness screenshots.

---

## 2026-12-23 — v2.8.0: bundled sound effects, SVG-only interface, update check in About

**Type:** owner request: "remember no emoji's in the app only svgs also can you find the necessary sound effects (no copyright) for the app? since it already has the options you can guess what type of sound effects it needs. add a auto updater in the about section below or beside the version number i should get its source from the github repo release menu." Additive only; no resets, no reverts. Base tree: the v2.7.0 zip re-extracted into a fresh directory and audited before any edit.

### Sounds
- `scripts/gen_sounds_2_8_0.py` (Python stdlib only) synthesizes eight WAV files into `src-tauri/resources/sounds/`: Bright chime, Gentle alert, Soft note, Doorbell, Wake up alarm, Marimba pop, Glass ping, Triple ring. All additive sine synthesis written for this project — no samples, no recordings, no third-party material, so nothing carries an external copyright. 44.1 kHz 16-bit PCM, peak −3 dBFS, click-free fades; ~870 KB total.
- `src-tauri/src/sound.rs`: `seed_bundled_sounds` copies missing bundled WAVs into the app-data `sound-effects` folder at startup. A `.bundled-sounds-version` marker records the seeding version: the same version short-circuits the seed (user deletions survive), a newer version re-copies only missing files, existing files are never overwritten. Failures are logged, never fatal. `resolve_bundled_sounds_dir` prefers the resource directory and falls back to the manifest path for dev runs. Tests: seeding copies-and-stamps, marker short-circuit, missing-folder error.
- `src-tauri/tauri.conf.json`: `bundle.resources` gained `resources/sounds/*`; `src-tauri/resources/sounds/README.md` records provenance and the mapping to the five events (`task_complete`, `task_failed`, `task_stopped`, `approval_required`, `timer_alarm`).
- `src-tauri/src/lib.rs`: seeding call after settings load, before webview handoff. The built-in synthesized tones and the whole folder pipeline (Rust base64 over IPC, Web Audio decode, no URLs, no CSP change) are untouched.

### SVG-only interface
- `ui/src/components/Icon.tsx`: added `chevron-up`, `chevron-down`, `paperclip`, `minus`, `download` on the shared 24 grid.
- Replaced every visible pictograph with an SVG icon or words: RichMessage remote-image (`image`) and attachment (`paperclip`) markers; DeveloperMode pass/fail/skip marks (`check`/`close`/`minus`); TaskManager sort chevrons and down/up/read/write rate labels; Study back buttons (`arrow-left`); easter-egg toasts and console line rewritten without emoji or arrow glyphs; MotionLab runtime-probe labels and the data-state code line use ASCII arrows in the dev surface.
- Visible arrow glyphs in copy became words or punctuation: SettingsModal hints, DataControlsPane setup hints, ContextPicker, BootFailure, SkillAuthorDialog, LiveCodingPane placeholder, errorHelp strings, DeveloperMode shortcut buttons, FileTree keyboard hint, RichMessage lightbox hint, liveCodingSession toast, StudyDocumentView formula bar (`=`), diagnostics motion-contract line, changelog bodies (`→` -> `›` in CHANGELOG.md, regenerated), legal documents (`docs/legal/*.md`, mirrored into `documents.generated.ts` by hand because the sandbox cargo could not run `generate-legal.mjs`; `npm run legal:generate` on the dev machine must confirm).
- Kept deliberately: mathematical operator glyphs in the RichMessage LaTeX map (equation content, not UI icons) and arrows inside source comments (never rendered). Zero pictographs remain anywhere in `ui/src` (scripted scan).

### Update check (About)
- `src-tauri/src/update_check.rs` (new): `ui_update_check` fetches `https://api.github.com/repos/abhinavdatta/Neelima/releases/latest` with reqwest+rustls, 15 s timeout, GitHub-JSON accept header and a versioned user agent. Returns tag, name, published date, URL, bounded notes excerpt and the Windows installer asset; `version_newer` compares semver numerically (pre-release suffix orders below its release, non-numeric input never reports newer). Friendly errors for offline/timeout/404/rate-limit. Tests: version table, installer-asset filter, excerpt bounds. Runs ONLY on button press — no timer, no startup request, nothing stored; lib.rs network-policy doc updated accordingly.
- Factory defaults flipped to the bundled WAVs: `src-tauri/src/settings.rs` (`SoundEffectsSettings::default`, plus `timer_alarm` which the Rust default never carried) and `ui/src/soundEffects.ts` (`DEFAULT_SOUND_EFFECTS`). Only fresh installs see this; saved settings keep their stored choices. `sound_effects_default_to_builtin_tones_and_survive_old_files` became `sound_effects_default_to_bundled_files_and_survive_old_files` and now also asserts the default names pass `is_sound_file_name`.
- `ui/src/tauri.ts`: `cmd.updateCheck()`. `ui/src/components/SettingsModal.tsx`: the About version block gained the check row (idle/checking/up-to-date/available/error states, all icons SVG, release notes as an expander) below the version number; "Open release page" reuses the existing github.com-validated `ui_open_github`. The About privacy summary and `docs/legal/PRIVACY.md` now describe the user-triggered lookup instead of claiming "no update pings" in absolute terms.
- `ui/src/verde.css`: `.about-update` block styles on the existing tokens.

### Version and changelog
- Manifests 2.7.0 -> 2.8.0: `src-tauri/Cargo.toml`, root `Cargo.lock` (neelima line), `src-tauri/tauri.conf.json`, `ui/package.json`, `ui/package-lock.json`; the SettingsModal app-info fallback is 2.8.0.
- `CHANGELOG.md`: v2.8.0 entry added (release policy respected; older entries untouched apart from the arrow normalization); `releases.generated.ts` regenerated and `--check` clean.

### Tests updated to the new reality
- `ui/tests/changelog-data.test.js`: 31 released entries, newest v2.8.0, the v2.5.0 Optimizations matcher follows the `›` normalization.
- `ui/tests/settings-jsdom.test.js`: the About shortcut hint matcher follows the new "Settings, Developer" wording.

### Checked
- Full UI suite 785 tests: 784 pass, 1 fails only because its generator needs `cargo`, which cannot be installed root-less in this sandbox (legal inventory regeneration). Adapters 83/83, extension 25/25. `tsc` + `vite build` green.
- Rust: the sandbox cannot build the Tauri lib (no root for the GTK/webkit dev packages). The new pure logic (version compare, asset filter, excerpt, sound seeding with marker semantics) was verified 5/5 in a standalone cargo crate mirroring the shipped code verbatim; the remaining Rust surface follows existing in-repo patterns (skills.rs GitHub client, ui.rs guard, async Webview commands) and must be compiled by `npm run test:rust` on the owner's machine.
- A first standalone run caught and fixed two wrong test expectations before shipping: `2.8.0` vs `2.8` must compare equal (semver), and a version-bump re-seed legitimately restores a deleted bundled file (2 copies, not 1).

### Not checked
- The app was not launched as a real Tauri window; the update check was not exercised against a live GitHub repository (none exists publicly yet — see the delivery report's owner actions).

---

## 2026-12-24 — v2.8.1: settings save fixed (timer alarm whitelist), save-failure logging

**Type:** owner bug report with error-dialog screenshot: "each time we press save in the settings i get this error. … Settings were not saved: sound_effects.events has an unknown event \"timer_alarm\" … the logs does not have the necessary errors to report or worse yet it does not even show any errors in the console log". Additive fix only; no resets, no reverts. Base tree: the v2.8.0 working directory (`work/neelima-271`, matches the delivered `neelima-source-2.8.0-sounds-svg-updater-2026-12-23.zip`) audited read-only first.

### Root cause (honest)
- v2.8.0 defined five sound events everywhere except `SOUND_EVENT_IDS` (`src-tauri/src/settings.rs`), which still listed four. The Rust factory default carried `timer_alarm`, the UI's `normalizeSoundEffects` merges that default into every draft, so the app's own save path was rejected by the app's own validator on every Save — nothing in Settings could be stored at all. `SettingsStore::load` is lenient by design (no validation on load), which is why the app started fine and the failure only appeared on save.
- Why it shipped: the full `cargo test` never ran on the shipped tree (sandbox cannot build the Tauri lib). The test that would have caught it (`sound_effects_default_to_bundled_files_and_survive_old_files`, asserting defaults validate OK) was never executed after the default flip. Recorded here as a process gap, not hidden.

### Fix
- `SOUND_EVENT_IDS` is `[&str; 5]` with `timer_alarm` added and a comment naming BUG-0039. New Rust test `every_factory_default_sound_event_is_in_the_validator_whitelist` iterates the factory defaults and fails on any default event missing from the whitelist or any invalid default choice — defaults and validator cannot drift apart silently again.
- `ui/src/soundEffects.ts`: `SOUND_EVENTS` gained `{ id: "timer_alarm", label: "Timer alarm", description: "A Study countdown or stopwatch timer finished." }` — the 2.7.0 card redesign had dropped the timer row entirely (the pre-2.7 dedicated "Timer sound" section), leaving the default alarm unconfigurable. Same dropdown (Off / built-in tones / user files) and Preview as the chat events.
- `src-tauri/src/ui.rs` (`ui_settings_set`): a rejected save now writes `settings save rejected: {error}` to `app_log` (and `save rolled back: {error}` for the emergency-hotkey branch) before returning the error — the copied log file finally carries the failure the dialog shows.
- `ui/tests/study-stopwatch.test.js`: the stale record ("…dedicated Timer sound section…", expecting `builtin:alarm` and the old layout) was rewritten to the current card layout and the bundled-WAV default; the alarm tone assertions stay.
- Root `package.json`: `test:ui` now runs the four study suites it was missing — `study-stopwatch`, `study-workspace`, `study-document-fixes`, `study-formats` (the drift survived precisely because the suite was excluded).

### Version and changelog
- Manifests 2.8.0 -> 2.8.1: `src-tauri/Cargo.toml`, root `Cargo.lock` (neelima line), `src-tauri/tauri.conf.json`, `ui/package.json`, `ui/package-lock.json`, the SettingsModal app-info fallback, and the manifest pin in `study-workspace.test.js`.
- `CHANGELOG.md`: v2.8.1 entry added (older entries untouched); `releases.generated.ts` regenerated (32 releases), `--check` green.
- `BUG_REPORT.md`: BUG-0039 appended to the Detailed Bug Register (older records untouched).

### Checked
- Stopwatch suite 11/11 (the stale record failed before the fix); the three other returned study suites 24/24. Full `test:ui` 820 tests — 819 pass, 1 fail, the long-recorded cargo-blocked legal probe (§11 limitation, unchanged from v2.8.0).
- `changelog:generate` + `changelog:check` green. `tsc`/`vite build` not re-run here (no source beyond the listed files changed; typecheck re-run on the owner machine recommended as usual).
- Rust settings logic (whitelist + regression test) verified in a standalone mirror crate: 3/3 pass on the fixed tree; with the whitelist reverted to the shipped 4-event state all three fail and the regression test prints the missing-event diagnostic. The full `cargo test` must run on the owner's machine (`npm run test:rust`).

### Not checked
- The app was not launched as a real Tauri window (sandbox limitation, unchanged): the owner should confirm on Windows that Save stores settings and that neelima.log now shows a `settings save rejected` line if any save ever fails again.

---

## 2026-12-24 — v2.8.2: accent marks become full borders, snapshots modal closes again

**Type:** owner directive + owner bug report: "no left side line mark on the border just apply it to the entire border of the button or the box you get it. that applies every where in the app also once opened the snapshots i cannot close it" (with a screenshot of the chat's green "✓ Completed" pill carrying its accent as a left-edge stripe). Additive style change + containment fix; no resets, no reverts. Base tree: the v2.8.1 working directory audited read-only first.

### Full-border accent rule (owner directive)
- Converted every left-only accent mark on boxed chrome to a full border in the same state colour: `.done-row`/`.err-row`/`.sys-row-danger` (verde.css — the reported pill), `.status-pill` variants (already full — confirmed), `.verdict-card` base + verified/partial/unverified (styles.css), `.approval-card.bridge-approval` (styles.css), `.study-notice` + warn, `.study-subject`, `.study-practice-card`, `.study-reader-error`, `.study-msg-failed` (study.css), `.study-m-subject`, `.study-m-subject-row`, `.study-m-deck` (study-mobile.css), `.ft-row-selected` (inset ring instead of a 2px inset left bar) and `.fw-rail-btn.active` (inset ring; the 2px bar painted outside the row is removed) in workspace.css. Widths normalise to the box's existing hairline; the state colour now wraps all four sides.
- Deliberately NOT converted (documented so the owner can override any of them): transcript timeline rails (`.tool-card` running/cancelled rail, `.chat-cp-row` — connectors, not boxes), quote/blockquote text idioms (`md-blockquote`, `rich-quote`, legal and docx quotes), panel separators/indent guides, split-pane resize handles, the editor drop indicators (before/after position cues), checkbox tick glyphs (border-left+bottom rotated — a checkmark, not a mark), and the sliding nav highlight (BUG-0038).
- Visual check: a static harness rendering the real converted CSS (dark + light) confirms full borders on all converted components; shots kept in the delivery record.

### Checkpoints modal containment fix (BUG-0040)
- The full-history modal opened from a chat's Checkpoints section was rendered inside the per-chat `<details>` subtree; a fixed-position element is only viewport-anchored while every ancestor has a plain containing block, so any transform/containment quirk could clip or stack it away from its own Close button (owner: "cannot close it"). It now mounts via `createPortal` into `document.body` (same classes — the existing jsdom open/close record passes unchanged), with a window-level Escape listener active only while it is open, and its backdrop z-index moved 90 -> 120 (above background-coding-notice and the file preview, below toasts). The DOM probe reproduced the open path and the Close path green; the exact real-renderer trigger was not reproduced in this sandbox — recorded honestly in BUG-0040.

### Version and changelog
- Manifests 2.8.1 -> 2.8.2: `src-tauri/Cargo.toml`, root `Cargo.lock`, `src-tauri/tauri.conf.json`, `ui/package.json`, `ui/package-lock.json`, the SettingsModal app-info fallback, the manifest pin in `study-workspace.test.js`.
- `CHANGELOG.md`: v2.8.2 entry; `releases.generated.ts` regenerated (33 releases), `--check` green; `changelog-data.test.js` record 32 -> 33 with the v2.8.2/v2.8.1/v2.8.0/v2.7.0 order.
- `BUG_REPORT.md`: BUG-0040 appended (older records untouched).

### Checked
- Targeted suites 105/105 (chat, chat-remake-v2 incl. the portal open/close record, checkpoints pane, file tree, study mobile/context-menu, toast, approval lifecycle, verdict, chat text, conversation lifecycle). `activityRail.test.js` record updated to pin the new full-ring anatomy and the absence of the removed `::before` bar — 12/12.
- Full `test:ui` 820 tests — 819 pass, 1 fail (cargo-blocked legal probe, §11, unchanged). `tsc --noEmit` + `vite build` green; `changelog:generate` + `--check` green.

### Not checked
- The app was not launched as a real Tauri window (sandbox limitation): the owner should confirm on Windows that the Completed pill and the other converted boxes show the accent on all four sides, and that the snapshots modal opens with its "Full checkpoint history" head visible and closes via Close, Escape and click-outside.

---

## 2026-12-24 — v2.9.0: deletion history and export fixed, structured tab previews, Localization Phase 1

**Type:** owner bug report + owner directive + Localization Phase 1 implementation prompt. Base tree: the v2.8.2 working directory, audited read-only first (Preact 11 function components, no i18n of any kind, settings/prompt/logging flows mapped). Append-only: every older record untouched.

### BUG-0041 — deletion history crash + log junk (owner: "console does not reveal any errors in the logs it just displays random junk … the deletion history button does not work", with the copied neelima.log)
- Root cause: `DeletionRecord::errors` carried `skip_serializing_if = "Vec::is_empty"`, so every successful deletion record serialized WITHOUT `errors`; the history table read `record.errors.length` inside `map` and threw during render — the pane stuck on "Loading…" (the button "did not work") and the identical window.error was appended ~20 times ("random junk").
- Fix: the serde attribute removed (`errors`/`targets` always on the wire) + frontend `Array.isArray` guards. New pure `src-tauri/src/diag_dedupe.rs` collapses identical frontend-console bursts in `ui_diagnostics_log`: first line kept, identical repeats inside a 2 s window swallowed, every 25th repeat re-written, burst summarized (`previous message repeated N time(s)`) when a different message arrives.
- Regression records: `data-logs-jsdom.test.js` renders records missing `errors`/`targets` and asserts the export selection fix below in the same suite.

### BUG-0042 — export chat selection dead-end (owner: "cannot select chats during the export")
- "Everything" was implied by `exportIds.size === 0`, which disabled every row checkbox, and unchecking "Everything" did nothing — rows were unreachable. Now an explicit `exportAll` flag: rows enabled when it is off, button reads "Export N selected…", disabled while N is zero, re-checking returns to the full archive.

### BUG-0044 — editor tab preview shows facts, not file text (owner: "in tab preview instead of displaying the text … also can you use English instead of chinese?")
- The hover preview dumped the first 8 lines/480 chars of the file; a full CJK sweep proved the source has NO Chinese UI strings — the Chinese was file content. The card now renders structured English metadata (language label, lines, UTF-8 size, name, path, unsaved badge) via the new `ui/src/tabPreview.ts`; the raw-text preview path is removed; `ui/tests/tab-preview.test.js` pins the facts. Card shape follows the structured-card look the owner referenced (the Checkpoints screenshot).

### BUG-0043 + owner border rule completion (the rule re-asserted with the Completed-pill screenshot re-attached)
- The v2.8.2 exceptions are converted: agent-activity tool rows and per-chat checkpoint rows (chat-remake.css) and the legacy layer, plus every quote block (markdown, rich-engine, Study docx, Legal) now carry the state colour/hairline as a full border. Deliberately kept and documented: checkbox tick glyphs, panel separators/indent guides, the editor-tab drop-position cue (direction lives on its edge) and the CodeMirror drop caret. `ui/tests/owner-rule-css.test.js` freezes all of it.
- BUG-0043: the v2.8.2 modal portal landed on `document.body` while its styles stayed scoped `#app .chat-cp-history-*` — none matched, so the modal silently fell back to generic chrome. Rules are body-scoped now; a guard test pins it.

### Localization Phase 1 (owner implementation prompt, Phase 1 boundary honoured)
- New `ui/src/i18n/`: catalog (~70 stable keys, About + Languages surfaces only), ten bundled locale tables with real translations (en-US identity fallback; hi-IN, es-ES, fr-FR, de-DE, ja-JP, zh-CN, pt-BR, ru-RU, ar-SA), engine (lookup + guaranteed English fallback, `{param}` interpolation, one/other plurals, Intl number/date, per-locale completeness, RTL resolution, switching + subscribers), one Preact hook. `NEELIMA_LOCALIZATION_PHASE1.md` is the full record.
- About → Languages: application-language picker (search, badges, completeness, immediate apply), installed-languages table (information + export), `.nelanguage` entry points backed by real security contracts (manifest schema, format version + compatibility, path-traversal rejection, size/file caps, executable-content rejection; manifest validation works today, installation is honestly labelled Phase 2), and the three AI response-language modes with independent translation preferences.
- Rust: `settings.language` + `settings.ai_language` (defaults + syntax-based locale validation + lenient enum loads, 5 tests), new `src-tauri/src/ai_language.rs` (script detection, mode routing, instruction text; 8 tests), integrated into the Coding first message (before the task separator) and the Study ask (after the tutor instruction) — never into user text. Latin-script messages get NO instruction (today's behaviour preserved; Match My Message is the least disruptive default).
- Translation backends: interfaces + routing policy + explicit local-only consent guard in `ui/src/i18n/translation.ts` — contracts only, no engine calls (Phase 3).

### Version and changelog
- Manifests 2.8.2 -> 2.9.0: `src-tauri/Cargo.toml`, root `Cargo.lock` (neelima line), `src-tauri/tauri.conf.json`, `ui/package.json`, `ui/package-lock.json`, the SettingsModal app-info fallback, the manifest pin in `study-workspace.test.js`.
- `CHANGELOG.md`: v2.9.0 entry; `releases.generated.ts` regenerated (34 releases), `--check` green; `changelog-data.test.js` record 33 -> 34 with the v2.9.0/v2.8.2/v2.8.1/v2.8.0/v2.7.0 order.
- `BUG_REPORT.md`: BUG-0041, BUG-0042, BUG-0043, BUG-0044 appended (older records untouched). Legal inventory regenerated after the manifest bump.

### Checked
- Full `test:ui` **861/861 pass** (with the Rust toolchain on PATH — the legal-inventory probe shells out to `cargo metadata`). `tsc --noEmit` clean; `vite build` green. Adapters 83/83 and extension 25/25 green.
- Rust logic verified in the standalone mirror crate (`scripts/build_mirror_290.py`, serde + serde_json offline): **21/21 pass** — settings localization block, `ai_language` module, `diag_dedupe` module, `DeletionRecord` roundtrip + a negative control reproducing the old `skip_serializing_if` omission. The mirror caught two real bugs before delivery (u32/u64 loop types in the dedupe tests; the lenient enum deserializers existed but were not wired to the `AiLanguageSettings` fields) — both fixed in the shipped tree and re-verified.

### Not checked
- The app was not launched as a real Tauri window (sandbox limitation, unchanged). The owner should run `npm run test:rust` on Windows and confirm in the app: Deletion history renders, export selection works, the tab hover preview shows metadata, the converted rails/quotes show full borders, and About → Languages switches languages (Hindi/Arabic included) with settings persistence.

## 2026-12-25 — v2.10.0: translation engine (LOC-3) and per-message reply-language override (LOC-4)

### Scope
- Localization Phase 3 core + Phase 4 core on the v2.9.0 base, per the owner
  instruction to continue the localization programme. Phase boundary kept:
  no application-wide string migration (Phase 5), no browser-extension
  integration (Phase 6), no translation editor (Phase 7), and the Phase 2
  `.nelanguage` installation workflow on this lineage stays open.

### Implemented
- `src-tauri/src/translation.rs` (new, ~1180 lines with tests): pure
  orchestration engine. Five routing modes; hard local-only no-cloud-fallback
  guarantee (exhaustive matrix test); consent gate per request; protected-
  content segmentation (fenced/inline code, URLs, Windows/Unix paths, LaTeX,
  whole-JSON, `{placeholders}`; protected-only texts never touch a provider);
  per-segment translation with byte-identical reassembly (<= 8 prose
  segments, whole-text preservation prompt above that); bounded LRU cache
  keyed with the provider configuration; in-flight dedup; timeout +
  cancellation (`notify_one` permit semantics). Transports: Ollama
  non-streaming chat, LM Studio OpenAI-compatible chat, loopback-only
  (policy re-implemented + tested); OpenAI-compatible cloud over the
  existing DPAPI-sealed key store; error redaction (Bearer fragment strip).
  27 unit tests.
- `settings.rs`: `translation: TranslationSettings` block (serde default,
  older files load cleanly) + `validate_translation_settings` wired into
  `validate_settings` (bounds only; consent/availability enforced per
  request).
- `ui.rs`: `ui_translate`, `ui_translate_cancel`, `ui_translation_cache_clear`,
  `ui_translation_probe` — label-checked; provider/model resolution from the
  existing settings + key store; app_log audit lines carry counts, locale
  and backend names only.
- `lib.rs`: `pub mod translation`, `TranslationService` managed, four
  handler entries.
- `ai_language.rs` (LOC-4): `task_language_block_with_override` — explicit
  per-message reply-language override wins over all three modes, is
  user-driven in the text, bypasses detection, never writes settings,
  invalid tags ignored; `None` output byte-identical to v2.9.0 (pinned).
  3 new tests (override wins, invalid ignored, legacy identical) + reuse.
- Frontend: `ui/src/i18n/translationSettings.ts` (settings-shape mirror of
  the Rust validator; the phase-1 frozen contracts in
  `ui/src/i18n/translation.ts` untouched), `types.ts` TranslationSettings,
  `tauri.ts` wrappers, Settings → Translation tab (routing + hints + consent
  warning + provider/model pickers + manual selector + cache controls +
  timeout + config-only status check).
- Tests: `ui/tests/translation-settings.test.js` (7),
  `ui/tests/translation-settings-jsdom.test.js` (4, real SettingsModal +
  stubbed cmd layer).

### Checked
- Standalone mirror crate against the real source: **31/31 pass** (27
  engine + 4 override/detection) — sandbox cannot build the Tauri lib.
- Full `test:ui` **870/871** (with cargo on PATH; the one failure was the
  legal-inventory generator shelling `cargo metadata` without PATH —
  environmental, passes with cargo available). After the docs bump the
  touched suites re-ran green: changelog-data 10/10, study-workspace 8/8.
- `tsc --noEmit` + `vite build` green. Legal inventory regenerated after the
  manifest bump; `generate-changelog.mjs --check` green (35 releases).

### Not checked
- The app was not launched as a real Tauri window (sandbox limitation,
  unchanged). Owner verification on Windows: `npm run test:rust`, a real
  Ollama/LM Studio translation round trip, a cloud round trip with a stored
  key, cancellation/timeout behaviour, and the Settings → Translation tab in
  the running app. Details and the honest matrix:
  `docs/localization/PHASE-3-4-DELIVERY-REPORT-2026-12-25.md`.

### Version and changelog
- Manifests 2.9.0 -> 2.10.0: `src-tauri/Cargo.toml`, root `Cargo.lock`
  (neelima line), `src-tauri/tauri.conf.json`, `ui/package.json`,
  `ui/package-lock.json`, the SettingsModal app-info fallback, and the
  `study-workspace.test.js` pins (JSON + regex).
- `CHANGELOG.md`: v2.10.0 entry; `releases.generated.ts` regenerated
  (35 releases), `--check` green; `changelog-data.test.js` record 34 -> 35
  with the v2.10.0-first order.
- `NEELIMA_ROADMAP.md` §15: Phase 3 and Phase 4 status rows updated with the
  dated core-delivered note and the open gaps. No older record edited.


---

## 2026-12-25 — v2.11.0 Localization Phases 2-8 increment (delivered)

**Trigger:** owner test report on the v2.10.0 build — language switch did not
reach the whole app; the new sections did not follow the design rules; the
Translation tab belongs in Languages; complete the remaining phases.

**Work (all verified in the sandbox; owner-side items marked):**
- Phase 5: catalog 71 -> 625 keys, App-root locale subscription + RTL document
  direction, nine complete 625-key locale tables, 15 shell/settings components
  migrated to t() via the exact-match migration script plus hand fixes.
- Translate-home remake: Settings -> Translation tab removed; engine settings +
  a real translator tool + the Phase 7 editor now live in About -> Languages.
- Phase 2 completion: language_packs.rs installer (staged/atomic, validated),
  6 label-checked commands, .nelanguage file association, OS handoff with
  queued results, installed-pack apply/remove in the UI.
- Phase 7: translation editor (drafts, suggestions, reset, export) inside
  About -> Languages.
- Phase 4 completion: composer reply-language override end-to-end.
- Phase 6: language.get (read-only) bridge operation, localized popup/options,
  assistance toggle, stale-safe policy cache.
- Tests updated for the moved tab and extended engine contract; 4 new
  translation-settings-jsdom tests (ported), 5 new extension tests.
- Version 2.10.0 -> 2.11.0 across Cargo.toml, tauri.conf.json, ui/package.json,
  both lockfiles; CHANGELOG entry; changelog + legal inventory regenerated.

**Verification:** UI suite 871/871 with cargo on PATH (870/871 without — the
legal no-op check shells cargo metadata); extension 30/30; mirror crate
36/36 (27 engine + 4 override + 5 pack); tsc --noEmit green; vite build
green; changelog check green. **Owner-side (Windows):** npm run test:rust,
double-click import scenario, real Ollama/LM Studio/cloud translation round
trips, installer file-association acceptance.

**Known gaps (stated, not hidden):** MotionLab / Developer diagnostics /
ShotEditor / Study deep surfaces keep English fallback this increment; bundled
non-English tables are machine-assisted and unreviewed; the chat-stream
response-translation display is still unwired; in-page browser response
translation unsupported.

Full record: docs/localization/PHASE-5-8-DELIVERY-REPORT-2026-12-25.md.


---

## 2026-12-25 — v2.11.0 Localization Phases 2-8 increment (delivered)

**Trigger:** owner test report on the v2.10.0 build — language switch did not
reach the whole app; the new sections did not follow the design rules; the
Translation tab belongs in Languages; complete the remaining phases.

**Work (all verified in the sandbox; owner-side items marked):**
- Phase 5: catalog 71 -> 625 keys, App-root locale subscription + RTL document
  direction, nine complete 625-key locale tables, 15 shell/settings components
  migrated to t() via the exact-match migration script plus hand fixes.
- Translate-home remake: Settings -> Translation tab removed; engine settings +
  a real translator tool + the Phase 7 editor now live in About -> Languages.
- Phase 2 completion: language_packs.rs installer (staged/atomic, validated),
  6 label-checked commands, .nelanguage file association, OS handoff with
  queued results, installed-pack apply/remove in the UI.
- Phase 7: translation editor (drafts, suggestions, reset, export) inside
  About -> Languages.
- Phase 4 completion: composer reply-language override end-to-end.
- Phase 6: language.get (read-only) bridge operation, localized popup/options,
  assistance toggle, stale-safe policy cache.
- Tests updated for the moved tab and extended engine contract; 4 new
  translation-settings-jsdom tests (ported), 5 new extension tests.
- Version 2.10.0 -> 2.11.0 across Cargo.toml, tauri.conf.json, ui/package.json,
  both lockfiles; CHANGELOG entry; changelog + legal inventory regenerated.

**Verification:** UI suite 871/871 with cargo on PATH (870/871 without — the
legal no-op check shells cargo metadata); extension 30/30; mirror crate
36/36 (27 engine + 4 override + 5 pack); tsc --noEmit green; vite build
green; changelog check green. **Owner-side (Windows):** npm run test:rust,
double-click import scenario, real Ollama/LM Studio/cloud translation round
trips, installer file-association acceptance.

**Known gaps (stated, not hidden):** MotionLab / Developer diagnostics /
ShotEditor / Study deep surfaces keep English fallback this increment; bundled
non-English tables are machine-assisted and unreviewed; the chat-stream
response-translation display is still unwired; in-page browser response
translation unsupported.

Full record: docs/localization/PHASE-5-8-DELIVERY-REPORT-2026-12-25.md.


---

## 2026-12-25 (later) — v2.11.1 BUG-0045 window-drag fix (delivered)

**Trigger:** owner report — "i cannot move the app window please search it and
fix the issue."

**Root cause (verified against the pinned tauri 2.13.1 + tao 0.38.0 sources in
the sandbox cargo cache):** the drag chain was audited end to end — drag.js is
injected into child webviews, `core:window:allow-start-dragging` is granted to
the `ui` webview, the title bar CSS passes clicks through in every theme — and
the failure sits in tao's windowing state: on a maximized frameless window the
`dragging` flag is set before `WM_NCLBUTTONDOWN` and cleared only on
`WM_EXITSIZEMOVE`, which Windows never fires there, so the flag poisons
permanently and dragging dies until restart.

**Fix:** `ui/src/windowDrag.ts` — capture-phase guard with drag-to-restore
(6 px threshold, `unmaximize` then `startDragging`), poison path blocked while
maximized, everything else untouched. Installed once in `App.tsx`.

**Verification:** new `ui/tests/window-drag.test.js` 5/5; full UI suite
876/876 (cargo on PATH); `tsc --noEmit` + production build green; changelog +
legal inventory regenerated at 2.11.1. **Owner-side (Windows):** drag while
maximized restores and follows the cursor, normal drag unaffected, dragging
recovers after maximize/restore cycles without restart.

**Register:** BUG-0045 in `BUG_REPORT.md` (Fixed, Windows runtime acceptance
outstanding).

---

## 2026-12-25 (v2.11.2 batch) — BUG-0046 `.nelanguage` file-association config fix + BUG-0047 Languages UI design rules

**Trigger:** owner reports — "this appears every time when i try to run cargo run
and doesnt open the app"; "the translation page in the app does not follow the
app's design rules if possible please fix it too".

**Root cause / fix (BUG-0046):** `bundle.fileAssociations[0].ext` in
`tauri.conf.json` was the bare string `"nelanguage"`; the pinned toolchain
(tauri-build 2.8.1 → tauri-utils 2.11.1) declares `ext: Vec<AssociationExt>`, so
config deserialization failed inside `tauri_build::try_build` before any
compilation. Corrected to the array form `["nelanguage"]`; the same one-line
defect was fixed in the parallel audit trees.

**Fix (BUG-0047):** a class-by-class audit of the Languages pane found ten
classes shipped with zero CSS rules anywhere (`.visually-hidden`,
`.field-hint`, `.field-warn`, `.btn-row`, `.translate-input`, `.translate-result`,
`.translate-text`, `.langedit-source`, `.langedit-suggest`,
`.langedit-suggest-text`) plus no selected state for `.btn-quiet.active`. All
implemented with canonical `--v-*` tokens; no other surfaces touched.

**Verification (sandbox):** `tsc --noEmit` + production build green; ten
localization/design-guard suites 62/62; full UI suite 875/876 (single failure =
documented environmental `cargo metadata` probe). **Owner-side:** `cargo run`
acceptance — see the 2026-12-26 entry below.

**Register:** BUG-0046, BUG-0047 in `BUG_REPORT.md` (Fixed; owner acceptance
outstanding).

---

## 2026-12-25 (BUG-0048 batch — the register names it v2.11.3; manifests in the audit tree still read 2.11.2) — Languages page sub-sections matching the Data Controls contract

**Trigger:** owner report — "the language sections in the app should have sub
sections just like data sections and it does not follow neelima design rules
make sure to apply the design to the language section".

**Fix:** `LanguagesPane.tsx` rebuilt on the Data Controls presentation contract:
a `dc-nav` `role="tablist"` with six sub-sections (Application language,
Language packs, AI response language, Translation, Translate text, Translation
editor), `dc-card` section bodies with `dc-card-title` headers, three nested
page-level headings demoted, the engine's Routing / Local runtimes / Hosted
provider / Cache & limits clusters kept as shared `settings-group-head`
dividers. Presentation-only: identical state, handlers, Rust commands and
localized strings; nav labels reuse existing catalog keys.

**Verification:** `tsc --noEmit` + production Vite build green; the Languages
suite gained section-navigation tests — 6/6; translation-settings 4/4; full UI
suite 876/877 (single documented environmental failure). **Honest note:** the
register labels this batch v2.11.3, but `Cargo.toml`, `tauri.conf.json` and
`ui/package.json` in the audit tree still read 2.11.2 — the version bump has
not been applied to any tree yet.

**Register:** BUG-0048 in `BUG_REPORT.md` (Fixed; owner visual acceptance
outstanding).

---

## 2026-12-26 — owner-side build restored after 8 compile errors + BUG-0049 stale `.nelanguage` examples/spec replaced

**Trigger:** two owner reports — (1) `cargo run` output with 8 compile errors
across `ui.rs`, `settings.rs`, `lib.rs` and `commands_data.rs` (doc comments
inside parameter lists, `crate::lib::PendingPacks` wrong path, `State` tuple
field access, missing `TranslationSettings` import, `String::to_str` misuse,
`forced_extension` escaping a `'static` dialog closure); (2) "the nelanguage
cannot open the app as the app says it encountered an error when importing the
language file in the language import nor the double click works".

**Build fix:** no sandbox tree carried the owner's exact local state and no Rust
toolchain exists in the sandbox, so a line-by-line fix guide was delivered
(`download/neelima-build-fix-guide-2026-12-26.md`) — deterministic edits for
five errors and one-grep decision trees for the two judgment calls. The
owner's next report shows the app running, which implies the guide was applied
successfully; formal confirmation is not recorded.

**BUG-0049 root cause (audited):** the 2026-12-25 localization audit bundle
shipped example `.nelanguage` files and `NELANGUAGE-FORMAT-1.md` describing the
superseded v1.1.0-era single-JSON design, while the shipped importer
(v2.11.0+) only accepts the ZIP container (`manifest.json` camelCase +
`translations/<locale>.json`). Every entry point (picker, drag-drop, OS
double-click hand-off through `forward_nelanguage_paths` → `PendingPacks`)
failed on those files at the parser's first check. The importer itself was
never defective; the defect was the delivered examples and the stale spec.

**Fix:** corrected ZIP-format example packs built and validated by a Python
port of the Rust parser checks
(`download/neelima-language-packs-fixed-2026-12-26/` — `german-override`
de-DE with strings taken from the bundled `ui/src/i18n/tables/de-DE.ts`,
`kokborok-custom` kok-IN placeholders on current catalog keys); the corrected
spec `NELANGUAGE-FORMAT-2.md` was delivered and placed beside FORMAT-1 in the
audit docs with a supersession note; the old artifacts were left untouched
(append-only rule).

**Export-path audit (same pass, owner question "is the export code broken
too?"):** `ui_language_pack_export` → `build_pack_bytes` emits exactly the
container the importer requires (camelCase manifest, safe entry names,
`LICENSE.txt` note, `.part` + atomic rename at the save path, extension forced
to `nelanguage`); the in-crate `build_pack_roundtrip` test pins build →
install. The UI handler sends a fixed author, a display name from the fixed
locale-name table (satisfying the 1-120 manifest rule) and the full merged
catalog table, so exports re-import cleanly and replace the same locale by
design. Not executed here (no cargo) — the export → re-import round trip on
Windows remains owner-side acceptance.

**Verification:** both packs PASS the parser-port validation (members, manifest
schema, locale tags against the real `is_valid_locale_tag`, caps, path safety,
executable-content rejection, translations shape); German strings verified
against the bundled table. **Owner-side:** import the corrected packs via the
Languages page picker, then drag-drop, then double-click (association requires
an installed build or a manual Open-with in dev), then one export → re-import
round trip from the translation editor.

**Register:** BUG-0049 in `BUG_REPORT.md` (Fixed; owner import/export
acceptance outstanding).

---

## 2026-12-27 — 3.0.0 line opened: BUG-0050 ACL grant repair (updater + language packs + translation), source-tree restoration, AIQ-0 static baseline

**Trigger:** owner message — "implement everything as stated in this prompt and bump the
version to 3.0.0 (major update) + the updater does not work as it throws this error()"
(screenshot: Settings → About on installed v2.8.1 shows `Command ui_update_check not
allowed by ACL`; the pasted prompt series is the AIQ-0…AIQ-8 programme with its global
instructions and phase discipline).

**Tree restoration (housekeeping, no behavior change):** the sandbox working tree was
missing 430 files relative to the owner's latest source zip
(`download/neelima-source-2.11.3-aiq-ui-2026-12-27.zip`) — `src-tauri/Cargo.toml`,
`src-tauri/build.rs`, `src-tauri/capabilities/{ui,splash,provider}.json`,
`src-tauri/permissions/app.toml` + `permissions/autogenerated/*.toml`, sounds, licenses and
350 `ui/` files (a previous extraction had stopped midway). All 430 were restored from the
zip as pure additions; the six files where the tree was NEWER than the zip (the AIQ UI
overlay: `settings.rs` BrowserAiSettings, `App.tsx` AIQ panes, root `package.json` test
list, plus the three append-only docs) were kept tree-side; `.tmp/` test artifacts kept.
Note for the owner: the zip does not contain a `spike/` directory although root
`Cargo.toml` lists it as a workspace member — if your local tree also lacks it, cargo will
refuse to load the workspace; on your machine it presumably exists and was just excluded
from the zip.

**BUG-0050 root cause (audited, P0):** `src-tauri/build.rs` enables the app ACL manifest
assembled from `src-tauri/permissions/*.toml`, which enforces a grant for EVERY invocation.
`capabilities/ui.json` grants the ui webview exactly one set — `allow-app-commands` — and
eleven registered commands were missing from it: `ui_update_check` (the reported updater
error; broken since the 2.8.0 update-check feature shipped), all six `ui_language_pack_*`
commands and `ui_language_pack_pending` (a second, code-level root cause of the
owner-reported `.nelanguage` import failures — BUG-0049 fixed only the stale examples; even
a well-formed pack hit the ACL wall at the install step), and all four `ui_translate*`
commands. Verified against tauri 2.13.1 source (`crates/tauri/src/webview/mod.rs`
`on_message`: release builds print `Command <name> not allowed by ACL`).

**Fix:** the eleven names appended to `allow-app-commands` in
`src-tauri/permissions/app.toml`. `native_host_pipe_path` remains deliberately ungranted
(extension stdio-host command, no webview caller — pinned by `tests/ui_command_acl.rs`).

**Version 2.11.2 → 3.0.0 (owner-directed major update):** `src-tauri/Cargo.toml`, root
`Cargo.lock` (neelima entry), `src-tauri/tauri.conf.json`, `ui/package.json`,
`ui/package-lock.json` (both entries), SettingsModal About version fallback
(`"2.11.0"` → `"3.0.0"`), and the app's own entry in
`ui/src/legal/licenses.generated.ts` (hand-mirrored — sandbox has no cargo for
`legal:generate`; `npm run legal:generate` on the dev machine must confirm no drift).
CHANGELOG.md gained the v3.0.0 entry (in-development status stated explicitly) and
`ui/src/changelog/releases.generated.ts` was regenerated (40 releases).

**Verification executed here:** line-for-line Python replication of both
`src-tauri/tests/acl_coverage.rs` assertions → PASS (149 registered ui/browser_bridge
commands, 149 granted, 0 missing, 0 stale); full UI suite `npm run test:ui` → 877 tests,
876 pass, 1 pre-existing environmental failure (`legal-inventory.test.js`
"regeneration is a no-op" spawns cargo — absent here); `npx tsc --noEmit` clean; `vite
build` succeeds; `changelog-data.test.js` + `release-history-jsdom.test.js` + the
version-pin test in `study-workspace.test.js` updated for the new release count (40) and
version (3.0.0) and green. **Not executed here (no cargo/Windows):** `cargo test`
(`acl_coverage`, `ui_command_acl`, all Rust units) and a native Settings → About → Check
for updates run — owner-side acceptance steps; the fix only takes effect in a newly built
installer (the installed v2.8.1 cannot be repaired in place).

**AIQ series status (per `download/neelima-aiq-implementation-audit-2026-12-27.md`):**
only the presentation layer of AIQ-3E/4/5/6/7 exists in the tree (model picker with
provenance badges, browser-AI consent settings stored but NOT enforced, honest "not
connected" usage pane, verification/quality-center cards, scoped repair cards); AIQ-0/1/2
investigations and every backend engine are missing. **AIQ-0 static half delivered this
session:** `docs/audits/aiq0/AIQ0-BASELINE-STATIC-2026-12-27.md` — Path-A/Path-B pipeline
map with the 13 boundaries anchored to file:line, timing-constants inventory, existing
safeguard inventory, eight ranked (unverified) bottleneck hypotheses with discriminating
measurements, the zero-change measurement plan built on the already-persisted
`provider-bridge.log`, the proposed 10-boundary instrumentation design (NOT applied —
awaits authorization), and the AIQ-2 regression test plan. Phase discipline per the AIQ
global instructions: no AIQ-1+ work until the owner authorizes the next phase; the
measurement step itself is owner-machine work (reproduce one slow reply, collect
`provider-bridge.log` — path shown as `bridge_log_path` in the diagnostics view).

**Register:** BUG-0050 in `BUG_REPORT.md` (Fixed — source; owner build + runtime acceptance
outstanding). Changed files: `src-tauri/permissions/app.toml`, `src-tauri/Cargo.toml`,
`src-tauri/tauri.conf.json`, `Cargo.lock`, `ui/package.json`, `ui/package-lock.json`,
`ui/src/components/SettingsModal.tsx`, `ui/src/legal/licenses.generated.ts`,
`CHANGELOG.md`, `ui/src/changelog/releases.generated.ts`,
`ui/tests/changelog-data.test.js`, `ui/tests/study-workspace.test.js`,
`docs/audits/aiq0/AIQ0-BASELINE-STATIC-2026-12-27.md` (new), `BUG_REPORT.md`,
`NEELIMA_WORK_DONE_LOG.md`; plus the 430 restored-from-zip files.

## 2026-12-28 — AIQ-1 Core reliability remediation (v3.2.0) — tracks A–E

**Phase:** AIQ-1 of the AIQ series, owner-authorized ("implement everything as
only aiq-0 was completed" then "FINISH ALL OF THESE", with per-phase versions
3.0.0 → 3.2.0 → … as recorded in the roadmap). Tree: `work/aiq-run/neelima-300`
(fresh extraction of `neelima-source-3.0.0-bug0050-2026-12-27.zip`).

**Delivery-integrity restoration first (BUG-0059):** the extracted 3.0.0 zip was
missing the AIQ UI patch's only Rust hunk — `settings.rs` had NO
`BrowserAiSettings` while `SettingsModal.tsx` referenced `draft.browser_ai` —
and the root `package.json` lacked the five AIQ test files in `test:ui`. Both
hunks re-applied verbatim from `neelima-aiq-ui-2026-12-27.patch` (settings.rs
hunk dry-run-clean first), snapshot taken, then AIQ-1 work began on top.

**Track A (documentation truth):** roadmap gained the AIQ programme table with
the canonical phase→version mapping (no AIQ entries existed before). BUG_REPORT
gained the AIQ-1 register section BUG-0051…0059. FE→BE command mapping was NOT
re-audited this round (the 2026-12-21 audit's programmatic 100% mapping check
stands; no new commands were added in AIQ-1 — none of these repairs register a
Tauri command, so the ACL surface is unchanged, verified by reading the diff).

**Track B (identity & path safety):** audited via read-only pass over
sec.rs/workspace.rs/tools.rs/ui.rs/tests (findings B1–B8 + 12 uncovered
adversarial cases, all with file:line, in the phase report). Repairs: Win32
trailing dot/space alias normalization in the credential policy (BUG-0051);
hard-link creation added to always-ask (BUG-0052); `save_path_lock` identity now
uses dunce (same canonical form as Workspace::open, test twin updated). New
integration tests `src-tauri/tests/path_adversarial.rs` (device names, absolute
outside, padded aliases, hardlink gating; Windows-only module: drive-relative,
UNC, mixed separators).

**Track C (task lifecycle):** the real lifecycle lives in agent.rs/ui.rs/history.rs
(`task_manager.rs` is the OS process monitor — documented to prevent the exact
confusion the audit hit). Repairs: `TaskMeta.verified_writes` — a DONE summary
whose claimed writes lack successful ledger operations now closes with
`verified_writes: false` (BUG-0055); `ui::RequestDedupe` rejects replayed
task-start request IDs before any side effect, recorded only after the history
record exists (BUG-0056). Reviewed-and-safe, deliberately NOT changed: the
pre-spawn `update_task(running)` in `ui_task_continue` has zero fallible calls
between the write and the spawn (window is already atomic in practice); the
single-slot active-agent lock already prevents concurrent starts.

**Track D (logging & notifications):** provider-bridge.log now passes the same
redactor as the main log, lines capped at 2048 chars, page-controlled
`reason`/`note` bounded to 300 chars at intake, file added to the 14-day
retention sweep (BUG-0053). Redactor gaps closed in BOTH sinks (Rust + TS):
bare `token:`, JSON `"token": "…"`, vendor shapes AIza/gsk_/hf_/xox (BUG-0058).
Correlation: browser rounds now bracket every round in `neelima.log` alone
("browser round start/failed task=… request=… conversation=…", text-free).

**Track E (interrupted-task recovery):** meta.json writes are atomic
(temp+fsync+rename, BUG-0054); tool `write_file` non-append branch is atomic
(append stays append-only by contract); startup recovery now emits an explicit
warn notify — "N tasks were interrupted…, nothing resumed, checkpoint restore
available" — delivered through the boot-gate buffer (BUG-0057). Recovery
semantics themselves (never resume, never resurrect deleted, terminal statuses
preserved) were audited GOOD and left untouched.

**Tests added:** 2 sec.rs policy tests, 2 app_log redaction tests, 2 history
integrity tests, 1 tools atomic-write test, 1 ui RequestDedupe test, 1 agent
write_claim_report test, 1 new integration file `path_adversarial.rs` (4
cross-platform + 3 Windows-gated tests). All Rust tests are owner-side
`cargo test` runs (sandbox has no cargo — same documented limitation as every
prior phase); UI-side suite + tsc run in-sandbox (result recorded below).

**Version 3.0.0 → 3.2.0 (owner phase mapping):** src-tauri/Cargo.toml, root
Cargo.lock (neelima), src-tauri/tauri.conf.json, ui/package.json +
package-lock.json (both entries), SettingsModal About fallback,
licenses.generated.ts (hand-mirrored), CHANGELOG.md v3.2.0 entry,
releases.generated.ts regenerated via `npm run changelog:generate`, pinned
counts in changelog-data/release-history tests updated.

**In-sandbox verification (final, after all AIQ-1 edits):** `npm run test:ui`
913 tests / 912 pass / 1 fail — the single failure is the documented
pre-existing environmental case (`legal-inventory.test.js` "regeneration is a
no-op" spawns cargo, ENOENT here; same failure as every prior session).
`npx tsc --noEmit` clean; `vite build` succeeds; `npm run changelog:generate` +
`changelog:check` clean (41 releases). Root-level note: the zip's root
`package.json` declares jsdom as a root devDependency, so the suite needs
`npm install` at the ROOT (root node_modules), not only in ui/ — the pruned
ui/package.json alone does not carry jsdom. NOT executed here: every Rust test
(no cargo). Phase patch: `download/neelima-aiq1-3.2.0-2026-12-28.patch` (29
files, excludes node_modules/dist/target/.tmp).

## 2026-12-28 — AIQ-2 Browser response delivery performance repair (v3.4.0)

**Phase:** AIQ-2 of the AIQ series. Evidence base: the AIQ-0 static baseline
(no runtime measurement exists in this environment — the ~20 s regression was
never reproduced here; every repair targets a named, log-discriminable static
hypothesis, and the new instrumentation produces the before/after numbers on
the owner machine).

**Repairs:** (1) push retry — `assistant_message` re-sent up to 2× on
transport rejection with the SAME seq (seq gate makes retries duplicate-safe;
previously the rejection was swallowed and the round degraded to backstop-only
delivery); (2) adaptive backstop cadence — first probe 1.5 s (was 5 s), 2.5 s
while generating, 1.5 s confirming pair once a stable candidate exists (was
5 s): worst case from completion ~4 s (was ~10–13 s). Every completion
safeguard is untouched (quiet windows, stop confirmation, second window,
candidate rule, two-agreeing reads, deliver-once, deadline, seq/nonce/request
gates, partial split, 512 KiB cap).

**Instrumentation (AIQ-0 §8 implemented):** page delivery marks (monotonic,
allowlist-validated, metadata-only) ride every completion push;
`src-tauri/src/delivery.rs` keeps a bounded text-free ring with the Rust legs
and the delivery path (push/backstop/rejected); the agent attaches the
delivered leg and emits a measured `delivery_timeline` transcript card when
via=backstop or `delivery_diagnostics` (new setting, default OFF) is enabled;
`ui_delivery_timelines` command (registered + granted, ACL coverage 150/150)
reports the ring plus p50/p95/max per path. Clock domains stay separate — no
fabricated cross-domain total.

**BUG-0016 resolved:** `append_once` no longer re-reads the whole transcript
per append; per-task id cache (built once, updated on append, purged on
delete, 200k cap with exact-scan fallback); dedupe semantics pinned by test
including a fresh-store restart case.

**Tests:** adapter-runtime 28/28 executed here (2 new: marks order +
retry-same-seq), adapters suite 85/85 executed here; Rust tests added (delivery
stats/sanitize/note_delivered/page_span, timeline payload clock domains,
append_once cache) — `cargo test` owner-side. UI suite + tsc + changelog
checks recorded below.

**Version 3.2.0 → 3.4.0** across all manifests + fallbacks + license entry +
releases.generated.ts (42 releases) + pins (changelog-data, study-workspace).

## 2026-12-28 — AIQ-4 Browser AI consent enforcement (v3.8.0)

**Phase:** AIQ-4. The audit's "stored but NOT enforced" finding is closed.
New pure gate `webprov::browser_ai_consent_gate` re-reads settings on EVERY
send and refuses before staging or touching the page: emergency stop (new
setting, default off) overrides all; per-provider policy acknowledgement at
`BROWSER_AI_POLICY_VERSION = "2026-12-28"` (Rust + UI constants pinned equal
by test) required; connect/send-prompts/automate-ui/send-files/send-page-
context gate their own actions (submitting a prompt IS automation; images
require send_files; project context to a browser provider requires
send-page-context at task start). Subscription detection remains ABSENT
(default off trivially satisfied; future implementations must route through
the gate). UI: emergency-stop switch + per-provider acknowledge flow in the
Safety section (acks stored at the current version; stale versions re-request);
StatusBar persistent "Browser AI active"/"Browser AI halted" indicators from
real store state. Tests: Rust gate matrix (7 scenarios) + UI defaults/pins;
owner-side cargo test + native revocation check outstanding. Version
3.6.0 → 3.8.0 everywhere; releases count 44; pins updated.

## 2026-12-28 — AIQ-5 Usage and cost monitor backend (v4.0.0)

**Phase:** AIQ-5, shipped as v4.0.0 per the owner's rollover rule (minor
cannot pass 9; 3.8.0 + 0.2 → 4.0.0). New `usage.rs` module (event store +
versioned pricing + 3 commands), capture wired at BOTH provider paths (API:
reply completion estimate; browser: send + delivery merge by request_id),
optional `usage_budget_soft` setting, UI `buildSummaryFromEvents` +
`filterByPeriod` in the tested usage.ts (13/13 executed here), UsagePane now
live from real local data. Sources honest: `estimated` until a permitted
reported source exists (stream usage parsing = named follow-up). No
telemetry; local files only; counts/ids/timestamps only. ACL lock-step
extended to `usage_*` (159/159). Version 3.8.0 → 4.0.0 everywhere; releases
45; pins updated. Rust tests owner-side.

## 2026-12-28 — AIQ-6 In-chat Verification Engine (v4.2.0)

**Phase:** AIQ-6. New `aiq_verify.rs` (discovery, mapping, allowlisted
execution, honest taxonomy, cancel registry, JSONL record persistence) with
3 commands (start/cancel/history — registered + granted, ACL 162/162).
Composer entry: `/verify <subject>` (feature-detected; store helper
startVerification is the single integration point). Reports land as
`verification_report` transcript entries rendered by the existing chat block;
Quality Center reads the same records. Allowlist-only execution
(npm run test:*, npm test, node --test, cargo test, npx tsc --noEmit;
≤6 commands, 10-min cap); everything else BLOCKED with the proposed command.
Rust units: allowlist tightness, script mapping, discovery relevance/bounds,
bug matching, status matrix (suite pass never becomes verified), cancel
registry. tsc clean; suite below; cargo test owner-side. Version
4.0.0 → 4.2.0 everywhere; releases 46; pins updated.

## 2026-12-28 — AIQ-7 Controlled repair workflow (v4.4.0)

**Phase:** AIQ-7. New `aiq_repair.rs` (validated proposals, decisions,
evidence-derived outcomes) with 4 commands (registered + granted, ACL
166/166). The verification engine's tail now derives honest outcome cards
for approved repairs whose declared test list overlaps the executed suites
(green → fixed_unverified with the explicit non-proof note; red → failed;
cancelled → blocked; fixed_verified is never engine-produced). Proposal
validation refuses unbounded authorizations on both sides; traversal paths
dropped. Rust units + existing UI repair tests (7/7) executed here; tsc
clean; cargo test + a live loop owner-side. Version 4.2.0 → 4.4.0
everywhere; releases 47; pins updated.

## 2026-12-28 — AIQ-8 Integrated acceptance (v4.6.0) + programme closure

**Phase:** AIQ-8, final. Full in-sandbox battery executed: UI 915/914 (+1
documented environmental cargo-ENOENT failure), adapters 85/85, extension
30/30, tsc clean, vite build clean, changelog checks green, ACL lock-step
166/166 (aiq_*/usage_* families included). Deliverable:
`docs/audits/aiq8/AIQ8-REPORT-2026-12-28.md` — traceability matrix for all
phases, security/privacy checks, known limitations, failed/skipped tests,
release blockers (owner cargo test + native battery + legal:generate +
installer build), next steps. Release readiness NOT claimed. Version
4.4.0 → 4.6.0 everywhere; releases 48; pins updated.
