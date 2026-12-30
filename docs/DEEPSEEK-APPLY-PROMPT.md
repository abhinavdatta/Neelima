# DeepSeek apply prompt — how to bring a Neelima source zip onto your PC safely

This document is for the owner. It contains a ready-to-paste prompt for
DeepSeek (or any capable local coding agent) whose job is to apply one of the
delivered `neelima-source-...zip` files onto the local working copy of the
project **without breaking anything**.

Copy everything inside the block below into DeepSeek, then fill in the two
paths it asks for (the zip location and the project folder on your PC).
Keep the structure; DeepSeek works best when the rules are explicit.

---

## The prompt (paste this)

```text
You are working on my Windows PC, inside my local Neelima project. Your only
task is to apply a source zip I downloaded onto this project WITHOUT breaking
the app. You are not asked to redesign, refactor, improve or clean anything
that the zip does not touch. If an instruction below conflicts with what you
want to do "for fun", the instruction wins.

INPUTS (fill these in):
- ZIP: <full path to neelima-source-2.7.0-*.zip>
- PROJECT: <full path to my local Neelima folder, the one containing
  package.json, ui/, src-tauri/>

WHAT THE ZIP IS:
A full source snapshot of the project at version 2.7.0, produced from the
same codebase as my local copy. It contains source trees (ui/, src-tauri/,
browser-extension/, native-host/, scripts/, docs/, packaging/), manifests
(package.json, Cargo.toml, tauri.conf.json, lockfiles) and documents
(CHANGELOG.md, README.md, INSTALL.md, docs/). It does NOT contain
node_modules, target/ build output, or any of my personal app data.

WHAT CHANGED IN THIS ZIP (v2.7.0 versus my v2.6.3 copy):
1. Every Settings page now uses the shared card layout (icon chip, one-line
   description, control). Files most affected:
   ui/src/components/SettingsModal.tsx, ui/src/verde.css, ui/src/styles.css.
2. Developer Mode "In-app checks" became "Test phases" (ten phases, run all
   or per phase). Files most affected:
   ui/src/developer/DeveloperMode.tsx, ui/src/developer/developer.css,
   ui/src/developer/diagnostics/inspect.ts.
3. CHANGELOG.md was rewritten without dates/timestamps; the generated file
   ui/src/changelog/releases.generated.ts was regenerated from it;
   ui/src/components/ReleaseHistory.tsx hides the empty date field.
4. Version manifests moved 2.6.3 -> 2.7.0 (ui/package.json,
   ui/package-lock.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml,
   Cargo.lock line for the neelima package).
5. Test updates: ui/tests/settings-jsdom.test.js (browser-bridge switch
   anatomy), ui/tests/aurora-css.test.js (new panel marker),
   ui/tests/changelog-data.test.js (30 releases, no timestamps),
   ui/tests/study-workspace.test.js (version pin 2.7.0).
6. ui/src/legal/licenses.generated.ts may be refreshed if the legal
   generator was re-run.

RULES — read before touching anything:
1. Make a safety net first. Inside PROJECT, run:
       git status
       git checkout -b apply-zip-2.7.0
       git add -A
       git commit -m "snapshot before applying 2.7.0 zip"
   If the folder is not a git repository, FIRST copy the entire project
   folder to <PROJECT>-backup-2.7.0 and work on the copy. Do not proceed
   without one of these two nets.
2. Extract the zip to a temp folder outside the project, e.g.
   %TEMP%\neelima-2.7.0. Never extract it on top of the project.
3. Overlay, do not "merge creatively". Copy from the extracted tree into the
   project, overwriting existing files, exactly these paths:
       ui/src/**          (all source, styles, tests are under ui/tests/**)
       src-tauri/src/** and src-tauri/Cargo.toml, src-tauri/tauri.conf.json
       browser-extension/**, native-host/**, scripts/**, packaging/**
       docs/**
       package.json, package-lock.json, Cargo.toml, Cargo.lock
       CHANGELOG.md, README.md, INSTALL.md, AGENTS.md, LICENSE
   Do not delete files that exist in my project but not in the zip, unless I
   say so. If both exist and the zip lacks a file I rely on, list it and ask.
4. Never touch:
   - node_modules/ and target/ (build output; do not copy them from the zip,
     the zip does not contain them anyway)
   - anything under my Windows %APPDATA% user-data folders for Neelima
     (settings.json, conversations, checkpoints, logs) — the app's saved
     data is not part of this task
   - any secret, key file or .env you find
5. No dependency upgrades beyond what the zip's lockfiles already pin. Do
   not run `npm update`, do not edit Cargo.lock by hand, do not add or
   remove dependencies.
6. No refactors, no renames, no reformatting of files the zip does not
   include, no "while I'm here" fixes. If you notice something broken that
   the zip does not address, report it and stop that line of work.
7. Windows notes: paths can be long — extract with a short temp path. If a
   file is locked (the app or an editor has it open), close it first; never
   force-delete running binaries.

APPLY STEPS:
   Step 1  Verify the nets exist (git branch or backup folder). Say which.
   Step 2  Extract ZIP to the temp folder; print the top-level tree.
   Step 3  Diff first, then copy: for each path group above, copy zip ->
           project. After copying, print a short summary of how many files
           changed per group (use git status --short if available).
   Step 4  Install what the manifests need:
               npm install            (project root)
               npm install            (inside ui/, if it has its own lock)
   Step 5  Verify, in this order, and STOP on the first failure:
               npx tsc --noEmit -p ui/tsconfig.json
               cd ui && npx vite build
               npm run test:ui        (project root; large suite, be patient)
               npm run changelog:check
               cargo check            (only if a Rust toolchain is installed;
                                       otherwise skip and report it skipped)
   Step 6  Report: files changed, test counts (pass/fail), and anything you
           skipped with the reason.

ROLLBACK (if any verification step fails and you cannot fix it by using the
zip's own files):
   git checkout main            (or: ) restore the backup folder over the
   project, then delete the temp extraction. Tell me exactly what failed
   before rolling back — the failure output, not just the exit code.

DEFINITION OF DONE:
- All files from the zip applied; nothing extra changed (show `git status`
  output as proof when available).
- tsc clean, vite build green, the UI test suite passes with at most the
  known environment-specific skips, changelog:check ok.
- The app still launches from source (`npm run tauri dev` or your usual
  command) and Settings opens with the new card layout; Developer Mode's
  Test phases tab lists ten phases.
Write a short final report: what was applied, what was verified, what was
skipped and why. Do not start any other work afterwards.
```

---

## Notes for the owner

- The zip never contains your personal app data, so applying it cannot touch
  your conversations, checkpoints or settings files. Those live in
  `%APPDATA%`, outside the project folder.
- The two nets (git branch or folder copy) are what make this safe. Do not
  skip them even if DeepSeek promises to be careful.
- If DeepSeek proposes extra changes (dependency bumps, refactors, renamed
  files), answer "no — stick to the rules in the prompt".
- After applying, the honest way to confirm is the app itself: Settings
  should show the card layout on every page, and Debug Mode
  (Ctrl + Shift + Alt + D) → Test phases should list ten phases.
- If you would rather apply it by hand without an agent: the zip is a plain
  overlay. Extract it, copy the paths listed in step 3 over your project,
  run the step 5 commands in order. Nothing more is needed.
