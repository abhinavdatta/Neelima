# Icon & navigation customization — smallest safe design

Status: proposal only. No behaviour, settings field, dependency or visual
change is included in this checkpoint.

## What the architecture supports today

| Surface | Current implementation | Configurable today? |
| --- | --- | --- |
| App icon / taskbar icon | `src-tauri/tauri.conf.json` → `bundle.icon` (`.ico`, `.png` set) and compiled window icon | No — bundle-time asset only |
| Navigation icons | `ui/src/components/Icon.tsx`: a typed `IconName` union over a fixed inline-SVG `paths` map (24×24, stroke 1.7, `currentColor`) | No — compile-time map |
| Navigation order | `ui/src/components/Sidebar.tsx`: the rail buttons are written literally in JSX in order Home, Project, Browser, Search, Tools, Tasks, then Settings in `.rail-bottom` | No — JSX order |
| Panel titles / responsive behaviour | `ui/src/shell.ts` (`railPanelTitle`, `railPresentation`, `DOCK_BREAKPOINT`) | Partly — pure functions, unit-tested |

The good news: `Icon` already resolves every glyph from one map, and the rail is
a single list of buttons with stable `title`/`aria-label` contracts. That makes a
data-driven refactor small and low-risk. Nothing about the current design requires
new dependencies, new Tauri commands, or a plugin system.

## Proposed implementation (three small steps)

### 1. A navigation table, not JSX order

Add `ui/src/navigation.ts`:

```ts
export type NavId = "home" | "project" | "browser" | "search" | "tools" | "tasks";
export interface NavItem { id: NavId; icon: IconName; label: string; title: string }

export const DEFAULT_NAV: NavItem[] = [/* exactly today's order */];

export function resolveNav(
  order: readonly string[] | undefined,
  hidden: readonly string[] | undefined,
): NavItem[];
```

`resolveNav` keeps only known ids, drops duplicates and hidden ids, appends any
omitted defaults in their default order (so a partial or corrupt setting can
never empty the rail), and never removes Home/Settings.

`Sidebar.tsx` renders `resolveNav(settings.navigation_order, settings.navigation_hidden)
.map(...)` while keeping the existing `rail-button` classes, `aria-label`s and
`aria-current` semantics. Settings is not part of the list; it stays pinned at
the bottom.

Tests (pure, no DOM): default order is byte-identical to today, unknown ids are
ignored, duplicates collapse, hidden items disappear, Home cannot be hidden or
reordered away from the top.

### 2. Persisted preferences with safe defaults

Extend the existing `Settings` struct (`src-tauri/src/settings.rs`) rather than
adding a new store or command:

```rust
#[serde(default)]
pub navigation_order: Vec<String>,
#[serde(default)]
pub navigation_hidden: Vec<String>,
```

Serde defaults mean every existing `settings.json` loads unchanged, and the empty
default resolves to the current layout. Validate on the Rust side before saving
(the settings setter already round-trips the whole struct): allowlist the six nav
ids, cap each vector at 6 entries, ignore anything else. No new ACL entry is
needed — `settingsSet` already exists.

UI: a new "Navigation" block inside **Settings → Appearance** with six rows and
Up/Down buttons plus a "Show in rail" checkbox. Drag-and-drop is deliberately out
of scope for the first step; it adds pointer/keyboard complexity without changing
what is stored.

Tests: Rust round-trip of unknown/duplicate ids, and settings load from a legacy
file (already the pattern in `settings::tests`). UI test for `resolveNav`.

### 3. Icon choice (style first, uploads later)

Keep `IconName` as the stable contract. Add `ui/src/icons/` with the current
glyphs as the `verde` pack, and a `pack` setting that resolves `IconName` →
`JSX.Element`. A second pack (for example a filled/lucide-like stroke variant) is
then data, not a component rewrite, and every `name` usage stays type-checked.

Do **not** ship user-supplied SVG in this step:

- inline SVG from a workspace file is an XSS and `<use href>`/external-reference
  hazard, and Neelima's CSP is intentionally strict;
- an image-based icon font or sprite would need new asset handling and dependency
  decisions that this checkpoint explicitly excludes.

A later, still dependency-free upload path could accept a single path-`d`
string per icon, parse it, and render it through the same `<svg>` wrapper after a
strict allowlist of commands (no `on*`, no `href`, no `<script>`/`<foreignObject>`).

### 4. Application icon

The window/taskbar icon currently comes from the compiled bundle. The smallest
safe runtime improvement is to keep the **build-time** flow (`src-tauri/icons/` +
`bundle.icon`) documented, and only later add a Windows-only runtime
`set_icon` from a user-selected PNG. That needs image decoding; with the
no-new-dependencies rule it should wait for an explicit decision, because a
naive PNG decoder is not something to hand-roll.

## What this deliberately does not do

- No icon marketplace, no remote packs, no new dependencies.
- No change to the rail's layout, breakpoints or the Verde visual identity.
- No new Tauri commands or ACL grants.
- No silent migration of existing users' layout: the empty default reproduces
  today's rail exactly.

## Suggested order of work

1. `navigation.ts` + `resolveNav` + tests (no user-visible change).
2. Sidebar renders from the table (snapshot/unit tests still pass).
3. Settings fields + Appearance UI + Rust validation.
4. Icon pack indirection.
5. (Separate checkpoint) custom app icon, if a decoding path is approved.
