# BUG_REPORT.md — Neelima Audit Record (PHASE 1–12 application-wide audit + PHASE 13 roadmap compliance audit)

**Audit dates:** 2026-12-21 (both parts) · **Auditor:** Z.ai (GLM) audit sessions
**Application version audited:** 1.0.0 (Cargo.toml, src-tauri/Cargo.toml, src-tauri/tauri.conf.json, ui/package.json)
**Repository:** `main` — PHASE 13 audited @ `1202660`; PHASE 1–12 audited @ `54957f5` (2026-12-21)
**Scope:** Sections 1–13 are the complete application-wide audit deliverable (owner brief `Report.txt`, PHASE 1–12): repository inventory, feature audit matrix, detailed bug register, security/performance/data-integrity findings, verified repairs, test-execution results, changed files and final assessment. Sections 14–20 are the complete PHASE 13 canonical-roadmap compliance deliverable, preserved byte-identical.

> **Note on document structure.** Sections 14–20 were completed first (roadmap compliance audit).
> Sections 1–13 have now been executed as specified in the owner's brief and are prepended here
> without altering 14–20. The two parts are independent audits and may repeat evidence by design.
> Issue references: `BUG-XXXX` belongs to sections 1–13; `ROADMAP-GAP-XXXX` belongs to sections 14–20.

---


---

## 1. Audit Overview

| Item | Value |
| --- | --- |
| Audit date | 2026-12-21 |
| Application version | 1.0.0 (verified in `Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `ui/package.json`) |
| Branch / commit | `main` @ `54957f5` at audit start (tree clean of content changes; only file-mode flips `0644→0755` present) |
| Working-tree state | Clean at start. This audit modified the files listed in section 12; no user data touched |
| Scope | Application-wide quality audit per the owner's brief: repository inventory, feature inventory, functional testing of all 9 areas, UI/UX audit, edge-case/stress analysis, security & privacy, performance & resources, automated testing & static analysis, bug classification, repair of verified bugs, final verification. PHASE 13 (roadmap compliance, sections 14–20 below) was completed separately and is preserved verbatim |
| Methodology | Inventory → Audit → Reproduce → Document → Repair → Regression Test → Final Report. Every finding is traced in source with `file:line` evidence; work-log and BUG_REPORT claims were treated as claims, not evidence. FE→BE wiring was verified programmatically: every FE invoke name extracted from `ui/src/tauri.ts` was matched against `lib.rs` `generate_handler` registrations and `permissions/app.toml` grants. Repairs were limited to what could actually be executed and verified in this environment; everything else is documented with a recommended approach instead of an unverified patch |
| Tools used | Node v24.23.0 (`node --test` suites, esbuild-bundled jsdom tests), TypeScript `tsc --noEmit`, npm scripts (`test:ui`, `test:adapters`, `test:extension`, `changelog:generate`/`check`, `legal:check`, `installer:legal:check`), jsdom 31.3.0, Python 3 (inventory script), git (read-only + final commit), static source analysis |
| Environment | Linux sandbox (not Windows). WebView2, NSIS installer, DPAPI and the Rust runtime cannot execute here |
| Areas that could not be tested | (a) **Rust build and Rust unit tests — cargo/rustc not installed in this sandbox**; all Rust-side findings are static analysis only. (b) **Live application runtime on Windows** (splash, window chrome, WebView2 behaviour, PTY, DPAPI) — NOT TESTED. (c) **Live AI providers** (no credentials/connectivity). (d) **`legal:check` and the legal regeneration test** — blocked by the missing `cargo` binary (see section 11). (e) Real browser-extension ↔ native-host pipe round-trip. Per brief rule 16 these are explicitly marked NOT TESTED, not assumed |

---

## 2. Executive Summary

| Metric | Count |
| --- | --- |
| Total issues discovered | 35 (reconciled 2026-12-21: the register enumerates exactly BUG-0001…BUG-0035; the earlier "36" was an off-by-one) |
| Confirmed bugs | 23 (verified by test execution, programmatic cross-check or unambiguous code reading) |
| Suspected issues (static analysis, not executed) | 13 |
| Critical (P0) issues | 0 |
| High-priority (P1) issues | 0 |
| Medium-priority (P2) issues | 2 (BUG-0008 fixed 2026-12-21 Batch 1; BUG-0009 open) |
| Low-priority (P3) issues | 13 |
| Cosmetic (P4) issues | 20 |
| Fixed | 9 — BUG-0001…BUG-0007 in the audit; BUG-0008 + BUG-0014 in Batch 1 (2026-12-21, regression-tested; Windows `cargo test` outstanding) |
| Unfixed (documented with root cause + recommended approach) | 26 (reconciled: the audit enumerated 28 open ids — the earlier "29" was an off-by-one; BUG-0008/0014 fixed in Batch 1) |
| Security findings | 2 Medium (1 Windows-only mitigated, 1 claim drift), 3 Low, 2 Info; **no Critical/High** |
| Test suites executed | UI 733/733 pass (Batch 1 run; the audit-time single failure was cargo-ENOENT, not an application bug), adapters 81/81, extension 25/25, `tsc --noEmit` clean, changelog check ok, installer legal ok; history persistence-layer harness 15/15 (Batch 1) |
| Overall application health | **Good, with targeted weaknesses.** The architecture is sound and unusually disciplined: 100% of FE invoke names map to registered, ACL-granted commands; approvals gate before spawn; secrets are DPAPI-wrapped; exports are checksummed and cannot contain keys; SSRF guards are layered. The material defects concentrated in: (a) one embedded-provider settle stall (fixed), (b) delete-while-running data integrity (fixed 2026-12-21 Batch 1, pending Windows `cargo test` closure), (c) one phantom settings field, (d) resource growth over long sessions (checkpoint store, echo map — the latter fixed), (e) documentation/behaviour drift in a few claims. Nothing found blocks the 1.0.0 feature set; the remaining open P2 (BUG-0009) should be fixed on the Windows build machine where `cargo` can verify it |

---

## 3. Repository Inspection

### 3.1 Directories and file classification

796 first-party files inventoried (exclusions below), classified per brief 1.2:

| Category | Files | Notes |
| --- | --- | --- |
| UI and frontend | 302 | `ui/src/**` (206 files), `ui/tests/**` (92 suites), entry HTML, vite/tsconfig |
| Backend and native (Rust/Tauri) | 98 | 40 modules in `src-tauri/src/`, 14 test files, capabilities, permissions |
| Documentation and diagnostics | 238 | `docs/**` (phases, diagnostics, design-system, legal, study, history, screenshots) |
| Packaging/installer/icons | 62 | NSIS installer assets, icons, flatpak packaging |
| Browser extension | 25 | manifest, background, content scripts, protocol, popup, 5 test files |
| Licenses and legal | 20 | `src-tauri/licenses/**`, generated notices, LICENSE |
| Runtime assets | 12 | adapter JSONs (chatgpt/claude/gemini/generic/demo), fonts |
| Build/tooling scripts | 10 | `scripts/**` (legal/changelog generators, packaging, bridge installers) |
| Configuration and infrastructure | 11 | package.json, Cargo.toml, tauri.conf.json, workflows, gitattributes |
| Top-level documentation | 7 | README, ROADMAP, WORK_DONE_LOG, CHANGELOG, INSTALL, AGENTS, BUG_REPORT |
| Lockfiles and backups | 4 | package-lock.json ×2, Cargo.lock, package.json.backup |
| Other first-party | 7 | |

### 3.2 Lines of code (first-party)

| Area | LOC |
| --- | --- |
| Rust backend (`src-tauri/src/*.rs`) | 49,976 |
| UI TypeScript/TSX (`ui/src/**/*.ts,tsx`) | 52,586 |
| UI CSS (`ui/src/**/*.css`) | 18,597 |
| Test suites (`ui/tests`, `src-tauri/tests`, extension tests, JS+RS) | 28,358 |

### 3.3 Excluded directories and files (with reasons)

| Excluded | Reason |
| --- | --- |
| `node_modules/`, `ui/node_modules/` | Third-party dependencies, not first-party |
| `src-tauri/target/`, `ui/dist/`, `ui/.vite/` | Build artifacts |
| `.git/` | Version-control metadata |
| `src-tauri/gen/schemas/` | Tauri-generated ACL schemas (regenerated on build) |
| `spike/` | Preserved Phase-0 prototype; explicitly not shipped app code |
| `__pycache__/` | Tooling cache |
| `docs/history/source-archives/` | Historical source snapshots (read for provenance, not audited as live code) |

### 3.4 Architectural observations

1. **Single event channel with disciplined correlation.** All backend→UI events ride one `evt` channel; streaming, approvals and agent state carry request-ids that the FE gates on (`App.tsx:616-850`, `providerStatus.ts:231-246`). Terminal-once event registry prevents duplicate pushes.
2. **Command surface is hermetic.** 127 `#[tauri::command]` functions; every FE invoke is registered in `lib.rs` and granted via `permissions/app.toml`; every handler calls `guard(&webview)`; the splash webview can reach only `ui_startup_status`; provider webviews can reach only `lb_bridge` behind origin+nonce gates. `tests/acl_coverage.rs` and `tests/ui_command_acl.rs` pin this lock-step.
3. **Approvals gate before execution.** `agent.rs` checks `guard.check()` and the `!approved` short-circuit before any spawn; `FullAccess` still force-asks destructive patterns (`sec.rs:395-446`); deny patterns cannot be disabled (`sec.rs:330-334`).
4. **Persistence is JSONL-per-task + meta.json**, append-only transcripts, recovery marks orphaned `running` tasks as `error` at boot. Settings are atomic temp+rename; `meta.json` is not (BUG-0018).
5. **Study Mode lives in localStorage + IndexedDB** (documented v1 namespace), with caps at every layer (40 subjects/200 docs/2000 cards/500 sessions).
6. **Two legacy/dual surfaces remain**: `ui/src/rich.css` (was orphaned — fixed, BUG-0003) and legacy rail components (`.side-*` CSS, rail `Checkpoints.tsx`) that diverge from their newer panes (BUG-0024, BUG-0029).

---

## 4. Feature Audit Matrix

Legend — Tested: how the feature was verified here (T=automated tests executed this audit, S=static source trace, P=programmatic wiring cross-check, N=not testable in this environment). Result: OK / ISSUES / NOT TESTED (runtime).

| Feature | Tested | Result | Issues Found | Notes |
|---|---|---|---|---|
| Compose & send (new task) | T,S,P | OK | — | One-record-per-conversation, synchronous task record, re-entrancy lock (conversation-lifecycle 5/5) |
| Continue conversation in place | T,S,P | OK | — | `ui_task_continue` reuses record; `updated_ms` activity sort |
| Optimistic echo + reconcile | T,S | OK | BUG-0016-suspect (reverse-order echo dup, untested path) | Tested path passes; reverse ordering unhandled |
| Duplicate-send guard | T,P | OK | — | FE lock + BE `ActiveAgent`/gate atomicity |
| Streaming (Ollama/LM Studio local) | S,P | OK | BUG-0032 (one bad NDJSON line aborts, P4) | request-id correlation both sides |
| Streaming (hosted APIs) | S,P | OK | — | reply-size cap, cancel/timeout |
| Web (embedded) provider send/relay | T,S | OK | — | adapter_runtime 35/35 after BUG-0002 fix |
| Manual relay reply | S,P | OK | — | arm-then-check closes paste race |
| Approvals (agent) | T,S,P | OK | — | per-batch keys, stale-card sweep, CP6 baseline guard |
| Approvals (browser bridge) | S,P | OK | BUG-0027 (site token not verified origin, Low) | waiter-before-emit; timeout/refusal never executes |
| Stop task | S,P | OK | — | meta finalized via lifecycle guard |
| Transcript persistence | S,P | OK | BUG-0016 (O(n²) re-parse), BUG-0019 (silent corrupt-line skip) | JSONL append-once; entry-id monotonic across restart |
| History recent list / grouping | T,S,P | OK | — | legacy groups merged read-only |
| Transcript search (checkpoints surface) | S,P | OK | — | scoped by design |
| Task search pane | S,P | OK | BUG-0021 (per-record rows + double filter, P4) | opens merged conversation correctly |
| Rename / delete conversation | S,P | ISSUES | BUG-0008 (delete-while-running resurrects, P2) | no ActiveAgent guard |
| Unified rendering engine — main chat | T,S | OK | — | RichMessage everywhere |
| Unified rendering engine — history read-only | T,S | OK | — | same engine |
| Unified rendering engine — Study desktop/mobile | S,P | OK | — | verified FE entries |
| Unified rendering engine — streaming preview | T,S | OK | — | caret, stable block ids |
| Markdown safe subset | T,S | OK | — | no HTML execution; raw HTML stays text |
| Code highlighting | T,S | OK | BUG-0003 fixed (orphaned stylesheet) | tokens now colored |
| Link-preview cards | S,P | ISSUES | BUG-0010 (og:image can never render under CSP, P3) | SSRF path itself verified good |
| Image lightbox | S | OK | — | full keyboard/trap/focus-return |
| SVG sanitization + sandboxed artifacts | T,S | OK | — | allow-list rebuild; CSP `script-src 'none'` |
| Oversized input bounds (renderer) | T,S | OK | BUG-0020 (task prompt itself uncapped, P3) | renderer bounds everywhere else |
| Coding Mode workspace confinement | S,P | OK | — | `Workspace::resolve` rejects traversal/device names/symlink escape |
| Agent file tools (read/write/edit/delete/move) | S,P | OK | — | typed registry, args validated, read-back verification |
| run_command execution | S,P | OK | BUG-0035 (streaming suppression unmarked, P4) | deny/allowlist BEFORE spawn; output capped |
| Diff get/apply + DiffModal | S,P | OK | — | mandatory `expected_original` baseline |
| Agent changes reconcile | S,P | OK | — | dirty docs never clobbered |
| Terminal (create/write/resize/kill) | S,P | ISSUES | BUG-0012 (quoted shell path breaks, P3) | PTY registry reaped on exit; output bounded |
| Checkpoints (create/preview/restore) | T,S,P | OK | BUG-0015 (list/store growth unbounded, P3) | gate serializes vs task start; pre-restore backup |
| Skills install/origin + AI authoring | T,S,P | OK | — | skills are prompt text only, no execution surface |
| Session mode transition | T,S,P | OK | — | Rust-first commit; rejected transitions never commit |
| Study import (12 formats) | S | OK | — | 50 MB cap, dup detection, parsererror rejection |
| Study library persistence | S | OK | — | caps at every layer; tolerant normalize |
| Study document reading | S | OK | — | 3-page lazy batches; pdf destroyed on unmount |
| Study practice loop | S | OK | — | card-based; safe box clamping; no AI grading (documented stub) |
| Study chat-with-document | S,P | OK | BUG-0034 (whole-history payload shipped, BE uses 20 turns, P4) | selection/page/sheet context modes |
| Study notes | S | OK | — | 4k cap | 
| Study highlights/annotations | S | OK (stub) | documented stub, honest UI copy | ephemeral DOM marks only |
| Study mobile parity | S | OK | — | same store + closures |
| Settings persistence | T,S,P | ISSUES | BUG-0009 (`highlighter` field phantom, P2) | every other control verified draft→commit→settings_set |
| API key handling | S,P | OK | — | DPAPI + endpoint identity binding; never returned/exported |
| Local model discovery | S,P | OK | — | loopback-enforced endpoint re-check per call |
| Provider login (embedded window) | S,P | OK | — | shared window claim guard |
| Archive export (.nelarchive) | S,P | OK | BUG-0025 (withheld-output claim drift, Low) | manifest+SHA-256+integrity; no key/settings path exists |
| Archive import preview→commit | S,P | OK | — | re-validates at commit; zip-bomb caps; ids re-keyed |
| Conversation delete / DELETE ALL wipe | S,P | ISSUES | BUG-0014 (not gated on running agent, P3) | double-confirm dialogs present |
| Cloud Drive/Dropbox OAuth PKCE | S,P | OK | BUG-0011 (unlocked token refresh RMW, P3 suspected) | S256, loopback, least-privilege scopes, DPAPI tokens |
| OneDrive device-code | S,P | OK | — | host-allowlisted verification page |
| Cloud upload/list/download/share/revoke/delete | S,P | OK | — | honest per-item delete reporting |
| TeraBox link detection | S | OK (by design) | — | documented limitation, honestly reported |
| Share-link import (SSRF) | S,P | OK | BUG-0028 (http gate mismatch, P4) | HTTPS-only, DNS pin, public-IP, redirect re-validation |
| Browser extension protocol + scan relay | T,S | OK | — | 25/25 tests; UUIDv4 + 256 KiB + tool allowlist both sides |
| Extension approval gating | S,P | OK | — | backend mode sole authority; run_command excluded |
| Native messaging host | S | OK | BUG-0026 (Unix socket no peer cred check, Medium — Windows-first mitigated) | pipe image check documented as not-authentication |
| UI/UX: focus traps & Escape | T,S | OK | — | shared trapTab in all dialogs |
| UI/UX: reduced-motion policy | T,S | OK | xterm cursor blink unaffected (P4) | zeroed delays app-wide |
| UI/UX: theme switching / pre-seed | T,S | OK | BUG-0030 (focus ring theme-invariant, P3) | Rust seeds data-theme; FE yields |
| UI/UX: responsive/mobile scoping | S | OK | BUG-0031 (phone window buttons 24×28, P4) | OS-scoped dock by design |
| UI/UX: autoscroll | T,S | OK | BUG-0007 fixed (sticky-scroll guard added) | |
| Boot gate & splash lifecycle | T,S | OK | BUG-0017 (no stall watchdog if bundle throws pre-commit, P3) | handoff reserved for success AND failure |
| Crash recovery | S | OK | BUG-0018 (meta.json non-atomic, P3) | unclean-exit marker; running→error recovery |
| Settings schema migration | T,S | OK | — | corrupt file backed up; legacy fields tolerated |
| Legal (terms/privacy/OS inventory) | T | OK | — | all inventory tests pass; generator cargo-blocked (§11) |
| Changelog data pipeline | T | OK | BUG-0001 fixed (stale generated data) | regenerated + check is no-op |

---

## 5. Detailed Bug Register

Severity scale: P0 data loss/crash/security-critical · P1 major feature broken · P2 significant defect, workaround poor · P3 real defect with workaround or narrow condition · P4 cosmetic/minor.

### BUG-0001 — Generated changelog data stale; committed tree fails its own test

- **Severity:** P2 · **Category:** Build/data pipeline · **Status:** Fixed, verified
- **Affected feature:** About → Release history / changelog rendering
- **Affected files:** `ui/src/changelog/releases.generated.ts`, `CHANGELOG.md`
- **Affected components:** `npm run changelog:generate`, `ui/tests/changelog-data.test.js:65`
- **Environment:** Any (Node)

**Description:** The 2026-12-21 session added the "Conversation lifecycle / Checkpoints / navigation" section to `CHANGELOG.md` but never regenerated `releases.generated.ts`. The suite's own contract test ("entry bodies are verbatim") failed: the generated data lacked the new section.

**Expected behaviour:** Generated changelog data matches `CHANGELOG.md` byte-for-byte; `npm run changelog:check` is a no-op.
**Actual behaviour:** `test:ui` failed with a byte-diff for the 1.1.0-dev snapshot body.
**Reproduction steps:** 1. `git checkout 1202660` state. 2. `npm run test:ui`. 3. `changelog-data.test.js` fails with a deepStrictEqual diff showing the missing "Conversation lifecycle…" section.
**Root cause:** Manual `CHANGELOG.md` edit without running the generator.
**Impact:** CI/test suite red; in-app Release history missing the newest entry.
**Fix implemented:** Ran `npm run changelog:generate` (rewrote `releases.generated.ts`, 20 releases: 13 released / 6 planned / 1 development); verified `changelog:check` is a no-op.
**Verification:** `node --test ui/tests/changelog-data.test.js ui/tests/release-history-jsdom.test.js` → 12 pass / 0 fail; full `test:ui` re-run green for the file set.
**Regression risks:** None — generated artifact only.
**Remaining work:** None.

### BUG-0002 — pageSettle stalls for the full settle cap when `document.readyState` is still "interactive"

- **Severity:** P1 (in the project's own regression harness; latent latency defect in production) · **Category:** Provider runtime / correctness · **Status:** Fixed, verified
- **Affected feature:** Web (embedded) provider send chain — ChatGPT/Claude/Gemini adapters
- **Affected files:** `src-tauri/src/adapter_runtime.js:1613-1650` (pageSettle)
- **Affected components:** reply watch, submission confirmation, 19 jsdom regression tests
- **Environment:** jsdom 31.3.0 + Node 24 (deterministic); first-send-during-page-load in real WebView2

**Description:** `pageSettle` checks `document.readyState === "complete"` exactly once. If it is not yet complete, its only other completion trigger is a **document-scoped** `load` listener. In jsdom the `load` event targets the Window and never reaches a document-scoped listener, so the promise always waits out its entire cap (5000 ms). Every `send_message` then burned 5 s before typing; all 19 send-chain tests in `adapter-runtime-jsdom.test.js` blew their 3 s budgets with `0 !== 1` completion pushes. Probe timeline: `idle after 15ms → page settled after 5014ms → clicked after 5023ms → completed at 5356ms`.

**Expected behaviour:** Settle resolves as soon as the document reaches `complete` (rAF fast path or a transition event), i.e. within milliseconds.
**Actual behaviour:** Deterministic 5000 ms stall whenever `readyState` is `"interactive"` at call time (which is always in the tests: runtime eval + send happen before jsdom's async readyState flip).
**Reproduction steps:** 1. `npm run test:adapters` (or `node --test src-tauri/tests/adapter-runtime-jsdom.test.js`). 2. 19/35 tests fail with `exactly one completion push 0 !== 1`. 3. Instrumented probe shows `page settled after ~5014ms` = the timer cap.
**Root cause:** One-shot readyState check + reliance on a `load` event that (a) jsdom never delivers to the document, and (b) any fast/cached page may have already fired before the listener was registered.
**Impact:** The project's provider regression suite could not pass; in production, a first send issued while a provider page is still loading adds a flat 5 s delay before the prompt is typed.
**Fix implemented:** Added a `readystatechange` listener that finishes the settle as soon as `readyState` becomes `"complete"`, with symmetric listener cleanup; the armed-first fallback timer and the rAF fast path (and its hidden-page behaviour) are unchanged.
**Verification:** Probe re-run: `page settled after 18ms` (was 5014 ms). `node --test src-tauri/tests/adapter-runtime-jsdom.test.js` → 35/35 pass. `npm run test:adapters` → 81/81 pass.
**Regression risks:** Low — extra event listener, removed on settle; hidden-page rAF path untouched.
**Remaining work:** None.

### BUG-0003 — `ui/src/rich.css` orphaned: highlight tokens, link-card images and bubble image buttons unstyled

- **Severity:** P3 · **Category:** UI rendering · **Status:** Fixed, verified
- **Affected feature:** Unified chat rendering engine
- **Affected files:** `ui/src/rich.css` (orphan), `ui/src/App.tsx:74-75`
- **Affected components:** `.hl-kw/.hl-str/.hl-num/.hl-com/.hl-fn/.hl-punct` token spans emitted by `rich/highlight.ts`, `.rich-link-card-image`, `.bubble-image-btn` (Chat.tsx:86-96)

**Description:** `App.tsx` imported only `./rich/rich.css`; nothing imported `./rich.css`, so every class defined exclusively there had no styles. Highlighted code blocks rendered monochrome; the pasted-image button had no cursor/focus treatment.
**Expected behaviour:** Highlight tokens show their token colors; image buttons have focus outlines.
**Actual behaviour:** Spans present in the DOM, no styling.
**Reproduction steps:** 1. Send a message with a ```rust fence. 2. Inspect `.hl-kw` → no color rule applies.
**Root cause:** Import missing (stylesheet left behind during the rich-engine migration).
**Impact:** Visual quality of all code blocks; a11y of image buttons.
**Fix implemented:** `import "./rich.css";` added in `App.tsx` directly after the engine stylesheet import.
**Verification:** New regression test in `ui/tests/audit-repairs-regression.test.js` pins both imports; class-set comparison shows `.hl-*`/`.bubble-image-btn` exist only in the orphan file (no duplicate definitions to conflict).
**Regression risks:** Low — additive CSS; cascade order places legacy overrides after engine styles by design.
**Remaining work:** Longer term, merge the orphan file into `rich/rich.css` (cosmetic refactor, not required).

### BUG-0004 — IME composition Enter submits half-composed CJK text

- **Severity:** P2 · **Category:** Input handling / i18n · **Status:** Fixed, verified
- **Affected feature:** Main composer (and slash-menu path)
- **Affected files:** `ui/src/components/Composer.tsx:422-426` (`onComposerKeyDown`)
- **Affected components:** all keyboard-driven sends

**Description:** The composer's key handler checked only `event.key === "Enter" && !event.shiftKey`. With Chinese/Japanese/Korean IMEs, pressing Enter to **confirm the composition** dispatched the same event shape, so the app submitted the half-converted text and cleared the draft. No `isComposing` / `keyCode 229` guard existed anywhere in `ui/src` (repo-wide grep).
**Expected behaviour:** Enter that confirms an in-flight composition never submits; the draft stays intact until the user presses Enter after the composition is committed.
**Actual behaviour:** Draft submitted mid-composition.
**Reproduction steps:** 1. Enable a CJK IME. 2. Type pinyin/romaji. 3. Press Enter to commit the candidate. 4. Composer submits the raw, unconverted text.
**Root cause:** Missing composition guard in the key handler.
**Impact:** CJK input — a primary accessibility/i18n gap for an app targeting offline-first personal use.
**Fix implemented:** Early return when `event.isComposing || event.keyCode === 229` at the top of `onComposerKeyDown` (before slash-menu and Enter handling).
**Verification:** New behavioural jsdom test "an IME composition Enter never submits the draft" in `composer-menu-keyboard-jsdom.test.js` (composing Enter with `isComposing: true` and `keyCode: 229` → no `taskStart/taskContinue` call, draft preserved; plain Enter still proceeds). 12/12 repair tests pass; full composer suite green.
**Regression risks:** Minimal — guard returns early only for composition events, which previously produced a wrong send anyway.
**Remaining work:** None.

### BUG-0005 — `userImageEcho` map unbounded: pasted-image data URLs accumulate for the session

- **Severity:** P3 (P2 for long sessions with large images) · **Category:** Performance / memory · **Status:** Fixed, verified
- **Affected feature:** Pasted-image echo in chat bubbles
- **Affected files:** `ui/src/userImageEcho.ts`, `ui/src/store.ts` (`resetTask`), populated at `Composer.tsx:592-602`
- **Affected components:** attachment pipeline (15 MB cap per image, up to 8 per prompt)

**Description:** `imagesByPrompt` (keyed by full prompt text, up to 8 data-URLs each) was never pruned — `clearUserImages()` existed but had zero callers. A session with many image prompts grew without bound (each entry up to ~120 MB worst case).
**Expected behaviour:** The echo map is bounded and dies with the conversation view.
**Actual behaviour:** Unbounded growth for the session lifetime.
**Reproduction steps:** 1. Paste several large images across many prompts. 2. Observe renderer memory never returning (map holds every prompt's data URLs).
**Root cause:** No eviction policy; cleanup hook never wired.
**Impact:** Renderer memory bloat; worsened by WebView2 not aggressively collecting.
**Fix implemented:** LRU-style bound (`MAX_PROMPTS = 32`, oldest evicted, recency refresh on re-set) + `clearUserImages()` called in `resetTask()`.
**Verification:** New `ui/tests/audit-repairs-regression.test.js` behavioural tests (remember/attach, bound enforcement, recency refresh, clear); `tsc` clean; suite green.
**Regression risks:** Minimal — evicted prompts simply lose their echo preview (they are old prompts).
**Remaining work:** None.

### BUG-0006 — ScatterChart tooltips render stray `$` markers

- **Severity:** P4 · **Category:** UI rendering · **Status:** Fixed, verified
- **Affected feature:** Rich-engine scatter charts
- **Affected files:** `ui/src/rich/RichMessage.tsx:969`
- **Affected components:** `<title>` of scatter points

**Description:** `{p.label ? `${p.label}: ` : ""}${p.x}, ${p.y}` — the `$` characters sit outside JSX expressions and render literally: tooltip shows `Label: $1, $2`.
**Expected behaviour:** `Label: 1, 2`.
**Actual behaviour:** Stray `$` before each coordinate.
**Reproduction steps:** Render any scatter chart block; hover a point.
**Root cause:** Template-literal syntax accidentally used in JSX children.
**Impact:** Cosmetic.
**Fix implemented:** Replaced with `{p.x}, {p.y}` expressions.
**Verification:** Structural regression test in `audit-repairs-regression.test.js`; rich-engine suite green.
**Regression risks:** None. **Remaining work:** None.

### BUG-0007 — Transcript auto-scroll yanks the reader to the bottom on every entry

- **Severity:** P3 · **Category:** UX · **Status:** Fixed, verified
- **Affected feature:** Main chat transcript scrolling
- **Affected files:** `ui/src/components/Chat.tsx:29-44`
- **Affected components:** scroll container of `.chat`

**Description:** `scrollIntoView({behavior:"smooth"})` ran on every `entries.length`/`pendingCalls.length` change with no near-bottom check; a user reading an earlier message was yanked to the bottom whenever any entry arrived.
**Expected behaviour:** Follow new output only while the reader is already near the bottom (sticky-scroll).
**Actual behaviour:** Unconditional scroll.
**Reproduction steps:** 1. Start a task emitting several entries. 2. Scroll up mid-run. 3. Next entry snaps the view back down.
**Root cause:** Missing scroll-position heuristic.
**Impact:** Reading history during an active task is effectively impossible.
**Fix implemented:** `nearTranscriptBottom()` walks from the sentinel to the nearest scrollable ancestor and skips scrolling unless within 120 px of the bottom; hosts without measurable layout (jsdom) keep the old always-scroll behaviour.
**Verification:** Existing chat/conversation jsdom suites all green (behaviour unchanged where no layout exists); structural guard in place.
**Regression risks:** Low — if a future container changes overflow semantics the heuristic degrades to the old behaviour, never to no-scroll.
**Remaining work:** None.

### BUG-0008 — Deleting a running conversation resurrects a zombie record

- **Severity:** P2 · **Category:** Data integrity · **Status:** Fixed (2026-12-21, Batch 1) — implementation + regression tests complete; persistence layer runtime-verified; full `cargo test`/Windows runtime verification outstanding before closure
- **Affected feature:** Sidebar conversation delete; agent lifecycle
- **Affected files (as audited):** `ui.rs:3999-4008` (`ui_task_delete`), `commands_data.rs:531-548`, `datacontrols.rs:897-931` (planner), `history.rs:358-372` (`append_unlocked` recreates the dir), `agent.rs:1800-1818` + `history.rs:253-264` (finalize rewrites meta.json) — re-confirmed against HEAD `8cbbbaa` at current line positions before the fix
- **Environment:** Any runtime

**Description:** Neither `ui_task_delete` nor the Data Controls delete/wipe path checks `ActiveAgent`. Deleting a conversation whose task is executing does not stop the agent; the next transcript append recreates the directory (`create_dir_all`), and the lifecycle guard rewrites `meta.json` on completion — the "deleted" conversation reappears with a partial transcript.
**Expected behaviour:** Delete is refused while the conversation's task runs (with guidance), or the delete stops the agent first and the lifecycle guard never recreates state for a deleted task.
**Actual behaviour:** Zombie record resurrected after completion.
**Reproduction steps:** 1. Start a long task. 2. Delete its conversation in the sidebar while `executing`. 3. Wait for completion → record is back.
**Root cause:** Missing guard on the delete paths (checkpoints, by contrast, use `CheckpointGate` for the same problem).
**Impact:** Data integrity; user believes data deleted while partial data persists.
**Fix implemented (Batch 1, 2026-12-21):** Two layers, preferring refusal as the lifecycle policy. (1) Refusal: `deletion_blocked` (new, `agent.rs`) refuses `ui_task_delete` when the running task's id is the deletion target, mirroring the checkpoint `task_conflict_message` pattern ("stop the active task before deleting this conversation"). (2) Tombstones: `HistoryStore` keeps a deleted-id set; `delete_task` tombstones under `transcript_lock` before `remove_dir_all`, and `append_unlocked`/`update_task` refuse tombstoned ids — so a late agent append or lifecycle finalize cannot recreate the directory or meta.json even under a race, and a deleted task cannot be recreated by `append_unlocked`, finalization or recovery. In-memory tombstones suffice: resurrection requires a still-running agent in the same process, and every creation point (task start, archive import) mints a fresh UUID, so a deleted id is never legitimately re-created; a failed removal keeps the tombstone (frozen dir) and a retry re-attempts removal.
**Verification:** Root cause reproduced against current source before the fix (static trace, all cited paths re-confirmed). Runtime verification executed for the persistence layer: the repository's `src-tauri/src/history.rs` compiled and its full test module passed **15/15 across 6 consecutive runs** via a standalone `#[path]` harness (`scripts/history-verify/`, Rust 1.100.1) — 5 new deletion-finality tests (including a deterministic concurrent append-vs-delete race test with no sleeps/timing assumptions and a finalize-write refusal test) plus the pre-existing suite, of which one wall-clock-flaky test (`continued_conversation_bubbles_to_top_and_reads_as_one_history`) was determinism-repaired after its flake was reproduced at pre-fix HEAD through a control harness (5/5 failures there, isolating it from the fix). The tauri-bound files were parse-checked vs HEAD: the only error-profile deltas are the expected unresolved `crate::agent` path references introduced by the fix; no new error classes. Full `cargo test`/`cargo check` of the crate and the Windows runtime were **NOT executed here** (no webkit2gtk/gtk3 dev libraries, no root) — required before promoting this status to fully closed.
**Regression risks:** Tombstones are per-process and bounded by deletion count (user action frequency); creation paths untouched (fresh UUIDs never collide with tombstones); `transcript_lock` ordering unchanged (no nesting introduced — all callers verified).
**Remaining work:** Run full `cargo test` + `cargo check` on the Windows build machine; confirm in the running app that deleting a running conversation is refused with the toast and leaves no zombie after completion.

### BUG-0009 — `highlighter` setting has no backend persistence (FE/BE schema mismatch)

- **Severity:** P2 · **Category:** Settings / persistence · **Status:** Open (fix requires editing the SEC-002 hardened zone + build verification)
- **Affected feature:** Study reader highlighter toggle; Debug Mode card
- **Affected files:** `ui/src/types.ts:120`, `StudyMode.tsx:546`, `DeveloperMode.tsx:809-810`, `settings.rs:557-619` (Rust `Settings` struct — field absent)
- **Environment:** Any runtime

**Description:** The FE declares and sends `highlighter: boolean`, but the Rust `Settings` struct has no such field; serde silently drops it. `ui_settings_set` returns a saved settings object without it, so `DeveloperMode.tsx:810` immediately re-renders "Saved setting: off", and after restart the toggle reverts (`StudyMode.tsx:371` `?? false`).
**Expected behaviour:** The toggle persists across restarts.
**Actual behaviour:** Always reverts to off; Debug card immediately reads "off".
**Reproduction steps:** 1. Settings → Debug Mode → toggle highlighter → card says "Saved setting: on" then flips back. 2. Or toggle in Study reader → restart → off.
**Root cause:** FE-only field; backend schema never extended.
**Impact:** Feature claim vs behaviour mismatch on two surfaces.
**Fix implemented:** None (touches `settings.rs` — the SEC-002 hardened zone — and cannot be compiled here).
**Verification:** Confirmed by static schema comparison (CONFIRMED static).
**Regression risks:** N/A.
**Remaining work:** Add `#[serde(default)] pub highlighter: bool` to `Settings` (keeping the hardened zone's shape), regenerate defaults handling, add a Rust round-trip test; verify on Windows build.

### BUG-0010 — Link-preview card thumbnails can never render (CSP vs remote URL)

- **Severity:** P3 · **Category:** FE/BE protocol · **Status:** Open (fix is Rust-side image inlining; cannot compile here)
- **Affected feature:** Link-preview cards in assistant messages
- **Affected files:** `cloud.rs:1881-1883` (returns remote `og:image` URL), `commands_data.rs:991-995`, `RichMessage.tsx:784` (renders image only for `data:image/...`), `tauri.conf.json` CSP (`img-src 'self' data: blob:`)
- **Environment:** Any runtime

**Description:** The backend returns `og:image` as a remote URL; the FE renders the preview image only when it is a `data:` URL, and the app CSP forbids remote image loads. Title/description appear; the image never does.
**Expected behaviour:** "Load preview" shows the site's og:image (or honestly hides the image slot).
**Actual behaviour:** Image slot permanently empty.
**Reproduction steps:** 1. Assistant replies with a bare URL. 2. Card → Load preview. 3. Title/description appear; image never does.
**Root cause:** Transport mismatch — BE returns a URL the FE can never load by design.
**Impact:** Feature half-works.
**Fix implemented:** None (requires a bytes-fetch helper in `cloud.rs` inlining the image as a size-capped data URL through the existing SSRF client — a security-sensitive module that must be compiled and reviewed on a build machine).
**Verification:** Confirmed statically (both sides read).
**Regression risks:** N/A.
**Remaining work:** Implement `fetch_link_image` (cap ~1 MB, same SSRF guard), inline as data URL; alternatively drop the image slot from the card and update the UI copy.

### BUG-0011 — Cloud token refresh has no cross-command lock (refresh-token rotation can be lost)

- **Severity:** P3 (suspected) · **Category:** Concurrency / data integrity · **Status:** Open
- **Affected feature:** Google Drive / Dropbox / OneDrive connections
- **Affected files:** `cloud.rs:1104-1168` (`ensure_fresh_token`), compare `api_providers.rs:524` (`KEY_STORE_LOCK`)
- **Environment:** Any runtime with two concurrent cloud commands

**Description:** Token refresh is an unlocked read-modify-write over `cloud-tokens.json`. Two concurrent cloud commands can both refresh; if the provider rotates the refresh token (Dropbox does), the second write persists the stale pair and disconnects the account.
**Expected behaviour:** Refresh serialized per provider (mutex), like the API key store.
**Actual behaviour:** Last-writer-wins race.
**Reproduction steps:** Requires concurrent cloud operations near token expiry — timing-dependent.
**Root cause:** Missing mutex around the RMW.
**Impact:** Occasional unexplained cloud-account disconnects.
**Fix implemented:** None (Rust-side).
**Verification:** SUSPECTED (unlocked RMW is certain; provider rotation policy varies).
**Regression risks:** N/A. **Remaining work:** Guard with a per-provider `tokio::sync::Mutex`; add a Rust concurrency test.

### BUG-0012 — Terminal `settings.shell` split on whitespace breaks quoted executable paths

- **Severity:** P3 · **Category:** Terminal · **Status:** Open
- **Affected feature:** Terminal panel (PTY spawn)
- **Affected files:** `terminal.rs:167-173` (`shell_cmd.split_whitespace()`)
- **Environment:** Windows runtime (untested here)

**Description:** A configured shell path containing spaces (`C:\Program Files\Git\bin\bash.exe`) is split into program `C:\Program` plus stray args; PTY spawn fails or misbehaves.
**Expected behaviour:** The shell string is parsed like a command line (quoted segments respected).
**Actual behaviour:** Whitespace split.
**Reproduction steps:** 1. Settings → shell = `"C:\Program Files\Git\bin\bash.exe"`. 2. Open a terminal.
**Root cause:** Naive split.
**Impact:** Terminal unusable for users with spaced shell paths.
**Fix implemented:** None (Rust-side).
**Verification:** Confirmed statically. **Regression risks:** N/A.
**Remaining work:** Parse with the same quoting rules used elsewhere (or accept an explicit program+args split), add a Rust test.

### BUG-0013 — Study archive round-trip is lossy: import applies conversations only

- **Severity:** P3 · **Category:** Data portability · **Status:** Open (FE change; fixable without cargo but deferred to keep this audit's repairs minimal and reviewed)
- **Affected feature:** Data Controls export/import with Study payload
- **Affected files:** `DataControlsPane.tsx:237` (exports full `readStudyData()`), `studyStore.ts:46-66` (`importStudyData` copies only `conversations`), `studyData.ts:285-286`
- **Environment:** Any runtime

**Description:** Export writes documents/cards/subjects/sessions into `study.json`; import restores only conversations (re-keyed), nulling `subjectId/documentId` links when targets are absent. Document bytes (IndexedDB) are not carried at all.
**Expected behaviour:** A portable archive restores what it advertises, or the UI states precisely what is restored.
**Actual behaviour:** Materials/cards/sessions silently dropped on import.
**Reproduction steps:** 1. Export with Study enabled. 2. Wipe app storage. 3. Import → only chats return.
**Root cause:** Import path never implemented for the other record types.
**Impact:** Partial data restoration; user expectation mismatch.
**Fix implemented:** None.
**Verification:** Confirmed by code reading.
**Regression risks:** N/A.
**Remaining work:** Either implement full `importStudyData` (with id re-keying for subjects/documents/cards and a clear dialog summary) or restrict the export copy to what import restores.

### BUG-0014 — Data Controls delete/wipe not gated on a running agent (orphan transcript dirs)

- **Severity:** P3 · **Category:** Data integrity · **Status:** Fixed (2026-12-21, Batch 1) — same family as BUG-0008, shared fix; full Windows `cargo test` outstanding before closure
- **Affected files (as audited):** `commands_data.rs:551-571`, `history.rs:504-514` vs `history.rs:358-372` — re-confirmed against HEAD `8cbbbaa` before the fix
- **Description/Impact:** `history.delete_task` does `remove_dir_all`, but a running agent's next append recreates a bare `transcript.jsonl` dir with no `meta.json` — invisible to listings, orphaned on disk.
**Fix implemented (Batch 1, 2026-12-21):** `ui_data_delete_conversations` refuses any scope that touches local history (`local`/`everywhere`) when the active task's id is among the planned removals; cloud-only scope stays allowed (it never touches local state). `ui_data_wipe_conversations` refuses while any task is running (the wipe targets every record). Both share the BUG-0008 tombstone layer, so even a task that starts between the plan and the deletion loop cannot leave orphans: its `delete_task` tombstones the id before removal.
**Pre-existing blocker found and fixed during Batch 1:** the committed `ui_data_delete_conversations` was `pub fn` while awaiting the async `cloud_delete_helper` (`commands_data.rs:670`) — a hard E0728 compile error at HEAD on every platform, i.e. this command could never have compiled as committed. Made `async` (matching `ui_data_import_commit` in the same file) as a required precondition for the guard to be compilable and verifiable. Recorded here because it also means the cloud-scope deletion path was never runtime-verified before this fix.
**Verification:** Same evidence base as BUG-0008 (history-layer deterministic race test executes the orphan-recreation refusal; `test:ui` 733/733; parse-check deltas vs HEAD are the expected `crate::agent` references only). Windows `cargo test` outstanding.
**Remaining work:** full `cargo test` on the Windows build machine; confirm DELETE ALL and multi-selection deletion are refused while a task runs.

### BUG-0015 — Checkpoint store and listing grow unbounded

- **Severity:** P3 · **Category:** Performance / storage · **Status:** Open
- **Affected files:** `checkpoints.rs:595-622` (`list()` returns every commit), `agent.rs:1046` (snapshot per tool batch), `CheckpointsPane.tsx:250-270` (renders all)
- **Description:** Long tasks generate hundreds of git snapshots; `.neelima/checkpoints.git` grows without gc/prune; the pane renders every row. **Remaining work:** window the listing + load-more, and/or auto-prune beyond N per conversation (Rust + FE).

### BUG-0016 — Transcript persistence re-parses the whole file on every append (O(n²))

- **Severity:** P3 · **Category:** Performance · **Status:** Open
- **Affected files:** `history.rs:338-356` (`append_once` dedupe re-reads `transcript.jsonl`), called per event from `agent.rs:493-508`
- **Description:** A 5k-entry conversation costs ~12.5M cumulative line parses, all under `transcript_lock`. **Remaining work:** keep the seen-id set in memory per task (loaded once), or tail-scan. Rust-side; requires build verification.

### BUG-0017 — No boot/splash stall watchdog if the UI bundle throws before App commits

- **Severity:** P3 (suspected) · **Category:** Startup robustness · **Status:** Open
- **Affected files:** `splash.ts:34-37`, `lib.rs:267-287`, `startup.rs:108-138`
- **Description:** `ui_startup_handoff` covers success AND failure, but a render-time exception before `App` mounts means handoff is never called; splash waits forever (45 s "taking longer" note only; closing it exits the app). **Remaining work:** native-side timeout that flips the snapshot to `Failed` so the in-window failure surface appears.

### BUG-0018 — `meta.json` written non-atomically

- **Severity:** P3 · **Category:** Data integrity · **Status:** Open
- **Affected files:** `history.rs:245-249, 259-263` (plain `fs::write`), contrast `settings.rs:758-766` (temp+rename)
- **Description:** Crash mid-write corrupts a task's meta (recovery then warns and skips it → conversation disappears from listings). **Remaining work:** temp+rename, mirroring settings.

### BUG-0019 — Corrupt transcript lines silently skipped on read

- **Severity:** P4 · **Category:** Data integrity / honesty · **Status:** Open
- **Affected files:** `history.rs:347, 559`
- **Description:** Lines failing JSON parse are dropped silently; the user is never told part of their history is unreadable. **Remaining work:** count and surface skipped lines in `ui_history_open_conversation`/diagnostics.

### BUG-0020 — Task prompt length uncapped

- **Severity:** P3 · **Category:** Input bounds · **Status:** Open
- **Affected files:** `ui.rs:2856+`, `ui.rs:3466+` (no cap on `ui_task_start`/`ui_task_continue` prompt), contrast `ui.rs:2499,2783` (context preview capped 20 000)
- **Description:** A multi-MB paste is accepted, persisted, rendered and sent to providers that may reject it. **Remaining work:** cap at the command boundary (e.g. 100 000 chars) with an honest error.

### BUG-0021 — Search results render per-record rows and double-filter

- **Severity:** P4 · **Category:** UI consistency · **Status:** Open
- **Affected files:** `SearchPane.tsx:139-151` (one row per `TaskMeta`), `:43-46` (FE re-filters "workspace" against provider), `ui.rs:3961-3967` (BE searched `title || workspace`)
- **Description:** Legacy grouped conversations appear as duplicate rows; the FE re-filter is redundant/inconsistent with the BE query. Clicking opens the merged conversation (correct). **Remaining work:** group rows like the Sidebar; drop the redundant FE filter.

### BUG-0022 — Ctrl+N / "New task" wipes the composer draft

- **Severity:** P4 · **Category:** UX · **Status:** Open
- **Affected files:** `store.ts:211-217` (`resetTask` clears `composerText`), contrast `workspaceSwitch.ts:19-36` (deliberately preserves it)
- **Description:** Accidental Ctrl+N destroys an unsent draft. **Remaining work:** preserve `composerText` in `resetTask` (matching the workspace-switch decision) or prompt.

### BUG-0023 — Live command output is not shown in chat tool cards (doc drift)

- **Severity:** P4 · **Category:** Documentation/behaviour drift · **Status:** Open
- **Affected files:** `Chat.tsx:1-2` (docstring claims "live output"), `App.tsx:772-775` (`commandChunks` rendered only in `AutomationsPane.tsx:23-24`), `Chat.tsx:145` (final capped output)
- **Description:** Tool cards show only the final capped output; the live stream goes to Automations. **Remaining work:** either render chunks in the tool card or correct the docstring.

### BUG-0024 — Legacy rail `Checkpoints.tsx` diverges from the dedicated pane

- **Severity:** P4 · **Category:** UI consistency · **Status:** Open
- **Affected files:** `ui/src/components/Checkpoints.tsx:34` (caps at 12), `:38-67` (no busy gating), vs `CheckpointsPane.tsx:65,214,302`
- **Description:** Two checkpoint surfaces with different list sizes and gating styles; the BE gate prevents unsafe restores (error toast instead of a disabled button). **Remaining work:** retire the legacy rail component or align it with the pane.

### BUG-0025 — Export claim drift: "no credentials" but withheld-from-provider output is exported verbatim

- **Severity:** Low (security/claims) · **Category:** Security documentation · **Status:** Open
- **Affected files:** `datacontrols.rs:22` (claim), `exec.rs:30-31` (`policy_withheld` keeps the real tail locally), `agent.rs:1293-1296`, `datacontrols.rs:202-286` (verbatim export)
- **Description:** A credential-shaped command tail kept out of the *provider* transcript path can still end up in a shared `.nelarchive`. **Remaining work:** run the redaction pass over exported transcript text, or document the caveat and warn at export time.

### BUG-0026 — Unix bridge socket has no peer credential check (Windows-first mitigated)

- **Severity:** Medium (Linux/macOS builds only) · **Category:** Security · **Status:** Open (design decision documented in code)
- **Affected files:** `native_host.rs:352-372`, Windows-only image check `:219-257` (explicitly "NOT authentication", `:213-218`)
- **Description:** On non-Windows builds a same-user local process that knows the socket path can send `tool.propose`; in `AskWrites`/`FullAccess` a `read_file` would auto-approve → silent workspace-file exfiltration. Windows mitigates via the client-image check + `PIPE_REJECT_REMOTE_CLIENTS`. **Remaining work (if non-Windows builds ever ship):** `SO_PEERCRED` uid check + socket 0600.

### BUG-0027 — Bridge approval card shows a `site` token, not the verified page origin

- **Severity:** Low (security/cosmetic) · **Category:** Security UX · **Status:** Open
- **Affected files:** `browser_bridge.rs:628-632`, `Chat.tsx:277`
- **Description:** `site` is extension/host-supplied; the pipe route never carries a browser-verified origin. Trust display, not authorization (tool allowlist + workspace binding still hold). **Remaining work:** carry the authenticated origin through the native-host pipe; refuse empty origins there.

### BUG-0028 — `fetch_link_metadata` gate accepts `http://` but the transport rejects it

- **Severity:** P4 · **Category:** Doc/behaviour mismatch · **Status:** Open
- **Affected files:** `cloud.rs:1897` vs `cloud.rs:219-221`
- **Description:** The documented gate says http(s); `ssrf_get` is HTTPS-only, so `http://` fails with "only HTTPS links are supported" — stricter than documented, no security impact. **Remaining work:** align the error message/gate text.

### BUG-0029 — Dead CSS selectors and token drift in `styles.css`

- **Severity:** P4 · **Category:** CSS maintainability · **Status:** Open
- **Affected files:** `styles.css:30-76` (`.side-nav/.side-item/.chip-solid/.chip-link` match no component), 616 hard-coded hex outside token declarations (vs `verde.css`: 33)
- **Description:** Legacy rules re-overridden by `#app`-scoped token rules; any component not covered by a verde override renders the legacy palette regardless of theme. **Remaining work:** delete dead rules; tokenize or mark the legacy layer deliberately.

### BUG-0030 — Focus ring color is theme-invariant (low contrast on light surfaces)

- **Severity:** P3 · **Category:** Accessibility (WCAG 2.2 focus appearance) · **Status:** Open
- **Affected files:** `motion.css:19` (`--motion-focus: #14a866`, zero theme overrides), drives `:focus-visible` at `:78-84`
- **Description:** Mid-green ring on white ≈ 2.6:1 — weak for keyboard users in light themes. **Remaining work:** re-map the token per theme (verde/themeStyles overrides).

### BUG-0031 — Phone window control buttons 24×28 px

- **Severity:** P4 · **Category:** Accessibility / touch targets · **Status:** Open
- **Affected files:** `styles.css:1416` (vs 44px guidance used elsewhere at `:1481-1502`)
- **Remaining work:** bump to ≥40px with the coarse-pointer media query.

### BUG-0032 — One malformed Ollama NDJSON line aborts the whole generation

- **Severity:** P4 (policy) · **Category:** Robustness · **Status:** Open
- **Affected files:** `providers.rs:465-466` (non-JSON line → `Err` aborts), LM Studio skips non-`data:` lines `:470-477`
- **Description:** Fail-closed policy: one bad frame kills an otherwise-good generation. Honest error, but stricter than the LM Studio path. **Remaining work:** decide a single policy (skip+count vs abort) for both providers.

### BUG-0033 — Study non-form updates can drop concurrent writes (narrow lost-update window)

- **Severity:** P4 (suspected) · **Category:** Concurrency (FE) · **Status:** Open
- **Affected files:** `StudyMode.tsx:305-309` (whole-record write), `StudyHome.tsx:88,163-169`, `PracticeLoop.tsx:83-84`, `StudyLibrary.tsx:69-73,102`
- **Description:** Handlers close over render-time `data`; an async write landing between render and click is reverted. The chat path is correct (re-reads storage). **Remaining work:** make all update paths functional (`update(prev => …)`).

### BUG-0034 — Study ask ships the entire conversation history; BE uses the last 20 turns

- **Severity:** P4 · **Category:** Performance / payload · **Status:** Open
- **Affected files:** `StudyMode.tsx:937`, `tauri.ts:135-150`, `ui.rs:3328,3176` (`STUDY_HISTORY_TURNS = 20`)
- **Description:** Up to ~4 MB of JSON per question, 95% discarded at the BE. **Remaining work:** slice the last 20 turns in FE before invoke.

### BUG-0035 — Command-output streaming suppression is unmarked in the UI

- **Severity:** P4 · **Category:** UX honesty · **Status:** Open
- **Affected files:** `agent.rs:1163-1171` (events stop at 200 KB cumulative), `exec.rs:202` (retained tail)
- **Description:** After the cap, the FE silently stops receiving live chunks (transcript retains the tail). **Remaining work:** emit a "streaming paused (output capped)" marker event.

### BUG-0036 — Fresh `npm install && npm run test:ui` cannot run: esbuild missing from root devDependencies

- **Severity:** P3 · **Category:** Test infrastructure / reproducibility · **Status:** Fixed (2026-12-23)
- **Affected files:** `package.json` (root), and every `ui/tests/*.test.js` that bundles TSX (`import ... from "esbuild"`)
- **Description/Impact:** The UI test suite bundles the real Preact TSX sources with esbuild at import time, but the root manifest declared only `jsdom`. A fresh checkout following the recorded procedure (`npm install` at the root, then `npm run test:ui`) failed with `ERR_MODULE_NOT_FOUND: Cannot find package 'esbuild'` in every test file. The suite only ever ran in development shells where esbuild had been installed ad hoc and never recorded, so the recorded test results were not reproducible from the manifests alone. Found while re-verifying all previously requested items against the delivered v2.6.0 tree on 2026-12-23.
**Fix implemented (2026-12-23):** `esbuild` added to root `devDependencies` (pinned `^0.28.2`, the same major the UI manifest already declared); root `package-lock.json` regenerated. No application source changed.
**Verification:** fresh root `npm install` followed by `npm run test:ui` collects 770 tests — 769 pass, 1 fail, the single failure being the pre-existing cargo-blocked legal-generator probe (`spawnSync cargo ENOENT`, §11 environment limitation). Adapter suites 83/83 and extension suites 25/25 pass; `tsc --noEmit` and `vite build` green. Two test records were also updated while re-baselining (test-only): `changelog-data.test.js` release count 26 -> 27 for the v2.6.1 entry, and `release-history-jsdom.test.js` entry lookup scoped to the version row so notes that mention other version numbers cannot collide.

### BUG-0037 — Manifest version-pin record test drifted two releases behind (failed on the delivered v2.6.1 tree)

- **Severity:** P3 · **Category:** Test record accuracy · **Status:** Fixed (2026-12-23)
- **Affected files:** `ui/tests/study-workspace.test.js` (test "… is the current version and earlier changelog entries stay"), `ui/package-lock.json`
- **Description/Impact:** The record test pinned `ui/package.json`, `ui/package-lock.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` to `2.5.0` while the manifests it reads already moved to `2.6.0` and then `2.6.1`. The test therefore failed on the delivered v2.6.1 tree ("2.5.0 is the current version…" against 2.6.1 manifests), contradicting the v2.6.1 verification record that counted a single suite failure. Found on 2026-12-23 while verifying the v2.6.2 build; a strict per-test failure listing of the full suite (indented sub-test lines, not only top-level file lines) exposed it. `release-history-jsdom.test.js` passes `appVersion` as an explicit fixture, so it is a component test, not a manifest pin, and needed no change.
**Fix implemented (2026-12-23):** the pin is re-pointed to the current manifests as part of the v2.6.2 move (all four manifest reads assert `2.6.2`; the lockfile's two version fields are aligned to the UI manifest). The test title states the version it pins, so future manifest moves must update this one assertion — same class of test-record update the v2.6.1 entry recorded.
**Verification:** `node --test ui/tests/study-workspace.test.js ui/tests/changelog-data.test.js` green; full UI suite 779 tests — 778 pass, 1 fail (the recorded cargo-blocked probe, §11).

### BUG-0038 — Rail sliding selection indicator present in code but invisible: three style layers painted over it

- **Severity:** P3 · **Category:** UI motion / visual regression · **Status:** Fixed (2026-12-23)
- **Affected files:** `ui/src/verde.css`, `ui/src/themeStyles.css`, `ui/src/refreshed.css` (fix); `ui/src/motion/motion.css` + `ui/src/components/SettingsModal.tsx` (feature side); `ui/src/styles.css` (legacy fills left in place, overridden)
- **Description/Impact:** The main navigation rail mounts a shared measured selection rectangle (`SelectionIndicator` → `.motion-selection-box`) whose whole purpose is that the active highlight slides between rows instead of blinking. Three later layers each painted an opaque active fill on the button itself with higher cascade priority than the motion layer's neutralizer: legacy `styles.css` (`.rail-button.active { background: #fff; … }` and the dark variant), Verde (`#app .rail-button.active { background: var(--v-mint); … }`), and the material_you wallpaper-accent block in `themeStyles.css` (`background-color: color-mix(…)` at id+4 specificity). The component kept measuring and sliding, but the button's own fill covered it, so from the user's perspective the animation "was not used anymore". The Settings nav never adopted the indicator at all.
**Fix implemented (2026-12-23):** the active fill moved onto the box everywhere. Verde active rows are transparent and keep only the text state; the themeStyles wallpaper-accent block no longer lists rail/Settings rows (Study nav and sub-tab strips keep their static fill); the Refreshed glow gradient rides the box; the legacy styles.css fills stay but lose the cascade (documented import order is now pinned by a test). `SettingsModal` mounts the same indicator inside `.settings-nav` (vertical slide), with `material_you` row radius on the box. `aria-expanded` panel-open rows keep a static fill because they are not the view selection.
**Verification:** `ui/tests/nav-selection-css.test.js` (5 tests) pins every layer's role; a Settings jsdom test asserts the box renders and survives tab switches; Chromium renders from the shipped stylesheets confirm the box on the selected row in light and dark themes. Full UI suite 785 tests — 784 pass, 1 fail (cargo probe, §11).

### BUG-0040 — Full checkpoint-history modal rendered inside the transcript subtree; owner reports it cannot be closed (found in v2.8.x)

- **Severity:** P2 · **Category:** Modal containment / UX blocker · **Status:** Fixed (2026-12-24)
- **Affected files:** `ui/src/components/ChatCheckpoints.tsx` (portal + Escape), `ui/src/chat-remake.css` (z-index), `ui/tests/chat-remake-v2-jsdom.test.js` (record stays green), root `package.json` (none)
- **Description/Impact:** Owner report (2026-12-24, with a screenshot of the CheckpointsPane filling the window): "once opened the snapshots i cannot close it". The full workspace checkpoint history is opened from a conversation's Checkpoints section as a `position: fixed` modal, but the JSX rendered it INSIDE the per-chat `<details class="chat-checkpoints">` subtree. A fixed-position element only escapes that subtree while every ancestor keeps a plain containing block; any transform, filter, will-change or containment quirk on a transcript ancestor (motion layers, theme skins, future refactors) silently turns the backdrop into an element-local overlay: the modal then paints where the section is, its head/Close button can end up outside the visible area, and neither the dim-area click nor Escape reach it. The DOM harness reproduced the OPEN path but the close path passed there (modal mounts, Close unmounts it), so the exact real-renderer trigger was not reproduced in this sandbox; the fix removes the whole failure class instead of chasing one skin.
**Fix implemented (2026-12-24):** the modal is now mounted through `createPortal` straight into `document.body` — identical classes, so the existing jsdom record (`chat-remake-v2-jsdom.test.js` opens and closes it) stays green unchanged. A window-level Escape listener (mounted only while the modal is open) closes it from wherever focus sits, and the backdrop z-index moves 90 -> 120, above the other fixed layers (background-coding-notice 90, file preview 110) and below the toasts (200). The in-section restore ConfirmDialog keeps its own behaviour (Escape + backdrop + close icon) and was not moved in this pass.
**Verification:** chat-remake-v2 record green (open -> rows -> Full history -> Close -> unmount) after the portal; a dedicated DOM probe confirmed the Close button unmounts the backdrop; full `test:ui` 820 tests — 819 pass, 1 fail (cargo probe, §11). The owner must confirm on Windows that the modal now shows its "Full checkpoint history" head with Close and that Escape works.

### BUG-0039 — Every Settings save rejected: validator whitelist missing `timer_alarm` (shipped v2.8.0)

- **Severity:** P1 · **Category:** Settings persistence / validator drift · **Status:** Fixed (2026-12-24)
- **Affected files:** `src-tauri/src/settings.rs` (`SOUND_EVENT_IDS`, fix + regression test); `ui/src/soundEffects.ts` (`SOUND_EVENTS`, restored event row); `ui/tests/study-stopwatch.test.js` (stale record); `src-tauri/src/ui.rs` (`ui_settings_set`, logging); root `package.json` (`test:ui` script)
- **Description/Impact:** v2.8.0 defined five sound events everywhere except the one place that decides what may be saved: `SOUND_EVENT_IDS` still listed only `task_complete`, `task_failed`, `task_stopped`, `approval_required`. The Rust factory default carried `timer_alarm` ("Wake up alarm.wav"), the UI's `normalizeSoundEffects` merges that default into every draft, and the app's own error dialog screenshot (2026-12-24) shows the result: pressing Save in Settings always failed with "Settings were not saved: sound_effects.events has an unknown event \"timer_alarm\"" — no setting of any kind could be stored, because the map the app itself constructs never passes the app's own validator. `SettingsStore::load` does not validate (lenient by design), so the failure only appeared on save. The v2.8.0 changelog even says "the five event sounds default to them", and the Rust test `sound_effects_default_to_bundled_files_and_survive_old_files` asserts defaults validate OK — it would have caught this, but the full `cargo test` never ran on the shipped tree (sandbox has no Tauri toolchain; only the new pure-logic pieces were mirrored standalone, and the settings validator was not among them).
- Two secondary findings on the same report: (1) the copied error log was empty of the failure because `ui_settings_set` returned the validation error to the dialog without ever writing it to `app_log`; (2) the Settings card redesign (2.7.0) dropped the pre-2.7 dedicated "Timer sound" section, so the timer alarm default was not configurable anywhere, and the stale source-reading test (`study-stopwatch.test.js` "…dedicated Timer sound section…", expecting `builtin:alarm` and the old layout) could not flag it because `study-stopwatch.test.js` was one of four study suites missing from the `test:ui` script — the suite count 784/785 in the v2.8.0 record never included it.
**Fix implemented (2026-12-24):** `timer_alarm` added to `SOUND_EVENT_IDS` (now `[&str; 5]`) with a comment naming the bug. New Rust test `every_factory_default_sound_event_is_in_the_validator_whitelist` iterates the factory defaults and fails if any default event is missing from the whitelist or any default choice is invalid — defaults and validator cannot drift apart silently again. `SOUND_EVENTS` gained the "Timer alarm" row (same dropdown + Preview as the chat events), restoring configurability inside the current card design. `ui_settings_set` writes `settings save rejected: {error}` (and `save rolled back: …` for the emergency-hotkey branch) to `app_log` so copied logs carry the failure. The stale stopwatch record was rewritten to the current card layout and bundled-WAV default, and `study-stopwatch`/`study-workspace`/`study-document-fixes`/`study-formats` were added back to `test:ui`.
**Verification:** stopwatch suite 11/11 (was failing before the fix), the three other returned suites 24/24, full `test:ui` 820 tests — 819 pass, 1 fail (the recorded cargo-blocked legal probe, §11). `changelog:generate` + `--check` green. The Rust settings logic (whitelist change + regression test) verified in the standalone mirror crate: 3/3 pass on the fixed tree, and with the whitelist reverted to the shipped 4-event state all three fail — the regression test reports exactly `factory default event "timer_alarm" is missing from SOUND_EVENT_IDS` (§11 environment limitation; full `cargo test` must run on the owner's machine, `npm run test:rust`).

### BUG-0041 — Deletion history crashed every render ("Cannot read properties of undefined (reading 'length')"); the log drowned in repeated window.error lines

- **Severity:** P1 · **Category:** Frontend crash / log noise · **Status:** Fixed (2026-12-24)
- **Affected files:** `src-tauri/src/datacontrols.rs` (`DeletionRecord` serde, fix); `ui/src/components/DataControlsPane.tsx` (guards, fix); `src-tauri/src/ui.rs` + new `src-tauri/src/diag_dedupe.rs` (log burst collapse); `ui/tests/data-logs-jsdom.test.js` (regression record)
- **Description/Impact:** Owner report (2026-12-24, with the copied `neelima.log`): "console does not reveal any errors in the logs it just displays random junk … the deletion history button does not work". The log showed the same `window.error` — `TypeError: Cannot read properties of undefined (reading 'length')` inside `Array.map` from a component invocation — repeated ~20 times. Root cause chain: `DeletionRecord::errors` carried `#[serde(default, skip_serializing_if = "Vec::is_empty")]`, so every SUCCESSFUL deletion record serialized without the `errors` key at all; the frontend read `record.errors.length` inside the history table's `map` and threw. The throw happened during render, so the table never committed (the pane stayed on "Loading…" and the button "did not work"), and because Preact re-renders the mounted pane on every store update, the identical error was logged again and again — the "random junk".
**Fix implemented (2026-12-24):** the serde attribute is removed — `errors` (and `targets`, which already serialized) are now always present on the wire; the frontend additionally guards both fields with `Array.isArray(...)` so an old archive or an older backend can never crash the table again. For the log noise, a new pure module `diag_dedupe.rs` collapses identical frontend-console bursts in `ui_diagnostics_log`: the first occurrence is written, identical repeats inside a 2 s window are swallowed, every 25th repeat is re-written so an ongoing burst stays visible, and when a different message arrives (or the window elapses) a one-line `previous message repeated N time(s)` summary closes the burst.
**Verification:** mirror crate (`scripts/build_mirror_290.py`): `DeletionRecord` roundtrip asserts `errors`/`targets` always serialize, and a negative control reproducing the OLD `skip_serializing_if` shape asserts the old bug existed — 21/21 mirror tests pass. jsdom regression (`data-logs-jsdom.test.js`): records WITHOUT `errors`/`targets` render all rows ("0 target(s)"), records with errors show the error badge. The u32/u64 loop-type bug the first mirror build caught in the dedupe tests was fixed before delivery. Full `test:ui` 861/861 pass (with the Rust toolchain on PATH for the legal probe).

### BUG-0042 — Export card: conversation checkboxes unreachable ("cannot select chats during the export")

- **Severity:** P2 · **Category:** State machine dead-end / data export · **Status:** Fixed (2026-12-24)
- **Affected files:** `ui/src/components/DataControlsPane.tsx` (fix); `ui/tests/data-logs-jsdom.test.js` (regression record)
- **Description/Impact:** Owner report (2026-12-24): "cannot select chats during the export". The Export card encoded "Everything" as `exportIds.size === 0`: an empty set meant "export all", which disabled every row checkbox (`disabled={exportIds.size === 0}`), and the "Everything" checkbox's onChange only handled the CHECKING direction — unchecking it performed no state change, so the empty set was permanent and `toggle()` could never fire. The user could export everything (the archive button still worked, sending `allConversations: true`) but could never select individual chats — exactly the reported symptom.
**Fix implemented (2026-12-24):** an explicit `exportAll` flag (default true, reset on section entry) replaces the size-0 meaning. While it is on, rows stay disabled and the button reads "Export archive…"; unchecking "Everything" enables the rows; the button then reads "Export N selected…" and is disabled while N is zero; re-checking "Everything" clears the selection and returns to the full archive. The runExport guard keeps the old no-tasks protection for the Everything path.
**Verification:** jsdom regression in `data-logs-jsdom.test.js`: rows start disabled, unchecking enables them, toggling a row switches the button to "Export 1 selected…", re-checking returns to "Export archive…" with rows disabled again.

### BUG-0043 — v2.8.2 follow-up: the checkpoint-history modal's dedicated styles never matched its body portal

- **Severity:** P3 · **Category:** CSS scoping / modal chrome · **Status:** Fixed (2026-12-24)
- **Affected files:** `ui/src/chat-remake.css` (fix); `ui/tests/owner-rule-css.test.js` (guard record)
- **Description/Impact:** The v2.8.2 close fix (BUG-0040) portals the full-history modal into `document.body`, which sits OUTSIDE the `#app` root element — but every `.chat-cp-history-*` rule was scoped `#app .chat-cp-history-*`, so none of them applied: the 980x720 flex layout, the scrollable body, the header hairline and the z-index 120 were all silently lost, and the modal fell back to the generic `.modal` chrome. Close still worked (the JSX button is not CSS-dependent), but the modal rendered unstyled.
**Fix implemented (2026-12-24):** the five rules are now body-scoped (`.chat-cp-history-backdrop`, `-modal`, `-head`, `-body`, and the nested `.checkpoints-page` reset). A guard test pins that no `#app .chat-cp-history-*` selector returns.
**Verification:** `owner-rule-css.test.js` pins the body-scoped rules; chat-remake jsdom records stay green (open -> Close -> unmount). Owner confirmation on Windows still applies for BUG-0040's close paths.

### BUG-0044 — Editor tab hover preview dumped raw file text (owner: show card facts instead; "use English instead of chinese")

- **Severity:** P3 · **Category:** Preview design / content exposure · **Status:** Fixed (2026-12-24)
- **Affected files:** new `ui/src/tabPreview.ts`; `ui/src/editorTabs.ts` (raw-text preview removed); `ui/src/components/ui/EditorTabs.tsx` (metadata card render); `ui/src/components/FileTree.tsx` (wiring); `ui/src/workspace.css` (card styles); `ui/tests/tab-preview.test.js` (new suite)
- **Description/Impact:** Owner report (2026-12-24, referencing the structured Checkpoints card as the target look): "in tab preview instead of displaying the text can it like display like this(check pasted image)? also can you use English instead of chinese?" The hover preview over an open editor tab rendered the first 8 lines/480 chars of the file verbatim (`tabPreviewText`), so a file written in Chinese (or any language) flooded the card with untranslated content; there are NO Chinese UI strings anywhere in the source (verified by a full CJK sweep) — the Chinese the owner saw was file content.
**Fix implemented (2026-12-24):** the card now shows structured English metadata and zero file text: file name + unsaved-changes badge, path, and a fact block (Language from the file-kind label, Lines, UTF-8 Size). `tabPreviewMeta()` builds the facts; the raw-text preview path and its constants are removed. The card keeps the 500 ms dwell, Escape/scroll dismiss and viewport clamping.
**Verification:** `tab-preview.test.js` (6 tests): language labels for known/unknown/extensionless files, UTF-8 byte counting (é=2, 日=3), empty-file state, CRLF line counting. `editorTabs.test.js`/`editorTabs-jsdom.test.js` stay green (the store module stays import-free and raw-loadable).

---


### BUG-0045 — Frameless window cannot be moved: maximized drag poisons tao's `dragging` flag

- **Severity:** P1 (owner-reported, daily-use blocker) · **Category:** Window management · **Status:** Fixed (2026-12-25, v2.11.1) — implementation + regression tests complete; Windows runtime verification outstanding
- **Affected files:** `ui/src/windowDrag.ts` (new guard), `ui/src/App.tsx` (installs it), pinned chain: `ui/src/components/TitleBar.tsx`, `src-tauri/capabilities/ui.json`; underlying library: `tao 0.38.0` (`platform_impl/windows/window.rs` `handle_os_dragging`)
- **Description/Impact (owner report 2026-12-25: "i cannot move the app window"):** The windows are frameless (`decorations(false)`, main window built bare with two child webviews in `lib.rs`), so moving depends on the frontend `data-tauri-drag-region` chain. The audit of the whole chain found it intact — the drag script is injected into child webviews (verified in the pinned `tauri-2.13.1` source), `core:window:allow-start-dragging` is granted to the `ui` webview, and the title bar's CSS passes clicks through to the drag region in every theme (aurora and liquid-glass overlays are `pointer-events: none`). The failure is at the windowing layer: on a **maximized** frameless window, Tauri's drag script still calls `start_dragging`; tao sets its internal `dragging` flag **before** posting `WM_NCLBUTTONDOWN` and clears it only on `WM_EXITSIZEMOVE` — which Windows never fires for a caption drag on a maximized window. The flag therefore sticks `true` forever and **every later drag attempt is a silent no-op, even after the window is restored**. The window becomes unmovable until the app restarts. The same poisoning is possible whenever a `start_dragging` call does not end up entering the move loop.
**Fix implemented (2026-12-25):** new `ui/src/windowDrag.ts` — a document-level capture-phase mousedown guard installed once at boot (App effect), matching Tauri's own semantics (the drag region must be the hit-test target). While the window is maximized it blocks Tauri's drag script on that press (removing the poison path) and implements the standard drag-to-restore behaviour: the press is tracked, and once the mouse moves past a 6 px threshold the window is unmaximized and `startDragging` hands the gesture to the OS move loop (`unmaximize` is a no-op when not maximized, so a stale cache can never maximize instead). A plain click on a maximized title bar still only maximizes-toggles via double click and never restores. Non-maximized presses are untouched — Tauri's own script keeps handling them. The cached maximized state refreshes on `tauri://resize` (covers buttons, Aero snap and Win+Up).
**Verification:** new `ui/tests/window-drag.test.js` (5 tests): takeover of maximized presses before Tauri's script, drag-to-restore order (`unmaximize` → `startDragging`) with threshold behaviour, no-op for non-maximized presses (no double-drag), buttons untouched while maximized, and the chain pins (attribute on TitleBar + ModeSelection, capability scoped to the `ui` webview with `core:window:allow-start-dragging`, guard installed at boot). Full UI suite 876/876 with cargo available; `tsc --noEmit` and production build green. **Outstanding:** Windows runtime acceptance (drag while maximized restores and follows the cursor; normal drag unaffected; drag works again after maximize/restore cycles without an app restart).

---

### BUG-0046 — `cargo run` fails with `invalid type: string "nelanguage", expected a sequence`

- **Severity:** P1 (owner-reported, build blocker) · **Category:** Build configuration · **Status:** Fixed (2026-12-25, v2.11.2) — config corrected against the pinned crate source; owner-side `cargo run` acceptance outstanding
- **Affected files:** `src-tauri/tauri.conf.json` (`bundle.fileAssociations`)
- **Description/Impact (owner report 2026-12-25: "this appears every time when i try to run cargo run and doesnt open the app"):** the Phase 2 completion (v2.11.0) added the `.nelanguage` Windows file association with `"ext": "nelanguage"` as a bare JSON string. The pinned toolchain parses the config with tauri-build 2.8.1 → tauri-utils 2.11.1, where `FileAssociation` declares `ext: Vec<AssociationExt>` — a sequence — so deserialization fails inside `tauri_build::try_build` (`build.rs:5`, panic message matches the delivered `.expect("failed to run tauri-build")`), and every `cargo run`/`tauri build` aborts before compilation. The gap slipped through sandbox verification because the sandbox cannot build the Tauri lib, so the config was never parsed by the real schema; verified against the pinned `tauri-utils-2.11.1` source (`config.rs:1502`, `deny_unknown_fields`, `AssociationExt` deserializes from a string and strips a leading dot).
**Fix implemented (2026-12-25):** `bundle.fileAssociations[0].ext` is now the accepted array form `["nelanguage"]`; every other field already matched the pinned struct (`name: Option<String>`, `description: Option<String>`, `role: BundleTypeRole` with default `Editor`). JSON validity re-checked. The same one-line defect was found and fixed in the parallel audit trees (`work/neelima-300`, `work/neelima-patch`) so no tree carries a broken association.
**Verification:** config parsed as valid JSON with the corrected shape; manifests consistent at 2.11.2. Rust-side acceptance is the owner's: `cargo run` must reach a full build and launch, then the double-click `.nelanguage` import flow from the Phase 2 acceptance list.

---

### BUG-0047 — About → Languages / translation UI shipped without CSS for its shared classes

- **Severity:** P2 (owner-reported design-rule violation) · **Category:** Design system / UI polish · **Status:** Fixed (2026-12-25, v2.11.2) — all rules implemented with canonical tokens; owner-side visual acceptance outstanding
- **Affected files:** `ui/src/styles.css` (shared utilities + `.languages-settings` additions), `ui/src/verde.css` (`.btn-quiet.active`); audited component: `ui/src/components/LanguagesPane.tsx`
- **Description/Impact (owner report: "the new sections does not follow the design rules of the app"; repeated 2026-12-25):** a class-by-class audit of the Languages pane against `DESIGN.md`/`DESIGN_ENFORCEMENT.md` found ten classes used in shipped UI with **zero CSS rules anywhere in the app**: `.visually-hidden` (screen-reader-only table headers rendered as visible stray text — affects the Data Controls pane too), `.field-hint` (hints rendered as plain body copy), `.field-warn` (consent/error warnings rendered without the `--v-warn` semantic colour), `.btn-row` (button clusters without the shared flex/gap layout), `.translate-input`, `.translate-result` (result card had no surface, hairline or radius), `.translate-text` (raw browser-default `<pre>` styling), `.langedit-source`, `.langedit-suggest`, `.langedit-suggest-text`; plus `.btn-quiet.active` had no selected state, so the editor's All/Untranslated/Incomplete filters and the Both/Translated toggle showed no visible selection.
**Fix implemented (2026-12-25):** all missing rules implemented, tokens only (`--v-*`): `.visually-hidden` as the standard clip/clip-path SR-only utility; hints muted at 11.5 px; warnings in `--v-warn`; `.btn-row` flex + 8 px gap; the translate result card and editor suggestion block reuse the pane's own `.lang-pack-report` pattern (surface-2 step, 1 px `--v-line` hairline, `--v-r-sm` radius); output text keeps `white-space: pre-wrap` but uses the body text role (Inter, `--v-ink-2`); editor inputs sized to their cells; selected quiet toggles use the `DESIGN.md` §7 selected treatment (mint background, mint-line border, accent-deep text). No emoji, no raw hex, no new tokens, no other surfaces touched.
**Verification:** class coverage re-scan shows every pane class now has rules; `tsc --noEmit` + production build green; the ten localization and design-guard test files pass 62/62; full UI suite 875/876 in the sandbox (single failure = documented environmental `cargo metadata` case). **Outstanding:** owner-side visual pass of the Languages page in Dark and Light themes.

### BUG-0048 — About → Languages had no sub-sections and broke the settings hierarchy (owner: "sub sections just like data sections")

- **Severity:** P2 (owner-reported design-rule violation, repeated request) · **Category:** Design system / Information architecture · **Status:** Fixed (2026-12-25, v2.11.3) — redesign implemented and sandbox-verified; owner-side visual acceptance outstanding
- **Affected files:** `ui/src/components/LanguagesPane.tsx`, `ui/tests/languages-page-jsdom.test.js`, `ui/tests/translation-settings-jsdom.test.js`
- **Description/Impact (owner report, 2026-12-25: "the language sections in the app should have sub sections just like data sections and it does not follow neelima design rules make sure to apply the design to the language section"):** the pane rendered all seven feature groups on one endless scroll and repeated page-level headings inside itself — `TranslationEngineSection`, `TranslateToolSection` and `TranslationEditorSection` each carried their own `settings-page-head` (eyebrow + 24 px h3), so the page showed four competing page titles and no navigation, unlike every other Settings surface. The Data Controls pane sets the app's presentation contract for grouped panes: a `dc-nav` section tablist and one `dc-card` per job ("one screen = one job").
**Fix implemented (2026-12-25):** the pane now mirrors that contract exactly — a `dc-nav` `role="tablist"` under the page head with six sub-sections (Application language, Language packs, AI response language, Translation, Translate text, Translation editor), `role="tab"` + `aria-selected` matching Data Controls, section bodies in `dc-card` blocks with `dc-card-title` headers, the three nested page-level headings demoted, the engine's Routing / Local runtimes / Hosted provider / Cache & limits clusters kept as shared `settings-group-head` h4 dividers inside one engine card, and the duplicated "AI response language" subhead removed. Presentation-only: identical state, handlers, Rust commands, settings payloads and localized strings; nav labels reuse existing catalog keys so no completeness percentage changes. Icons from the inline `Icon` component (`text`, `folder`, `spark`, `settings`, `arrow`, `pen`); no emoji, no new CSS rules or tokens needed — `dc-nav`/`dc-card` rules already exist for Data Controls and carry the canonical `--v-*` palette across all themes and Refreshed palettes.
**Verification:** `tsc --noEmit` + production Vite build green; the Languages suite gained a section-navigation test (six tabs, default section, exactly one selected tab, content swaps both ways) and the pack/AI tests navigate their sections — 6/6 pass; translation-settings 4/4, settings + data-logs suites green; full UI suite 876/877 in the sandbox (single failure = documented environmental `cargo metadata` case, unchanged from v2.11.2). **Outstanding:** owner-side visual pass of the redesigned page in Dark and Light themes; the language-switch scope bug (switches only the language block, not the whole app) is tracked separately and NOT fixed by this change.

### BUG-0049 — Delivered `.nelanguage` examples and format doc describe the superseded JSON shape, so every import fails (owner: "the nelanguage cannot open the app ... encountered an error when importing the language file ... nor the double click works")

- **Severity:** P1 (owner-reported, blocks the Phase 2 double-click acceptance and all manual pack imports) · **Category:** Deliverable defect / documentation truth (the importer was never defective) · **Status:** Fixed (2026-12-26) — corrected ZIP-format examples and a corrected spec delivered; owner-side import acceptance outstanding
- **Affected artifacts:** `examples/german-override.nelanguage`, `examples/kokborok-custom.nelanguage` and `docs/NELANGUAGE-FORMAT-1.md` as shipped in the 2026-12-25 localization audit bundle (v1.1.0-era artifacts); `scripts/gen_sample_packs.py` (still emits the old shape — flagged, not rewritten)
- **Description/Impact (owner report 2026-12-26):** the audit bundle shipped the two example packs as single UTF-8 JSON documents (`{"manifest": {...}, "strings": {...}}`, snake_case manifest) per `NELANGUAGE-FORMAT-1.md`, which describes the v1.1.0-era design. The shipped importer (Phase 2 completion, v2.11.0+) parses a **ZIP container** — `manifest.json` with camelCase fields (`id`, `name`, `author`, `locale`, `packVersion`, `translationFormatVersion`, `minNeelimaVersion`, optional `description`) plus `translations/<locale>.json` and optional `preview.png`/`LICENSE.txt`. A JSON document fails at the parser's first step (`not a readable .nelanguage package (ZIP)`), and because the picker, drag-and-drop and the OS double-click hand-off (`forward_nelanguage_paths` → `PendingPacks` → `ui_language_pack_pending`) all run the same `parse_pack_bytes` pipeline, every entry point shows the same error. FORMAT-1 additionally mis-documented `deny_unknown_fields`, a `registry.json`, `overrides/<locale>.json` and a 4 MiB cap — none of which exist in the shipped design (unknown manifest fields are ignored; install is a staged atomic swap into `<app data dir>/language-packs/<locale>/`; caps are 2 MiB total / 1 MiB per member / 64 members / 20,000 entries).
**Fix implemented (2026-12-26):** two corrected ZIP-format example packs built and delivered (`download/neelima-language-packs-fixed-2026-12-26/`): `german-override.nelanguage` (de-DE, eight override strings taken verbatim from the current bundled `ui/src/i18n/tables/de-DE.ts`) and `kokborok-custom.nelanguage` (kok-IN, four placeholder strings on catalog keys that exist in the current catalog; placeholders disclosed in the manifest description). Both are validated by a line-for-line Python port of `parse_pack_bytes`/`validate_manifest`/`is_valid_locale_tag` (script: `scripts/build_nelanguage_packs.py`). A corrected specification (`NELANGUAGE-FORMAT-2.md`) was written from `language_packs.rs` + `ui/src/i18n/languagePack.ts` and placed beside FORMAT-1 in the audit docs with an explicit supersession note; the old artifacts were left untouched per the append-only rule.
**Verification:** both packs PASS the parser-port validation (members, manifest schema, locale tags, caps, path safety, executable-content rejection, translations shape); the de-DE keys were confirmed present in the current catalog and locale tags confirmed against the real `is_valid_locale_tag`. No Rust toolchain in the sandbox, so the importer itself was not re-executed here — the parser source was audited line-by-line instead and was never defective. **Outstanding:** owner-side acceptance — import both packs via the Languages page picker, then drag-and-drop, then double-click (association requires an installed build or a manual Open-with in dev).

### BUG-0050 — Eleven registered commands have no ACL grant, so the updater, every `.nelanguage` pack command and all translation commands are denied at runtime (owner: "the updater does not work as it throws this error" — screenshot: `Command ui_update_check not allowed by ACL` on Settings → About, installed build v2.8.1)

- **Severity:** P0 (owner-reported; the update check has never worked and six language-pack commands + four translation commands are unreachable) · **Category:** Capability/ACL configuration defect · **Status:** Fix implemented (2026-12-27, source); owner build + runtime acceptance outstanding
- **Affected artifacts:** `src-tauri/permissions/app.toml` (`allow-app-commands` list). Registration and grants are two separate lists that this project keeps in lock-step by test (`src-tauri/tests/acl_coverage.rs`, `tests/ui_command_acl.rs`); the grant list had not been updated since the audit that pinned it at "126 registered, 125 granted, stale 0, missing 0 (exemption: `native_host_pipe_path`)".
- **Mechanism (verified against tauri 2.13.1 source, `crates/tauri/src/webview/mod.rs` `on_message` + `crates/tauri/src/ipc/authority.rs`):** `src-tauri/build.rs` turns on the app ACL manifest assembled from `src-tauri/permissions/*.toml`, which enforces a capability check on EVERY invocation, local AND remote. A command is callable only if some capability grants it: `capabilities/ui.json` grants the `ui` webview the single set `allow-app-commands`. A registered-but-ungranted command therefore fails at IPC dispatch with `Command <name> not allowed by ACL` (release build message) — the compiler and `cargo test` never see it, exactly as the file's own header comment warns ("`ui_boot` shipped registered but ungranted, and nothing failed until the native acceptance run called it").
- **Denied commands (11):** `ui_update_check` (added 2.8.0 with the About update-check feature — the reported error), `ui_language_pack_install`, `ui_language_packs_list`, `ui_language_pack_read`, `ui_language_pack_remove`, `ui_language_pack_export`, `ui_language_pack_pending` (added with the pack installer), `ui_translate`, `ui_translate_cancel`, `ui_translation_cache_clear`, `ui_translation_probe` (added with the translation engine). Cross-check method: extract `generate_handler!` names from `src-tauri/src/lib.rs`, extract `commands.allow` from `permissions/app.toml`, set-difference — 149 registered ui/browser_bridge commands, 138 granted before the fix, 149 after.
- **Impact beyond the updater:** every `.nelanguage` entry point that survives parsing still fails at the install step — `ui_language_pack_pending` (boot hand-off listing) and `ui_language_pack_install` (picker, drag-drop, double-click) were all ACL-denied. This is a second, code-level root cause of the owner's 2026-12-26 report (BUG-0049 fixed only the example-pack defect); even a perfectly formed pack would have failed with an ACL error before this fix. The four translation commands were equally dead.
- **Fix implemented (2026-12-27):** the eleven command names appended to `allow-app-commands` in `src-tauri/permissions/app.toml`. `native_host_pipe_path` stays deliberately ungranted (extension stdio-host command, no webview caller — pinned by `tests/ui_command_acl.rs:131-135`).
- **Verification:** (1) line-for-line Python replication of both `acl_coverage.rs` assertions (`every_registered_ui_command_is_granted`, `no_granted_ui_command_is_stale`) executed against the patched tree: PASS (149/149, 0 missing, 0 stale); (2) full UI test suite `npm run test:ui`: 877 tests, 876 pass, 1 pre-existing environmental failure (`legal-inventory.test.js` "regeneration is a no-op" — spawns `cargo`, absent in the sandbox; documented in PATCH-NOTES 2026-12-19); (3) `npx tsc --noEmit` clean and `vite build` succeeds. **Outstanding:** `cargo test --test acl_coverage --test ui_command_acl` and a native run of Settings → About → Check for updates on the owner's Windows machine; the fix only takes effect in a newly built installer — the installed v2.8.1 build cannot be repaired in place.


## 6. Security Findings

Full findings with evidence in the register (BUG-0025/0026/0027/0028). No Critical or High vulnerabilities found. Explicitly verified-good (code-read, no finding):

1. **API keys at rest:** DPAPI via `CryptProtectData` (`api_providers.rs:521-548, 708-720`), endpoint-identity binding `:611-648`, atomic temp-file write `:579-607`, non-Windows builds refuse to store keys (fail closed) `:784-792`. Cloud tokens DPAPI-wrapped (`cloud.rs:757-778`).
2. **Keys never logged:** repo-wide grep for key/token/secret in `println/eprintln/log` → no matches; `app_log::write` redacts key-shaped strings and user paths on write and read (`app_log.rs:202-232`); log rotation 1 MB→`.1`, line cap 8 KB.
3. **SSRF guards:** link preview and cloud imports go through `ssrf_get` (`cloud.rs:269-361`): HTTPS-only, no user:pass, per-hop DNS re-validation + public-IP pin, redirect hops re-validated (max 3), streamed size cap, no proxy. API provider clients apply the same `ip_is_public` guard (`api_providers.rs:347-411, 820-857`).
4. **Approvals:** default `AskAll` (`settings.rs:631`); no setting skips approvals; `FullAccess` still force-asks home-delete/force-push/icacls/mklink (`sec.rs:395-446`); built-in deny patterns cannot be disabled (`sec.rs:330-334`); malformed user regex fails the task closed (`agent.rs:634-644`); exec allowlist/denylist checked **before** spawn (`agent.rs:1128-1136, 1195-1199`).
5. **Prompt injection:** tool output rendered as text nodes (`BoundedPre`); markdown engine never parses HTML; only `dangerouslySetInnerHTML` input is the SVG path behind an allowlist-rebuilt sanitizer (`rich/sanitize.ts:84-144`); injection heuristic badge on suspicious tool results (`agent.rs:1316-1318`).
6. **Workspace confinement:** `Workspace::resolve` rejects `..`, Windows device names, canonicalizes deepest existing ancestor; symlink-escape tests exist (`workspace.rs:195-254`); exec cwd confined (`exec.rs:47-62`); FE cannot choose the terminal shell (`ui.rs:3710-3724`).
7. **Webview separation:** CSP `default-src 'self'; script-src 'self'`, no unsafe-eval; `withGlobalTauri: false`; asset protocol disabled; splash webview capability-locked to `ui_startup_status` + window close; provider webviews reach only `lb_bridge` behind origin allowlist + mount nonce + label check (`bridge.rs:96-111, 295-363, 353-363`).
8. **Extension surface:** UUIDv4 id + 256 KiB cap + tool allowlist enforced on BOTH sides (`protocol.js:11-31`, `browser_bridge.rs:233-306, 557-603`); extension id pinned in manifest key; `run_command` not in the bridge `ALLOWED_TOOLS`; approval waiter registered before event emit; rejection/timeout never executes (`browser_bridge.rs:470-543`).
9. **Dead/over-broad grants:** none found. `native_host_pipe_path` is deliberately granted to nobody (pinned by `tests/ui_command_acl.rs:131-135`); `tauri_plugin_opener` is registered with zero permissions and no call sites (Info — removable).

---

## 7. Performance Findings

| Bottleneck | Measurement methodology | Baseline | Root cause | Fix | Post-fix measurement |
|---|---|---|---|---|---|
| Adapter send-chain settle stall (BUG-0002) | Instrumented probe (event timeline) + suite timings, `node --test src-tauri/tests/adapter-runtime-jsdom.test.js` | 19/35 tests failing; `page settled after 5014 ms`; suite 70 s | One-shot `readyState` check + document-scoped `load` listener that never fires in jsdom | `readystatechange` listener added to `pageSettle` (`adapter_runtime.js:1613-1650`) | `page settled after 18 ms`; 35/35 pass; `test:adapters` 81/81 |
| Unbounded pasted-image echo map (BUG-0005) | Static audit + map-size behaviour test | Unbounded (≤8 data-URLs × every prompt of the session) | `clearUserImages` never called; no eviction | 32-prompt LRU bound + clear on `resetTask` | Behavioural test pins bound; suite green |
| Transcript append re-parse (BUG-0016) | Static complexity analysis (not executed — no cargo) | O(n²) cumulative line parses under lock | `append_once` re-reads whole JSONL per event | Documented (in-memory seen-id set) | NOT TESTED — requires Windows build |
| Checkpoint store growth (BUG-0015) | Static audit | Uncapped git snapshots per task batch | Snapshot per tool batch, no prune/gc | Documented (window + prune) | NOT TESTED — requires Windows build |
| Aurora layers animate while hidden | Static audit (`aurora.css:195,278` blur 52-64px; no `document.hidden` handling in `aurora.ts`) | GPU work continues when hidden | No visibility pause | Documented (prior §8.4 proposal b — NOT APPLIED, see below) | — |
| Prior memory-audit §8.4 patch status | Code verification of each proposed patch | — | — | — | Status: (a) parked-provider 90s destroy **NOT APPLIED** (`webprov.rs:33` uses `HIDDEN_IDLE_DESTROY_MS = 10 min`, parked panes have no separate timer); (b) aurora hidden pause **NOT APPLIED**; (c) hidden Coding panes stay mounted **NOT APPLIED (deliberate** — editor drafts/PTY preservation, `App.tsx:446-453`); (d) PdfReader window **PARTIAL** (3-page forward batches, but rendered pages never unmount — 500-page reads accumulate canvases); (e) screenshot 2048 **NOT APPLIED** (`capture.ts:16` uses 4096); (f) glass Sidebar-only **NOT APPLIED** (TitleBar + Sidebar + StatusBar all render LiquidGlassLayer); (g) shared 1-second tick **NOT APPLIED** (four independent `setInterval(…,1000)` at `StudyHome.tsx:78`, `PracticeLoop.tsx:65`, `mobileHooks.ts:16`, `Chat.tsx:305`). Baseline-checkpoint-on-first-creation **APPLIED** (`agent.rs:523-532`) |

Verified-bounded inventory (no action needed): stream tail 12 000 (`App.tsx:702`), early events ≤128 (`App.tsx:661`), provider events ≤20 (`App.tsx:809`), command-output 200 KB/task (`agent.rs:1156-1169`), xterm scrollback 5 000 (`TerminalPanel.tsx:224`), exec buffer tail-capped (`exec.rs:202`), search walk caps 4000/500/8/200 (`projectSearch.ts:36-43`), diagnostics 8 KiB/500 lines (`ui.rs:3791,3801`), toasts 6 s. Listener/observer hygiene verified good across motion, selection indicator, terminal, study context menu, adapter runtime observers.

---

## 8. Data Integrity Findings

1. **Delete-while-running resurrection** (BUG-0008/0014, P2/P3): FIXED 2026-12-21 (Batch 1) — refusal policy on all three deletion entry points + `HistoryStore` deletion tombstones under `transcript_lock`; persistence-layer tests executed 15/15 (see register for the outstanding Windows `cargo test` condition).
2. **meta.json non-atomic** (BUG-0018, P3): crash mid-write loses one conversation's metadata; recovery warns and skips. Transcripts themselves are append-only (crash-safe tail).
3. **Silent corrupt-line skip** (BUG-0019, P4): unreadable transcript lines vanish without user notice.
4. **Study archive round-trip lossy** (BUG-0013, P3): import restores conversations only.
5. **Cloud token rotation race** (BUG-0011, P3 suspected): unlocked refresh RMW can disconnect an account.
6. **Corrupt settings handling verified good:** backed up to `settings.corrupt-<uuid>.json`, defaults load, both failures surfaced (`settings.rs:660-692`; unit test at `:1258+`); legacy/unknown fields tolerated (`:1526-1589`).
7. **Archive integrity verified good:** manifest SHA-256 + per-member checksums + zip-bomb caps + id shape checks, commit re-validates (`datacontrols.rs:434-701`, `commands_data.rs:389`); "running" imported tasks forced terminal (`:663-668`).
8. **Recovery verified good:** unclean-exit marker (`lib.rs:484-488`), `previous_session_ended_uncleanly` surfaced in diagnostics (`ui.rs:3805`), orphaned `running`→`error` at boot without resuming uncertain work (`lib.rs:345-358`, `history.rs:291-329`).
9. **No duplicate-record path found** in normal operation (append-once dedupe by entry id; entry-id monotonic across restart, `history.rs:544-565`) — the only duplication risk is BUG-0008's resurrection path.

---

## 9. Fixed Issues

| ID | Title | Severity | Verified by |
|---|---|---|---|
| BUG-0001 | Stale generated changelog data | P2 | `changelog-data` + `release-history` suites 12/12; `changelog:check` no-op |
| BUG-0002 | pageSettle 5 s settle-cap stall | P1 | Probe 5014 ms→18 ms; adapter jsdom 35/35; `test:adapters` 81/81 |
| BUG-0003 | Orphaned `ui/src/rich.css` | P3 | New import-pin test; tsc clean; UI suite green |
| BUG-0004 | IME composition Enter submits half-composed text | P2 | New behavioural jsdom test in composer suite |
| BUG-0005 | Unbounded `userImageEcho` data-URL map | P3 | New behavioural bound tests |
| BUG-0006 | ScatterChart tooltip stray `$` | P4 | New structural test; rich-engine suite green |
| BUG-0007 | Transcript auto-scroll yank | P3 | Sticky-scroll guard; all chat/conversation suites green |
| BUG-0008 | Deleting a running conversation resurrects a zombie record | P2 | Batch 1 (2026-12-21): `HistoryStore` tombstone layer + refusal guard; repo `history.rs` test module executed 15/15 via standalone harness (10 pre-existing + 5 new, incl. deterministic append-vs-delete race and finalize-refusal tests); full Windows `cargo test` outstanding |
| BUG-0014 | Data Controls delete/wipe not gated on a running agent | P3 | Batch 1 (2026-12-21): guards on both Data Controls commands + shared tombstone layer; also fixed the pre-existing E0728 non-compiling command found during the fix; Windows `cargo test` outstanding |
| BUG-0050 | Eleven registered commands ACL-denied (updater check, all 6 language-pack cmds, all 4 translation cmds) | P0 | Grant list repaired in `permissions/app.toml` (2026-12-27): Python replication of both `acl_coverage.rs` assertions PASS (149/149); `npm run test:ui` 876/877 (1 pre-existing cargo-env failure); tsc + vite build clean; Windows `cargo test` + native About → Check-for-updates acceptance outstanding |

The seven audit fixes were re-verified in that audit's final full-suite run (section 11); BUG-0008/BUG-0014 (Batch 1, 2026-12-21) carry their own verification rows above. A Batch-1 fix is "implemented, regression-tested" — closure additionally requires the Windows `cargo test` run recorded in its Remaining work.

---

## 10. Unresolved Issues

Prioritized; every item stays open because it cannot be safely executed+verified in this environment (no cargo / no Windows runtime) or is a deliberate-scope decision — per brief rule 16, not silently skipped:

**Update 2026-12-21 (Batch 1):** BUG-0008 and BUG-0014 are implemented with regression tests (section 9) and leave this table; the remaining closure condition is the Windows `cargo test` run recorded in their entries. The fix pack's count discrepancy is hereby reconciled: the register contains exactly 35 entries (BUG-0001…BUG-0035, no gaps), so the earlier "29 unresolved" figure was an off-by-one against the 28 open ids the table enumerated; after Batch 1, 26 remain open.

| Priority | ID(s) | Why unresolved |
|---|---|---|
| 1 (fix first on Windows build machine) | BUG-0009 | Extends the SEC-002 hardened `Settings` struct; needs `cargo test` + careful review |
| 2 | BUG-0012, BUG-0018, BUG-0016 | Rust robustness/perf in terminal + history; needs `cargo test` |
| 3 | BUG-0010, BUG-0025, BUG-0011 | Rust-side image inlining, export redaction, token-lock (security-sensitive modules) |
| 4 | BUG-0017, BUG-0020, BUG-0015 | Watchdog + prompt cap + checkpoint pruning (mixed Rust/FE) |
| 5 | BUG-0013, BUG-0033, BUG-0034, BUG-0021, BUG-0022, BUG-0023 | FE-only, small; deliberately left for a focused UI pass to keep this audit's repairs minimal and fully reviewed |
| 6 | BUG-0019, BUG-0024, BUG-0028, BUG-0029, BUG-0030, BUG-0031, BUG-0032, BUG-0035 | P4 polish batch |
| 7 | BUG-0026, BUG-0027 | Security decisions gated on non-Windows build plans / native-host protocol change |

---

## 11. Test Execution Results

All results below are **actual executed results** from this audit session (Node v24.23.0, Linux sandbox). "cargo tests" could not run — no Rust toolchain in this environment.

| Test | Result | Evidence | Notes |
|---|---|---|---|
| `npm run test:ui` (final run) | 720 pass / 1 fail (721 tests) | session log | The single failure is `legal-inventory.test.js:177` "regeneration with unchanged inputs is a no-op", which shells out to `cargo metadata` (`scripts/generate-legal.mjs:225`) — **blocked by missing cargo, not an application bug**. At audit start the same suite was 713/714 with 2 failures (one of which was BUG-0001) |
| `npm run test:adapters` (final run) | 81 pass / 0 fail | session log | Was 62/19 at audit start — all 19 failures were BUG-0002, fixed and re-verified |
| `node --test src-tauri/tests/adapter-runtime-jsdom.test.js` solo | 35/35 | session log | Was 16/19-fail before BUG-0002 fix; deterministic in both solo and parallel runs |
| `npm run test:extension` | 25 pass / 0 fail | session log | background, protocol, scan-scheduler, provider content-script, extension-id |
| `ui` TypeScript `tsc --noEmit` | clean (exit 0) | session log | Run after all repairs; includes new/changed files |
| `npm run changelog:check` | ok (no-op) | session log | After BUG-0001 regeneration |
| `npm run installer:legal:check` | ok ("installer legal copies are current") | session log | — |
| `npm run legal:check` | **BLOCKED** | `spawnSync cargo ENOENT` at `generate-legal.mjs:225` | Environment limitation; the checked-in inventory itself passes all other legal tests |
| Rust unit/integration tests (`src-tauri/tests/*.rs`, 14 files incl. `acl_coverage.rs`, `ui_command_acl.rs`, `agent_loop_e2e.rs`) | **NOT TESTED** | no `cargo`/`rustc` binary in sandbox | Per brief rule 16 — explicitly marked, not assumed |
| Application runtime (splash, window, WebView2, PTY, DPAPI, NSIS installer) | **NOT TESTED** | Linux sandbox, Windows-first app | Static analysis only |
| Live AI provider communication | **NOT TESTED** | no credentials/connectivity | — |
| Instrumented adapter probe (`scripts/probe_adapter.js`, kept outside the repo) | 2 runs (before/after fix) | probe output in session log | Diagnostic evidence for BUG-0002 |
| New regression suites added this audit | 12 pass / 0 fail | `ui/tests/audit-repairs-regression.test.js` + IME test in `composer-menu-keyboard-jsdom.test.js` | Registered in `test:ui` |
| **Batch 1 (2026-12-21):** repo `history.rs` test module via standalone `#[path]` harness (`scripts/history-verify/`, rustc/cargo 1.100.1) | **15 pass / 0 fail, 6/6 consecutive runs** | harness output in session log | File under test is the repository file. 9 pre-existing tests (no regressions) + 5 new deletion-finality tests + the determinism-repaired continuation test (see next row) |
| **Batch 1:** pre-existing flaky test repaired — `continued_conversation_bubbles_to_top_and_reads_as_one_history` | 6/6 deterministic after repair; flake reproduced at pre-fix HEAD (5/5 failures) | harness output in session log | Pre-existing wall-clock fragility, NOT caused by the fix: the test relied on a 5 ms sleep + fresh `now_ms()` for its ordering; on this host the activity bump landed on the same/lower millisecond as the sibling's `started_ms`. Repaired test-only by pinning both ordering inputs; all assertion semantics unchanged. Full flake evidence recorded in the work log |
| **Batch 1:** `npm run test:ui` (final run) | **733 pass / 0 fail** | session log | The audit's single `legal-inventory` failure was `spawnSync cargo ENOENT`; with cargo installed it passes. Includes `conversation-lifecycle-jsdom`, Data Controls and `audit-repairs-regression` suites |
| **Batch 1:** `tsc --noEmit -p ui/tsconfig.json` | clean (exit 0) | session log | Re-run after Batch 1 (no FE files changed) |
| **Batch 1:** parse-level rustc check of the three tauri-bound edited files vs HEAD | no new error classes | session log | Only deltas are the unresolved `crate::agent` path references the fix adds (single-file compilation cannot resolve cross-module paths); full crate compile requires the Windows build machine |
| Full `cargo test` / `cargo check` of the neelima crate (Batch 1) | **NOT RUN** | webkit2gtk/gtk3 dev libraries and root access absent in this Linux sandbox; Rust toolchain installed via rustup (1.100.1) | The audit's "no cargo" limitation is partially lifted: the persistence layer now has executed tests via the harness; the crate build remains Windows-side |

---

## 12. Changed Files

Every file this audit created or modified, and why:

| File | Change | Why |
|---|---|---|
| `ui/src/changelog/releases.generated.ts` | Regenerated via `npm run changelog:generate` | BUG-0001 — stale generated data |
| `src-tauri/src/adapter_runtime.js` | `pageSettle` gained a `readystatechange` completion path + listener cleanup | BUG-0002 — settle-cap stall |
| `ui/src/App.tsx` | Added `import "./rich.css";` (line 75) | BUG-0003 — orphaned stylesheet |
| `ui/src/components/Composer.tsx` | IME composition guard at top of `onComposerKeyDown` | BUG-0004 |
| `ui/src/userImageEcho.ts` | Bounded map (32 prompts, LRU eviction, recency refresh) | BUG-0005 |
| `ui/src/store.ts` | Import + call `clearUserImages()` in `resetTask()` | BUG-0005 — die with the conversation view |
| `ui/src/rich/RichMessage.tsx` | ScatterChart tooltip `$` removed (line 969) | BUG-0006 |
| `ui/src/components/Chat.tsx` | Sticky-scroll guard (`nearTranscriptBottom`) | BUG-0007 |
| `ui/tests/audit-repairs-regression.test.js` | New file — behavioural + structural regression pins for BUG-0003/0004/0005/0006 | Prevent re-introduction |
| `ui/tests/composer-menu-keyboard-jsdom.test.js` | Added behavioural IME test "an IME composition Enter never submits the draft" | BUG-0004 regression test |
| `package.json` (root) | `test:ui` script now includes `audit-repairs-regression.test.js` | Register the new suite |
| `BUG_REPORT.md` | This document: sections 1–13 prepended; header updated; sections 14–20 (PHASE 13) preserved byte-identical | Brief Phase 11 |
| `src-tauri/src/history.rs` | Batch 1: deletion tombstones — new `deleted` id set; `append_unlocked`/`update_task` refuse tombstoned ids under `transcript_lock`; `delete_task` tombstones before `remove_dir_all`; 5 new tests; test-only determinism repair of the pre-existing flaky continuation test (pinned timestamps, semantics unchanged) | BUG-0008/0014 — resurrection paths (2026-12-21) |
| `src-tauri/src/agent.rs` | Batch 1: `ActiveAgent::active_task_id()` + `deletion_blocked()` refusal helper; 2 new guard unit tests | BUG-0008 refusal policy (2026-12-21) |
| `src-tauri/src/ui.rs` | Batch 1: `ui_task_delete` refuses while its record is the running task | BUG-0008 (2026-12-21) |
| `src-tauri/src/commands_data.rs` | Batch 1: `ui_data_delete_conversations` + `ui_data_wipe_conversations` refusal guards; command made `async`, fixing a pre-existing E0728 non-compiling state found during the fix | BUG-0014 (2026-12-21) |
| `scripts/history-verify/` (outside the repo) | Batch 1: standalone `#[path]` harness executing the repo `history.rs` test module verbatim | Runtime verification in a sandbox without the Tauri/Windows build stack |
| *(not changed, note)* | Some pre-existing files show only mode flips `0644→0755` in git status (BUG_REPORT.md, CheckpointsPane.tsx, conversations.ts, two test files) | Present before this audit started; no content change; left untouched per data-preservation rules |

No user data and no roadmap entries were modified. Historical work-log entries are preserved; the Batch-1 execution (2026-12-21) appended a new newest-first entry to `NEELIMA_WORK_DONE_LOG.md`. Sections 14–20 below are untouched by this audit and by Batch 1.

---

## 13. Final Assessment

**Overall quality assessment — GOOD, with targeted weaknesses.** For a 1.0.0 offline-first Tauri application this codebase shows unusually strong discipline: a hermetic command surface (every FE invoke registered, ACL-granted and webview-guarded), approvals that gate before execution, DPAPI-wrapped secrets that never reach logs or exports, layered SSRF defenses, checksummed portable archives, tolerant persistence with backups and recovery, and a comprehensive bounded-state inventory. The FE↔BE contract was programmatically verified for all 120 distinct invoke names with zero mismatches.

The audit found and fixed 7 real defects (including one that broke the project's own provider regression suite — a deterministic 5-second settle stall — and two user-facing correctness bugs: CJK IME submission and the deletion-resurrection guard family's FE visibility). **Batch 1 update (2026-12-21):** BUG-0008 and BUG-0014 are now implemented with regression tests (section 9), and the previously reported "29 unresolved" count was reconciled to the register's actual 35 entries (28 open after the audit; 26 after Batch 1). The remaining 26 open issues, none critical, are documented in the register with root causes, evidence and precise recommended approaches, prioritized so the Windows build machine can continue with BUG-0009 and the terminal/history items with `cargo test` verification.

**Remaining risks:**
1. **Delete-while-running resurrection** (BUG-0008/0014) — FIXED 2026-12-21 (Batch 1) with refusal policy + tombstones and executed persistence-layer tests; Windows `cargo test` is the remaining closure condition.
2. **Phantom `highlighter` setting** (BUG-0009) — now the highest-priority open item; touches the hardened settings zone.
3. **Long-session growth**: unbounded checkpoint store, O(n²) transcript appends, unmounted PDF pages — degradation, not failure.
4. **Windows-only paths unverified**: DPAPI, PTY, WebView2, NSIS installer — statically analyzed only. Nothing found suggests they are broken, but the audit cannot prove they work.
5. **Claim drift** in a few docstrings/headers (BUG-0023, BUG-0025, BUG-0028) — cheap to fix, worth doing to keep trust in the documentation.

**Major architectural concerns:** none blocking. The two-surface legacy leftovers (rail `Checkpoints.tsx`, orphan `rich.css` now fixed, dead `.side-*` CSS) and three dead command paths (`ui_history_open` FE binding, `ui_cloud_import_from_url`, unreachable `view === "task"` mode) are cleanup items, not risks.

**Recommended next steps (in order):**
1. On the Windows build machine: run the full `cargo test` suite + `cargo check` to verify the applied BUG-0008/0014 Batch-1 fix (guards + tombstones + tests are already in the tree), then apply BUG-0009, BUG-0012, BUG-0018, BUG-0016.
2. Run `npm run test:ui && npm run test:adapters && npm run test:extension && npm run changelog:check && npm run legal:check` — all green here with cargo installed; re-confirm on Windows.
3. Batch the FE polish items (BUG-0013, 0021, 0022, 0030, 0033, 0034) into one reviewed UI pass.
4. Decide the non-Windows bridge story (BUG-0026) before any Linux/macOS packaging.

**Features requiring additional manual testing on Windows:** splash failure path (kill the backend during boot), terminal with spaced shell paths, cloud OAuth against live tenants (OneDrive is explicitly untested against a live tenant per its own changelog), extension ↔ native-host pipe round-trip with the real Chrome host registration, DPAPI key migration across machines, installer upgrade/uninstall with existing user data.

---

## 14. Canonical Roadmap Audit

### 14.1 Audit overview

| Item | Value |
| --- | --- |
| Audit date | 2026-12-21 |
| Application version | 1.0.0 (verified in all four manifests) |
| Branch / commit | `main` @ `1202660` (clean tree at audit start; audit produced no source changes) |
| Scope | Every requirement, milestone, acceptance criterion, dependency, deferred item and rejected approach in the canonical roadmap |
| Methodology | Full roadmap extraction → per-requirement evidence tracing (source inspection, cross-module wiring checks, ACL/permission verification) → automated test execution → work-log cross-reference → classification |
| Tools used | Read/Grep source inspection, `git log/show/diff`, Node v24.23.0 test runner (`npm run test:ui`, `test:adapters`, `test:extension`), `tsc --noEmit`, `npm run changelog:check`, `npm run legal:check`, `npm run installer:legal:check` |
| Environment | Linux sandbox. **`cargo` is not installed** — Rust compilation/tests cannot run here. No Windows, no Tauri runtime, no WebView2, no network access to OAuth tenants, no mobile devices. |
| Could NOT be tested here | Native Windows runtime behaviour; installer install/upgrade/uninstall; live Google/Microsoft/Dropbox OAuth; Rust `cargo check`/`cargo test` (including the 2026-12-19→21 backend changes); mobile builds (no targets exist); historical "native acceptance" runs |

### 14.2 Documents inspected

| Document | Location | Role in this audit |
| --- | --- | --- |
| **Canonical roadmap** | `NEELIMA_ROADMAP.md` (repository root, 587 lines, "Neelima — Canonical Roadmap", created 2026-12-14, updated through 2026-12-20 §11.7) | Authoritative requirement source for every audit reference below |
| **Work-done log** | `NEELIMA_WORK_DONE_LOG.md` (repository root, 1,055 lines, entries 2026-12-14 → 2026-12-21) | Historical delivery evidence, cross-referenced in §17 |
| Phase record index | `docs/phases/README.md` | Pre-2026-12-14 milestone states (3Q-2b, 3R-4E, 3S-4b-5, 3S-5, 3S-6) |
| Phase reports | `docs/phases/phase-0/**`, `docs/phases/phase-3/**` (30 files) | Acceptance records for Phase 0, 3Q, 3R, 3S |
| Study records | `docs/study/STUDY-0-FOUNDATION-ASSESSMENT-2026-12-14.md`, `docs/study/STUDY-CONVERSATION-ARCHITECTURE-2026-12-14.md` | Study-0 state, Study-1 sub-checkpoint proposal |
| Prior audit | `docs/audits/FEATURE-VERIFICATION-2026-12-18.md` | 0.8.5 baseline: 1,510 automated tests green incl. `test:rust` 695 + `cargo check` — reference environment evidence |
| Design-system reconciliation | `docs/audits/appearance-1/DS-0-APPEARANCE-1-RECONCILIATION-2026-12-17.md` | §5 design-system status evidence |
| Release records | `CHANGELOG.md` (v1.0.0 2026-12-19 + "In development — v1.1.0-dev" snapshot) | §5 release status evidence |
| Legal drafts | `docs/legal/PRIVACY.md`, `docs/legal/TERMS.md` (both `1.0-draft.2`), `src-tauri/installer/legal/*.html` | Release-readiness evidence |

**Limitation recorded (per audit instruction 13.1):** two *other* roadmap/work-log documents exist
outside this repository (ChatGPT-Library records `NEELIMA_ROADMAP.md` "Roadmap and Future
Extensions" and a `NEELIMA_ROADMAP_UPDATED_2026-12-20.md` variant, plus a Library work log
starting 2026-10-20). They are **not the repository versions** and use different identifiers
(3P/3Q/3R phases, P0–P7 register). The repository's own roadmap states it is canonical from
2026-12-14 and that the older records are preserved but not replaced
(`docs/history/NEELIMA_PROJECT_LOG_2026-10-20.md`, `docs/history/WORK-LOG-2026-10-19.md`).
This audit follows the audit instruction "locate and inspect the actual repository versions"
and treats the **repository** roadmap/log as canonical. No roadmap requirement was invented
from either document.

### 14.3 Roadmap Compliance Matrix

Statuses use the PHASE 13 classification. "Runtime tested" records what was actually executed
in this audit: **Tests** = automated suites executed here; **No** = not executable in this
sandbox; **Records** = historical acceptance documentation inspected only.

| Roadmap ID | Feature / Requirement | Planned Phase | Implementation Status | Source Evidence | Runtime Tested | Remaining Work |
| --- | --- | --- | --- | --- | --- | --- |
| ROADMAP-2A | Desktop build role: Coding Mode (workspace, agent, terminal, editor) and Study Mode | §2 | IMPLEMENTED | `ui/src/modeState.ts`, `App.tsx` mode mounting, `src-tauri/src/session_mode.rs`, both surfaces present | Tests (mode-state suite) | Native re-verification per §9 |
| ROADMAP-2B | Android/iOS native Study Mode; PC Coding Mode Remote (paired, later) | §2 | NOT IMPLEMENTED | No `src-tauri/gen/android|apple`; no pairing code | No | Separate initiative; never scheduled |
| ROADMAP-2C | Mobile never a desktop Coding app; no agent/terminal/PC-FS/process init on mobile | §2 | NOT IMPLEMENTED | No mobile build exists to enforce; UI-side guards exist (`platform.ts`, `data-platform`, study/mobile components) | No | Blocked by ROADMAP-2B |
| ROADMAP-3-P0 | Phase 0 spike + platform report accepted/closed | §3 | UNVERIFIED | `docs/phases/phase-0/PHASE-0-REPORT.md`, `spike/` tree present | Records | Historical acceptance not re-runnable |
| ROADMAP-3-3Q2B | 3Q-2b accepted and closed | §3 | UNVERIFIED | `docs/phases/README.md:23` | Records | Historical acceptance not re-runnable |
| ROADMAP-3-3Q4D | 3Q-4D accessibility/focus/motion accepted, closed | §3 | UNVERIFIED | `docs/phases/phase-3/PHASE3Q-4D-*` (3 reports); focus-trap/toast/motion tests pass in this audit | Tests (partial) | Historical native acceptance not re-runnable |
| ROADMAP-3-3R123 | 3R-1 startup audit, 3R-2 boot hardening, 3R-3 splash accepted | §3 | UNVERIFIED | `docs/phases/phase-3/PHASE3R-1/2/3*`; splash window built in `lib.rs:251`, shown `lib.rs:87-89`; `ui/splash.html`, `boot.ts`, `BootFailure.tsx`, boot-gate/boot-failure tests pass | Tests (partial) | Native boot/splash behaviour not re-runnable |
| ROADMAP-3-3R4A | 3R-4A mode-selection audit accepted (no implementation) | §3 | IMPLEMENTED | `docs/phases/phase-3/PHASE3R-4A-MODE-SELECTION-AUDIT.md` | Records | None (audit-only deliverable exists) |
| ROADMAP-3-3R4B | 3R-4B mode selection accepted (UI/state, per-mode persistence) | §3 | IMPLEMENTED | `ModeSelection.tsx`, `modeState.ts`, `ui_mode_set_last` (`ui.rs:1253`), tolerant `settings.rs:30` deserializer; mode-state tests pass | Tests | Native re-verification per §9 |
| ROADMAP-3-3R4E | 3R-4E native acceptance — execution-check panel native re-run | §3 | PARTIALLY IMPLEMENTED | `docs/phases/README.md:24`, `PHASE3R-4E-EXECUTION-CHECK-INVESTIGATION.md`; fix + tests in source | Records | One native run with a responding provider (roadmap-declared open item) |
| ROADMAP-3-3S4AB | 3S-4a AI skill authoring + 3S-4b-5 web authoring accepted/closed (2026-11-22) | §3 | IMPLEMENTED | `skill_author.rs`, `SkillAuthorDialog.tsx`, `webprov.rs`, `adapter_runtime.js`, consent gating; skills/authoring tests pass | Tests (partial) | Historical native acceptance not re-runnable |
| ROADMAP-3-3S5 | 3S-5 skills patches 1/1A/1B + 5J detach; local detach dry runs, export/import outstanding | §3 | PARTIALLY IMPLEMENTED | `skills.rs`, `SkillsPanel.tsx`, `docs/phases/README.md:26`, `PHASE3S-5J-DETACH-IMPLEMENTATION.md` | Tests (partial) | Local detach dry runs, export/import, 3S-5 completion |
| ROADMAP-3-3S6 | 3S-6 not started; not authorized | §3 | NOT IMPLEMENTED | `docs/phases/README.md:27` | — | Owner authorization required (correct state per governance) |
| ROADMAP-3-STUDY | Study Mode initiative in progress, unaccepted | §3 | PARTIALLY IMPLEMENTED | §6 checkpoints; `ui/src/study/**` (33 files), `ui_study_ask`, mobile components | Tests (partial) | Study-0..9 acceptance chain (see below) |
| ROADMAP-4-GOV | Phases 4/5/6 recorded as unreconciled; not silently replaced | §4 | IMPLEMENTED | `NEELIMA_ROADMAP.md` §4.2; no unauthorised Phase 4/5/6 work found in tree | Records | Owner scope confirmation (§10.1) |
| ROADMAP-4-DEC | Sequencing decision: history preserved, Study starts ahead of position | §4 | IMPLEMENTED | Roadmap §4.2; Study work exists without renumbering old phases | Records | None |
| ROADMAP-5-1 | Finish Study-0 assessment before new Study scope | §5 | PARTIALLY IMPLEMENTED | `docs/study/STUDY-0-*` complete; cuts C1–C3 verified in source/tests | Tests (partial) | Owner acceptance of Study-0 |
| ROADMAP-5-2 | Study-1 → Study-9 checkpoint-by-checkpoint with explicit acceptance | §5 | PARTIALLY IMPLEMENTED | No Study checkpoint formally accepted yet; first cuts exist (see Study rows) | — | Acceptance chain |
| ROADMAP-5-3 | 3R-4E native re-run + 3S-5 remaining items stay open, owned separately | §5 | NOT IMPLEMENTED | Still open, matching the roadmap's own declaration | — | Both items (correctly still open) |
| ROADMAP-5-4 | No Phase 4/5/6 work scheduled until scope confirmed | §5 | IMPLEMENTED | No such work found in tree | Records | None |
| ROADMAP-5-5 | Conversation-first correction; Study-1 sub-checkpoints before Study-2; proposal awaiting review | §5 | PARTIALLY IMPLEMENTED | `docs/study/STUDY-CONVERSATION-ARCHITECTURE-2026-12-14.md:19` "awaiting owner review" | Records | Owner review of 1B proposal |
| ROADMAP-5-S1A | Study-1A architecture audit (read-only) | §5 (S1 table) | IMPLEMENTED | Proposal doc §audit findings (source-verified claims) | Records | None |
| ROADMAP-5-S1B | Study-1B information architecture + design approval | §5 (S1 table) | DOCUMENTATION ONLY | Proposal awaiting review; no approval recorded | Records | Owner review/approval |
| ROADMAP-5-S1C | Study-1C mode-gated Rust Study request path | §5 (S1 table) | PARTIALLY IMPLEMENTED | `ui_study_ask` (`ui.rs:3230`) — API + local models, Study mode only; single reply, no token streaming | Tests (partial) | Streaming, stop |
| ROADMAP-5-S1D | Study-1D conversation model + store + localStorage migration | §5 (S1 table) | PARTIALLY IMPLEMENTED | Conversations/messages/notes in `studyData.ts:65,112`; **Rust `StudyStore` + migration still open** (no Rust study persistence found) | Tests (study-data suite) | Rust store, app-data migration |
| ROADMAP-5-S1E | Study-1E conversation surface (sidebar, transcript, composer) | §5 (S1 table) | PARTIALLY IMPLEMENTED | `StudySidebar.tsx`, `StudyAside.tsx`, reader tabs; highlights exist (`StudyMode.tsx:580`) but do not persist across restart | Tests (partial) | Streaming; highlight persistence |
| ROADMAP-5-S1F | Study-1F settings parity (one modal, mode-aware tabs) | §5 (S1 table) | PARTIALLY IMPLEMENTED | Settings modal `mode` prop hides Context/Skills/Developer in Study; Study settings tab still open | Tests (settings suite) | Study settings tab |
| ROADMAP-5-DS | Design-system status: reconciliation done; no "Adaptive Design System 2.0"; Appearance-2 not approved | §5 | IMPLEMENTED | `docs/audits/appearance-1/DS-0-APPEARANCE-1-RECONCILIATION-2026-12-17.md`; three theme styles implemented (`themeStyle.ts`, Liquid Glass/Material UI/Material You + Soft Aero) | Records | Appearance-2 decision (§10.8) |
| ROADMAP-5-INST | Windows installer Stage 5A (branding, dark Verde MUI2, template, legal links, shortcut options, uninstall wording) | §5 | PARTIALLY IMPLEMENTED | `src-tauri/installer/installer.nsi` + bmp/ico assets + `tauri.conf.json:35-37` + generated legal HTMLs; recorded NSIS build exit 0 | Records | Native install/upgrade/uninstall verification; legal review; signing; Stage 5B proposal |
| ROADMAP-5-REL | Release 1.0.0 labelling + listed feature set | §5 | IMPLEMENTED | All four manifests = 1.0.0; `CHANGELOG.md` v1.0.0 entry; About shows "Beta (stable)" (`SettingsModal.tsx:1443`); screenshot engine (`screenshot.rs:137`, `ui/src/screenshot/**`), highlighter, per-mode `ModelRef` (`settings.rs:415`), catalogue commands (`ui.rs:2337-2404`), Developer Features tab, rail-collapse removal | Tests (partial) | Native manual run; installer rebuild for 1.0.0 |
| ROADMAP-STUDY-0 | Foundation assessment; cuts C1–C3; owner acceptance | §6 | PARTIALLY IMPLEMENTED | Assessment doc; C1/C2/C3 verified in `modeState.ts`, `studyStore.ts`, `studyData.ts` limits; owner acceptance outstanding | Tests (mode-state, study-data) | Owner acceptance |
| ROADMAP-STUDY-1 | Architecture & isolation (independent state, Rust authorization, versioned schema + migration, offline) | §6 | PARTIALLY IMPLEMENTED | Mode gating in Rust (`session_mode.rs` + `ui_study_ask` guard); Study data separate (`neelima.study.v1`); offline ops; **versioned Rust schema + migration missing** (S1D) | Tests (partial) | Rust store/migration; native acceptance |
| ROADMAP-STUDY-2 | Subject & material management (subjects CRUD, library, format allow-list, Rust-validated imports, PDF bytes in app data) | §6 | PARTIALLY IMPLEMENTED | Subject create/delete; `StudyLibrary.tsx`; import PDF/DOCX/TXT/MD (`studyImport.ts`, `officeParsers.ts`, pdfjs); PDF bytes in renderer IndexedDB (`studyFiles.ts:20`) — not Rust app data; rename absent; **import validation is frontend-only** | Tests (study-data) | Rename; Rust-side validation; app-data storage |
| ROADMAP-STUDY-3 | Document reader & intelligence (pdfjs renderer, persistent extracted text, index, highlights keyed by doc+page surviving restart, search with citations) | §6 | PARTIALLY IMPLEMENTED | `PdfReader.tsx`, `StudyDocumentView.tsx`, extracted text; highlighter marks (`StudyMode.tsx:580`) but **no persistence across restart**; no retrieval/citation index; OCR absent | Tests (partial) | Highlight persistence; index/search/citations; OCR |
| ROADMAP-STUDY-4 | AI tutoring (grounded answers, page/section citations, refusal state, consent-gated cloud, explicit send) | §6 | PARTIALLY IMPLEMENTED | `ui_study_ask` single-reply path with document+question, explicit send, local-model support; **no citations, no "not in your material" refusal state** | Tests (partial) | Citations; refusal; consent-gated cloud path |
| ROADMAP-STUDY-5 | Learning modes: Exam / Study / Hybrid with Rust-enforced mode field and labels | §6 | NOT IMPLEMENTED | No mode field in the Study request contract (`study_request.rs`, `ui_study_ask`) | No | Full checkpoint |
| ROADMAP-STUDY-6 | Notes & assessment (question banks, source mapping, quizzes, evaluation) | §6 | PARTIALLY IMPLEMENTED | Cards + practice loop + boxes exist (`PracticeLoop.tsx`, `studyData.ts`); notes tab exists; **question banks, quizzes, answer evaluation absent** | Tests (study-data) | Question banks; quizzes; evaluation |
| ROADMAP-STUDY-7 | Technical learning (equations/LaTeX, circuit/block diagrams, offline rendering) | §6 | PARTIALLY IMPLEMENTED | LaTeX subset renders through the shared rich engine in Study surfaces (`StudyAside.tsx` → `RichMessage`); **diagrams and OCR absent**; roadmap §5 line "rich renderer … not implemented" is stale relative to §11.2 | Tests (rich-engine suite) | Diagrams; OCR decision (§10.5) |
| ROADMAP-STUDY-8 | Revision & analytics (schedules, revision planning, progress; extend existing stats) | §6 | PARTIALLY IMPLEMENTED | Session records, all-time/7-day totals, per-subject totals, due counts (`studyData.ts` stats); **schedules/revision planning absent** | Tests (study-data) | Schedules/revision planning |
| ROADMAP-STUDY-9 | Cross-platform acceptance (Windows + Android + iOS manual runs) | §6 | NOT IMPLEMENTED | No mobile targets in tree; mobile Study UI components exist as preparation (`ui/src/study/mobile/**`) | No | Mobile targets; device runs |
| ROADMAP-7-agent | Local agent execution: Coding yes, Study no, mobile no | §7 | IMPLEMENTED | `agent.rs` coding-only tool loop; `ui_study_ask` has no tool/skill/approval path; mobile N/A | Tests (agent suites historical) | Native re-verification |
| ROADMAP-7-term | Desktop terminal: Coding yes, Study no | §7 | IMPLEMENTED | `terminal.rs` + 4 `ui_terminal_*` commands; Study surface mounts no terminal | Tests (terminal suites) | Native re-verification |
| ROADMAP-7-fs | Filesystem: Coding confined workspace; Study library only | §7 | IMPLEMENTED | `workspace.rs` confinement; Study reads only imported library bytes | Tests (historical) | Native re-verification |
| ROADMAP-7-proc | Desktop process / Resource Monitor: Coding yes, Study/mobile no | §7 | IMPLEMENTED | Resource Monitor = task-manager view, desktop-platform-gated (`GlobalContextMenu.tsx:48`, `TaskManagerPane.tsx`) | Tests (task-manager suite) | Native re-verification |
| ROADMAP-7-library | Study library/reader/highlights: desktop yes, mobile yes | §7 | PARTIALLY IMPLEMENTED | Desktop reader + highlighter present; mobile reader components exist but no mobile build; highlights non-persistent | Tests (partial) | Persistence; mobile build |
| ROADMAP-7-model | Local model / consented cloud reasoning per mode | §7 | PARTIALLY IMPLEMENTED | Coding: providers + API + local runtimes; Study: `ui_study_ask` uses shared provider build; consent-gated cloud path for Study absent | Tests (partial) | Study-4 consent flow |
| ROADMAP-7-remote | PC Coding Mode Remote (paired only, later) | §7 | NOT IMPLEMENTED | No pairing/remote code | No | Unscheduled (§10.7) |
| ROADMAP-8-1 | Runtime mode is authority; Study commands refused unless mode=study and caller=ui WebView | §8 | IMPLEMENTED | `session_mode.rs` runtime authority (starts `None` each launch); `ui_study_ask` mode guard; strict wire parser (`session_mode.rs:22`) | Tests (historical Rust; UI mode tests) | Rust tests re-run needed (cargo absent) |
| ROADMAP-8-2 | Study never calls coding task path, tools, skills, approvals, workspace resolver | §8 | IMPLEMENTED | `ui_study_ask` standalone path (provider assembly only); no tool/skill/approval references | Records + source trace | Rust tests re-run needed |
| ROADMAP-8-3 | Imported documents untrusted: validate in Rust, confine paths, bound size | §8 | PARTIALLY IMPLEMENTED | Frontend extraction with size limits (`studyData.ts` 24k cap, `attachments.ts` truncation flag); **Rust-side validation absent** (imports never reach Rust) | Tests (limits) | Rust validation (S1D dependency) |
| ROADMAP-8-4 | Nothing sent to provider without explicit user action showing exact content | §8 | IMPLEMENTED | Study composer sends only on explicit Send (question + selected document); screenshots attach only on Send | Tests (partial) | Native re-verification |
| ROADMAP-8-5 | Every tutoring answer carries its source; unsupported answers labelled | §8 | NOT IMPLEMENTED | No citation structure in `ui_study_ask` reply path | No | Study-4 scope |
| ROADMAP-8-6 | Study data never writes Coding settings/workspaces/task history/editor context | §8 | IMPLEMENTED | Study record is a separate `localStorage` key (`neelima.study.v1`); no cross-writes found | Tests (study-data boundary) | Rust store will need same guarantee |
| ROADMAP-8-7 | Local data versioned schema + documented retention/delete path | §8 | PARTIALLY IMPLEMENTED | Study record validated on read; delete cascades for subjects; **no versioned Rust schema, no documented retention policy** | Tests (validation) | S1D |
| ROADMAP-9-GOV | §9 acceptance discipline (no milestone accepted on build/test alone) | §9 | IMPLEMENTED | Roadmap/work-log language and `docs/phases/README.md` follow the rule; no unfinished milestone marked complete in the canonical roadmap | Records | None |
| ROADMAP-10-GOV | §10 outstanding decisions tracked (9 items) | §10 | IMPLEMENTED (as tracking) | All 9 decisions remain open in the roadmap; none silently decided | Records | Owner decisions |
| ROADMAP-11-1a | Portable archive format `neelima-conversation-archive` v1 (`.nelarchive`): manifest + SHA-256 + conversations + optional study.json | §11.1 | IMPLEMENTED | `src-tauri/src/datacontrols.rs` (`build_archive_members`, `write_archive_members`); pure-logic suite 26/26 recorded | Tests (recorded; not re-runnable — cargo absent) | Owner roundtrip run |
| ROADMAP-11-1b | Reader validation: manifest integrity, version gate, decompression caps, zip-slip-proof member reads, 32-hex id rules | §11.1 | IMPLEMENTED | `datacontrols.rs` validator; tests recorded (tamper/version/foreign-ZIP/traversal) | Tests (recorded) | Owner verification |
| ROADMAP-11-1c | Import always re-keyed (fresh task/conversation/entry ids; running→done; `ImportInfo` provenance) | §11.1 | IMPLEMENTED | `history.rs:112,117` (`TaskMeta.import`, `ImportInfo`); serde-default compatible with legacy meta.json | Tests (recorded + UI suite) | Owner verification |
| ROADMAP-11-1d | Import preview + selective commit; duplicate-safe | §11.1 | IMPLEMENTED | `ui_data_import_preview` / `ui_data_import_commit` (`lib.rs` registrations verified) | Tests (recorded + UI) | Owner verification |
| ROADMAP-11-1e | Imported conversations render natively (same transcript pipeline, history preserved, provider label kept) | §11.1 | IMPLEMENTED | `Chat.tsx` renders via `RichMessage` with zero special-casing (import path shares the pipeline) | Tests (chat-jsdom) | Owner verification |
| ROADMAP-11-1f | Settings surface: Data Controls pane (Overview/Import/Export/Delete/Cloud accounts/Local archives) | §11.1 | IMPLEMENTED | `DataControlsPane.tsx`; now "Data controls" sub-tab of Safety & Data (§11.7); settings-jsdom tests pass | Tests | Native verification |
| ROADMAP-11-1g | Exports never contain settings/keys/tokens/sessions | §11.1 | IMPLEMENTED | Writer reads only task metadata + transcripts + Study payload | Tests (recorded) | Owner verification |
| ROADMAP-11-2a | Single rendering pipeline across Main Chat, Study desktop+mobile, reader, streaming, imported | §11.2 | IMPLEMENTED | `ui/src/rich/RichMessage.tsx` wired in `Chat.tsx`, `StudyAside.tsx`, `StudyMobileChat.tsx`, `StudyDocumentView.tsx`, `StreamPreview`; `ChatMarkdown` only in Legal pane (documented exception) | Tests (rich-engine, chat-jsdom) | Native rendering check |
| ROADMAP-11-2b | Capabilities: markdown subset, code blocks + copy + highlighting (no new deps), LaTeX subset, sanitized SVG, sandboxed HTML artifacts, images + lightbox, link cards (on-demand fetch), tables, attachments | §11.2 | IMPLEMENTED | `ui/src/rich/{types.ts,highlight.ts,sanitize.ts,rich.css}`; `ui_link_preview` (`commands_data.rs:992`); rich-engine suite passes (highlighter, sanitization, sandbox, lightbox, degradation) | Tests | Native rendering check |
| ROADMAP-11-2c | Streaming through the engine: stable block ids, streaming caret, 6,000-char tail cap, no fake typing animation | §11.2 | IMPLEMENTED | `StreamPreview` via `RichMessage`; chat-jsdom covers the 6,000-char tail | Tests | Native streaming check |
| ROADMAP-11-2d | Tool calls/approvals/verdicts/diffs remain structural cards, not renderer content | §11.2 | IMPLEMENTED | Structural cards untouched by the engine | Tests | None |
| ROADMAP-11-3a | Google Drive: OAuth PKCE loopback, drive.file scope, upload/list/download/share/revoke/delete, refresh | §11.3 | IMPLEMENTED (code) | `cloud.rs` Drive adapter; PKCE/authorize/confirm-form tests recorded | Tests (recorded) | **Live OAuth against real tenant not exercised** |
| ROADMAP-11-3b | Dropbox: OAuth PKCE, `/Neelima Exports`, list/download/share/revoke/delete | §11.3 | IMPLEMENTED (code) | `cloud.rs` Dropbox adapter; link-conversion tests recorded | Tests (recorded) | Live tenant not exercised |
| ROADMAP-11-3c | OneDrive: device-code flow, Graph upload sessions, list/download/share/revoke/delete | §11.3 | PARTIALLY IMPLEMENTED | Implemented in `cloud.rs`; roadmap itself marks it partial — never exercised against a live tenant | Tests (recorded) | Live tenant exercise |
| ROADMAP-11-3d | TeraBox: link detection only; no invented endpoints | §11.3 | BLOCKED | `cloud.rs:26-29` detection + refusal; honest UI card in Data Controls | Tests (recorded) | Blocked by provider (no verified public API) |
| ROADMAP-11-3e | Token storage DPAPI-encrypted; never returned to webview/exports/logs; non-Windows refuses plaintext | §11.3 | IMPLEMENTED | `cloud-tokens.json` DPAPI via `api_providers::protect/unprotect`; token-file tests recorded | Tests (recorded) | Owner verification on Windows |
| ROADMAP-11-3f | Network security: HTTPS-only, DNS pinning, no proxy, manual redirects, response caps, content-type checks | §11.3 | IMPLEMENTED | `cloud.rs` request core | Tests (recorded) | Owner verification |
| ROADMAP-11-3g | Share-link import (Drive/Dropbox/OneDrive public + private-via-account); `ui_cloud_import_from_url` | §11.3 | IMPLEMENTED | `cloud.rs` link conversion; commands registered + granted | Tests (recorded) | Owner verification |
| ROADMAP-11-4a | Local archive management: list (integrity+counts), reveal, delete, re-import | §11.4 | IMPLEMENTED | `ui_data_archives_list/delete/reveal` registered | Tests (recorded + UI) | Owner verification |
| ROADMAP-11-4b | Cloud export management: list/upload/download/delete with explicit provider confirmation | §11.4 | IMPLEMENTED | `ui_cloud_list_exports/upload_export/download_export/delete_export` | Tests (recorded) | Owner verification |
| ROADMAP-11-4c | Deletion controls: conversation-scoped delete, typed "DELETE ALL" wipe, partial-failure reporting | §11.4 | IMPLEMENTED | `ui_data_delete_conversations`, `ui_data_wipe_conversations`; DataControlsPane ConfirmDialog/typed wipe | Tests (recorded + UI) | Owner verification |
| ROADMAP-11-4d | Data ownership: export is a copy; no automatic sync | §11.4 | IMPLEMENTED (by design) | No sync code exists (deliberate) | — | None (roadmap-declared) |
| ROADMAP-11-5a | Windows deep-link protocol registration (import wizard) | §11.5 | DOCUMENTATION ONLY | Designed; NSIS template contains only the inert Tauri `{{protocol}}` hook; no protocol configured in `tauri.conf.json` | No | Installer change + native acceptance |
| ROADMAP-11-5b | Automatic cloud synchronization | §11.5 | DEFERRED | Roadmap: intentionally not built; separate opt-in initiative with conflict rules | — | Future initiative decision |
| ROADMAP-11-5c | In-app OAuth client provisioning | §11.5 | DEFERRED | Roadmap: architecture explicitly avoids a Neelima-operated backend; users supply their own client IDs | — | None (rejected approach documented) |
| ROADMAP-11-6 | Verification state (Rust 26/26, UI 691/691, ACL 126/125/1) | §11.6 | PARTIALLY IMPLEMENTED (as a claim set) | UI suite re-run in this audit: now 714 tests / 712 pass / 2 fail (see §17/§18); Rust suites not re-runnable here (cargo absent); ACL mirror count observed 24 `commands_data::*` registrations + grants in `permissions/app.toml` | Tests (partial) | Owner re-run on Rust-capable machine |
| ROADMAP-11-7a | Settings rail 12 → 9 tabs; Local models → Providers sub-tab; Keyboard shortcuts → About sub-tab | §11.7 | IMPLEMENTED | `SettingsModal.tsx` rail ids: appearance, sounds, providers, context, skills, safety, developer, legal, about; `Merge-1` test passes | Tests | Native verification |
| ROADMAP-11-7b | Data Controls inside Safety pane as a sub-tab ("Safety & Data"), deep links accept `subTab` | §11.7 | IMPLEMENTED | `safetySubTab` strip in `SettingsModal.tsx`; deep-link handler; settings-jsdom Merge-1 passes | Tests | Native verification |
| ROADMAP-11-7c | Data Controls UI rebuild (pill nav, per-job cards, cloud status cards, overview stats on mount) | §11.7 | IMPLEMENTED | `DataControlsPane.tsx` + `dc-*` styles | Tests | Native verification |
| ROADMAP-11-7d | TeraBox visible "Link import only" card (honest provider limitation) | §11.7 | IMPLEMENTED | Dashed card in Cloud accounts section | Tests (Merge-1 reachability) | Native verification |
| ROADMAP-WL-1221-A | One conversation stays one: in-place continuation, grouped sidebar/Tasks/Search, merged history read (`ui_history_open_conversation`) | Work log 2026-12-21 (not yet roadmap-tracked) | IMPLEMENTED (code+tests) | `history.rs:406` `read_conversation`, `conversations.ts:43` `groupConversations`, `ui.rs:3516-3519` reuse of `conversation_id`; `conversation-lifecycle-jsdom` 5/5 passes | Tests | `cargo check/test` + native acceptance outstanding |
| ROADMAP-WL-1221-B | Dedicated Checkpoints section: own rail entry, full-page pane, uncapped history, metadata, previewed+confirmed restore, transcript-linked discussions | Work log 2026-12-21 | IMPLEMENTED (code+tests) | `Sidebar.tsx:416-420`, `CheckpointsPane.tsx`, `view:"checkpoints"` in `store.ts`, `checkpoints.rs` bare git store; `checkpoints-pane-jsdom` 5/5 passes | Tests | `cargo check/test` + native acceptance outstanding |
| ROADMAP-WL-1221-C | Immediate Home→Chats navigation: optimistic echo, welcome yields while send in flight, double-Enter guard, baseline snapshot only on first creation | Work log 2026-12-21 | IMPLEMENTED (code+tests) | `Composer.tsx:100,483-484,568,625`, `App.tsx:509,627-654`, `agent.rs:526` comment + baseline-on-first-creation; `ui_task_start` synchronous record creation | Tests | `cargo check/test` + native acceptance outstanding |

**Matrix totals:** 89 requirement rows across §2–§11 and the 2026-12-21 work-log initiative.

---

## 15. Roadmap Compliance Summary

| Status | Count | Notes |
| --- | --- | --- |
| **Total roadmap requirements mapped** | **89** | §14.3 matrix; every requirement/acceptance criterion of the canonical roadmap, separately rowed |
| Fully implemented | 47 | Includes 3 rows marked IMPLEMENTED (code+tests) for the 2026-12-21 initiative whose Rust half still needs `cargo` + native acceptance |
| Partially implemented | 25 | Every named sub-requirement gap is listed in its matrix row and in §18 |
| Not implemented | 8 | ROADMAP-2B, 2C, 3-3S6, 5-3, STUDY-5, STUDY-9, 7-remote, 8-5 |
| Implemented but broken | 0 | No requirement is both implemented and failing its function. The one confirmed **defect** (stale generated changelog data, GAP-0013) is a release-record consistency bug inside an otherwise working feature, not a broken roadmap requirement |
| Documentation only | 2 | ROADMAP-5-S1B (proposal awaiting review), ROADMAP-11-5a (deep-link design) |
| UI only | 0 | ROADMAP-2C's UI-level guards exist but no mobile build exists, so it is classified NOT IMPLEMENTED, not UI ONLY |
| Backend only | 0 | — |
| Unverified | 4 | ROADMAP-3-P0, 3-3Q2B, 3-3Q4D, 3-3R123 — historical acceptances whose native runs cannot be re-executed here |
| Blocked | 1 | ROADMAP-11-3d (TeraBox — provider limitation; honest UI fallback shipped) |
| Deferred | 2 | ROADMAP-11-5b (auto cloud sync — deliberately not built), 11-5c (in-app OAuth provisioning — rejected architecture) |
| Superseded | 0 | The roadmap's internal supersessions (e.g. Study-1 reordering) are already reflected in the canonical document |

---

## 16. Milestone Completion Matrix

Verified completion status of every milestone recorded by the canonical roadmap (§3) plus
milestones delivered after §3 was written. "Verified" means this audit checked the claim
against source/tests/records in this environment; a milestone can only be COMPLETE when all
its mandatory acceptance criteria are satisfied (roadmap §9).

| Milestone | Roadmap claim | Audit-verified completion status | Basis |
| --- | --- | --- | --- |
| Phase 0 — spike and platform report | Accepted, closed | COMPLETE (per records) / UNVERIFIED at runtime | `docs/phases/phase-0/`, `spike/` tree |
| 3Q-2b | Accepted, closed | COMPLETE (per records) / UNVERIFIED at runtime | `docs/phases/README.md:23` |
| 3Q-4D — accessibility, focus, motion, terminal focus | Accepted, closed | COMPLETE (per records) / UNVERIFIED at runtime; related CSS/behaviour tests pass today | `PHASE3Q-4D-*`; toast/focus/motion suites green in this audit |
| 3R-1 startup audit | Accepted | COMPLETE (audit deliverable) | `PHASE3R-1-STARTUP-AUDIT.md` |
| 3R-2 boot lifecycle hardening | Accepted | COMPLETE (per records) / UNVERIFIED at runtime | `PHASE3R-2-BOOT-LIFECYCLE-HARDENING.md`; boot-gate/boot-failure suites green |
| 3R-3 splash screen | Accepted | COMPLETE (per records) / UNVERIFIED at runtime | `PHASE3R-3-SPLASH-SCREEN.md`; splash built in `lib.rs:251`, `ui/splash.html` |
| 3R-4A mode-selection audit | Accepted as audit | COMPLETE (audit deliverable) | `PHASE3R-4A-MODE-SELECTION-AUDIT.md` |
| 3R-4B mode selection | Accepted | COMPLETE (per records); code + tests verified in this audit | `PHASE3R-4B-*`; `ModeSelection.tsx`, `session_mode.rs`, mode-state suite green |
| 3R-4E native acceptance | Partial | **INCOMPLETE — exactly one native re-run outstanding** (owner-declared) | `docs/phases/README.md:24`, `PHASE3R-4E-*` |
| 3S-1 manifest & shared manager | Accepted (historical) | COMPLETE (per records) | `PHASE3S-1-MANIFEST-AND-SHARED-MANAGER.md`; `skills.rs` present |
| 3S-2 local skill library | Accepted (historical) | COMPLETE (per records) | `PHASE3S-2-LOCAL-SKILL-LIBRARY.md` |
| 3S-3 composer skills | Accepted (historical) | COMPLETE (per records) | `PHASE3S-3-COMPOSER-SKILLS.md`; `composerSkills.ts` present |
| 3S-4a AI skill authoring | Accepted, closed | COMPLETE (per records); code + tests verified | `skill_author.rs`, `SkillAuthorDialog.tsx`, authoring suites green |
| 3S-4b-1…5 web authoring | Accepted and closed (2026-11-22) | COMPLETE (per records) / UNVERIFIED at runtime | `PHASE3S-4B5-CLOSURE.md`; `webprov.rs`, `adapter_runtime.js` |
| 3S-5 skills (remaining) | In progress | **INCOMPLETE** — patches 1/1A/1B + 5J detach done; local detach dry runs, export/import missing | `docs/phases/README.md:26`, `PHASE3S-5J-*` |
| 3S-6 | Not started; not authorized | NOT STARTED (correct state) | `docs/phases/README.md:27` |
| Study-0 foundation assessment | Assessment done; not accepted | **INCOMPLETE — owner acceptance outstanding**; cuts C1–C3 verified in source | `docs/study/STUDY-0-*`; `modeState.ts`, `studyStore.ts` |
| Study-1 sub-checkpoints 1A–1F | First cuts | **INCOMPLETE** — 1A done; 1B proposal only; 1C–1F partial (streaming, Rust store, Study tab missing) | §14.3 rows ROADMAP-5-S1A…S1F |
| Study-2 … Study-9 | Proposed checkpoints | **NOT COMPLETE** — partial scopes as per §14.3 | §14.3 rows ROADMAP-STUDY-0…9 |
| §11.1 portable conversation archive | Implemented | COMPLETE at code/test level; owner roundtrip run outstanding | `datacontrols.rs`; recorded 26/26 pure-logic suite; commands verified |
| §11.2 Unified Chat Rendering Engine | Implemented | COMPLETE at code/test level | `ui/src/rich/**` wired into 5 surfaces; rich-engine + chat suites green in this audit |
| §11.3 cloud providers | Drive/Dropbox implemented; OneDrive partial; TeraBox blocked | Matches roadmap: Drive/Dropbox code-complete (live OAuth unverified), OneDrive partial, TeraBox blocked | `cloud.rs`, `commands_data.rs` |
| §11.4 cloud export management + deletion | Implemented | COMPLETE at code/test level; owner run outstanding | 11 cloud commands registered + granted |
| §11.5 designed-but-not-implemented items | Deep-link, auto-sync, OAuth provisioning | Matches roadmap (deep-link = documentation only; sync/provisioning deferred) | No protocol registration; no sync code |
| §11.7 settings merge + Data Controls rebuild | Implemented | COMPLETE; verified directly by this audit (rail = 9 tabs; sub-tabs; Merge-1 green) | `SettingsModal.tsx`, `DataControlsPane.tsx`, settings-jsdom suite |
| Windows installer Stage 5A | Implemented, not accepted | **INCOMPLETE** — assets/template/legal verified; native install/upgrade/uninstall + legal review + signing outstanding | `installer.nsi`, `tauri.conf.json:35-37`, legal HTMLs |
| Release 1.0.0 | Recorded 2026-12-19 | COMPLETE as a release record (label + features verified); **not** a milestone acceptance | Manifests, `CHANGELOG.md`, About label |
| Conversation lifecycle / Checkpoints section / immediate navigation (2026-12-21) | Work-log implementation, not yet roadmap-tracked | COMPLETE at code/test level (10/10 new tests green); `cargo` + native acceptance outstanding; **not yet reflected in the roadmap** | §14.3 rows ROADMAP-WL-1221-A/B/C |

---

## 17. Work-Log Accuracy Audit

Every entry of the repository work-done log was cross-referenced against the actual tree.
The log's own discipline ("an entry names what was changed, what was checked and what was
not checked") makes most entries verifiable; results below distinguish **verified**,
**consistent-with-records (not re-runnable)** and **discrepancy**.

| Work-log entry | Cross-reference result |
| --- | --- |
| 2026-12-14 — roadmap reconciliation | Verified. Findings (no prior roadmap/log files; ModeSessionState.study dead; studyStore singleton; localStorage-only Study data; no mobile targets; no "Adaptive Design System 2.0" record) all confirmed against the current tree. Documents created as claimed. |
| 2026-12-14 — Study C1–C3 + sound CSS | Verified. C1: `ModeSessionState.study` gone (mode-state suite asserts the opposite contract and passes). C2: `studyStore.ts` reduced to read/write. C3: 24,000-char limit present in `studyData.ts`. Native-run evidence (screenshots, CDP measurements) is recorded but not re-runnable here. |
| 2026-12-14 — v0.6.23 practice entry fix | Consistent with records. Practice-loop entry-point logic present in `StudyMode.tsx`/`PracticeLoop.tsx`; recorded build artifacts (SHA-256 listed) not re-verifiable here. |
| 2026-12-14 — Study direction correction | Verified. Proposal document exists with "awaiting owner review" status; roadmap §5 table matches. |
| 2026-12-15 — Study workspace + first answer path | Verified in source: `StudyMode.tsx` orchestrator, `StudySidebar/StudyAside/StudyLibrary/PdfReader`, `studyFiles.ts` (IndexedDB), `ui_study_ask` mode-gated; Study hides Context/Skills/Developer in Settings. Recorded runtime screenshots exist under `docs/screenshots/`. Live answer never produced (honestly recorded). |
| 2026-12-17 — DS-0 reconciliation, installer Stage 5A, drag fix | Verified in tree: reconciliation report, `installer.nsi` Stage-5A content, bmp/ico assets, generated legal HTMLs, `tauri.conf.json` NSIS template wiring, `mode-header-css` test green. Recorded NSIS release build (SHA-256, 5,390,383 bytes) not re-verifiable here; its "Unverified" list (install/upgrade/uninstall etc.) is accurately disclosed. |
| 2026-12-19 — v1.0.0 | Verified: version 1.0.0 in all four manifests; `CHANGELOG.md` v1.0.0 entry; About "Beta (stable)"; screenshot engine (`screenshot.rs:137`, `ui/src/screenshot/**`), highlighter (`StudyMode.tsx:580`), per-mode `ModelRef` (`settings.rs:415`), catalogue commands (`ui.rs:2337/2353/2404`), reader fixes, Developer Features tab, rail-collapse removal. "Not checked" list matches reality (no native run recorded). |
| 2026-12-20 — Data Controls / cloud / rich engine | **Verified with one count discrepancy.** All 24 `commands_data::*` registrations found in `lib.rs` and granted in `permissions/app.toml`; `TaskMeta.import`/`ImportInfo` present (`history.rs:112,117`); `datacontrols.rs`/`cloud.rs` present with the described structure. **Discrepancy (minor):** the entry says "25 commands"; 24 registrations are observed in `lib.rs`. The recorded 26/26 Rust pure-logic suite is not re-runnable here (cargo absent). |
| 2026-12-20 (later) — changelog + Release History view | Verified as implemented (`ReleaseHistory.tsx`, `releases.generated.ts`, generator script, 8+4 tests). **Now superseded by a defect:** the 2026-12-21 CHANGELOG edit was not followed by `changelog:generate`, so the generated data is stale today (see GAP-0013). At the time of the entry, `changelog:check` was fresh — the claim was true when written. |
| 2026-12-20 — settings merge | Verified directly (this audit session lineage): rail 12 → 9 tabs; Local models as Providers sub-tab; shortcuts as About sub-tab; deep links with `subTab`; Merge-1 test green in this audit's run. |
| 2026-12-20 (later) — Data controls → Safety sub-tab | Verified directly: `safetySubTab` strip; Merge-1 asserts the sub-tab; settings suites green in this audit. |
| 2026-12-21 — conversation lifecycle, Checkpoints section, navigation | **Verified in source and by tests, with an accurately-disclosed Rust gap.** All claimed frontend/Rust changes found (`history.rs:106,406,443,879`; `ui.rs:3516-3519` continuation reuse; `ui.rs:3930,3944` new commands registered+granted; `Composer.tsx` sendLock/echo; `App.tsx:509` welcome gate + reconciler; `Sidebar.tsx:416-420`; `CheckpointsPane.tsx`; `conversations.ts`). Both new suites pass 10/10. The log correctly states `cargo` was unavailable — the Rust half remains compile-unverified anywhere to date. |

**Summary of accuracy findings**

1. **Features reported complete and confirmed:** settings merge chain, Data Controls pane, rich engine wiring, Release History view, v1.0.0 labelling, Study foundation cuts, Stage 5A assets, 2026-12-21 initiative (code+UI tests).
2. **Features reported complete that could not be re-verified here (environmental, not contradictions):** all Rust suites (cargo absent), the 2026-12-17 NSIS release build, recorded native/CDP runs.
3. **Discrepancies found:** (a) `CHANGELOG.md` edited on 2026-12-21 without regenerating `releases.generated.ts` — `changelog:check` now reports **stale** and `changelog-data.test.js` fails byte-equality (GAP-0013); (b) "25 commands" vs 24 observed registrations (cosmetic miscount).
4. **No completion claim was found to be false.** No entry claims native Windows acceptance that lacks evidence; each entry's "Not checked" section matches the audit's own observations.
5. **Roadmap lag (not a work-log fault):** the 2026-12-21 initiative has no canonical-roadmap section yet (the roadmap ends at §11.7, 2026-12-20) — see deviation D-2.

---

## 18. Roadmap Gaps and Deviations

### 18.1 Gap register

Clearly distinguished: **[MISSING FEATURE]** = planned but absent; **[DEFECT]** = implemented
functionality that violates its documented behaviour; **[UNVERIFIED]** = appears implemented,
verification blocked; **[GOVERNANCE]** = process/acceptance item.

---

**ROADMAP-GAP-0001 — Study data still lives in WebView `localStorage`; no Rust StudyStore or migration `[MISSING FEATURE]`**
- Original roadmap reference: §5 Study-1D table row; §6 Study-1 (persistence), §8.7
- Planned phase: Study-1 (sub-checkpoint 1D)
- Requirement: Study data in app data with a versioned schema and a migration path from `neelima.study.v1`; offline operations; versioned schema + documented retention/delete path
- Current implementation status: PARTIALLY IMPLEMENTED
- Work-log status: openly declared "still open" (2026-12-15/16 and STUDY-0 update)
- Affected files: `ui/src/study/studyData.ts`, `ui/src/study/studyStore.ts`, `src-tauri/src/` (no study persistence module exists)
- Existing implementation: conversations/messages/notes/page counts in the WebView record; PDF bytes in renderer IndexedDB (`studyFiles.ts:20`)
- Missing functionality: Rust-owned Study store, app-data persistence, `neelima.study.v1` migration, versioned schema, retention/delete documentation
- Expected behaviour: Study data survives WebView storage resets; schema versions migrate
- Actual behaviour: data lives in `localStorage` + IndexedDB; a WebView data wipe loses subjects/documents/conversations
- Evidence: grep of `src-tauri/src` finds study references only in `datacontrols.rs` (archive payload), no store
- Dependencies: Study-2/3/6/8 persistence criteria; §8.3 Rust-side validation
- Reason for incompletion: checkpoint sequencing (1D first cut shipped; store deferred)
- Priority: **P1 (data integrity)**
- Recommended implementation approach: implement the Study Rust store with the already-documented migration; keep the existing record shape; add round-trip + migration tests
- Verification criteria: migration test from a captured `neelima.study.v1` fixture; restart survival on Windows native

---

**ROADMAP-GAP-0002 — Study tutoring lacks citations, refusal state and consent-gated cloud `[MISSING FEATURE]`**
- Original roadmap reference: §6 Study-4; §8.5
- Planned phase: Study-4
- Requirement: every answer cites document title/page/quoted passage; explicit refusal when the material does not support the answer; optional consent-based cloud reasoning; mode label enforcement comes with Study-5
- Current implementation status: PARTIALLY IMPLEMENTED
- Work-log status: declared open (roadmap §5-REL "Still open" list)
- Affected files: `src-tauri/src/ui.rs:3230` (`ui_study_ask`), `src-tauri/src/study_request.rs`, `ui/src/study/StudyAside.tsx`
- Existing implementation: single-reply, document-scoped, explicit-send, local-model path
- Missing functionality: citation structure on answers; "not in your material" refusal; consent-gated cloud path
- Expected behaviour: answers quote an existing page; unsupported answers are labelled
- Actual behaviour: answers carry no source identity
- Evidence: no citation fields in the Study request/reply path
- Dependencies: Study-3 page identity (GAP-0007); Study-5 mode field
- Reason for incompletion: Study-3/4 not reached
- Priority: **P1 (core Study value + §8.5 security requirement)**
- Recommended implementation approach: page-anchored excerpt ids end-to-end before UI citation rendering
- Verification criteria: mocked provider answer carries resolvable page ids; refusal test for unsupported passages

---

**ROADMAP-GAP-0003 — Study-5 learning modes (Exam / Study / Hybrid) not implemented `[MISSING FEATURE]`**
- Original roadmap reference: §6 Study-5; §10.4-adjacent
- Planned phase: Study-5
- Requirement: one request contract with a Rust-enforced mode field; outside-content labels; per-mode preference
- Current implementation status: NOT IMPLEMENTED
- Work-log status: never started (roadmap-declared)
- Affected files: `study_request.rs`, `ui_study_ask`
- Missing functionality: entire checkpoint
- Expected behaviour: three visibly different modes; Exam never presents outside knowledge as material
- Actual behaviour: single Study behaviour only
- Dependencies: Study-4 (GAP-0002)
- Reason for incompletion: checkpoint order
- Priority: P2
- Recommended implementation approach: extend the Study request envelope with a mode field enforced in Rust; store the label with each answer
- Verification criteria: Rust mode-enforcement tests; label persistence round trip

---

**ROADMAP-GAP-0004 — Study-6 question banks, quizzes and answer evaluation not implemented `[MISSING FEATURE]`**
- Original roadmap reference: §6 Study-6
- Planned phase: Study-6
- Requirement: question records with source references; quiz sessions; evaluation via Study-4 with citations
- Current implementation status: PARTIALLY IMPLEMENTED (cards + practice loop + notes exist; banks/quizzes/evaluation absent)
- Affected files: `PracticeLoop.tsx`, `studyData.ts`
- Missing functionality: question bank, question→source mapping, quiz session records, scoring, AI evaluation
- Dependencies: Study-3 (GAP-0007) + Study-4 (GAP-0002)
- Priority: P2
- Verification criteria: quiz attempt reproducible after restart; every question maps to a source location

---

**ROADMAP-GAP-0005 — Study-7 diagrams and OCR absent; LaTeX only via the shared engine `[MISSING FEATURE]`**
- Original roadmap reference: §6 Study-7; §5 line "shared rich-content renderer … is a dependency for Study-7 and is not implemented" (stale — see deviation D-1)
- Planned phase: Study-7
- Requirement: equation rendering, circuit/block diagrams, educational illustrations; one math renderer with licence check; OCR as an explicit optional step (Study-3)
- Current implementation status: PARTIALLY IMPLEMENTED — LaTeX subset renders in Study chat through `RichMessage`; diagrams and OCR absent
- Affected files: `ui/src/rich/**`, `StudyAside.tsx`
- Dependencies: §10.5 OCR decision; licence check for a diagram approach
- Priority: P3
- Verification criteria: equations/diagrams render offline; malformed input degrades safely

---

**ROADMAP-GAP-0006 — Study-8 schedules and revision planning not implemented `[MISSING FEATURE]`**
- Original roadmap reference: §6 Study-8
- Planned phase: Study-8
- Requirement: schedules, revision planning, progress extending the existing statistics; no duplicate counters
- Current implementation status: PARTIALLY IMPLEMENTED (session records, totals, per-subject, due counts exist; schedules/planning absent)
- Affected files: `studyData.ts` (stats), `StudyHome.tsx`
- Dependencies: Study-2/6
- Priority: P3
- Verification criteria: every on-screen number derivable from stored records

---

**ROADMAP-GAP-0007 — Study highlights do not persist across restart; no retrieval index `[MISSING FEATURE]`**
- Original roadmap reference: §6 Study-3 completion criteria; §5-REL "Still open"; §7 library row
- Planned phase: Study-3 (partially delivered by v1.0.0)
- Requirement: highlights/notes keyed by document id + page, versioned, surviving restart; search returning source locations that open
- Current implementation status: PARTIALLY IMPLEMENTED — highlighter marks text (`StudyMode.tsx:580`); persistence across restart explicitly open
- Affected files: `StudyMode.tsx`, `studyData.ts` (document `notes` exist; highlights not stored)
- Expected behaviour: reopen → highlight returns on the same page/position
- Actual behaviour: marks are transient
- Dependencies: GAP-0001 (store)
- Priority: **P1**
- Verification criteria: restart round trip on Windows native; search hit opens the source location

---

**ROADMAP-GAP-0008 — Study-2 subject rename and Rust-side import validation absent; PDF bytes not in app data `[MISSING FEATURE]`**
- Original roadmap reference: §6 Study-2 (implementation + persistence + security); §8.3
- Planned phase: Study-2
- Requirement: rename subjects; imports validated in Rust; paths confined; PDF bytes under app data
- Current implementation status: PARTIALLY IMPLEMENTED — create/delete subjects; frontend-only validation; IndexedDB bytes
- Affected files: `StudyLibrary.tsx`, `studyImport.ts`, `officeParsers.ts`, `studyFiles.ts`
- Expected behaviour: invalid imports fail in Rust with no partial record; bytes survive WebView resets
- Actual behaviour: validation and storage are renderer-side
- Dependencies: GAP-0001
- Priority: P2 (security-relevant per §8.3)
- Verification criteria: corrupt/encrypted/oversize PDF refused by Rust; import round trip after restart

---

**ROADMAP-GAP-0009 — Mobile targets and PC Coding Mode Remote do not exist `[MISSING FEATURE]`**
- Original roadmap reference: §2 (2B, 2C), §6 Study-9, §7 remote row
- Planned phase: Phase-2 product roles; Study-9
- Requirement: Android/iOS native Study Mode; capability boundaries enforced on mobile; paired PC remote (later)
- Current implementation status: NOT IMPLEMENTED (mobile Study UI components + `data-platform` rules exist as preparation only)
- Affected files: `ui/src/study/mobile/**`, `platform.ts`; no `src-tauri/gen/android|apple`
- Expected behaviour: mobile builds expose Study only; boundaries hold
- Actual behaviour: no mobile build exists; nothing verifiable on devices
- Dependencies: desktop Study stability first (roadmap §6 dependency chain)
- Priority: P3 (explicitly later; §10.6 decision open)
- Verification criteria: one run each on Windows/Android phone/Android tablet/iPhone per Study-9

---

**ROADMAP-GAP-0010 — 3R-4E native execution-check re-run outstanding `[UNVERIFIED]`**
- Original roadmap reference: §3 row; §5.3; `docs/phases/README.md:24`
- Planned phase: 3R-4E
- Requirement: native confirmation that the corrected execution-check panel recognizes the hyphenated filename (fix + regression tests already in source)
- Current implementation status: PARTIALLY IMPLEMENTED — code fixed; the single native run inconclusive (no assistant turn) and never re-run
- Work-log status: accurately carried as open since 2026-11-18
- Expected/actual: native panel confirmation absent
- Dependencies: a responding provider conversation (owner-side)
- Priority: **P1 (oldest open acceptance item; blocks the Phase-3 closure narrative)**
- Verification criteria: one native run with a responding provider per `PHASE3R-4E-PANEL-RETEST-PROCEDURE.md`

---

**ROADMAP-GAP-0011 — 3S-5 remaining items (local detach dry runs, export/import) and unauthorized 3S-6 `[MISSING FEATURE]`**
- Original roadmap reference: §3 rows; `docs/phases/README.md:26-27`
- Planned phase: 3S-5/3S-6
- Requirement: local detach dry runs, skill export/import; 3S-6 requires authorization
- Current implementation status: PARTIALLY IMPLEMENTED (5J detach accepted at code/test + native level; the rest not started)
- Priority: P3
- Verification criteria: owner-authorized checkpoint with acceptance per §9

---

**ROADMAP-GAP-0012 — Cloud providers never exercised against live tenants `[UNVERIFIED]`**
- Original roadmap reference: §11.3 (OneDrive explicitly marked partial), §11.6 "Not verified"
- Planned phase: §11.3
- Requirement: OAuth connect, upload/list/download/share/revoke/delete against real Google/Microsoft/Dropbox tenants
- Current implementation status: IMPLEMENTED (code) / UNVERIFIED (runtime)
- Work-log status: honestly disclosed in every related entry
- Priority: **P1 before any release claim about cloud features**
- Verification criteria: owner round trip with the user's own client IDs (per the work log "Next" list)

---

**ROADMAP-GAP-0013 — Stale `releases.generated.ts` after the 2026-12-21 CHANGELOG edit `[DEFECT — confirmed]`**
- Original roadmap reference: §5-REL (release records); work-log 2026-12-20 (later) entry's regeneration discipline
- Planned phase: release-record infrastructure
- Requirement (from the feature's own contract, `scripts/generate-changelog.mjs` + `changelog-data.test.js`): generated release data must byte-match `CHANGELOG.md`
- Current implementation status: IMPLEMENTED BUT STALE — `npm run changelog:check` reports "stale"; `ui/tests/changelog-data.test.js` "entry bodies are verbatim" fails
- Affected files: `CHANGELOG.md` (edited 2026-12-21), `ui/src/changelog/releases.generated.ts` (not regenerated)
- Expected behaviour: Settings → About → Changelog shows every entry of the authoritative file
- Actual behaviour: the "Conversation lifecycle … (implemented 2026-12-21)" subsection is missing from the in-app Release History data
- Evidence: this audit's test run: 714 tests / 712 pass / 2 fail; the failing assertion names the v1.1.0-dev body mismatch; `changelog:check` output captured
- Root cause: the 2026-12-21 implementation round edited CHANGELOG.md but did not run `npm run changelog:generate`
- Dependencies: none
- Reason: workflow step missed
- Priority: **P2 (data consistency; one-command fix — deliberately NOT applied by this audit, which is read-only)**
- Recommended implementation approach: run `npm run changelog:generate` and re-run `npm run test:ui`
- Verification criteria: `changelog:check` fresh; changelog-data suite green; 714/714

---

**ROADMAP-GAP-0014 — Adapter jsdom suite fails 19/35 in this sandbox (suspected environment-sensitive) `[DEFECT — suspected, unconfirmed]`**
- Original roadmap reference: §11.6 verification state (UI suites green); work-log 2026-12-17 recorded `test:adapters` 81/81
- Planned phase: provider-adapter verification
- Requirement: provider adapter runtime tests pass
- Current implementation status: 62/81 pass in this audit: `adapter-runtime.test.js` 26/26, `adapter-content.test.js` 20/20, **`adapter-runtime-jsdom.test.js` 16/35 (19 failures, all timing/`send_message resolved` style assertions at ~3 s timeouts)**
- Evidence: `git diff 6265f02..HEAD` on `adapter_runtime.js` + the jsdom test file = **zero content changes** (only a mode-bit change); the recorded 81/81 run (2026-12-17) and the 1,510-test verification (2026-12-18, incl. Rust) happened in a different sandbox that also had cargo. Node here is v24.23.0.
- Classification: suspected environment-dependent test failure — NOT a confirmed product regression (runtime code unchanged since the recorded green run)
- Priority: **P1 for the owner to re-run on the reference environment** (if it reproduces there, it becomes a real P1 provider-capture regression)
- Verification criteria: `npm run test:adapters` on the reference machine; if failing there, capture one failing scenario with debug logging

---

**ROADMAP-GAP-0015 — Rust compile/test verification of the 2026-12-19→21 backend changes outstanding `[UNVERIFIED]`**
- Original roadmap reference: §9 acceptance rules; §11.6 verification state
- Requirement: `cargo check`/`cargo test` green for all backend changes (settings model fixes, datacontrols/cloud, conversation-lifecycle history changes)
- Current implementation status: UNVERIFIED — `cargo` is absent from this sandbox; the work log itself marks the Rust half hand-verified only
- Evidence: `which cargo` → not found; `legal:check` fails on `spawnSync cargo ENOENT`
- Priority: **P0-gate for every Rust-dependent acceptance** (must precede any checkpoint acceptance)
- Verification criteria: owner runs `npm run test:rust` (the sanctioned runner) + `cargo check --workspace`

---

**ROADMAP-GAP-0016 — Windows deep-link protocol registration not implemented `[MISSING FEATURE]`**
- Original roadmap reference: §11.5a
- Planned phase: §11.5 (designed; installer-owned)
- Requirement: `neelima://`-style handler opening the import wizard; registered via the NSIS template; verified natively
- Current implementation status: DOCUMENTATION ONLY — designed; `tauri.conf.json` registers no protocol; the NSIS template's `{{protocol}}` hook is inert
- Affected files: `src-tauri/installer/installer.nsi`, `src-tauri/tauri.conf.json`
- Dependencies: installer checkpoint + native run
- Priority: P3
- Verification criteria: fresh install registers the handler; invoking the URL focuses the window and opens the import wizard

---

**ROADMAP-GAP-0017 — Installer Stage 5A acceptance, legal review and signing outstanding `[GOVERNANCE/UNVERIFIED]`**
- Original roadmap reference: §5 installer status ("Not accepted yet"); §9
- Requirement: native install/upgrade/uninstall checks; legal review of `PRIVACY.md`/`TERMS.md` (both `1.0-draft.2`, "pending legal review"); Authenticode signing path exercised
- Current implementation status: PARTIALLY IMPLEMENTED (assets/template/legal verified in tree; recorded NSIS build exit 0; nothing executed natively)
- Priority: **P1 for release readiness** (roadmap §11.4-of-old gate: release/packaging must not proceed until legal/policy gates are accepted)
- Verification criteria: the full manual matrix in the 2026-12-17 entry's "Not checked" list

---

**ROADMAP-GAP-0018 — Acceptance-governance backlog `[GOVERNANCE]`**
- Items: (a) Study-0 owner acceptance outstanding; (b) Study-1B proposal awaiting review (blocks Study-2 ordering); (c) the 2026-12-21 initiative has no roadmap section and no acceptance path yet; (d) §10 decisions 1–9 open (incl. Phase 4/5/6 scope confirmation); (e) §10.9 decision on which Study checkpoints the 1.0.0 features close requires the owner manual run named in the work log
- Original roadmap reference: §5, §9, §10; work-log 2026-12-21
- Priority: P2 (process; gates the Study chain and the release narrative)
- Verification criteria: dated acceptance records per §9 for each item

---

### 18.2 Roadmap deviations

| ID | Deviation | Impact | Severity |
| --- | --- | --- | --- |
| D-1 | **Internal roadmap contradiction:** §5 (Study-1 table note) still says the shared rich-content renderer "is not implemented", while §11.2 (2026-12-20) records it as Implemented across chat and Study surfaces. The §5 sentence predates §11.2 and was never updated. | A reader of §5 alone would wrongly treat the renderer as missing for Study-7. Documentation-truth issue, not a code issue. | Low |
| D-2 | **Work-log/roadmap drift:** the 2026-12-21 conversation-lifecycle/Checkpoints/navigation initiative (a significant feature change to history, navigation and the rail) is absent from the canonical roadmap; the roadmap's last section is §11.7 (2026-12-20). The roadmap's own update policy requires status updates when checkpoints are accepted — nothing is accepted yet, but no roadmap entry even tracks the initiative as open work. | Future compliance audits against the roadmap would miss three delivered features. | Medium (documentation) |
| D-3 | **Work-log count inaccuracy:** the 2026-12-20 entry claims "25 commands"; 24 `commands_data::*` registrations exist. | Cosmetic; no functional impact. | Low |
| D-4 | **Release-record drift (also GAP-0013):** CHANGELOG.md advanced past its generated in-app copy. | In-app Release History omits the newest changelog subsection. | Low-Medium |
| D-5 | **Theme-style features outside roadmap tracking:** three selectable theme styles (Material You + Soft Aero, Material UI, Liquid Glass; `themeStyle.ts`/`themeStyles.css`) are implemented and recorded in `docs/diagnostics/STAGE3_*` and the DS-0 reconciliation, but the canonical roadmap's §5 explicitly declines to define a design-system milestone. | Not a silent removal and not undocumented; a deliberate roadmap-position decision. Recorded here for completeness. | Informational |
| — | **No silently removed features found.** The one removal (Coding rail collapse button, 2026-12-19) is owner-directed and recorded. No approved feature was replaced by a workaround; no milestone is marked complete with unmet criteria in the canonical roadmap. | — | — |

---

## 19. Recommended Development Priorities

Dependency-aware order. **This audit implements nothing**; every step needs the owner's
authorization per the roadmap's one-checkpoint-at-a-time governance.

**Tier 0 — hygiene and gates (before any other work)**
1. Regenerate the changelog data (`npm run changelog:generate`) → fixes GAP-0013, restores 714/714. One command, no risk.
2. Owner runs `npm run test:rust` + `cargo check --workspace` on a Rust-capable machine (GAP-0015) — gates every Rust-dependent acceptance, including the 2026-12-21 backend half.
3. Owner re-runs `npm run test:adapters` on the reference environment (GAP-0014) to confirm or refute the environment-suspected failures.
4. Decide §10.9 (which Study checkpoints the 1.0.0 features close) after the owner manual run named in the work log.

**Tier 1 — open acceptances (independent, owner-side)**
5. 3R-4E native re-run with a responding provider (GAP-0010) — oldest open item.
6. Study-0 owner acceptance; then review/approve Study-1B (GAP-0018a/b) — unlocks the Study-2 ordering decision.
7. Native acceptance runs for: the 2026-12-21 initiative (conversation continuation, Checkpoints pane, immediate navigation), §11 Data Controls/cloud (with live OAuth, GAP-0012), and the Stage 5A installer matrix + legal review + signing (GAP-0017).

**Tier 2 — data-integrity critical path (Study)**
8. Study-1D completion: Rust StudyStore + `neelima.study.v1` migration (GAP-0001) — prerequisite for GAP-0007/0008 and for §8.3 Rust-side validation.
9. Study-2 completion: rename + Rust import validation + app-data bytes (GAP-0008).
10. Study-3 completion: highlight persistence + retrieval/citations (GAP-0007) — prerequisite for Study-4 citations (GAP-0002).

**Tier 3 — feature continuation (after Tier 2)**
11. Study-4 tutoring completion (citations, refusal, consent-cloud) → Study-5 modes (GAP-0003) → Study-6 banks/quizzes (GAP-0004) and Study-8 planning (GAP-0006) → Study-7 diagrams/OCR decision (GAP-0005, needs §10.5) → Study-9/mobile (GAP-0009, needs §10.6).

**Tier 4 — deferred decisions**
12. §10.1 Phase 4/5/6 scope confirmation; §10.7 PC-remote ownership; §10.8 Appearance-2/Stage 5B; 3S-5 remaining + 3S-6 authorization (GAP-0011); deep-link registration (GAP-0016) inside the next installer checkpoint.

**Anti-dependency warnings:** do not implement Study-5/6 before Study-3/4 (mode labels and
evaluation require citations); do not register the deep-link protocol before the installer
checkpoint; do not claim cloud features in release notes before GAP-0012's live run.

---

## 20. Final Roadmap Compliance Assessment

**How closely does the application match its canonical roadmap?**

The core delivered product tracks the roadmap faithfully. Every milestone the roadmap records
as accepted (Phase 0, 3Q-2b, 3Q-4D, 3R-1/2/3, 3R-4A/4B, 3S-4a, 3S-4b-5) has corresponding
code, tests and phase records in the tree, and the roadmap honestly declares the two items it
does *not* claim (3R-4E native re-run; 3S-5 completion). The §11 Data Controls initiative is
implemented essentially as specified — the archive format, validation reader, re-keyed import,
cloud provider layer, deletion controls and the merged settings surface all verify against
source and passing tests, with the roadmap's own honest partial (OneDrive) and blocked
(TeraBox) classifications confirmed in code. The 2026-12-21 conversation/checkpoints/navigation
work is present in full at code + automated-test level. No false completion claim, silent
removal or unrecorded rewrite was found anywhere in the work log or the roadmap.

What separates the application from its roadmap is concentrated in **Study Mode** (the
checkpoints Study-1D through Study-9 are first-cuts or unstarted — persistence, citations,
learning modes, assessment, diagrams, mobile), in **acceptance evidence** (everything from
2026-12-17 onward that requires `cargo`, a Windows desktop run, a live OAuth tenant or an
installer execution is code-verified but acceptance-pending), and in a small set of
documentation-truth issues (D-1/D-2/D-4, GAP-0013).

**Counts at a glance:** 89 requirements mapped · 47 fully implemented · 25 partially
implemented · 8 not implemented · 4 unverified-historical · 2 documentation-only · 1 blocked ·
2 deferred · 0 broken requirements · 1 confirmed defect (stale generated changelog) ·
1 suspected environment-sensitive test failure (adapter jsdom suite) · 18 gap/deviation
entries (§18).

**What remains before the intended development and release goals are achieved**

1. The Tier-0 gates (changelog regen, Rust re-verification, adapter re-run) — without them no
   further acceptance is meaningful.
2. The outstanding acceptance runs named in Tier 1 — the roadmap's own §9 rule ("a successful
   build, a passing unit test, or a written report alone is not acceptance") keeps every
   post-2026-12-14 feature formally unaccepted until a native run is recorded.
3. The Study chain (Tier 2/3) — the largest remaining roadmap scope.
4. The release-readiness gates: legal review, installer verification, signing, live cloud
   verification, and the owner's decisions on §10 and the unreconciled Phase 4/5/6.

Per the audit's own terms, this report establishes the difference between what Neelima was
planned to become (§14.3 planned-phase column), what has been reported as completed
(§17), and what the application demonstrably does today (§14.3 status column, evidence
column, and the executed test results in §17/§18). No feature implementation was performed
by this audit, and no roadmap requirement was redefined or invented.

---

## 15. Baseline Reconciliation — Core Completion programme, Prompt 1 (2026-12-22)

**Type:** additive reconciliation round recorded under the owner's "NEELIMA — Core
Development and Product Completion" brief (Prompts 1–7, executed in order). Sections
1–14 above are historical records and were not edited. Full deliverables:
`docs/audits/core-completion/P1-BASELINE-RECONCILIATION-2026-12-22.md`.

### 15.1 Fresh test execution (2026-12-22, Linux sandbox, Node v24, no cargo)

| Test | Result | Notes |
|---|---|---|
| `npm run test:ui` | **754 pass / 1 fail** (755 tests) | The single failure is the known `legal-inventory.test.js:177` no-op probe shelling out to `cargo metadata` (`spawnSync cargo ENOENT`) — environment block per §11, not an application bug |
| `npm run test:adapters` | **83 pass / 0 fail** | — |
| `npm run test:extension` | **25 pass / 0 fail** | After `npm install` (sandbox `node_modules` was empty at start — the EXT-0 audit's F1 environment note applies to CI images) |
| `tsc --noEmit -p ui/tsconfig.json` | clean (exit 0) | Includes the version-consolidation edits |
| `npm run changelog:generate` / `changelog:check` | ok — 18 released, 0 planned, 0 development | After the owner-directed version split (below) |
| changelog suites (`changelog-data`, `release-history-jsdom`) | **12 pass / 0 fail** | Updated to pin the consolidated 2.x structure |
| Rust `cargo test` | **NOT RUN** | No Rust toolchain in this environment (unchanged limitation) |

### 15.2 Version split (owner-directed, 2026-12-22)

The application version moved **1.0.0 → 2.4.0** in all manifests (Cargo, Tauri, UI).
The changelog's planned v1.1.0–v1.6.0 scope entries and the `v1.1.0-dev` development
snapshot were consolidated into released entries **v2.0.0–v2.4.0**; historical entries
below v2.0.0 are unchanged. §14.1's "Application version 1.0.0" row remains the
accurate record of that audit's date and is superseded from 2026-12-22 onward.

### 15.3 Classification delta and remediation assignment

No register entries were added, removed or renumbered; BUG-0001…BUG-0007 remain
verified-green, BUG-0008/BUG-0014 remain fixed-pending-Windows-cargo, and no new
defects were discovered this round. Every open BUG id is now assigned to the
programme prompt scheduled to close it (full table in the P1 document §5):

| Prompt | Assigned open defects |
|---|---|
| P0 (with Prompt 2) | Windows `cargo test` closure for BUG-0008, BUG-0014 |
| Prompt 2 — conversation reliability | BUG-0013, BUG-0019, BUG-0021, BUG-0022, BUG-0023, BUG-0033, BUG-0034 |
| Prompt 3 — agent execution/permissions | BUG-0016, BUG-0017, BUG-0020 |
| Prompt 4 — data ownership | BUG-0009, BUG-0010, BUG-0011, BUG-0025 |
| Prompt 5 — design and conversational interface | BUG-0015, BUG-0019, BUG-0024, BUG-0028, BUG-0029, BUG-0030, BUG-0031, BUG-0035 |
| Prompt 6 — browser extension 2.0 | BUG-0026, BUG-0027 (+ EXT-1..3 release gate) |
| Prompt 7 — release hardening | BUG-0012, BUG-0015, BUG-0032 (+ installer/upgrade/offline validation) |

(BUG-0015 and BUG-0019 appear under the prompts matched to their nature — checkpoint
pruning with release hardening, draft wiping with conversation reliability; the P1
document §5 records the same assignment in remediation order.)


---

## AIQ-1 Reliability Remediation (2026-12-28) — register BUG-0051…BUG-0058 + delivery integrity BUG-0059

Phase AIQ-1 of the AIQ series (owner-authorized 2026-12-28). Five tracks audited
(read-only, file:line evidence), then surgical repairs implemented. All Rust
changes are source-level: this sandbox has no cargo, so `cargo test` and a
native run remain owner-side acceptance steps, exactly as in every prior phase.
The full per-track deliverable lives in `docs/audits/aiq1/AIQ1-REPORT-2026-12-28.md`.

### BUG-0051 — Credential policy classifies the literal name, but Win32 strips trailing dots/spaces (padded alias bypass)
- **Severity:** P2 · **Category:** Path/policy bypass (workspace-confined) · **Status:** Fixed (source)
- **Mechanism:** `write_file "secrets.json "` passed the sensitive-name check because the policy compared the padded literal, while Win32 normalization creates `secrets.json` on disk; `".env "` read `.env`. No workspace escape, but the credential-exfiltration policy was bypassable by padding (audited: Track B finding B1, `sec.rs` classification fns).
- **Fix:** `sec.rs` policy now strips trailing `.`/space from every component before classification (`win32_component`), conservative (can only widen sensitivity, never changes stored paths).
- **Tests:** `sec.rs::trailing_dot_and_space_aliases_stay_sensitive`, `tests/path_adversarial.rs::padded_credential_aliases_stay_sensitive`. **Owner-side:** `cargo test`.

### BUG-0052 — Hard-link creation was not approval-gated (symlink creation was)
- **Severity:** P3 · **Category:** Command guard gap · **Status:** Fixed (source)
- **Mechanism:** `mklink` and `New-Item -ItemType SymbolicLink` are always-ask, but `fsutil hardlink create` / `New-Item -ItemType HardLink` were not. A hard link planted inside the workspace pointing at an outside file is indistinguishable from an ordinary file to the confinement check.
- **Fix:** both patterns added to `extra_always_ask_patterns` (`sec.rs`).
- **Tests:** `tests/path_adversarial.rs::hardlink_creation_always_asks`.

### BUG-0053 — `provider-bridge.log` persisted raw page-controlled text, unbounded lines, outside retention
- **Severity:** P2 · **Category:** Logging/redaction defect · **Status:** Fixed (source)
- **Mechanism:** `BridgeHub::note` wrote the 200-line ring to `provider-bridge.log` WITHOUT the redactor applied to every other sink; `login_state reason=` and `watch_state note=` carry page-controlled text; the file was not covered by the retention sweep (14-day expiry) and single lines were unbounded.
- **Fix:** every bridge line now passes `app_log::redact` and is capped at 2048 chars (`bridge.rs`); `reason`/`note` fields are bounded to 300 chars at intake (`bounded_note`); the filename is `app_log::BRIDGE_LOG_FILE` and the retention sweep now expires it like the other diagnostic logs (`app_log.rs::is_log_expiry_file`).
- **Tests:** redaction unit tests (below); retention test coverage unchanged for existing files. **Owner-side:** `cargo test`.

### BUG-0054 — Task metadata and tool writes were not atomic (crash → truncated file)
- **Severity:** P2 · **Category:** Data integrity · **Status:** Fixed (source)
- **Mechanism:** `history.rs` wrote `meta.json` in place (crash mid-write → unreadable task record → startup warnings); `tools.rs::write_file` used plain `std::fs::write` (crash mid-write → truncated file; only the pre-batch checkpoint allowed recovery). DPAPI credentials and skills staging already used temp+fsync+rename — those were the patterns to copy.
- **Fix:** `history.rs::write_meta_atomic` (temp + `sync_all` + rename, temp removed on every failure path) used by `create_task*` and `update_task`; `tools.rs::write_file_atomic` for the non-append write branch (append stays append-only by contract, documented).
- **Tests:** `history.rs::meta_writes_are_atomic_and_verified_writes_roundtrip`, `history.rs::corrupt_meta_is_reported_not_fatal`, `tools.rs::write_file_replaces_atomically_and_leaves_no_temp`. **Owner-side:** `cargo test`.

### BUG-0055 — A task could close "done" while claimed writes had no successful ledger operation, with no record-level flag
- **Severity:** P2 · **Category:** Task lifecycle honesty · **Status:** Fixed (source)
- **Mechanism:** `summarize_write_claims` appended an advisory transcript note when a DONE summary claimed writes the ledger never recorded, but the task record itself still read `status=done` with no marker — nothing distinguished an execution-verified completion from an unverified one at the record level (audited: Track C finding C1).
- **Fix:** `agent.rs` now computes the note AND a verification flag (`write_claim_report`); when unverified claims exist the task meta persists `verified_writes: false` (new `TaskMeta` field, serde-defaulted, `skip_serializing_if` keeps legacy files byte-compatible).
- **Tests:** `agent.rs::write_claim_report_flags_unverified_claims`; `history.rs` flag round-trip. **Owner-side:** `cargo test`.

### BUG-0056 — Replayed task-start request IDs were not rejected (duplicate work possible)
- **Severity:** P3 · **Category:** Task lifecycle / duplicate prevention · **Status:** Fixed (source)
- **Mechanism:** `request_id` was format-checked and echoed but never recorded; a retried `ui_task_start` invocation with the same id created a second task (audited: Track C finding C4).
- **Fix:** `ui::RequestDedupe` (bounded in-memory map, managed state): the id is rejected before any side effect when already consumed, and recorded only AFTER the history record exists so a start that failed early can still be retried. In-memory by design: a restart clears it, and the startup sweep already handles interrupted tasks.
- **Tests:** `ui.rs::request_dedupe_reports_consuming_task_and_stays_bounded`. **Owner-side:** `cargo test`.

### BUG-0057 — Interrupted tasks were silently closed as errors at startup (no explicit user surface)
- **Severity:** P3 · **Category:** Interrupted-task recovery disclosure · **Status:** Improved (source)
- **Mechanism:** the startup sweep marked `running → error` honestly and logged it, but nothing told the user at the UI; ambiguous outcomes were silently closed (audited: Track E finding E1).
- **Fix:** `lib.rs` emits one warn-level `notify` event after recovery (boot-gate buffering delivers it on first paint) telling the user how many tasks were interrupted, that nothing was resumed, and that a checkpoint restore is available. No behavior change to the sweep itself.
- **Tests:** recovery unit tests already exist (`history.rs:714/753`); the emit is presentation-only. **Owner-side:** native boot with a killed task.

### BUG-0058 — Redaction regex gaps: bare `token:` keys, JSON `"token": "…"` form, and vendor key shapes (Google AIza, Groq gsk_, HuggingFace hf_, Slack xox…)
- **Severity:** P3 · **Category:** Logging/redaction defect · **Status:** Fixed (source, both sinks)
- **Mechanism:** the redactor (Rust `app_log.rs` + mirrored `ui/src/diagnostics.ts`) covered `api_key|authorization|access_token|refresh_token|password|secret`, `Bearer`, `sk-…` and user paths, but not the quoted-JSON key form or other vendor token shapes.
- **Fix:** both redactors gained: `token` keyword in the bare form, the JSON `"key": "value"` form, and the vendor prefixes above. Over-redaction is accepted (safe direction).
- **Tests:** `app_log.rs::redacts_vendor_key_shapes`, `app_log.rs::redacts_json_token_assignments`. **Owner-side:** `cargo test`.

### BUG-0059 — Delivery integrity: the AIQ presentation layer's `settings.rs` hunk and the `package.json` AIQ test wiring were missing from the delivered 3.0.0 source zip
- **Severity:** P2 · **Category:** Delivery/process integrity · **Status:** Restored (2026-12-28, before AIQ-1 edits)
- **Mechanism:** `ui/src/components/SettingsModal.tsx` (v3.0.0 zip) reads `draft.browser_ai` and renders `BrowserAiSection`, but the zip's `src-tauri/src/settings.rs` did NOT contain `BrowserAiSettings`/`browser_ai` — the 30-file AIQ UI patch's only Rust hunk was lost when the 3.0.0 zip was assembled. The root `package.json` also lacked the five AIQ test files in `test:ui` (the AIQ patch's package.json hunk was likewise missing). The AIQ-4 consent storage therefore silently did not persist in the shipped tree, and `npm run test:ui` silently skipped the AIQ suites.
- **Restoration:** both hunks re-applied verbatim from `neelima-aiq-ui-2026-12-27.patch` (settings.rs hunk dry-run-clean against the zip tree; applied before the AIQ-1 snapshot was taken). Baseline suite re-run after restoration (see the AIQ-1 report's verification section).

### AIQ-1 verification summary (this environment)
- Baseline after restoration + AIQ-1 edits: full UI suite, `tsc --noEmit`, changelog checks (numbers recorded in the phase report and work log).
- NOT executed here (no cargo/Windows): `cargo test` (all new Rust tests above), native runtime behavior of the recovery toast, atomic-write crash simulation on NTFS. These are owner-side acceptance steps and are NOT claimed as passed.

---

## AIQ-2 Browser response delivery performance repair (2026-12-28) — BUG-0060 + BUG-0016 resolution

Phase AIQ-2 (v3.4.0). The regression (browser-AI reply takes ~20 s to appear in
native chat; owner-reported, NOT reproduced or measured in this environment —
no Windows runtime) was attacked through the AIQ-0 static baseline's ranked
hypotheses. All completion-detection safeguards are UNCHANGED (quiet windows,
stop-control confirmation, second-window rule, push-vs-partial split, seq/
nonce/request gates, two-agreeing-reads backstop, 512 KiB cap).

### BUG-0060 — Backstop-only delivery class: a lost/rejected primary push waited up to 10–13 s of fixed-cadence polling, and a transport-lost push was never retried
- **Severity:** P1 (matches the owner-reported magnitude; static evidence) · **Category:** Delivery latency · **Status:** Repair implemented (source); measurement owner-side
- **Mechanism (static, AIQ-0 hypotheses 1+5):** the backstop poller slept a FIXED 5 s before every read, so a reply delivered only via the backstop needed poll N (≤5 s after completion) plus the agreeing poll N+1 (another 5 s) = 10–13 s flat after the page completed — composing with pre-click stage costs toward the reported ~20 s. Separately, `reportPush` swallowed invoke rejections (`.catch(function(){})`), so a transport-lost push silently degraded the round to backstop-only delivery.
- **Repairs (both in this phase):**
  1. **Push retry (page side):** `assistant_message` is retried up to 2 times on rejection (300 ms / 900 ms backoff) with the SAME seq — Rust's seq gate rejects an already-delivered retry, so retries can never duplicate a reply; a genuinely lost push now arrives immediately instead of falling to the backstop.
  2. **Adaptive backstop cadence (Rust side):** first probe 1.5 s after submission; 2.5 s cadence while no candidate exists (still generating — the candidate rule rejects stop-control-visible reads anyway); 1.5 s follow-up once a stable candidate exists. Worst case from completion drops from ~10 s to ~4 s. Rules preserved: read-only RPC, candidate rule, two agreeing reads, deliver-once, deadline, never-resend.
- **Instrumentation (AIQ-0 §8, now implemented):** the page pushes monotonic delivery marks (`extract_start`/`extract_end`/`completion`/`push`/`push_retry_N`, ≤16, allowlist-validated, metadata only) with every `assistant_message`; Rust records the round in a bounded text-free ring (`delivery.rs`, 32 rounds) with the Rust legs (receipt → accept → transcript emit) plus the delivery path (push / backstop / rejected); the agent attaches the "delivered" leg and, when Delivery diagnostics are enabled (new `delivery_diagnostics` setting, default OFF) or the round arrived via the backstop, appends a measured `delivery_timeline` transcript entry rendered by the existing collapsed chat card. New command `ui_delivery_timelines` (registered + ACL-granted, 150/150 coverage) returns the ring and p50/p95/max per path. Clock domains are kept separate — page segment and Rust segment are reported separately, no fabricated cross-domain total.
- **Tests:** `tests/adapter-runtime.test.js` marks-order test + retry-with-same-seq test (both executed here: 28/28 adapter-runtime, 85/85 adapters suite); Rust tests in `delivery.rs` (stats per path, sanitize, note_delivered, page_span), `agent.rs::delivery_timeline_json_keeps_clock_domains_separate`. **NOT executed here:** `cargo test`, live latency measurement (owner-side; the ring produces the before/after p50/p95/max on the owner machine with identical event boundaries).

### BUG-0016 (documented-open since the 2026-12-21 audit) — RESOLVED: transcript append re-parse
- **Severity (as registered):** P3 performance · **Status:** Fixed (source) · **Phase:** AIQ-2 (it sits on the reply path: every transcript event re-read the whole JSONL under the lock)
- **Mechanism:** `append_once` re-read `transcript.jsonl` line-by-line to dedupe entry ids on EVERY append — O(n²) over a conversation, with the transcript lock held across the scan.
- **Fix:** per-task in-memory seen-id set (`seen_ids`, HashMap), built once per task per process from the file, updated on append, purged on delete, capped at 200k ids per task with a fallback to the exact file scan when saturated. The file stays the source of truth; dedupe semantics are unchanged and pinned by test.
- **Tests:** `history.rs::append_once_dedupe_survives_the_id_cache` (cold cache, warm cache, fresh store instance, delete purge). **Owner-side:** `cargo test`.

### AIQ-2 acceptance self-check (honest)
- No partial responses presented as complete: unchanged candidate/partial rules — pinned by existing tests.
- No duplicated messages: seq gate unchanged; retries reuse the same seq; two-agreeing-reads preserved.
- No lost responses: retry covers transport loss; backstop deadline unchanged.
- No cross-conversation contamination: request/runtime/seq gates unchanged.
- Before/after p50/p95/max: CANNOT be reported from this environment (no runtime). "Before" = owner-reported ~20 s (user-reported, unverified); "after" = owner-side measurement via `ui_delivery_timelines` with identical boundaries. Recorded as outstanding, not claimed.
- No safeguard weakened: verified by diff review; quiet windows, stop confirmation, second-window rule, candidate rule, two-agree rule all untouched.

---

## AIQ-3 Provider Capability Registry + Dynamic Context Manager (2026-12-28)

Phase AIQ-3 (v3.6.0). Design rule: NOTHING is fabricated. A capability with no
evidence is `unknown`, every value carries provenance and a retrieval
timestamp, and unknown capacity refuses to judge fitting.

### What was implemented
- **Registry (`capability_registry.rs`):** one normalized record per
  (provider, model) with PER-FIELD provenance (provider-reported / official
  docs / UI-observed / user-declared / inferred / unknown), retrieval
  timestamps, a 30-day "may be stale" flag, availability, pricing-version
  pointer (for AIQ-5) and a free-text rate-limit note. Persisted to
  `capability-registry.json`, bounded at 512 records (oldest evidence dropped
  first). Commands: `aiq_capability_get` / `_set` (user edits forced to
  user-declared provenance, availability restricted to available|deprecated,
  ids sanitized) / `_list` / `_note_models` (records model EXISTENCE from a
  provider's own listing with provider-reported provenance — no capability is
  invented from a model id). No subscription/plan input exists anywhere in
  the registry (AIQ-4 boundary preserved).
- **Dynamic Context Manager (`context_manager.rs`):** `build_plan` computes
  capacity (registry-only, provenance attached), reserves (system measured;
  output from registry evidence or a documented conservative floor; reasoning
  ONLY when the model really exposes a matching thinking level — a UI setting
  the provider cannot act on reserves nothing), history estimate (chars÷4,
  labelled estimate), and a verdict (fits / needs_summary / overflow /
  UNKNOWN — unknown capacity never judges). `classify_provider_failure`
  distinguishes context_overflow / output_limit / rate_limit / other from
  provider error text (never guesses beyond the pattern list).
  `summarize_conversation` is local, deterministic and extractive: decisions
  and constraints kept VERBATIM (marker list), recent turns whole, older
  filler compressed to a bounded head with an explicit pointer back to
  History. `aiq_context_plan` + `aiq_context_summary_preview` commands expose
  both (preview is read-only; the original text always stays in History).
- **Model switching (AIQ-3C):** conversation-preserving switch already
  existed (continue-in-place; per-mode `models` map in settings with
  `ModelRef { slug, thinking }`); the plan recalculates per (provider, model)
  on demand and the existing chatbar picker already warns on provider-class
  switches with privacy destination. Silent fallback: none exists (verified —
  no auto-switch code path).
- **Coding/Study independence (AIQ-3D):** already implemented
  (`settings.rs` per-provider `models` map keyed coding/study with thinking
  hints; `modelRef.ts`); verified, unchanged.
- **Chatbar picker (AIQ-3E):** already implemented (searchable, provider-
  grouped, provenance badges, effort control only where the provider has one);
  the registry ADDS per-field provenance + staleness data via
  `aiq_capability_list` (typed wrapper + `aiqCapabilityGet/Set/List/NoteModels`,
  `aiqContextPlan`, `aiqContextSummaryPreview` in `ui/src/tauri.ts`).

### Tests (added; `cargo test` owner-side)
`capability_registry.rs`: unknown stays unknown; staleness from timestamps
only; bound drops oldest; token sanitizer. `context_manager.rs`: unknown
capacity → no verdict; exact budget math; reasoning reserve requires a real
exposed control; failure classification (overflow/output/rate/other, honest
"other"); summaries keep decisions verbatim + deterministic + point back to
History. In-sandbox: `tsc --noEmit` clean; UI suite recorded below.

---

## AIQ-4 Browser AI consent enforcement (2026-12-28) — storage became runtime law

Phase AIQ-4 (v3.8.0). The AIQ audit's central finding — "browser_ai settings
exist but nothing enforces them" — is closed. Enforcement lives in Rust at the
choke point that drives the provider page, NOT in the frontend.

### What is enforced now
- **Emergency stop (new `emergency_stop` field, default OFF):** when true,
  `browser_ai_consent_gate` refuses EVERY browser-AI action with a
  user-actionable message, regardless of all other switches. The status bar
  shows "Browser AI halted" while a web provider is the selected target
  (honest, visible, state-driven).
- **Per-provider policy acknowledgement at the current version
  (`BROWSER_AI_POLICY_VERSION = "2026-12-28"`, mirrored in the UI):** sends
  are refused until the provider's integration policy version is
  acknowledged in Settings → Safety & Data; a version bump re-requests the
  acknowledgement (the gate compares versions before every send). Acks are
  accepted under the bare profile id or the full provider id.
- **connect_provider off →** all browser-AI actions refused.
- **send_prompts / automate_ui:** both must be on to submit a prompt —
  submitting through the provider page IS UI automation, so the two switches
  are independently pausable (documented in the gate + section copy).
- **send_files:** gate at the send choke point — any prompt carrying staged
  images requires it (images ride prompts; all prompt checks apply too).
- **send_page_context:** gate at `ui_task_start` — project context excerpts
  attached to a browser-provider prompt are refused unless the permission is
  on (separate consent from prompt sending, exactly the AIQ-4A split).
- **detect_subscription:** remains default-OFF and has NO runtime path — no
  subscription detection code exists; the gate documents that any future
  implementation must route through a dedicated action check first. A
  subscription label never feeds the capability registry (AIQ-3 boundary).
- **Revocation is immediate:** settings are re-read on every send (no cached
  consent), so a toggle takes effect before the next send, not after a
  restart.
- **Persistent indicator:** the status bar shows "Browser AI active" whenever
  a web provider is selected with the integration connected — real store
  state, not a static label.

### Prohibitions preserved (verified, no code exists)
No credential extraction, no CAPTCHA/bot-detection bypass, no hidden
endpoints, no unattended automation beyond the documented composer flow;
human-verification walls pause automation (existing behavior). Neelima
operates no product telemetry and claims no "no network traffic".

### Tests
Rust (`webprov.rs::aiq4_consent_gate_tests`): happy path, emergency-stop
override, missing/stale ack, connect/send/automation independence, files
gate, both ack key spellings, defaults stay safe. UI
(`browserAiSettings.test.js`): emergency_stop default OFF + policy version
constant pinned to the Rust value. Owner-side: `cargo test`, native revocation
check (toggle off mid-session, next send refused).

---

## AIQ-5 Usage and cost monitor backend (2026-12-28)

Phase AIQ-5 (v4.0.0). The UsagePane's honest "not connected" state is now a
live, local, source-labelled accounting system. NO telemetry: the events are
user-owned local data in the app data dir (`usage-events.jsonl`), counts and
ids only — never prompt or reply text.

### What was implemented
- **Event store (`usage.rs`):** one JSONL line per completed round
  (request_id, provider, model, ts, tokens_in/out/cached/reasoning, cost,
  source, retry_of, pricing_version, via). File rotates at 8 MB (rotated, not
  deleted); summary reads are bounded (50k lines).
- **Capture points:** API providers record an event at reply completion —
  this build's stream parser does NOT extract provider usage objects, so the
  source is the local chars÷4 ESTIMATE (labelled `estimated`; switching to
  `reported` requires parsing stream usage objects — named follow-up, no
  invented numbers). Browser providers record the input estimate at send and
  merge the output estimate at delivery (the store merges by request_id, so
  a retry or backstop delivery is never double-counted).
- **Versioned pricing store (`usage-pricing.json`):** user-declared entries
  only (provider, model, per-1M input/output/cached, currency, effective
  date, version, provenance). Cost is computed at RECORD time from the
  entry effective on the event's day, so historical pricing versions
  survive; the merged browser event re-computes cost with BOTH token legs.
  No pricing entry → no cost (never a guessed subscription per-token price).
- **`usage_summary` command:** raw events (day/month/all) + pricing + budget
  (new optional `usage_budget_soft` setting). The aggregation stays in the
  UI's TESTED `usage.ts` (dedupe → group → daily buckets) — one summarizer,
  not two; `buildSummaryFromEvents` builds the summary client-side and the
  UsagePane lights up with source chips (reported/estimated/unavailable).
- **Commands:** `usage_summary`, `aiq_pricing_set`, `aiq_pricing_list`
  (registered + granted; ACL lock-step extended to the `usage_*` family —
  159/159 registered = granted, 0 missing, 0 stale).

### Tests
Rust (`usage.rs`): cost requires real pricing and matches the entry;
effective-date selection; no prices → no cost; UTC day keys stable;
sanitizer. UI (`aiqUsage.test.js`): period filters by UTC day/month;
buildSummaryFromEvents aggregates with dedupe (retries never counted twice),
honest per-row sources, missing cost stays absent, budget passes through —
13/13 executed here. Owner-side: `cargo test`, native capture with a real
provider round.

---

## AIQ-6 In-chat Testing and Verification Engine (2026-12-28)

Phase AIQ-6 (v4.2.0). The chat renderer's verification cards are now produced
by a real engine — discovery, mapping, allowlisted execution, evidence,
persistence — inside the EXISTING chat/task/history infrastructure.

### What was implemented (`aiq_verify.rs` + commands + `/verify` entry)
- **Natural-language entry:** `/verify <subject>` in the composer (feature-
  detected — a build without the backend sends the text normally and says so).
  The report lands as a `verification_report` transcript entry in the CURRENT
  conversation (rendered by the existing collapsed chat block; the optional
  Quality Center reads the same transcript records — no parallel store).
- **Requirement discovery (AIQ-6B):** the engine reads the OPEN WORKSPACE's
  NEELIMA_ROADMAP.md and BUG_REPORT.md (bounded), extracts requirement
  candidates by subject tokens (stop-words dropped, ≤8 tokens) and matching
  bug entries, building the requirement → evidence mapping. Candidate test
  suites come from the workspace's own package.json scripts (root + ui/),
  mapped through the SAME allowlist the engine executes with.
- **Execution (AIQ-6E):** ONLY whitelisted commands run (`npm run test:*`,
  `npm test`, `node --test`, `cargo test`, `npx tsc --noEmit`) — everything
  else is reported BLOCKED with the proposed command for explicit user
  choice. The agent's built-in deny patterns STILL apply to allowlisted
  commands (never weakened); runs are bounded (≤6 commands, 10 min each).
- **Status taxonomy (AIQ-6D):** enforced by construction — a passing suite
  produces "unverified" with the explicit note that suite pass does NOT prove
  end-to-end behavior; a failing suite produces "broken"; blocked commands
  produce "blocked"; no discoverable evidence produces "inconclusive". Code
  existence is never claimed as verification.
- **Progress (AIQ-6C):** stage events (`aiq-verification-stage`) stream while
  running; the evidence list (roadmap excerpts, bug entries, executed test
  commands with exit codes) is inspectable in the collapsed card.
- **Cancellation + history (AIQ-6E):** `aiq_verification_cancel` flips a
  per-run flag checked between stages; records persist to
  `verification-records.jsonl` (bounded reads) and `aiq_verification_history`
  returns the latest record per run id across sessions.
- **Reuse:** the report appends through history.append_once (idempotent ids)
  and the transcript event channel — no parallel task manager, no parallel
  chat, no separate evidence store.

### Tests
Rust (`aiq_verify.rs` units): allowlist tightness, workspace-script mapping,
relevance-bounded discovery, bug matching, the full status matrix (never
upgrade suite pass → verified; blocked; inconclusive; cancelled) and the
cancel registry. In-sandbox: tsc clean; UI suite below. Owner-side:
`cargo test`; a live `/verify` run in the app.

---

## AIQ-7 Controlled repair workflow (2026-12-28)

Phase AIQ-7 (v4.4.0). Diagnosis ≠ permission to modify; a proposal card
authorizes ONLY its listed changes; a clean patch is never a success claim.

### What was implemented (`aiq_repair.rs` + 4 commands + engine loop)
- **Propose (`aiq_repair_propose`):** validated (title required; file scope
  AND test list REQUIRED — an empty list is an unbounded authorization and is
  refused on BOTH sides; traversal paths in the file scope are dropped; lists
  bounded 24 files / 6 tests), persisted (`repair-proposals.jsonl`, latest
  record per id), card appended to the requesting conversation.
- **Approve / decline (`aiq_repair_approve` / `_decline`):** record the
  decision (`awaiting → approved/declined`), re-emit the card with the new
  state. Approval AUTHORIZES the scoped changes but executes nothing itself —
  the changes go through the normal agent flow.
- **Evidence-derived outcomes:** after a verification run executes commands,
  every APPROVED repair whose declared test list overlaps the executed set
  gets an honest outcome card: all green → `fixed_unverified` (with the
  explicit "green suite does not prove end-to-end behavior" note), any red →
  `failed`, cancelled run → `blocked`. `fixed_verified` is never produced by
  the engine — it requires evidence the engine does not have. The outcome
  card lists the executed suites and their exit codes as evidence.
- **Traceability:** proposal → files → tests → verification run → outcome,
  all persisted (proposal store + verification records + transcript entries).

### Tests
Rust (`aiq_repair.rs`): validation matrix (scope/tests/title/traversal),
outcome derivation never upgrades status, overlap matching. Existing UI
repair tests 7/7 executed here. Owner-side: `cargo test`, a live
propose → approve → verify → outcome loop in the app.
