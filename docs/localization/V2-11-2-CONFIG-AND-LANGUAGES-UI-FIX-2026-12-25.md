# v2.11.2 — build fix (BUG-0046) + Languages UI design-rule repair (BUG-0047)

**Date:** 2026-12-25 · **Lineage:** v2.11.1 → v2.11.2 (per-batch version policy;
the next feature batch would be v2.12.0). This report is appended to the
localization programme record; it does not rewrite any earlier report.

## 1. Trigger

Two owner reports on 2026-12-25, quoting verbatim:

1. "this appears every time when i try to run cargo run and doesnt open the
   app" — `cargo run` aborts at `src-tauri\build.rs:5:60` with
   `failed to run tauri-build: invalid type: string "nelanguage", expected a
   sequence` (build blocker, BUG-0046).
2. "the translation page in the app does not follow the app's design rules if
   possible please fix it too" — repeated from the earlier acceptance feedback
   (BUG-0047).

## 2. BUG-0046 — root cause and fix

- The v2.11.0 file association wrote `"ext": "nelanguage"` (bare string).
- Pinned toolchain: tauri-build 2.8.1 → tauri-utils 2.11.1.
  `FileAssociation` declares `ext: Vec<AssociationExt>` (a sequence);
  verified against the pinned crate source (`config.rs:1502`,
  `deny_unknown_fields`, `AssociationExt` deserializes from a string).
- Therefore the config failed to deserialize inside `tauri_build::try_build`
  and every `cargo run`/`tauri build` aborted before compilation.
- Why it slipped through: the sandbox cannot build the Tauri lib, so the
  config was never parsed by the real schema in any prior verification pass.
- Fix: `"ext": ["nelanguage"]` — the array form accepted by the pinned struct
  (each entry deserializes through `AssociationExt`, which also strips a
  leading dot). All other fields already matched. JSON re-validated. The same
  defect was found and fixed in the parallel audit trees (`work/neelima-300`,
  `work/neelima-patch`).

## 3. BUG-0047 — audit findings and fix

A class-by-class audit of `About → Languages` (`LanguagesPane.tsx`) against
`DESIGN.md` and `DESIGN_ENFORCEMENT.md` found classes shipped with zero CSS
rules anywhere in the app:

| Class | Symptom before the fix |
|---|---|
| `.visually-hidden` | screen-reader-only table headers rendered as visible stray text (Languages editor and Data Controls tables) |
| `.field-hint` | hint paragraphs rendered as plain body copy |
| `.field-warn` | consent/error warnings rendered without the `--v-warn` semantic colour |
| `.btn-row` | button clusters without the shared flex/gap layout |
| `.translate-input` | textarea had no sizing/resize behaviour beyond the bare input rule |
| `.translate-result` | result card had no surface step, hairline or radius |
| `.translate-text` | output text fell back to browser-default `<pre>` styling |
| `.langedit-source` | English source column rendered unstyled |
| `.langedit-suggest` / `.langedit-suggest-text` | suggestion block rendered raw |
| `.btn-quiet.active` | editor filters and the Both/Translated toggle showed no visible selected state |

Fix: all rules implemented, canonical `--v-*` tokens only. The result card
and suggestion block reuse the pane's own `.lang-pack-report` pattern
(surface-2 step, 1 px `--v-line` hairline, `--v-r-sm` radius); output text
keeps `white-space: pre-wrap` in the body text role (Inter, `--v-ink-2`);
selected quiet toggles use the `DESIGN.md` §7 selected treatment (mint
background, mint-line border, accent-deep text). No emoji, no raw hex, no new
tokens, no other surfaces touched (Rule 14).

## 4. Verification (this sandbox, no Rust toolchain)

| Check | Result |
|---|---|
| Class coverage re-scan (all pane classes) | every class now has rules |
| `tsc --noEmit` + production build (`vite build`) | green |
| Ten localization + design-guard test files | 62/62 |
| Full UI suite (`npm run test:ui`) | 875/876 — single failure is the documented environmental case (`legal-inventory` no-op probe shells `cargo metadata`; no cargo here) |
| `changelog:generate` + `changelog:check` | ok — 38 released entries |
| Version pins (`study-workspace`, `changelog-data`) | 18/18 after the 2.11.2 bump |
| Manifests | 2.11.2 consistent across `Cargo.toml`, `tauri.conf.json`, `ui/package.json`, both lockfiles, legal inventory app entry |

Rust-side acceptance is the owner's (Windows): `cargo run` must reach a full
build and launch; then the Languages page gets a visual pass in Dark and
Light, and the Phase 2 double-click import flow can finally be accepted on
the fixed build.

## 5. Register and records

- `BUG-0046`, `BUG-0047` appended to `BUG_REPORT.md` (Fixed; owner-side
  acceptance outstanding).
- `CHANGELOG.md` v2.11.2 entry appended; `ui/src/changelog/releases.generated.ts`
  regenerated (38 releases).
- The consolidated phases report (`PHASES-REPORT-2026-12-25.md`) stays
  authoritative for the eight-phase programme; this file records only the
  v2.11.2 fix batch.
