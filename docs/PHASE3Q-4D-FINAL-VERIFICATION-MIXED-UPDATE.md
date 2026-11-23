# 3Q-4D Final Verification — Upstream-Changed Mixed Skill Update

Date: 2026-11-17
Scope: close the one remaining native acceptance gap on the updated-skill path.
Production code: **unchanged**. Test-source code: **unchanged**.

---

## 1. What was missing

The 3Q-4D follow-up proved that a locally edited `SKILL.md` survives an update, and
that `LICENSE.txt` ends up matching the file served by GitHub's `raw` endpoint. That
is not the same as proving a *mixed* update, where upstream changed a file the user
did **not** edit:

1. install upstream version A,
2. edit `SKILL.md` locally,
3. upstream advances to version B, which changes **both** `SKILL.md` and another
   managed file,
4. approve,
5. edited file preserved byte-for-byte, unedited file replaced by version B.

The earlier report compared the unedited file against "the remote" without showing
that the remote had changed since installation, so step 5 was not demonstrated.

## 2. Why no local git fixture (deviation from the prompt, stated plainly)

`src-tauri/src/skills.rs` has no upstream seam: `api_url()` builds
`https://api.github.com/...`, `raw_url()` builds `https://raw.githubusercontent.com/...`,
and `parse_repo()` accepts only `https://github.com/OWNER/REPO` roots. The preview and
install commands both re-fetch from those hosts, so no local repository, environment
variable or override can serve as the upstream. Adding a seam would be a production
change, which this checkpoint forbids.

Method used instead — deterministic pinning rather than a local fixture:

- **Version A** is an immutable commit SHA (`711d895ce736cbcc5fb0c219ea3f49277f17fa8c`)
  used as the `branch` field, which the API accepts as a tree ref.
- **Version B** is `main`; its bytes are fetched at run time, written to
  `.tmp/3q4d-final-verification/upstream/B/`, hashed, and every assertion compares
  against those recorded bytes — not against a later re-fetch or a live guess.
- Repository used: **`obra/superpowers`**, skill `skills/brainstorming`. The real
  `anthropics/skills` repository was **not** used, per instruction.

The one state edit: after installing version A the manifest's recorded `branch` was
advanced from the pinned SHA to `main`, which is exactly the state a user is in when
the tracked upstream publishes a new commit. Only that field was touched, and it was
edited as **text** so the 64-bit `managed_hashes` were not re-serialised (see §9).

## 3. Fixture — why this pair is a genuine mixed update

| File | A → B | Local edit before approval |
|---|---|---|
| `SKILL.md` | changed (`e1491460…` → `2c9ca71f…`) | yes (marker appended) |
| `visual-companion.md` | changed (`3321a044…` → `6ffcb038…`) | no |
| `scripts/server.cjs` | changed | no |
| `scripts/start-server.sh` | changed | no |
| `scripts/frame-template.html` | unchanged | no |
| `scripts/helper.js` | unchanged | no |
| `scripts/stop-server.sh` | unchanged | no |
| `builder-check-prompt.md` | added in B | — |
| `spec-document-reviewer-prompt.md` | removed in B | no |

## 4. Result — 11/11 native steps passed

`node .tmp/3q4d-final-verification/accept-mixed-update.js`

```
PASS fixture-pinned-and-versions-differ
PASS isolation-guard
PASS install-upstream-version-A
PASS local-edit-one-file
PASS advance-tracked-ref-to-B
PASS preview-shows-upstream-change
PASS approve-mixed-update
PASS manifest-matches-disk-after-approval
PASS rejection-writes-nothing
PASS workspace-and-shipping-untouched
PASS narrow-window-layout

steps=11 failed=0
```

### 4.1 Install at version A

- Preview source line: `obra/superpowers / 711d895c… / skills/brainstorming` — the
  pinned ref, not a branch head.
- Eight files installed; every file's SHA-256 equalled the recorded version-A bytes;
  `managed_hashes` covered the same eight paths; manifest recorded
  `branch = 711d895ce736cbcc5fb0c219ea3f49277f17fa8c`.

### 4.2 Preview at version B

- Column heads: `Installed (locally edited; will be preserved)` / `GitHub preview`.
- Source line: `obra/superpowers / main / skills/brainstorming`.
- Remote column content hashes to version B `SKILL.md` (`2c9ca71f…`); the installed
  column contains the local marker the remote does not.
- File list shows version B's set (8 files), including the added
  `builder-check-prompt.md` and excluding the removed `spec-document-reviewer-prompt.md`.

The update diff is `SKILL.md`-only by design, so the other files' outcomes are proven
at the byte level after approval (§4.3), not from the diff text.

### 4.3 Approval — per-file outcome (exact hashes)

| File | SHA-256 after approval | Verdict |
|---|---|---|
| `SKILL.md` | `813c16be782f67ac4617bc9c5691c939fda60d544a9ef95bf573ef719f9771a0` | **local edit preserved** — identical to pre-approval bytes; differs from both A (`e1491460…`) and B (`2c9ca71f…`) |
| `visual-companion.md` | `6ffcb038b53254bd31debaa15e12dcd4ff24bd63d690e0b644ac6396701cf2e2` | **replaced with version B** (was A `3321a044…`) |
| `scripts/server.cjs` | `763abf96510e0b892a1141397b31aa82ef900cf87ed34dde94bc8782baf4a7ca` | replaced with version B |
| `scripts/start-server.sh` | `314dd68dc00e8dd94c7491aca8a5f004c7fddffc161e2b07482f29f48d13659a` | replaced with version B |
| `scripts/frame-template.html` | `6a8a4e58bd6a44b904e2e3c57de774481d909204597e1498de53f1b2fecc4c4e` | version B (identical content to A) |
| `scripts/helper.js` | `43c6d69954a46ec34a2a262bcc62a9a7e83e839c739f199cb72646d397c686e3` | version B (identical content to A) |
| `scripts/stop-server.sh` | `0b5ccbbd57f62d3ed88993f7940b5ee0e5c0fc9b21c550c623da4f6292e47daf` | version B (identical content to A) |
| `builder-check-prompt.md` | `36d51a4723d6f0a3ce5811a0ea3b3a8424f07533947e1355f5d8cb8cce40c55e` | added from version B |
| `spec-document-reviewer-prompt.md` | absent | removed — unmodified locally, dropped upstream |

- Success toast only: `Skill ready. It is only used for tasks you explicitly select it for.`
  No error toast.
- Manifest after approval: `branch = main`, `managed_hashes` covering exactly version
  B's eight paths, `enabled = true`, `name = brainstorming`.
- Installed list reports `Locally edited files preserved during updates: SKILL.md` and
  nothing else.
- No `.install-*` / `.backup-*` directories remained.

### 4.4 Manifest correctness (not just "files look right")

A fresh `Check update` after approval re-fetched version B and still reported only
`SKILL.md` as locally edited, with the same `will be preserved` head. That confirms the
manifest stored **upstream** hashes for the refreshed files rather than the local bytes
— otherwise the next update would have treated every refreshed file as user-edited.

### 4.5 Rejection writes nothing

Added a second marker, opened the review, dismissed with Escape:

- `SKILL.md` `b272bd88fe96907c4e8edf69f19064d857eacab45220f8fd14e1e15788a062e8`
  before and after.
- `visual-companion.md` `6ffcb038…` before and after.
- `.neelima-skill.json` `e6a5aa3529bc06e5e24f07f67b6365ae2380513cf25dbef2302efc2eb3342731`
  before and after.
- Rejected marker still on disk; no staging/backup directories.

A further review opened purely for screenshots left both hashes unchanged, so previewing
never writes.

### 4.6 Unrelated files

Workspace digests unchanged (`README.md` `12cd2201…`, `notes.txt` `feb9a88f…`,
`src/app.ts` `d15792d5…`). No window or provider surface opened during the run.

## 5. Isolation

- Binary rebuilt with `--config .tmp/3q4d-final-verification/tauri.conf.json`
  (`com.neelima.ckptacceptance`); the guard ran before launch:
  `GUARD OK acceptance build (built 2026-11-17T08:12:13Z, 30 MiB)` — it refuses a binary
  that lacks the acceptance identifier or still contains `com.neelima.app`.
- Sentinel skill `zz-guard` visible; shipping skill library absent.
- `npm --prefix ui run build` (which runs `tsc --noEmit && vite build`) and the Rust
  debug build both succeeded inside `cargo tauri build --debug --no-bundle` (exit 0,
  `build.log`). No test suite was re-run, because no source file changed in this
  checkpoint: `find ui/src src-tauri/src ui/tests src-tauri/tests -newermt '-40 minutes'`
  returned nothing, and the 86 pre-existing uncommitted entries in those directories are
  unchanged from earlier accepted phases. The only additions are the harness under
  `.tmp/3q4d-final-verification/`, this report and one log entry.

## 6. Shipping-profile incident record (accurate version)

The earlier follow-up left one unresolved question. It is recorded here without
softening, because this run's evidence does not retroactively fix it.

**What is established**

- A `cargo test` invocation rebuilt the acceptance exe with the default identifier; the
  next launch therefore read the shipping profile (`%APPDATA%\com.neelima.app`).
- That launch created `skills\discernment-nudge` (and its parent `skills` folder). Both
  were created at 13:15 by that run and were deleted; `com.neelima.app\skills` no longer
  exists.
- The same launch rewrote `settings.json` at 13:14. Its content was inspected afterwards:
  theme `dark`, permission mode `full_access`, the six original workspaces, no acceptance
  path or token. That inspection is a *content* check, not a byte check.
- The mechanism behind that rewrite is now identified (see
  [PHASE3R-1-STARTUP-AUDIT.md](PHASE3R-1-STARTUP-AUDIT.md), finding F1, measured): every
  launch calls `ui_workspace_use`, which patches `active_workspace_id` and saves
  `settings.json` unconditionally, so a start rewrites the file even when the value is
  unchanged. That is a content-preserving rewrite of the same value — which is why the
  inspected content matched — but it still does not establish byte-identity of the file
  as it was before the incident.

**What is not established**

- Whether the rewritten `settings.json` was byte-identical to its pre-incident state.
  No pre-incident hash or byte-for-byte backup existed, so byte-level integrity for that
  file, at that moment, cannot be claimed from evidence.

**What this run adds**

- A genuine pre-run snapshot now exists: `shipping-before-attempt1.json`, captured
  before any build or launch in this session. (`shipping-before.json` is byte-identical
  to it — a later isolated setup recaptured the same tree, the two were compared field by
  field, and the pre-run one was restored over it with a `provenance` note.) A post-run
  snapshot (`shipping-after.json`) was taken after the app was stopped. All **8,640**
  entries are identical: 0 added, 0 removed, 0 changed.
- `settings.json` before = after = `a2c9e9a7fa5c621fea62999b599772f5a4cf5b15adfa7c3e0c76923414eb9626`,
  2,253 bytes, mtime `2026-11-17T07:44:50Z` unchanged — this run did not even rewrite it.
- The snapshot taken before attempt 1 and before attempt 3 are also identical, i.e. no
  shipping drift across the whole session.
- This proves integrity **for this run**. It says nothing about the earlier rewrite.

## 7. Harness defects found (and why they matter)

Both failed attempts were bugs in the test harness, not the product. They are kept as
evidence because one of them accidentally exercised a real branch:

1. **Attempt 1** (`attempt1-harness-json-roundtrip-bug.log`): the script advanced the
   recorded ref with `JSON.parse` → `JSON.stringify`. `managed_hashes` are `u64` values
   above 2^53, so every hash was rounded, every file then looked locally edited, and the
   product correctly preserved all of them. The product's behaviour was right; the
   harness had corrupted its own input. Fixed by editing the manifest as text.
2. **Attempt 2** (`attempt2-assertion-bug.log`): the removed-file assertion compared
   against `undefined` instead of checking the filesystem; the file had in fact been
   removed. Fixed and re-run.

## 8. Remaining limitations

- **External upstream.** A local git fixture is impossible without a production seam.
  Content is pinned (immutable SHA for A) and version B is recorded byte-for-byte in this
  evidence set, but the test does depend on `github.com` reachability at run time, and on
  rate limits (no failures observed; previews and installs completed first try).
- **Tracked ref was advanced by a state edit**, not by upstream actually publishing
  between install and check. The files and hashes are untouched by that edit, and it was
  verified to change only the `branch` field, but it is a simulation of "upstream moved".
- **UI diff is SKILL.md-only.** Changes to other managed files are not shown as diffs in
  the review panel (pre-existing behaviour, not changed here); their outcomes were
  verified at the byte level.
- **Failure-during-apply** (locked file, rollback, retry) was covered by the 3Q-4D
  follow-up, not re-run here.
- **Historical Rust failure** (`local_install_update_preserves_edits_and_recovers_failed_staging`)
  remains **unresolved**: not reproduced in 52 follow-up runs. This checkpoint adds no
  evidence either way, and per instruction no retry or error-message change was made.
- Screen-reader and OS-level reduced-motion checks do not apply to this checkpoint and
  were not re-run.

## 9. Evidence

`.tmp/3q4d-final-verification/`

| File | Contents |
|---|---|
| `run.log` | 11/11 PASS, clean run |
| `verification-log.json` | per-step data: fixture, preview, per-file hashes, manifest, rejection, workspace, shipping |
| `fixture.json` | pinned refs, fetch timestamp, per-file SHA-256 for A and B, added/removed/changed lists |
| `upstream/A/…`, `upstream/B/…` | the exact bytes each assertion compared against |
| `diff-headers-visible-1280x800.png` | installed column labelled *locally edited; will be preserved* beside version B, `Confirm update` enabled |
| `diff-mixed-update-visible-1280x800.png`, `diff-mixed-update-visible-900x560.png` | diff body at both window sizes |
| `list-after-approval-1280x800.png`, `list-after-approval-900x560.png` | installed list after approval (`Locally edited … SKILL.md` only) |
| `shipping-before.json`, `shipping-before-attempt1.json`, `shipping-after.json`, `shipping-diff.json` | pre/post shipping snapshots, 0 differences |
| `build.log`, `setup.log` | isolated build, guard (`GUARD OK`), launch |
| `accept-mixed-update.js`, `setup.js`, `guard-binary.js`, `cdp.js` | the harness that produced the run |
| `attempt1-harness-json-roundtrip-bug.log`, `attempt2-assertion-bug.log` | the two harness defects in §7 |

Window sizes: 1280×800 and 900×560 (`docOverflow = 0`, `listOverflow = 0` at 900×560).
Theme: dark.
