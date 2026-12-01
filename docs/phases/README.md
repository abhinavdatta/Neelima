# Phase documentation

Phase records are grouped in a dedicated folder for each project phase. Older root-level filenames are short compatibility pointers; the maintained reports live in the folders below. The consolidated documents summarize related work, while the linked reports retain their detailed implementation and acceptance records.

- [Phase 0](phase-0/PHASE-0-REPORT.md)
- [Phase 0 spike runs](phase-0/PHASE-0-SPIKE-CONSOLIDATED.md)
- [Phase 3Q](phase-3/PHASE3Q-1-CONSOLIDATED-AUDIT.md)
  - [3Q-1 consolidated audit](phase-3/PHASE3Q-1-CONSOLIDATED-AUDIT.md)
  - [3Q-3C consolidated UI repair](phase-3/PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md)
  - [3Q-4D consolidated acceptance](phase-3/PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md)
- [Phase 3H and later provider bridge diagnostics](phase-3/PHASE3-LIVE-BRIDGE-LOG.md)
- [Phase 3R](phase-3/PHASE3R-1-STARTUP-AUDIT.md)
  - [3R-4B consolidated mode selection](phase-3/PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md)
  - [3R-4E consolidated acceptance](phase-3/PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md)
- [Phase 3S](phase-3/PHASE3S-CONSOLIDATED-IMPLEMENTATION.md)
  - [3S consolidated implementation and acceptance](phase-3/PHASE3S-CONSOLIDATED-IMPLEMENTATION.md)
- [Phase 3Q video-driven UI repair](phase-3/VIDEO-DRIVEN-REPAIR-REPORT.md)

## Current phase status

These are the states recorded by the linked reports; this index does not add an acceptance of its own.

- **3Q-2b** — accepted and closed.
- **3R-4E** — still partial: the execution-check mismatch is fixed in source but the native panel was not re-run. This is a separate outstanding item and is not part of 3S.
- **3S-4b-5** — PASS WITH OBSERVATIONS, accepted and closed (2026-11-22).
- **3S-5** — in progress; Patch 1 (install-over-local protection), Patch 1A (strict provenance and shared mutation lock) and Patch 1B (deterministic test isolation and installed-row regression coverage) are implemented and independently accepted at code/test level. Documentation relocation was committed in 3S-5E (`023a641`) and its current-status corrections in 3S-5H (`bf9ae8b`), so the documentation baseline is recorded in Git. GitHub-to-local detach is implemented and accepted at code/test level (3S-5J-A to 3S-5J-D) and in the native Windows application (3S-5J-E); see the [detach record](phase-3/PHASE3S-5J-DETACH-IMPLEMENTATION.md). Local detach dry runs, export/import and 3S-6 are not started and remain unauthorized; 3S-5 is not complete.
- **3S-6** — not authorized.

Screenshots remain in [`../screenshots/`](../screenshots/). Temporary `.tmp/` evidence stays in its original location and is not documentation source.
