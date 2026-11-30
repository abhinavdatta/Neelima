# 3S-5D proposed Git staging manifest

Status: **proposal only — not executed**. No `git add`, commit, push, reset, clean, stash, restore, checkout or switch was run. This manifest is for a separately authorized staging/commit operation.

Source record: [PHASE3S-5D-DOCUMENTATION-RELOCATION.md](PHASE3S-5D-DOCUMENTATION-RELOCATION.md). The 46-original mapping and the five intentional content differences are recorded there.

## Summary

| Classification | Count |
| --- | ---: |
| Original tracked documents to remove from Git | 46 |
| Replacement, consolidation, and compatibility-pointer documents to add | 55 |
| New/updated index and status records | 2 |
| Updated project work-done log | 1 |
| New 3S-5D documentation records | 2 |
| Existing tracked documentation modified | 0 |
| **Total path actions** | **106** |

The 46 deletions and 55 additions are a relocation, not forty-six independent removals. Shared consolidation targets are listed once. Compatibility pointers are distinct files and are listed separately.

## 1. Tracked documents to remove from Git — 46

| Action | Path | Note |
| --- | --- | --- |
| `D` | `docs/ADAPTERS.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/BROWSER-TESTING.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/BROWSER-THREAT-MODEL.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/BROWSER_EXTENSION.md` | Replaced under `docs/diagnostics/`; current-status correction. |
| `D` | `docs/CHECKPOINT-EXCLUSIONS.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/ICON-CUSTOMIZATION-PROPOSAL.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/PHASE-0-REPORT.md` | Replaced under `docs/phases/phase-0/`; diagnostics pointer added. |
| `D` | `docs/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md` | Consolidated into `PHASE3Q-1-CONSOLIDATED-AUDIT.md`; pointer added. |
| `D` | `docs/PHASE3Q-1-UI-UX-AUDIT.md` | Consolidated into `PHASE3Q-1-CONSOLIDATED-AUDIT.md`; pointer added. |
| `D` | `docs/PHASE3Q-3C-SETTINGS-DIALOGS.md` | Consolidated into `PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md`; pointer added. |
| `D` | `docs/PHASE3Q-3C-SETTINGS-VISUAL-PASS.md` | Consolidated into `PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md`; pointer added. |
| `D` | `docs/PHASE3Q-3C-TOPBAR-REPAIR.md` | Consolidated into `PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md`; pointer added. |
| `D` | `docs/PHASE3Q-4A-ACCESSIBILITY.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3Q-4B-FOCUS-ANNOUNCEMENTS.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3Q-4C-MOTION-TERMINAL-FOCUS.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3Q-4D-FINAL-NATIVE-ACCEPTANCE.md` | Consolidated into `PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md`; pointer added. |
| `D` | `docs/PHASE3Q-4D-FINAL-VERIFICATION-MIXED-UPDATE.md` | Consolidated into `PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md`; pointer added. |
| `D` | `docs/PHASE3Q-4D-FOLLOWUP-EDITED-UPDATE.md` | Consolidated into `PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md`; pointer added. |
| `D` | `docs/PHASE3R-1-STARTUP-AUDIT.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3R-2-BOOT-LIFECYCLE-HARDENING.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3R-3-SPLASH-SCREEN.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3R-4A-MODE-SELECTION-AUDIT.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3R-4B-MODE-SELECTION.md` | Consolidated into `PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md`; pointer added. |
| `D` | `docs/PHASE3R-4B-VERIFICATION.md` | Consolidated into `PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md`; pointer added. |
| `D` | `docs/PHASE3R-4E-EXECUTION-CHECK-INVESTIGATION.md` | Consolidated into `PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md`; pointer added. |
| `D` | `docs/PHASE3R-4E-NATIVE-ACCEPTANCE.md` | Consolidated into `PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md`; pointer added. |
| `D` | `docs/PHASE3R-4E-PANEL-RETEST-PROCEDURE.md` | Consolidated into `PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md`; pointer added. |
| `D` | `docs/PHASE3R-4E-RUST-RUNNER-0XC0000139.md` | Consolidated into `PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md`; pointer added. |
| `D` | `docs/PHASE3S-1-MANIFEST-AND-SHARED-MANAGER.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3S-2-LOCAL-SKILL-LIBRARY.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3S-3-COMPOSER-SKILLS.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3S-4-AI-AUTHORING-ISOLATION-DESIGN.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3S-4A-AI-SKILL-AUTHORING.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3S-4B1-CONSENT-PREPARATION.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3S-4B4-NATIVE-ACCEPTANCE.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3S-4B5-CLOSURE.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PHASE3S-SKILLS-ARCHITECTURE-AUDIT.md` | Replaced under `docs/phases/phase-3/`. |
| `D` | `docs/PROTOCOL.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/SKILLS.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/STEP3-PLAN.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/THREAT-MODEL.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/VIDEO-DRIVEN-REPAIR-REPORT.md` | Replaced under `docs/phases/phase-3/`; diagnostics pointer added. |
| `D` | `docs/WEBVIEW2-DIAGNOSTICS-SCOPE.md` | Replaced under `docs/diagnostics/`. |
| `D` | `docs/spike-report-windows-run2.md` | Replaced under `docs/phases/phase-0/`; diagnostics pointer added. |
| `D` | `docs/spike-report-windows.md` | Replaced under `docs/phases/phase-0/`; diagnostics pointer added. |

## 2. Replacement, consolidation, and pointer files to add — 55

### Diagnostics — 15

| Action | Path | Classification | Contains |
| --- | --- | --- | --- |
| `A` | `docs/diagnostics/ADAPTERS.md` | Replacement | `docs/ADAPTERS.md` |
| `A` | `docs/diagnostics/BROWSER-TESTING.md` | Replacement | `docs/BROWSER-TESTING.md` |
| `A` | `docs/diagnostics/BROWSER-THREAT-MODEL.md` | Replacement | `docs/BROWSER-THREAT-MODEL.md` |
| `A` | `docs/diagnostics/BROWSER_EXTENSION.md` | Replacement | `docs/BROWSER_EXTENSION.md`; current-status correction |
| `A` | `docs/diagnostics/CHECKPOINT-EXCLUSIONS.md` | Replacement | `docs/CHECKPOINT-EXCLUSIONS.md` |
| `A` | `docs/diagnostics/ICON-CUSTOMIZATION-PROPOSAL.md` | Replacement | `docs/ICON-CUSTOMIZATION-PROPOSAL.md` |
| `A` | `docs/diagnostics/PHASE-0-REPORT.md` | Compatibility pointer | Points to `docs/phases/phase-0/PHASE-0-REPORT.md` |
| `A` | `docs/diagnostics/PROTOCOL.md` | Replacement | `docs/PROTOCOL.md` |
| `A` | `docs/diagnostics/SKILLS.md` | Replacement | `docs/SKILLS.md` |
| `A` | `docs/diagnostics/STEP3-PLAN.md` | Replacement | `docs/STEP3-PLAN.md` |
| `A` | `docs/diagnostics/THREAT-MODEL.md` | Replacement | `docs/THREAT-MODEL.md` |
| `A` | `docs/diagnostics/VIDEO-DRIVEN-REPAIR-REPORT.md` | Compatibility pointer | Points to `docs/phases/phase-3/VIDEO-DRIVEN-REPAIR-REPORT.md` |
| `A` | `docs/diagnostics/WEBVIEW2-DIAGNOSTICS-SCOPE.md` | Replacement | `docs/WEBVIEW2-DIAGNOSTICS-SCOPE.md` |
| `A` | `docs/diagnostics/spike-report-windows-run2.md` | Compatibility pointer | Points to `docs/phases/phase-0/spike-report-windows-run2.md` |
| `A` | `docs/diagnostics/spike-report-windows.md` | Compatibility pointer | Points to `docs/phases/phase-0/spike-report-windows.md` |

### Phase 0 — 3

| Action | Path | Classification | Contains |
| --- | --- | --- | --- |
| `A` | `docs/phases/phase-0/PHASE-0-REPORT.md` | Replacement | `docs/PHASE-0-REPORT.md` |
| `A` | `docs/phases/phase-0/spike-report-windows-run2.md` | Replacement | `docs/spike-report-windows-run2.md` |
| `A` | `docs/phases/phase-0/spike-report-windows.md` | Replacement | `docs/spike-report-windows.md` |

### Phase 3 — consolidated records — 5

| Action | Path | Classification | Contains |
| --- | --- | --- | --- |
| `A` | `docs/phases/phase-3/PHASE3Q-1-CONSOLIDATED-AUDIT.md` | Consolidated replacement | Two 3Q-1 audits |
| `A` | `docs/phases/phase-3/PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md` | Consolidated replacement | Three 3Q-3C reports |
| `A` | `docs/phases/phase-3/PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md` | Consolidated replacement | Three 3Q-4D records |
| `A` | `docs/phases/phase-3/PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md` | Consolidated replacement | Two 3R-4B records |
| `A` | `docs/phases/phase-3/PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md` | Consolidated replacement | Four 3R-4E records |

### Phase 3 — compatibility pointers — 14

| Action | Path | Points to |
| --- | --- | --- |
| `A` | `docs/phases/phase-3/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md` | `PHASE3Q-1-CONSOLIDATED-AUDIT.md` |
| `A` | `docs/phases/phase-3/PHASE3Q-1-UI-UX-AUDIT.md` | `PHASE3Q-1-CONSOLIDATED-AUDIT.md` |
| `A` | `docs/phases/phase-3/PHASE3Q-3C-SETTINGS-DIALOGS.md` | `PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md` |
| `A` | `docs/phases/phase-3/PHASE3Q-3C-SETTINGS-VISUAL-PASS.md` | `PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md` |
| `A` | `docs/phases/phase-3/PHASE3Q-3C-TOPBAR-REPAIR.md` | `PHASE3Q-3C-CONSOLIDATED-UI-REPAIR.md` |
| `A` | `docs/phases/phase-3/PHASE3Q-4D-FINAL-NATIVE-ACCEPTANCE.md` | `PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md` |
| `A` | `docs/phases/phase-3/PHASE3Q-4D-FINAL-VERIFICATION-MIXED-UPDATE.md` | `PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md` |
| `A` | `docs/phases/phase-3/PHASE3Q-4D-FOLLOWUP-EDITED-UPDATE.md` | `PHASE3Q-4D-CONSOLIDATED-ACCEPTANCE.md` |
| `A` | `docs/phases/phase-3/PHASE3R-4B-MODE-SELECTION.md` | `PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md` |
| `A` | `docs/phases/phase-3/PHASE3R-4B-VERIFICATION.md` | `PHASE3R-4B-CONSOLIDATED-MODE-SELECTION.md` |
| `A` | `docs/phases/phase-3/PHASE3R-4E-EXECUTION-CHECK-INVESTIGATION.md` | `PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md` |
| `A` | `docs/phases/phase-3/PHASE3R-4E-NATIVE-ACCEPTANCE.md` | `PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md` |
| `A` | `docs/phases/phase-3/PHASE3R-4E-PANEL-RETEST-PROCEDURE.md` | `PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md` |
| `A` | `docs/phases/phase-3/PHASE3R-4E-RUST-RUNNER-0XC0000139.md` | `PHASE3R-4E-CONSOLIDATED-ACCEPTANCE.md` |

### Phase 3 — standalone replacements — 18

| Action | Path | Contains |
| --- | --- | --- |
| `A` | `docs/phases/phase-3/PHASE3Q-4A-ACCESSIBILITY.md` | `docs/PHASE3Q-4A-ACCESSIBILITY.md` |
| `A` | `docs/phases/phase-3/PHASE3Q-4B-FOCUS-ANNOUNCEMENTS.md` | `docs/PHASE3Q-4B-FOCUS-ANNOUNCEMENTS.md` |
| `A` | `docs/phases/phase-3/PHASE3Q-4C-MOTION-TERMINAL-FOCUS.md` | `docs/PHASE3Q-4C-MOTION-TERMINAL-FOCUS.md` |
| `A` | `docs/phases/phase-3/PHASE3R-1-STARTUP-AUDIT.md` | `docs/PHASE3R-1-STARTUP-AUDIT.md` |
| `A` | `docs/phases/phase-3/PHASE3R-2-BOOT-LIFECYCLE-HARDENING.md` | `docs/PHASE3R-2-BOOT-LIFECYCLE-HARDENING.md` |
| `A` | `docs/phases/phase-3/PHASE3R-3-SPLASH-SCREEN.md` | `docs/PHASE3R-3-SPLASH-SCREEN.md` |
| `A` | `docs/phases/phase-3/PHASE3R-4A-MODE-SELECTION-AUDIT.md` | `docs/PHASE3R-4A-MODE-SELECTION-AUDIT.md` |
| `A` | `docs/phases/phase-3/PHASE3S-1-MANIFEST-AND-SHARED-MANAGER.md` | `docs/PHASE3S-1-MANIFEST-AND-SHARED-MANAGER.md` |
| `A` | `docs/phases/phase-3/PHASE3S-2-LOCAL-SKILL-LIBRARY.md` | `docs/PHASE3S-2-LOCAL-SKILL-LIBRARY.md` |
| `A` | `docs/phases/phase-3/PHASE3S-3-COMPOSER-SKILLS.md` | `docs/PHASE3S-3-COMPOSER-SKILLS.md` |
| `A` | `docs/phases/phase-3/PHASE3S-4-AI-AUTHORING-ISOLATION-DESIGN.md` | `docs/PHASE3S-4-AI-AUTHORING-ISOLATION-DESIGN.md` |
| `A` | `docs/phases/phase-3/PHASE3S-4A-AI-SKILL-AUTHORING.md` | `docs/PHASE3S-4A-AI-SKILL-AUTHORING.md` |
| `A` | `docs/phases/phase-3/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` | `docs/PHASE3S-4B-WEB-AUTHORING-DESIGN.md` |
| `A` | `docs/phases/phase-3/PHASE3S-4B1-CONSENT-PREPARATION.md` | `docs/PHASE3S-4B1-CONSENT-PREPARATION.md` |
| `A` | `docs/phases/phase-3/PHASE3S-4B4-NATIVE-ACCEPTANCE.md` | `docs/PHASE3S-4B4-NATIVE-ACCEPTANCE.md` |
| `A` | `docs/phases/phase-3/PHASE3S-4B5-CLOSURE.md` | `docs/PHASE3S-4B5-CLOSURE.md` |
| `A` | `docs/phases/phase-3/PHASE3S-SKILLS-ARCHITECTURE-AUDIT.md` | `docs/PHASE3S-SKILLS-ARCHITECTURE-AUDIT.md` |
| `A` | `docs/phases/phase-3/VIDEO-DRIVEN-REPAIR-REPORT.md` | `docs/VIDEO-DRIVEN-REPAIR-REPORT.md` |

## 3. New or updated index, status, log, and 3S-5D records — 5

| Action | Path | Classification | 3S-5D change |
| --- | --- | --- | --- |
| `A` | `docs/phases/README.md` | New phase index/status | 3S-5 changed from “not started” to in progress with code/test acceptance and pending Git stabilization. |
| `A` | `docs/phases/phase-3/PHASE3S-CONSOLIDATED-IMPLEMENTATION.md` | New Phase 3S index | Added the 3S-5 row and current-status table. |
| `A` | `docs/history/NEELIMA_PROJECT_LOG_2026-10-20.md` | New relocated project log | Appended the 3S-5D entry; earlier Patch 1/1A/1B entries preserved. |
| `A` | `docs/phases/phase-3/PHASE3S-5D-DOCUMENTATION-RELOCATION.md` | New 3S-5D record | Created this checkpoint’s mapping and audit record. |
| `A` | `docs/phases/phase-3/PHASE3S-5D-STAGING-MANIFEST.md` | New review artifact | This proposed manifest. |

## 4. Ambiguities and conflicts

- **None of the 46 originals is left without a destination.** Every mapping was checked against the worktree.
- **Consolidation targets intentionally serve multiple originals.** They are listed once in this manifest, with the source records named in the mapping record.
- **Compatibility pointers are intentional.** They are short redirects, not duplicate historical records.
- **No existing tracked documentation file is modified by this checkpoint.** The 3S-5D edits are in untracked relocated files.
- **No source, test, dependency, settings, permissions or `.tmp/` path is included.** Unrelated untracked reference and screenshot assets are preserved but not part of this relocation manifest.
- **A rename-aware staging operation is preferable, but the manifest does not prescribe one.** Do not use `git add -A`; apply only this reviewed path set after authorization.

## 5. Execution boundary

This manifest was not executed. Staging, committing, pushing, reset, clean, stash, restore, checkout and branch switching remain prohibited until separately authorized.
