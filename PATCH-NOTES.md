# Neelima Patch Notes — 2026-12-19 (applied to neelima-source-2026-12-19.zip)

Implements the P0/P1 items from the memory audit + GPT cross-check addendum
(`neelima-memory-audit-2026-12-19.md`). All UI work validated: `tsc --noEmit`
passes, and the full UI test suite runs **712/717 with the only 5 failures
byte-identical to the pristine (unpatched) tree** — i.e. zero regressions; 5
pre-existing failures live in `legal-inventory.test.js` and one
`regeneration with unchanged inputs` case, unrelated to this patch. Rust
changes were hand-verified against the existing test conventions (no cargo in
the patch environment); the new tests are written to run in `cargo test`.

A full unified diff is provided as `neelima-patches.diff`.

---

## P0-1 — Model persistence repair (selections no longer vanish)

**Root cause:** Rust persisted `models: BTreeMap<String, ModelRef>` (per-mode),
while the UI still saved/read a single `model` string. Serde silently ignored
the unknown `model` field and `models` deserialized empty — every saved
selection disappeared on save or reload. There was also no migration for
existing `settings.json` files.

### Rust
- `src-tauri/src/settings.rs`
  - New `migrate_legacy_model_entry` / `migrate_legacy_model_fields` /
    `parse_settings_bytes`: settings are now parsed through a JSON pass that
    seeds `models` for **both** modes from a legacy `model` string, removes the
    legacy field, and is idempotent (entries with a non-empty `models` map are
    untouched). `SettingsStore::load` logs the migration count via `app_log`.
  - New tests: `legacy_single_model_fields_migrate_to_per_mode_models`
    (ollama/lmstudio/api + reload idempotence) and
    `legacy_model_migration_respects_existing_models_and_empty_strings`.
- `src-tauri/src/api_providers.rs`
  - `redacted()` now exports `"models": { mode: {slug, thinking} }` alongside
    the legacy `"model"` string (kept one release for older UI builds).

### UI
- New `ui/src/modelRef.ts`: pure helpers — `modelSlug(host, mode?)`
  (mode → coding → study → legacy fallback, mirroring Rust's `model_slug()`),
  `withModeSlug(host, mode, slug)` (per-mode write preserving the other mode),
  `modelMapFromSlug(slug)` (both modes at once for single-input forms).
- `ui/src/types.ts`: `LocalCfg` / `ApiProviderCfg` gain `models?: ModelMap`.
- `ui/src/components/ApiProvidersPane.tsx`: takes a `mode` prop; every save
  payload (`add`, `saveModel`, `saveEndpoint`, `saveKey`, `apiProviderTest`)
  sends `models` instead of the legacy string; row status/display/validation
  resolve through `modelSlug`; the model editor writes the **active mode's**
  selection while preserving the other mode.
- `ui/src/components/SettingsModal.tsx`: passes `mode` into the pane; the
  Ollama/LM Studio model selects now persist `models` for the active mode;
  the url/num_ctx/temperature/timeout saves no longer fabricate a legacy
  `model` field (the spread carries `models` through).
- Read sites migrated to `modelSlug`: `study/studyChat.ts` (Study resolves
  `"study"` mode), `App.tsx` fallback-provider pick, `statusBar.ts`,
  `components/Composer.tsx` (composer label + provider menu).
- Tests updated to the new contract:
  `ui/tests/api-providers-jsdom.test.js` now asserts
  `models.coding.slug` / `models.study.slug` and `model === undefined` on the
  save payload.

**Note:** the current UI keeps one model input per provider (both modes
inherit it) and the mode-aware select writes only the active mode. Distinct
per-mode pickers land with the model-selector work — the persistence shape is
already fully per-mode, so that UI change needs no further migration.

---

## P0-2 — Parked provider pane: 90 s off-screen deadline

`src-tauri/src/webprov.rs`:
- New `PARKED_IDLE_DESTROY_MS = 90_000`. A pane parked off-screen
  (`apply_rect` parks it at `x = -w - 200`) is invisible by construction, yet
  with `--disable-background-timer-throttling` etc. (line ~1825) it stays a
  fully-resident, untrimmable renderer (150–400 MB) for the full old 10-minute
  `HIDDEN_IDLE_DESTROY_MS` window.
- `hidden_idle_decision` gains a `parked` parameter and uses the short
  deadline for parked panes; `schedule_hidden_idle_cleanup` passes
  `state.parked`.
- `destroy_if_idle_for_session` uses the same parked-aware limit — the
  executor must agree with the scheduler or a 90 s schedule would be
  re-checked against 10 min and never destroy.
- All 12 existing test call sites updated (`parked = false` → unchanged
  behavior); new test `parked_offscreen_pane_uses_the_short_deadline` covers
  destroy-now, schedule-remainder, and divergence from the hidden deadline.
- `task_active` audit: `true` is set only in the lease-protected
  `claim_webview` (single-flight), and `release_webview` is invoked from five
  skill_author paths plus ui.rs — a hung task still holds the pane (deliberate:
  never slow a busy task), but the lease itself expires, bounding the case.

Login sessions survive pane destruction (cookies/storage are disk-backed per
profile partition); only in-page state is lost, and the pane is off-screen.

---

## P1 — Aurora: gradient-instead-of-blur + hidden-window pause

- `ui/src/aurora.css`: removed `filter: blur(52px)` from `.aurora-glow` and
  `blur(64px)` from the bloom restyle. The glow backgrounds are already soft
  radial gradients fading to transparent — the blur only smeared what was
  already smooth while forcing a full-size intermediate raster per layer
  (the single largest GPU-process cost in the app). Small-radius blurs on
  flower petals/spots are untouched (cheap, and the flower is fixed by
  design).
- New rule `:root[data-aurora-paused="1"] #app [class*="aurora-"]
  { animation-play-state: paused !important; }`.
- `ui/src/aurora.ts`: `startAuroraSpots` installs a `visibilitychange`
  listener that sets/clears `data-aurora-paused`; cleanup removes the listener
  and flag. A hidden or minimized window now runs zero aurora animations.
- `ui/tests/aurora-css.test.js`: the two blur assertions updated to assert
  blur is **absent**; new test pins the pause rule + aurora.ts wiring.

## P1 — Study PdfReader: sliding window (canvas recycling)

`ui/src/study/PdfReader.tsx` (scroll mode):
- Tracks the most-visible page (`activePage`, already computed for page
  restore) and records rendered page heights (`heightsRef`).
- Pages at/after `activePage - 3` render live canvases; strictly older pages
  unmount their canvas and leave a same-height placeholder, so a fully-scrolled
  document no longer holds every page it ever drew (3–6 MB each).
- Scroll geometry and the "Load more pages" sentinel stay stable; page mode is
  unchanged; heights reset per document and re-measure on zoom.

## P1 — Screenshot editor: capture cap + explicit buffer release

- `ui/src/screenshot/capture.ts` and `domCapture.ts`: `MAX_CAPTURE_DIMENSION`
  4096 → **2048** (a 4096² RGBA canvas is ~64 MiB and the pipeline holds
  several copies; halving the linear dimension quarters each copy while still
  covering 1440p/4K 1:1). Rust's `MAX_SCREENSHOT_BYTES` still bounds storage.
- `ui/src/screenshot/ShotEditor.tsx`: on unmount, the editor canvas and every
  item's base canvas are zero-dimensioned so the compositor drops the bitmaps
  immediately instead of waiting for GC.

## P2 — Shared 1 s tick

- New `ui/src/tick.ts`: one interval fans out to subscribers, self-idles at
  zero subscribers, and stops entirely while `document.hidden`.
- `StudyHome.tsx`, `PracticeLoop.tsx`, `study/mobile/mobileHooks.ts` migrated
  (each previously ran its own 1 s interval; mobile keeps its immediate
  focus/visibility catch-up ticks). `Chat.tsx`'s streaming elapsed counter is
  untouched (runs only while a response streams).

---

## Deliberately NOT changed (with reasons)

- **Liquid-glass layers (audit F3):** verification showed
  `liquid-glass.liquid-glass-layer { display: none; }` outside the
  `liquid_glass` theme style, and existing `data-glass-material="reduced"/
  "opaque"` settings already hide the layers. The audit's "keep Sidebar only"
  recommendation is therefore already user-configurable — no component change
  made. (Correction to the audit noted.)
- **Hidden Coding UI separation (GPT's architectural proposal):** too invasive
  to patch blind — it needs the Coding/Study service-vs-view split designed
  against `CodingExperience` internals and a running app to validate. Deferred
  to the mockup-port work.
- **`backdrop-filter` audit across large panels:** visual-identity change;
  defer until after the mockup port lands so the two design passes merge.
- **Chat.tsx 1 s streaming timer:** transient, not an idle cost.

## How to apply / verify

1. Unzip over your working tree (or apply `neelima-patches.diff`).
2. `cargo test` in `src-tauri` (new tests: model migration ×2, parked deadline
   ×1, plus the 12 updated call sites in existing idle tests).
3. `npm --prefix ui install && npm --prefix ui run build` (tsc gate runs first).
4. `npm run test:ui` — expect 712/717; the 5 failures are pre-existing
   (verify against your unpatched tree if in doubt).
5. Re-run the audit's Task Manager attribution checklist: aurora toggle, glass
   material, parked-pane teardown within ~2 min, long-PDF scroll growth.

---

# 2026-12-20 — Rich-content wiring, stopwatch clock, keyboard controls

Second patch round on the same tree. Rust is untouched this round.

## Rich content is now actually rendered (was built but unwired)

`ui/src/rich/` (renderer, SVG sanitizer, normalized block schema) shipped with
the source but was dead code: only `ImageLightboxHost` was mounted
(`App.tsx:469`) while both chat surfaces still rendered through the minimal
`ChatMarkdown`, which draws links as inert text and images as `[image: alt]`
(the Phase-3Q security stance). The renderer is now wired into every assistant
message surface:

- `ui/src/components/Chat.tsx` — Coding chat assistant entries render via
  `<RichMessage>` (message id `task<taskId>-e<entryId>` keeps block ids stable
  across transcript re-renders).
- `ui/src/study/StudyAside.tsx` and `ui/src/study/mobile/StudyMobileChat.tsx`
  — Study assistant messages render via `<RichMessage>` (source "assistant").
- `LegalPane` and `StudyDocumentView` intentionally keep `ChatMarkdown`
  (trusted/imported document text, not chat).

What this turns on: inline SVG (sanitized, preview/source/copy/save/save-PNG),
data:/blob: images with the keyboard lightbox, sandboxed HTML artifacts
(preview/source, opt-in interactive mode), inline/display math, JSON charts,
tables, and rel-protected https anchors. Remote http(s) images keep the
explain-card fallback because the CSP (`img-src 'self' data: blob:`) never
loads remote bitmaps. `ChatMarkdown.tsx` remains in the tree for those two
trusted surfaces.

Renderer upgrades:

- Copy controls now use the app's `CopyButton` (success only after the
  clipboard promise resolves, failure announced with the reason) instead of
  fire-and-forget buttons — code blocks, SVG, HTML artifacts, chart JSON,
  tables and link cards.
- Image blocks of one message form a lightbox gallery: opening any picture
  lets you flip through all of them (←/→), instead of a single-image viewer.
- New `Save PNG` on sanitized SVGs: the sanitized markup is rasterized at 2×
  from a same-origin blob URL into a canvas (white background; failures
  announce and revert).

## Stopwatch clock

The focus timer read as a bare digit counter; it now looks and behaves like a
stopwatch. New `ui/src/study/Stopwatch.tsx`: a 12-tick dial (quarter majors),
a minute sweep arc plus a discrete second hand, and the elapsed time in
tabular digits inside the face (`formatClock` unchanged). Accent state tracks
running/paused. The face is state-driven only — one re-render per shared tick,
no CSS animation loops — preserving the Study idle-memory rule. Wired into the
Study Home timer card (104 px) and the Practice header (52 px); mobile keeps
the text readout. `study.css` replaces `.study-timer-clock` with
`.study-stopwatch` rules.

## Keyboard controls

- Study Home timer card (focusable region): `Space` start/pause/resume,
  `D` discard, `S` save — visible `kbd` hints, guarded by the new
  `ui/src/study/keyboard.ts` (`isTypingTarget` / `isActivatableTarget`) so
  typing in the notes field and normal button activation are never hijacked.
- Practice loop card: `Space`/`Enter` reveal, `1`/`2`/`3` grade
  (Again/Good/Easy) with the same guard and visible hints.
- Already-present keyboard support is untouched: lightbox
  (Escape/←/→/±/0/Tab-trap + focus restore), composer menus, model picker,
  context menus, file tree, shot editor, Ctrl+N.

## Tests

- New `ui/tests/rich-wiring-jsdom.test.js` (7 tests): sanitized SVG
  (scripts/onclick/outer links stripped), malformed-SVG error path, sandboxed
  artifact frame CSP, javascript:-link blocking + https rel protection,
  inline math, message-wide lightbox with keyboard nav, data-URL render +
  error-block degradation.
- New `ui/tests/study-stopwatch.test.js` (7 tests): dial geometry/aria,
  idle/paused honesty, no-animation-loop rule, both wiring sites, keyboard
  guards, CSS rules present.
- `ui/tests/chat-jsdom.test.js` updated to the new contract (rich classes,
  safe anchors with `rel="noopener noreferrer"`, remote-image explain card;
  copy tests now target `.rich-code-block .copy-button`).
- `package.json` `test:ui` includes both new files.

## Verification

- `tsc --noEmit` clean; `vite build` succeeds (main bundle 806.83 kB).
- Full UI suite (`node --test ui/tests/*.test.js`): **726/731 pass**; the only
  5 failures are the pre-existing ones (legal-inventory ×4, regeneration
  no-op ×1), unchanged from the pristine tree. Zero regressions.
