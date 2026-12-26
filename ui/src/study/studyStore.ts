/** Study Mode persistence: one namespaced record in this WebView's local
 * storage, under the app data folder the WebView owns.
 *
 * The record is plain JSON and is validated on read by normalizeStudyData, so
 * a broken or hand-edited value degrades to an empty study space instead of
 * blocking the surface. No Tauri permission or capability is added for Study;
 * the shape is versioned so a later move to an app-data file can migrate it.
 *
 * The Study surface owns the live value in component state. These two helpers
 * are the only storage access, so a write happens once per change and never on
 * a timer tick. */
import { normalizeStudyData } from "./studyData";
import type { StudyData } from "./studyData";

export const STUDY_STORAGE_KEY = "neelima.study.v1";

export function readStudyData(): StudyData {
  try {
    const raw = globalThis.localStorage?.getItem(STUDY_STORAGE_KEY);
    return raw ? normalizeStudyData(JSON.parse(raw)) : normalizeStudyData(null);
  } catch {
    // Private mode, a disabled store or corrupt JSON: an empty space, not a crash.
    return normalizeStudyData(null);
  }
}

/** Validates, stores and returns the value the surface should render. The
 * in-memory value is kept when the store is full or disabled, so a storage
 * error never interrupts a session. */
export function writeStudyData(next: StudyData): StudyData {
  const value = normalizeStudyData(next);
  try {
    globalThis.localStorage?.setItem(STUDY_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // See above: the surface keeps the in-memory state.
  }
  return value;
}

/** Data Controls: merge Study conversations carried by a `.nelarchive`
 * import into the local store. The payload is validated through the same
 * normalizer as live data (never executed, only shape-checked). Conversation
 * ids that already exist locally are re-keyed so an import can never
 * overwrite or duplicate an existing conversation. Returns how many
 * conversations landed. */
export function importStudyData(payload: unknown): { imported: number; study: StudyData } {
  const incoming = normalizeStudyData(payload);
  const current = readStudyData();
  const existingIds = new Set(current.conversations.map((conversation) => conversation.id));
  const existingSubjects = new Set(current.subjects.map((subject) => subject.id));
  const subjects = [...current.subjects];
  let imported = 0;
  const conversations = [...current.conversations];
  for (const conversation of incoming.conversations) {
    let id = conversation.id;
    if (existingIds.has(id)) id = `imp-${id.slice(0, 12)}-${Date.now().toString(36)}-${imported}`;
    const subjectId = conversation.subjectId && !existingSubjects.has(conversation.subjectId)
      ? null
      : conversation.subjectId;
    existingIds.add(id);
    conversations.push({ ...conversation, id, subjectId });
    imported += 1;
  }
  const study = writeStudyData({ ...current, conversations, subjects });
  return { imported, study };
}
