# Checkpoint exclusions — policy

Status: **authoritative for checkpoint behaviour.** Implemented in `src-tauri/src/checkpoints.rs`
(`ensure_repo`, `snapshot`, `restore_preview`).

A checkpoint exists to restore a workspace's **source** to an earlier state. Two kinds of content
are deliberately not captured: generated build output (large, reproducible, and the reason a cold
snapshot of a real project took 105 s) and secrets (captured credentials are a leak, not a backup).

The hard constraint is the other direction: **a checkpoint must never quietly omit something the
user considers source.** Every rule below is either provable from a manifest, already declared by
the user's own version-control rules, or explicitly listed in the report of what a snapshot skipped.

## Rules, in application order

1. **Internal paths — always excluded.** `/.neelima/` (the snapshot repository itself). Git already
   refuses to add `.git/` contents of the workspace's own repository, so neither appears in a
   snapshot.

2. **Secret-bearing filenames — always excluded** (unchanged from the previous release). `.env` and
   `.env.*` except `.env.example` / `.env.sample` / `.env.template`, SSH private-key names
   (`id_rsa`, `id_ed25519`, `id_ecdsa`, `id_dsa`), key/certificate extensions (`.pem`, `.key`,
   `.p12`, `.pfx`, `.p7b`, `.p7c`, `.keystore`), `credentials`, `credentials.json`, `secrets.json`
   and `service-account*.json`. These are filename rules, not a secret scanner.

3. **The user's own ignore rules are authoritative — and already in force.** The snapshot repository
   is bare (`<workspace>/.neelima/checkpoints.git`) but uses the workspace as its work tree, so Git
   applies the workspace's `.gitignore` files at **every depth**, `.git/info/exclude`, and the
   user's global excludes exactly as their own repository would. Neelima does not copy, merge or
   reinterpret those rules; it relies on them. Anything the user's rules ignore is not captured.

4. **Generated-directory defaults — only with a manifest, only for known tool output.** Neelima adds
   these patterns only when the manifest that produces the directory exists in the same directory:

   | Directory | Required manifest |
   | --- | --- |
   | `node_modules/`, `.next/`, `.nuxt/`, `.svelte-kit/`, `.turbo/`, `.parcel-cache/`, `.vite/` | `package.json` |
   | `target/` | `Cargo.toml` |
   | `.venv/`, `venv/`, `.pytest_cache/`, `.mypy_cache/`, `.ruff_cache/`, `*.egg-info/` | `pyproject.toml`, `setup.py`, `requirements.txt` or `Pipfile` |
   | `__pycache__/` (at any depth) | none — compiled bytecode is always generated |

   Manifests are searched to a depth of three directories (workspace root, plus two levels, e.g.
   `packages/app`). Deeper generated trees are captured unless the user's own rules ignore them:
   missing source is a worse failure than a larger snapshot.

5. **Never excluded by name.** `vendor/`, `build/`, `dist/`, `out/`, `bin/`, `obj/`, `coverage/`,
   `docs/`, `assets/` and similar are **not** in the default set. They are routinely committed
   source (Go and PHP `vendor`, published `dist`, checked-in `build` scripts). If the user's rules
   ignore them, rule 3 already handles it.

6. **User control: `<workspace>/.checkpointignore`.** Optional file at the workspace root, Git-ignore
   syntax, applied **after** the defaults so it can both add and subtract:

   ```
   # capture one more directory in checkpoints
   *.parquet
   large-fixtures/

   # do not skip the installed dependencies in this project
   !node_modules
   ```

   A negation matching a default removes that default entirely (a nested directory cannot be
   re-included from inside an excluded parent, so the pattern is dropped rather than emitted and
   negated). Negations are consumed as control signals and never written to the exclude file, so
   `.checkpointignore` cannot un-exclude a secret rule from rule 2. The file itself is captured by
   snapshots — it is part of the project's configuration. If the file exists but cannot be read,
   the snapshot fails with that error instead of capturing something the user asked to exclude.

7. **Nothing is silent.** Each snapshot records the workspace entries it did **not** capture in its
   commit body (`neelima-excluded: …`, directory-collapsed, capped). `ui_checkpoint_create` returns
   that list, and `ui_checkpoint_restore_preview` returns it for the chosen snapshot, so the restore
   confirmation states what the snapshot does not contain. Entries produced by the user's own
   ignore rules are listed too: "not captured" is the honest description, whatever the reason.

8. **Restore never deletes what it did not capture.** Restore removes only files tracked by the
   chosen snapshot's index and preserves untracked files. Excluded directories (an installed
   `node_modules`, a `.venv`) therefore survive a restore; they are not removed and not overwritten.

## Consequences to know about

- A checkpoint is not a byte-for-byte disk image. Restoring an older snapshot does not rebuild build
  output; the tools regenerate it.
- Renaming a manifest, or adding one, changes what the next snapshot captures. That is why rule 7
  reports the difference instead of hiding it.
- Excluding generated trees makes cold snapshots small and fast, but a project whose only copy of a
  generated artefact is in the workspace (for example a checked-in `dist/` that no rule ignores) is
  still captured, because rule 5 leaves that decision to the user's own rules.
- The secret rules are filename-based. A credential in a file with an ordinary name is still
  captured; review what you checkpoint.
