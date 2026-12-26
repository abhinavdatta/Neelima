# Neelima verification report — 2026-12-22T13:33:27.639Z

**Verdict: FAIL** · app version 2.4.0

PASS 7 · FAIL 1 · SKIPPED 0 · BLOCKED 2 · NOT RUN 2

Environment: node v24.16.0, win32

| Check | State | Duration | Evidence |
|---|---|---|---|
| TypeScript build (tsc --noEmit) (build-typescript) | PASS | 2719 ms | C:\Users\abhi0\Desktop\New folder\zodecpy\docs\verification\evidence\build-typescript-1797946192097.log |
| UI test suite (node --test, jsdom) (tests-ui) | FAIL | 46955 ms | C:\Users\abhi0\Desktop\New folder\zodecpy\docs\verification\evidence\tests-ui-1797946239053.log |
| Adapter runtime suites (tests-adapters) | PASS | 30312 ms | C:\Users\abhi0\Desktop\New folder\zodecpy\docs\verification\evidence\tests-adapters-1797946269369.log |
| Browser extension suites (tests-extension) | PASS | 5340 ms | C:\Users\abhi0\Desktop\New folder\zodecpy\docs\verification\evidence\tests-extension-1797946274712.log |
| Rust unit/integration tests (cargo test) (tests-rust) | PASS | 129410 ms | C:\Users\abhi0\Desktop\New folder\zodecpy\docs\verification\evidence\tests-rust-1797946404358.log |
| Generated changelog data is fresh (changelog-data) | PASS | 666 ms | C:\Users\abhi0\Desktop\New folder\zodecpy\docs\verification\evidence\changelog-data-1797946405025.log |
| Installer legal copies are current (legal-installer) | PASS | 637 ms | C:\Users\abhi0\Desktop\New folder\zodecpy\docs\verification\evidence\legal-installer-1797946405663.log |
| Legal licence inventory regeneration check (legal-inventory) | PASS | 1596 ms | C:\Users\abhi0\Desktop\New folder\zodecpy\docs\verification\evidence\legal-inventory-1797946407357.log |
| Browser smoke test (Playwright) (browser-playwright) | BLOCKED | — | — |
| Screenshot capture and visual regression comparison (Playwright) (visual-regression) | BLOCKED | — | — |
| Native desktop application testing (native-desktop) | NOT RUN | — | — |
| Live AI provider communication (providers-live) | NOT RUN | — | — |

## UI test suite (node --test, jsdom) (tests-ui) — FAIL

```
✔ mixed claims keep a failed entry inside the unverified list (0.2822ms)
✔ mentions with no recorded operations become Unverified (0.5662ms)
✔ ordinary system text is not a verdict (0.321ms)
✔ duplicate claims are de-duplicated without changing order (0.354ms)
✔ a near-miss prefix is not accepted (1.7153ms)
✔ the report keeps the canonical check order and fills missing checks as NOT RUN (8.0466ms)
✔ the summary counts every state and the verdict rules are honest (0.8996ms)
✔ failures carry evidence and the diagnosis prompt names them (0.5549ms)
✔ bad runner output is rejected instead of written into the report (11.06ms)
✔ markdown rendering is deterministic and carries the state table (7.38ms)
✔ history lines are compact JSON with the run verdict (0.4719ms)
✔ startup resolution of the first workspace is not a switch (7.6319ms)
✔ re-selecting the same workspace keeps the task view (0.3268ms)
✔ a different workspace invalidates the displayed task (0.207ms)
✔ the cleared patch drops the task association but not the draft (1.0333ms)
ℹ tests 755
ℹ suites 0
ℹ pass 754
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 45723.4846

✖ failing tests:

test at ui\tests\editorContext-composer-jsdom.test.js:797:1
✖ a failed continuation keeps the draft and the chips (3242.3221ms)
  Error: condition not met within 3000ms: chip added — AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value:
  
    assert.ok(q("[data-prompt-skill]"))
  
      at until (file:///C:/Users/abhi0/Desktop/New%20folder/zodecpy/ui/tests/editorContext-composer-jsdom.test.js:125:9)
      at async file:///C:/Users/abhi0/Desktop/New%20folder/zodecpy/ui/tests/editorContext-composer-jsdom.test.js:809:5
      at async withDom (file:///C:/Users/abhi0/Desktop/New%20folder/zodecpy/ui/tests/editorContext-composer-jsdom.test.js:144:5)
      at async TestContext.<anonymous> (file:///C:/Users/abhi0/Desktop/New%20folder/zodecpy/ui/tests/editorContext-composer-jsdom.test.js:799:3)
      at async Test.run (node:internal/test_runner/test:1313:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:897:7)
npm notice run test:ui
npm notice run node --test ui/tests/chatMarkdown.test.js ui/tests/rich-engine-jsdom.test.js ui/tests/changelog-data.test.js ui/tests/release-history-jsdom.test.js ui/tests/chatText.test.js ui/tests/capsule-attachments-jsdom.test.js ui/tests/chat-jsdom.test.js ui/tests/composer-menu-keyboard-jsdom.test.js ui/tests/focus-trap.test.js ui/tests/boot-gate.test.js ui/tests/boot-failure-jsdom.test.js ui/tests/provider-status.test.js ui/tests/provider-wait-card.test.js ui/tests/context-preview.test.js ui/tests/refreshedPalette.test.js ui/tests/themeStyle.test.js ui/tests/context-picker.test.js ui/tests/attachments.test.js ui/tests/agent-state.test.js ui/tests/file-edit.test.js ui/tests/uiPrimitives.test.js ui/tests/tabs-jsdom.test.js ui/tests/tasks-search-jsdom.test.js ui/tests/approval-lifecycle.test.js ui/tests/verdict.test.js ui/tests/approvalSummary.test.js ui/tests/approval-announcements.test.js ui/tests/focus-restore-jsdom.test.js ui/tests/editorSetup.test.js ui/tests/editorHost-jsdom.test.js ui/tests/editorTabs.test.js ui/tests/editorTabs-jsdom.test.js ui/tests/savePipeline-jsdom.test.js ui/tests/fileTree.test.js ui/tests/fileTree-jsdom.test.js ui/tests/previewCache.test.js ui/tests/splitPane.test.js ui/tests/settings-jsdom.test.js ui/tests/data-logs-jsdom.test.js ui/tests/error-help-jsdom.test.js ui/tests/skills-model.test.js ui/tests/skills-install-origin-jsdom.test.js ui/tests/skill-editor-jsdom.test.js ui/tests/skill-author-jsdom.test.js ui/tests/skill-author-web-jsdom.test.js ui/tests/authoring-web.test.js ui/tests/terminalDock.test.js ui/tests/shell.test.js ui/tests/shell-jsdom.test.js ui/tests/statusBar.test.js ui/tests/task-manager.test.js ui/tests/fileMenu.test.js ui/tests/workspace-switch.test.js ui/tests/mode-state.test.js ui/tests/agentChanges.test.js ui/tests/terminal.test.js ui/tests/terminal-jsdom.test.js ui/tests/terminalTheme.test.js ui/tests/terminal-focus-css.test.js ui/tests/interaction-states-css.test.js ui/tests/motion-css.test.js ui/tests/motion-system-css.test.js ui/tests/projectSearch.test.js ui/tests/editorSettings.test.js ui/tests/navAutoHide.test.js ui/tests/navAutoHide-jsdom.test.js ui/tests/aurora-css.test.js ui/tests/activityRail.test.js ui/tests/platform.test.js ui/tests/motion-system-jsdom.test.js ui/tests/developer-access.test.js ui/tests/context-menu-bounds.test.js ui/tests/developer-diagnostics.test.js ui/tests/toast-css.test.js ui/tests/executionHistory.test.js ui/tests/executionHistory-jsdom.test.js ui/tests/editorContext.test.js ui/tests/editorContext-composer-jsdom.test.js ui/tests/editorContext-selection-jsdom.test.js ui/tests/splash-state.test.js ui/tests/legal-jsdom.test.js ui/tests/legal-inventory.test.js ui/tests/mode-header-css.test.js ui/tests/study-data.test.js ui/tests/study-mobile.test.js ui/tests/study-context-menu.test.js ui/tests/conversation-lifecycle-jsdom.test.js ui/tests/checkpoints-pane-jsdom.test.js ui/tests/audit-repairs-regression.test.js ui/tests/verification-report.test.js ui/tests/live-coding.test.js
```

## Browser smoke test (Playwright) (browser-playwright) — BLOCKED

```
Playwright is not installed in this environment; the jsdom suites cover the DOM contract instead
```

## Screenshot capture and visual regression comparison (Playwright) (visual-regression) — BLOCKED

```
Playwright is not installed in this environment; the jsdom suites cover the DOM contract instead
```

## Native desktop application testing (native-desktop) — NOT RUN

```
manual native acceptance checklist outstanding
```

## Live AI provider communication (providers-live) — NOT RUN

```
requires credentials and connectivity; never assumed by the engine
```

## AI diagnosis prompt (paste into the connected model)

```
You are diagnosing a Neelima verification run. For each failing check below,
identify the most likely root cause from the evidence, name the affected files
if the evidence points at them, and propose the smallest reliable fix.
Environment: node v24.16.0, win32.
## UI test suite (node --test, jsdom) (tests-ui) — FAIL
Exit code: 1
Output tail:
```
✔ mixed claims keep a failed entry inside the unverified list (0.2822ms)
✔ mentions with no recorded operations become Unverified (0.5662ms)
✔ ordinary system text is not a verdict (0.321ms)
✔ duplicate claims are de-duplicated without changing order (0.354ms)
✔ a near-miss prefix is not accepted (1.7153ms)
✔ the report keeps the canonical check order and fills missing checks as NOT RUN (8.0466ms)
✔ the summary counts every state and the verdict rules are honest (0.8996ms)
✔ failures carry evidence and the diagnosis prompt names them (0.5549ms)
✔ bad runner output is rejected instead of written into the report (11.06ms)
✔ markdown rendering is deterministic and carries the state table (7.38ms)
✔ history lines are compact JSON with the run verdict (0.4719ms)
✔ startup resolution of the first workspace is not a switch (7.6319ms)
✔ re-selecting the same workspace keeps the task view (0.3268ms)
✔ a different workspace invalidates the displayed task (0.207ms)
✔ the cleared patch drops the task association but not the draft (1.0333ms)
ℹ tests 755
ℹ suites 0
ℹ pass 754
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 45723.4846

✖ failing tests:

test at ui\tests\editorContext-composer-jsdom.test.js:797:1
✖ a failed continuation keeps the draft and the chips (3242.3221ms)
  Error: condition not met within 3000ms: chip added — AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value:
  
    assert.ok(q("[data-prompt-skill]"))
  
      at until (file:///C:/Users/abhi0/Desktop/New%20folder/zodecpy/ui/tests/editorContext-composer-jsdom.test.js:125:9)
      at async file:///C:/Users/abhi0/Desktop/New%20folder/zodecpy/ui/tests/editorContext-composer-jsdom.test.js:809:5
      at async withDom (file:///C:/Users/abhi0/Desktop/New%20folder/zodecpy/ui/tests/editorContext-composer-jsdom.test.js:144:5)
      at async TestContext.<anonymous> (file:///C:/Users/abhi0/Desktop/New%20folder/zodecpy/ui/tests/editorContext-composer-jsdom.test.js:799:3)
      at async Test.run (node:internal/test_runner/test:1313:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:897:7)
npm notice run test:ui
npm notice run node --test ui/tests/chatMarkdown.test.js ui/tests/rich-engine-jsdom.test.js ui/tests/changelog-data.test.js ui/tests/release-history-jsdom.test.js ui/tests/chatText.test.js ui/tests/capsule-attachments-jsdom.test.js ui/tests/chat-jsdom.test.js ui/tests/composer-menu-keyboard-jsdom.test.js ui/tests/focus-trap.test.js ui/tests/boot-gate.test.js ui/tests/boot-failure-jsdom.test.js ui/tests/provider-status.test.js ui/tests/provider-wait-card.test.js ui/tests/context-preview.test.js ui/tests/refreshedPalette.test.js ui/tests/themeStyle.test.js ui/tests/context-picker.test.js ui/tests/attachments.test.js ui/tests/agent-state.test.js ui/tests/file-edit.test.js ui/tests/uiPrimitives.test.js ui/tests/tabs-jsdom.test.js ui/tests/tasks-search-jsdom.test.js ui/tests/approval-lifecycle.test.js ui/tests/verdict.test.js ui/tests/approvalSummary.test.js ui/tests/approval-announcements.test.js ui/tests/focus-restore-jsdom.test.js ui/tests/editorSetup.test.js ui/tests/editorHost-jsdom.test.js ui/tests/editorTabs.test.js ui/tests/editorTabs-jsdom.test.js ui/tests/savePipeline-jsdom.test.js ui/tests/fileTree.test.js ui/tests/fileTree-jsdom.test.js ui/tests/previewCache.test.js ui/tests/splitPane.test.js ui/tests/settings-jsdom.test.js ui/tests/data-logs-jsdom.test.js ui/tests/error-help-jsdom.test.js ui/tests/skills-model.test.js ui/tests/skills-install-origin-jsdom.test.js ui/tests/skill-editor-jsdom.test.js ui/tests/skill-author-jsdom.test.js ui/tests/skill-author-web-jsdom.test.js ui/tests/authoring-web.test.js ui/tests/terminalDock.test.js ui/tests/shell.test.js ui/tests/shell-jsdom.test.js ui/tests/statusBar.test.js ui/tests/task-manager.test.js ui/tests/fileMenu.test.js ui/tests/workspace-switch.test.js ui/tests/mode-state.test.js ui/tests/agentChanges.test.js ui/tests/terminal.test.js ui/tests/terminal-jsdom.test.js ui/tests/terminalTheme.test.js ui/tests/terminal-focus-css.test.js ui/tests/interaction-states-css.test.js ui/tests/motion-css.test.js ui/tests/motion-system-css.test.js ui/tests/projectSearch.test.js ui/tests/editorSettings.test.js ui/tests/navAutoHide.test.js ui/tests/navAutoHide-jsdom.test.js ui/tests/aurora-css.test.js ui/tests/activityRail.test.js ui/tests/platform.test.js ui/tests/motion-system-jsdom.test.js ui/tests/developer-access.test.js ui/tests/context-menu-bounds.test.js ui/tests/developer-diagnostics.test.js ui/tests/toast-css.test.js ui/tests/executionHistory.test.js ui/tests/executionHistory-jsdom.test.js ui/tests/editorContext.test.js ui/tests/editorContext-composer-jsdom.test.js ui/tests/editorContext-selection-jsdom.test.js ui/tests/splash-state.test.js ui/tests/legal-jsdom.test.js ui/tests/legal-inventory.test.js ui/tests/mode-header-css.test.js ui/tests/study-data.test.js ui/tests/study-mobile.test.js ui/tests/study-context-menu.test.js ui/tests/conversation-lifecycle-jsdom.test.js ui/tests/checkpoints-pane-jsdom.test.js ui/tests/audit-repairs-regression.test.js ui/tests/verification-report.test.js ui/tests/live-coding.test.js
```
```
