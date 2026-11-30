# Consolidated phase record

This file preserves the complete source records below in chronological/document order. The original root paths remain as short links to this consolidated record.

---

## Source record: PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md

# Phase 3Q-1 — Current UI Design Audit and 3Q-2 Redesign Specification

Neelima · local-first desktop coding agent (Tauri v2 · Rust · Preact · TypeScript)

- Date: 2026-11-08
- Branch `fix/vite-security` · HEAD `320a322` · 0 staged · 43 modified tracked files · 118 untracked entries
- Audit type: **analysis only**. No source file, stylesheet, component, dependency or setting was changed.
  The one application instance used for evidence ran on the separately identified acceptance build
  (`com.neelima.cp10acceptance`), never the shipping profile.

This document supersedes the *workspace-related* sections of `docs/PHASE3Q-1-UI-UX-AUDIT.md` (2026-11-04).
That audit is accurate for the shell, chat, composer, settings and dialogs, but it was written before Phase 3P
CP2–CP10 landed: it describes a textarea editor, no diff gate, no tabs and no execution history. Those surfaces
have since been rebuilt and are re-audited here from the live application. The 2026-11-04 document remains the
historical record and is not edited.

**Revision R1 — 2026-11-08 (user feedback).** The visual direction is approved; this revision changes the
emphasis, not the identity. The user's finding is that the Files surface does not communicate what can be done
with a file, so §7 was rewritten around a code-verified interaction audit instead of a layout sketch, §10 now
puts the file workflow first, and §12 lists the decisions that audit surfaced. This revision is analysis only:
no source, stylesheet, component or dependency was touched.

---

## 1. Method and evidence

**Live captures (current code).** The real debug build was rebuilt with the acceptance config, launched with a
dedicated WebView2 profile and a test-only CDP port, pointed at a disposable workspace under the OS temp root
(9 files, 2 nested directories), and driven through each surface. Every capture asserted its DOM state before
the screenshot; the assertions are stored in `.tmp/3q1-audit/walkthrough.json`.

| File | State asserted | Size |
| --- | --- | --- |
| `.tmp/3q1-audit/01-home.png` | `.welcome` present, heading text, composer present, no modal | 90 KB |
| `.tmp/3q1-audit/02-files-tree.png` | `.filetree` present, 7 rows, row names, header buttons | 37 KB |
| `.tmp/3q1-audit/03-file-preview.png` | `.file-preview` open, title/meta text, action buttons | 69 KB |
| `.tmp/3q1-audit/04-editor-tabs.png` | 1 `.editor-tab`, 1 `.cm-editor`, footer text, action classes | 65 KB |
| `.tmp/3q1-audit/05-terminal.png` | `.terminal-drawer`, 1 `.xterm` | 68 KB |
| `.tmp/3q1-audit/06-settings.png` | `.modal` open, six settings tabs, title | 89 KB |
| `.tmp/3q1-audit/07-automations-history.png` | `[data-testid="execution-history"]` present, empty-session text | 74 KB |

**Measured in the running app** (CDP `getBoundingClientRect` / `getComputedStyle`):
viewport 1123 × 702 CSS px at the default window size (captures are 1412 × 893 at 1.25 device pixel ratio);
rail 72 px; main panel 1027 px wide at x=84; terminal drawer 962 × 151 at (117, 534).

**Static inspection:** `ui/src/styles.css` (1,525 lines), all 21 components, `App.tsx`, `store.ts`, `theme.ts`,
`editorTabs.ts`, `editorHost.ts`, `executionHistory.ts`, `fileEdit.ts`, `editorContext.ts`, `tauri.ts`.

**Prior evidence retained:** `docs/screenshots/3q1-*.png` (2026-11-04, valid for shell/chat/settings/dialogs;
stale for the workspace), `.tmp/cp10-gui/` (Phase 3P acceptance).

**Limitations of this evidence:** CDP captures are pixel-accurate but no human visual review was performed;
toasts were not captured (6 s auto-dismiss, as in the 2026-11-04 audit); light theme was not re-captured;
streaming and running-task states were not exercised (no provider task was started); Windows only.

---

## 2. Current UI inventory (facts)

**Shell.** `#app` → `.sidebar` (72 px icon rail: logo, new project, provider, search, tools, history; settings at
the bottom) + `.window-shell` → `.titlebar` (assistant selector + context label + terminal/min/max/close) →
`.main-panel` (radius 24, inset from window edges) → `.content`. A `.window-move-strip` sits top-centre at all
times. Rail popovers (`.rail-popover`, 272 px) overlay the content without a scrim.

**Views** (`State.view`): `chat`, `task` (read-only history), `files`, `provider`, `automations`, `marketplace`,
`search`. Chat and task share `Chat` + `Composer`; `files` renders `FileTree` (which itself contains the editor
modal, the tab bar and the preview); `automations` renders live agent state, command output, `ExecutionHistory`
and checkpoint controls; `settingsOpen` overlays `SettingsModal` with six tabs.

**Chat.** User bubbles, assistant text as one plain `<div>`, `<details>` tool cards (status dot, tool, id, risk
chip, status label, duration, exit, action id, args JSON sliced to 400 chars, output sliced to 4,000),
approval card (per-item Approve/Reject then a global Submit), bridge-approval card, provider-wait card,
stream tail preview, relay card, system/done/error rows.

**Coding workspace.** Fixed 720 px explorer (header: share / refresh / collapse; honest `loading`, `empty`,
`error` + `Retry`, truncation notice; ARIA `tree` with roving focus), then a centred modal for the document:
preview (`<pre>`, 920 px max, paging for large files) or editor (CodeMirror 6, one instance per open document,
multi-tab bar with dirty dots, footer status `N lines · N bytes · saved|unsaved draft · saving writes after you
review the diff`), actions `Review & save` (`.btn-yes`), `Close all` (`.btn-no`), close icon. Saving opens
`DiffModal` (`@codemirror/merge`) which is the only path to `ui_file_save`.

**Terminal.** `.terminal-drawer` flex child of the content column, `clamp(150px, 28vh, 280px)`, xterm.js over the
Rust PTY, header with title, workspace name, status (`Live`/`Connecting`/error + retry), close.

**Execution history.** Inside Automations, rendered as `.card` blocks; rows are `<details>` with tool, call id,
path, status, duration, exit, and expanded args/output.

**Settings.** Modal, left nav (six tabs, arrow-key navigation), content max 700 px, footer with
saved/unsaved indicator, Cancel and Save.

---

## 3. Defects (each with evidence)

Severity: High = damages a core workflow or trust signal; Medium = visible quality/usability cost;
Low = polish. "Observed" means seen in the live capture or measured; "Source" means read in code.

### 3.1 Coding workspace (the redesign's centre of gravity)

| ID | Defect | Evidence | Severity |
| --- | --- | --- | --- |
| W-1 | **The primary action is unstyled.** `.btn-yes` is used twice in components and has **zero** CSS rules; `.btn-no` has 4. So `Review & save` / `Apply change` render as bare text while the secondary `Close all` / `Cancel` renders as a filled pill. The deliberate, diff-gated commit is the least button-like control on screen. | Observed `04-editor-tabs.png`, `03-file-preview.png`; Source `styles.css` (0 matches), `components/*.tsx` (2 uses) | High |
| W-2 | **The workspace wastes the desktop.** The explorer is a fixed 720 px column; the other ~307 px of the content area is empty. Opening a file covers that column with a centred modal instead of occupying the space. Measured: main panel 1027 px, tree 720 px, modal `min(920px, 92vw)`. | Observed `02`, `03`, `04`; measured | High |
| W-3 | **No file-type iconography, no filter, no breadcrumb.** The header holds only refresh and collapse. Directories and files differ only by font weight and colour. There is no workspace search box, no path context beyond indent, no new-file action. | Observed `02-files-tree.png`; Source `FileTree.tsx` `ft-head` | Medium-High |
| W-4 | **Developer copy in a user surface.** The preview header prints `115 bytes · workspace-relative path`; the editor header duplicates the path twice (`src/app.ts` then `app.ts · src`). | Observed `03`, `04` | Low-Medium |
| W-5 | **No line numbers, no find, no wrap control** in the editor (`lineNumbers: false` measured). CodeMirror is mounted with syntax highlighting only. | Observed `04`; measured | Medium |
| W-6 | **Action cluster has no reading order.** In the preview, `Edit` and the close `×` stack in two rows at the top right, separated from the document meta; in the editor, `Review & save` sits alone in the header while `Close all` sits in a pill below it. | Observed `03`, `04` | Medium |
| W-7 | **Diff has no pane identity.** `DiffModal` renders MergeView with no "On disk" / "Proposed" captions, so the two sides must be inferred. | Source `DiffModal.tsx`; prior capture `docs/screenshots/3q1-08d-diff-modal.png` | High |
| W-8 | **Terminal drawer is visually detached.** Full-width black band, square corners against a 24 px rounded shell, no drag handle, fixed `clamp()` height, and it consumes the content column rather than docking under the workspace. | Observed `05`, `07`; measured 962 × 151 | Medium |
| W-9 | **A single click opens a modal; there is no selection step.** Row click calls `toggle()`, which fetches `ui_file_preview` and covers the tree. `onDblClick`, `onContextMenu` and any selection-only path do not exist in the component. | Source `FileTree.tsx` `toggle()`/`onClick`; greps for `onDblClick`/`onContextMenu` = 0; observed `03-file-preview.png` | High |
| W-10 | **The only selected-row styling is invisible in practice.** `.ft-row-selected` is applied to the previewed file, but the preview modal covers it, so the tree never shows what is selected. | Source `FileTree.tsx:745`, `styles.css:310`; observed `02` vs `03` | High |
| W-11 | **No way to act on a file from the tree.** The header share control targets the active editor document, so "use this file in chat" requires opening the editor first and is undiscoverable from Files. | Source `FileTree.tsx:510` `shareEditorWithAgent()` | Medium-High |
| W-12 | **Rows have no action vocabulary.** No type icons, no context menu, no hover-affordance beyond a background tint, and folders/files differ only by weight — filenames read as static labels. | Observed `02-files-tree.png` | Medium-High |

### 3.2 Chat and approval

| ID | Defect | Evidence | Severity |
| --- | --- | --- | --- |
| C-1 | **Assistant replies are plain text.** No markdown, no code blocks, no lists; inline backticks appear literally; no copy control anywhere. For a coding agent this is the single largest usability gap. | Source `Chat.tsx` `<div class="msg-text">{e.text}</div>`; no markdown dependency in `ui/package.json` | High |
| C-2 | **Silent truncation.** Tool args are cut at 400 chars and output at 4,000 with no ellipsis and no expander, inside a `<details>` that already implies completeness. | Source `Chat.tsx` `slice(0, 400)` / `slice(0, 4000)` | Medium |
| C-3 | **Approval card is JSON-first.** Risk chip and tool name are present, but the destructive decision is argued from a 300-char JSON blob; the approve/reject-then-submit sequence is not explained in the UI beyond one dim line. | Source `Chat.tsx ApprovalCard`; prior capture `3q1-31` | Medium |
| C-4 | **Verdict/verification messages are indistinguishable from system chatter** (`sys-row`), although disk verification is the product's trust signal. Unchanged since 2026-11-04. | Source `Chat.tsx`; prior capture `3q1-30` | High |
| C-5 | **Three alert languages.** 14 `window.confirm` call sites across 6 components (Composer ×4, Settings ×3, Sidebar ×2, Marketplace ×2, SkillsPanel ×2, plus FileTree's documented target) coexist with app modals and toasts. | Source grep | High |

### 3.3 Shell and system

| ID | Defect | Evidence | Severity |
| --- | --- | --- | --- |
| S-1 | **No design-token discipline.** One `:root` block declares 8 colour tokens, but the stylesheet contains **699 literal hex colours** and **69 `rgba()` literals** against **127 `var(--…)` uses**; two `:root` blocks exist. Theme switching therefore only covers the parts that happened to be tokenised. | Measured on `styles.css` | High (root cause) |
| S-2 | **No scales.** 20 distinct `border-radius` values (2–28 px plus `50%`/`999px`), 19 distinct `font-size` values (9–38 px), 14 distinct `gap` values (1–14 px). Visual inconsistency is structural, not a matter of taste. | Measured | Medium |
| S-3 | **Nested surfaces.** The explorer is a card inside the main panel; Automations is four `.card` blocks inside the panel; Settings is a nav panel inside a modal inside a blurred backdrop. Three background levels are never justified by information hierarchy. | Observed `02`, `06`, `07`; Source `AutomationsPane.tsx` | Medium |
| S-4 | **Reduced motion is effectively absent.** One `prefers-reduced-motion` rule exists and it only disables the party-mode easter egg; the transcript still runs `scrollIntoView({behavior:"smooth"})` on every entry. | Source `styles.css:1361`, `Chat.tsx` | Medium |
| S-5 | **Rail has no labels**, only tooltips; the active state is a subtle tint. The "Move window" strip is always visible. | Observed `01`–`07`; Source `Sidebar.tsx`, `TitleBar.tsx` | Low |
| S-6 | **Titlebar context is wrong in chat.** It prints the workspace basename whenever `view === "chat"`, including while reading an opened task, where the task title is the useful context. | Source `TitleBar.tsx:22` | Medium |

### 3.4 Settings and secondary screens

| ID | Defect | Evidence | Severity |
| --- | --- | --- | --- |
| T-1 | Settings is structurally sound (nav + 700 px content + footer + arrow keys) and is the best surface in the app; the outstanding issues are form-row wrapping (orphan "Reply timeout (s)" label) and danger actions (`Remove`, `Clear sign-in data`) that look identical to neutral ghost text. | Source `SettingsModal.tsx`; prior captures `3q1-15/16` — **not re-verified today** | Medium |
| T-2 | Appearance preview cards are built from light-theme swatches inside a dark modal; "Light"/"System" read as bright rectangles that compete with the theme name. | Observed `06-settings.png` | Low-Medium |
| T-3 | Execution history rows carry status/duration/exit but no column headers and no filter; the section is a card nested in a card under an `h3` that duplicates the page heading style. | Observed `07`; Source `ExecutionHistory.tsx` | Medium |

### 3.5 Accessibility (source-verified)

| ID | Defect | Severity |
| --- | --- | --- |
| A-1 | Focus styles are per-selector; no single `:focus-visible` token, so colour and offset vary by control. | Medium |
| A-2 | Modals do not trap focus or restore it to the trigger (Settings and preview close on Escape only). | Medium |
| A-3 | Popovers (composer menus, rail panels, task/folder menus) close only by re-clicking their anchor; no Escape, no outside click, no arrow-key navigation (four implementations). | Medium |
| A-4 | Icon-only buttons are mostly labelled (good), but the new editor tab close and tree "share" controls rely on `title` alone in places. | Low |
| A-5 | Toasts have no `aria-live` region. | Medium |
| A-6 | The file tree is genuinely well done (roving focus, `role="tree"`, `aria-busy`, alerts, honest states) and is the model the rest of the app should follow. | — |

---

## 4. Design direction (decisions to approve)

Keep **Material Glass / Material You hierarchy with soft Aero** — the shell, composer and Settings already read
as one family and should stay recognisable.

1. **One surface, then content.** Each region owns one background level. Cards are for genuinely separable
   objects (a message, a diff pane, a settings group), not for wrapping every section.
2. **Chrome recedes.** Borders only where they separate interactive regions; no nested grey panels; no card
   inside a card inside a panel.
3. **Primary actions look primary.** Exactly one filled accent action per surface; destructive actions are
   red and never share styling with neutral actions.
4. **Desktop density.** 26–30 px rows, 12–13 px body text, 4 px spacing grid. No oversized controls, no
   decorative empty space.
5. **Glass is a background treatment, not a foreground one.** Blur stays on the shell and on modal backdrops;
   never behind text that must be read for long.
6. **Motion is feedback.** 120–180 ms, opacity/transform only, disabled under `prefers-reduced-motion`.
7. **Docked over floating.** Explorer, editor and terminal occupy space; dialogs are reserved for decisions
   (diff review, confirmations, settings).

---

## 5. Proposed design tokens (3Q-2 implementation)

Additive to the existing `--theme-*` set so custom themes keep working; `theme.ts` validation must be extended
deliberately (see §11, K-9).

**Colour** (dark defaults; light overrides mirror the 2026-11-04 palette):

```
--surface-0   #17191f   app background / canvas
--surface-1   #1d2027   panels (rail, explorer, editor, terminal)
--surface-2   #242730   raised rows, inputs, code blocks
--surface-3   #2d303a   popovers, menus, hovered raised rows
--line-1      #2b2f3a   hairline separators (replace most borders)
--line-2      #3b3f4b   focus-adjacent / selected outlines
--text-1      #eceef4   primary
--text-2      #a2a8b6   secondary (7.37:1 on surface-0 — already measured)
--text-3      #767d8d   tertiary, metadata
--accent      #5966d8   primary action, selection
--accent-hover #6b78ea
--accent-ink  #ffffff   text on accent
--ok          #3f9d6d   verified / success
--warn        #c8923c   timeout, cancelled, stale
--danger      #d05a5a   destructive, failed
--focus       #8b96ff   focus ring (2 px, 2 px offset)
```

**Typography.** Replace 19 sizes with 7 steps: `11 / 12 / 13 / 14 / 16 / 20 / 28`. Body 13, metadata 11–12,
section title 16, page title 20, hero 28. Line height 1.35 (dense), 1.5 (prose). Mono: Cascadia Mono 12 for
code and terminal. One UI family (Inter → Segoe UI fallback) everywhere; no per-component font overrides.

**Spacing.** 4 px base with a 2 px hairline exception: `2 / 4 / 6 / 8 / 12 / 16 / 20 / 24 / 32`
(`--space-1…9`). Row padding 6×10, panel padding 12–16, section gap 16–24.

**Radii.** Five values only: `6` (chips, small controls), `8` (inputs, buttons), `12` (cards, popovers),
`16` (panels, modals), `999` (pills). The current 20 values collapse into these.

**Elevation.** `--shadow-1` popover, `--shadow-2` modal, `--shadow-3` window shell; `--inset` for pressed
states. No other shadows.

**Borders.** `--line-1` 1 px default; no border on cards that sit directly on `--surface-0`.

**Motion.** `--dur-fast 120ms`, `--dur-base 180ms`, `--ease cubic-bezier(.2,.6,.3,1)`; all transitions use the
tokens; `@media (prefers-reduced-motion: reduce)` zeroes them globally (not just the easter egg).

**Focus.** One ring: `outline: 2px solid var(--focus); outline-offset: 2px`.

---

## 6. Reusable component inventory (3Q-2 builds these; nothing else)

| Primitive | Variants | Replaces |
| --- | --- | --- |
| `Button` | primary, secondary, ghost, danger, link; sizes sm/md | `.btn-ok`, `.btn-no`, `.btn-yes` (new), `.ghost`, `.link`, ad-hoc pills |
| `IconButton` | plain, danger; requires `aria-label` | icon-only buttons across rail/tree/titlebar |
| `Field` | label + control grid, hint, error | settings/providers/model forms |
| `Panel` | surface level 0/1/2, optional header | nested card wrappers |
| `Card` | flat, interactive | Automations blocks, history rows |
| `Tabs` | underline, pill | editor tabs, settings nav (keep current ARIA) |
| `Popover`/`Menu` | anchored, keyboard-complete | 4 bespoke popovers |
| `Dialog` | dialog, confirm (danger), focus trap | `.modal`, `window.confirm` ×14 |
| `Toast` | info/warn/error, `aria-live` | `.toast` |
| `StatusChip` | ok/warn/danger/muted + dot | risk chips, exec status, tree markers |
| `EmptyState` | icon, title, body, action | search (model), tree, marketplace, history |
| `Skeleton`/`Spinner` | inline, block | "Opening…", "Loading workspace…", terminal connect |
| `SplitPane` | resizable, persisted widths | explorer/editor, terminal dock height |

Integration: plain Preact function components in `ui/src/components/ui/`, class names consumed from
`styles.css`, no CSS-in-JS, no new runtime dependency. `store.ts` stays the single state container.

**Inventory scope (clarified 2026-11-08, review follow-up).** This table is the inventory for all of 3Q-2, not for
3Q-2a alone. `Tabs` shipped in 3Q-2a (extracted from the editor's inline strip, which is its first real consumer).
`SplitPane` is deferred to 3Q-2b because it has **no consumer** in 3Q-2a — nothing in the current codebase has a
resizer — and building it earlier would be an unused abstraction.

---

## 7. File manager: interaction audit and revised specification

This section replaces the earlier layout-first draft. The user's feedback was that Files does not communicate what
can be done with a file; that is an interaction defect, so the audit below is about behaviour, not styling.

### 7.1 What the rows actually do today (code-verified)

| Gesture | Current behaviour | Evidence |
| --- | --- | --- |
| Single click, file | If the file is not yet open: fetch `ui_file_preview` and **open the preview modal over the tree**. If it is already open as a document: activate its tab. | `FileTree.tsx` `toggle()` (`!node.dir` branch), live `03-file-preview.png` |
| Single click, folder | Expand/collapse, lazy-loading children on first open. | `toggle()` (dir branch) |
| Double click, file | **No handler.** `onDblClick` does not exist in the component, so the second click repeats the preview fetch (or re-activates the tab). It has no distinct meaning. | grep: 0 `onDblClick` in `FileTree.tsx` |
| Right click | **No handler.** `onContextMenu` does not exist anywhere in the workspace UI. | grep: 0 `onContextMenu` |
| `Enter` / `Space` | Routed through `treeKeyAction` → `toggle`, i.e. exactly the same as a click: preview modal for files, fold for folders. | `onTreeKeyDown` (line 364) |
| Arrow keys / Home / End | Roving focus between visible rows; `→`/`←` fold and focus. This part works well. | `onTreeKeyDown`, `fileTree.ts` |
| Selected row | `.ft-row-selected` (`rgba(79,109,255,.14)`) **is** applied to the previewed file — but the preview modal is open on top of it, so the selection is never visible while browsing. | `FileTree.tsx:745`, `styles.css:310` |
| Hover | `.ft-row:hover` background. | `styles.css:309` |
| Focus | `.ft-row:focus-visible` 2 px outline. | `styles.css:311` |
| Share with chat | Header button shares the **active editor document** (CP9 capture of the current draft), not a selected row. It is meaningless until a document is open in the editor. | `FileTree.tsx:510`, `shareEditorWithAgent()` |

**Conclusion.** The interface is not gated by missing capability — it is gated by a single modal. There is exactly
one action available on a file (preview), it is delivered as a blocking overlay, and it hides the only selection
feedback that exists. That is why filenames read as labels: nothing changes at the moment of the click except that
the page is covered. Double-click, right-click, explicit selection and "use this file in chat" are genuinely absent,
not merely unstyled.

### 7.2 Supported vs missing actions (must not promise what the backend cannot do)

| Action | Backend | UI today | Decision |
| --- | --- | --- | --- |
| Preview / read | `ui_file_preview` (paged), `ui_file_text` | Modal | **Keep capability, move into a docked pane** |
| Open in editor | `ui_file_text` + tab store | Only via `Edit` inside the modal | **First-class: double-click / Enter** |
| Edit + save | `ui_file_save` with mandatory `expected_original`, DiffModal gate | Yes | **Preserve exactly** |
| Share with chat | CP9 capture (current draft or selection, JSON-framed) | Header button, editor only | **Add for the selected file**; text source must be stated (see Q4) |
| Select without opening | UI state only | Conflated with preview | **Build a real selection** |
| Copy path | Frontend clipboard | None | **Add** (no backend needed) |
| Reveal in Explorer | `ui_workspace_open_in_explorer` — **workspace root only** | Workspace-level | Do not offer per-file reveal until a Rust command exists |
| Rename file (F2) | **No command** | None | **Out of scope**; future work needing a new confined Rust command + tests |
| Delete file | **No command** | None | **Out of scope**, same reason |
| New file / new folder | **No command** | None | **Out of scope**, same reason |
| Drag and drop | No destination semantics | None | Omit |

The command surface is `ui_tree`, `ui_file_preview`, `ui_file_text`, `ui_file_save` only. Any menu that offers
rename, delete or create would be a promise the application cannot keep, so the 3Q-2 menu contains only the actions
above that exist.

### 7.3 Interaction contract (revised)

| Gesture | New behaviour |
| --- | --- |
| Single click | Select the row (visible immediately, no overlay) and load its preview into the editor pane's **preview state**. |
| Double click | Open the file in an editor tab (focus it if already open). |
| `Enter` | Open in editor. |
| `Space` | Toggle preview for the selected row without opening a tab. |
| `↑ ↓` | Move selection (and preview, debounced). |
| `→` | Expand folder. It never opens a file. |
| `←` | Collapse folder, or move to the parent. It never closes a tab. |
| Right click / `Shift+F10` | Context menu: Open in editor · Preview · Copy relative path · Copy absolute path · Share with chat. Nothing else. |
| Header actions | Filter, Share selected with chat, Refresh, Collapse. |
| Tabs | Click to activate; middle-click or `×` to close; `Ctrl+W` closes the active tab (existing). |

Selection must be visually distinct from hover and from the active tab: selected = accent tint + 2 px accent
left edge; active tab = the file shown in the editor; hover = neutral lift. The three states are deliberately
different because they answer different questions ("what did I click", "what am I editing", "what is under the
cursor").

### 7.4 Layout

```
┌ rail ┬──────────────────────────────────────────────────────────────────────┐
│      │ titlebar: workspace / task · terminal · window                        │
│      ├──────────────────────────────────────────────────────────────────────┤
│      │ ┌ explorer 240–320 ─┐┌ editor ─────────────────────────────────────┐ │
│      │ │ filter…  [＋][⟳] ││ tabs: app.ts ●  math.ts                     │ │
│      │ │ ▾ src            │├──────────────────────────────────────────────┤ │
│      │ │   ▾ lib          ││ CodeMirror (or preview for selected file)     │ │
│      │ │     math.ts      ││                                              │ │
│      │ │   app.ts  ▸      ││                                              │ │
│      │ │ README.md        │├──────────────────────────────────────────────┤ │
│      │ │                  ││ 42 lines · 1.2 KB · saved · save is reviewed │ │
│      │ └──────────────────┘└──────────────────────────────────────────────┘ │
│      │ ┌ terminal dock (resizable) ───────────────────────────────────────┐ │
│      │ │ PowerShell · workspace                     Live            [×]  │ │
│      │ └──────────────────────────────────────────────────────────────────┘ │
└──────┴──────────────────────────────────────────────────────────────────────┘
```

- Explorer `clamp(220px, 22vw, 320px)`, resizable via a 4 px splitter, width persisted.
- Editor fills the remainder; tabs sit **above** it, sharing its surface (no floating bar).
- Preview is a state of the editor pane (read-only), not a modal. A dirty tab **never** blocks or delays previewing
  another file: every tab stays mounted with its draft, cursor and scroll intact, selection only changes what the
  preview shows, and returning to a tab restores its editor state. No draft is ever closed, discarded or
  overwritten by selecting a file.
- Terminal docks beneath the editor only, `clamp(180px, 30vh, 420px)`, drag handle, collapse button.
- At the 900 × 560 minimum window: explorer collapses to icons below 260 px, terminal collapses to its header.

### 7.5 Row anatomy and states

`caret 16` · `file-type icon 16` (seven groups: folder, code, test, doc, data/json, media, other) · `name` ·
`meta` (size) · `dirty dot` · `agent-changed` 2 px left edge. Row height 26 px, indent 14 px per level with a
1 px guide line, one background per tree, no per-row borders.

| State | Treatment |
| --- | --- |
| Default | transparent, `--text-1` name, `--text-3` meta |
| Hover | `--surface-2`, pointer cursor |
| Selected | `--accent` 14% tint + 2 px accent left edge; `aria-selected="true"` |
| Focus (keyboard) | 2 px `--focus` ring, inset offset |
| Active tab's file | accent text weight, no tint (distinguishes "open" from "selected") |
| Agent-changed | accent-tinted left edge + tooltip with the change provenance |
| Unreadable | inline `Couldn't load — retry` in danger colour |
| Disabled | not applicable — no unsupported actions are shown |

### 7.6 Preview pane contents

Header: file name, workspace-relative path, type + size, and the actions **Open in editor**, **Share with chat**,
**Copy path**. Body: read-only syntax-highlighted content for known text types (reuse the CodeMirror host in
read-only mode; do not add a second editor), paged for large files using the existing `ui_file_preview` offsets,
plain monospace for unknown types, and an explicit "binary — preview not available" state instead of mojibake.
Footer: the existing honest line/page indicator.

No modal is opened by browsing. Modals remain for decisions: the diff gate, dirty-close confirmation, and settings.

### 7.7 Discoverability specifics (the actual complaint)

1. Rows must visibly react to hover and selection before anything loads.
2. The editor pane's empty state reads: "Select a file to preview it · Double-click to open it in the editor",
   with the keyboard equivalents. This is the only new copy needed to make the workflow self-explanatory.
3. The explorer header labels its own actions (filter placeholder text, icon tooltips, share button text at wide
   widths) rather than relying on four unlabelled glyphs.
4. `Share with chat` appears both in the pane header and in the row context menu so the connection between a file
   and the composer is explicit; the composer then shows the attachment as it already does for editor context.
5. The tree keeps `aria-selected` and gains `aria-expanded` on folders.

### 7.8 Behaviours that must not change

Preview/read still comes from Rust (`ui_file_preview`/`ui_file_text`), saving still goes only through
`DiffModal` → `ui_file_save` with the exact baseline, tabs keep one CodeMirror instance per document with hidden-
but-mounted inactive documents, drafts survive tab switches and agent writes, the explorer keeps its deterministic
sort, 400-entry cap with an honest notice, loading/empty/error/retry states, stale-response rejection, event-driven
refresh after verified writes, and no polling.

### 7.9 Preview cache and invalidation

Selection-driven reads are debounced (~120 ms) and cached per canonical path for the session. A cached entry is
dropped when any of the following happens, so a preview can never show content older than an event the app
itself observed:

- a successful user save (`ui_file_save` resolved);
- a verified agent write (`file-changed` event that passed verification);
- an explicit explorer refresh;
- a workspace switch (the whole cache is cleared, not just the changed paths).

Nothing is prefetched for collapsed folders, and no cache entry is served after `agentChangeTick` advances for
its path.
## 8. Application-wide layout recommendations

1. **Content widths.** Chat column `max-width: 760px`, centred; composer matches; launcher cards collapse to
   one column below 900 px.
2. **Rail popovers dock** (push the content) at 280 px, or gain a scrim; never overlay readable text (S-*).
3. **Titlebar** shows task title + read-only state in `task` view, workspace name otherwise, and the view name
   only where neither applies.
4. **Automations** becomes one page with a section header and three flat sections (state, live output,
   history) separated by hairlines, not four cards.
5. **Execution history** becomes a table-like list: columns status · tool · path · duration · exit, with a
   filter row, keeping the `<details>` expansion for args/output.
6. **Settings** keeps its skeleton; introduce a fixed label column, 640 px content, and danger styling on
   destructive rows.
7. **Terminal** gains a 32 px header aligned to the grid, a resize handle, and a `Connecting…` state (already
   present in source) before the first byte.

---

## 9. Accessibility and keyboard plan

- Single focus token applied to every interactive element (`:focus-visible`).
- `Dialog` primitive: focus trap, initial focus, restore to trigger, Escape, `aria-modal`.
- `Popover` primitive: Escape, outside click, `ArrowUp/Down`, `Home/End`, `Enter` activate, `Tab` closes.
- File tree: keep the current roving-focus/ARIA model; add `aria-level`, `aria-expanded`, `aria-selected`.
- Toasts: `role="status"` / `aria-live="polite"`; errors `role="alert"`.
- Contrast: re-sample both themes after tokenisation; target ≥ 4.5:1 for body, ≥ 3:1 for large text and
  control borders.
- `prefers-reduced-motion` zeroes all transitions and forces instant scroll.
- Keyboard-only walkthrough at 900×560 (min window) before 3Q acceptance.

---

## 10. Prioritised implementation sequence (revised: selection first)

The order changes after the feedback. File selection, preview and the explorer/editor relationship come first;
home, settings and decorative work wait until that workflow is clear.

### 3Q-2a — Foundation subset (small, no layout change)
Only what the file workspace needs: the token block (§5), `Button`/`IconButton`/`Panel`/`Tabs`/`EmptyState`
primitives, and the missing `.btn-yes` rule (W-1) so `Apply change` reads as the primary action.
No screen is rearranged in this step; captures must show identical geometry with corrected affordances.
*Gate: no literal colours outside the token block; both themes render; existing suites pass.*

**Amended 2026-11-08 (review follow-up):** `SplitPane` moved from 3Q-2a to 3Q-2b. `Tabs` was delivered in 3Q-2a by
extracting the editor's existing strip, so it had a real consumer; `SplitPane` has none until the docked workspace
exists, and a resizer built with nothing to resize would be a placeholder. 3Q-2b therefore owns both the docked
layout and the `SplitPane` primitive that it needs.

### 3Q-2b — Docked file workspace (the milestone)
Explorer/editor split with a persisted width; persistent selection with hover/selected/focus/active states;
inline preview pane; open-in-editor on double-click and Enter; tabs above the editor; row context menu limited to
supported actions; share-with-chat from the pane header; terminal docked with a drag handle.
*Gate: a first-time user can select a file, see it, open it in a tab, edit it, review the diff and share it with
chat without a modal interrupting browsing; keyboard-only path works; K-1…K-11 hold; no measured regression in
tree or editor behaviour.*

### 3Q-3 — App-wide integration (after the workflow is proven)
Chat markdown + verdict card + composer spacing (C-1…C-4), diff pane captions and button hierarchy (W-7),
Automations/history hierarchy (T-3), settings field rows and danger styling (T-1), shell affordances (S-5, S-6),
in-app confirm dialogs (C-5).

### 3Q-4 — Accessibility, motion and acceptance
§9 in full, reduced-motion tokens, contrast re-sample in both themes, keyboard walkthrough at 900 × 560,
screenshot regression against this audit's baseline, and a final measurement pass.

**Explicitly deferred:** rename/delete/new-file (no backend command), per-file reveal, drag and drop, multi-select,
light-theme redesign, and any change to the home screen or settings beyond the items listed in 3Q-3.

## 11. Compatibility constraints (must not regress)

- **K-1** `DiffModal` remains the only path to `ui_file_save`; `expectedOriginal` stays mandatory and exact.
- **K-2** Approval gating, rejection, cancellation and exactly-once execution are untouched by styling work.
- **K-3** Workspace confinement: no frontend filesystem access; all reads/writes through Rust commands.
- **K-4** Explorer correctness: deterministic sort before the 400-entry cap, honest loading/empty/error,
  stale-response rejection, expansion preserved on refresh.
- **K-5** Editor semantics: one CodeMirror instance per document, hidden-but-mounted inactive tabs, drafts and
  cursor preserved across tab and view switches, dirty-close confirmation, no draft loss on agent writes.
- **K-6** Agent-change handling: verified-write events only, session-scoped markers, clean tabs reload, dirty
  drafts preserved, reconcile on mount after a missed event.
- **K-7** Terminal lifecycle: one PTY per drawer, kill on workspace change and window destroy, output cap and
  best-effort ordering unchanged, retry path preserved.
- **K-8** Execution history attribution: task/workspace identity from the transcript, six statuses, observed
  exit codes only.
- **K-9** Theme compatibility: `theme.ts` validates token names, so adding tokens must extend `THEME_TOKENS`
  and the parser together; existing custom themes must keep loading.
- **K-10** Editor-context sharing stays explicit, unsaved-buffer based, JSON-framed inside one user message,
  cleared on workspace/task change.
- **K-11** No polling or filesystem watchers; no new runtime dependency for styling.
- **K-12** Selecting a file in the tree never discards a dirty tab or an unsaved draft; a selection changes what is previewed, not what is open.

---

## 12. Approved decisions (2026-11-08, user review)

| # | Question | Decision |
| --- | --- | --- |
| 1 | Preview placement | Editor-pane state; no permanent side-by-side pane. |
| 2 | Selection read policy | ~120 ms debounce + session cache, with invalidation as specified in §7.9. |
| 3 | Share source | A selected-but-unopened file shares disk text, labelled **On disk**; open documents keep sharing their current draft. |
| 4 | Rename / delete / new file / new folder | Deferred: they require confined Rust commands and their own tests. |
| 5 | Per-file Reveal in Explorer | Deferred until the backend supports it. |
| 6 | `.btn-yes` with no CSS rule | Confirmed bug; fixed in 3Q-2a. |
| 7 | Light theme | Capture before freezing token values; dark and light both verified in 3Q-2a. |
| 8 | Terminal | One session for this milestone; dock height persists, the process does not. |

Additional corrections accepted: right-arrow never opens a file; a dirty tab never blocks previewing another
file; cached previews must be invalidated on save, verified agent write, explicit refresh and workspace change.
## 13. Confirmations

Revision R1 (user feedback) was applied the same day: sections 3, 7, 10 and 12 updated, no other section
rewritten.


- No source, stylesheet, component, dependency or persisted user setting was modified; the shipping
  `com.neelima.app` profile was never opened.
- The disposable fixture workspace lived under the OS temp root and was deleted after capture; the isolated
  acceptance profile remains test-only configuration.
- No commit, push, reset, clean, stash, revert or branch switch.
- Working tree unchanged in code terms: branch `fix/vite-security`, HEAD `320a322`, 0 staged, 43 modified
  tracked files. Only `.tmp/3q1-audit/` evidence and this document were added.

---

## 14. 3Q-2a implementation record (2026-11-08)

Foundation only. No screen was re-laid-out, no file-manager interaction changed, and no chat, Automations or
settings surface was touched. Everything below is either a token/primitives addition or a button-hierarchy fix.

### 14.1 Measurement correction to section 3 (found during 3Q-2a capture)

W-2 and the inventory paragraph said the explorer is **272 px**. That number came from the first `.filetree`
rule in `styles.css`; a later rule, `width: min(100%, 720px)`, is the one that actually applies. Measured in the
running application: `.filetree` = **720 × 591** inside a 1027 px main panel, leaving ~307 px empty to the right.
Both statements are corrected above. The defect itself stands (the workspace still wastes a third of the content
area and the document still opens as a centred modal); only the number was wrong.

### 14.2 Token layer (`ui/src/styles.css`, block "Phase 3Q-2a — design foundation")

Semantic colour is **derived** from the eight themeable `--theme-*` values, so existing custom themes keep
working with no migration:

| Group | Tokens |
| --- | --- |
| Surfaces / lines / text | `--surface-0..3`, `--line-1`, `--line-2`, `--text-1..3`, `--accent`, `--accent-ink`, `--danger`, `--ok`, `--warn` |
| Spacing (4 px base + hairline) | `--space-1..9` (2, 4, 6, 8, 12, 16, 20, 24, 32) |
| Type | `--text-xs..3xl` (11, 12, 13, 14, 16, 20, 28) |
| Radii | `--radius-sm/md/lg/xl/pill` (6, 8, 12, 16, 999) |
| Motion | `--dur-fast` 120 ms, `--dur-base` 180 ms, `--ease-standard` |
| Elevation / focus | `--shadow-1`, `--shadow-2`, `--focus-ring` |

`--text-3` deliberately mirrors `--text-2` until 3Q-2b introduces a true tertiary tone, so no component can
invent a colour. No new themeable token name was added: `theme.ts` still accepts exactly `THEME_TOKENS` (8).

### 14.3 Primitives (`ui/src/uiPrimitives.ts`, `ui/src/components/ui/`)

Class mappings are pure and unit-tested; the components are thin wrappers over **existing** class names so
adoption changes no markup and no geometry.

| Primitive | Variants / props | Emitted classes |
| --- | --- | --- |
| `Button` | `primary`, `secondary`, `ghost`, `danger`, `link` (unknown → `ghost`) | `btn-yes`, `btn-no`, `ghost`, `ghost danger`, `link` |
| `IconButton` | required accessible name | `ghost icon-button` |
| `Panel` | `level` 0/1/2 (clamped) | `panel panel-0..2` |
| `EmptyState` | `title`, `children` | `empty-state` |
| `StatusChip` | `ok`, `warn`, `danger`, `muted` (clamped) | `chip chip-*` |
| `Tabs` | `items`, `active`, `ariaLabel`, `onActivate`, optional `onClose` (no close control when omitted) | `editor-tabs`, `editor-tab[-active|-idle][ -editor-tab-dirty]` |

Adopters: `DiffModal`'s Apply button uses `Button variant="primary"`; the editor tab strip in `FileTree.tsx` now
renders through `Tabs` instead of an inline copy. No other screen was migrated; that belongs to 3Q-2b/3Q-3.

`Tabs` was added in the review follow-up and is a pure extraction: same element types, classes, ARIA, tooltips,
keyboard handling (Enter/Space activate; arrows are still untouched) and dirty marker. Verified two ways — six
jsdom interaction tests, and a rebuilt binary whose dark and light captures are **byte-identical** to the
pre-extraction PNGs, with `.editor-tabs` measuring 918 × 33 and the single tab 78 × 32 in both builds.

### 14.4 Button hierarchy: two defects, not one

**W-1 (`.btn-yes` had no rule) — fixed.** `.btn-yes` now fills with `--accent`, uses `--accent-ink`, keeps the
existing `5px 14px` padding and 8 px radius, brightens on hover, dims to 0.5 when disabled, and takes the shared
focus ring.

**A second defect found while verifying it.** `.btn-no` is declared twice: a dark secondary `#33343b` (~line 275)
and an **unconditional** light one `#f0eef6` (~line 844) that comes later in the file and therefore won in *both*
themes. In dark theme "secondary" rendered as a bright light pill that out-shouted the new filled primary, so
`Review & save` / `Apply change` still did not read as the main action. A scoped
`[data-theme="dark"] .btn-no` restores the dark secondary the file already intended. Colour only — padding,
radius and size untouched.

Measured in the running application (dark, enabled):

| Control | Background | Text | Geometry |
| --- | --- | --- | --- |
| `Review & save` / `Apply change` (primary) | `rgb(89, 102, 216)` | white | `5px 14px`, 8 px radius |
| `Close all` / `Cancel` (secondary) | `rgb(51, 52, 59)` | `rgb(236, 238, 244)` | `5px 14px`, 8 px radius |

Light theme keeps its existing secondary (`rgb(240, 238, 246)` on `rgb(54, 60, 75)`).

`Review & save` is disabled until the draft is dirty (opacity 0.5) — pre-existing behaviour, unchanged: with a
dirty draft it measures opacity 1 and enabled.

### 14.5 Theme compatibility and capture

Capture driver: `.tmp/3q2a/shots.js` over CDP against the isolated acceptance instance
(`.tmp/3q2a/launch.ps1`; identifier `com.neelima.cp10acceptance`, WebView2 profile in the OS temp dir — the
shipping `com.neelima.app` profile is never opened). Every run reloads first, so no run can inherit the other
theme or an open tab.

| Check | Dark | Light |
| --- | --- | --- |
| `data-theme` | `dark` | `light` |
| `--theme-bg` / `--surface-1` | `#17191f` / `#242730` | `#e8e4f5` / `#fff` |
| Sidebar | 72 × 702 | 72 × 702 |
| Main panel | 1027 × 650 @ (84, 40) | 1027 × 650 @ (84, 40) |
| File tree | 720 × 591 | 720 × 591 |
| Preview modal | 920 × 207 | 920 × 207 |
| Diff modal buttons | Apply filled / Cancel dark | Apply filled / Cancel light |
| Reduced motion | `transition-duration` 1e-06 s, media matches | same |

Geometry is identical across themes and identical to the 3Q-1 baseline, so 3Q-2a changed no screen geometry.

Evidence: `.tmp/3q2a/dark-01-home.png`, `dark-02-files.png`, `dark-03-preview.png`, `dark-04-editor.png`,
`dark-04b-editor-dirty.png`, `dark-05-diff.png` and the `light-*` equivalents, plus `dark-report.json` /
`light-report.json` (the raw measurements above).

### 14.6 Custom-theme compatibility

`parseCustomTheme` is unchanged. Tests assert that: a legacy 8-token JSON theme loads and yields exactly
`THEME_TOKENS.length` colours; a partial theme is accepted; an unknown name (`--surface-1`) is still rejected;
CSS `:root { … }` themes behave identically. Because the semantic layer derives from `--theme-*`, a custom theme
restyles the new tokens automatically.

### 14.6b Review follow-up (2026-11-08): primitives, test count, Rust evidence

**`Tabs` and `SplitPane`.** The §6 inventory is for all of 3Q-2; §10 had listed both in 3Q-2a, so the omission was a
real deviation from the approved sequence.

- *Audit first.* The editor tab strip existed only as a local `EditorTabs` function inside `FileTree.tsx`; there was
  no reusable component. No resizer exists anywhere in `ui/src` (`resizer`, `split-pane`, `SplitPane`,
  `drag-handle`: zero matches); `TerminalPanel` only observes browser/`ResizeObserver` resizes, and the explorer
  width is fixed.
- *`Tabs` — implemented in 3Q-2a.* It has a real consumer (`EditorTabs`), so extraction is not an abstraction: the
  primitive emits exactly the previous markup, and `FileTree` now renders through it.
- *`SplitPane` — deferred to 3Q-2b* and removed from the 3Q-2a list in §10. It has no consumer until the docked
  workspace exists; building a resizer with nothing to resize would be the placeholder this review forbids. It is
  the first primitive 3Q-2b builds, alongside its consumer.

**Test-count arithmetic corrected.** 165 → 179 is **+14**, not +13: `ui/tests/uiPrimitives.test.js` contains 14
tests (variant mapping ×2, unknown-variant safety, extra classes, icon buttons, panel clamping, chip clamping,
legacy theme, partial theme, unknown-token rejection, CSS theme, `.btn-yes` rule, dark-secondary override, reduced
motion). The follow-up addition is a separate step: +1 pure tab-class test and +6 jsdom `Tabs` tests, so
179 → **186**. The earlier "+13" wording in §14 and the project log is superseded by this paragraph.

**Rust failure — evidence only, no cause claimed.** What is recorded: (a) the first full `npm run test:rust` exited
101 with one failure, `skills::tests::local_install_update_preserves_edits_and_recovers_failed_staging`, assertion
`install_downloaded(...).is_ok()` at `skills.rs:1129` (`test result: FAILED. 282 passed; 1 failed`); (b) the same
test passed 3/3 when run alone (`cargo test --lib ...`); (c) a full rerun exited 0 with 348 passed, 0 failed. No
Rust code was touched, and the original log is preserved at `.tmp/3q2a/test-rust.log` with the green rerun at
`.tmp/3q2a/test-rust-2.log`. The earlier "ordering-sensitive" description was an inference, not a demonstrated
root cause, and is withdrawn.

### 14.7 Deliberately not done in 3Q-2a

No docked editor, no inline preview pane, no row selection/context menu, no terminal dock/resize, no chat,
Automations or settings redesign, no new dependency, no CSS-in-JS. Rename/delete/new-file/reveal/drag stay
deferred (no backend commands exist). `.btn-ok` has the same double-declaration problem as `.btn-no`; it is left
alone because it is not part of the 3Q-2a hierarchy claim and is recorded for 3Q-3.
---

## 14. 3Q-2b — implementation record (2026-11-08)

### What was implemented

The workspace interaction contract in §7–§9 is now the shipping behaviour of the Files
surface: docked resizable explorer, editor pane, inline preview as an editor-pane state,
tabs that never lose a draft, and a five-action context menu limited to commands the
backend actually has (`ui_tree`, `ui_file_preview`, `ui_file_text`, `ui_file_save`).
The preview modal is gone from ordinary browsing; the diff review and the unsaved-close
confirmation remain modal because they are decisions, not navigation.

### Decisions taken during implementation

1. **Preview is a pane state, not a mode.** Selecting a file while a dirty tab exists
   shows the preview and keeps every document mounted (`doc-editors` is hidden, not
   unmounted), so returning to a tab restores its CodeMirror view untouched.
2. **Selection of an open file activates its tab** rather than previewing a duplicate of
   a file that is already on screen — the title then says `· unsaved draft` or `· saved`.
3. **Cache invalidation restarts a pending selection.** The workspace-tag effect calls
   `invalidateAll()` when a document opens; without a restart, a preview requested in the
   same tick would sit on "Loading preview…" with no read in flight. A genuine workspace
   switch clears the selection first, so another workspace's read is never revived.
4. **Activation reads the store, not the render snapshot.** A click can land before the
   deferred render carrying the newest draft; using `editorState.editorDocs` from the
   closure silently reverted typed text in that window.
5. **Paths are copied, not opened in a system file manager.** "Copy absolute path" uses
   the workspace root's own separator; reveal-in-explorer stays deferred until a backend
   command exists.
6. **The splitter persists on commit, not on every pointer move** (`settingsSet` once per
   gesture; keyboard steps commit immediately), and a stored value is re-clamped on read
   because it may come from a different window size.

### Token/stylesheet note

The only stylesheet defect this milestone exposed was pre-existing and unrelated to the
new tokens: `.file-preview-head > div` (added for the title block) outranked
`.file-preview-actions`, so the preview's actions rendered as a vertical column. The
selector now excludes the action row, and a stylesheet test pins that.

### Evidence

`.tmp/3q2b/` — `evidence.md`, `verify.js` (CDP driver), `setup.js` / `cleanup.js`
(disposable workspace lifecycle), `acceptance-build*.log`, `tauri-debug-build.log`, and
seven dark/light PNGs. Mounted coverage lives in `ui/tests/fileTree-jsdom.test.js`;
pure coverage in `previewCache.test.js`, `splitPane.test.js`, `fileMenu.test.js`.

### Still deferred

Rename/delete/new file-folder, per-file reveal, drag-and-drop, filesystem watchers,
terminal docking and multi-session terminals. The 400-entry listing cap, 2 MiB
approval-gated write limit and share-time snapshots for editor context are unchanged.

### 14.8 Review follow-up (2026-11-09): evidence reconciliation

**Test-count arithmetic.** The authoritative suite is **229/229** after this follow-up
(186 baseline + 38 checkpoint additions + 5 review additions). The checkpoint's 38
break down as: `previewCache.test.js` 13, `splitPane.test.js` 9, `fileMenu.test.js` 6,
**9** mounted cases in `fileTree-jsdom.test.js` (not 8), and 1 in
`uiPrimitives.test.js`. 13 + 9 + 6 + 9 + 1 = 38; 186 + 38 = 224. The earlier "8 mounted
cases" figure under-counted by one and is superseded here; §14's historical wording is
not deleted. `uiPrimitives.test.js` is listed **twice** in the `test:ui` script; Node's
test runner deduplicates the repeated same path, so the file contributes its 16 tests
once, not twice — the suite total is unique tests, not script entries. Raw output:
`.tmp/3q2b-review-followup-ui.log` (229 pass) and
`.tmp/3q2b-review-followup-rust-lib.log` (288 pass).

**Preview invalidation coverage.** The four required paths are now exercised through
the mounted FileTree, each asserting that stale cached content is never displayed:

- successful save → "a successful save invalidates the cached preview, so the saved
  bytes are shown next" (the saved path is read again; the pre-save entry is gone);
- verified agent write → "a verified agent write invalidates the cached preview of
  that path";
- explicit Refresh → "Refresh invalidates cached previews and re-reads the file on
  screen";
- workspace switch → "a workspace switch never shows the previous workspace's cached
  preview".

The failure path is covered too: "a failed preview shows the backend error and is never
cached as content" asserts no body is rendered, the pane is not stranded loading, and a
retry performs a real read.

**Preview edge cases.** Rust (`ui::file_preview_tests`, now 23 tests) covers binary
content (NUL bytes and unsupported extensions), oversized multi-line files (bounded
body, `has_more:true`, a real next page), a single oversized line, unreadable/missing
files (`Could not inspect file`), directories, and workspace escapes. One defect was
fixed: a single line truncated by the reader's 128 KB line cap was reported as
`has_more:false`, i.e. a fragment presented as a complete file. The preview now marks
that page incomplete (`has_more:true`). Save/editor size and confinement checks are
unchanged.

**Terminal docking — deliberately deferred, not omitted.** The original 3Q-2b gate in
§10 listed "terminal docked with a drag handle". The later approved implementation
instruction for this checkpoint explicitly excluded terminal docking and kept terminal
integration for its own checkpoint. That scope decision stands: terminal docking was
deliberately excluded from 3Q-2b; the existing terminal and its lifecycle are
unchanged; no terminal implementation was added in this follow-up; docking/integration
remains deferred to its own checkpoint. §10's original gate wording is left as the
historical plan it was.

**Git state corrected.** Branch `fix/vite-security`, HEAD **06636e0** (`3Q-2b: replace
modal preview ...`), not `320a322` (`main`, the branch point). Before this follow-up's
doc amendments the index had **0 staged entries** (`git diff --cached` empty); the
earlier report's claim of "1,926 staged entries" is not reproducible from the current
repository and is withdrawn. The only modified tracked file was the pre-existing
`PHASE3-LIVE-BRIDGE-LOG.md`, preserved untouched; untracked files were `.tmp/` evidence
and `.tmpclickrail.js`. Nothing was staged, unstaged, committed, pushed, reset,
cleaned, stashed, or branch-switched.

---

## 15. Roadmap reconciliation and canonical sequence (2026-11-09, documentation only)

### 15.1 Authority and historical record

This 2026-11-08 audit is the **planning authority** for checkpoint numbering and
scope. `docs/PHASE3Q-1-UI-UX-AUDIT.md` (2026-11-04) remains the **historical source**
for the findings it records. Its workspace sections remain superseded by §1; its
shell, chat, composer, settings, dialogs and interaction findings remain valid unless
the mapping below says they were delivered. No historical finding is deleted, and no
finding is treated as complete merely because its checkpoint number changed.

This section is additive. The §10 sequence and the §14/§14.8 records above are left
as the historical plans and evidence they were. The canonical sequence below is the
one later checkpoints must follow.

### 15.2 Delivered work (not future checkpoints)

| Item | Status | Evidence |
| --- | --- | --- |
| 3Q-2a foundation | Accepted | §14, §14.6b |
| 3Q-2b docked file workspace | Accepted | §14, §14.8 |
| Terminal docking and integration | Accepted as its own checkpoint | Canonical project log, 2026-11-09 |
| Editor-to-agent context sharing | Delivered in Phase 3P CP9 and extended in 3Q-2b; **not** a new checkpoint | `editorContext.ts`, CP9/3Q-2b tests and records |

### 15.3 Canonical checkpoint sequence

1. **3Q-2a — Foundation:** accepted.
2. **3Q-2b — Docked workspace:** accepted.
3. **Terminal docking:** separate accepted checkpoint.
4. **3Q-3a — Shell and navigation:** next. Rail panels dock only when the window can
   preserve the minimum usable workspace width; otherwise they are scrim-backed
   overlays. Escape/outside-click dismissal, focus management, titlebar context,
   move-strip removal, active-rail labelling and accessibility.
5. **3Q-3b — Chat, diff and transcript surfaces:** New C-1…C-4, W-4/W-7, T-3, and
   the remaining approval/execution transcript presentation.
6. **3Q-3c — Settings and dialogs:** T-1/T-2, **New C-5** adoption, danger styling,
   settings field rows and dialog consistency.
7. **3Q-4 — Accessibility, motion and final acceptance:** the old 3Q-8/3Q-9/3Q-10
   material and §9 in full.

**Explicitly deferred:** W-3 (file type icons/filter/breadcrumb), W-5 (editor line
numbers) and S-1/S-2/S-3 (token literals, scale inconsistency, nested surfaces) remain
open and unassigned until a later checkpoint is approved for them. They are not
silently dropped and must not be described as delivered by 3Q-3.

### 15.4 Disposition of the 2026-11-04 findings

The full mapping is in `docs/PHASE3Q-1-UI-UX-AUDIT.md`, Appendix A. Summary:

- **3Q-3a:** A-1, A-2, A-3, A-7 and S-5/S-6.
- **3Q-3b:** Old B-1…B-7, Old C-4, Old C-5, Old C-6, Old D-1, Old D-3, Old E-3,
  T-3 and W-4/W-7.
- **3Q-3c:** Old A-6, Old C-3, Old F-2…F-6, Old G-1, Old G-3…G-5 and T-1/T-2.

**C-label collision.** The 2026-11-04 audit and this document both use `C-1…C-6` for
different findings, so every mapping must say **Old** or **New**. In particular:
Old C-3 is the fourteen native confirm dialogs (3Q-3c); Old C-4 is composer overflow
(3Q-3b); Old C-5 is the Enter/Shift+Enter hint (3Q-3b); Old C-6 is composer attachment
rows (3Q-3b, a chat-composer surface). New C-1…C-4 are markdown, truncation, approval
JSON and verdict (3Q-3b); **New C-5** is the fourteen native confirm dialogs (3Q-3c).
- **3Q-4:** A-4, H-1…H-4 and S-4.
- **Delivered:** Old A-5, Old C-1, Old D-2, Old D-5, Old E-1 (editor), Old E-2,
  Old E-4, Old E-7, Old E-8, Old E-9, Old E-10, Old F-1, Old F-7, Old H-6 and all
  3Q-2b workspace work already listed in §14.
- **Separately scoped popover infrastructure:** Old C-2, Old G-2 and Old H-5. These
  are not part of 3Q-3a and must not be bundled into it.
- **Deferred:** E-5/E-6 (W-3) and the editor line-number portion of E-1 (W-5).

### 15.5 Approved 3Q-3a decisions (2026-11-09)

| Decision | Approval |
| --- | --- |
| Rail labels | **Option A:** visible labels beneath all rail icons, retaining the 72 px rail; labels hidden on the mobile bottom bar |
| Titlebar task context | Show the opened task's title; do **not** label a continuable task “read only” |
| Move strip | Remove it from the Tauri app; retain the native titlebar drag region |
| Rail panels | Dock and push content at **≥968 px** window width; scrim-backed overlay below 968 px, including 900 px and mobile |
| Shared primitives | **Excluded from 3Q-3a.** No shared app-wide Popover or ConfirmDialog primitive in this checkpoint |

These decisions authorize no implementation by themselves. 3Q-3a still requires its
own bounded implementation instruction and review.

### 15.6 Numbering conflicts resolved

| Old numbering | Canonical disposition |
| --- | --- |
| Old 3Q-2 design system | Split into 3Q-2a/3Q-2b; both accepted |
| Old 3Q-3 shell and navigation | Becomes **3Q-3a** |
| Old 3Q-4 native chat redesign | Becomes **3Q-3b** (with diff/transcript surfaces) |
| Old 3Q-5 coding workspace | Delivered by 3Q-2b/terminal work; W-3/W-5 deferred |
| Old 3Q-6 settings | Becomes **3Q-3c** |
| Old 3Q-7 dialogs and menus | Becomes **3Q-3c**, except shared popover infrastructure, which is separately scoped |
| Old 3Q-8/3Q-9/3Q-10 | Become **3Q-4** |
| Old C-3 / G-1 confirm dialogs | Adopted in **3Q-3c**; the shared ConfirmDialog primitive is separately scoped |
| Old E-3 / W-7 diff captions | **3Q-3b** |
| Old F-2…F-6 settings | **3Q-3c** |

This reconciliation is documentation-only. It changed the two audit documents and the
canonical project log; no source, test, stylesheet, dependency or application state was
modified.

### 15.7 3Q-3a responsive dock rule (2026-11-09)

The original 900 px acceptance case cannot both dock a 280 px panel and preserve the
workspace's minimum usable width. The breakpoint is derived from existing geometry, not
chosen by preference:

| Component | Width |
| --- | --- |
| Rail | 72 px |
| Main-panel horizontal insets (2 × 12 px `--app-inset` + 2 × 24 px `--panel-gutter`) | 72 px |
| File-workspace minimum (`SPLIT_MIN_WIDTH` 220 + 4 px splitter + `EDITOR_MIN_WIDTH` 320) | 544 px |
| Docked rail panel | 280 px |
| **Required window width to dock** | **968 px** |

`72 + 72 + 544 + 280 = 968`. At 900 px without docking, the file workspace has
`900 − 72 − 72 = 756 px`, comfortably above 544. Docking at 900 px would leave only
476 px and force the explorer or editor below its declared minimum.

**Responsive rule:**

- **≥ 968 px:** dock the rail panel and push the main panel; it must not overlay
  readable content.
- **< 968 px:** use the scrim-backed overlay, including the 900×560 minimum window and
  the mobile bottom rail. Do not shrink the workspace below 544 px to make the dock fit.
- Resizing across the breakpoint must switch presentation without losing the open panel
  state, focus ownership or the trigger's `aria-expanded` contract.

**Acceptance cases:**

- **1280×800:** docked panel; main content remains at least 544 px and no horizontal
  overflow appears.
- **900×560:** overlay with scrim; the file workspace retains at least 544 px, and the
  panel is dismissable by Escape, outside click and close.
- **Cross-breakpoint resize:** the panel switches between docked and overlay without
  resetting its content, duplicating it, or stranding focus.


---

## Source record: PHASE3Q-1-UI-UX-AUDIT.md

# PHASE 3Q-1 — Complete Application-Wide UI/UX Audit

Neelima · local-first desktop AI coding agent (Tauri v2 · Rust · Preact · TypeScript)

- Date: 2026-11-04
- Branch: `fix/vite-security` · HEAD `320a322` (unchanged during the audit; no commits, no source modifications)
- Working tree at audit end: same 67 pre-existing modified files plus the new audit artifacts only
  (`docs/PHASE3Q-1-UI-UX-AUDIT.md`, `docs/screenshots/3q1-*.png`, disposable `.tmp/p3q1-*` drivers, project log entry).
- Audit type: **inspection only** — no UI, styling, or backend changes were made.

> **Planning status (2026-11-09):** This document remains the historical source for the
> findings in §3–§5. It is no longer the planning authority for checkpoint numbering.
> `docs/PHASE3Q-1-DESIGN-AUDIT-2026-11-08.md` is the planning authority, and its §15
> defines the canonical sequence. Appendix A maps every finding below to its new
> checkpoint, delivered status, separate task or explicit deferral. Sections 3–6 are
> unchanged historical records.

---

## 1. Method and evidence

GUI inspection was performed against the real running debug build (`target/debug/neelima.exe`, WebView2, CDP port 9230).
Walkthrough automation asserted the visible state before every capture (selector + text assertions logged per shot), so each
screenshot below provably shows what its name claims.

Live captures (all real CDP screenshots of the running app, in `docs/screenshots/`):

Canonical (asserted) series:

| File | State shown |
|---|---|
| `3q1-01b-home-welcome.png` | Home welcome + composer (asserted: no modal, welcome heading present, composer present) |
| `3q1-02b-mode-menu.png` | Composer permission-mode menu open (3 items) — also shows rail popover overlay issue |
| `3q1-03b-provider-menu.png` | Composer provider menu (web adapters, local models, fallback) |
| `3q1-04b-skills-panel.png` | Task-skills picker expanded under the composer |
| `3q1-05b-files-view.png` | Files view, workspace tree |
| `3q1-05c-files-view.png` | Files view on disposable workspace (8 real rows asserted) |
| `3q1-06c-file-preview.png` | File preview modal open (`calculator.py`) |
| `3q1-07c-file-editing.png` | Editing state (textarea editor, footer status line asserted) |
| `3q1-08d-diff-modal.png` | Diff modal open with real draft delta (asserted: title, path, actions; cancelled afterward — nothing written) |
| `3q1-09b-terminal.png` | Terminal drawer open (xterm mounted) |
| `3q1-10b-provider-pane.png` | Provider sign-in pane (ChatGPT profile card) |
| `3q1-11b-automations.png` · `3q1-12b-marketplace.png` · `3q1-12c-marketplace-create.png` | Automations, Marketplace skills + adapter tabs |
| `3q1-13b-search.png` · `3q1-41-search-empty-state.png` | Search list and the true empty state ("No tasks matched … / Clear search") |
| `3q1-14b-settings-appearance.png` · `3q1-15-settings-providers.png` · `3q1-16-settings-models.png` · `3q1-17-settings-skills.png` · `3q1-18-settings-safety.png` · `3q1-19-settings-about.png` · `3q1-40-settings-appearance-tab.png` | All six Settings tabs |
| `3q1-20b-history-panel.png` | Projects/Recent tasks/Checkpoints rail panel |
| `3q1-21b-task-item-menu.png` | Task rename/delete popover |
| `3q1-30-chat-history-task.png` · `3q1-31-chat-tool-card.png` | Chat transcript from history, tool card expanded (verified-write output visible) |
| `3q1-42-light-theme-dom-override.png` | Light theme — **DOM attribute override of the app's own theme system, reverted immediately; not a saved setting** (labeled clearly because it is a render of the real stylesheet, not a persisted configuration) |

Superseded preliminary series (`3q1-01 … 3q1-22`, kept for the record): the first unasserted walkthrough run produced
duplicate frames and two mislabeled states; every one of those states was re-captured in the asserted series. The asserted
files above are the audit evidence; the preliminary ones are not relied upon for any finding.

Source inspection covered all 16 components under `ui/src/components/`, `App.tsx`, `store.ts`, `tauri.ts`, `fileEdit.ts`,
`theme.ts`, `approvalLifecycle.ts`, `types.ts`, and `styles.css` (1,311 lines), plus the relevant Rust command surface in
`src-tauri/src/ui.rs` (workspace/file commands) and `lib.rs` (window setup). The Phase 3O/Phase 3P state comes from
`WORK-LOG-2026-10-19.md` and `PHASE3-LIVE-BRIDGE-LOG.md` (Phase 3P checkpoint 1 to date; CodeMirror document-editor
integration had not yet landed when this audit ran — the coding workspace still uses the preview/textarea flow).

Contrast sampling (computed styles in the running app): theme tokens `--theme-bg #17191f`, `--theme-surface #242730`,
`--theme-raised #2d303a`, `--theme-text #eceef4`, `--theme-muted #a2a8b6`, `--theme-border #3b3f4b`, `--theme-accent #5966d8`;
muted text `rgb(162,168,182)` on main background `rgb(23,25,31)` = **7.37:1** (WCAG AA pass, AAA for large text).

Limitations: toast styling could not be captured in any walk (toasts auto-dismiss in 6 s; the triggered probe did not
surface one during its window) — toasts are assessed from source only. Streaming states need a live task and were not
exercised here (no provider task was started during the audit); they are assessed from source and prior live phases.
Light theme was inspected via the labeled DOM override; a true light-theme settings commit was not made (that would
change persisted user settings). Windows default browser dialogs (`window.confirm`) cannot be captured by CDP.

---

## 2. Design identity assessment (Material Glass + Soft Aero)

**What succeeds.** The core surfaces already express the direction: a soft lavender gradient backdrop under a blurred
glass shell, translucent left rail, soft 10–30 px shadows, 12–16 px radii, restrained indigo accent, and a genuinely
cohesive dark token set (`--theme-*`) that keeps text contrast strong (7.37:1 muted). The welcome hero, provider pane,
search pane, and settings modal read as one family. The composer is one unified glass block (meta row + input row +
chips), which matches the intended identity well.

**Where it fails.** The stylesheet is two design generations layered on top of each other. The file still opens with
`/* Neelima — ZCode-style dark UI */` and ~440 lines of hardcoded dark hex colors, then re-declares `:root` and later
sections with `var(--theme-*)` tokens. The same selectors are styled twice (`rail-button:focus-visible` exists verbatim
twice at lines 498–500; `.modal-head` is styled light `rgba(255,255,255,.96)` in the legacy block and dark in the live
cascade). Components that must re-style themselves for both themes hardcode colors (the marketplace warning banner uses
light-mode yellows inside the dark theme; the light theme keeps a near-black Search button; several buttons inherit no
chrome at all and read as plain text). The result is visually decent today but structurally fragile: any theme or
component change risks a cascade fight, and tokens exist but are not consistently consumed.

**Structural inventory of the system actually in use** (from the live app):
tokens: `--theme-bg/surface/raised/text/muted/border/accent` (7) + content gutter; spacing: ad-hoc (no scale);
typography: system UI + Cascadia Mono; glass: one 24 px blur on the shell, 12 px on modal sticky stripes, 4 px on
preview backdrops; radii: 7/9/12/16 px family; shadows: two hardcoded levels; buttons: five competing styles
(`btn-ok`, `btn-no`, `ghost`, `ghost danger`, `link`) where ghost buttons frequently render as bare text.

---

## 3. Screen-by-screen problem inventory

Severity: **Critical / High / Medium / Low.** Category letters: V visual, U usability, F functional, A accessibility,
C consistency, P performance concern, M missing functionality. Checkpoints refer to the Phase 3Q roadmap in section 6.

### A. Main application shell

| ID | Screen/component | Current condition | Problems | Severity | Recommended improvement | CP |
|---|---|---|---|---|---|---|
| A-1 | Rail popovers (Projects & recent tasks / Workspace tools) | `3q1-02b`, `3q1-30`, `3q1-31` | 272 px popover overlays the content column without a scrim; beginnings of chat messages and search rows continue underneath and are hidden; welcome headline is covered | High | Dock the popover (push the main column, as the file tree does) or add a scrim + refocus behavior | 3Q-3 |
| A-2 | Titlebar context label | `3q1-30` | In an opened task's chat the center label shows the workspace basename, not the open task's title; the "Past task · read only" label defined for `view==='task'` is unreachable in practice (opening a task sets `view:'chat'` with continuation) | Medium | Show the open task title and continue/readonly state in the titlebar | 3Q-3 |
| A-3 | Window-move strip | All screens | A persistent "Move window" strip sits top-center at all times even on the desktop app where window buttons already exist | Low | Render the strip only when native drag region is unavailable | 3Q-3 |
| A-4 | Global shortcut Ctrl+N | `App.tsx` | Hard-coded reset-task shortcut with no visible affordance or settings entry | Low | Document shortcuts in one place; make Ctrl+N status visible in the composer meta | 3Q-8 |
| A-5 | Window sizing | `lib.rs:186` | Default 1280×800, min 900×560 — reasonable | — | None | — |
| A-6 | Settings modal reopen | `3q1-14b` vs `3q1-40` | Reopening Settings restored the About tab in one run and Appearance in another (component stays mounted; `activeTab` survives `return null`) — non-deterministic | Medium | Always reopen on a defined tab (Appearance) or persist the last tab deliberately in config | 3Q-6 |
| A-7 | Rail buttons | All screens | Icon-only navigation; the current view is highlighted subtly; labels exist only as tooltips | Low | Keep icon rail, add a visible name for the active item and longer dwell tooltips | 3Q-3 |

### B. Native chat interface

| ID | Screen/component | Current condition | Problems | Severity | Recommended improvement | CP |
|---|---|---|---|---|---|---|
| B-1 | Assistant messages | `3q1-30/31`, `Chat.tsx Entry` | Reply text renders as a single plain `<div>`: no markdown, no code blocks, no lists, no tables — provider code replies appear as raw paragraphs; inline backticks show as literal characters | High | Add a small markdown renderer (remark/lightweight, lazy) with untrusted-content passthrough rules | 3Q-4 |
| B-2 | Assistant messages | `Chat.tsx` | No copy control anywhere on message blocks; copying a long reply requires manual selection | Medium | Per-message copy button (and per-code-block copy when B-1 lands) | 3Q-4 |
| B-3 | Tool-call cards | `3q1-31` | Args/out JSON truncated to 400/4000 chars with no ellipsis, no expand, no wrap fencing; the truncation is invisible to the user | Medium | Truncate with an explicit "show more" expander; keep verification line prominent | 3Q-4 |
| B-4 | Execution-check verdicts | `3q1-30` | The Phase 3O integrity verdict (the app's headline trust signal) renders as ordinary muted `sys-row` text, indistinguishable from system chatter | High | Dedicated verdict card (status color, code-styled path list, linking to the diff) | 3Q-4 |
| B-5 | Message copy/rhythm | `3q1-30` | System rows, bubbles and blocks use one 14 px gap; long terminal-ish replies have no max read width | Low | Set a comfortable max-width for message blocks and slightly larger rhythm between groups | 3Q-4 |
| B-6 | Error rows | `Chat.tsx error` | Error text-only rows with a 14 px icon; no retry affordance or task link | Low | Error card variant with task context and copy-friendly text | 3Q-4 |
| B-7 | Stream preview | `Chat.tsx StreamPreview` | Live tail only (last 2,400 chars) in a plain `<pre>` — honest and cheap, but the "chars" counter is jargon | Low | Label as "showing live tail" in user language | 3Q-4 |

### C. Chat composer

| ID | Screen/component | Current condition | Problems | Severity | Recommended improvement | CP |
|---|---|---|---|---|---|---|
| C-1 | Composer surface | `3q1-01b` | Unified glass block with meta row, input row, chips — succeeds | — | Preserve | — |
| C-2 | Menus (mode/provider) | `3q1-02b/03b` | The two composer menus have no Escape and no outside-click close; only re-clicking the anchor closes them; no focus trap or arrow-key handling | Medium | Implement a shared popover: Escape/outside/pick closes, arrow keys navigate | 3Q-4/3Q-7 |
| C-3 | Native confirm dialogs | `Composer.send`, `SettingsModal`, `Sidebar`, `FileTree` | Sending skills/attachments to web providers, discarding settings, task deletion, checkpoint restore and full-access switch all use `window.confirm` — a native dialog that cannot be styled, autocompleted, or keyboard-consistent with the app | High | Replace with one in-app confirm dialog component (danger-styled) across all five call sites | 3Q-7 |
| C-4 | Composer overflow | `3q1-04b` | Skills panel/context picker expand below the fold at 1280×800 without any internal scroll; content clipped by window edge | Medium | Give the composer box a bounded max-height with internal scrolling, or auto-collapse panels | 3Q-4 |
| C-5 | Keyboard interaction | `Composer` | Enter sends, Shift+Enter newlines; no visible hint; attachments list is fine; no mic button (per constraint) | Low | Add a subtle Enter/Shift+Enter hint in the meta row | 3Q-4 |
| C-6 | Attachment rows | `3q1-01b` (‑list from source) | Rows show name+status+Remove; statuses are wordy — fine but no progress affordance for extraction | Low | Compact status chips | 3Q-7 |

### D. Agent activity and approval interface

| ID | Screen/component | Current condition | Problems | Severity | Recommended improvement | CP |
|---|---|---|---|---|---|---|
| D-1 | Approval card | `Chat.tsx ApprovalCard` | Truncated JSON args (300 chars), no path highlighting, no language; risk chip colors exist but are small; per-item approve/reject → global submit is safe but the flow's three-step shape is not visually explained | Medium | Show args as path/action summaries with the JSON in an expander; add a one-line "why the extra submit" explainer | 3Q-4 |
| D-2 | Tool cards status | `3q1-31` | Status dot + status word present; good | — | Preserve; align dot colors with the new token set | 3Q-2 |
| D-3 | Bridge approval card | `Chat.tsx` | Browser-extension approval shares the agent approval visuals; correct isolation per lifecycle tests | Low | Add a distinct site-origin header so the two lifecycles are visually separated too | 3Q-4 |
| D-4 | Task progress | `3q1-30` | No visible task progress surface beyond status chips and waiting card's elapsed timer; command output only streams inside tool cards | Medium | Execution/test panel (see E-8) will own this; chat keeps summaries | 3Q-5 |
| D-5 | Stop / Emergency stop | topbar + global hotkey | Present, red, preserved | — | Keep (constraint) | — |

### E. Coding workspace (actual Phase 3P state: explorer + preview/edit + diff gate + terminal)

| ID | Screen/component | Current condition | Problems | Severity | Recommended improvement | CP |
|---|---|---|---|---|---|---|
| E-1 | Editor | `3q1-07c` | Plain `<textarea>`: no syntax highlighting, no line numbers, no wrap option, no find — CodeMirror document editor is the Phase 3P CP2+ plan item recorded in the project log, not yet built when this audit ran | — | Approved plan item; styling must follow 3Q-2 tokens | 3Q-5 |
| E-2 | Preview/edit actions | `3q1-07c` | "Cancel edit" renders as a white pill while "Review & save" renders as bare text — the destructive action has chrome, the primary action has none; inverted affordance | High | Style the diff-gated primary (btn-yes class) distinctly; ensure all action rows have visible buttons | 3Q-2/3Q-5 |
| E-3 | Diff modal | `3q1-08d` | CodeMirror MergeView with no pane labels — users must guess which side is disk vs proposed; no line numbers (currently), no syntax highlight | High | Add "On disk"/"Proposed" pane captions; keep the merge behavior and gate byte-for-byte | 3Q-5 |
| E-4 | Diff modal actions | `3q1-08d` | "Apply change" is text-like while "Cancel" is chromed — primary/destructive inversion again; Apply is the only path to `ui_file_save` and must read as the deliberate primary | High | Same fix as E-2; Apply inherits the in-app confirm styling from C-3 when adopted | 3Q-2/3Q-5 |
| E-5 | File tree | `3q1-05c` | No file-type icons; selected file highlight exists; expansion lazy | Medium | Add a small icon set for dir/code/doc/media; keep lazy loading | 3Q-5 |
| E-6 | File search | Missing | No filter/search input in the tree (spec'd by the user and in the current FileTree implementation absent) | Medium | Workspace-relative filter box in `ft-head` | 3Q-5 |
| E-7 | Agent-refresh | `FileTree` | Tree refreshes only manually; agent-created files appear after manual refresh or view reopen | Medium | One-shot event-driven refresh after approved writes (`transcript`/approval events), no polling | 3Q-5 |
| E-8 | Execution/test panel | Missing | Command output lives inside tool cards only; no execution-history/test output surface in the workspace | Medium | Render existing `command-output`/task events in a workspace bottom panel; no new execution system | 3Q-5 |
| E-9 | Terminal drawer | `3q1-09b` | Drawer opens with the full-height console; at capture there was no visible prompt yet (PTY connected async); close/title fine | Low | Show a connecting state until first output | 3Q-5 |
| E-10 | Workspace scoping | `FileTree`/`DiffModal` | Tree is workspace-scoped and reset on workspace change (verified in source + live in Phase 3P); good | — | Preserve | — |

### F. Settings

| ID | Screen/component | Current condition | Problems | Severity | Recommended improvement | CP |
|---|---|---|---|---|---|---|
| F-1 | Settings nav | `3q1-14b…19` | Six tabs with icons, arrow-key navigation implemented — a genuine strength | — | Preserve | — |
| F-2 | Grouping | `3q1-16` | "Project context" lives inside the "Local models" tab; it applies to web providers too | Medium | Promote context to its own section (or General) when tabs are re-laid | 3Q-6 |
| F-3 | Local models form | `3q1-16` | "Reply timeout (s)" label wraps away from its input into a second line (orphan labels/inputs across the tab; number rows read as three unexplained fields) | Medium | Grid-based settings rows: fixed label column, aligned input column | 3Q-6 |
| F-4 | Danger actions | `3q1-15` | "Remove" and "Clear sign-in data" render identical to neutral "Sign in" ghost text — no red styles, no group separation; irreversible actions look reversible | High | Give danger actions the red treatment + (with C-3) the in-app confirm | 3Q-2/3Q-6 |
| F-5 | Test buttons | `3q1-16` | Local model "Test" disables silently until the draft URL equals the saved URL; the constraint lives only in a tooltip | Low | Inline note when the test is pending-draft-change | 3Q-6 |
| F-6 | Dirty flow | `3q1-40` | Footer shows "All changes saved"/"Unsaved changes" + Cancel + Save; discard uses `window.confirm` (C-3) | Medium | Adopt shared confirm; keep the footer indicator | 3Q-6 |
| F-7 | Appearance tab | `3q1-40` | Five theme cards with previews; custom theme gets a code editor with validation/errors — good | — | Preserve; add hints that previews are indicio of actual palette | 3Q-6 |

### G. Dialogs and secondary interfaces

| ID | Screen/component | Current condition | Problems | Severity | Recommended improvement | CP |
|---|---|---|---|---|---|---|
| G-1 | Alert systems | Global | Three coexisting alert languages: app modals, native `window.confirm` at 5+ call sites, and toasts | High (consistency) | One confirm component + toasts; remove all native confirms | 3Q-7 |
| G-2 | Menus/popovers | `3q1-21b`, C-2 | `.menu` popovers and rail popovers close only via toggle/own close buttons; each has a bespoke implementation | Medium | Shared popover primitive (web/mode/measure menus, task/folder menus) | 3Q-7 |
| G-3 | Toasts | Source only (`styles.css` 436–; capture limitation) | Fixed bottom-right stack, 6 s auto-dismiss; styling was not visually verified this run | Low | Verify visually in 3Q-7; align with glass tokens | 3Q-7 |
| G-4 | Empty states | `3q1-41` | Search empty state is exemplary; task checklists similar | — | Reuse this pattern for files tree (no workspace) and marketplace | 3Q-7 |
| G-5 | Loading states | `3q1-09b`, `FileTree` | "Opening…" text exists in file rows; terminal has no connecting state; context scan has its own scanning note | Low | Shared spinner/skeleton treatment | 3Q-7 |

### H. Interaction behavior (app-wide)

| ID | Component | Current condition | Problems | Severity | Recommended improvement | CP |
|---|---|---|---|---|---|---|
| H-1 | Focus visibility | `styles.css` | `:focus-visible` outlines exist for rail buttons, file rows and settings/modal buttons; other controls rely on browser defaults with differing colors | Medium | One outline token + consistent `:focus-visible` on every interactive element | 3Q-8/3Q-9 |
| H-2 | Reduced motion | `styles.css` | No `prefers-reduced-motion` handling anywhere; smooth scrollIntoView on every transcript event | Medium | Add the media query; make animation/scroll durations tokenized and reduced-motion aware | 3Q-8 |
| H-3 | Hover/pressed states | `styles.css` | Present for buttons/menus, hardcoded colors in the legacy block | Low-mid | Fold into the token set (3Q-2) with shared hover/active mixins | 3Q-8 |
| H-4 | Keyboard traps | Source | Modals close on Escape (Settings, file preview) but focus is not trapped nor restored to the trigger | Medium | Focus trap + restore for modal dialogs | 3Q-9 |
| H-5 | Menu keyboards | C-2 | Menus ignore arrow keys | Medium | Shared popover primitive covers this | 3Q-7 |
| H-6 | Panel resizing | `3q1-05c`, `styles.css 16–18` | File tree fixed 272 px with collapse toggle; no resizable splitters on the drawer/tree | Low | Optional drag handle for the terminal drawer height in 3Q-5 | 3Q-8 |

---

## 4. Most important problems (detailed)

1. **Assistant replies are not markdown-rendered (B-1, High).** Neelima's entire value is reading AI replies about
   code. Today a reply like "edit `calculator.py`, then run `python test_calculator.py`" renders as a wall of plain
   text with literal backtick characters, no code blocks, and no way to copy code without selecting text. Evidence:
   `3q1-30/31`; `Chat.tsx` renders `e.text` in a bare div. This is the single highest-leverage usability gap.
2. **Integrity verdicts lack visual authority (B-4, High).** The Phase 3O achievement — truthful on-disk verification
   ("verified against recorded file operations…") – renders as 13 px muted gray system chatter inside the transcript
   (screenshot 3q1-30). The trust signal every approval decision depends on is the visually weakest element on screen.
3. **Primary/destructive button affordances are inverted in the file flow (E-2/E-4, High).** In the editor modal the
   destructive "Cancel" is a chromed pill while the primary "Review & save"/"Apply change" is text; in the settings
   providers tab, irreversible "Remove"/"Clear sign-in data" carry no danger styling at all (3q1-15). Users learn that
   real actions look like labels — an anti-pattern that increases accidental-action risk.
4. **Rail popovers hide content instead of moving it (A-1, High).** The 272 px popover overlays the main column with no
   scrim; the beginning of assistant messages, the welcome headline, and search rows hide underneath and are effectively
   unreadable while the panel is open (02b/03b/30/31). The file tree already shows the right model: dock and push.
5. **Three alert systems (G-1, High).** Native `window.confirm` is used for full-access switching, provider removal,
   session clearing, task deletion, checkpoint restore, skill install, and web-provider send disclosures. It cannot
   match the app's visual identity, is OS-positioned, and offers no danger-color semantics. One styled confirm
   component removes six inconsistencies at once.
6. **Composer menus have no ambient dismissal or keyboard navigation (C-2, Medium/H).** Escape, outside click and
   arrow keys do nothing; only re-clicking the anchor closes them. Every other surface in the app does better.
7. **Light theme ships half of the identity (C, Medium/H).** `42` proves the light stylesheet works
   (soft lavender field, white glass panels, readable text), but hardcoded legacy colors leak through: the Search
   button stays near-black, several chips don't flip. The 3Q-2 token conversion fixes the entire class.
8. **Forms in Settings mis-wrap (F-3, Medium).** "Reply timeout (s)" label orphaned from its number input (16);
   number fields read as unlabeled boxes. A fixed-label grid resolves the tab's whole layout at once.
9. **Editor/diff have no line numbers and no syntax highlighting (E-1/E-3, roadmap).** Known Phase 3P sequencing:
   the CodeMirror document editor and language packs were accepted in CP1 (dependency plan in the log) but not built
   before this audit. 3Q-5 restyles both on top of the approved 3P plan.
10. **Store-wide re-render cost (P, watch).** Every `setState` re-renders the entire app via `useStore`. At current
    component counts this is fine (idle CPU measured 0.0 ms), but a Markdown-rendered chat plus a multi-tab editor
    will change that ratio; 3Q-4/3Q-5 should split heavy subtrees or switch lists to keyed memo components.

---

## 5. Shared components to standardize (3Q-2 scope)

- `GlassSurface` wrapper (tokenized blur/radius/shadow levels) — today re-implemented ad hoc in shell, modals, popovers.
- `Button` variants (primary, neutral, danger, ghost, link) — replaces the five current pseudo-classes and fixes E-2/E-4/F-4.
- `ConfirmDialog` (in-app, danger-capable) — removes all `window.confirm` (C-3/G-1).
- `Popover`/`Menu` primitive anchored, Escape/outside/keyboard — replaces `.menu`, `.ti-menu-pop`, `.pi-menu-pop`, rail panels (C-2/G-2).
- `Toast` with token styling and an aria-live region.
- `EmptyState` (search/file tree/marketplace/tasks share one) — the search pattern is the template (G-4).
- `SectionHeader`/`FieldRow` for Settings forms (label column fixed) (F-3).
- `StatusChip`/`RiskBadge` for tool/risk/status coloring (already half-built via `.dot`/`.risk-*`).
- Focus-ring and scrollbar tokens shared app-wide (H-1).

## Components/behaviors to preserve without alteration

- The diff-gated save pipeline: textarea/preview → `DiffModal` → `ui_file_save` — the approval gate byte-for-byte (E-10).
- `@codemirror/merge` diff view behavior behind DiffModal.
- Terminal panel + Rust PTY (`ui_terminal_*`) and its disposal logic.
- Approval lifecycle rules (`approvalLifecycle.ts`), ledger and execution verification — untouched by any 3Q UI work.
- Provider pane structure and its sign-in states; `providerStatus` event handling.
- Settings tab keyboard navigation and modal Escape handling.
- Theme token architecture (`theme.ts` + `data-theme` application) and the custom-theme safety editor.
- Workspace confinement and all Rust-only filesystem command usage; no client filesystem access anywhere.

## Functional issues requiring separate investigation (not UI styling)

1. Settings modal reopen tab non-determinism (A-6) — need to confirm whether `activeTab` persists across mounts; consistent behavior must be decided before restyling.
2. Terminal drawer's first paint shows an empty console (E-9) — verify PTY banner timing; possibly a real cold-connect delay.
3. `ui_tree("")` on the real `inamigos webdev` workspace listed only the `task1` subfolder while the disposable workspace listed all files — could be a directory-entry cap or the workspace genuinely containing one folder; verify before assuming a bug.
4. Attachment extraction statuses observed in code paths (failed OCR, image-only notes) deserve one usability test on a real PDF to confirm the messaging (no OCR claim) matches user expectations.
5. The v1 capture anomaly (an unasserted first-run screenshot showing a leftover desktop state) was tooling-related (stale CDP target after an app restart), not an app defect; superseded evidence noted for the record.

---

## 6. Phase 3Q implementation roadmap (plan only — nothing implemented here)

Sequence notes: 3Q-2 comes first because every other checkpoint consumes the tokens, button and popover primitives from
it. 3Q-4 (chat) precedes 3Q-5 (workspace) because B-1 (markdown) changes the chat DOM that the panel and verdict cards
live in. A11y rides on 3Q-8 (motion/interaction) and 3Q-9 (keyboard/contrast/labels). Acceptance of 3Q-10 requires live
GUI inspection on all sizes again.

### 3Q-2 — Design system standardization
- Objectives: single `:root` token block (colors incl. light theme, spacing scale, radii, shadows, focus ring, typography, scrollbars); export `Button` (primary/neutral/danger/ghost/link), `GlassSurface`, `StatusChip`, `Popover`, `Toast`, `ConfirmDialog`, `EmptyState`, `FieldRow` primitives; remove duplicated legacy CSS blocks and all `window.confirm` call sites.
- Affected: `ui/styles.css` (restructure), new `ui/src/components/ui/*`, all components' classNames.
- Dependencies: none; must not change any handler logic or store behavior.
- Risks: cascade regressions across 1,311 CSS lines; theme switching correctness.
- Tests: unit tests for pure primitives (confirm flow, popover keyboard), existing suites full pass, UI production build, side-by-side theme screenshots dark + light.
- Acceptance: no `window.confirm` remains; no duplicated selector blocks for card/button/menu; button affordances correct per state (E-2/E-4/F-4 fixed); light and dark themes both fully token-driven.

### 3Q-3 — Shell and navigation
- Objectives: dock rail popovers (or scrim + push), titlebar context correctness (task title, view labels), move-strip cleanup, active-rail labeling.
- Affected: `Sidebar.tsx`, `TitleBar.tsx`, `App.tsx`, `styles.css` layout blocks.
- Risks: drag-region interference with the Tauri window controls.
- Tests: interaction tests for popover behavior; screenshot pass at 1280×800 and 900×560.
- Acceptance: no content hidden behind popovers; titlebar label always names the current context.

### 3Q-4 — Native chat redesign
- Objectives: markdown rendering with code blocks + copy controls; verdict card for execution checks; tool-card expanders; chat width/rhythm; popover primitives in composer menus; bounded composer panels.
- Affected: `Chat.tsx`, `Composer.tsx`, `styles.css`, new `ChatMarkdown` (lazy-loaded), possibly `types.ts` (none in Rust).
- Dependencies: 3Q-2 primitives; must not change agent/store event flow.
- Risks: performance on long transcripts (marking untrusted text; memoization).
- Tests: markdown sanitizer attack cases (untrusted passthrough), unit tests for truncation limiters; full suites; live chat screenshot with a real reply or history.
- Acceptance: code blocks render fenced with copy buttons; verdict card visually distinct and truthful; composer panels no longer clipped.

### 3Q-5 — Coding workspace refinement
- Objectives: complete the Phase 3P editor plan (CodeMirror editor + tabs + save flow + explorer icons/filter/refresh + diff pane labels + execution/test panels + terminal connecting state) with the 3Q-2 visual language.
- Affected: `FileTree.tsx`, new `NativeEditor.tsx`/tab store, `DiffModal.tsx`, `TerminalPanel.tsx`, new panels, `styles.css`.
- Dependencies: 3P CP-sequence remains authoritative (CP2–CP9 as logged); 3Q style pass rides on each.
- Risks: editor memory/lazy-load discipline (keep the Phase 3P performance envelope; measurement scripts must match).
- Tests: 3P checkpoint tests + the 14 acceptance tests listed in Phase 3P CP9; before/after performance table.
- Acceptance: all Phase 3P checkpoints complete with no measured regression; workspace visuals consistent with 3Q-2.

### 3Q-6 — Settings redesign
- Objectives: FieldRow grid; context section promotion; danger-action styling; reopen-tab decision implemented; draft-dirty affordances.
- Affected: `SettingsModal.tsx`, `SkillsPanel.tsx`, `styles.css`.
- Dependencies: 3Q-2 primitives + the 3Q-5-agnostic decision on A-6 behavior.
- Risks: settings schema unchanged (types untouched).
- Tests: unit tests for dirty/commit flow; manual per-tab screenshot pass.
- Acceptance: every setting readable at min window size; danger actions visibly dangerous; tab behavior deterministic.

### 3Q-7 — Dialogs, menus, secondary surfaces
- Objectives: shared popover/menu primitive everywhere; ConfirmDialog adoption completes; toasts Glassified; empty/loading/spinner treatment shared; tooltips consistent.
- Affected: all components with menus; `store.ts` (toast data only).
- Dependencies: 3Q-2.
- Risks: accessibility regressions in menu focus handling — test explicitly.
- Tests: keyboard-navigation unit tests; toast capture (issue G-3 limitation resolved); screenshot pass.
- Acceptance: one popover implementation; one confirm implementation; all empty states share the pattern.

### 3Q-8 — Interaction and animation refinement
- Objectives: tokenized durations/transitions; `prefers-reduced-motion` complete; hover/active tokens; optional drawer resize; scroll behaviors (chat autoscroll only when at bottom).
- Affected: `styles.css`, `Chat.tsx` scroll logic, `TerminalPanel.tsx` fit.
- Risks: low.
- Tests: reduced-motion emulation screenshots; interaction test for autoscroll pinning.
- Acceptance: motion reduced under the media query; no scroll jumping on new lines when scrolled up.

### 3Q-9 — Accessibility and desktop usability
- Objectives: focus traps + restore for modals; full `:focus-visible` coverage; aria labels audit (icon-only buttons); contrast re-verified in both themes; min-window layouts at 900×560 verified.
- Affected: modals, menus, icon buttons, `styles.css`.
- Tests: tab-order walkthrough scripts; contrast sampling (repeat of this checkpoint's method); screen reader smoke labels list.
- Acceptance: no unreachable control by keyboard; contrast AA in both themes; labels on every icon-only control.

### 3Q-10 — Visual regression and final acceptance
- Objectives: full-screen screenshot comparison suite (this audit's captures become the baseline), layout validation at 3 window sizes, final interaction verification, performance re-measure (idle CPU + tree memory same scripts as Phase 3P CP1), final report.
- Affected: new `.tmp/` regression driver + docs table.
- Acceptance: all suites pass; screenshots reviewed; no unresolved High severity from this audit's inventory.

---

## 7. Performance watchlist (no changes made this checkpoint)

- `useStore` full-app re-render on every event (H-6) — fine at my measured sizes (0.0 ms idle CPU across three states,
  Phase 3P CP1 baseline); will matter more once markdown + tabs land — memoize during 3Q-4/3Q-5.
- Three deliberate `backdrop-filter` layers (24 px shell, 12 px modal sticky stripes, 4 px preview backdrop) — modest
  but compositing-sensitive on window resize; keep the count low.
- Continuous listeners: one `setInterval` only inside `ProviderWaitCard` while waiting (1 s, bounded); xterm fit +
  ResizeObserver properly disposed (verified in source); context preview debounced 450 ms.
- No polling or workspace indexing exists — the Phase 3P "no continuous indexing" rule holds.
- Budget target: post-integration tree working set should stay in the 440–480 MiB band on the debug build with the same
  measurement scripts; large-file editor responsiveness will be re-measured in Phase 3P CP2/CP3 under identical scripts.

---

## 8. Deliverables map

1. This file — complete findings.
2. Section 3 — screen-by-screen inventory (45 classified entries A-1…H-6 incl. sub-issues).
3. Priority ranking — section 4 (top ten; all High findings first in each checkpoint).
4. Screenshot evidence — `docs/screenshots/3q1-*.png` (asserted series canonical).
5. Phase 3Q plan — section 6 (ten checkpoints with objectives/screens/risks/tests/acceptance).
6. Shared components to standardize — section 5 list.
7. Components to preserve — section 5 list.
8. Functional issues for separate investigation — section 5 list.

## 9. Confirmations

- No application source code was modified in this checkpoint.
- No dependencies installed; no backend behavior changed; no workspace's files were written (the diff modal was opened
  with a deliberately typed draft and explicitly cancelled; the file on disk was never touched).
- All existing uncommitted work preserved; `.tmp/` evidence retained; canonical project log preserved (appended only).
- Inspector app instance terminated after evidence collection; active workspace state unchanged.

---

## Appendix A — Roadmap reconciliation and finding disposition (2026-11-09)

This appendix is additive and does not rewrite §3–§6. The 2026-11-08 design audit is
the planning authority; its §15 defines the canonical sequence and the approved 3Q-3a
decisions. This document remains the historical source of the findings below.

### A.1 Canonical sequence

1. **3Q-2a — Foundation:** accepted.
2. **3Q-2b — Docked workspace:** accepted.
3. **Terminal docking:** separate accepted checkpoint.
4. **3Q-3a — Shell and navigation.**
5. **3Q-3b — Chat, diff and transcript surfaces.**
6. **3Q-3c — Settings and dialogs.**
7. **3Q-4 — Accessibility, motion and final acceptance.**

W-3/W-5 and S-1/S-2/S-3 from the 2026-11-08 audit are explicitly deferred and
unassigned. Editor-to-agent context sharing is delivered (Phase 3P CP9, extended in
3Q-2b) and is not a checkpoint.

**3Q-3a responsive rule (2026-11-09):** the rail panel docks only at a window width of
**968 px or more**. That is derived from 72 px rail + 72 px main-panel insets + 544 px
minimum file workspace + 280 px dock. Below 968 px — including the 900×560 minimum
window and the mobile bottom rail — it uses the scrim-backed overlay. The workspace is
never shrunk below 544 px to force the dock open.

### A.2 Finding-to-checkpoint map

**ID collision:** every row below uses the **2026-11-04** numbering. The 2026-11-08
audit reuses `C-1…C-6` for different findings. Do not read a bare `C-5` as the confirm
dialogs here: Old C-3 is the confirm dialogs; Old C-5 is the Enter/Shift+Enter hint.
New C-5 in the 2026-11-08 document is the confirm-dialog finding.

| Old ID | Topic | Disposition |
| --- | --- | --- |
| A-1 | Rail popovers overlay content | **3Q-3a** — dock at ≥968 px, overlay below |
| A-2 | Titlebar context in opened task | **3Q-3a** — task title; no false read-only |
| A-3 | Persistent move strip | **3Q-3a** — remove; keep titlebar drag region |
| A-4 | Undocumented Ctrl+N | **3Q-4** — keyboard/accessibility follow-up |
| A-5 | Window sizing | No action; default/minimum sizes remain accepted |
| A-6 | Settings reopen tab | **3Q-3c** |
| A-7 | Rail labels/active state | **3Q-3a** — Option A, labels beneath icons at 72 px |
| B-1 | Markdown replies | **3Q-3b** |
| B-2 | Message/code copy controls | **3Q-3b** |
| B-3 | Tool-card truncation/expanders | **3Q-3b** |
| B-4 | Verdict card | **3Q-3b** |
| B-5 | Chat rhythm/width | **3Q-3b** |
| B-6 | Error rows | **3Q-3b** |
| B-7 | Stream-preview wording | **3Q-3b** |
| C-1 | Composer surface | Preserve; current strength |
| C-2 | Composer menus/popovers | **Separately scoped popover task**; not 3Q-3a |
| C-3 | Native confirm dialogs | **3Q-3c** adoption; shared ConfirmDialog primitive separately scoped |
| C-4 | Composer panels clipped | **3Q-3b** |
| C-5 | Send/newline hint | **3Q-3b** |
| C-6 | Attachment row status chips | **3Q-3b** — chat-composer surface |
| D-1 | Approval-card JSON/three-step explanation | **3Q-3b** |
| D-2 | Tool-card status | Preserve; token alignment rides **3Q-3b** |
| D-3 | Bridge approval origin header | **3Q-3b** |
| D-4 | Task progress / execution surface | ExecutionHistory delivered; remaining hierarchy **3Q-3b** |
| D-5 | Stop / Emergency stop | Preserve; constraint |
| E-1 | Textarea editor | Delivered by Phase 3P CodeMirror; line numbers (W-5) deferred |
| E-2 | Primary/destructive inversion | Delivered by 3Q-2a (W-1) |
| E-3 | Diff pane labels | **3Q-3b** (W-7) |
| E-4 | Diff action hierarchy | Delivered by 3Q-2a; confirm adoption **3Q-3c** |
| E-5 | File-type icons | **Deferred** with W-3 |
| E-6 | File filter/search | **Deferred** with W-3 |
| E-7 | Agent write refresh | Delivered by 3Q-2b verified-write path; no polling added |
| E-8 | Execution/test panel | ExecutionHistory delivered; hierarchy **3Q-3b** |
| E-9 | Terminal connecting state | Delivered by terminal docking checkpoint |
| E-10 | Workspace scoping | Preserve; constraint |
| F-1 | Settings nav | Preserve; current strength |
| F-2 | Project-context grouping | **3Q-3c** |
| F-3 | Settings form rows | **3Q-3c** |
| F-4 | Danger-action styling | **3Q-3c** |
| F-5 | Pending draft test note | **3Q-3c** |
| F-6 | Dirty/discard flow | **3Q-3c** |
| F-7 | Appearance tab | Preserve |
| G-1 | Three alert systems | **3Q-3c**; shared ConfirmDialog separately scoped |
| G-2 | Bespoke menus/popovers | **Separately scoped popover task** |
| G-3 | Toast visual verification | **3Q-3c** |
| G-4 | Empty-state consistency | **3Q-3c** |
| G-5 | Loading-state consistency | **3Q-3c**; terminal connecting state already delivered |
| H-1 | Focus visibility | **3Q-4** |
| H-2 | Reduced motion | **3Q-4** |
| H-3 | Hover/pressed tokenization | **3Q-4** |
| H-4 | Modal focus trap/restore | **3Q-4** |
| H-5 | Menu keyboard navigation | **Separately scoped popover task** |
| H-6 | Panel resizing | Delivered by 3Q-2b explorer splitter and terminal dock |

### A.3 Newer-audit findings not already delivered

These IDs use the **2026-11-08** numbering: New C-1 markdown, New C-2 truncation,
New C-3 approval JSON, New C-4 verdict, New C-5 confirm dialogs.

| Newer ID | Disposition |
| --- | --- |
| S-1, S-2, S-3 | **Deferred**, unassigned until a later checkpoint |
| S-4 reduced motion | **3Q-4** |
| S-5 rail labels/move strip | **3Q-3a** |
| S-6 titlebar context | **3Q-3a** |
| W-3 file icons/filter/breadcrumb | **Deferred** |
| W-4 preview developer copy | **3Q-3b** alongside W-7 |
| W-5 editor line numbers | **Deferred** |
| W-7 diff pane identity | **3Q-3b** |
| C-1…C-4 chat | **3Q-3b** |
| C-5 confirm dialogs | **3Q-3c**; shared primitive separately scoped |
| T-1/T-2 settings | **3Q-3c** |
| T-3 execution history | **3Q-3b** |
| A-1/A-2/A-4/A-5 a11y | **3Q-4** |
| A-3 popover accessibility | Rail portion **3Q-3a**; remaining menus in the separately scoped popover task |
| A-6 file-tree model | Preserve |

### A.4 Delivered and preserved

3Q-2a and 3Q-2b delivered W-1, W-2, W-6, W-9, W-10, W-11 and W-12, including the
docked explorer/editor workspace, selection, inline preview, tabs, row context menu and
share-with-chat. The separate terminal checkpoint delivered W-8 and the terminal
lifecycle. Editor context sharing is delivered and is not a checkpoint. No historical
entry or rationale was removed.

This appendix changed only documentation. No source, test, stylesheet, dependency or
application behavior was modified.

## 14.9. 3Q-2b review follow-up recheck (2026-11-29 12:36 IST)

This addendum preserves the earlier 3Q-2b history and supersedes its earlier 223/223 and 37-addition figures with the prior corrected arithmetic: 186 baseline + 38 checkpoint additions (13 + 9 + 6 + 9 + 1) = 224, then five review additions = 229. The duplicate `uiPrimitives.test.js` argument was removed from `package.json`; Node had executed it once, so this changes no test count.

The current full UI suite passed serially at 496/496 (0 failed); focused FileTree and shell tests passed 41/41. The updated shell test covers Console Logs in the global right-click menu. The full suite's one parallel-only focus timeout passed in isolation and did not recur serially. Mounted tests cover save, verified-agent-write, Refresh and workspace-switch invalidation; a pending preview is restarted by `invalidateAll`, not stranded. A new UI test exercises backend Access Denied rendering and retry.

The supported native command `node scripts/test-rust.mjs --lib ui::file_preview_tests` passed 28 tests, including binary refusal, oversized paging and truncation, missing-path error handling, workspace confinement and save protections. An actual OS ACL-denied read of an existing file was not induced; native permission-denial behavior remains unverified. `npm --prefix ui run build` passed.

Terminal docking was deliberately excluded from 3Q-2b by the approved scope, and no terminal code changed in this follow-up. Terminal docking was later delivered in its own checkpoint; it was not part of 3Q-2b.

At this recheck, branch `checkpoint/3s4b-closure` is at `ee650b3723fdcf7a5b767035bf00787ef3fa016f`, with 0 staged entries and an empty cached diff. The prior 1,926-staged claim is not reproducible; Git cannot recover historical index states. Raw output is retained under `.tmp/3q2b-review-followup-20261129/`. No stage, unstage, commit, push, reset, clean, stash, revert or branch switch occurred. No 3Q-3 work was started.
