// Contract for the rebuilt Files activity bar and the two settings scopes.
//
// The behaviour these tests protect: no two rail controls share an action, the
// collapse control only owns panel visibility, the selected activity survives a
// collapse, and the rail's gear opens Editor Settings rather than Application
// Settings.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const fileTree = readFileSync(new URL("../src/components/FileTree.tsx", import.meta.url), "utf8");
const editorSettings = readFileSync(new URL("../src/components/EditorSettingsDialog.tsx", import.meta.url), "utf8");
const sidebar = readFileSync(new URL("../src/components/Sidebar.tsx", import.meta.url), "utf8");
const workspaceCss = readFileSync(new URL("../src/workspace.css", import.meta.url), "utf8");
const stylesCss = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const globalMenu = readFileSync(new URL("../src/components/GlobalContextMenu.tsx", import.meta.url), "utf8");

test("the activity bar is one toolbar with a stable, vertical order", () => {
  assert.match(fileTree, /class="fw-rail" role="toolbar" aria-orientation="vertical" aria-label="Editor activity bar"/);
  const order = [
    'class="fw-rail-btn fw-rail-expand"',
    'id="explorer"',
    'id="search"',
    'id="scm"',
    'id="extensions"',
    'class="fw-rail-btn fw-rail-settings"',
  ].map((needle) => fileTree.indexOf(needle));
  assert.ok(order.every((index) => index > 0), "every control exists");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "collapse, activities, then settings at the bottom");
});

test("collapse owns only panel visibility and never changes the selected activity", () => {
  assert.match(fileTree, /aria-expanded=\{show\}[\s\S]*?onClick=\{\(\) => showExplorer\(!show\)\}/);
  // The collapse handler must not mention the section setter.
  const collapse = /onClick=\{\(\) => showExplorer\(!show\)\}/.exec(fileTree);
  assert.ok(collapse, "collapse handler");
  assert.doesNotMatch(collapse[0], /setSection/);

  // Activity selection opens the panel and sets the section; collapsing later
  // only flips `show`, so the section survives.
  assert.match(fileTree, /const openSection = \(next: ActivitySection\) => \{\s*setSection\(next\);\s*setShow\(true\);\s*\};/);
  assert.match(fileTree, /const \[section, setSection\] = useState<ActivitySection>\("explorer"\)/);
});

test("each activity has its own action and its own accessible name", () => {
  for (const id of ["explorer", "search", "scm", "extensions"]) {
    assert.match(fileTree, new RegExp(`<RailActivity id="${id}"`), `${id} is an activity`);
  }
  assert.match(fileTree, /onSelect=\{\(\) => openSection\("explorer"\)\}/);
  assert.match(fileTree, /onSelect=\{\(\) => openSection\("search"\)\}/);
  assert.match(fileTree, /onSelect=\{\(\) => openSection\("scm"\)\}/);
  // Extensions reuses the existing Tools/skills surface instead of inventing one.
  assert.match(fileTree, /id="extensions"[^>]*onSelect=\{\(\) => setState\(\{ view: "marketplace" \}\)\}/);
  assert.match(fileTree, /aria-label=\{props\.label\}/, "every rail button is named");
  assert.match(fileTree, /title=\{props\.label\}/, "every rail button has a tooltip");
});

test("the Source Control badge is a real count, not a decoration", () => {
  assert.match(fileTree, /const changeCount = Object\.keys\(agentChanged\)\.length;/);
  assert.match(fileTree, /id="scm"[^>]*badge=\{changeCount\}/);
  assert.match(fileTree, /props\.badge \? <span class="fw-rail-badge"/);
});

test("the rail gear opens Editor Settings, never the application dialog", () => {
  assert.match(fileTree, /onClick=\{\(\) => setEditorSettingsOpen\(true\)\}/);
  assert.match(fileTree, /<EditorSettingsDialog open=\{editorSettingsOpen\}/);
  const gear = /class="fw-rail-btn fw-rail-settings"[\s\S]*?<\/button>/.exec(fileTree);
  assert.ok(gear);
  assert.doesNotMatch(gear[0], /settingsOpen: true/, "the editor rail must not open Application Settings");
});

test("Editor Settings persists editor-scoped preferences through the settings command", () => {
  assert.match(editorSettings, /title="Editor Settings"/);
  assert.match(editorSettings, /cmd\.settingsSet\(next\)/);
  assert.match(editorSettings, /const next: Settings = \{ \.\.\.s\.settings, editor: normalizeEditorSettings\(draft\) \}/);
  assert.match(editorSettings, /Files workspace only/);
  assert.match(editorSettings, /Application-wide settings/);
  // It must not switch the app to the global Settings dialog.
  assert.doesNotMatch(editorSettings, /settingsOpen: true/);
  for (const name of ["Font size", "Word wrap", "Line numbers", "Explorer panel open"]) {
    assert.match(editorSettings, new RegExp(name.split(" ")[0]), `${name} is an editor preference`);
  }
});

test("the active activity, hover and focus treatments are styled and restrained", () => {
  // v2.8.2: the active accent outlines the whole button (inset ring); the
  // old 2px bar painted outside the row is gone, per the owner's rule that
  // accent marks belong to the entire border everywhere.
  assert.match(workspaceCss, /#app \.fw-rail-btn\.active \{ background: var\(--v-mint\); color: var\(--v-ink\); box-shadow: inset 0 0 0 1px var\(--v-accent\); \}/);
  assert.doesNotMatch(workspaceCss, /#app \.fw-rail-btn\.active::before/);
  assert.match(workspaceCss, /#app \.fw-rail-btn:focus-visible \{ outline: 2px solid var\(--v-accent\); outline-offset: 2px; \}/);
  assert.match(workspaceCss, /#app \.fw-rail-btn:hover \{ background: var\(--v-surface\)/);
  assert.match(workspaceCss, /#app \.fw-rail \{[\s\S]*?flex: 0 0 44px;[\s\S]*?width: 44px;/);
  assert.match(workspaceCss, /@media \(prefers-reduced-motion: reduce\) \{\s*#app \.fw-rail-btn \{ transition: none; \}/);
  assert.match(workspaceCss, /#app \.fw-rail-spacer \{ flex: 1 1 auto;/, "settings is anchored, not stretched");
});

test("the activity rail and the explorer panel are siblings, so they cannot overlap", () => {
  assert.match(workspaceCss, /#app \.fw-explorer-panel \{[\s\S]*?flex: 1 1 auto;[\s\S]*?min-width: 0;/);
  assert.match(fileTree, /<div class="fw-explorer-panel" id="fw-explorer-panel">/);
});

test("Windows auto-hide navigation is platform-gated and physically slides away", () => {
  assert.match(sidebar, /const autoHide = usesAutoHideNavigation\(\);/);
  assert.match(sidebar, /mayAutoHideNav/);
  assert.match(sidebar, /rail-edge/);
  assert.match(sidebar, /rail-autohide/);
  // A negative margin slides the rail out and gives its column back to the
  // shell, so the workspace expands instead of keeping a 72px gap.
  assert.match(workspaceCss, /#app \.sidebar\.rail-autohide\.rail-hidden \{\s*margin-left: -72px;\s*pointer-events: none;/);
  assert.match(workspaceCss, /transition: margin-left 200ms var\(--motion-ease\)/);
  // Auto-hide must not be decided by a breakpoint.
  assert.doesNotMatch(sidebar, /matchMedia\([^)]*\)[\s\S]{0,80}autoHide/);
});

test("the header and footer follow one shared navigation offset", () => {
  // The rail owns the offset on #app; the fixed footer reads the same variable
  // instead of hardcoding its own 72px copy.
  assert.match(workspaceCss, /#app \{ --nav-offset: 72px; \}/);
  assert.match(workspaceCss, /#app\[data-nav-hidden="true"\] \{ --nav-offset: 0px; \}/);
  assert.match(workspaceCss, /#app \.status-bar \{[\s\S]*?left: var\(--nav-offset\);/);
  assert.match(sidebar, /root\.dataset\.navHidden = autoHide && !revealed \? "true" : "false";/);
  assert.match(sidebar, /asideRef\.current\?\.closest\("#app"\)/, "the signal goes to the app root the stylesheet targets");
});

test("the reveal edge keeps the rail open while the pointer is parked on it", () => {
  assert.match(sidebar, /onPointerEnter=\{\(\) => \{ setHovering\(true\); reveal\(\); \}\}/);
  assert.match(sidebar, /onPointerLeave=\{\(\) => setHovering\(false\)\}/);
});

test("the mobile bottom navigation is gated by the runtime OS, not the viewport", () => {
  // The app root publishes the detected OS for the stylesheet.
  assert.match(globalMenu, /data-platform=\{platformOs\(\)\}/);
  assert.match(globalMenu, /import \{ isDesktopPlatform, platformOs \} from "\.\.\/platform"/);

  // The floating bottom bar only applies to mobile builds.
  assert.match(stylesCss, /#app\[data-platform="android"\] \.sidebar,/);
  assert.match(stylesCss, /#app\[data-platform="ios"\] \.sidebar \{/);
  assert.match(stylesCss, /#app\[data-platform="android"\],\s*#app\[data-platform="ios"\] \{ display: block; \}/);

  // The old width-only bottom bar must not return: a narrow Windows window
  // keeps the desktop rail and the flex shell.
  assert.doesNotMatch(stylesCss, /@media \(max-width: 767px\) \{\s*body \{ overflow: hidden; \}\s*#app \{ display: block; \}/);
  assert.doesNotMatch(stylesCss, /@media \(max-width: 767px\) \{\s*body \{ overflow: hidden; \}\s*\.sidebar \{/);
});
