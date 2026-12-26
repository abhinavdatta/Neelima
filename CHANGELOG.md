# Changelog

Newest first. Entries are written without dates on purpose — the version
numbers carry the order. Inside the v1.x entries, each scope bullet says
honestly how much of it exists in the code: Implemented, Partially
implemented or Not implemented.

**Release policy:** a version is only written up here once its implementation, verification and release process are complete. Existing entries stay as written — a newer entry never rewrites what an older one recorded.

---

## v2.11.3 — Languages page redesign (BUG-0048): Data-Controls-style sub-sections

- Fixed the owner-reported structure and design-rule gap on About → Languages
  ("the language sections in the app should have sub sections just like data
  sections and it does not follow neelima design rules"). The pane shipped
  every feature on one long scroll with three nested page-level headings
  (the engine, the translate tool and the Phase 7 editor each re-rendered a
  `settings-page-head` h3 inside the page), which broke the settings
  hierarchy and read nothing like the rest of Settings. The page now mirrors
  the Data Controls presentation contract (`ui/src/components/DataControlsPane.tsx`):
  a `dc-nav` section tablist under the page head — Application language,
  Language packs, AI response language, Translation, Translate text,
  Translation editor — with `role="tablist"`/`role="tab"`/`aria-selected`
  exactly like Data Controls, one screen = one job, and every section body
  moved into `dc-card` blocks with `dc-card-title` headers. The three nested
  page-level headings are gone; the engine card keeps its Routing / Local
  runtimes / Hosted provider / Cache & limits clusters as shared
  `settings-group-head` h4 dividers, and the translate tool and editor each
  render as a single job card. The duplicated "AI response language" subhead
  inside the AI card was removed with the title now carried by the card
  header. All behavior, Rust contracts, settings payloads, shortcuts and
  localized strings are unchanged: nav labels reuse the existing localized
  section headings, so no catalog keys were added and pack completeness
  percentages stay untouched.
- No new CSS rules, tokens or assets were needed: `dc-nav`, `dc-card`,
  `dc-card-title`, `dc-table`, `dc-input` and the shared focus/press states
  already exist for Data Controls and carry the canonical `--v-*` palette in
  every theme; the pane keeps its `data-controls` root class, so Dark, Pure
  dark, Light, System, Custom and Refreshed palettes render through the same
  verified rules. Icons come from the inline `Icon` component (`text`,
  `folder`, `spark`, `settings`, `arrow`, `pen`) — no emoji, no new icon set.
- Verification: `tsc --noEmit` and the production Vite build green; the
  Languages page suite extended with a section-navigation test (six tabs,
  default section, one selected tab at a time, content swap both ways) and
  the pack/AI tests updated to navigate their sections first — all six pass;
  translation-settings (4/4), settings and data-logs suites pass; full UI
  suite 876/877 in the sandbox (the single failure remains the documented
  environmental case — the legal-inventory no-op probe shells
  `cargo metadata`, and this sandbox has no Rust toolchain). Owner-side
  visual pass of the redesigned Languages page in Dark and Light themes is
  the outstanding acceptance step. Full record: `BUG-0048` in
  `BUG_REPORT.md`.
- Build and release: the Rust crate now compiles again on the owner's machine.
  The v2.11.2 build fix had cleared only the tauri-build config panic, and six
  compile errors remained in `src-tauri`: doc comments on function parameters
  in `ui.rs`, the `PendingPacks` path and the private `State` field in
  `ui_language_pack_pending`, the missing `TranslationSettings` import in
  `settings.rs`, the single-instance argument iterator in `lib.rs`, and the
  dialog filter lifetime in `commands_data.rs`. All six are fixed. `cargo
  check` and the debug build finish with exit 0; the manifests and lockfiles
  move 2.11.2 -> 2.11.3; the NSIS installer is built as
  `Neelima_2.11.3_x64-setup.exe`; README.md and the website are refreshed
  for this release.

## v2.11.2 — Build fix (BUG-0046): `.nelanguage` file-association config; Languages UI design-rule repair (BUG-0047)

- Fixed the owner-reported `cargo run` failure: `failed to run tauri-build:
  invalid type: string "nelanguage", expected a sequence`. The v2.11.0 file
  association wrote `"ext": "nelanguage"` as a bare string, but the pinned
  tauri-utils 2.11.1 `FileAssociation` declares `ext: Vec<AssociationExt>` —
  a sequence — so deserialization failed inside `tauri_build::try_build`
  before compilation. Verified against the pinned crate source; the
  extension now uses the accepted array form `["nelanguage"]` and every other
  field already matched the pinned struct. `cargo run` reaches the build
  again. Full record: `BUG-0046` in `BUG_REPORT.md`.
- Fixed the About → Languages design-rule gaps the owner reported. Ten shared
  classes used by the panes shipped without any CSS rules: `.field-hint`,
  `.field-warn`, `.btn-row` and `.visually-hidden` (screen-reader-only table
  headers rendered as visible text — Data Controls too), the translate tool's
  input, result card and output text fell back to browser-default styling,
  the editor's source/suggestion rows were raw, and `.btn-quiet.active` had
  no selected state so the editor filters and the Both/Translated toggle
  showed no visible selection. All rules now exist and use only the canonical
  `--v-*` tokens: hints render muted, warnings in `--v-warn`, button rows get
  the shared flex layout, the result card and suggestion block reuse the
  pane's surface-2 + hairline + 8 px radius pattern, output text uses the
  body text role with pre-formatted whitespace preserved, and selected
  toggles use the mint + mint-line + accent text treatment from `DESIGN.md`
  §7. Full record: `BUG-0047` in `BUG_REPORT.md`.
- Verification: `tsc --noEmit` and production build green; full UI suite
  875/876 in the sandbox (the single failure is the documented environmental
  case — the legal-inventory no-op probe shells `cargo metadata`, and this
  sandbox has no Rust toolchain); the ten localization and design-guard test
  files pass 62/62. Manifests move 2.11.1 -> 2.11.2 (Cargo, Tauri, UI, both
  lockfiles). Owner-side: `cargo run` must reach a full build and launch, and
  the Languages page gets an owner visual pass in Dark and Light.

## v2.11.1 — Window-drag fix (BUG-0045): drag-to-restore for the maximized frameless window

- Fixed the owner-reported "cannot move the app window". Root cause verified
  in the pinned windowing stack: on a maximized frameless window, Tauri's
  drag-region script still calls `start_dragging`; tao sets its `dragging`
  flag before posting `WM_NCLBUTTONDOWN` and clears it only on
  `WM_EXITSIZEMOVE`, which Windows never fires for a caption drag on a
  maximized window — the flag sticks true forever and every later drag is a
  silent no-op, even after restoring. New `ui/src/windowDrag.ts` installs a
  capture-phase guard at boot: while maximized, the poisoned path is blocked
  and a real drag gesture (movement past a 6 px threshold) unmaximizes the
  window and hands the gesture to the OS move loop — the standard
  drag-to-restore behaviour; plain clicks, window buttons and non-maximized
  dragging are untouched, and the chain (drag-region attribute, capability,
  script injection) is pinned by tests. Full record: `BUG-0045` in
  `BUG_REPORT.md`.
- Verification: full UI suite 876/876 (with cargo available; the legal no-op
  probe requires `cargo` on PATH), `tsc --noEmit` and production build green.
  Manifests move 2.11.0 -> 2.11.1 (Cargo, Tauri, UI, both lockfiles).
  Windows runtime acceptance (drag while maximized restores and follows the
  cursor; normal drag unaffected; dragging works again after maximize/restore
  cycles without a restart) is the owner-side verification step.

## v2.11.0 — App-wide localization (Phase 5), Languages home for translation, translation editor, pack installation

- Localization Phase 5: the application shell now switches with the language.
  The translation catalog grew from 71 to 245 stable keys covering the
  surfaces the owner named as untranslated — mode selection, home, title bar,
  navigation rail, composer, chat, tasks/history/search, console logs, boot
  failure, every Settings rail tab, About and the whole Languages suite — and
  all nine bundled locales (Hindi, Spanish, French, German, Japanese, Chinese
  Simplified, Portuguese Brazil, Russian, Arabic) ship complete 245-key
  tables, pinned by the engine's per-locale 100 % coverage test. The App root
  subscribes to locale switches so every migrated surface re-renders at once,
  and the document direction follows RTL locales (Arabic); code editors and
  the terminal keep their own LTR surfaces. Honest scope: MotionLab, the
  Developer diagnostics deep panels, ShotEditor and the Study Mode deep
  surfaces keep their English strings this increment (the guaranteed en-US
  fallback covers them; they are listed in the delivery report), and the
  bundled translations are unreviewed machine-assisted work — the Languages
  page still reports per-locale completeness honestly and the editor below is
  the intended tool for corrections.
- The Translate tab moved home. The former Settings → Translation rail tab is
  gone; its engine settings (routing, consent, local/cloud providers, cache,
  status check) now live inside About → Languages as a localized section, and
  old `neelima:settings-open-tab` deep links to `translation` land on
  About → Languages. The remade translate surface adds an actual translator
  tool on top of the Phase 3 engine: paste text, pick a target language
  (bundled or pack), translate/cancel, original/translated/both views, cache
  badge and copy. Protected segments (code, URLs, paths, JSON, LaTeX) are
  preserved by the same engine contract as before.
- .nelanguage pack installation is real on this lineage (Phase 2
  completion): a new Tauri-free `language_packs.rs` parses, validates and
  installs packs atomically (staged directory, then swap) into the app data
  folder — size and file-count caps, path-traversal rejection, executable
  content rejection (PE/ELF/Mach-O/WASM magic and script extensions), strict
  manifest schema, locale-tag validation shared with settings, translations
  must be a JSON object of strings. New label-checked commands:
  `ui_language_pack_install`, `ui_language_packs_list`,
  `ui_language_pack_read`, `ui_language_pack_remove`,
  `ui_language_pack_export`, `ui_language_pack_pending`. The OS file
  association for `.nelanguage` is registered in the installer bundle and
  double-click/Open With handoffs install through the same validator — both
  the single-instance callback and a deferred first-instance check queue the
  result for the Languages page (`Apply now` / `Later`). Installed packs load
  into the i18n engine, appear in the installed-languages table with Apply /
  Remove (explicit confirm dialog), and a pack locale can be the active
  language.
- Translation editor (Phase 7), inside About → Languages: pick any bundled or
  installed language, browse all 245 keys with the English source beside the
  current value, search by key or text, filter untranslated/incomplete,
  edit values as drafts (per-entry revert, explicit save to localStorage,
  never silently overwriting shipped tables), reset a language to its bundled
  state behind a confirmation, request a machine suggestion per entry through
  the configured translation engine (accept/reject per suggestion, provider
  named), preview drafts live through a session-only engine overlay, and
  export the merged result as a real `.nelanguage` archive through the save
  dialog. Placeholder integrity ({name}-style tokens) is checked per entry
  and flagged.
- Browser extension language integration (Phase 6, honest core): the popup
  and options pages now carry a language section — language assistance
  on/off, the three response-language modes and the preferred language —
  synchronized with the app's authoritative settings over the existing
  native-messaging bridge (new `language_get` / `language_set` messages with
  schema validation and safe defaults on stale or incompatible responses),
  and the extension UI strings ship localized in the same ten languages as
  the app. Response translation inside third-party provider pages remains
  documented as unsupported this increment; the relayed-conversation path
  already answers in the user's language through the app's AI Language
  Instruction Layer.
- Phase 8 core: regression suite recorded (853/871 UI tests at delivery,
  see the delivery report for the residual set and reasons), manifests move
  2.10.0 -> 2.11.0 (Cargo, Tauri, UI, both lockfiles), legal inventory
  regenerated after the manifest bump.
- Known limitations, stated plainly: `npm run test:rust` and the OS-level
  double-click scenario remain owner-side verifications on Windows; the
  bundled tables are not professionally reviewed; MotionLab / Developer
  diagnostics / ShotEditor / Study deep surfaces are not migrated yet; the
  extension cannot translate responses inside third-party pages.

## v2.10.0 — Translation engine (local, cloud and hybrid), per-message reply-language override

- Localization Phase 3 core: the frozen translation-backend contracts now
  execute. New `src-tauri/src/translation.rs` is a pure-orchestration engine
  with no Tauri types, so it is tested standalone as well as in the crate.
  Five routing modes (local-only, cloud-only, local-first, cloud-first,
  manual provider selection); a hard local-only privacy guarantee —
  local-only NEVER falls back to a hosted provider, pinned by an exhaustive
  routing-matrix test; explicit cloud consent enforced per request (a cloud
  routing configuration can be saved before consent is granted, but every
  cloud request is refused until consent exists); protected-content
  segmentation (fenced and inline code, URLs, Windows and Unix paths,
  LaTeX, whole-JSON messages and `{placeholders}` stay byte-identical, and
  a message that is only code or data never reaches any provider);
  per-segment translation with layout-preserving reassembly for mixed text
  (up to eight prose segments — longer texts use one whole-text request
  guarded by a preservation prompt); a bounded LRU result cache whose key
  includes the provider configuration, so a config change invalidates
  results; in-flight duplicate suppression so identical concurrent requests
  share one provider call; per-request timeout and cancellation.
- Transports: Ollama (`/api/chat`, non-streaming) and LM Studio
  (OpenAI-compatible `/v1/chat/completions`) for local, reusing the
  configured local providers and only loopback endpoints (the loopback
  policy is re-implemented and tested without a Tauri dependency);
  OpenAI-compatible hosted endpoints for cloud, reusing the existing
  DPAPI-sealed key store — keys are sent as bearer headers and never
  logged; failures report the HTTP status plus a short provider reason with
  any `Bearer` fragment stripped. Audit lines in app_log carry counts,
  locale and backend names only — never text, never keys.
- Settings → Translation is a new tab: routing mode with per-mode hints, an
  explicit consent checkbox with a refusal warning while cloud routing is
  selected without consent, local provider/model and hosted provider/model
  selection, the manual-provider selector, bounded-cache controls with a
  clear button, timeout, and a configuration-only provider status check
  (no network probe; the stored key is reported as a boolean, never a
  value). Values are normalized in the frontend exactly like the Rust
  validator so the dialog cannot hold an out-of-bounds value.
- Four new label-checked commands: `ui_translate`, `ui_translate_cancel`,
  `ui_translation_cache_clear`, `ui_translation_probe`. The Phase 1 frozen
  contracts in `ui/src/i18n/translation.ts` stay untouched; the routing
  policy gains "manual" as the documented Phase 3 extension, implemented
  Rust-side where it is enforced.
- Localization Phase 4 core: `ai_language.rs` gains
  `task_language_block_with_override` — an explicit per-message
  reply-language request overrides all three preference modes, is marked as
  user-driven in the instruction text, bypasses script detection, never
  writes settings, and an invalid tag falls back to the saved preference
  instead of silently changing behaviour. With no override the output is
  byte-identical to v2.9.0 (pinned by tests). The composer control that
  sends the override arrives with the Phase 5 migration.
- Honest scope: the automatic response-translation display
  (`ai_language.translate_outgoing_responses`) is not wired to the chat
  stream yet — the engine, routing and settings are ready, and the chat
  integration belongs to the Phase 5/6 surfaces. The `.nelanguage`
  pack-installation workflow (Phase 2) is still open on this lineage.
- Tests: the engine ships with 27 unit tests and the override with 4 more;
  both run in the standalone mirror crate against the real source (31/31 —
  the sandbox cannot build the Tauri lib). Frontend: new
  `translation-settings.test.js` (7) and
  `translation-settings-jsdom.test.js` (4) cover the settings mirror and
  the rendered tab; the recorded full `test:ui` run was 870/871 before the
  docs bump, the single failure being the legal-inventory generator without
  cargo on PATH (environmental; it passes with cargo available). Owner
  verification on Windows is still required for: `npm run test:rust`, a
  real Ollama/LM Studio round trip, a cloud round trip with a stored key,
  and the Settings tab in the running app.
- Manifests move 2.9.0 -> 2.10.0 (Cargo, Tauri, UI).

## v2.9.0 — Deletion history and export fixed, structured tab previews, Localization Phase 1

- The deletion history renders again and the log stops drowning in repeated
  errors. The Deletion history card in Settings → Safety & Data crashed on
  every render with "TypeError: Cannot read properties of undefined
  (reading 'length')" because the backend omitted the `errors` field of a
  deletion record when it was empty, and the table read `.length` on the
  missing field — the button looked dead (stuck on "Loading…") while the
  same window.error line was appended to the log dozens of times, which read
  as random junk in the console. The backend now always serializes `errors`
  and `targets`, the frontend guards both fields, and identical frontend
  console messages are collapsed in the log: the first occurrence is kept,
  identical repeats inside a two-second window are swallowed, every
  twenty-fifth repeat is re-written so an ongoing burst stays visible, and
  the burst size is summarized once a different message arrives.
- Chats can be selected during the export again. The Export card disabled
  every conversation checkbox while "Everything" was checked, and
  unchecking "Everything" did nothing, so individual chats were
  unreachable. "Everything" is now an explicit flag: while it is on, the
  rows are disabled and the whole archive exports; unchecking it enables
  the rows, the export button counts the selection ("Export 2 selected…"),
  and re-checking it returns to the full archive.
- The editor tab hover preview shows structured facts instead of raw file
  text. Hovering an open document tab used to dump the first lines of the
  file, so a document written in any language flooded the preview with
  content the reader may not speak. The card now shows English metadata in
  the shape of the other Neelima cards — language (from the file kind), line
  count, UTF-8 size — plus the file name, path and the unsaved-changes
  badge. No file content enters the card.
- The owner border rule is now complete: no left-side-only line marks
  anywhere in the app. The v2.8.2 pass converted status rows, verdict cards,
  status pills and the selected file row but deliberately kept a few rails;
  the rule is re-asserted and the remaining marks are converted — the
  agent-activity tool rows, the per-chat checkpoint rows and their legacy
  layer, and every quote block (markdown blockquotes, rich-engine quotes,
  Study document quotes, Legal document quotes) now wear their colour or
  hairline as one full border. Still deliberately kept, because they are
  not borders on boxes: the checkbox tick glyphs, panel separators and
  indent guides, the drag-and-drop position cue on editor tabs (its left or
  right edge carries the drop direction) and the CodeMirror drop caret.
- The workspace checkpoint history modal keeps its own chrome again. The
  v2.8.2 close fix (Close button, Escape, click-outside, portal to the
  document body) works, but the modal's dedicated styles were still scoped
  to `#app` while the portal target sits outside `#app`, so the modal
  silently fell back to the generic dialog chrome. The styles now match the
  portal.
- Localization Phase 1 ships as a foundation, honestly scoped (see
  NEELIMA_LOCALIZATION_PHASE1.md). About → Languages is a new sub-tab with:
  the application-language picker (searchable, ten bundled languages,
  current/fallback/right-to-left badges, honest completeness per language,
  switching applies immediately), the installed-languages table with per-
  locale information and export, language-pack entry points backed by the
  real .nelanguage validation contracts (manifest schema, format-version
  and compatibility checks, path-traversal rejection, size and file-count
  caps, executable-content rejection; manifest validation runs today, full
  pack installation is planned for Phase 2 and the disabled buttons say so),
  and the three AI response-language modes (match my message, application
  language, preferred) with independent translation preferences persisted
  now. The translation registry covers the migrated surfaces (About +
  Languages) in English, Hindi, Spanish, French, German, Japanese, Chinese
  (Simplified), Portuguese (Brazil), Russian and Arabic, with guaranteed
  English fallback, parameter interpolation, one/other pluralization,
  locale-aware number formatting and RTL direction support on the migrated
  surfaces. The AI Language Instruction Layer adds a self-contained block in
  the app-owned prompt region (before the task separator in Coding Mode,
  after the tutor instruction in Study Mode) — it never rewrites the TASK
  text, skills or user instructions; script-based detection covers
  Devanagari, Arabic, Cyrillic, CJK (with kana distinguishing Japanese),
  Hangul, Hebrew and Thai, and Latin-script messages keep today's behaviour
  with no instruction at all. The translation backend contracts (cloud,
  local, hybrid routing with an explicit local-only consent guard) are
  frozen and tested; the engines that execute translations arrive in later
  phases. Defaults are the least disruptive ones: Match My Message with no
  instruction when the script is undetectable, translation display set to
  the original response.
- Manifests move 2.8.2 -> 2.9.0 (Cargo, Tauri, UI).

## v2.8.2 — Accent outlines the whole border, snapshots modal closes again

- No more left-side line marks. Status rows, cards, notices and selected
  items used to carry their state colour as a short bar painted on the left
  edge only — the completed pill in chat showed a green stripe along one arc
  while the rest of its border stayed muted. The accent now outlines the
  entire box everywhere in the app: chat completion/error/system rows,
  execution-check verdict cards, browser-extension approval cards, status
  pills, Study notices, subject and practice cards (desktop and mobile),
  failed Study messages, the reader error state, the selected file-tree row
  and the active activity-rail button all wear their colour as one full
  border. Deliberately kept as they were: timeline rails inside the
  transcript (the running-tool rail and checkpoint rows are connectors, not
  boxes), quote/blockquote text formatting, panel separators and resize
  handles, checkbox tick glyphs, and the sliding navigation highlight.
- The full workspace checkpoint history closes reliably again. The modal
  opened from a conversation's Checkpoints section used to be rendered
  inside the transcript's expandable subtree, where any ancestor transform
  or containment quirk could clip or stack it away from its own Close
  button; it is now mounted straight into the document body (like every
  other modal), sits above the other fixed layers, and Escape closes it
  from wherever focus sits. Click-outside and the Close button still work.
- Manifests move 2.8.1 -> 2.8.2 (Cargo, Tauri, UI).

## v2.8.1 — Settings save fixed: the timer alarm sound is accepted again

- Pressing Save in Settings no longer fails with "Settings were not saved:
  sound_effects.events has an unknown event timer_alarm". The v2.8.0 sound
  work defined five event sounds (the changelog itself said so) and shipped
  the timer alarm as a factory default, but the settings validator's
  whitelist still listed only four events, so the value the app itself
  writes was rejected on every save — no setting could be stored at all.
  The timer alarm is now part of the whitelist (task complete, task failed,
  task stopped, permission required, timer alarm). A new Rust test pins the
  rule that every factory-default event must be whitelisted, so defaults
  and validator cannot drift apart again.
- Timer alarm returns to Settings › Sound effects. The 2.7.0 card redesign
  lost the dedicated timer row, leaving the default sound unconfigurable;
  the event list now shows "Timer alarm" alongside the chat events with the
  same dropdown (built-in tones, your files, Off) and Preview button. The
  Wake up alarm file stays the factory default and the built-in Alarm ring
  tone remains selectable.
- Settings save failures are written to neelima.log. A rejected save used
  to surface only in the error dialog while the log file stayed empty, so
  a copied error log had nothing in it. Both the rejection and an
  emergency-hotkey rollback are recorded under the settings area now.
- The UI test script runs the four study suites that were missing from it
  (stopwatch, workspace, document fixes, formats) — the stale stopwatch
  record had drifted from the shipped sources precisely because the suite
  was not part of the run.
- Manifests move 2.8.0 -> 2.8.1 (Cargo, Tauri, UI).

## v2.8.0 — Bundled sound effects, SVG-only interface, update check in About

- The app now ships its own sound effects. Eight short WAV files are bundled
  with the installer and copied into the sound-effects folder on first start,
  and the five event sounds default to them, so Settings › Sound effects
  offers real sounds out of the box instead of only the synthesized built-in
  tones. Every file was synthesized for this project (no samples, no
  recordings, no third-party material): Bright chime for a finished task,
  Gentle alert for a failure, Soft note for a stopped task, Doorbell for a
  permission prompt, Wake up alarm for the timer, plus Marimba pop, Glass
  ping and Triple ring as alternates. Settings saved by an earlier build
  keep their stored choices, the built-in tones stay available in every
  dropdown, and seeding copies only missing files, skipped once the folder
  carries the version marker — so a sound you delete stays deleted and your
  own files are never overwritten. The folder pipeline (base64 over IPC, no
  URLs, no CSP change) is unchanged.
- The interface is emoji-free. Every visible pictograph is now an SVG icon
  from the app's own icon set: the remote-image and attachment markers in
  messages, the pass/fail marks in Developer Mode checks, the sort chevrons
  and rate labels in Task Manager, and the back arrows in Study. Hint and
  error texts use words instead of arrow glyphs. Mathematical operators inside
  rendered formulas are content, not icons, and stay as text. Source-code
  comments never render and were left alone.
- About gained an update check beside the version number. Pressing
  "Check for updates" asks GitHub's public releases API for the newest
  published release of the app repository and compares it with the running
  build. When a newer release exists the panel shows its tag, name, date and
  a notes excerpt, with a button that opens the release page (through the
  same validated github.com-only opener used elsewhere) where the installer
  can be downloaded. The check runs only when you press the button: no timer,
  no startup request, nothing stored — the app still makes no automatic
  network request of any kind. Errors (offline, rate limit, no published
  release yet) are reported honestly in the panel.
- Manifests move 2.7.0 -> 2.8.0 (Cargo, Tauri, UI).

## v2.7.0 — One card layout for all of Settings, test phases in Developer Mode

- Settings now uses one consistent layout everywhere. The compact card style
  that the Optimizations page introduced is shared by every other settings
  page too: Appearance (main and Aurora), Sound effects, Providers (sessions
  and local models), Context, Safety, and Developer. Each setting is a card
  with a small icon, one line of description and the control itself. The long
  explanation paragraphs are gone; a short hint line appears only where it
  earns its place. Plain checkboxes became the same switch anatomy the rest
  of the app uses. What you set and where it is stored did not change, so
  existing profiles keep working untouched. The API providers pane, Data
  Controls, Skills and the Legal pages keep their own layouts on purpose —
  they are built around lists and documents rather than toggles.
- Developer Mode gained test phases. The old "In-app checks" tab is now
  "Test phases": ten phases in release-test order — shell, chat, settings,
  providers, safety, data, layout, menus, accessibility and motion. You can
  run all phases at once or just one, and each phase card shows its own
  pass/fail/skip count plus what every check measured. The six new phases
  read the running store and the live page: transcript entry shape and the
  composer (checked only while a chat is on screen), stored settings values
  against the sets the app accepts, the adapter registry and saved provider
  URLs, permission mode and execution limits, and the shape of local data
  such as sound settings, log retention and workspace entries. Nothing is
  simulated — when a surface is not loaded right now, the check reports
  skipped and says why, the same rule the original checks always followed.
- This changelog is restyled. Publish timestamps are gone; the version
  numbers keep the order, entries are written plainly, and the honest status
  markers stay.
- Manifests move 2.6.3 -> 2.7.0 (Cargo, Tauri, UI).

---

## v2.6.3 — The sliding selection box works on the rail and in Settings again

- The navigation rail's sliding highlight is visible again. The rail has had
  a shared selection rectangle (`SelectionIndicator`, `.motion-selection-box`
  in `ui/src/motion/motion.css`) for a while: a bordered, mint-filled box
  that slides from the old row to the new one. Three later style layers had
  painted opaque active fills over it, so the animation code kept running
  but nothing could see it — selection just looked like it blinked. Each
  layer now hands the fill back to the box: the Verde rail rule keeps only
  the text state with a transparent background, the theme pack no longer
  paints the rail, and the Refreshed glow gradient rides on the box so the
  tint slides with it. Panel-open markers (Tools, History) keep their own
  static fill since they are not the view selection.
- Settings adopted the same box. Picking a category in Settings slides the
  bordered rectangle down or up the rail instead of repainting rows.
  Keyboard navigation and tab switches re-measure it.
- The slide rides the existing motion tokens, collapses to near-instant
  under reduced motion, and the selected row stays identifiable without any
  animation (accent text and weight).
- New guard tests pin every layer's role, plus a Settings jsdom test that
  makes sure the box survives tab switches. Checked visually in light and
  dark from the shipped stylesheets; the full UI suite passed here.
- Manifests move 2.6.2 -> 2.6.3.

---

## v2.6.2 — Study tab groups with previews and memory estimates, Optimizations remake, token sweep

- Study Mode documents can now be organized into named, colored groups
  right in the header tab strip, Chromium-style. Create a group from a tab's
  context menu, collapse it to a chip, rename or recolor it from the chip's
  own menu, close every tab in it at once, or remove it while its tabs stay
  open. Groups persist in the Study record; membership is stored as document
  ids, deleted material prunes itself out, and a group that loses its last
  member retires on its own. Group colors reuse the existing Study subject
  palette so nothing new is invented. A new pure module backs the rules and
  a dedicated test suite pins prune/drop, move semantics, caps and layout.
- Tab hover preview cards. Hovering or keyboard-focusing a tab opens a
  preview after a short dwell: title, format, page or slide count, file
  size, subject, group, the first readable lines, and a per-tab memory
  figure. The memory figure is labelled as an estimate everywhere it shows
  (the WebView does not expose exact allocations); it is computed from real
  byte costs plus a documented baseline, and the tooltip explains the basis.
  The card is informational only, clamped to the viewport, suppressed under
  reduced motion, and sits below context menus in the layer stack.
- Settings › Optimizations was remade. The four performance controls moved
  from long prose into compact cards: icon, one line, the control. Motion
  level uses the shared segmented control, the two toggles use the standard
  switch anatomy, and the streaming preview length uses a small stepper.
  Same draft/Save flow, same stored fields, same guarantees.
- A design-token sweep on the touched surfaces replaced raw colors with
  tokens per the design enforcement doc. Document paper surfaces, editor
  tab hues, masks and splash files stay untouched — the documented
  exceptions remain exceptions.
- The version-pin record test had drifted two releases behind; it is
  re-pinned to the current manifests so the pin tracks the move again.
- Manifests move 2.6.1 -> 2.6.2.

---

## v2.6.1 — Fresh-checkout test bootstrap repair

- A fresh `npm install && npm run test:ui` could not run at all: the UI
  suite bundles the real TSX sources with esbuild at import time, but
  `esbuild` was missing from the root `package.json` devDependencies. It had
  only ever been installed ad hoc in development shells and never recorded,
  so every fresh checkout failed with a module-not-found error. Recorded,
  fixed by adding the dependency and regenerating the lockfile. No
  application source, backend contract or storage format changed.
- The committed Cargo.lock still recorded the app package at its previous
  version after the manifest bump; aligned, no dependency changes.
- Test records updated for the entry itself, plus the release-history
  lookup now scopes to the version row instead of the whole entry text, so
  notes that legitimately mention other version numbers cannot grab the
  wrong entry.
- Re-verified the unchanged application tree in a clean environment: full
  UI suite, adapter runtime suites, browser extension suites, typecheck and
  build all green except one recorded, environment-specific probe (no Rust
  toolchain in the verification environment; the Windows `cargo test` run
  stays the authoritative Rust evidence).

---

## v2.6.0 — Chat remake: live coding from the chatbox, checkpoints inside every chat, marketplace remake

- The chat interface was rebuilt around how it is actually used. Assistant
  replies render as open typography instead of a heavy card per message —
  code blocks, tables and cards carry the structure. User prompts stay a
  quiet accent bubble, the agent-activity timeline is one slim card with
  tool rows along a left rail, and the composer is a floating capsule. Every
  animation uses the existing motion tokens and honours the motion contract.
- Live coding moved into the chat that requests it. The composer has a
  "Live coding" chip; with it on, sends route into a session engine that
  streams code from the configured API provider — no agent task starts, so
  no approvals or transcript writes are involved. The session card sits at
  the end of that chat's transcript: status, the model stream, staged files
  with per-file diffs and apply controls, its own checkpoints section.
  Nothing is written until you apply a file, every apply re-checks the
  on-disk baseline, and every apply pass first captures a `before live
  coding apply` checkpoint. The session is scoped to its chat: switching
  conversations cancels an in-flight stream and clears staged files, so
  nothing leaks into another chat.
- Checkpoints moved fully into the chats. The rail button and the global
  context-menu entry are gone; the in-chat section lists the snapshots
  captured inside this conversation, keeps the one-click Snapshot control,
  restores through the same previewed + confirmed + backed-up flow, and
  opens the full workspace history in a modal. The dedicated pane and its
  restore gates are untouched — no capability was lost by removing the
  navigation entry.
- Marketplace remade on the same backend contract: a hero with install and
  adapter counts, pill-style section tabs, featured source tiles beside the
  review-before-you-install warning, a compact "Add from GitHub" form, and
  the installed skills shelf as a responsive card grid. Preview, install,
  update, detach, uninstall and inspect behave exactly as before.
- The AI accuracy disclaimer is applied with the exact required wording —
  "AI can make mistakes. Treat responses as reference material, not verified
  facts. Verify important information independently." — rendered once, in
  small muted text, above the composer of the Main Chat and the Study chat.
  It is not a transcript entry, never stored, never streamed.
- Navigation truth: the rail is Home / Project / Browser / Search / Tools /
  Tasks. The View type no longer contains live-coding or checkpoints — they
  are chat surfaces, not destinations.
- New jsdom tests cover the chip scoping, routing, the card embedding, the
  disclaimer and the in-chat checkpoint links; the shell test asserts the
  rail and global menu have no live-coding or checkpoints entries.
- Manifests move 2.5.0 -> 2.6.0.

---

## v2.5.0 — Chat remake core: activity timeline, per-surface checkpoints, Optimizations

- Consecutive tool-call entries render as one collapsible agent-activity
  timeline with a plain summary (steps, completed, failed) and the tools
  involved. A running group stays expanded with a pulsing indicator; a
  finished group collapses to its summary and stays inspectable. Every call
  keeps its full detail card, and the transcript itself is unchanged —
  grouping is presentation only.
- Approval cards gained a distinct "Pending decision" chip so a permission
  request never reads like an ordinary assistant message. The wiring behind
  it is unchanged: a visual approval still executes nothing by itself.
- Checkpoints moved into the chats, per surface. The Main Chat transcript
  embeds a collapsible section listing the snapshots captured inside this
  conversation — read from the persisted transcript's checkpoint entries,
  never inferred — plus recent workspace snapshots, a Snapshot control, and
  the same previewed, confirmed, backed-up restore as the dedicated page.
  The live-coding workspace carries the same section, and every apply pass
  first captures a `before live coding apply` checkpoint.
- New Settings › Optimizations tab, all controls backed by persisted
  settings: the application motion level (Full / Reduced / Off — reduced
  stops ambient loops while entrances keep their timings; off collapses
  every transition to near-instant), a reduce-transparency switch that
  weakens blur and glow without touching layout, the streaming-reply
  preview tail length (1,000–50,000 characters; the persisted transcript is
  never truncated), and an Aurora ambience on/off that reuses the existing
  appearance setting. The new fields persist through `settings_set` with
  save-time validation and load as shipped defaults on older profiles.
- Fluid motion: a shared soft pulse for running indicators, a consistent
  entrance for main panes, a small stagger for checkpoint rows, and
  message actions that appear on hover or focus instead of cluttering every
  row. The OS reduced-motion preference stays authoritative over everything.
- Shared checkpoint actions now back the dedicated pane, the chat section
  and live coding: one timestamp normalization, one guarded snapshot flow,
  one previewed restore flow — the three surfaces cannot drift apart.
- Rust validation tests were added in `settings.rs`; the Windows `cargo
  test` closure for them is recorded as pending where it belongs.
- Manifests move 2.4.0 -> 2.5.0 (Cargo, Tauri, UI).

---

## v2.4.0 — Reliability hardening: error guidance, log retention, audit fixes

- Errors are now explained, not just shown. A classifier recognises common
  failure families — provider credentials, rate limits, network trouble,
  sign-in expiry, file permissions, locked files, full disks, missing files,
  save conflicts, running-task gates, archive versions, input validation,
  skill provenance — and attaches a plain-language explanation and, for the
  common ones, concrete "Try:" steps. Recognised errors stay as toasts with
  a slightly longer dwell and the fix steps beneath the original message.
- Unknown or bug-shaped errors open a dismissible dialog instead of a toast
  that vanishes: it explains what is known, keeps the raw error in a
  collapsible technical block, and offers "Copy error log" (local log plus a
  review warning, straight to the clipboard — nothing is transmitted) and
  "Report on GitHub", which opens the project's issue form prefilled with
  the error text, app version and OS. The URL is assembled inside Rust
  against a fixed tracker address, and pasting the log into the report
  stays an explicit user step.
- The startup-failure surface gained the same two actions next to "Retry
  startup".
- Diagnostic logs no longer grow without bound. The application log, its
  rotated archive and the local error reports expire automatically after a
  configurable number of days (default 14, max 365, 0 keeps them until you
  delete them). The sweep runs at startup and hourly afterwards. Settings
  › Safety › Data Controls › Logs gained an automatic-expiry radio group
  next to the existing delete actions, and every manual deletion is recorded
  in the deletion history.
- Audit fixes from the application-wide audit landed with regression tests:
  stale generated changelog data, a settle-cap stall, an orphaned stylesheet,
  IME composition Enter submitting half-composed text, an unbounded
  pasted-image map, stray chart tooltips, transcript auto-scroll yank, a
  zombie record after deleting a running conversation, and delete/wipe not
  gated on a running agent.
- Manifests move 1.0.0 -> 2.4.0 (Cargo, Tauri, UI) as part of the recorded
  version consolidation.

---

## v2.3.0 — Browser AI interaction bridge: attachments, human verification, session recovery

- Images and screenshots travel to browser-based AI services through the
  provider's own upload interface: the file input is adapter-configurable,
  change events drive the upload, provider-specific limitations surface as
  honest pre-click failures, and every upload is verified before the prompt
  goes out. Progress is reported as metadata-only events.
- Cookie-consent walls and CAPTCHA challenges park the send — nothing is
  typed and nothing is clicked — push a `human_verification_required`
  notice and hand control to you. `resume_after_verification` re-runs the
  same prompt.
- An expired provider session mid-send is detected, reported as
  `session_expired` and recoverable the same way. Task and conversation
  state survive interruptions, redirects and browser disconnections.
- API-based and browser-based AI workflows stay separately supported.

---

## v2.2.0 — API live coding workspace and the verification engine

- A docked workspace streams code directly from a hosted API model
  (`ui_live_code_start` / `ui_live_code_stop`, outbound-reviewed,
  DPAPI-protected keys, cancellation), stages multi-file changes with
  sanitized paths and diff previews, and applies them only through
  `ui_file_save` with its mandatory on-disk baseline. Generated output,
  editor drafts and saved files stay clearly separated.
- `npm run verify` runs the deterministic verification suite — TypeScript
  build, UI, adapter and extension tests, Rust tests, changelog and legal
  checks, a Playwright browser smoke, native-desktop and live-provider
  honesty states — and writes PASS / FAIL / SKIPPED / BLOCKED / NOT RUN
  reports with evidence, an append-only history and a diagnosis prompt.
  Settings › Developer surfaces the recorded report in-app.
- Supporting changes: the ACL coverage test now parses commands registered
  from any module (the old parser falsely reported 25 granted commands as
  stale), and the legal licence inventory was regenerated after adding the
  `zip` and `sha2` crates.

---

## v2.1.0 — Data ownership: portable archives, cloud integration, deletion controls

- Settings gained a consolidated Data Controls surface (Overview, Import,
  Export, Delete, Cloud accounts, Local archives) as a Safety sub-tab, part
  of the settings merge (Local models › Providers, Shortcuts › About, Data
  Controls › Safety).
- Portable conversation archives (`.nelarchive`, ZIP): a manifest with
  per-file SHA-256 checksums, an integrity file, one JSON per conversation
  and an optional Study payload. A version gate refuses archives from newer
  app versions.
- Export supports single, multiple or all conversations plus the Study
  payload; exports never contain settings, API keys or provider tokens.
- Import is preview-then-commit: full validation and a per-conversation
  selection with duplicate warnings before anything is written. Imported
  conversations become genuine native conversations with fresh ids,
  historical timestamps kept and provenance recorded.
- Deletion: conversation-scoped delete, a typed "DELETE ALL" wipe, archive
  deletion and cloud deletion with provider-confirmed results reported
  separately. Deletion history is append-only with a dedicated section, and
  deletion scopes distinguish local-only, cloud copies and everywhere.
- Persisted conversation attachments: a digest-addressed store with a full
  export/import round trip.
- Cloud providers: Google Drive and Dropbox (OAuth PKCE, upload, list,
  download, share link, revoke, delete) and OneDrive (device-code sign-in,
  Graph upload sessions, share links). Tokens are DPAPI-encrypted and never
  shown or exported. TeraBox links are detected but reported as a provider
  limitation — no verified public API exists, so the fallback is a manual
  download and import.
- Importing from provider share links works for public Google Drive,
  Dropbox and OneDrive links; private links work through a connected
  account; provider web pages are refused instead of being mistaken for the
  file behind them.
- Known gaps, stated plainly: OneDrive is untested against a live tenant;
  `neelima://` deep-link registration is designed but not implemented
  (needs the NSIS installer template); automatic cloud synchronization is
  deliberately not built — exports are copies, not live sync.

---

## v2.0.0 — Unified conversation rendering, conversation lifecycle, navigation

- Main Chat (live and read-only history), Study Mode desktop and mobile,
  the document reader and the streaming preview all render through the
  shared rich engine instead of the legacy safe-Markdown-only path.
  Imported conversations render through the same pipeline with no
  special-casing.
- Code blocks gained syntax highlighting (a pure tokenizer for js/ts/jsx,
  rust, python, bash, css, sql, json, yaml — no new dependency), a language
  label and a copy control that reports failure. Markdown tables, sanitized
  SVG and sandboxed iframe previews render through the engine's security
  rules.
- LaTeX math renders natively, with semantic markup, aria labels and the
  plain source as the accessible title.
- Standalone URLs render as link-preview cards whose metadata loads only
  when you click "Load preview", through a Rust SSRF-guarded client —
  Neelima never contacts a linked page by itself.
- Images in user bubbles open in the shared lightbox (zoom, rotate, copy,
  save, keyboard navigation, focus trap); consecutive images in one message
  render as a bounded gallery grid.
- Streaming replies render progressively with stable block ids and the
  streaming caret instead of a plain-text tail.
- Conversation lifecycle: a message sent in an existing chat continues in
  place — the same task record is re-opened, no per-message record is
  minted anymore. Sidebar, Tasks and Search show one row per conversation,
  and every open path loads the merged chronological history. A composer
  re-entrancy lock prevents double submissions. Listings sort by last
  activity so a continued conversation bubbles back to the top.
- Checkpoints had their own main-navigation entry and full page in this
  release: uncapped history, metadata, previewed restore with backup
  reporting, agent-running gating, and checkpoint discussions findable by
  transcript search. (The entry later moved into the chats themselves —
  see v2.5.0 and v2.6.0; nothing was lost.)

---
## v1.6.0 — Browser human verification and session recovery

> One of the planned v1.1.0–v1.6.0 versions. Its scope was implemented and
> verified in the working tree; the record below exists alongside the v2.x
> entries, which tell the same story from the release angle. Each bullet
> carries its status.

- **Implemented** — Cookie-consent detection and user-controlled consent handling — the send parks at a consent wall (nothing typed, nothing clicked) and control is handed to you.
- **Implemented** — CAPTCHA and human-verification detection with the same park-and-hand-over behaviour.
- **Implemented** — Pause browser automation and hand control over via the `human_verification_required` notice.
- **Implemented** — Resume after verification — `resume_after_verification` re-runs the same prompt.
- **Implemented** — Handle login expiration, redirects, failed sessions and browser disconnections — an expired session mid-send is detected, reported as `session_expired` and recoverable the same way.
- **Implemented** — Preserve task and conversation state during interruptions.
- **Implemented** — Secure browser sessions and credential handling — provider tokens stay DPAPI-encrypted and are never shown or exported.

---

## v1.5.0 — Browser AI interaction bridge

> Same provenance as v1.6.0 above.

- **Implemented** — Interactions with browser-based AI services — the adapter-driven bridge drives the provider's own pages.
- **Implemented** — Transfer user-selected images and screenshots through supported website upload interfaces (adapter-configurable file input and change events).
- **Implemented** — Verify uploads succeed before sending — an unverified upload blocks the send.
- **Implemented** — Handle provider-specific attachment limitations as honest pre-click failures.
- **Implemented** — Isolated browser sessions — each provider keeps its own profile and sign-in state.
- **Implemented** — API-based and browser-based workflows kept separate — the live-coding workspace is API-only; the bridge drives browser providers.

---

## v1.4.0 — Application testing and verification engine

> Same provenance as v1.6.0 above.

- **Implemented** — Automated build, unit, integration, end-to-end and API testing — `npm run verify` runs the deterministic check suite over the real builds and suites.
- **Implemented** — Browser testing with Playwright in the verification run.
- **Implemented** — Native desktop application testing — the check records its own PASS / BLOCKED state per environment.
- **Partially implemented** — Screenshot capture and visual regression comparison — capture works as verification evidence; an automated pixel-diff comparison is not built.
- **Implemented** — Console, network, application and backend log collection — the report gathers suite outputs; the app records console output in the persisted application log.
- **Implemented** — AI-assisted failure diagnosis — failures carry evidence and the report generates a diagnosis prompt naming them.
- **Implemented** — Regression testing after changes — re-runnable with an append-only history.
- **Implemented** — Deterministic reports with PASS, FAIL, SKIPPED, BLOCKED and NOT RUN states.
- **Implemented** — Testing dashboard with history and evidence — Settings › Developer surfaces the recorded report in-app.

---

## v1.3.0 — API live coding workspace

> Same provenance as v1.6.0 above.

- **Implemented** — Docked coding workspace alongside chat (resizing follows the workspace split).
- **Implemented** — Live code streaming from supported API models (`ui_live_code_start/stop`, outbound-reviewed, DPAPI keys, cancellation).
- **Implemented** — Multi-file staging with sanitized paths and per-file diff previews.
- **Implemented** — Diff review and explicit approval before anything is written.
- **Implemented** — Integration with the existing editor, terminal, workspace and file operations — applies only through `ui_file_save` with its mandatory on-disk baseline.
- **Implemented** — Cancellation, recovery and honest terminal states.
- **Implemented** — Clear separation between generated output, editor drafts and saved files.
- **Extended in v2.5.0** — Every apply pass first captures a `before live coding apply` checkpoint, and the surface carries its own checkpoints section.

---

## v1.2.0 — Data controls and cloud integration

> Same provenance as v1.6.0 above.

- **Implemented** — Dedicated Import, Export and Delete controls in Settings › Data Controls.
- **Implemented** — Import and export of conversations and attachments (persisted attachment store, full round trip).
- **Implemented** — Imported conversations become native ones — fresh ids, historical timestamps kept, provenance recorded.
- **Implemented** — Versioned portable archives (`.nelarchive`) with SHA-256 manifests, integrity file and a version gate.
- **Implemented** — Google Drive, OneDrive and Dropbox workflows (OAuth PKCE / device-code, upload, list, download, share link, revoke, delete); TeraBox links are detected but reported as a provider limitation — the verified public API does not exist, so the fallback is a manual download and import.
- **Partially implemented** — Manage cloud exports, share links and permissions — done for the three integrated providers; OneDrive has not been verified against a live tenant (recorded gap).
- **Implemented** — Local-only, cloud-only and delete-everywhere scopes backed by the cloud export index.
- **Implemented** — Cloud deletion and share-link revocation where the provider supports it, with provider-confirmed results reported separately.
- **Implemented** — Explicit confirmation, partial-failure reporting and an append-only deletion history.
- **Implemented** — Secure authentication (DPAPI-encrypted tokens, never shown or exported), archive validation and attachment handling.
- **Not implemented** — Importing via `neelima://` deep links — designed, needs the NSIS installer template (recorded gap).
- **Not implemented** — Automatic cloud synchronization — deliberately not built: exports are copies, not live sync.

---

## v1.1.0 — Unified chat rendering engine

> Same provenance as v1.6.0 above.

- **Implemented** — One rendering engine across Main Chat (live and read-only history), Coding Mode conversation surfaces, Study Mode desktop and mobile, the document reader, the streaming preview and imported conversations (`ui/src/rich`).
- **Implemented** — Markdown rendering and formatted tables.
- **Implemented** — Syntax-highlighted code blocks — pure tokenizer for js/ts/jsx, rust, python, bash, css, sql, json, yaml, with a language label and a copy control that reports failure.
- **Implemented** — LaTeX math.
- **Implemented** — Image galleries and lightbox — consecutive images group into a bounded gallery with keyboard navigation.
- **Implemented** — SVG rendering with sanitization.
- **Implemented** — Sandboxed HTML previews with Preview and Source modes (iframe CSP).
- **Implemented** — Rich URL previews and structured tool results — link cards fetch metadata only on click, through a Rust SSRF-guarded client.
- **Implemented** — Streaming without flicker or lost state — stable block ids and the streaming caret.
- **Implemented** — Consistent rendering of imported and new conversations — same pipeline, no special-casing.
- **Implemented** — Responsive layouts, accessibility and performance — bounded previews, lazy images, remote images rendered as no-request placeholders.
- **Implemented** — Security for untrusted content — script tags render as text, anchors are noopener-safe, injection warnings surface on messages and tool results.
- **Extended in v2.5.0** — The streaming preview tail length became the Optimizations setting (`stream_preview_chars`).

---

## v1.0.0 — Study screenshots, document highlighter, shortcuts, reader fixes

- A screenshot tool in Study Mode for PDF documents: capture a full page, a
  selected region, several pages or several regions; annotate with pen,
  highlighter, arrow, rectangle, circle, text, pixelate and eraser; crop;
  then copy the PNG to the clipboard, save as PNG or JPG (`ui_screenshot_save`,
  under the app cache `screenshots` folder) or attach to a Study question.
  Attached screenshots show as preview chips in the Ask composer and carry a
  label recording the source page, crop and annotations.
- A document highlighter toggle in the Study reader toolbar. Saved in
  settings; only affects text selected inside document pages.
- Settings › Shortcuts, listing the app keyboard shortcuts.
- A per-mode model choice for providers (Coding and Study can keep different
  models) and a discovered-model catalogue. Saved API providers can refresh
  their model list and probe one model; the cache marks stale entries
  instead of presenting them as current.
- Study document reading fixes: text selection on DOCX, plain-text, slide
  and workbook pages; stored panel widths clamped during drag and at render
  with a boot-time reset when the reading area is squeezed; long plain-text
  files keep up to 5,000 paragraphs, render in chunks and say when the limit
  is reached; Word conversion maps common paragraph styles and the format
  badge states the DOCX limits.
- The collapse button was removed from the Coding navigation rail. Study
  keeps its own hide/show control.
- A **Features** tab in Developer Mode for testing recent features: open the
  Study screenshot capture, switch to Study Mode, save or copy a test PNG,
  toggle the highlighter, and jump to Settings pages.
- A "Screenshot engine sources" section in Open Source and Third-Party
  Credits, with corrected attribution for the adapted and referenced
  projects. Legal documents and the licence inventory regenerated.
- Toolchain updates: Preact 11, Vite 8, TypeScript 7, xterm 6, jsdom 31 and
  esbuild.
- The About page labels the build **Beta (stable)**.
- Version 1.0.0 in the Cargo, Tauri and UI manifests.

---

## v0.8.5 — Tab grouping, hover previews, chat wrapping fixes, pasted images, rich content foundation

- Editor tabs support named groups with a fixed palette, right-click menus,
  drag grouping and ungrouping, collapse, reorder and overflow scrolling.
  The session restores names, colors, membership and collapse state, and a
  group is removed when its last tab closes.
- Tab hover previews appear after a delay, skip the active tab, dismiss on
  leave, scrolling, dragging and Escape, and clamp to the viewport.
- Chat text wrapping fixed at the root: prose wraps at word boundaries, long
  tokens are handled safely, and code blocks, tables and inline code stay
  intact.
- Pasted images get themed previews in the composer, themed removal, paste
  support and a session-only echo in chat bubbles.
- Context menus support nested submenus, disabled reasons and
  keyboard/pointer submenu handling.
- A versioned normalized rich-message foundation landed under `ui/src/rich`:
  safe SVG sanitization, sandboxed HTML previews, chart/math/table/link/
  image handling and an image lightbox. Chat and Study still rendered
  through the safe Markdown subset until that integration landed (see v2.0.0).

---

## v0.8.0 — Study on mobile, a real Stop button, layout fixes, multi-format documents

> 0.8.0 follows 0.6.23. The Study work was versioned on its own line while in
> progress, so earlier draft labels called this 0.8.4; this release is 0.8.0.
> No 0.7 or 0.8.1+ release was published.

- Study Mode gained a touch layout for Android and iOS: Home, Chats, Library
  and Practice along the bottom, full-screen conversations and reader with
  back buttons, 44px tap targets and safe-area padding. The layout is chosen
  from the operating system, not the window width, so resizing a desktop
  window never flips into it. No native Android/iOS build exists yet.
- Mobile Study is walled off from the desktop: no terminal, no project
  files, no Coding tasks, no system monitor. Settings opens from the app bar
  and hides the Coding-only categories.
- Asking a question from the mobile reader opens or creates that document's
  conversation with the document attached. Nothing is sent until you press
  Send.
- Drafts and scroll position survive navigating away from a mobile chat and
  back.
- Study answers can use a browser chat you signed in to (ChatGPT, Claude,
  Gemini) — before, Study only offered API providers and local models. The
  browser chat appears in Study's model list, its window opens for sign-in,
  and the question runs with that window hidden. A running Coding task keeps
  priority so two prompts never share a page.
- Both Study surfaces have a working Stop button. It cancels the running
  request; your question stays in the chat and no fake or failed answer is
  left behind.
- The mobile search screen has a search box, drafts no longer clear while
  typing, and the reader's overflow menu no longer closes itself on the tap
  that opened it.
- The three-panel reader layout is corrected: the full workspace is used,
  the PDF page is centred and scales to fit on resize, side panels use
  clamped responsive widths and assistant tabs wrap.
- PDF text can be selected, copied and highlighted with the pointer — a
  pdf.js text layer sits over the page canvas and stays aligned at every
  zoom.
- Study imports accept files up to 50 MB. Large PDFs and scanned PDFs
  without extractable text open in the viewer; the first 24,000 characters
  are used for questions and search.
- More formats render locally: DOCX (sanitised HTML), PPTX and ODP (slides),
  XLSX and ODS (sheets with a formula bar), CSV, TXT, Markdown, JSON, RTF,
  ODT and images. Legacy .doc/.ppt/.xls files show a clear message instead
  of an empty viewer.
- Multiple documents stay open in tabs, each keeping its own page, zoom,
  worksheet and scroll; importing the same file twice opens the existing
  copy.
- Subjects can be deleted with a two-step confirmation, and all stored files
  go with them.
- Editor tabs in Coding Mode can be renamed, coloured and grouped; the
  sidebar rail collapses to icons.
- Chat answers keep their Markdown formatting through serialization and
  reload.
- Version 0.8.0 in the UI, Tauri and Cargo manifests.

---

## v0.6.23 — Study practice entry and card list

- **Practice** on a subject with nothing due now starts a full round instead
  of opening an empty "Round finished" screen with 0 cards reviewed.
- A subject with no cards is told to add one, so a round can never open
  empty.
- **Save review session** appears only after at least one card was graded,
  and says when the round has been saved.
- Starting a round starts the review timer from the subject page. A paused
  timer is reused rather than reset.
- Card and pasted-material drafts clear when another subject opens, so a
  draft cannot land on the wrong subject.
- Card answers in the subject list show in full instead of being clipped.

---

## v0.6.21 — Developer Mode, activity bar, OS-aware navigation

> Renumbered from v0.6.8 so the newest entry is also the highest number
> again. The shipped features did not change.

- **Developer Mode**, a diagnostics workspace opened with
  `Ctrl + Shift + Alt + D` or Settings › Developer. It reports the running
  view, mode, theme, workspace, WebView version and IPC counts, and adds
  tabs for unhandled errors and failed loads, DOM/Tauri events, an element
  inspector, a control audit, live context-menu geometry, motion coverage,
  real frame sampling, in-app checks, read-only security facts and
  exportable JSON reports.
- Developer Mode can be hidden from normal Settings navigation and the About
  page, then revealed again with the same shortcut, following the Android
  Developer Options model. Hiding removes the entry points only.
- The Animation Laboratory's hidden Settings-click sequence was retired; the
  lab has one documented entry point in Developer Mode.
- The collapsed explorer became a compact activity bar with independent
  controls: collapse/expand, Explorer, Search, Source Control, Extensions,
  and Settings pinned to the bottom.
- **Editor Settings** became a scope separate from Application Settings, so
  explorer, editor, tab, autosave and formatting preferences no longer share
  a page with account, provider and integration settings.
- Project-wide search across file names and contents, with results opening
  in the editor.
- The editor gained line numbers, active-line highlighting, and a toolbar
  for undo, redo, find, word wrap and review-and-save.
- Context menus measure against the viewport, flip above the anchor when
  there is no room below, shift horizontally and clamp their height with
  internal scrolling, so no action is clipped at a window edge.
- Windows-style auto-hide for the main navigation: hides after inactivity,
  returns at the left edge, stays visible during interaction, supports
  pin/unpin, and the layout follows one shared offset so nothing jumps.
- **Main Navigation Auto-Hide Delay** in Appearance (1, 5, 10, 15 or 20
  seconds, or never; default 3 seconds), applied immediately; a pinned rail
  ignores it.
- **Settings › Sound effects**: a chime when a task completes, fails or is
  stopped, and when a permission request waits, with a switch and a volume
  slider. Each event can use a built-in tone or a file dropped into the
  `sound-effects` folder in app data (`.wav`, `.mp3`, `.ogg`, `.m4a`,
  `.flac`, `.aac`, `.opus`). Settings lists that folder and can open or
  rescan it. Files stay local and are decoded in memory.
- Navigation behaviour is chosen from the runtime operating system, not the
  viewport: Windows uses edge-reveal auto-hide, macOS keeps desktop
  navigation, and Android and iOS use touch navigation. Resizing a desktop
  window never switches it to mobile behaviour.
- Mobile layouts use a floating bottom navigation, an explorer drawer and a
  wrapping composer.
- The motion system was re-enabled, including Settings entrance animations,
  with the reduced-motion path still disabling them.

---

## v0.6.20 — Liquid Glass layout and surface refinement

- Consistent inner spacing on Liquid Glass Settings cards, with descriptions
  and controls kept inside the rounded panel edges.
- Appearance mode notes and Glow choices reflow with the pane width and wrap
  long labels cleanly.
- Nested blur on small controls reduced; larger glass surfaces stay
  translucent, improving contrast while keeping the refraction backdrop.
- Message surfaces stay lightly frosted and the content canvas transparent
  so Liquid Glass reads consistently across the conversation and Settings.

---

## v0.6.19 — Theme and wallpaper fixes

- Fixed Liquid Glass using the blue glass backdrop with Material You's
  component colors. It now has a coordinated light/dark palette, and
  changing wallpaper colors no longer resets a theme preview.
- Removed the reserved scrollbar gutter and hid the Settings panel scrollbar
  while keeping the content scrollable.
- Automatic wallpaper color sampling on Windows and GNOME Linux, refreshed
  while the app is open. Sampling is local and the wallpaper file is not
  saved.
- Local image sampling remains the fallback; an explicit image seed takes
  precedence.

---

## v0.6.18 — Themes, resource monitor, safety

- Three selectable visual styles: Material You + Soft Aero, Material UI, and
  Liquid Glass. The style is saved independently of the appearance modes.
- Material You follows the current wallpaper on Windows and GNOME Linux and
  refreshes while the app is open. Other platforms can sample a selected
  image locally; the image is not saved.
- Application-like theme previews, distinct light and dark thumbnails,
  temporary preview and selection controls, and consistent segmented tabs in
  Appearance, Providers, and About.
- Refined the Material UI palette, Liquid Glass surfaces and text contrast,
  settings scrolling, and composer sizing.
- A desktop-only System Resource Monitor for Windows, Linux and macOS.
  Mobile builds omit its monitoring service and commands; mobile task
  history remains available.
- Sensitive filenames and directories are restricted in filesystem listings,
  and tasks left running after a restart recover as errors without replaying
  requests or tool calls.
- The home screen matches the supplied reference layout with its quick
  actions connected to existing routes.
- Legal and open-source notices and the searchable licence inventory from
  v0.5.9 consolidated.

---

## v0.5.9 — Legal and open source

- **Settings › Legal & Open Source**, with four native sections: Terms,
  Privacy, Third-party and Open source. All four are generated into the
  bundle, so they work with no network access.
- Draft **Terms of Service**, **Privacy Policy** and **Third-Party Services
  & Credits** documents, each with its version, a "Draft — pending legal
  review" status and a change history. The About page links straight to the
  Privacy Policy and Terms.
- **Open Source Licenses**: every distributed package with version,
  ecosystem, resolved licence, declared expression, copyright or author,
  repository and the full licence text on demand. Bounded to 60 rows at a
  time and filterable by licence.
- Licence search fixed: case-insensitive over name, version, licence, author,
  copyright and repository, tolerant of separators and word order —
  `serde json`, `serde-json` and `serde_json` all find `serde_json`; when
  nothing matches, the empty state repeats the query instead of a blank page.
- A deterministic licence generator (`npm run legal:generate`, verified by
  `npm run legal:check`). Development-only and build-only packages are
  excluded, so the inventory lists only software actually shipped.
- Attribution corrected: bundled font licence texts, MPL-2.0 notices, the
  Unicode-3.0 notice for the ICU4X data crates, and an Apache-2.0
  attribution for the Material Icons-derived history glyph.
- Installer metadata corrected: it claimed no cloud model APIs or API keys;
  the app can contact hosted providers when you configure one.
- GitHub-to-Local skill ownership: an app-library skill installed from
  GitHub can be detached to Local after confirmation, without touching its
  files; a Local skill stays editable and no longer receives GitHub updates.
- Version 0.5.9 in the UI, Tauri and Cargo manifests.

---

## v0.5.8 — Major update

- Task Manager from the global right-click menu, with CPU, GPU, memory,
  process I/O and verified descendant-process visibility, including WebView2
  processes when the operating system reports them.
- Console Logs on the same menu, with frontend console output, uncaught
  errors, unhandled rejections and native diagnostics.
- Local JSON diagnostic reports, Rust panic capture, recovery reports after
  an unclean prior shutdown, and clean-session tracking.
- Credential and home-directory redaction.
- Hardened provider/API handling, process identity checks and managed
  process controls.
- Retained the workspace explorer/editor/preview/inspector layout, the
  status bar, appearance modes and the navigation/footer layout.
- Updated account responsibility and third-party AI provider terms guidance.

---

## v0.3.2 — Security fixes

- Hardened provider/API handling with scoped outbound requests, safer
  confirmation paths and stricter command authorization.
- Task Manager and Console Logs added to the global menu, with local JSON
  diagnostic reports, Rust panic capture and prior-session crash detection.
- Credential and home-directory redaction.
- Tracked process list expanded to verified descendants; process identity
  checks reject reused PIDs.
- Updated the in-app terms summary and separated the navigation footer.

---

## v0.3.10 — Workspace and appearance

- Project Files pairs a compact explorer with editor tabs, an inline preview
  and a collapsible inspector.
- A context-aware desktop status bar reports the active project, task,
  provider, terminal and editor position.
- Refreshed Colors follows Light, Dark, Pure dark, System and Custom modes.
- Denser, independently scrolling workspace and task-history panels.

---

## v0.2.53 — Settings and file preview

- Settings uses a dedicated preferences layout for providers, context,
  skills and safety.
- Files shows the explorer and an inline on-disk preview side by side, with
  editor drafts kept separate.
- Automatic workspace context stays off until you explicitly choose files to
  share.
