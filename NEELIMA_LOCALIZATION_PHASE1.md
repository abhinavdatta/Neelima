# Neelima — Localization & AI Language Integration, Phase 1 record

**Delivered:** 2026-12-24 (v2.9.0) · **Status of this document:** architecture record for the delivered Phase 1. It describes what EXISTS in the code and what is deliberately deferred — planned work is always labelled Planned.

This document answers the Phase 1 deliverables checklist (owner localization spec §16): repository assessment, architecture decisions, files created and modified, the localization architecture, the `.nelanguage` schema, the translation backend interfaces, the AI Language Instruction Layer, tests, verification results, known limitations, remaining Phase 1 work, and the recommended Phase 2 plan.

---

## 1. Repository assessment (pre-implementation audit)

Audited on the live working tree (v2.8.2 base, commit `0a900ff`), not from memory or prior reports:

- **Frontend:** Preact 11 function components only (zero class components), TypeScript, design-token driven CSS (`styles.css`, `verde.css`, `themeStyles.css`), no bundler-visible i18n of any kind — `rg -i "i18n|locale|language"` hit only code-language labels (`statusBar.ts` `languageLabel`, editor CodeMirror language packs) and scattered `toLocaleString` usage following the OS locale. No conflicts to absorb; `statusBar.languageLabel` is reused by the tab preview metadata, not by the localization engine.
- **Settings:** single Rust-owned JSON settings file (`src-tauri/src/settings.rs`), validated on save by `validate_settings`, exposed as `ui_settings_get`/`ui_settings_set`; the frontend mirrors the snake_case shape in `ui/src/types.ts`. New language settings follow this exact path (the BUG-0039 lesson is respected: strict validation only where the set is genuinely closed — locale tags are validated by SYNTAX, not by a fixed membership list, so a future legitimate pack can never be rejected).
- **Prompt assembly:** all provider prompts are assembled in Rust, not TypeScript. Coding Mode composes `preamble + skills + context + prior context` and then `TASK: <prompt>` (`agent.rs`, `protocol.rs::preamble`); Study Mode composes a tutor instruction + material + history + `STUDENT QUESTION` (`ui.rs::ui_study_ask`). Both carry `Settings` at the composition point, which made a Rust-side AI Language Instruction Layer the natural integration (no IPC changes, no risk of overwriting user text).
- **Logging:** frontend console/window errors are captured by `ui/src/diagnostics.ts` and written through `ui_diagnostics_log` (`ui.rs`) into `app_log`. No dedupe existed — the deletion-history crash surfaced as dozens of identical lines (fixed this release, BUG-0041).
- **About surface:** About is a sub-tab inside the Settings dialog (`SettingsModal.tsx`), with an internal sub-tab strip (`overview | changelog | shortcuts`). Adding `languages` followed the established sub-tab convention (state union + tablist button + render branch + deep-link cast).

## 2. Architecture decisions

1. **Engine location:** `ui/src/i18n/` — a Preact-free, Tauri-free TypeScript module (raw-loadable by node tests) with one Preact binding file (`react.ts`, the `useLocale` hook). The engine stays out of component code paths it does not need.
2. **Catalog scope:** Phase 1 migrates ONLY the About + Languages surfaces (~70 stable keys). The catalog is the completeness denominator, so the completeness figure every language shows is real coverage of the migrated surface, never a guess about the whole app. English (`en-US`) is the identity table and the guaranteed fallback.
3. **Persistence:** the application language is a Rust setting (`settings.language`, default `en-US`), plus a `localStorage` boot cache so the choice applies before settings hydrate; boot (`App.tsx`) calls `syncLocaleFromSettings(settings.language)` so persisted settings win. Switching from the Languages page saves through the existing `ui_settings_set` flow (Data Controls precedent) and applies immediately.
4. **AI language preferences live in Rust settings too** (`settings.ai_language`): the three response modes, the preferred response language, the independent translation toggles and the display preference. The Instruction Layer runs where prompts are already composed (Rust), so no prompt text ever travels to the frontend and back.
5. **Instruction placement is app-owned:** Coding Mode inserts the language block in the region BEFORE the task separator (never inside `TASK:`); Study Mode inserts it right after the tutor instruction (never over the question or the material). The block is self-contained, provider-agnostic prose; it does not touch user-defined system instructions, skills or prior context.
6. **Detection is conservative:** script-range detection only (Devanagari, Arabic, Cyrillic, kana, CJK ideographs, Hangul, Hebrew, Thai, with kana winning Japanese over Chinese). Latin-script languages are deliberately NOT guessed — an undetectable message produces NO instruction, preserving today's behaviour byte-for-byte (the least disruptive default; Match My Message is the factory default for the same reason).
7. **`.nelanguage` contracts are pure functions** over a plain file-list abstraction (path + bytes), so the exact validators Phase 2's zip reader will call are frozen and tested now, without adding a zip dependency in Phase 1 (no new dependencies rule).
8. **Translation backends are contracts only in Phase 1** (`ui/src/i18n/translation.ts`): one interface, three categories (cloud/local), four routing preferences, and an explicit consent guard (`routingAllows`) that makes a local-only preference structurally unable to route to a cloud backend. No network or model call exists — Phase 3 implements the adapters against these frozen contracts.
9. **Honesty in UI states:** the Languages page shows "Planned for Phase 2"/"arrives in Phase 3" labels on the disabled Create/Update pack buttons and the translation section — nothing is presented as complete that is not.

## 3. Files created

| File | Purpose |
| --- | --- |
| `ui/src/i18n/catalog.ts` | Stable string catalog (English source of truth) for the migrated surfaces |
| `ui/src/i18n/locales.ts` | Ten bundled locale tables (en-US identity + 9 real translations) |
| `ui/src/i18n/index.ts` | Engine: registry, lookup + fallback, interpolation, one/other pluralization, Intl number/date formatting, completeness, RTL resolution, switching + subscribers, tag syntax contract |
| `ui/src/i18n/react.ts` | `useLocale()` hook (the only Preact binding) |
| `ui/src/i18n/languagePack.ts` | `.nelanguage` schema + security contracts (manifest validation, path safety, size/file caps, executable rejection, compatibility) |
| `ui/src/i18n/translation.ts` | Translation backend interface + routing policy + consent guard (contracts only) |
| `ui/src/components/LanguagesPane.tsx` | About → Languages page (picker, installed table, pack entry points, AI response-language modes) |
| `ui/src/tabPreview.ts` | Tab hover preview metadata builder (English facts, no file text) |
| `ui/src/i18n/*` tests + `ui/src/components/…` | see §8 tests |
| `src-tauri/src/ai_language.rs` | AI Language Instruction Layer: detection, response-language resolution, instruction text, task block |
| `src-tauri/src/diag_dedupe.rs` | Pure log-burst collapse logic (BUG-0041 follow-up) |
| `scripts/build_mirror_290.py` | Standalone mirror crate builder for the sandbox Rust verification |
| `NEELIMA_LOCALIZATION_PHASE1.md` | This document |

## 4. Files modified

| File | Change |
| --- | --- |
| `src-tauri/src/settings.rs` | `language` + `ai_language` settings (struct, defaults, lenient enum deserializers, `is_valid_locale_tag`, validator checks, 5 new tests) |
| `src-tauri/src/agent.rs` | Coding Mode first message carries the language block in the app-owned region |
| `src-tauri/src/ui.rs` | Study ask carries the language block after the tutor instruction; `ui_diagnostics_log` dedupes bursts |
| `src-tauri/src/datacontrols.rs` | `DeletionRecord::errors` always serialized (BUG-0041) |
| `src-tauri/src/lib.rs` | `ai_language`, `diag_dedupe` modules registered |
| `ui/src/types.ts` | `language` + `ai_language` mirrored on the `Settings` interface |
| `ui/src/App.tsx` | boot syncs the persisted language into the engine |
| `ui/src/components/SettingsModal.tsx` | About gains the Languages sub-tab (+ i18n head/tabs + direction), deep-link cast extended |
| `ui/src/components/DataControlsPane.tsx` | BUG-0041 guards + BUG-0042 export flag |
| `ui/src/editorTabs.ts`, `ui/src/components/ui/EditorTabs.tsx`, `ui/src/components/FileTree.tsx`, `ui/src/workspace.css` | BUG-0044 metadata preview card |
| `ui/src/chat-remake.css`, `ui/src/styles.css`, `ui/src/verde.css`, `ui/src/rich/rich.css`, `ui/src/study/study.css` | owner border rule completion + modal CSS scoping (BUG-0043) |
| `ui/package.json` (test:ui), version manifests, `CHANGELOG.md`, `releases.generated.ts`, legal inventory | release plumbing (34 releases) |

## 5. Localization architecture

- **Lookup chain:** active locale table → `en-US` table → the key itself. A missing string never renders blank.
- **Interpolation:** `{name}` placeholders; unknown placeholders are left intact.
- **Pluralization:** `key@one` / `key@other` resolution with the count injected as a parameter. Languages with richer CLDR plural categories (e.g. Arabic zero/one/two/few/many) currently resolve one/other — recorded as a limitation and a Phase 2 upgrade.
- **Formatting:** `formatNumber`/`formatDate` through `Intl` with the active locale.
- **Completeness:** translated catalog keys / total catalog keys, per locale, shown on the Languages page. Every bundled table covers 100% of the migrated catalog (enforced by a test), and the catalog is exactly the migrated surface — the number is honest by construction.
- **RTL:** `dirFor(tag)` returns `rtl` for Arabic (and by convention for he/fa/ur), the engine exposes `isRtl()`, and the migrated surfaces (About + Languages) apply `dir` on their container. Whole-application RTL is deferred (see §10).
- **Switching:** `setLocale` validates the tag against the bundled registry, persists to `localStorage`, notifies subscribers; components subscribed via `useLocale` re-render. Only bundled tags are accepted in Phase 1; custom packs arrive with Phase 2.

## 6. `.nelanguage` format (Phase 1 schema + security contracts)

```
Example.nelanguage          (zip archive — the reader is Phase 2)
├── manifest.json           (required)
├── translations/<locale>.json   (required, locale = manifest.locale)
├── preview.png             (optional)
└── LICENSE.txt             (optional)
```

Manifest fields (strict schema — unknown/missing required fields are errors): `id` (3–64 chars, letters/digits/dots/dashes/underscores), `name` (≤80), `author` (≤80), `locale` (BCP-47 syntax), `packVersion` (numeric dotted), `translationFormatVersion` (must equal 1 today), `minNeelimaVersion` (dotted), optional `description` (≤400).

Security contracts enforced by `validatePackEntries` (pure, tested): archive paths must be relative, forward-slash, no drive letters, no empty/`.`/`..` segments; no duplicates; ≤64 files; ≤2 MiB total; ≤1 MiB per file; forbidden extensions (binaries, scripts, WASM, JAR) rejected as "executable content"; required files must exist. `checkPackCompatibility` checks the format version and the minimum Neelima version. Phase 2 will drive these same validators from a real zip reader and add installation, OS file associations and import notifications.

## 7. AI Language Instruction Layer

- `detect_language(text)` — script-range tally; ≥3 characters of a script; kana beats ideographs for Japanese; Latin scripts return None.
- `response_language(mode, app_language, preferred, detected)` — MatchMessage→detected (None ⇒ no instruction), ApplicationLanguage→app language, Preferred→preferred.
- `instruction_text(tag)` — provider-agnostic block: respond naturally in `<Language> (<tag>)`; preserve programming syntax, do not translate identifiers, preserve file paths/URLs/LaTeX/JSON/structured output and tool-call formats; maintain technical accuracy.
- Integration: `agent.rs` appends `task_language_block(...)` before the task separator; `ui.rs::ui_study_ask` appends it after the tutor instruction. Language packs are translation resources — they are never model training data and nothing in the layer claims to fine-tune a model.

## 8. Tests added

| Suite | Coverage |
| --- | --- |
| `ui/tests/i18n-engine.test.js` (10) | registry, lookup+fallback, interpolation, plurals, full-catalog completeness for all ten locales, switch+reject, subscribers, RTL, tag contract, Intl formatting, boot sync |
| `ui/tests/language-pack.test.js` (9) | manifest schema, format-version rejection, malformed JSON, path traversal, executable rejection, required files, caps/duplicates, compatibility + version ordering |
| `ui/tests/translation-router.test.js` (4) | routing order per preference, consent guard, availability fallback, honest unavailability, local-only never picks cloud |
| `ui/tests/languages-page-jsdom.test.js` (5) | picker render/completeness/RTL badge, search + apply (persists `settings.language`, engine switches, page re-renders in Hindi), three AI modes persist immediately, pack entry points honest, About wiring + boot sync |
| `ui/tests/data-logs-jsdom.test.js` (+2) | BUG-0041 history render with missing fields; BUG-0042 export selection state machine |
| `ui/tests/tab-preview.test.js` (6) | metadata facts (BUG-0044) |
| `ui/tests/owner-rule-css.test.js` (4) | border-rule completion + modal CSS scoping (BUG-0043) |
| `src-tauri/src/settings.rs` (+5 Rust) | language defaults for old files, round trip, lenient enum loads, tag validation, save rejection |
| `src-tauri/src/ai_language.rs` (8 Rust) | names, display names, script detection, Latin non-detection, mode routing, instruction text, task block |
| `src-tauri/src/diag_dedupe.rs` (6 Rust) | write/suppress/milestone/burst-summary/window-elapsed |
| Mirror crate (`scripts/build_mirror_290.py`) | 21/21 — all Rust logic above compiled standalone (serde + serde_json offline) incl. a negative control proving the old `DeletionRecord` shape omitted `errors` |

## 9. Verification results (2026-12-24, this tree)

- `npm run test:ui`: **861 tests, 861 pass** (with the Rust toolchain on PATH for the legal-inventory probe; the probe itself requires `cargo metadata`).
- `tsc --noEmit`: clean. `vite build`: green (942 ms; pre-existing chunk-size advisory).
- Mirror crate `cargo test --offline`: **21/21 pass** — full `cargo test` on the Tauri lib remains impossible in this sandbox (GTK/webkit deps); the owner should run `npm run test:rust`.
- `changelog:generate` + `changelog:check`: green, 34 releases. Legal inventory regenerated after the manifest bump (`npm run legal:generate`).
- Adapters (83) and extension (25) suites: green.

## 10. Known limitations

1. **Migrated surfaces only:** Main Chat, Coding Mode, Study Mode, Settings (other tabs), Tasks, permission dialogs, context menus, notifications, onboarding, installer and error messages remain English. The engine + catalog exist; their migration is the Phase 5 work.
2. **Plural categories:** one/other only; CLDR category resolution (needed for Arabic, Polish, …) is deferred.
3. **Whole-app RTL:** direction is applied on the migrated surfaces only; full RTL layout audit is deferred.
4. **Pack installation:** the `.nelanguage` validators run today (drag a manifest JSON onto Import to see the report), but installing a pack — and reading real zip archives — is Phase 2. The disabled Create/Update buttons are labelled as planned.
5. **Translation execution:** the backend contracts and routing policy exist; no adapter performs a translation yet (Phase 3). The Languages page says so on the translation section.
6. **Detection:** script-based only; Latin-script languages are never guessed (by design), so Match My Message keeps today's behaviour for them.

## 11. Remaining Phase 1 work

None planned for this release — the Phase 1 DoD items (Languages page under About, functional foundation, bundled registration, English fallback, persisted preferences, three response modes represented and integrated where implemented, backend interfaces established, security contracts established, tests passing, existing functionality intact) are delivered; the deliberately deferred items are Phase 2+ work, not open Phase 1 gaps. If the owner wants any of the §10 limitations pulled into Phase 1 (especially full-app RTL or a wider migrated surface), that is a new directive.

## 12. Recommended Phase 2 plan

1. **Pack import/export end-to-end:** zip reader driving the frozen validators (no path re-implementation), installation into the app-data language-packs directory, per-pack removal (custom packs only), file association + single-instance handoff, and the import notification flow.
2. **Pack UX:** compatibility report in the import dialog (the validator already produces it), completeness computed from the actual translations file, pack update/upgrade check.
3. **Plural upgrade:** CLDR plural category resolution behind `tPlural`, locale data generated from CLDR at build time (data-only, no new runtime dependencies).
4. **RTL audit:** run the full app under `ar-SA` and fix layout assumptions surfaced by the direction attribute; extend `dirFor` for custom packs declared RTL.
5. **Test target:** zip-level security tests (real traversal payloads, zip-bomb caps), installer smoke for file associations.
