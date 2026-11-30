# 3S-5D — Documentation relocation stabilization

Status: **content reconciliation complete; Git stabilization pending**. No staging, commit or push was performed.

This record maps the 46 tracked root-level documentation deletions to their replacement or consolidation destinations. It also records the five intentional content differences, the link-audit result, and the 3S-5 index correction. The proposed staging manifest is separate: [PHASE3S-5D-STAGING-MANIFEST.md](PHASE3S-5D-STAGING-MANIFEST.md).

## Baseline and method

- Branch: `checkpoint/3s4b-closure`
- HEAD: `ee650b3723fdcf7a5b767035bf00787ef3fa016f`
- Worktree: 158 porcelain entries (46 deletions, 72 modifications, 40 untracked entries / 134 files), 0 staged.
- The 46 originals were read from `HEAD` and compared with the current replacement files after normalising CRLF. The comparison used non-empty lines and, for compatibility pointers, followed the pointer to its target.
- No source, test, settings, dependency, or `.tmp/` file was changed by this checkpoint.
- No historical record was rewritten. Consolidated files preserve the source records below a clearly labelled consolidation header.

## 46-file mapping

| # | Original tracked path | Replacement / consolidation target | Form | Content result |
| --- | --- | --- | --- | --- |
| 1 | `docs/ADAPTERS.md` | [docs/diagnostics/ADAPTERS.md](../../diagnostics/ADAPTERS.md) | Standalone | 100% |
| 2 | `docs/BROWSER-TESTING.md` | [docs/diagnostics/BROWSER-TESTING.md](../../diagnostics/BROWSER-TESTING.md) | Standalone | 100% |
| 3 | `docs/BROWSER-THREAT-MODEL.md` | [docs/diagnostics/BROWSER-THREAT-MODEL.md](../../diagnostics/BROWSER-THREAT-MODEL.md) | Standalone | 100% |
| 4 | `docs/BROWSER_EXTENSION.md` | [docs/diagnostics/BROWSER_EXTENSION.md](../../diagnostics/BROWSER_EXTENSION.md) | Standalone | Current-status correction; see exception 1 |
| 5 | `docs/CHECKPOINT-EXCLUSIONS.md` | [docs/diagnostics/CHECKPOINT-EXCLUSIONS.md](../../diagnostics/CHECKPOINT-EXCLUSIONS.md) | Standalone | 100% |
| 6 | `docs/ICON-CUSTOMIZATION-PROPOSAL.md` | [docs/diagnostics/ICON-CUSTOMIZATION-PROPOSAL.md](../../diagnostics/ICON-CUSTOMIZATION-PROPOSAL.md) | Standalone | 100% |
| 7 | `docs/PHASE-0-REPORT.md` | [docs/phases/phase-0/PHASE-0-REPORT.md](../phase-0/PHASE-0-REPORT.md) | Standalone; [diagnostics pointer](../../diagnostics/PHASE-0-REPORT.md) | 100% target; one link path changed |
| 8 | `docs/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md` | [docs/phases/phase-3/PHASE3Q-1-CONSOLIDATED-AUDIT.md](PHASE3Q-1-CONSOLIDATED-AUDIT.md) | Consolidated; [pointer](PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md) | 100% |
| 9 | `docs/PHASE3Q-1-UI-UX-AUDIT.md` | [docs/phases/phase-3/PHASE3Q-1-CONSOLIDATED-AUDIT.md](PHASE3Q-1-CONSOLIDATED-AUDIT.md) | Consolidated; [pointer](PHASE3Q-1-UI-UX-AUDIT.md) | 100% |
| 10 | `docs/PHASE3Q-3C-SETTINGS-DIALOGS.md` | [docs/phases/phase-3/PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md](PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md) | Consolidated; [pointer](PHASE3Q-3C-SETTINGS-DIALOGS.md) | 100% |
| 11 | `docs/PHASE3Q-3C-SETTINGS-VISUAL-PASS.md` | [docs/phases/phase-3/PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md](PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md) | Consolidated; [pointer](PHASE3Q-3C-SETTINGS-VISUAL-PASS.md) | 100% |
| 12 | `docs/PHASE3Q-3C-TOPBAR-REPAIR.md` | [docs/phases/phase-3/PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md](PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md) | Consolidated; [pointer](PHASE3Q-3C-TOPBAR-REPAIR.md) | 100% |
| 13 | `docs/PHASE3Q-4A-ACCESSIBILITY.md` | [docs/phases/phase-3/PHASE3Q-4A-ACCESSIBILITY.md](PHASE3Q-4A-ACCESSIBILITY.md) | Standalone | 100% |
| 14 | `docs/PHASE3Q-4B-FOCUS-ANNOUNCEMENTS.md` | [docs/phases/phase-3/PHASE3Q-4B-FOCUS-ANNOUNCEMENTS.md](PHASE3Q-4B-FOCUS-ANNOUNCEMENTS.md) | Standalone | 100% |
| 15 | `docs/PHASE3Q-4C-MOTION-TERMINAL-FOCUS.md` | [docs/phases/phase-3/PHASE3Q-4C-MOTION-TERMINAL-FOCUS.md](PHASE3Q-4C-MOTION-TERMINAL-FOCUS.md) | Standalone | 100% |
| 16 | `docs/PHASE3Q-4D-FINAL-NATIVE-ACCEPTANCE.md` | [docs/phases/phase-3/PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md](PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md) | Consolidated; [pointer](PHASE3Q-4D-FINAL-NATIVE-ACCEPTANCE.md) | 100% target; consolidation header and link paths; see exception 5 |
| 17 | `docs/PHASE3Q-4D-FINAL-VERIFICATION-MIXED-UPDATE.md` | [docs/phases/phase-3/PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md](PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md) | Consolidated; [pointer](PHASE3Q-4D-FINAL-VERIFICATION-MIXED-UPDATE.md) | 100% |
| 18 | `docs/PHASE3Q-4D-FOLLOWUP-EDITED-UPDATE.md` | [docs/phases/phase-3/PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md](PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md) | Consolidated; [pointer](PHASE3Q-4D-FOLLOWUP-EDITED-UPDATE.md) | 100% |
| 19 | `docs/PHASE3R-1-STARTUP-AUDIT.md` | [docs/phases/phase-3/PHASE3R-1-STARTUP-AUDIT.md](PHASE3R-1-STARTUP-AUDIT.md) | Standalone | 100% |
| 20 | `docs/PHASE3R-2-BOOT-LIFECYCLE-HARDENING.md` | [docs/phases/phase-3/PHASE3R-2-BOOT-LIFECYCLE-HARDENING.md](PHASE3R-2-BOOT-LIFECYCLE-HARDENING.md) | Standalone | 100% |
| 21 | `docs/PHASE3R-3-SPLASH-SCREEN.md` | [docs/phases/phase-3/PHASE3R-3-SPLASH-SCREEN.md](PHASE3R-3-SPLASH-SCREEN.md) | Standalone | 100% |
| 22 | `docs/PHASE3R-4A-MODE-SELECTION-AUDIT.md` | [docs/phases/phase-3/PHASE3R-4A-MODE-SELECTION-AUDIT.md](PHASE3R-4A-MODE-SELECTION-AUDIT.md) | Standalone | 100% |
| 23 | `docs/PHASE3R-4B-MODE-SELECTION.md` | [docs/phases/phase-3/PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md](PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md) | Consolidated; [pointer](PHASE3R-4B-MODE-SELECTION.md) | 100% |
| 24 | `docs/PHASE3R-4B-VERIFICATION.md` | [docs/phases/phase-3/PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md](PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md) | Consolidated; [pointer](PHASE3R-4B-VERIFICATION.md) | 100% |
| 25 | `docs/PHASE3R-4E-EXECUTION-CHECK-INVESTIGATION.md` | [docs/phases/phase-3/PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md](PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md) | Consolidated; [pointer](PHASE3R-4E-EXECUTION-CHECK-INVESTIGATION.md) | 100% |
| 26 | `docs/PHASE3R-4E-NATIVE-ACCEPTANCE.md` | [docs/phases/phase-3/PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md](PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md) | Consolidated; [pointer](PHASE3R-4E-NATIVE-ACCEPTANCE.md) | 100% |
| 27 | `docs/PHASE3R-4E-PANEL-RETEST-PROCEDURE.md` | [docs/phases/phase-3/PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md](PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md) | Consolidated; [pointer](PHASE3R-4E-PANEL-RETEST-PROCEDURE.md) | 100% |
| 28 | `docs/PHASE3R-4E-RUST-RUNNER-0XC0000139.md` | [docs/phases/phase-3/PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md](PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md) | Consolidated; [pointer](PHASE3R-4E-RUST-RUNNER-0XC0000139.md) | 100% |
| 29 | `docs/PHASE3S-1-MANIFEST-AND-SHARED-MANAGER.md` | [docs/phases/phase-3/PHASE3S-1-MANIFEST-AND-SHARED-MANAGER.md](PHASE3S-1-MANIFEST-AND-SHARED-MANAGER.md) | Standalone | 100% |
| 30 | `docs/PHASE3S-2-LOCAL-SKILL-LIBRARY.md` | [docs/phases/phase-3/PHASE3S-2-LOCAL-SKILL-LIBRARY.md](PHASE3S-2-LOCAL-SKILL-LIBRARY.md) | Standalone | 100% |
| 31 | `docs/PHASE3S-3-COMPOSER-SKILLS.md` | [docs/phases/phase-3/PHASE3S-3-COMPOSER-SKILLS.md](PHASE3S-3-COMPOSER-SKILLS.md) | Standalone | 100% |
| 32 | `docs/PHASE3S-4-AI-AUTHORING-ISOLATION-DESIGN.md` | [docs/phases/phase-3/PHASE3S-4-AI-AUTHORING-ISOLATION-DESIGN.md](PHASE3S-4-AI-AUTHORING-ISOLATION-DESIGN.md) | Standalone | 100% |
| 33 | `docs/PHASE3S-4A-AI-SKILL-AUTHORING.md` | [docs/phases/phase-3/PHASE3S-4A-AI-SKILL-AUTHORING.md](PHASE3S-4A-AI-SKILL-AUTHORING.md) | Standalone | 100% |
| 34 | `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` | [docs/phases/phase-3/PHASE3S-4B-WEB-AUTHORING-DESIGN.md](PHASE3S-4B-WEB-AUTHORING-DESIGN.md) | Standalone | 100% |
| 35 | `docs/PHASE3S-4B1-CONSENT-PREPARATION.md` | [docs/phases/phase-3/PHASE3S-4B1-CONSENT-PREPARATION.md](PHASE3S-4B1-CONSENT-PREPARATION.md) | Standalone | 100% |
| 36 | `docs/PHASE3S-4B4-NATIVE-ACCEPTANCE.md` | [docs/phases/phase-3/PHASE3S-4B4-NATIVE-ACCEPTANCE.md](PHASE3S-4B4-NATIVE-ACCEPTANCE.md) | Standalone | 100% |
| 37 | `docs/PHASE3S-4B5-CLOSURE.md` | [docs/phases/phase-3/PHASE3S-4B5-CLOSURE.md](PHASE3S-4B5-CLOSURE.md) | Standalone | 100% |
| 38 | `docs/PHASE3S-SKILLS-ARCHITECTURE-AUDIT.md` | [docs/phases/phase-3/PHASE3S-SKILLS-ARCHITECTURE-AUDIT.md](PHASE3S-SKILLS-ARCHITECTURE-AUDIT.md) | Standalone | 100% |
| 39 | `docs/PROTOCOL.md` | [docs/diagnostics/PROTOCOL.md](../../diagnostics/PROTOCOL.md) | Standalone | 100% |
| 40 | `docs/SKILLS.md` | [docs/diagnostics/SKILLS.md](../../diagnostics/SKILLS.md) | Standalone | 100% |
| 41 | `docs/STEP3-PLAN.md` | [docs/diagnostics/STEP3-PLAN.md](../../diagnostics/STEP3-PLAN.md) | Standalone | 100% |
| 42 | `docs/THREAT-MODEL.md` | [docs/diagnostics/THREAT-MODEL.md](../../diagnostics/THREAT-MODEL.md) | Standalone | 100% |
| 43 | `docs/VIDEO-DRIVEN-REPAIR-REPORT.md` | [docs/phases/phase-3/VIDEO-DRIVEN-REPAIR-REPORT.md](VIDEO-DRIVEN-REPAIR-REPORT.md) | Standalone; [diagnostics pointer](../../diagnostics/VIDEO-DRIVEN-REPAIR-REPORT.md) | 100% target; one link path changed |
| 44 | `docs/WEBVIEW2-DIAGNOSTICS-SCOPE.md` | [docs/diagnostics/WEBVIEW2-DIAGNOSTICS-SCOPE.md](../../diagnostics/WEBVIEW2-DIAGNOSTICS-SCOPE.md) | Standalone | 100% target; eight link paths changed |
| 45 | `docs/spike-report-windows-run2.md` | [docs/phases/phase-0/spike-report-windows-run2.md](../phase-0/spike-report-windows-run2.md) | Standalone; [diagnostics pointer](../../diagnostics/spike-report-windows-run2.md) | 100% |
| 46 | `docs/spike-report-windows.md` | [docs/phases/phase-0/spike-report-windows.md](../phase-0/spike-report-windows.md) | Standalone; [diagnostics pointer](../../diagnostics/spike-report-windows.md) | 100% |

## Consolidated records and pointers

The consolidation targets contain the complete source records, in order, below a labelled header:

- [PHASE3Q-1-CONSOLIDATED-AUDIT.md](PHASE3Q-1-CONSOLIDATED-AUDIT.md) contains both 3Q-1 audits.
- [PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md](PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md) contains all three 3Q-3C reports.
- [PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md](PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md) contains all three 3Q-4D records.
- [PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md](PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md) contains both 4B records.
- [PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md](PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md) contains all four 4E records.

The compatibility pointers under `docs/diagnostics/` and `docs/phases/phase-3/` are short redirects, not duplicate full records.

## Five intentional content differences

1. **`BROWSER_EXTENSION.md`** — current-status correction. The replacement states that the backend router, in-app listener and stdio host source exist; the setting `browser_bridge_enabled` is off by default; setup starts the listener only when enabled; the handler returns `BRIDGE_DISABLED` while off; and the peer-image check exists. These claims were checked against `src-tauri/src/lib.rs`, `src-tauri/src/native_host.rs`, `src-tauri/src/settings.rs` and `native-host/`. Historical acceptance claims were not removed.
2. **`PHASE-0-REPORT.md`** — one relative link target changed from the old root path to `docs/diagnostics/THREAT-MODEL.md`. No report text, result, date or verdict changed.
3. **`VIDEO-DRIVEN-REPAIR-REPORT.md`** — one relative link target changed from the old root path to `docs/diagnostics/SKILLS.md`. No report content changed.
4. **`WEBVIEW2-DIAGNOSTICS-SCOPE.md`** — eight relative source links changed from `../src-tauri/...` to `../../src-tauri/...` because the document moved one directory deeper. No technical content changed.
5. **`PHASE3Q-4D-FINAL-NATIVE-ACCEPTANCE.md`** — the consolidated file adds a labelled header and changes two relative UI/CSS links. The acceptance text, results, dates and limitations are preserved.

No historical test count, acceptance verdict, rejection, date or limitation was rewritten.

## Link audit

Final documentation-only audit:

- Markdown files checked: **85** (76 under `docs/`, 9 at the repository root).
- Local Markdown links checked: **204**.
- Broken local links in the final tree: **0**.
- Broken links found and corrected during this checkpoint: **4** (the new log entry's four relative phase links initially resolved from the repository root; all four were corrected before the final audit).
- Remaining unresolved local links: **0**.
- External URLs and anchor targets were not fetched or validated; only local file destinations were checked.

The audit resolves links relative to the containing document, follows relative paths, and treats a destination as valid only when it exists. It does not create placeholders for missing files.

## Status consistency

- [docs/phases/README.md](../README.md) records 3S-5 as in progress; patches 1/1A/1B accepted at code/test level; documentation Git stabilization pending; detach, dry run, export/import and 3S-6 not started.
- [PHASE3S-CONSOLIDATED-IMPLEMENTATION.md](PHASE3S-CONSOLIDATED-IMPLEMENTATION.md) now has a 3S-5 row and a current-status table with the same distinctions.
- The project log contains the Patch 1, 1A and 1B records and the 3S-5D record appended without rewriting earlier entries.
- No record claims full 3S-5 completion, detach authorization, export/import completion, 3S-6 completion, or native GUI acceptance.

## Git state and staging

The 46 originals remain tracked deletions and the replacement tree is untracked. This checkpoint did not stage or commit anything. The proposed path-by-path staging manifest is [PHASE3S-5D-STAGING-MANIFEST.md](PHASE3S-5D-STAGING-MANIFEST.md).

## Limitations

- The relocation is content-complete but not recorded in Git until a separately authorized staging/commit operation.
- The 3S-5D link audit checks local Markdown destinations; it does not validate external URL reachability or Markdown anchor targets.
- No application tests or native GUI verification were run for this documentation-only checkpoint.
- Unrelated untracked reference assets and screenshots are preserved but are not part of this relocation manifest.
