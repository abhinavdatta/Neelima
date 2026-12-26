# Neelima — Localization Phases 2–8 + translate-home remake delivery report

**Date:** 2026-12-25 · **Version:** 2.11.0 · **Base:** the delivered v2.10.0
source (`neelima-source-2.10.0-translation-engine-loc-3-4-2026-12-25.zip`).
Follows the programme rules: verified versus reported is separated; nothing is
claimed beyond what was run.

## 0. The owner's report and what it maps to

| Owner report | Root cause found | Fix in this increment |
| --- | --- | --- |
| "when i select a language it actually does not apply for the entire app but only changes in the language section" | The Phase 1 catalog covered only About + Languages (~71 keys); every other surface kept hardcoded English. This was the planned Phase 5 gap. | Phase 5 migration: catalog to 625 keys, all major surfaces migrated, the App root re-renders the whole tree on locale switch. |
| "the new sections does not follow the design rules of the app" | The Languages pane used mostly shared primitives but the Translation tab was a separate Settings rail with its own styling and the pane missed the shared group/card treatment in places. | The whole Languages suite now rides the shared settings primitives (`settings-group`, `settings-group-head`, `field-row`, `dc-input`, `dc-table`, `dc-badge`, `dc-check`, `btn-yes`/`btn-quiet`, `btn-row`, `field-hint`/`field-warn`) — the same rules as the rest of Settings: full borders everywhere, no left-edge accent marks (the standing owner border rule). |
| "move the translation section to the language section … remake the entire translate tab (make sure to move it to the languages tab first)" | The Translation tab was a Settings rail tab with settings only — no actual translator. | Removed from the rail; rebuilt inside About → Languages as a localized engine section **plus** a working translator tool on the Phase 3 engine. Old deep links land on About → Languages. |
| "complete other phases which i gave you before for the languages" | Phases 5–8 open; Phase 2 installation and Phase 4 composer surface open on this lineage. | Phase 5 (app-wide migration), Phase 2 completion (real pack install + OS association + handoff), Phase 4 completion (composer override), Phase 6 (extension language integration), Phase 7 (translation editor), Phase 8 (regression + docs) — details below. |

## 1. What was delivered

### LOC-5 — application-wide migration (Phase 5)

| Piece | Where | State |
| --- | --- | --- |
| Catalog 71 → 625 stable keys, namespaced by surface | `ui/src/i18n/catalog.ts` | Implemented; every key carries exact current-UI English wording |
| Shell migration: App, TitleBar, Sidebar, ModeSelection, StatusBar, Composer, Chat, TasksPane, ExecutionHistory, SearchPane, ConsoleLogsPane, BootFailure, BackgroundCodingNotice, SettingsModal rail + tab chrome | components | 670 `t()` call sites, zero dangling keys (script-audited); Migration used an exact-match script (only strings identical to a catalog entry were replaced — dynamic/template strings untouched) |
| Whole-app re-render on language switch | `App.tsx` root `useLocale()` | Implemented — one subscription re-renders the shell; components need no per-component hooks |
| RTL | `App.tsx` document direction effect | Implemented for `ar-SA` (and any RTL pack); code editors and terminal keep LTR (their surfaces set direction independently) |
| Nine complete locale tables | `ui/src/i18n/tables/<tag>.ts` | 625 keys × 9 languages (hi, es, fr, de, ja, zh-CN, pt-BR, ru, ar); the engine test's per-locale 100 % coverage passes. **Quality is machine-assisted, unreviewed** — completeness reporting stays honest and the Phase 7 editor is the correction tool |
| Deferred surfaces (honest) | MotionLab, Developer diagnostics deep panels, ShotEditor, Study Mode deep surfaces | English fallback this increment; fully usable; listed here so nobody assumes full-app 100 % |

### Translate-home remake (owner ask)

| Piece | Where | State |
| --- | --- | --- |
| Settings → Translation rail tab removed | `SettingsModal.tsx` | Implemented — panel body moved; deep links `tab: "translation"` redirect to About → Languages |
| Localized engine settings in About → Languages | `LanguagesPane.tsx` (TranslationEngineSection) | Same fields and Rust contract (routing, consent, local/cloud providers, cache, timeout, probe); every label from the catalog |
| Translate tool | `LanguagesPane.tsx` (TranslateToolSection) | Implemented — text input, target language (bundled + pack locales), translate/cancel via `ui_translate`, original/translated/both views, cache badge, character count, copy; protected-content guarantees are the Phase 3 engine's (unchanged) |

### LOC-2 completion — real .nelanguage installation

| Piece | Where | State |
| --- | --- | --- |
| Pack installer | `src-tauri/src/language_packs.rs` (Tauri-free core) | Implemented — zip parse, size/file-count caps, path-traversal rejection, executable-content rejection (PE/ELF/Mach-O/WASM magic + script extensions), strict manifest (camelCase schema shared with the frontend validator), locale-tag validation shared with settings, staged-then-atomic install, locale replace after validation, remove by id, export builder |
| Commands | `ui.rs` | `ui_language_pack_install`, `ui_language_packs_list`, `ui_language_pack_read`, `ui_language_pack_remove`, `ui_language_pack_export`, `ui_language_pack_pending` — all `guard(webview)` label-checked; install/export log locale + byte counts only, never content |
| OS file association | `tauri.conf.json` bundle | `.nelanguage` association in the NSIS bundle |
| OS handoff | `lib.rs` | Single-instance callback + deferred first-instance check forward `.nelanguage` argv paths through the same validator; results are queued (`PendingPacks`) and broadcast (`nelanguage-installed`) |
| UI | `LanguagesPane.tsx` | Import → real install → report card with **Apply now / Later**; installed packs listed with Apply / Remove (explicit ConfirmDialog, honest confirm text); pack locales load into the engine and become selectable; pack tags render with the Language pack badge and honest completeness |

### LOC-4 completion — composer override surface

| Piece | Where | State |
| --- | --- | --- |
| Composer control | `Composer.tsx` | "AI reply language for this message" capsule menu: Automatic (saved preferences) + bundled locales + installed pack locales; never persisted |
| Plumbing | `tauri.ts` → `ui_task_start` / `ui_task_continue` → `AgentInput.language_override` → `ai_language::task_language_block_with_override` | Implemented; invalid/empty tags normalize to None at the command layer; with no override the block is byte-identical to v2.10.0 (the override API's own tests still pin this) |
| Scope note | Study ask path | Keeps saved preferences this increment (the composer surface is the Coding path); documented as remaining work |

### LOC-7 — translation editor + custom packs (Phase 7)

| Piece | Where | State |
| --- | --- | --- |
| Editor | `LanguagesPane.tsx` (TranslationEditorSection) | Select language (bundled or pack); all 625 keys with English source; search by key/text; filters all/untranslated/incomplete; per-entry draft edits with per-entry revert; explicit Save draft (localStorage `neelima.langdrafts.<tag>`); reset language to bundled behind ConfirmDialog; placeholder-integrity check per entry ({name}-style tokens must survive); empty-translation hint |
| Machine-assisted suggestions | via `cmd.translateText` | Per-entry Suggest → provider named, Accept/Reject individually; respects the configured routing/consent (the engine refuses cloud without consent, local-only never touches cloud) |
| Live preview | `i18n/index.ts` draft overlay | Session-only overlay (`setDraftPreview`/`clearDraftPreview`), applied per tag, cleared when the editor unmounts; never persisted |
| Export | `ui_language_pack_export` | Builds a real `.nelanguage` (manifest + `translations/<locale>.json` + license note) through the shared save dialog; re-import round-trips through the installer (mirror test pins the round trip) |

### LOC-6 — browser extension language integration (Phase 6)

| Piece | Where | State |
| --- | --- | --- |
| `language.get` bridge operation | `native_host.rs` | Read-only policy snapshot (interface language + AI response-language block + a per-message-override note). **No `language.set` exists by design** — a compromised browser profile can read the policy but never write app settings |
| Popup language section | `popup/index.html` + `main.js` | Localized (app-language-following) section: assistance toggle (extension-local), app language, response mode, preferred language; stale-marked cached policy when the app is unreachable |
| Localized extension UI | `browser-extension/i18n.js` | Ten languages, key-complete per language (test-pinned); language resolution: app policy → browser language → English |
| Tests | `browser-extension/tests/language-policy.test.js` | 5 tests: dictionary completeness, resolution, native round trip + cache, stale fallback, assistance-is-local (no write path) |
| Honest limits | — | In-page response translation inside third-party provider sites is NOT implemented this increment (documented; the relayed-conversation path answers in the user's language via the app's AI Language Instruction Layer); capability detection and provider-specific in-page adapters remain future work per the Phase 6 spec |

### LOC-8 — final validation (Phase 8)

| Check | Result | Where run |
| --- | --- | --- |
| Full UI suite | **871/871 pass** with cargo available; **870/871** without cargo on PATH — the single failure is `legal-inventory` "regeneration no-op" because the check shells `cargo metadata` (environmental, verified passing with cargo: 10/10) | Sandbox |
| Extension suite | **30/30** (25 prior + 5 new) | Sandbox |
| Mirror crate | **36/36** (27 translation + 4 override + 5 pack tests), including install/list/read/remove round trip, traversal + executable + oversized rejections, bad-manifest rejections, export round trip | Sandbox (`scripts/mirror-check`) |
| `tsc --noEmit` + `vite build` | Green | Sandbox |
| `changelog:check` | Green (36 releases) | Sandbox |
| Legal inventory regenerated | `legal:generate` + `legal:check` green with cargo | Sandbox |
| `npm run test:rust` | **Not run** — the sandbox cannot build the Tauri lib (new `language_packs.rs`, `ui.rs`, `agent.rs`, `native_host.rs` code is owner-verify) | Owner, Windows |
| Double-click import scenario | **Not run** — needs Windows | Owner |
| Real Ollama / LM Studio / cloud translation round trips | **Not run** | Owner |
| Installed-pack apply/restart persistence in the running app | **Not run** | Owner |
| Version bump | 2.10.0 → 2.11.0 in Cargo.toml, tauri.conf.json, ui/package.json, Cargo.lock, ui/package-lock.json; CHANGELOG entry; changelog + legal inventory regenerated | Done |

## 2. The version question (owner, answered)

Versions track **delivered batches**, not phase numbers: v2.9.0 = Phase 1 +
the bugfix batch, v2.10.0 = Phase 3 + 4 core, and this increment ships
Phase 2-completion + 4-completion + 5 + 6 + 7 + 8 together as **v2.11.0**. If
phases had shipped one at a time, each would have taken one minor bump
(2.10.0 → 2.11.0 → …). There is no automatic "one phase = one version" rule in
the spec; the changelog and manifests move once per delivery.

## 3. Files changed (summary)

- `ui/src/i18n/`: `catalog.ts` (625 keys), `index.ts` (installed-pack registry,
  draft preview, pack-aware setLocale/completeness), `locales.ts` (aggregator),
  new `tables/types.ts` + `tables/<9 locales>.ts`
- `ui/src/components/`: `LanguagesPane.tsx` (remade: languages, packs, engine,
  translator tool, editor), `SettingsModal.tsx` (rail localized, Translation tab
  removed, deep-link redirect, version fallback), Composer (reply-language menu),
  13 migrated shell components
- `ui/src/tauri.ts`: pack commands + languageOverride params
- `ui/src/App.tsx`: root locale subscription + RTL effect
- `src-tauri/src/`: new `language_packs.rs`; `ui.rs` (6 pack commands +
  languageOverride params), `agent.rs` (override plumbed), `native_host.rs`
  (`language.get`), `lib.rs` (module, commands, OS handoff, PendingPacks),
  `commands_data.rs` (shared save-dialog helper)
- `src-tauri/tauri.conf.json`: file association + version
- `browser-extension/`: `i18n.js` (new), `background.js` (language handlers),
  popup language section, tests/language-policy.test.js (new)
- Tests updated: i18n-engine, languages-page-jsdom, translation-settings-jsdom
  (ported to the new location), themeStyle, aurora-css, developer-access,
  study-workspace (version pins), study-stopwatch, changelog-data (36 releases)
- Docs: `NEELIMA_ROADMAP.md` (§15.1), `NEELIMA_WORK_DONE_LOG.md` (2026-12-25
  entry), `CHANGELOG.md` (v2.11.0), this report

## 4. Remaining limitations (stated, not hidden)

1. Bundled non-English tables are machine-assisted and unreviewed; the
   Languages page shows per-locale completeness honestly and the editor is the
   correction path. No claim of professional translation quality.
2. MotionLab, Developer diagnostics deep panels, ShotEditor and Study deep
   surfaces keep English fallback this increment.
3. `translate_outgoing_responses` display in the live chat stream is still not
   wired (engine + settings ready; the chat integration is future work).
4. In-page browser response translation and provider capability detection are
   not implemented; the extension integrates policy + UX only.
5. `npm run test:rust`, the Windows double-click scenario and real provider
   round trips remain owner verifications (listed above).
6. The Study ask path keeps saved language preferences (no per-message override
   there yet).
