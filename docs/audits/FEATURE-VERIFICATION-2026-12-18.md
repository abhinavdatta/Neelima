# Neelima — Feature Verification Report

**Date:** 2026-12-18
**Application version:** 0.8.5
**Owner:** Abhinav Datta
**Baseline:** `main` at `ac23d2d` plus uncommitted Study left-navigation changes
**Scope:** Automated checks, source inspection, and a static Study layout check of the current working tree.

**Classification labels used below:**

- **Verified** — proven by an executed command, test, or direct source inspection in this pass.
- **Partially verified** — some evidence exists, but a required runtime or manual check was not done.
- **Unverified** — not proven in this environment.
- **Blocked** — cannot be completed without an external decision, target, or environment.

---

## 1. Executive summary

The automated checks pass:

| Check | Result | Status |
| --- | --- | --- |
| `npm run test:ui` | 683 passed, 0 failed | Verified |
| Extra UI tests not in `test:ui` | 26 passed, 0 failed | Verified |
| `npm run test:adapters` | 81 passed, 0 failed | Verified |
| `npm run test:extension` | 25 passed, 0 failed | Verified |
| `npm run test:rust` | 695 passed, 0 failed | Verified |
| `npm --prefix ui run build` | exit 0 | Verified |
| `cargo check --workspace` | exit 0, 2 warnings in `spike` | Verified |
| `npm run legal:check` | exit 0 | Verified |
| `npm run installer:legal:check` | exit 0 | Verified |

**Total executed automated tests:** 1,510 passed, 0 failed.

This is strong code-level evidence, but it is **not** a full manual acceptance of the running desktop app. The live Tauri window, real provider accounts, real document imports, native installer flow, and mobile devices were not run in this pass. Those items are listed in §4.

---

## 2. Commands run

```text
npm run test:ui
node --test ui/tests/api-providers-jsdom.test.js ui/tests/project-row-theme-css.test.js ui/tests/study-formats.test.js ui/tests/study-workspace.test.js
npm run test:adapters
npm run test:extension
npm run test:rust
npm --prefix ui run build
cargo check --workspace
npm run legal:check
npm run installer:legal:check
```

### 2.1 Test-script coverage finding

`ui/tests/` contains 85 test files. The default `test:ui` script lists 81 of them. These four files are not in the default script:

- `ui/tests/api-providers-jsdom.test.js`
- `ui/tests/project-row-theme-css.test.js`
- `ui/tests/study-formats.test.js`
- `ui/tests/study-workspace.test.js`

They were run separately and passed (26 tests). **Recommendation:** add them to `test:ui` so the default command covers every UI test file.

### 2.2 Rust test wrapper

`npm run test:rust` passed 695 tests. The wrapper adds the Windows manifest needed by the lib test binary. Running `cargo test --lib` directly can fail at load time with `STATUS_ENTRYPOINT_NOT_FOUND`; use the wrapper.

### 2.3 Build warnings

`cargo check --workspace` passed with two unused-variable warnings in `spike/src-tauri/src/main.rs`. They are non-blocking and outside the main app.

---

## 3. Feature verification matrix

### 3.1 Coding Mode

| Feature area | Evidence | Status | Notes |
| --- | --- | --- | --- |
| Boot, splash and mode selection | `boot-gate`, `boot-failure-jsdom`, `splash-state`, `mode-state`, `mode-header-css`, `shell` tests | Verified | Native startup window not manually run. |
| Workspace and project management | `workspace-switch`, `fileTree`, `shell`, Rust workspace tests | Verified | Native folder picker and Explorer action not run. |
| Chat, composer and Markdown | `chatMarkdown`, `chatText`, `chat-jsdom`, `composer-menu-keyboard-jsdom`, `capsule-attachments-jsdom`, `attachments` | Verified | Live model reply not run. |
| Pasted images and attachments | `capsule-attachments-jsdom`, `attachments`, `chat-jsdom` | Verified | Real clipboard paste not run. |
| Context picker, preview and editor context | `context-picker`, `context-preview`, `editorContext*`, `editorContext-composer-jsdom`, `editorContext-selection-jsdom` | Verified | Real editor selection not run. |
| API providers and local models | `api-providers-jsdom`, `provider-status`, `provider-wait-card`, Rust provider tests | Verified | No real API key or local model call was made. |
| Browser provider and browser bridge | `test:adapters` (81), `test:extension` (25), Rust `browser_bridge_test`, `action_bridge_e2e` | Verified | Real browser sign-in and extension install not run. |
| Agent loop, approvals and full access | `approval-lifecycle`, `approval-announcements`, `approvalSummary`, `agent-state`, `agentChanges`, Rust `agent_loop_e2e`, `full_access_trace`, `full_access_ui_smoke` | Verified | Live agent task not run. |
| File edits, diffs and verdicts | `file-edit`, `verdict`, `agentChanges`, `savePipeline-jsdom` | Verified | Real disk write not run. |
| File tree, editor tabs and groups | `fileTree*`, `editorTabs*`, `tabs-jsdom`, `editorSetup`, `editorHost-jsdom`, `editorSettings` | Verified | Native editor interaction not run. |
| Tab hover previews and overflow | `editorTabs*`, `tabs-jsdom` | Verified | Visual hover not manually checked. |
| Split pane and preview cache | `splitPane`, `previewCache` | Verified | Native resize not run. |
| Project search and file menu | `projectSearch`, `fileMenu` | Verified | Native search not run. |
| Terminal and terminal dock | `terminal*`, `terminalDock`, `terminalTheme`, `terminal-focus-css` | Verified | Real PTY session not run. |
| Tasks, task manager and execution history | `tasks-search-jsdom`, `task-manager`, `executionHistory*`, Rust history tests | Verified | Native process monitor not run. |
| Checkpoints | Rust checkpoint tests, source inspection | Verified | Native restore not run. |
| Skills, marketplace and automations | `skills-model`, `skills-install-origin-jsdom`, `skill-editor-jsdom`, `skill-author-jsdom`, `skill-author-web-jsdom`, `authoring-web`, Rust skill tests | Verified | Live skill install/authoring not run. |
| Settings and appearance | `settings-jsdom`, `refreshedPalette`, `themeStyle`, `aurora-css`, `motion*`, `interaction-states-css`, `toast-css`, `project-row-theme-css` | Verified | Full visual theme matrix not manually inspected. |
| Accessibility, focus and motion | `focus-trap`, `focus-restore-jsdom`, `interaction-states-css`, `motion-css`, `motion-system-css`, `motion-system-jsdom` | Verified | Screen-reader and forced-colors manual checks not run. |
| Developer Mode and diagnostics | `developer-access`, `developer-diagnostics`, source inspection | Verified | Live diagnostics and frame sampling not run. |
| Console logs and reports | `developer-diagnostics`, source inspection | Verified | Real report export not run. |
| Legal and open-source inventory | `legal-inventory`, `legal-jsdom`, `legal:check`, `installer:legal:check` | Verified | Legal documents remain drafts pending review. |
| Navigation rail, auto-hide and collapse | `navAutoHide*`, `activityRail`, `shell*`, `context-menu-bounds` | Verified | Native Windows auto-hide not run. |
| Global context menu and Task Manager entry | `context-menu-bounds`, `task-manager`, source inspection | Verified | Native right-click not run. |

### 3.2 Study Mode

| Feature area | Evidence | Status | Notes |
| --- | --- | --- | --- |
| Subjects, materials, cards and sessions | `study-data` (23), `study-context-menu`, `study-mobile` | Verified | Native restart persistence not run. |
| Focus timer and statistics | `study-data`, `study-mobile` | Verified | Real clock/background behavior not run. |
| Multi-format import and parsing | `study-formats` (10), `study-workspace`, `study-context-menu` | Verified | Real files were not imported into the running app. |
| PDF reader, text layer and page fit | `study-workspace`, `study-context-menu`, `PdfReader` source | Verified | Real PDF runtime not run. |
| Document tabs and per-tab view state | `study-workspace`, `study-context-menu` | Verified | Native tab interaction not run. |
| Selection-based AI context | `study-context-menu` (8), `studySelection` pure tests | Verified | Live provider answer not run. |
| Page, slide, sheet and range selection | `study-context-menu`, `study-workspace` | Verified | Real workbook/PDF selection not run. |
| Ask, Stop and provider selection | `study-mobile`, `study-context-menu`, Rust `ui_study_ask` / `ui_study_stop` source | Verified | No real provider call was made. |
| Browser chat in Study | `study-mobile`, `study-context-menu` | Verified | Real browser sign-in not run. |
| Practice and spaced repetition | `study-data`, `study-mobile`, `study-context-menu` | Verified | Native practice round not run. |
| Notes, details, related and search | `study-context-menu`, `study-mobile`, `study-workspace` | Verified | Native UI not manually checked. |
| Study context menus | `study-context-menu` (8) | Verified | Covers subject, document, card, chat, session, viewer and message menus. |
| Mobile Study layout | `study-mobile` (10), `platform` | Partially verified | Code and tests pass; no Android/iOS target or device run. |
| Left navigation hide/show and left-click menu | `study-context-menu`, `study-workspace`, static CSS check at 1675 × 940 | Verified | Static harness checked; live Tauri window not viewed. |
| Study three-panel layout | `study-workspace`, static CSS check at 1675 × 940 | Verified | Static harness checked; live Tauri window not viewed. |

### 3.3 Installer and packaging

| Feature area | Evidence | Status | Notes |
| --- | --- | --- | --- |
| Stage 5A assets, template, legal links, shortcut options and uninstall wording | `installer:legal:check`, `docs/design-system/INSTALLER_DESIGN.md`, `INSTALLER_GUIDELINES.md`, source inspection | Partially verified | Legal copies are current and source/docs were inspected. Installer was not rebuilt or run in this pass. |
| Native Windows install, upgrade and uninstall | None in this pass | Unverified | Needs a Windows 11 manual run. |
| WebView2 bootstrap and UAC | None in this pass | Unverified | Needs a Windows 11 manual run. |
| Legal documents | `legal:check`, `docs/legal/*` | Blocked for final publication | Documents are drafts pending legal review. |

### 3.4 Security and isolation

| Feature area | Evidence | Status | Notes |
| --- | --- | --- | --- |
| Tauri ACL and command coverage | Rust `acl_coverage`, `ui_command_acl` | Verified | Source and tests inspected. |
| Mode gating and Study isolation | Rust `ui_command_acl`, `session_mode` tests, source inspection | Verified | Native mode switch not manually run. |
| Path confinement and approval rules | Rust `full_access_trace`, `full_access_ui_smoke`, `agent_loop_e2e` | Verified | Live filesystem task not run. |
| Browser bridge and native host contract | Rust `browser_bridge_test`, `action_bridge_e2e`, `native_host_contract_doc`, extension tests | Verified | Real browser extension install not run. |
| No telemetry and local-only storage | Source inspection, legal/privacy docs | Verified | No network audit was run in this pass. |

---

## 4. Unverified or blocked items

These items were **not** verified in this pass:

1. **Live Tauri desktop app.** The app was not launched and clicked through in this pass. Browser preview cannot run Tauri APIs, so the Study layout check used a static harness with production CSS.
2. **Real AI providers.** No real API key, local Ollama/LM Studio model, or signed-in browser chat was used.
3. **Real document imports.** PDF, DOCX, PPTX, XLSX, ODS, ODP, ODT, RTF, CSV and image files were tested with fixtures, not imported into the running app.
4. **Native installer flow.** Fresh install, upgrade, UAC, shortcut creation, WebView2 bootstrap, launch and uninstall were not run.
5. **Mobile targets.** No Android or iOS target exists in the tree, and no device run was done.
6. **macOS and Linux.** No build or runtime check was done on those platforms.
7. **Manual visual matrix.** Light, Dark, Pure dark, System, Custom and Refreshed palettes were not manually inspected on every screen.
8. **Accessibility manual checks.** Screen-reader, forced-colors and reduced-motion behavior were checked by tests and CSS inspection, not by a manual assistive-technology run.
9. **Legal approval.** Privacy and Terms documents are still drafts.
10. **Uncommitted work.** The Study left-navigation changes are in the working tree and not committed or pushed. `hello-neelima.html` remains untracked.

---

## 5. Recommendations

1. Add the four missing UI test files to `package.json` `test:ui` so the default suite covers all 85 UI test files.
2. Run a Windows 11 manual acceptance pass for the desktop app: launch, mode switch, workspace open, chat, file edit, terminal, Study import, PDF read, practice, timer, restart persistence and left-navigation hide/show.
3. Run one real provider check for each supported path: API provider, local model and browser chat.
4. Import one real file of each Study format and confirm rendering, search, selection context and deletion.
5. Rebuild and manually test the Stage 5A installer: fresh install, upgrade, shortcuts, WebView2 bootstrap and uninstall with and without data deletion.
6. Keep mobile Study marked as code-complete but runtime-unverified until Android/iOS targets and device runs exist.
7. Review and approve the draft legal documents before publishing them as final terms.
8. Clean up the two unused-variable warnings in `spike/src-tauri/src/main.rs` in a separate scoped change.

---

## 6. Final status

**Automated verification:** passed.
**Build verification:** passed.
**Rust workspace check:** passed with two non-blocking warnings.
**Manual native verification:** not completed in this pass.
**Overall:** the current working tree is healthy at the code and automated-test level. Full feature acceptance still needs the manual native, provider, document and installer checks listed in §4.
