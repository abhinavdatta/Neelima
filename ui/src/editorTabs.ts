// Pure multi-tab document store for the native editor — no DOM, no Tauri.
// Checkpoint 3 spec: stable document identity is the canonical workspace-
// relative path (NEVER the basename; two directories may hold files with the
// same name). A document is dirty iff its draft differs from `original`,
// which makes "failed save keeps dirty" and "successful save clears dirty"
// structural facts of the data instead of flags that can desync.

export type TabColorId = "grey" | "blue" | "red" | "yellow" | "green" | "pink" | "purple" | "cyan" | "orange";

export const TAB_COLORS: { id: TabColorId; label: string }[] = [
  { id: "grey", label: "Grey" },
  { id: "blue", label: "Blue" },
  { id: "red", label: "Red" },
  { id: "yellow", label: "Yellow" },
  { id: "green", label: "Green" },
  { id: "pink", label: "Pink" },
  { id: "purple", label: "Purple" },
  { id: "cyan", label: "Cyan" },
  { id: "orange", label: "Orange" },
];

const LEGACY_TAB_COLORS: Record<string, TabColorId> = {
  violet: "purple",
  amber: "yellow",
  rose: "pink",
  teal: "cyan",
  slate: "grey",
};

export function isTabColor(value: unknown): value is TabColorId {
  return typeof value === "string" && TAB_COLORS.some((color) => color.id === value);
}

/** Accept the fixed palette and migrate colour ids saved by older builds. */
export function normalizeTabColor(value: unknown): TabColorId | null {
  if (isTabColor(value)) return value;
  if (typeof value === "string" && LEGACY_TAB_COLORS[value]) return LEGACY_TAB_COLORS[value];
  return null;
}

export interface TabGroup {
  id: string;
  name: string;
  color: TabColorId;
  /** Collapsed groups show only their chip in the tab strip. */
  collapsed?: boolean;
}

export interface DocRec {
  /** Canonical workspace-relative path — the document identity. */
  path: string;
  /** Exact on-disk text at the moment the document was opened. */
  original: string;
  /** Current draft (the only thing ever submitted to the review gate). */
  draft: string;
  /** Optional user-chosen tab name; absent shows the file name. */
  tabName?: string;
  /** Optional user-chosen tab colour; absent falls back to the group colour. */
  tabColor?: TabColorId | null;
  /** Optional tab group this document belongs to. */
  groupId?: string | null;
}

export const MAX_DOCS = 12;
export const MAX_TAB_GROUPS = 8;
export const MAX_TAB_NAME = 40;
export const MAX_GROUP_NAME = 32;
export const TAB_PREVIEW_LINES = 8;
export const TAB_PREVIEW_CHARS = 480;

/** The label shown on a tab: the custom tab name when set, else the file name. */
export function tabDisplayName(doc: DocRec): string {
  const custom = (doc.tabName ?? "").trim();
  return custom || docName(doc.path);
}

export function sanitizeTabName(name: string): string {
  return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TAB_NAME);
}

export function sanitizeGroupName(name: string): string {
  return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_GROUP_NAME);
}

/** Rename one tab. An empty name removes the override. */
export function setTabName(docs: DocRec[], path: string, name: string): DocRec[] {
  const clean = sanitizeTabName(name);
  return docs.map((d) => (d.path === path ? { ...d, tabName: clean || undefined } : d));
}

/** Set or clear one tab's colour (group colour still applies when cleared). */
export function setTabColor(docs: DocRec[], path: string, color: TabColorId | null | undefined): DocRec[] {
  const next = normalizeTabColor(color);
  return docs.map((d) => (d.path === path ? { ...d, tabColor: next } : d));
}

/** Move a tab into a group, or out of any group with null/empty. */
export function assignTabGroup(docs: DocRec[], path: string, groupId: string | null | undefined): DocRec[] {
  const next = typeof groupId === "string" && groupId ? groupId : null;
  return docs.map((d) => (d.path === path ? { ...d, groupId: next } : d));
}

function nextGroupId(groups: TabGroup[]): string {
  for (let n = groups.length + 1; ; n += 1) {
    const id = `group-${n}`;
    if (!groups.some((g) => g.id === id)) return id;
  }
}

/** Create a named, coloured group. Returns null when invalid or at the cap. */
export function createTabGroup(
  groups: TabGroup[],
  name: string,
  color: TabColorId,
  id?: string,
): { groups: TabGroup[]; group: TabGroup } | null {
  const clean = sanitizeGroupName(name);
  if (!clean || groups.length >= MAX_TAB_GROUPS) return null;
  const newId = id && !groups.some((g) => g.id === id) ? id : nextGroupId(groups);
  const group: TabGroup = { id: newId, name: clean, color: isTabColor(color) ? color : TAB_COLORS[0].id, collapsed: false };
  return { groups: [...groups, group], group };
}

export function renameTabGroup(groups: TabGroup[], id: string, name: string): TabGroup[] {
  const clean = sanitizeGroupName(name);
  if (!clean) return groups;
  return groups.map((g) => (g.id === id ? { ...g, name: clean } : g));
}

export function setTabGroupColor(groups: TabGroup[], id: string, color: TabColorId): TabGroup[] {
  const next = normalizeTabColor(color);
  if (!next) return groups;
  return groups.map((g) => (g.id === id ? { ...g, color: next } : g));
}

export function setTabGroupCollapsed(groups: TabGroup[], id: string, collapsed: boolean): TabGroup[] {
  return groups.map((g) => (g.id === id ? { ...g, collapsed } : g));
}

/** Drop groups that no longer contain any open tab. */
export function pruneEmptyGroups(groups: TabGroup[], docs: DocRec[]): TabGroup[] {
  const used = new Set(docs.map((d) => d.groupId).filter(Boolean));
  const next = groups.filter((g) => used.has(g.id));
  return next.length === groups.length ? groups : next;
}

/** Move a tab before or after another tab (drag reorder). */
export function reorderTabs(docs: DocRec[], fromPath: string, targetPath: string, place: "before" | "after"): DocRec[] {
  if (fromPath === targetPath) return docs;
  const from = docs.find((d) => d.path === fromPath);
  if (!from) return docs;
  const without = docs.filter((d) => d.path !== fromPath);
  const targetIndex = without.findIndex((d) => d.path === targetPath);
  if (targetIndex < 0) return docs;
  const insertAt = place === "before" ? targetIndex : targetIndex + 1;
  return [...without.slice(0, insertAt), from, ...without.slice(insertAt)];
}

/** Normalize groups read from storage; unknown colours migrate and empty groups drop. */
export function normalizeTabGroups(value: unknown, docs: DocRec[] = []): TabGroup[] {
  if (!Array.isArray(value)) return [];
  const groups: TabGroup[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id : "";
    const name = sanitizeGroupName(typeof item.name === "string" ? item.name : "");
    if (!id || !name || groups.some((g) => g.id === id)) continue;
    groups.push({
      id,
      name,
      color: normalizeTabColor(item.color) ?? TAB_COLORS[0].id,
      collapsed: item.collapsed === true,
    });
    if (groups.length >= MAX_TAB_GROUPS) break;
  }
  return docs.length ? pruneEmptyGroups(groups, docs) : groups;
}

/** Delete a group and remove its tabs from it; the tabs stay open. */
export function removeTabGroup(groups: TabGroup[], docs: DocRec[], id: string): { groups: TabGroup[]; docs: DocRec[] } {
  return {
    groups: groups.filter((g) => g.id !== id),
    docs: docs.map((d) => (d.groupId === id ? { ...d, groupId: null } : d)),
  };
}

/** First lines of the draft for the tab hover preview card. */
export function tabPreviewText(doc: Pick<DocRec, "draft">): string {
  const draft = String(doc.draft ?? "").replace(/\r\n?/g, "\n");
  if (!draft.trim()) return "";
  const firstLines = draft.split("\n").slice(0, TAB_PREVIEW_LINES).join("\n");
  return firstLines.length > TAB_PREVIEW_CHARS ? firstLines.slice(0, TAB_PREVIEW_CHARS) : firstLines;
}

export function docDirty(doc: DocRec): boolean {
  return doc.draft !== doc.original;
}

export function docName(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i >= 0 ? path.slice(i + 1) : path;
}

export function docDir(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i > 0 ? path.slice(0, i) : "";
}

/** Open (or activate) a document by its canonical path. */
export function openDocument(
  docs: DocRec[],
  path: string,
  exactText: string,
): { docs: DocRec[]; active: string; renewed: boolean } {
  const existing = docs.find((d) => d.path === path);
  if (existing) {
    // Identity by path: never a duplicate tab. The existing draft (possibly
    // unsaved) is preserved; the exact text refreshes the diff base ONLY if
    // the doc is clean — a dirty draft must never lose its base silently.
    if (!docDirty(existing) && existing.original !== exactText) {
      return {
        docs: docs.map((d) => (d.path === path ? { ...d, original: exactText, draft: exactText } : d)),
        active: path,
        renewed: false,
      };
    }
    return { docs, active: path, renewed: false };
  }
  if (docs.length >= MAX_DOCS) {
    throw new Error(`At most ${MAX_DOCS} documents can be open at once. Close one to continue.`);
  }
  return { docs: [...docs, { path, original: exactText, draft: exactText }], active: path, renewed: true };
}

export function activateDocument(docs: DocRec[], path: string): string {
  return docs.some((d) => d.path === path) ? path : (docs[docs.length - 1]?.path ?? "");
}

/** Discard one document's draft by dropping the whole document (its view is
 * disposed by the caller — a discarded draft has nothing left to edit). */
export function closeDocument(docs: DocRec[], path: string): string {
  const idx = docs.findIndex((d) => d.path === path);
  const next = docs.filter((d) => d.path !== path);
  if (idx < 0) return docs[docs.length - 1]?.path ?? "";
  // Prefer keeping the previous tab active (natural reading order), else next.
  const fallback = next[idx - 1]?.path ?? next[idx]?.path ?? "";
  return fallback;
}

/** A successful save: the saved snapshot becomes the new clean base for EXACTLY
 * that one document, whatever is active. Other documents are untouched. */
export function docsAfterSave(docs: DocRec[], savedPath: string, savedText: string): DocRec[] {
  return docs.map((d) => (d.path === savedPath ? { ...d, original: savedText, draft: savedText } : d));
}

/** Failed save: no structural change at all — dirty is draft!==original, so it
 * survives, and no code path can have "forgotten" to clear a flag. */
export function docsAfterFailedSave(docs: DocRec[]): DocRec[] {
  return docs;
}

/**
 * Checkpoint 4 (Phase 3P): external-modification conflicts travel from the
 * Rust save command with this marker (see ui.rs SAVE_CONFLICT_PREFIX — the
 * two spellings must stay mirrored).
 */
export const SAVE_CONFLICT_PREFIX = "CONFLICT::";

/** A refused save's recovery step: the document's diff base is rebased onto
 * the latest disk contents while the DRAFT (unsaved work) is preserved. Dirty
 * is structural (draft !== original), so rebasing re-dirty-checks naturally:
 * a draft that now equals the latest disk text simply becomes clean. */
export function docsAfterConflictRebase(docs: DocRec[], path: string, diskText: string): DocRec[] {
  return docs.map((d) => (d.path === path ? { ...d, original: diskText } : d));
}

/** Append the dirty marker context for tab display. */
export function tabLabel(doc: DocRec): string {
  return docDirty(doc) ? `${docName(doc.path)} •` : docName(doc.path);
}

/**
 * Map a keyboard event to a tab action. Bound at window level in FileTree.
 * Inventory check (audit): Ctrl+N global new task, Ctrl+Enter composer,
 * Escape flows, editor Ctrl+F (CodeMirror) — Ctrl+Tab/Ctrl+Shift+Tab/Ctrl+W
 * are unbound. A code review/skill-check in progress (diffEntry open) must
 * never be disturbed, so it suppresses everything including close.
 */
export type TabKeyAction = "cycle-next" | "cycle-prev" | "close-active";

export function tabKeyAction(
  ev: { ctrlKey?: boolean; shiftKey?: boolean; key: string },
  open: boolean,
): TabKeyAction | null {
  if (!open || !ev.ctrlKey) return null;
  const k = ev.key;
  if (k === "Tab") return ev.shiftKey ? "cycle-prev" : "cycle-next";
  if (k.toLowerCase() === "w") return "close-active";
  return null;
}

export function cycleActive(docs: DocRec[], active: string, direction: "next" | "prev"): string {
  if (docs.length < 2) return active;
  const idx = Math.max(0, docs.findIndex((d) => d.path === active));
  const delta = direction === "next" ? 1 : -1;
  const n = docs.length;
  return docs[(idx + delta + n) % n].path;
}
