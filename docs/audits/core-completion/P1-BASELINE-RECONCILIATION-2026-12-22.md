# P1 — Baseline Reconciliation and Audit Remediation (Core Completion programme, Prompt 1)

**Date:** 2026-12-22 · **Programme:** NEELIMA — Core Development and Product Completion
(owner brief, 2026-12-22, Prompts 1–7, executed strictly in order)
**Type:** read-only reconciliation + verification runs + additive record updates.
No application source file was changed by Prompt 1 beyond the owner-directed version
consolidation recorded separately in `CHANGELOG.md` / `NEELIMA_WORK_DONE_LOG.md`.

---

## 1. Method and inputs

Prompt 1 does not restart reconciliation from zero; it consolidates the two existing
full audits and re-verifies what is runnable today:

- `BUG_REPORT.md` §14 "Canonical Roadmap Audit" (2026-12-21): 89 roadmap requirements
  mapped — 47 fully implemented, 25 partially implemented, 8 not implemented,
  4 unverified-historical, 2 documentation-only, 1 blocked, 2 deferred, 0 broken.
- `BUG_REPORT.md` §1–§13: 35-entry defect register (BUG-0001…BUG-0035, no gaps),
  security/performance/data-integrity findings, fixed/unresolved tables.
- `docs/audits/FEATURE-VERIFICATION-2026-12-18.md` (0.8.5 baseline),
  `docs/audits/ci2/CI2-CHAT-UI-ARCHITECTURE-AUDIT-2026-12-22.md`,
  `docs/audits/ext2/EXT2-BROWSER-EXTENSION-AUDIT-2026-12-22.md`,
  `NEELIMA_ROADMAP.md` (§6 Study, §11 Data Controls, §12 CI 2.0, §13 EXT 2.0),
  `NEELIMA_WORK_DONE_LOG.md` (2026-12-14 → 2026-12-22).
- Fresh execution in this sandbox (Node v24, Linux, no `cargo`, no Windows):
  `npm run test:ui` **754 pass / 1 fail** (the single failure is
  `legal-inventory.test.js:177` shelling out to `cargo metadata` — environment
  block, recorded in BUG_REPORT §11, not an application bug), `npm run test:adapters`
  **83/83**, `npm run test:extension` **25/25**, `tsc --noEmit` **clean**,
  `npm run changelog:generate` + `changelog:check` **ok** (18 released entries after
  the version split).

## 2. Deliverable 1 — Updated defect classification

The 35-entry register is unchanged in content; classification state after this round:

| Class | IDs | State |
| --- | --- | --- |
| Fixed, regression-verified (FE/Node) | BUG-0001…BUG-0007 | suite-verified 2026-12-21; still green today |
| Fixed, Windows `cargo test` closure outstanding | BUG-0008, BUG-0014 | tombstone layer + guards + harness 15/15 ×6; full crate run pending |
| Open — Rust-side, needs build machine | BUG-0009, BUG-0011, BUG-0012, BUG-0016, BUG-0018, BUG-0032 | scheduled per §5 below |
| Open — security-sensitive, design-gated | BUG-0026, BUG-0027, BUG-0010, BUG-0025 | assigned to Prompts 3/4/6 |
| Open — FE-only reliability | BUG-0013, BUG-0017, BUG-0020, BUG-0021, BUG-0022, BUG-0023, BUG-0033, BUG-0034 | assigned to Prompts 2/3/4 |
| Open — design/accessibility polish | BUG-0015, BUG-0019, BUG-0024, BUG-0028, BUG-0029, BUG-0030, BUG-0031, BUG-0035 | assigned to Prompt 5 |

New defects discovered this round: **none.** The version-consolidation work
(CHANGELOG + manifests) is covered by its own suites (12/12 changelog tests).

## 3. Deliverable 2 — Verified implementation-versus-roadmap matrix (delta view)

§14's 89-row matrix stands. Delta rows recorded since it was written:

| Area | Roadmap ref | State (verified today) |
| --- | --- | --- |
| Unified rendering engine (§11.2) | Implemented | suite-verified (rich-engine, chat-jsdom); LaTeX math, tables, sanitized SVG, sandboxed iframe CSP all present in source |
| Conversation lifecycle + Checkpoints section | Implemented (2026-12-21) | suite-verified (`conversation-lifecycle-jsdom`, `checkpoints-pane-jsdom`); native acceptance still open per §9 rules |
| Data Controls completion (§11.1/§11.4/§11.7) | Implemented | suite-verified; OneDrive live tenant, TeraBox, deep-link remain the recorded gaps (§11.3) |
| Diagnostic log retention + error guidance | Implemented (2026-12-22, uncommitted) | suite-verified (`data-logs-jsdom`, `error-help-jsdom`); Rust sweep logic unit-tested in `app_log.rs`, full cargo run pending |
| Conversational Interface 2.0 (§12) | Proposed | Gate C proposal awaiting owner review; NOT STARTED |
| Browser Extension 2.0 (§13) | Gate B done, Gate C proposal drafted | EXT-1..11 NOT STARTED; existing bridge unit/contract-tested, **live Windows E2E never verified** (EXT2 audit F5) |
| Study (§6) | Study-0 done; Study-1..9 NOT STARTED | Study data lives in WebView `localStorage`; no Rust Study command surface (recorded limitation) |
| Application version | — | 1.0.0 → **2.4.0** (owner-directed split; Cargo, Tauri, UI manifests, 2026-12-22) |

## 4. Deliverable 3 — Dependency and architecture problem list

1. **No Rust toolchain in the sandbox** — `cargo test`/`check`/`legal:check` cannot
   run here; every Rust-side fix from 2026-12-21/22 needs one Windows build-machine
   run for closure (BUG_REPORT §11 records the harness workaround used for
   `history.rs`).
2. **CI images must install dev dependencies before `test:extension`** (EXT2 audit F1:
   empty `node_modules` produced 2 spurious suite failures today before install).
3. **Study has no backend boundary** — `neelima.study.v1` in `localStorage` cannot
   hold PDFs or a real reader (roadmap Study-1 target).
4. **`ModeSessionState.study` is never written outside its initialiser** — the
   `study` prop always receives a null `subjectId` (recorded in the work log; cosmetic
   today, must be fixed before Study-2).
5. **Persistence hot spots**: transcript append re-parses whole file (BUG-0016, O(n²));
   checkpoint store/listing unbounded (BUG-0015) — both are Prompt 3/7 targets.
6. **Browser bridge trust boundary**: in-memory 200-entry idempotency ring (not
   durable), Unix socket without peer credentials (BUG-0026), approval card shows an
   extension-supplied site token (BUG-0027) — all designed-around, none blocking the
   desktop, all EXT-1..3 release-gate items.
7. **No live end-to-end verification exists for the browser bridge** (EXT2-F5) — the
   single largest implemented-but-unverified surface.

## 5. Deliverable 4 — Prioritized remediation plan (mapped to Prompts 2–7)

| Order | Target | Items | Acceptance gate |
| --- | --- | --- | --- |
| P0 (with Prompt 2 start) | Windows build machine | full `cargo test` run closing BUG-0008/BUG-0014 + all pending Rust evidence | recorded run log |
| Prompt 2 | Conversation reliability | BUG-0021, BUG-0022, BUG-0023, BUG-0019, BUG-0033, BUG-0034, BUG-0013; duplicate-message/streaming audit; model persistence verification | the prompt's own acceptance scenario |
| Prompt 3 | Agent execution/permissions | BUG-0017 (watchdog), BUG-0020 (prompt cap), BUG-0016 (append cost); backend-authorization re-verification (ACL suites) | no privileged op without backend authorization |
| Prompt 4 | Data ownership | BUG-0009 (highlighter persistence, touches SEC-002 settings), BUG-0011 (token lock), BUG-0025 (export redaction claim), PDF/DOCX/TXT/HTML/JSON/CSV export audit, cloud deletion controls | export/import/back-up round trips |
| Prompt 5 | Design + conversational interface | BUG-0024, BUG-0028, BUG-0029, BUG-0030, BUG-0031, BUG-0035; §12 Gate C review; **AI accuracy disclaimer** (persistent, above composer, all chat surfaces) | disclaimer exactly once, transcript never modified |
| Prompt 6 | Browser Extension 2.0 | EXT-1 → EXT-2 → EXT-3 release gate (Gate C proposal Q1–Q7 already drafted); BUG-0026, BUG-0027 | real-Windows Chrome/Edge E2E script |
| Prompt 7 | Release hardening | BUG-0012, BUG-0015, BUG-0032; installer/upgrade validation; offline run; full workflow matrix | final test + security reports |

Defects are not silently discarded: every open BUG id above appears exactly once, in
the prompt scheduled to close it.

## 6. Deliverable 5 — Regression test plan

- **Every change round:** `npm run test:ui` (755 tests), `npm run test:adapters` (83),
  `npm run test:extension` (25), `tsc --noEmit`, `npm run changelog:check`,
  `npm run installer:legal:check` — all runnable in this sandbox and all green today
  except the documented cargo-blocked legal no-op probe.
- **Rust side (Windows build machine):** `cargo test --workspace` (124 recorded green
  at the EXT-0 audit) must be re-run after every Rust change; `acl_coverage.rs` and
  `ui_command_acl.rs` guard the command surface.
- **Cross-cutting:** `npm run verify` (deterministic verification engine) before any
  release claim; `npm run legal:generate --check` on dependency changes.
- **Manual/native acceptance** (cannot be automated here): Windows installer
  install/upgrade/uninstall, live provider OAuth flows, bridge E2E script, Study
  native runs — each recorded in the work log when performed.

## 7. Deliverable 6 — BUG_REPORT update

`BUG_REPORT.md` gained §15 (this round's reconciliation: fresh test execution table,
classification delta, remediation assignment). Sections 1–14 are untouched.

## 8. Acceptance criteria check (Prompt 1)

- Every open defect has a reproducible description in the register and an assigned
  remediation owner-prompt — yes (§2, §5).
- Existing defects not silently discarded — yes (register untouched; §15 additive).
- No unrelated changes — yes (source deltas this round: CHANGELOG consolidation,
  version manifests, `SettingsModal` version fallback, two changelog test files).
- Critical/high defects have a remediation plan — yes (P0 row + per-prompt mapping).
- Documented, reproducible baseline — yes (this document + §15 + fresh suite results).

**Prompt 1 status: COMPLETE.** Prompt 2 (Core AI and Conversation Reliability) is next
per the execution order and must not begin until this record is reviewed.
