# Phase 3S-1 — Skill Manifest Origin and Shared Manager

**Status:** implemented, awaiting review. Not accepted.
**Date:** 2026-11-18
**Scope:** only 3S-1, against the approved baseline (ten decisions) and clarifications A–E in
`docs/PHASE3S-SKILLS-ARCHITECTURE-AUDIT.md`. No local create/save (3S-2), no `/` picker or
continuation skills (3S-3), no AI authoring (3S-4), no detach/export (3S-5), no native
acceptance (3S-6).

## 1. What this checkpoint had to prove

1. A manifest can record provenance (`github`, `local`, `unknown`) without breaking existing
   installations.
2. Legacy manifests are inferred conservatively: valid GitHub provenance stays GitHub; empty or
   malformed `source_repo` becomes `unknown` — never silently local, never silently updatable.
3. Update checking is refused server-side for anything that is not a GitHub skill, before any
   network call.
4. Settings → Skills and Marketplace present the same origin-aware rows from one implementation.
5. Existing install, update, edit-preservation, staging/backup and validation behavior is
   unchanged.

## 2. Backend changes (`src-tauri/src/skills.rs`, `src-tauri/src/ui.rs`)

### Manifest v2

`Manifest` gained four fields, all with serde defaults so a v1 file still deserializes:

| Field | Type | Meaning |
|---|---|---|
| `schema` | u32 | Written as `2` on install/update; absent/`0` is reported as `1` |
| `origin` | `Option<String>` | `"github"` or `"local"`, written by the backend only |
| `installed_at` | `Option<u64>` | ms timestamp; preserved across updates |
| `updated_at` | `Option<u64>` | ms timestamp of the last install/update |

`managed_hashes`, `enabled`, source coordinates and license are unchanged.

### Origin resolution

- New `SkillOrigin { Github, Local, Unknown }`; parsing is tolerant: an unrecognised declared
  value becomes `unknown` instead of failing the whole library listing.
- `effective_origin(declared, source_repo)`:
  - declared `github`/`local` wins;
  - no declared origin (v1): GitHub **only** if `https://github.com/{source_repo}` parses through
    the existing `parse_repo` allow-list;
  - otherwise `unknown`. A legacy manifest can never be inferred as `local`.
- `installed()` now returns `origin`, `schema`, `installed_at`, `updated_at`, `can_update` and
  `update_blocked_reason`. `can_update` is true only for `github`.

### Update gating

- New `ensure_updatable(&InstalledSkill)` returns the row's blocked reason.
- `ui_skill_update_preview` calls it immediately after finding the skill and **before**
  `skills::preview`, so a local or unknown skill performs no GitHub request.
- This is enforcement, not presentation: hiding the button is not the boundary.

### Writing

- `install_downloaded` writes `schema: 2`, `origin: "github"`, `installed_at` (kept from the old
  manifest when present), `updated_at: now`, plus the existing preserved `enabled` flag.
- Staging → backup → rename, upstream-hash preservation, symlink/size/path validation and the
  GitHub-only `parse_repo` allow-list are untouched.
- **Lazy migration:** loading and listing never write. A v1 manifest stays on disk as-is until an
  explicit install/update rewrites it (decision 10).

## 3. Frontend changes

- **`ui/src/skills.ts`** (new): shared `Skill` type plus pure helpers —
  `skillOrigin`, `skillOriginLabel`, `skillLocationLabel`, `skillSourceLine`, and
  `skillCanCheckUpdate`, which requires **both** the backend's `can_update` and a declared
  `github` origin. Missing provenance from an older backend reads as `unknown`, not GitHub and
  not local.
- **`ui/src/components/SkillRow.tsx`** (new): one installed-skill row used by both managers.
  It renders the name, an origin badge for non-GitHub skills, the source line, the preserved-edits
  warning, Enabled/Inspect/Uninstall, and (Marketplace only) Reveal. “Check update” is rendered
  only when `skillCanCheckUpdate` is true, so local/unknown rows have no update control at all.
- **Settings → Skills** (`SkillsPanel.tsx`) and **Marketplace** (`MarketplacePane.tsx`) now render
  `SkillRow` and keep their existing filters, import/preview flow, inspect and confirm dialogs.
  The duplicate row markup and duplicated `Skill` type are gone; the panels keep their distinct
  surrounding features.
- **`ui/src/styles.css`**: two small rules — an inline title row (`.installed-skill-title`) and
  badge sizing (`.skill-origin-chip`). No color or layout system change; existing `.chip` and
  `.installed-skill*` rules are reused.

## 4. Files changed

| File | Change |
|---|---|
| `src-tauri/src/skills.rs` | Manifest v2, origin resolution, row fields, `ensure_updatable`, install write, 2 tests + assertions |
| `src-tauri/src/ui.rs` | `ui_skill_update_preview` refuses non-GitHub skills before fetching |
| `ui/src/skills.ts` | New shared model and provenance helpers |
| `ui/src/components/SkillRow.tsx` | New shared row component |
| `ui/src/components/SkillsPanel.tsx` | Uses `SkillRow` and the shared type |
| `ui/src/components/MarketplacePane.tsx` | Uses `SkillRow` and the shared type |
| `ui/src/styles.css` | Title row and badge sizing |
| `ui/tests/skills-model.test.js` | New: provenance/update-policy unit tests |
| `ui/tests/settings-jsdom.test.js` | New Settings provenance test; existing fixtures given origin data |
| `package.json` | `test:ui` includes the new model test |
| `docs/PHASE3S-SKILLS-ARCHITECTURE-AUDIT.md` | Approved decisions and clarifications A–E folded in (prior step) |
| `NEELIMA_PROJECT_LOG_2026-10-20.md` | Checkpoint entry appended |
| `docs/PHASE3S-1-MANIFEST-AND-SHARED-MANAGER.md` | This report |

No dependency, capability, permission, settings, installer, provider or workspace-confinement
file changed.

## 5. Tests and builds

| Check | Command | Result |
|---|---|---|
| Focused skills Rust tests | `node scripts/test-rust.mjs --lib skills::tests` | **9 passed, 0 failed** (7 existing + 2 new) |
| Full Rust suite (sanctioned runner) | `node scripts/test-rust.mjs` | **exit 0**; library **360/360** (+2), workspace total **436 passed, 0 failed** |
| UI suite | `npm run test:ui` | **402/402 passed, exit 0** |
| TypeScript | part of `npm run build` (`tsc --noEmit && vite build`) | **exit 0** |
| Vite production build | `cd ui && npm run build` | **exit 0**, built in 5.75 s |

New tests:

- `legacy_manifests_infer_github_only_from_valid_provenance` — `acme/demo` → `github`/updatable;
  `""`, `not a repo`, `acme/demo/extra`, `..` → `unknown`/not updatable; reported schema is `1`.
- `declared_local_or_unrecognised_origins_never_allow_updates` — declared `local` blocks with a
  local-skills reason; an unrecognised declared origin is `unknown`, even when `source_repo` is a
  valid GitHub pair.
- Existing install test now also asserts the written manifest is schema 2, `origin: github`,
  timestamped, and that the listed row reports `can_update`.
- UI: GitHub row has no badge and offers “Check update”; local row shows the “Local” badge, the
  local source line, and **no** update control; an `unknown` row that carries a stale
  `can_update: true` still shows “Unknown source” and no update control.

Logs: `.tmp/3s1/test-rust.log`, `.tmp/3s1/test-ui.log`, `.tmp/3s1/build.log`,
`.tmp/3s1/changed-files.txt`.

### Not run (deliberately)

- Tauri debug build / native launch: 3S-1 is a data-model and shared-presentation change with no
  new UI surface or command; native acceptance belongs to 3S-6.
- Adapter suite: no adapter or runtime file changed.
- 3R-4E native panel retest: untouched, still the single outstanding 3R-4E item and still blocked
  on a responding provider conversation.

## 6. Limitations and carryovers

1. **No local skill can exist yet.** `local` is modeled, accepted from a manifest and refused for
   updates, but nothing writes it until 3S-2's create/save path exists.
2. **Legacy manifests stay schema 1 on disk** until an explicit install/update rewrites them; no
   startup migration, by decision.
3. **Unknown-origin skills have no repair flow.** They are listed, inspectable and selectable as
   untrusted text, with updates blocked. Detach/repair UI is 3S-2/3S-5 work.
4. **`installed_at` is not backfilled** for pre-v2 skills (null), and only GitHub installs write
   timestamps.
5. **No new management controls.** No “Last updated” column, no origin filter, no local editor —
   only the badge and the absence of the update control.
6. **Composer defects remain.** Stale skill lists after a workspace switch and skills being ignored
   on continuations are 3S-3; 3S-1 did not touch `Composer.tsx` or `ui_task_continue`.
7. **Settings list errors** still surface as a toast, and an empty list still reads as “No installed
   skills yet”; distinguishing load failure is 3S-3.
8. GitHub install/update preservation is covered by the existing Rust tests and was not
   re-exercised natively in this checkpoint.

## 7. Isolation and preservation

No commit, push, reset, clean, stash or branch switch. All pre-existing uncommitted work and
`.tmp/` evidence were preserved; new evidence is additive under `.tmp/3s1/`. No shipping profile,
settings file, installed user skill or provider session was touched. 3R-4B remains accepted and
3R-4E remains partial; neither record was modified.
