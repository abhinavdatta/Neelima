# 3S-5J — GitHub-to-local skill detach

**Status:** implemented; independently audited (3S-5J-D: ACCEPT) and accepted in the real Windows application (3S-5J-E). This record is committed in `dc8b1e2`; the implementation remains uncommitted.
**Dates:** 2026-11-30 – 2026-12-01
**Scope:** app-library skills only. A GitHub-managed skill becomes locally managed by rewriting its ownership manifest in place; the skill directory and every other file are left untouched. No workspace detach, no export/import, no local detach dry run, no local-editor limit change and no 3S-6 work.

This record is the maintained summary for the detach sequence 3S-5J-A to 3S-5J-E. The dated evidence, screenshots and acceptance scripts remain under `.tmp/3s5j-e/`; they are evidence, not documentation source. The record was committed in `dc8b1e2`, on top of `bf9ae8b` (`docs(neelima): record 3S-5E documentation status`); the detach implementation itself remains uncommitted.

## 1. Design decision

Detach is an **ownership transfer, not a copy**. Moving or duplicating the skill tree would create a second identity, leave the original eligible for GitHub updates, and risk a half-migrated skill. Instead, the installed `.neelima-skill.json` is replaced in place with a local manifest:

- the skill keeps its id, folder, files, enabled state and installation time;
- `effective_origin` — the single ownership classifier used by listing, update preview, install replacement, local editing and recovery — stops reporting GitHub;
- every GitHub update route therefore refuses the skill without a second classification rule.

There is no recovery backup for detach. A backup would be a second copy of a tree that is not being modified, and its presence could be mistaken for a restorable GitHub state. The manifest replacement is atomic, so either the old GitHub manifest or the new local manifest is in force.

## 2. Backend (`src-tauri/src/skills.rs`)

`detach_to_local(root: &Path, id: &str) -> Result<(), String>` runs under the existing process-wide `SKILL_LIBRARY_LOCK` and performs, in order:

1. `safe_skill_id(id)`.
2. Target existence, symlink/reparse-point refusal, and a directory requirement.
3. `.neelima-skill.json` read through `secure_file_under`.
4. Parse; the manifest must deserialize, and `manifest.id` must equal the folder id.
5. `effective_origin(...)` must be `GitHub`. `Local` returns "already local"; `Unknown` returns "no trustworthy GitHub source". Both are refused before any write.
6. Whole-tree validation: `validate_no_links`, then `read_local_tree_for_detach`, then `validate_local_bundle` on `/`-separated relative paths.
7. Local manifest construction through the existing `local_manifest`.
8. Serialize, deserialize the bytes again as a self-check, then atomic replacement.

### Filesystem validation

The local editor must be able to represent the entire tree faithfully, so detach refuses anything it could not later edit:

- symlinks, reparse points and non-regular filesystem entries (only regular files are collected);
- unsafe or non-UTF-8 paths and non-UTF-8 content;
- unsupported extensions and extensionless files;
- more than 50 files, a `SKILL.md` over 48 KiB, a file over 256 KiB, or more than 512 KiB total;
- a missing `SKILL.md`, or an empty/invalid frontmatter `name:`.

These are the unchanged 3S-2 local-authoring limits. Refusal leaves the GitHub manifest, the tree and update eligibility exactly as they were.

### Manifest fields

| Field | Detached value |
| --- | --- |
| `schema` | `2` |
| `origin` | `"local"` |
| `id` | unchanged |
| `name`, `description` | derived from the current `SKILL.md` |
| `source_repo`, `branch`, `source_path` | empty |
| `license` | `"local"` |
| `enabled` | preserved |
| `installed_at` | preserved, or now when missing |
| `updated_at` | `max(now, previous + 1)` — a monotonic revision even if the clock has not advanced |
| `managed_hashes` | hashes of the current on-disk files |

### Atomic replacement

The new manifest is serialized and validated in memory, written to a unique `.detach-*` dotfile created with `create_new` in the library root, flushed with `sync_all`, closed, and then moved over `.neelima-skill.json` with `std::fs::rename`. A cleanup guard removes the temporary file on every pre-commit failure.

The successful rename is the ownership-transfer commit point. There is no in-place truncating write, no delete-then-rename, no directory replacement, no copy-and-delete and no non-atomic fallback. No full-library rescan runs after the rename; the caller refreshes.

Windows behaviour was proven before the implementation was written (3S-5J-A): `std::fs::rename` replaces an existing manifest, a failing replacement leaves the original manifest byte-identical, and that failed attempt leaves its temporary replacement file behind. The detach cleanup handles that leftover, and a dedicated Windows test exercises the sharing-violation path.

## 3. Tauri command and permissions

```rust
pub fn ui_skill_detach(webview: Webview, app: AppHandle, id: String) -> Result<(), String> {
    guard(&webview)?;
    crate::skills::detach_to_local(&app_skill_root(&app)?, &id)
}
```

- The frontend supplies only a skill id. There is no root, location or workspace parameter, so workspace skills are structurally out of reach.
- The command applies the existing application guard and returns only after the backend completes.
- Registered exactly once in `src-tauri/src/lib.rs`; `ui_skill_detach` is granted in `src-tauri/permissions/app.toml` without widening any other permission.
- No origin validation is duplicated in the command: Rust re-reads the installed manifest and remains the authority.
- `ui/src/tauri.ts` wraps it as `skillDetach(id)`; it preserves backend errors and never performs a frontend-side ownership change.

## 4. Installer surfaces

One shared rule in `ui/src/skills.ts`:

```ts
export function skillCanDetach(skill: Skill): boolean {
  return skill.location === "app" && skillOrigin(skill) === "github" && !!skill.id;
}
```

Settings → Skills and Marketplace both use it, so the action cannot drift between the surfaces. App-library GitHub rows show **Detach**; workspace GitHub, local and unknown rows do not. `SkillRow` renders the action only when its parent supplies `onDetach` and shows a disabled "Detaching…" state while that request is pending. Check-update behaviour is unchanged.

Confirmation uses the existing dialog component:

- **Detach from GitHub?** — "Detach this skill from GitHub? Its files and enabled state will stay unchanged, but GitHub updates will stop. This cannot be undone."
- Cancel closes the dialog and calls nothing.
- One request at a time: a ref plus row state reject a second activation, including the gap between the confirm click and the pending render.
- Success is reported only after the backend resolves **and** the list is re-read from the backend. If the refresh fails, the user is told the skill was detached but the view could not be refreshed — no Local state is claimed from local knowledge.
- A failed command shows the backend message verbatim; the row stays GitHub-managed and keeps Check update.
- No optimistic Local badge, no removal of the update action before a backend refresh confirms it.
- Marketplace remains list-only for local skills; local editing stays in Settings.

## 5. Tests

Rust, `skills::tests` (focused suite 35/35 after the follow-up):

| Test | Covers |
| --- | --- |
| `windows_rename_replaces_an_existing_manifest_file` | Windows atomic replacement of an existing manifest |
| `windows_rename_failure_leaves_the_existing_manifest_unchanged` | Failure leaves the original manifest intact |
| `detach_preserves_the_tree_and_transfers_ownership` | Byte-for-byte tree snapshot, directory entries, unrelated backups, manifest fields, `can_update`, `modified_files`, `local_files`, `read_local_file`, `save_local` revision rules |
| `detach_rejects_non_github_origins_and_invalid_manifests` | Local, declared `unknown`, GitHub with an invalid repository, a true pre-v2 legacy manifest with an invalid repository, malformed JSON, id mismatch, missing skill — each with unchanged tree, unchanged manifest and no temporary metadata |
| `detach_rejects_an_unrepresentable_tree_without_changes` | Script, extensionless, non-UTF-8 content/name, oversized file, too many files, oversized total, missing `SKILL.md`, invalid frontmatter name |
| `detach_rejects_a_nested_symlink_when_supported` | Nested symlink refusal; prints whether the fixture could be created or the platform refused it |
| `detach_failure_before_commit_leaves_the_skill_github_managed` | Root-scoped injection immediately before the rename: bytes unchanged, temp removed, still updatable |
| `windows_detach_rename_failure_cleans_up_and_leaves_github_manifest` | Real Windows sharing violation during replacement |
| `detach_accepts_a_legacy_manifest_with_valid_repository` | Origin-less legacy manifest with valid provenance remains detachable |

GitHub overwrite protection is covered inside the successful-detach test: after the transfer, `install_downloaded` with `replace = true` and a matching GitHub preview is refused by `checked_replacement_target`, no files are overwritten, and `ensure_updatable` rejects the skill.

jsdom, `ui/tests/skills-install-origin-jsdom.test.js` — six detach tests (the file runs 10/10): eligibility and visibility on both surfaces, cancellation, successful detach with a refreshed Local row, failed detach, failed refresh after detach, and duplicate submission. The tests mount the real components and stub only the Tauri command layer.

## 6. Verification

Final-source results, confirmed by the independent 3S-5J-D audit:

| Check | Result |
| --- | --- |
| `node scripts/test-rust.mjs --lib skills::tests` | 35/35, five consecutive runs in 3S-5J-B |
| `node scripts/test-rust.mjs --lib` | 591/591 |
| `node scripts/test-rust.mjs --test ui_command_acl` | 6/6 |
| Detach jsdom file | 10/10 |
| Full UI suite | 507/507 |
| `tsc --noEmit` | exit 0 |
| Production UI build | exit 0 |

No application source outside the detach path was changed. The ACL manifest was already modified before this work; its pre-existing diff was not attributed to 3S-5J-C.

## 7. Native Windows acceptance (3S-5J-E)

Run in the real Tauri application with WebView2 under the disposable identifier `com.neelima.3s5jeacceptance`, built with the acceptance configuration and a separate profile, so the shipping skill library was not touched.

- The row started as GitHub: `can_update: true`, `source_repo: acme/demo`, buttons Inspect / Check update / Detach / Uninstall.
- Confirmation showed the wording above. Cancel left the backend GitHub-managed and the row unchanged; only then was the detach confirmed.
- After confirmation: Local chip, no Check update, no Detach, Edit present, success toast. Backend `origin: local`, `can_update: false`, source coordinates empty, `license: local`, `enabled: true`.
- `installed_at` preserved; `updated_at` advanced; both managed hashes present.
- `SKILL.md` and `references/guide.md` were SHA-256 identical before and after; only the manifest changed.
- Local editing round-tripped: Edit loaded `SKILL.md`, a save wrote the edit, and `references/guide.md` stayed byte-identical.
- Marketplace showed the Local skill with Inspect / Reveal / Uninstall only — no Edit, Check update or Detach.
- After a full process restart, the backend still reported local ownership, the saved edit persisted, and the row still offered Edit without Check update.

The fixture was a seeded GitHub install (valid manifest, no edited files), not a live network download; the checkpoint's subject was the ownership transition. One harness assertion failed during the run because the editor had not finished mounting; the harness fix was a timing change outside the product, and the complete flow then passed from a fresh launch. No source file was changed during acceptance.

Evidence: `.tmp/3s5j-e/` — `accept.js`, `evidence-detach.json`, `evidence-restart.json`, `shots/` (`settings-github-before.png`, `detach-confirmation.png`, `settings-local-after-detach.png`, `marketplace-local-after-detach.png`, `settings-local-after-restart.png`).

## 8. Security invariants preserved

- `effective_origin` remains the only ownership classifier; detach adds no second one.
- `ensure_updatable` and `checked_replacement_target` were not weakened; `install_downloaded` still revalidates before staging.
- No Tauri command can change a local skill back to GitHub ownership.
- The frontend never supplies a filesystem root and never determines ownership.
- No local-authoring limit was relaxed, and workspace detach was not added.
- The process-wide mutation lock still does not protect against other applications modifying the directory; that remains an explicit limitation.

## 9. Known limitations

- The acceptance binary caution: `target/debug/neelima.exe` was built for `com.neelima.3s5jeacceptance`. A normal `tauri dev` or shipping build regenerates the `com.neelima.app` binary; until then, launching that debug executable directly uses the disposable profile.
- The nested-symlink test records whether Windows permitted fixture creation; when it did not, the rejection path is covered by the symlink/reparse checks and the root-path test rather than by a nested fixture.
- Workspace detach is structurally excluded but was not exercised natively.
- The list-refresh-failure path is covered by jsdom only.
- Detach does not attempt to coordinate with external processes writing the same library.
- The detach implementation is still uncommitted on top of `bf9ae8b`; only this documentation record was committed, in `dc8b1e2`.

## 10. Remaining status

3S-5 is not complete. The GitHub-to-local detach capability described here is implemented and accepted at code, test and native Windows GUI level. The local detach dry run, export/import and 3S-6 remain not started and unauthorized.
