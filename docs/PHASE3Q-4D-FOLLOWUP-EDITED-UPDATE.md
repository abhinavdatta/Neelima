# 3Q-4D follow-up — edited-skill update approval & Rust test flake

Isolated build only: identifier `com.neelima.ckptacceptance`
(`.tmp/3q4d-followup/tauri.3q4df.conf.json`), disposable WebView2 profile and
`%TEMP%` workspace, CDP 9378, empty skill library plus one sentinel skill.

> Isolation incident during this follow-up: a `cargo test` run had rebuilt
> `target/debug/neelima.exe` with the **default** config (`com.neelima.app`),
> so the first attempt read and wrote the shipping profile. The skill folder it
> created was removed, the shipping `settings.json` was inspected and contains no
> acceptance data, and `.tmp/3q4d-followup/guard-binary.js` now refuses to launch
> an exe that does not carry the acceptance identifier and no shipping one.
> See "Incident" below.

## Objective A — approving an update to a locally edited skill

`.tmp/3q4d-followup/edited-update-log.json`, 10/10 steps, real GitHub content
(`anthropics/skills → skills/discernment-nudge`, 2 managed files).

### The policy under test

`install_downloaded()` seats a new version in a staging directory seeded from the
installed folder. For each managed file it compares the **on-disk bytes** with the
hash recorded for the *previous upstream* version:

- equal → the file is upstream-unchanged, so the new bytes are written;
- different → the file was edited locally, so the staged copy (the user's version)
  is kept, and the manifest records the **new upstream hash** so the edit stays
  recognisable on later updates.

This is the behaviour the UI promises ("User-edited files will be preserved").
It was verified, not changed.

### Results

| Step | Result |
| --- | --- |
| isolation guard | only the sentinel row is listed; `%APPDATA%\com.neelima.app\skills` does not exist |
| install | `SKILL.md` 10 592 B, `LICENSE.txt` 11 345 B, manifest tracks both hashes |
| local edit + review | Installed column contains the marker, GitHub preview does not; "Confirm update" enabled |
| **approve edited update** | success toast; `SKILL.md` **unchanged** (local edit preserved); `LICENSE.txt` byte-identical to the fetched remote; manifest re-hashes both files to the new upstream; list still shows "Locally edited files preserved during updates: SKILL.md"; no `.install-*`/`.backup-*` left |
| licence check | local `LICENSE.txt` == `raw.githubusercontent.com/.../LICENSE.txt` (11 345 B each) |
| second approval | diff still shows the edit; second update succeeds; marker count stays 1 |
| rejection | Escape leaves the review: `SKILL.md` hash and manifest hash unchanged; the newly added marker survives (nothing written) |
| injected application failure | with an open handle on `SKILL.md`, approval fails with error toast `Access is denied. (os error 5)`; `SKILL.md`, `LICENSE.txt` and the manifest are byte-identical to before; no staging leftovers; skill still listed; review stays open |
| retry after failure | the same approval succeeds once the handle is released; both local edits still present |
| blast radius | workspace file digests unchanged; one page target (`http://tauri.localhost/`) |

So: **approval of an update to a locally edited skill succeeds** and preserves the
edit, while the untouched managed file is refreshed from upstream. Rejection
writes nothing. A failed application leaves the installed skill intact and the
same approval can be retried.

### Finding (not fixed): the failure message

A failed application surfaces the bare OS error — `Access is denied. (os error 5)`
— with no statement that the installed skill was left untouched. Suggested
follow-up (needs approval, it changes production text): wrap the rename error in
`install_downloaded()` with context, e.g. *"Could not replace the installed skill;
the existing copy was left unchanged. (Access is denied.)"*.

## Objective B — the one-off Rust failure

Test: `skills::tests::local_install_update_preserves_edits_and_recovers_failed_staging`
(`src-tauri/src/skills.rs`), unmodified in this working tree.

### Repetition evidence

`.tmp/3q4d-followup/rust-repetitions.log` — **52 runs, 0 failures**:

- 40 × `cargo test --lib skills::tests::local_install_update_preserves -- --test-threads=1`
- 8 × `cargo test --lib skills`
- 4 × `cargo test skills` (all targets)

The original failure did **not** reproduce.

### Mechanism

The test's only environment-sensitive step is the installer's directory
replacement: `fs::rename(target → backup)`, `fs::rename(stage → target)`. On
Windows both fail with `ERROR_ACCESS_DENIED` (os error 5) while any process holds
a handle inside the directory — antivirus/indexer scanning the freshly written
files, for example. There is no retry.

This was demonstrated deterministically, in the same code path, natively: holding
a handle on `SKILL.md` and clicking *Confirm update* produced exactly
`Access is denied. (os error 5)`, aborted before touching the installed copy, and
succeeded on retry after the handle was released (Objective A, "injected
application failure").

So the historical one-off is consistent with a transient sharing violation on the
rename, not with a logic error, and the code degrades safely when it happens. The
original occurrence itself cannot be re-run, so it remains **unresolved** rather
than fixed.

### Suggested follow-ups (not applied)

1. Bounded retry (e.g. 3 attempts, short backoff) around the two directory
   renames in `install_downloaded()`, which is a production behaviour change and
   needs review.
2. Make the test print the error instead of asserting bare `is_ok()`, so a future
   occurrence is diagnosable (`#[cfg(test)]` only).

## Verification run

- `cargo test --lib skills` 7/7 and `cargo test skills` — included in the 52 runs.
- No Rust, UI or adapter source was changed by this follow-up, so the 3Q-4D
  results (`test:ui` 379/379, `tsc`, Vite, Tauri build, adapters 60/60) still
  apply; the acceptance binary was rebuilt with the isolated config and the
  guard passed.
- Native acceptance: the 10 steps above.

## Incident — wrong-identifier binary

Order of events: `cargo test` (Objective B) rebuilt `target/debug/neelima.exe`
without the tauri `--config` override, silently producing the shipping
identifier. The subsequent launch therefore read `%APPDATA%\com.neelima.app` and
installed one skill folder there.

Damage assessment and cleanup:

- Created: `%APPDATA%\com.neelima.app\skills\discernment-nudge` (all entries
  13:15, matching the run) and its parent `skills/` (13:15, empty otherwise).
  Both removed; `skills/` no longer exists.
- `%APPDATA%\com.neelima.app\settings.json` mtime changed at 13:14 (the app
  rewrites settings on load). Content inspected: user's own theme
  (`dark`), permission mode (`full_access`), six original workspaces, no
  acceptance path or token in it. Nothing acceptance-related was added.
- Nothing else in the shipping profile was written by this follow-up.

Prevention: `guard-binary.js` (identifier present, shipping identifier absent)
runs before every launch, the setup seeds a sentinel skill, and the first native
step fails if the sentinel is missing or the shipping skill library exists.
