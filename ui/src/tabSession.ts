// Lightweight tab-session metadata. Only paths, tab names, colours and group
// membership are stored; file contents and unsaved drafts never go to storage.
import {
  normalizeTabColor, normalizeTabGroups, type TabColorId, type TabGroup,
} from "./editorTabs";

export const TAB_SESSION_KEY = "neelima.tabs.session.v1";

export interface StoredTabMeta {
  path: string;
  tabName?: string;
  tabColor?: TabColorId | null;
  groupId?: string | null;
}

export interface StoredTabSession {
  version: 1;
  workspaceTag: string | null;
  activePath: string;
  docs: StoredTabMeta[];
  groups: TabGroup[];
}

export function readTabSession(): StoredTabSession | null {
  try {
    const raw = globalThis.localStorage?.getItem(TAB_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTabSession> | null;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.docs)) return null;
    const docs: StoredTabMeta[] = [];
    for (const item of parsed.docs) {
      if (!item || typeof item.path !== "string" || !item.path) continue;
      docs.push({
        path: item.path,
        tabName: typeof item.tabName === "string" && item.tabName.trim() ? item.tabName.trim().slice(0, 40) : undefined,
        tabColor: normalizeTabColor(item.tabColor),
        groupId: typeof item.groupId === "string" && item.groupId ? item.groupId : null,
      });
      if (docs.length >= 12) break;
    }
    const groups = normalizeTabGroups(parsed.groups, docs.map((doc) => ({ path: doc.path, original: "", draft: "", groupId: doc.groupId })));
    return {
      version: 1,
      workspaceTag: typeof parsed.workspaceTag === "string" ? parsed.workspaceTag : null,
      activePath: typeof parsed.activePath === "string" ? parsed.activePath : "",
      docs,
      groups,
    };
  } catch {
    return null;
  }
}

export function writeTabSession(session: StoredTabSession): void {
  try {
    globalThis.localStorage?.setItem(TAB_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage may be full or disabled; the open tabs still work in memory.
  }
}
