# Phase 3S-2 — Local Skill Library and Editor

**Status:** implemented with crash recovery, awaiting review. Not accepted.
**Date:** 2026-11-18
**Scope:** app-level local skills only — create, edit, save, list/read; Rust-authoritative
validation and atomic writes; a bounded editor in Settings. No AI authoring, `/` picker,
continuation skills, detach, export/import or workspace-level creation.

## 1. Approved decisions implemented

| Decision | Implementation |
|---|---|
| Authoring surface | Settings → Skills only. Marketplace still lists local rows but has no Edit action. |
| Limits | `SKILL.md` 48 KiB, other files 256 KiB each, 512 KiB total, 50 files. |
| Create flow | Name + description + starter body, then the same dialog switches to file editing. |
| File deletion | Supporting files deletable with confirmation; `SKILL.md` has no delete control and the server never accepts a bundle without it. |
| Frontmatter | Non-empty `name:` required; description optional. |
| Read boundary | `ui_skill_file_read(id, path)` only — no location argument; Rust resolves the app root. |
| Read safety | Same path validation as writes, symlink and containment checks; local-origin only. |
| Conflict handling | `expected_updated_at` must equal the manifest's current revision; revisions are monotonic per skill, so consecutive saves in the same millisecond still cannot overwrite each other. A stale save is refused and writes nothing. |
| Rollback | Save stages → backs up → renames; any failure restores the backup. Tested with an injected commit failure, not only a successful replace. |

## 2. Backend (`src-tauri/src/skills.rs`, `ui.rs`, `lib.rs`, `permissions/app.toml`)

### Storage

App library only: `app_config_dir/skills/<id>`, resolved inside `app_skill_root`; no caller-supplied
location or filesystem path. Manifests are schema 2 with `origin: "local"`, `license: "local"`,
empty source coordinates, `enabled` preserved on save, and `installed_at` preserved across edits.

### Commands (all `guard`-ed to the UI webview, all app-level)

- `ui_skill_local_create(files)` — validates, refuses an existing slug, writes atomically.
- `ui_skill_local_save(id, files, expected_updated_at)` — local-only, revision-checked, atomic.
- `ui_skill_local_files(id)` — bounded `{path,size}` list for the editor.
- `ui_skill_file_read(id, path)` — one text file, size-capped, UTF-8 only.

Registered in `lib.rs` and granted in `permissions/app.toml`; the ACL test (`ui_command_acl`)
parses registration, permission files and capabilities and passes 2/2.

### Validation (shared by create and save, Rust is the authority)

- `SKILL.md` required; non-empty frontmatter `name:`; any extension must be `.md`, `.txt`, `.json`,
  `.yaml`, `.yml` or `.csv`; `.neelima-skill.json` is reserved.
- Paths: relative only, no `..`/empty segments/backslashes/`:` (NTFS ADS), no trailing dot or space,
  reserved Windows device names even with extensions (`CON.txt`, `LPT1.log`), case-insensitive
  uniqueness.
- Sizes: per-file and total caps above, counted in bytes.
- Reads reuse `valid_relative_path` + `secure_file_under` (canonical containment, symlink refusal)
  and additionally require a local manifest; `local_files`/`read_local_file` refuse GitHub skills.

### Atomic write and revision

`write_local_bundle` writes the whole set into `.local-stage-<uuid>`, hashes it, writes the
manifest, renames the existing install to `.backup-<uuid>`, then renames the stage into place and
removes the backup. `installed()` now skips dot-prefixed directories, so stage/backup state can
never appear as a skill.

Revision is `updated_at = max(now, previous + 1)`; a save whose `expected_updated_at` differs is
refused before staging. The rollback test sets a `#[cfg(test)]` flag that fails the commit after
the backup rename and asserts the manifest, `SKILL.md` and supporting file are byte-identical
afterwards and no stage/backup directory remains.

### Crash recovery (`recover_local_library`, run at startup)

A process or power loss between the two renames would previously strand the skill in
`.backup-*` and hide it from the library. `ui_boot` now calls `recover_local_library` before the
shell lists anything, and surfaces/logs its notes:

- a **single complete, link-free local backup** with nothing at the installed path is renamed back
  into place and reported (`Recovered local skill '<id>' from an interrupted save.`);
- an **existing installed directory always wins** — backups are preserved, never deleted, and a
  repeat boot is silent and changes nothing;
- **multiple backups** for a missing skill are left untouched and reported for manual recovery;
- **stages are never applied**: an uncommitted save is reported, not installed;
- **GitHub writer state is ignored** (non-local origin), so `install_downloaded` behaviour is
  unchanged;
- unreadable or symlinked writer directories are skipped, not cleaned.

Recovery is idempotent: the second call after a restore finds a valid install, no backup and
returns no notes.

## 3. Frontend

- `ui/src/skills.ts`: `LOCAL_SKILL_LIMITS`, `localSkillFileAllowed`, `localSkillProblem`,
  `skillMarkdownName`, `composeSkillMarkdown` — early feedback only; Rust still decides.
- `ui/src/components/SkillEditorDialog.tsx` (new): create form, then a file rail plus a bounded
  textarea, byte counter, add-file input, delete-with-confirm for supporting files, unsaved-change
  discard confirm, focus trap/Escape/focus restoration, and server errors shown verbatim.
- `SkillsPanel.tsx`: “New local skill” action and Edit on local rows only; Marketplace passes no
  Edit callback. `SkillRow` gained the optional Edit button; the origin badge and update gating
  from 3S-1 are unchanged.
- `verde.css`: editor layout using existing Verde tokens, with a 900 px single-column fallback.
- No change to GitHub install/update, its staging/backup/preservation policy, prompt boundaries or
  workspace confinement.

## 4. Files changed

| File | Change |
|---|---|
| `src-tauri/src/skills.rs` | Local validation, create/save/list/read, hardening, listing skip, crash recovery, 8 tests |
| `src-tauri/src/ui.rs` | App-only root helper, 4 commands, startup recovery call |
| `src-tauri/src/lib.rs` | Command registration |
| `src-tauri/permissions/app.toml` | ACL grants |
| `ui/src/tauri.ts` | Typed wrappers |
| `ui/src/skills.ts` | Local limits/validation/compose helpers |
| `ui/src/components/SkillEditorDialog.tsx` | New editor |
| `ui/src/components/SkillsPanel.tsx` | Create/Edit wiring |
| `ui/src/components/SkillRow.tsx` | Optional Edit action |
| `ui/src/verde.css` | Editor styles |
| `ui/tests/skills-model.test.js` | Local validation/compose tests |
| `ui/tests/skill-editor-jsdom.test.js` | New create/edit/save/refusal tests |
| `ui/tests/settings-jsdom.test.js` | Local row now expects Edit |
| `package.json` | New test file registered |
| `NEELIMA_PROJECT_LOG_2026-10-20.md` | Checkpoint entry |
| `docs/PHASE3S-2-LOCAL-SKILL-LIBRARY.md` | This report |

## 5. Automated verification

| Check | Result |
|---|---|
| Focused `skills::tests` (sanctioned runner) | **17/17 passed** (9 previous + 4 authoring + 4 recovery) |
| ACL test `ui_command_acl` | **2/2 passed** |
| UI suite | **407/407 passed, exit 0** (+5: 2 model, 3 editor) |
| `tsc --noEmit` (via `npm run build`) | **exit 0** |
| Vite production build | **exit 0**, 5.31 s |
| Full Rust suite | **exit 0**; library 368/368, `agent_loop_e2e` 31/31, 444 total |

### Recovery tests

- `interrupted_local_save_recovers_its_backup_once` — rename installed → backup, recover, assert
  exact notes, restored bytes, consumed backup, idempotent second call.
- `recovery_preserves_an_installed_skill_and_leaves_the_backup` — newer installed copy is not
  replaced; backup remains; no note.
- `recovery_leaves_ambiguous_and_uncommitted_state_untouched` — two backups + one stage, no
  installed copy: nothing is guessed into place, both are reported.
- `recovery_does_not_touch_github_install_backups` — a GitHub backup is ignored.

### One-off Rust failure (unresolved, unrelated to skills)

During the initial 3S-2 verification the first full Rust run failed
`agent_loop_e2e::stop_command_cancels_a_running_task` (30/31). The assertion showed terminal state `Cancelled` but the state list contained only
`waiting_for_ai` twice, i.e. the “stopped by user” event was not yet in the sampled snapshot;
the same test passed 5/5 focused repetitions and the full rerun passed. No skills code is on that
path and nothing was changed for it. Classified as an **unresolved intermittent test/race**, not
fixed and not claimed fixed.

## 6. Native acceptance

- Isolated config `com.neelima.3s2acceptance`; `tauri build --debug --no-bundle --config
  .tmp/3s2/tauri.conf.json` exit 0; `guard-binary.js` confirmed the binary carries the acceptance
  identifier and not `com.neelima.app` before launch.
- Isolated WebView2 profile and app library under the acceptance identifier; the shipping profile
  was not read, listed or written in this run.
- Five steps passed: empty isolated library and New action; create from the UI; edit `SKILL.md`,
  add `notes.md`, save; disk bytes/hashes/manifest; reopen, second edit, save with a higher
  revision. The persisted row shows the `Local` badge with **Edit, Inspect, Uninstall** and no
  update or Reveal control.
- Disk evidence: `SKILL.md` SHA-256 equals the editor's expected hash
  (`dfe5810426f5cbc0a0062dbb4b3ef8ed418f9f68ce8e733b21ab52c4b5676c79`), `notes.md` matches, manifest
  `origin=local`, `schema=2`, hashes for both files, revision advanced `…571995 → …572513`, and no
  `.local-stage-*`/`.backup-*` directories remained.
- **Crash recovery native check:** renamed the installed skill to `.backup-*` with the app
  stopped (the exact post-backup crash state), then booted the isolated build. `ui_boot` restored
  it before the Settings list was opened, the row appeared, both file hashes and the revision
  matched the pre-crash state, no backup or stage remained, the app log recorded
  `Recovered local skill 'local-acceptance' from an interrupted save.`, and a reload produced no
  further change.
- App stopped; process gone; CDP port closed.

Evidence: `.tmp/3s2/` — `acceptance.json`, `row-state.json`, `recovery-native.json`,
`recovery-native-before.json`, `test-ui.log`, `test-ui-recovery.log`, `test-rust.log`,
`test-rust-rerun.log`, `test-rust-recovery.log`, `stop-run-{1..5}.log`, `build.log`,
`build-recovery.log`, `build-native.log`, `build-native-recovery.log`,
`editor-create-1280x800.png`, `editor-edit-1280x800.png`, `skills-list-1280x800.png`,
`recovery-restored-1280x800.png`, plus the guard/launch/CDP/acceptance/recovery scripts.

## 7. Limitations and carryovers

1. **Rollback and stale revisions are unit-tested, not native-tested.** Native acceptance did not
   provoke a commit failure or a concurrent editor; those paths rely on the Rust tests (including
   byte-identical restore).
2. **Leftover backups are preserved, not collected.** If the process dies after the stage was
   moved into place but before the backup was removed, the newer installed copy is kept and the
   `.backup-*` stays silently (excluded from listings) until someone removes it. Likewise a stage
   from a never-committed save is reported but never auto-applied; there is no cleanup UI.
3. **Revision is a monotonic timestamp, not a content hash.** It detects stale editors, but it does
   not identify *which* version an editor holds.
4. **The editor reads all files on open** (max 50 files / 512 KiB). There is no per-file lazy load.
5. **No rename, duplicate, export or import** of local skills; no local creation in a workspace;
   no AI authoring; no detach; these remain 3S-4/3S-5 work.
6. **Marketplace is list-only for local skills** (no Edit/Reveal distinction beyond existing
   listing); authoring intentionally lives in Settings.
7. **The native build is now the acceptance binary** at `target/debug/neelima.exe`; a later build
   restores the shipping configuration.
8. **3R-4E remains partial** with its single native panel item; 3R-4B remains accepted and was not
   revisited.

No commit, push, reset, clean, stash or branch switch. Pre-existing uncommitted work and all
`.tmp/` evidence were preserved.
