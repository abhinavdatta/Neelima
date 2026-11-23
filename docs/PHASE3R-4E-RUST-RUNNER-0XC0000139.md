# Phase 3R-4E — `0xC0000139` Rust Test-Runner Failure: Investigation

**Status:** Root-caused. Not a product, Rust or toolchain defect; it is the Windows loader
rejecting a test executable that lacks the comctl32 v6 manifest, which the repository's own
runner already supplies. **No source change was made in this checkpoint.**
**Scope:** The full/linked Rust test-runner failure (`STATUS_ENTRYPOINT_NOT_FOUND`) recorded
during 3R-4E. The execution-check fix was not touched and no native UI test was repeated.

## Symptom

```
cargo test --lib settings::tests   (in a disposable copy / separate target dir)
...
process didn't exit successfully: `...\target\debug\deps\neelima_lib-<hash>.exe`
(exit code: 0xc0000139, STATUS_ENTRYPOINT_NOT_FOUND)
```

The process aborts at load, before `main`, so the harness prints no test results. Cargo reports
this as a test failure even though no test ran.

## Root cause

`neelima_lib`'s unit-test executable links wry/tauri, whose Windows dialog chain imports
`TaskDialogIndirect` from **comctl32 v6**. An executable that does not declare the v6
side-by-side dependency binds the in-box comctl32 v5, which has no such export, and the loader
aborts with `0xC0000139`.

Two facts make this specific to the lib test target:

1. The executable has **no embedded manifest** — verified with `objdump -p` (it imports
   `comctl32.dll`) and by scanning for the UTF-16 `Microsoft.Windows.Common-Controls` string
   (0 hits).
2. Cargo does not apply the test link-arg channel to the lib's own unit-test target, and the app
   binary already embeds tauri-build's manifest, so a blanket link arg would create a duplicate
   `MANIFEST` resource. The repository therefore ships the v6 dependency as an **external**
   sibling file, `<exe>.manifest`.

That workaround is already implemented and documented:

- `src-tauri/tests/app.manifest` selects `Microsoft.Windows.Common-Controls` v6.
- `scripts/test-rust.mjs` runs `cargo test --no-run`, writes that manifest next to every `.exe`
  under the target dir's `debug`/`release` `deps`, then runs the suite.
- `package.json` exposes it as `test:rust`, and `README.md` says to use `npm run test:rust`, not
  a bare `cargo test`, and states the `0xc0000139` cause.

## Evidence

| Check | Command / observation | Result |
|---|---|---|
| Import present | `objdump -p <neelima_lib exe> \| grep "DLL Name"` | `comctl32.dll` imported |
| Manifest not embedded | `strings -el <exe> \| grep -ci common-controls` | `0` |
| Manifest selects v6 | `src-tauri/tests/app.manifest` | `<dependency>` on Common-Controls v6 |
| Sibling removed | rename `<exe>.manifest` away, run `<exe> --list` | exit `-1073741511` = `0xC0000139`, 0 stdout/stderr bytes |
| Sibling supplied by runner | `node scripts/test-rust.mjs --lib` | **358 passed / 0 failed**, exit 0 |
| Runner on focused module | `node scripts/test-rust.mjs --lib agent::tests` | **39 passed / 0 failed**, exit 0 |
| Harness patch log | `runner-lib.log` line 7 | `comctl32 v6 manifest written next to 0 test/binary exe(s).` (already written by the focused run) |

The `0 test/binary exe(s)` count is expected on the second run: the script rewrites a manifest
only when its bytes differ, so the previously patched files are left alone.

One incidental behavior worth recording: after deleting the sibling manifest and restoring the
same bytes **without relinking**, the already-built exe kept failing with `0xC0000139`; removing
and relinking the exe restored it. The script's build-then-patch order avoids this state. It is a
Windows image/SxS association quirk on an artifact, not a repository defect.

## Why the 3R-4E isolated run failed

The isolated acceptance copy used a bare:

```
cargo test --locked --manifest-path Cargo.toml --lib settings::tests
```

with its own target directory. That bypassed `scripts/test-rust.mjs`, so no sibling manifests
existed for the newly built lib test exe, and the loader aborted before the harness. Compilation
had succeeded; no test result was produced. The separate 12/12 settings harness result came from
a standalone shim and is unaffected by this failure.

So the earlier classification "unresolved full linked Rust runner failure" should be corrected:
the executable is not broken and the tests are not failing — the invocation omitted the
repository's Windows loader workaround.

## What is still true

- A bare `cargo test` in a **fresh** target directory will still abort on Windows. The supported
  command remains `npm run test:rust` (equivalently `node scripts/test-rust.mjs`).
- No guard prevents a future isolated run from bypassing the script and repeating this
  misdiagnosis. Options, not implemented because they are tooling decisions:
  - a `.cargo/config.toml` `[target.'cfg(windows)'] runner` that writes the sibling manifest and
    then executes the test binary, making bare `cargo test` work; or
  - leaving the documented wrapper as the only supported path and repeating the requirement in
    acceptance checklists.
- `cargo test --lib` in the working tree passes only because sibling manifests from prior
  runner runs are present; that is why the failure is intermittent across copies, not across
  code changes.

## Status impact

- The `0xC0000139` entry is no longer an unexplained blocker; it is a documented invocation
  requirement with a working supported path (358/358 through the runner).
- 3R-4E remains **partial**, unchanged: the browser-bridge approval path is deferred pending
  transport integration, and the corrected execution-check panel has not been re-verified
  natively.
- 3R-4B remains **implementation verified; native acceptance pending**.
- No UI, Rust source, security boundary or acceptance behavior was changed here. Build artifacts
  under `target/` were relinked during the A/B; they are ignored by Git, and all `.tmp/` evidence
  was preserved.

## Reproduction commands

```powershell
# Supported path (works from a clean target dir):
node scripts/test-rust.mjs --lib

# A/B on the loader requirement (artifact-level, no source change):
objdump -p target/debug/deps/neelima_lib-<hash>.exe | grep "DLL Name"
strings -el target/debug/deps/neelima_lib-<hash>.exe | grep -ci common-controls
# move <exe>.manifest away -> exe exits -1073741511 (0xC0000139) with no output
# restore/rebuild -> runner's manifest patch -> tests execute
```
