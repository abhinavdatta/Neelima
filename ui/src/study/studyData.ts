/** Study Mode domain data and rules.
 *
 * Pure: no DOM, no storage, no Tauri. The Study surface renders only what
 * these helpers return, so the limits, the timer arithmetic, session saving
 * and the statistics are all unit-testable without a browser.
 *
 * Study data is namespaced and separate from Coding state: subjects, materials
 * and study sessions never touch workspaces, tasks or the Coding store.
 */
import { isStudyDocFormat, type StudyDocFormat } from "./studyFormats";

export type StudyKind = "focus" | "review";

export interface StudySubject {
  id: string;
  name: string;
  color: string;
  createdAt: number;
}

export type StudyDocumentKind = "text" | "pdf";

export interface StudyDocument {
  id: string;
  subjectId: string;
  title: string;
  text: string;
  addedAt: number;
  /** A binary document (PDF, DOCX, PPTX, XLSX, ODF, image…) keeps its original
   *  bytes in the renderer file store; text material has no pages. Older
   *  records without the field read as text. */
  kind: StudyDocumentKind;
  /** Number of PDF pages or presentation slides, or 0 while unknown. */
  pages: number;
  /** The student's notes for this document. */
  notes: string;
  /** Detected format for the unified document renderer. Older records omit
   *  it and fall back to kind (pdf or plain text). */
  format?: StudyDocFormat;
  /** Original file name and byte size, kept for display and duplicate detection. */
  sourceName?: string;
  sourceSize?: number;
}

/** A named, colored tab group in the Study header tab strip (Chromium-style
 *  tab grouping). Membership is stored as document ids, so a group survives
 *  closing and reopening a tab; normalize prunes ids whose document was
 *  deleted and drops groups left empty. A document belongs to at most one
 *  group — assigning it to a new group removes it from the previous one. */
export interface StudyTabGroup {
  id: string;
  name: string;
  /** One of SUBJECT_COLORS; shared with subjects so Study keeps one palette. */
  color: string;
  /** A collapsed group renders as one chip in the tab strip. */
  collapsed: boolean;
  memberIds: string[];
}

export type StudyMessageRole = "user" | "assistant";

export interface StudyMessage {
  id: string;
  role: StudyMessageRole;
  text: string;
  at: number;
  /** True when the answer failed; text then holds the message shown to the student. */
  failed?: boolean;
}

/** One Study conversation. It belongs to Study only and never links to a
 *  Coding task, workspace or transcript. */
export interface StudyConversation {
  id: string;
  title: string;
  subjectId: string | null;
  documentId: string | null;
  createdAt: number;
  updatedAt: number;
  messages: StudyMessage[];
}

export interface StudySessionRecord {
  id: string;
  subjectId: string | null;
  kind: StudyKind;
  startedAt: number;
  endedAt: number;
  seconds: number;
  notes: string;
}

export type StudyCardKind = "card" | "question";

/** A flashcard (front, then reveal the back) or a question card (the person
 * types an answer before the back is shown). `box` is the practice stage: a
 * higher box means the card comes back later. */
export interface StudyCard {
  id: string;
  subjectId: string;
  documentId: string | null;
  kind: StudyCardKind;
  front: string;
  back: string;
  createdAt: number;
  box: number;
  dueAt: number;
  reviews: number;
  lastReviewedAt: number | null;
}

/** The one running (or paused) timer. Two timers can never exist at once, and
 * the elapsed time is derived, never ticked into storage every second. */
export interface StudyTimer {
  startedAt: number | null;
  accumulatedSeconds: number;
  subjectId: string | null;
  kind: StudyKind;
  /** Countdown length in seconds. 0 keeps the timer as a count-up stopwatch. */
  targetSeconds: number;
}

export interface StudyData {
  version: typeof STUDY_SCHEMA_VERSION;
  subjects: StudySubject[];
  documents: StudyDocument[];
  cards: StudyCard[];
  sessions: StudySessionRecord[];
  conversations: StudyConversation[];
  /** Study header tab groups. Optional in the type only for older records:
   *  normalize always produces the field, and older records simply read as
   *  an empty list. */
  tabGroups: StudyTabGroup[];
  timer: StudyTimer;
}

export const STUDY_SCHEMA_VERSION = 1 as const;
export const MAX_SUBJECTS = 40;
export const MAX_DOCUMENTS = 200;
export const MAX_SESSIONS = 500;
export const MAX_SUBJECT_NAME = 80;
export const MAX_DOCUMENT_TITLE = 120;
/** One authoritative limit for study text. It matches
 * `attachments.MAX_ATTACHMENT_TEXT_CHARS`, so what the importer can extract and
 * what a material may hold are the same number. 24,000 characters is about
 * 48 KB of a WebView string, which keeps a full study space inside the local
 * storage quota. Do not raise it without measuring that cost. */
export const MAX_DOCUMENT_TEXT = 24_000;
/** Text saved under the earlier 60,000-character limit stays readable: a lower
 * limit must never cut material a person already has. Only new text is held to
 * MAX_DOCUMENT_TEXT. */
const MAX_STORED_DOCUMENT_TEXT = 60_000;
export const MAX_SESSION_NOTES = 4_000;
export const MIN_SESSION_SECONDS = 30;
export const MAX_SESSION_SECONDS = 12 * 60 * 60;
export const MAX_CARDS = 2_000;
export const MAX_CARD_FRONT = 500;
export const MAX_CARD_BACK = 2_000;
export const MAX_DOCUMENT_NOTES = 4_000;
export const MAX_TAB_GROUPS = 8;
export const MAX_TAB_GROUP_NAME = 40;
/** A collapsed group shows this many tab previews before the strip ellipsizes
 *  the rest into a count. Cosmetic limit only; every member stays assigned. */
export const MAX_TAB_GROUP_MEMBERS = 40;
export const MAX_CONVERSATIONS = 200;
export const MAX_MESSAGES_PER_CONVERSATION = 200;
export const MAX_MESSAGE_TEXT = 20_000;
export const MAX_CONVERSATION_TITLE = 80;
/** Stage 0 is due again at once; each later box waits longer. */
export const MAX_CARD_BOX = 5;
const CARD_BOX_DAYS = [0, 1, 3, 7, 16, 35] as const;
const PRACTICE_DUE_LIMIT = 20;
const PRACTICE_ALL_LIMIT = 100;
/** A timer that is still "running" after this long was not paused by a person
 * (the app was closed on it); it is restored paused instead of counting days. */
export const STALE_TIMER_MS = 6 * 60 * 60 * 1000;
export const SUBJECT_COLORS = [
  "#14a866",
  "#536ba8",
  "#b26b2f",
  "#7b5bb8",
  "#2f8f9d",
  "#c0495f",
] as const;

export type StudyChange<T = undefined> = {
  ok: boolean;
  data: StudyData;
  error?: string;
  value?: T;
};

let idCounter = 0;

/** Stable, sortable ids without a dependency. */
export function studyId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const cleanText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, max) : "";

/** Like cleanText but keeps leading and trailing spaces: a chat message or a
 *  note must not lose its indentation while the person is still typing. */
const cleanKeep = (value: unknown, max: number): string =>
  typeof value === "string" ? value.replace(/\u0000/g, "").slice(0, max) : "";

const stamp = (value: unknown): number => {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
};

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const kindOf = (value: unknown): StudyKind => (value === "review" ? "review" : "focus");

const colorOf = (value: unknown, index: number): string =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : SUBJECT_COLORS[index % SUBJECT_COLORS.length];

/** True when the value is one of the shared Study palette entries. A separate
 *  guard keeps the literal-union type of SUBJECT_COLORS usable at the call
 *  sites that validate a stored or chosen color. */
const isSubjectColor = (value: unknown): value is (typeof SUBJECT_COLORS)[number] =>
  typeof value === "string" && (SUBJECT_COLORS as readonly string[]).includes(value.toLowerCase());

export function emptyStudyData(): StudyData {
  return {
    version: STUDY_SCHEMA_VERSION,
    subjects: [],
    documents: [],
    cards: [],
    sessions: [],
    conversations: [],
    tabGroups: [],
    timer: { startedAt: null, accumulatedSeconds: 0, subjectId: null, kind: "focus", targetSeconds: 0 },
  };
}

/** Tolerant read: unknown, old or hand-edited records are repaired or dropped,
 * never allowed to throw. A missing or broken field never clears the rest. */
export function normalizeStudyData(raw: unknown, now = Date.now()): StudyData {
  const source = isRecord(raw) ? raw : {};
  const subjects: StudySubject[] = [];
  for (const [index, item] of list(source.subjects).entries()) {
    if (!isRecord(item)) continue;
    const name = cleanText(item.name, MAX_SUBJECT_NAME);
    if (!name) continue;
    let id = cleanText(item.id, 64) || studyId("subject");
    if (subjects.some((subject) => subject.id === id)) id = studyId("subject");
    subjects.push({ id, name, color: colorOf(item.color, index), createdAt: stamp(item.createdAt) || now });
    if (subjects.length === MAX_SUBJECTS) break;
  }

  const subjectIds = new Set(subjects.map((subject) => subject.id));
  const documents: StudyDocument[] = [];
  for (const item of list(source.documents)) {
    if (!isRecord(item)) continue;
    const subjectId = cleanText(item.subjectId, 64);
    if (!subjectIds.has(subjectId)) continue;
    const text = cleanText(item.text, MAX_STORED_DOCUMENT_TEXT);
    const kind: StudyDocumentKind = item.kind === "pdf" ? "pdf" : "text";
    const format: StudyDocFormat | undefined = isStudyDocFormat(item.format) ? item.format : undefined;
    // A scanned PDF or an image legitimately has no extracted text: the
    // viewer renders its stored bytes. Other material needs readable text.
    if (!text && kind !== "pdf" && format !== "image") continue;
    const sourceName = cleanText(item.sourceName, 240);
    const sourceSize = Math.max(0, Math.round(Number(item.sourceSize) || 0));
    documents.push({
      id: cleanText(item.id, 64) || studyId("document"),
      subjectId,
      title: cleanText(item.title, MAX_DOCUMENT_TITLE) || "Untitled material",
      text,
      addedAt: stamp(item.addedAt) || now,
      kind,
      pages: Math.max(0, Math.min(10_000, Math.round(Number(item.pages) || 0))),
      notes: cleanKeep(item.notes, MAX_DOCUMENT_NOTES),
      ...(format ? { format } : {}),
      ...(sourceName ? { sourceName } : {}),
      ...(sourceSize > 0 ? { sourceSize } : {}),
    });
    if (documents.length === MAX_DOCUMENTS) break;
  }

  const documentIds = new Set(documents.map((document) => document.id));

  const conversations: StudyConversation[] = [];
  const conversationIds = new Set<string>();
  for (const item of list(source.conversations)) {
    if (!isRecord(item)) continue;
    let id = cleanText(item.id, 64) || studyId("chat");
    if (conversationIds.has(id)) id = studyId("chat");
    conversationIds.add(id);
    const subjectId = cleanText(item.subjectId, 64);
    const documentId = cleanText(item.documentId, 64);
    const messages: StudyMessage[] = [];
    for (const raw of list(item.messages)) {
      if (!isRecord(raw)) continue;
      const text = cleanKeep(raw.text, MAX_MESSAGE_TEXT);
      if (!text.trim()) continue;
      messages.push({
        id: cleanText(raw.id, 64) || studyId("message"),
        role: raw.role === "assistant" ? "assistant" : "user",
        text,
        at: stamp(raw.at) || stamp(item.createdAt) || now,
        ...(raw.failed === true ? { failed: true } : {}),
      });
      if (messages.length === MAX_MESSAGES_PER_CONVERSATION) break;
    }
    conversations.push({
      id,
      title: cleanText(item.title, MAX_CONVERSATION_TITLE) || "New chat",
      subjectId: subjectIds.has(subjectId) ? subjectId : null,
      documentId: documentIds.has(documentId) ? documentId : null,
      createdAt: stamp(item.createdAt) || now,
      updatedAt: stamp(item.updatedAt) || stamp(item.createdAt) || now,
      messages,
    });
    if (conversations.length === MAX_CONVERSATIONS) break;
  }
  conversations.sort((a, b) => b.updatedAt - a.updatedAt);

  const cards: StudyCard[] = [];
  const cardIds = new Set<string>();
  for (const item of list(source.cards)) {
    if (!isRecord(item)) continue;
    const subjectId = cleanText(item.subjectId, 64);
    if (!subjectIds.has(subjectId)) continue;
    const front = cleanText(item.front, MAX_CARD_FRONT);
    const back = cleanText(item.back, MAX_CARD_BACK);
    if (!front || !back) continue;
    let id = cleanText(item.id, 64) || studyId("card");
    if (cardIds.has(id)) id = studyId("card");
    cardIds.add(id);
    // A removed material must not delete the person's card; the link is dropped.
    const documentId = cleanText(item.documentId, 64);
    cards.push({
      id,
      subjectId,
      documentId: documentIds.has(documentId) ? documentId : null,
      kind: item.kind === "question" ? "question" : "card",
      front,
      back,
      createdAt: stamp(item.createdAt) || now,
      box: Math.min(MAX_CARD_BOX, Math.max(0, Math.round(Number(item.box) || 0))),
      dueAt: stamp(item.dueAt) || now,
      reviews: Math.max(0, Math.round(Number(item.reviews) || 0)),
      lastReviewedAt: stamp(item.lastReviewedAt) || null,
    });
    if (cards.length === MAX_CARDS) break;
  }

  const sessions: StudySessionRecord[] = [];
  for (const item of list(source.sessions)) {
    if (!isRecord(item)) continue;
    const seconds = Math.min(MAX_SESSION_SECONDS, Math.max(0, Math.round(Number(item.seconds) || 0)));
    if (seconds < MIN_SESSION_SECONDS) continue;
    const subjectId = cleanText(item.subjectId, 64);
    sessions.push({
      id: cleanText(item.id, 64) || studyId("session"),
      subjectId: subjectIds.has(subjectId) ? subjectId : null,
      kind: kindOf(item.kind),
      startedAt: stamp(item.startedAt) || now - seconds * 1000,
      endedAt: stamp(item.endedAt) || now,
      seconds,
      notes: cleanText(item.notes, MAX_SESSION_NOTES),
    });
    if (sessions.length === MAX_SESSIONS) break;
  }
  sessions.sort((a, b) => b.startedAt - a.startedAt);

  const timerRaw = isRecord(source.timer) ? source.timer : {};
  const startedAt = stamp(timerRaw.startedAt);
  const fresh = startedAt > 0 && now - startedAt <= STALE_TIMER_MS ? startedAt : null;
  const timerSubject = cleanText(timerRaw.subjectId, 64);
  const timer: StudyTimer = {
    startedAt: fresh,
    accumulatedSeconds: Math.min(
      MAX_SESSION_SECONDS,
      Math.max(0, Math.round(Number(timerRaw.accumulatedSeconds) || 0)),
    ),
    subjectId: subjectIds.has(timerSubject) ? timerSubject : null,
    kind: kindOf(timerRaw.kind),
    targetSeconds: Math.min(
      MAX_SESSION_SECONDS,
      Math.max(0, Math.round(Number(timerRaw.targetSeconds) || 0)),
    ),
  };

  // Tab groups: membership is pruned to documents that still exist, members
  // are deduplicated in input order, and groups left without members are
  // dropped so deleting material can never leave a ghost group behind.
  const tabGroups: StudyTabGroup[] = [];
  const usedGroupIds = new Set<string>();
  for (const item of list(source.tabGroups)) {
    if (!isRecord(item)) continue;
    const name = cleanText(item.name, MAX_TAB_GROUP_NAME);
    if (!name) continue;
    let id = cleanText(item.id, 64) || studyId("tabgroup");
    if (usedGroupIds.has(id)) id = studyId("tabgroup");
    usedGroupIds.add(id);
    const memberIds: string[] = [];
    for (const member of list(item.memberIds)) {
      const memberId = cleanText(member, 64);
      if (memberId && documentIds.has(memberId) && !memberIds.includes(memberId)) memberIds.push(memberId);
      if (memberIds.length === MAX_TAB_GROUP_MEMBERS) break;
    }
    if (memberIds.length === 0) continue;
    const color = isSubjectColor(item.color) ? item.color.toLowerCase() : SUBJECT_COLORS[tabGroups.length % SUBJECT_COLORS.length];
    tabGroups.push({ id, name, color, collapsed: item.collapsed === true, memberIds });
    if (tabGroups.length === MAX_TAB_GROUPS) break;
  }

  return { version: STUDY_SCHEMA_VERSION, subjects, documents, cards, sessions, conversations, tabGroups, timer };
}

export function addSubject(data: StudyData, name: string, now = Date.now()): StudyChange<StudySubject> {
  const trimmed = cleanText(name, MAX_SUBJECT_NAME);
  if (!trimmed) return { ok: false, data, error: "Enter a subject name." };
  if (data.subjects.length >= MAX_SUBJECTS) {
    return { ok: false, data, error: `You can keep up to ${MAX_SUBJECTS} subjects.` };
  }
  if (data.subjects.some((subject) => subject.name.toLowerCase() === trimmed.toLowerCase())) {
    return { ok: false, data, error: `“${trimmed}” already exists.` };
  }
  const subject: StudySubject = {
    id: studyId("subject"),
    name: trimmed,
    color: SUBJECT_COLORS[data.subjects.length % SUBJECT_COLORS.length],
    createdAt: now,
  };
  return { ok: true, data: { ...data, subjects: [...data.subjects, subject] }, value: subject };
}

/** Removing a subject removes its material and its sessions, and clears the
 * timer if it pointed at that subject. Conversations stay, but links to the
 * removed subject and its material are cleared so nothing is left orphaned. */
export function removeSubject(data: StudyData, subjectId: string): StudyData {
  const removedDocuments = new Set(
    data.documents.filter((document) => document.subjectId === subjectId).map((document) => document.id),
  );
  const timer: StudyTimer =
    data.timer.subjectId === subjectId ? { ...data.timer, subjectId: null } : data.timer;
  return {
    ...data,
    subjects: data.subjects.filter((subject) => subject.id !== subjectId),
    documents: data.documents.filter((document) => document.subjectId !== subjectId),
    cards: data.cards.filter((card) => card.subjectId !== subjectId),
    sessions: data.sessions.filter((session) => session.subjectId !== subjectId),
    conversations: data.conversations.map((conversation) => {
      const clearSubject = conversation.subjectId === subjectId;
      const clearDocument = Boolean(conversation.documentId && removedDocuments.has(conversation.documentId));
      if (!clearSubject && !clearDocument) return conversation;
      return {
        ...conversation,
        ...(clearSubject ? { subjectId: null } : {}),
        ...(clearDocument ? { documentId: null } : {}),
      };
    }),
    timer,
  };
}

export function renameSubject(data: StudyData, subjectId: string, name: string): StudyChange<StudySubject> {
  const subject = data.subjects.find((item) => item.id === subjectId);
  if (!subject) return { ok: false, data, error: "This subject no longer exists." };
  const trimmed = cleanText(name, MAX_SUBJECT_NAME);
  if (!trimmed) return { ok: false, data, error: "Enter a subject name." };
  if (data.subjects.some((item) => item.id !== subjectId && item.name.toLowerCase() === trimmed.toLowerCase())) {
    return { ok: false, data, error: `“${trimmed}” already exists.` };
  }
  const updated: StudySubject = { ...subject, name: trimmed };
  return {
    ok: true,
    data: { ...data, subjects: data.subjects.map((item) => (item.id === subjectId ? updated : item)) },
    value: updated,
  };
}

export function setSubjectColor(data: StudyData, subjectId: string, color: string): StudyChange<StudySubject> {
  const subject = data.subjects.find((item) => item.id === subjectId);
  if (!subject) return { ok: false, data, error: "This subject no longer exists." };
  if (!/^#[0-9a-f]{6}$/i.test(color)) return { ok: false, data, error: "Choose a valid subject colour." };
  const updated: StudySubject = { ...subject, color: color.toLowerCase() };
  return {
    ok: true,
    data: { ...data, subjects: data.subjects.map((item) => (item.id === subjectId ? updated : item)) },
    value: updated,
  };
}

export function addDocument(
  data: StudyData,
  input: {
    subjectId: string;
    title: string;
    text: string;
    kind?: StudyDocumentKind;
    pages?: number;
    format?: StudyDocFormat;
    sourceName?: string;
    sourceSize?: number;
  },
  now = Date.now(),
): StudyChange<StudyDocument> {
  if (!data.subjects.some((subject) => subject.id === input.subjectId)) {
    return { ok: false, data, error: "Choose a subject first." };
  }
  const kind: StudyDocumentKind = input.kind === "pdf" ? "pdf" : "text";
  const text = cleanText(input.text, MAX_STORED_DOCUMENT_TEXT);
  const fileCanBeEmpty = kind === "pdf" || input.format === "image";
  if (!text && !fileCanBeEmpty) return { ok: false, data, error: "This material has no readable text." };
  // Refused, never cut: a silently shortened chapter is worse than a refusal.
  if (text.length > MAX_DOCUMENT_TEXT) {
    return {
      ok: false,
      data,
      error: `Material must be ${MAX_DOCUMENT_TEXT.toLocaleString()} characters or fewer.`,
    };
  }
  if (data.documents.length >= MAX_DOCUMENTS) {
    return { ok: false, data, error: `You can keep up to ${MAX_DOCUMENTS} materials.` };
  }
  const sourceName = cleanText(input.sourceName, 240);
  const sourceSize = Math.max(0, Math.round(Number(input.sourceSize) || 0));
  const document: StudyDocument = {
    id: studyId("document"),
    subjectId: input.subjectId,
    title: cleanText(input.title, MAX_DOCUMENT_TITLE) || "Untitled material",
    text,
    addedAt: now,
    kind,
    pages: Math.max(0, Math.min(10_000, Math.round(Number(input.pages) || 0))),
    notes: "",
    ...(input.format && isStudyDocFormat(input.format) ? { format: input.format } : {}),
    ...(sourceName ? { sourceName } : {}),
    ...(sourceSize > 0 ? { sourceSize } : {}),
  };
  return { ok: true, data: { ...data, documents: [...data.documents, document] }, value: document };
}

export function renameDocument(data: StudyData, documentId: string, title: string): StudyChange<StudyDocument> {
  const document = data.documents.find((item) => item.id === documentId);
  if (!document) return { ok: false, data, error: "This material no longer exists." };
  const trimmed = cleanText(title, MAX_DOCUMENT_TITLE);
  if (!trimmed) return { ok: false, data, error: "Enter a title for this material." };
  const updated: StudyDocument = { ...document, title: trimmed };
  return {
    ok: true,
    data: { ...data, documents: data.documents.map((item) => (item.id === documentId ? updated : item)) },
    value: updated,
  };
}

export function moveDocument(data: StudyData, documentId: string, subjectId: string): StudyChange<StudyDocument> {
  const document = data.documents.find((item) => item.id === documentId);
  if (!document) return { ok: false, data, error: "This material no longer exists." };
  const subject = data.subjects.find((item) => item.id === subjectId);
  if (!subject) return { ok: false, data, error: "Choose a subject first." };
  if (document.subjectId === subjectId) return { ok: true, data, value: document };
  const updated: StudyDocument = { ...document, subjectId };
  return {
    ok: true,
    data: { ...data, documents: data.documents.map((item) => (item.id === documentId ? updated : item)) },
    value: updated,
  };
}

export function removeDocument(data: StudyData, documentId: string): StudyData {
  return {
    ...data,
    documents: data.documents.filter((document) => document.id !== documentId),
    cards: data.cards.map((card) => (card.documentId === documentId ? { ...card, documentId: null } : card)),
    conversations: data.conversations.map((conversation) =>
      conversation.documentId === documentId ? { ...conversation, documentId: null } : conversation,
    ),
    // The document leaves its tab group; a group left empty is dropped, the
    // same way Chromium retires a group when its last tab closes.
    tabGroups: data.tabGroups
      .map((group) => ({
        ...group,
        memberIds: group.memberIds.filter((memberId) => memberId !== documentId),
      }))
      .filter((group) => group.memberIds.length > 0),
  };
}

/** Creates an empty tab group. The caller assigns documents right after, so
 *  the group may momentarily exist with no members; normalize on write drops
 *  it again if the assignment never lands. */
export function createTabGroup(data: StudyData, name: string, color?: string): StudyChange<StudyTabGroup> {
  const trimmed = cleanText(name, MAX_TAB_GROUP_NAME);
  if (!trimmed) return { ok: false, data, error: "Enter a name for the group." };
  if (data.tabGroups.length >= MAX_TAB_GROUPS) {
    return { ok: false, data, error: `You can keep up to ${MAX_TAB_GROUPS} tab groups.` };
  }
  const group: StudyTabGroup = {
    id: studyId("tabgroup"),
    name: trimmed,
    color: isSubjectColor(color) ? color.toLowerCase() : SUBJECT_COLORS[data.tabGroups.length % SUBJECT_COLORS.length],
    collapsed: false,
    memberIds: [],
  };
  return { ok: true, data: { ...data, tabGroups: [...data.tabGroups, group] }, value: group };
}

/** Assigns documents to a group (or unassigns them with a null group id).
 *  A document can only be in one group at a time, so every other group
 *  loses those members; a group that ends up empty is removed. */
export function assignDocumentsToTabGroup(data: StudyData, groupId: string | null, documentIds: string[]): StudyData {
  const targets = documentIds.filter((id) => data.documents.some((document) => document.id === id));
  let tabGroups = data.tabGroups.map((group) => ({
    ...group,
    memberIds: group.memberIds.filter((memberId) => !targets.includes(memberId)),
  }));
  if (groupId !== null) {
    tabGroups = tabGroups.map((group) => {
      if (group.id !== groupId) return group;
      const memberIds = [...group.memberIds];
      for (const target of targets) if (!memberIds.includes(target)) memberIds.push(target);
      return { ...group, memberIds };
    });
  }
  tabGroups = tabGroups.filter((group) => group.memberIds.length > 0);
  return { ...data, tabGroups };
}

export function renameTabGroup(data: StudyData, groupId: string, name: string): StudyChange<StudyTabGroup> {
  const group = data.tabGroups.find((item) => item.id === groupId);
  if (!group) return { ok: false, data, error: "This tab group no longer exists." };
  const trimmed = cleanText(name, MAX_TAB_GROUP_NAME);
  if (!trimmed) return { ok: false, data, error: "Enter a name for the group." };
  const updated: StudyTabGroup = { ...group, name: trimmed };
  return {
    ok: true,
    data: { ...data, tabGroups: data.tabGroups.map((item) => (item.id === groupId ? updated : item)) },
    value: updated,
  };
}

export function setTabGroupColor(data: StudyData, groupId: string, color: string): StudyData {
  if (!isSubjectColor(color)) return data;
  return {
    ...data,
    tabGroups: data.tabGroups.map((group) =>
      group.id === groupId ? { ...group, color: color.toLowerCase() } : group,
    ),
  };
}

export function setTabGroupCollapsed(data: StudyData, groupId: string, collapsed: boolean): StudyData {
  return {
    ...data,
    tabGroups: data.tabGroups.map((group) => (group.id === groupId ? { ...group, collapsed } : group)),
  };
}

/** Removes the group itself; its tabs stay open, just ungrouped. */
export function removeTabGroup(data: StudyData, groupId: string): StudyData {
  return { ...data, tabGroups: data.tabGroups.filter((group) => group.id !== groupId) };
}

/** Notes are stored on the document without trimming, so trailing spaces and
 *  indentation survive while the person types. */
export function setDocumentNotes(data: StudyData, documentId: string, notes: string): StudyData {
  const value = cleanKeep(notes, MAX_DOCUMENT_NOTES);
  return { ...data, documents: data.documents.map((doc) => (doc.id === documentId ? { ...doc, notes: value } : doc)) };
}

export function setDocumentPages(data: StudyData, documentId: string, pages: number): StudyData {
  const count = Math.max(0, Math.min(10_000, Math.round(Number(pages) || 0)));
  return { ...data, documents: data.documents.map((doc) => (doc.id === documentId ? { ...doc, pages: count } : doc)) };
}

export function conversationTitleFrom(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (!line) return "New chat";
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line;
}

export function createConversation(
  data: StudyData,
  input: { subjectId?: string | null; documentId?: string | null } = {},
  now = Date.now(),
): StudyChange<StudyConversation> {
  if (data.conversations.length >= MAX_CONVERSATIONS) {
    return { ok: false, data, error: `You can keep up to ${MAX_CONVERSATIONS} conversations. Delete an old one first.` };
  }
  const subjectId = input.subjectId && data.subjects.some((subject) => subject.id === input.subjectId) ? input.subjectId : null;
  const documentId = input.documentId && data.documents.some((document) => document.id === input.documentId) ? input.documentId : null;
  const conversation: StudyConversation = {
    id: studyId("chat"),
    title: "New chat",
    subjectId,
    documentId,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
  return { ok: true, data: { ...data, conversations: [conversation, ...data.conversations] }, value: conversation };
}

/** Appends one message and moves the conversation to the top. The first user
 *  message names the conversation. An assistant message may keep markdown
 *  whitespace, so its text is stored as written. */
export function appendConversationMessage(
  data: StudyData,
  conversationId: string,
  input: { role: StudyMessageRole; text: string; failed?: boolean },
  now = Date.now(),
): StudyChange<StudyMessage> {
  const conversation = data.conversations.find((item) => item.id === conversationId);
  if (!conversation) return { ok: false, data, error: "This conversation no longer exists." };
  const text = cleanKeep(input.text, MAX_MESSAGE_TEXT);
  if (!text.trim()) return { ok: false, data, error: "The message is empty." };
  if (conversation.messages.length >= MAX_MESSAGES_PER_CONVERSATION) {
    return { ok: false, data, error: "This conversation is full. Start a new chat." };
  }
  const message: StudyMessage = {
    id: studyId("message"),
    role: input.role === "assistant" ? "assistant" : "user",
    text,
    at: now,
    ...(input.failed === true ? { failed: true } : {}),
  };
  const title = conversation.messages.length === 0 && message.role === "user" ? conversationTitleFrom(text) : conversation.title;
  const updated: StudyConversation = {
    ...conversation,
    title,
    updatedAt: now,
    messages: [...conversation.messages, message],
  };
  return {
    ok: true,
    data: { ...data, conversations: [updated, ...data.conversations.filter((item) => item.id !== conversationId)] },
    value: message,
  };
}

export function renameConversation(data: StudyData, conversationId: string, title: string, now = Date.now()): StudyChange<StudyConversation> {
  const conversation = data.conversations.find((item) => item.id === conversationId);
  if (!conversation) return { ok: false, data, error: "This conversation no longer exists." };
  const nextTitle = cleanText(title, MAX_CONVERSATION_TITLE) || "New chat";
  const updated = { ...conversation, title: nextTitle, updatedAt: now };
  return { ok: true, data: { ...data, conversations: [updated, ...data.conversations.filter((item) => item.id !== conversationId)] }, value: updated };
}

export function moveConversation(
  data: StudyData,
  conversationId: string,
  subjectId: string | null,
  now = Date.now(),
): StudyChange<StudyConversation> {
  const conversation = data.conversations.find((item) => item.id === conversationId);
  if (!conversation) return { ok: false, data, error: "This conversation no longer exists." };
  if (subjectId !== null && !data.subjects.some((subject) => subject.id === subjectId)) {
    return { ok: false, data, error: "That subject no longer exists." };
  }
  if (conversation.subjectId === subjectId) return { ok: true, data, value: conversation };
  const updated: StudyConversation = { ...conversation, subjectId, updatedAt: now };
  return {
    ok: true,
    data: { ...data, conversations: [updated, ...data.conversations.filter((item) => item.id !== conversationId)] },
    value: updated,
  };
}

export function deleteConversation(data: StudyData, conversationId: string): StudyData {
  return { ...data, conversations: data.conversations.filter((item) => item.id !== conversationId) };
}

const cardKindOf = (value: unknown): StudyCardKind => (value === "question" ? "question" : "card");

/** A card is due when its scheduled time has passed. Duplicate prompts in one
 * subject are refused, because two identical prompts hide each other. */
export function addCard(
  data: StudyData,
  input: { subjectId: string; documentId?: string | null; kind?: StudyCardKind; front: string; back: string },
  now = Date.now(),
): StudyChange<StudyCard> {
  if (!data.subjects.some((subject) => subject.id === input.subjectId)) {
    return { ok: false, data, error: "Choose a subject first." };
  }
  const front = cleanText(input.front, MAX_CARD_FRONT);
  const back = cleanText(input.back, MAX_CARD_BACK);
  if (!front) return { ok: false, data, error: "Enter the prompt or question." };
  if (!back) return { ok: false, data, error: "Enter the answer." };
  if (data.cards.length >= MAX_CARDS) {
    return { ok: false, data, error: `You can keep up to ${MAX_CARDS} cards.` };
  }
  if (data.cards.some((card) => card.subjectId === input.subjectId && card.front.toLowerCase() === front.toLowerCase())) {
    return { ok: false, data, error: "This subject already has a card with that prompt." };
  }
  const documentId = input.documentId && data.documents.some((document) => document.id === input.documentId)
    ? input.documentId
    : null;
  const card: StudyCard = {
    id: studyId("card"),
    subjectId: input.subjectId,
    documentId,
    kind: cardKindOf(input.kind),
    front,
    back,
    createdAt: now,
    box: 0,
    dueAt: now,
    reviews: 0,
    lastReviewedAt: null,
  };
  return { ok: true, data: { ...data, cards: [...data.cards, card] }, value: card };
}

export function updateCard(
  data: StudyData,
  cardId: string,
  input: { front?: string; back?: string; kind?: StudyCardKind },
): StudyChange<StudyCard> {
  const card = data.cards.find((item) => item.id === cardId);
  if (!card) return { ok: false, data, error: "This card no longer exists." };
  const front = cleanText(input.front ?? card.front, MAX_CARD_FRONT);
  const back = cleanText(input.back ?? card.back, MAX_CARD_BACK);
  if (!front) return { ok: false, data, error: "Enter the prompt or question." };
  if (!back) return { ok: false, data, error: "Enter the answer." };
  if (
    data.cards.some(
      (item) =>
        item.id !== cardId &&
        item.subjectId === card.subjectId &&
        item.front.toLowerCase() === front.toLowerCase(),
    )
  ) {
    return { ok: false, data, error: "This subject already has a card with that prompt." };
  }
  const updated: StudyCard = {
    ...card,
    front,
    back,
    kind: cardKindOf(input.kind ?? card.kind),
  };
  return {
    ok: true,
    data: { ...data, cards: data.cards.map((item) => (item.id === cardId ? updated : item)) },
    value: updated,
  };
}

export function moveCard(data: StudyData, cardId: string, subjectId: string): StudyChange<StudyCard> {
  const card = data.cards.find((item) => item.id === cardId);
  if (!card) return { ok: false, data, error: "This card no longer exists." };
  if (!data.subjects.some((subject) => subject.id === subjectId)) {
    return { ok: false, data, error: "That subject no longer exists." };
  }
  if (card.subjectId === subjectId) return { ok: true, data, value: card };
  if (
    data.cards.some(
      (item) =>
        item.id !== cardId &&
        item.subjectId === subjectId &&
        item.front.toLowerCase() === card.front.toLowerCase(),
    )
  ) {
    return { ok: false, data, error: "The new subject already has a card with that prompt." };
  }
  const document = card.documentId ? data.documents.find((item) => item.id === card.documentId) : null;
  const updated: StudyCard = {
    ...card,
    subjectId,
    documentId: document && document.subjectId === subjectId ? document.id : null,
  };
  return {
    ok: true,
    data: { ...data, cards: data.cards.map((item) => (item.id === cardId ? updated : item)) },
    value: updated,
  };
}

/** Copies a card without resetting its review schedule. The copy gets a new id
 * and a prompt suffix that keeps it unique inside its subject. */
export function duplicateCard(data: StudyData, cardId: string, now = Date.now()): StudyChange<StudyCard> {
  const card = data.cards.find((item) => item.id === cardId);
  if (!card) return { ok: false, data, error: "This card no longer exists." };
  if (data.cards.length >= MAX_CARDS) {
    return { ok: false, data, error: `You can keep up to ${MAX_CARDS} cards.` };
  }
  const used = new Set(
    data.cards.filter((item) => item.subjectId === card.subjectId).map((item) => item.front.toLowerCase()),
  );
  let copyNumber = 1;
  let front = "";
  do {
    const suffix = copyNumber === 1 ? " (copy)" : ` (copy ${copyNumber})`;
    front = `${card.front.slice(0, MAX_CARD_FRONT - suffix.length).trimEnd()}${suffix}`;
    copyNumber += 1;
  } while (used.has(front.toLowerCase()));
  const copy: StudyCard = {
    ...card,
    id: studyId("card"),
    front,
    createdAt: now,
    box: card.box,
    dueAt: card.dueAt,
    reviews: card.reviews,
    lastReviewedAt: card.lastReviewedAt,
  };
  return { ok: true, data: { ...data, cards: [...data.cards, copy] }, value: copy };
}

export function removeCard(data: StudyData, cardId: string): StudyData {
  return { ...data, cards: data.cards.filter((card) => card.id !== cardId) };
}

export function removeSession(data: StudyData, sessionId: string): StudyData {
  return { ...data, sessions: data.sessions.filter((session) => session.id !== sessionId) };
}

export type StudyCardGrade = "again" | "good" | "easy";

/** Grading moves the card between boxes: again sends it back to 0 and it is due
 * at once, good moves one box, easy moves two. The next due time comes from the
 * box, so a well-known card stops appearing in every practice session. */
export function gradeCard(data: StudyData, cardId: string, grade: StudyCardGrade, now = Date.now()): StudyData {
  const cards = data.cards.map((card) => {
    if (card.id !== cardId) return card;
    const step = grade === "again" ? -MAX_CARD_BOX : grade === "easy" ? 2 : 1;
    const box = Math.min(MAX_CARD_BOX, Math.max(0, card.box + step));
    return {
      ...card,
      box,
      dueAt: now + CARD_BOX_DAYS[box] * 24 * 60 * 60 * 1000,
      reviews: card.reviews + 1,
      lastReviewedAt: now,
    };
  });
  return { ...data, cards };
}

/** The practice order: due cards first, lowest box first. `includeFuture` takes
 * cards that are not due yet, for a deliberate extra round. */
export function practiceQueue(
  data: StudyData,
  options: { subjectId?: string | null; includeFuture?: boolean; limit?: number } = {},
  now = Date.now(),
): StudyCard[] {
  const requested = options.limit ?? (options.includeFuture ? PRACTICE_ALL_LIMIT : PRACTICE_DUE_LIMIT);
  const limit = Math.min(MAX_CARDS, Math.max(1, Math.round(requested)));
  return data.cards
    .filter(
      (card) =>
        (!options.subjectId || card.subjectId === options.subjectId) &&
        (options.includeFuture === true || card.dueAt <= now),
    )
    .sort((a, b) => a.box - b.box || a.dueAt - b.dueAt || a.createdAt - b.createdAt)
    .slice(0, limit);
}

export interface StudyCardStats {
  total: number;
  due: number;
  perSubject: Record<string, { total: number; due: number }>;
}

export function cardStats(data: StudyData, now = Date.now()): StudyCardStats {
  const stats: StudyCardStats = { total: 0, due: 0, perSubject: {} };
  for (const card of data.cards) {
    const due = card.dueAt <= now;
    stats.total += 1;
    if (due) stats.due += 1;
    const entry = stats.perSubject[card.subjectId] ?? { total: 0, due: 0 };
    entry.total += 1;
    if (due) entry.due += 1;
    stats.perSubject[card.subjectId] = entry;
  }
  return stats;
}

/** Sessions shorter than 30 seconds are noise, not study time. Newest first. */
export function addSession(
  data: StudyData,
  input: {
    subjectId: string | null;
    kind: StudyKind;
    startedAt: number;
    endedAt: number;
    seconds: number;
    notes?: string;
  },
): StudyChange<StudySessionRecord> {
  const seconds = Math.min(MAX_SESSION_SECONDS, Math.max(0, Math.round(input.seconds)));
  if (seconds < MIN_SESSION_SECONDS) {
    return { ok: false, data, error: "A session under 30 seconds is not saved." };
  }
  const subjectId =
    input.subjectId && data.subjects.some((subject) => subject.id === input.subjectId)
      ? input.subjectId
      : null;
  const session: StudySessionRecord = {
    id: studyId("session"),
    subjectId,
    kind: kindOf(input.kind),
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    seconds,
    notes: cleanText(input.notes, MAX_SESSION_NOTES),
  };
  const sessions = [session, ...data.sessions].slice(0, MAX_SESSIONS);
  return { ok: true, data: { ...data, sessions }, value: session };
}

export function startTimer(data: StudyData, subjectId: string | null, kind: StudyKind, now = Date.now()): StudyData {
  return {
    ...data,
    timer: {
      startedAt: now,
      accumulatedSeconds: 0,
      subjectId: subjectId && data.subjects.some((subject) => subject.id === subjectId) ? subjectId : null,
      kind: kindOf(kind),
      targetSeconds: data.timer.targetSeconds,
    },
  };
}

export function pauseTimer(data: StudyData, now = Date.now()): StudyData {
  if (data.timer.startedAt === null) return data;
  const accumulatedSeconds = Math.min(
    MAX_SESSION_SECONDS,
    data.timer.accumulatedSeconds + Math.max(0, Math.round((now - data.timer.startedAt) / 1000)),
  );
  return { ...data, timer: { ...data.timer, startedAt: null, accumulatedSeconds } };
}

export function resumeTimer(data: StudyData, now = Date.now()): StudyData {
  if (data.timer.startedAt !== null) return data;
  if (data.timer.accumulatedSeconds <= 0) return startTimer(data, data.timer.subjectId, data.timer.kind, now);
  return { ...data, timer: { ...data.timer, startedAt: now } };
}

export function resetTimer(data: StudyData): StudyData {
  return {
    ...data,
    timer: {
      startedAt: null,
      accumulatedSeconds: 0,
      subjectId: data.timer.subjectId,
      kind: data.timer.kind,
      targetSeconds: data.timer.targetSeconds,
    },
  };
}

/** Set the countdown length. 0 means no countdown: the timer counts up. */
export function setTimerTarget(data: StudyData, seconds: number): StudyData {
  const targetSeconds = Math.min(
    MAX_SESSION_SECONDS,
    Math.max(0, Math.round(Number(seconds) || 0)),
  );
  return { ...data, timer: { ...data.timer, targetSeconds } };
}

/** Remaining countdown seconds, or null when the timer counts up. */
export function timerRemaining(timer: StudyTimer, now = Date.now()): number | null {
  if (timer.targetSeconds <= 0) return null;
  return Math.max(0, timer.targetSeconds - elapsedSeconds(timer, now));
}

/** Pause the timer at its countdown target when it runs out. */
export function expireTimer(data: StudyData): StudyData {
  const target = data.timer.targetSeconds;
  if (target <= 0 || data.timer.startedAt === null) return data;
  return { ...data, timer: { ...data.timer, startedAt: null, accumulatedSeconds: target } };
}

export function elapsedSeconds(timer: StudyTimer, now = Date.now()): number {
  const live = timer.startedAt === null ? 0 : Math.max(0, Math.round((now - timer.startedAt) / 1000));
  return Math.min(MAX_SESSION_SECONDS, timer.accumulatedSeconds + live);
}

/** Stops the timer and saves the session in one step. A too-short session
 * returns an error and leaves the timer untouched, so the user can keep going. */
export function finishTimer(data: StudyData, notes: string, now = Date.now()): StudyChange<StudySessionRecord> {
  const timer = data.timer;
  const seconds = elapsedSeconds(timer, now);
  const startedAt = timer.startedAt === null
    ? now - timer.accumulatedSeconds * 1000
    : now - seconds * 1000;
  const saved = addSession(data, {
    subjectId: timer.subjectId,
    kind: timer.kind,
    startedAt,
    endedAt: now,
    seconds,
    notes,
  });
  if (!saved.ok) return saved;
  return { ...saved, data: resetTimer(saved.data) };
}

export interface StudyStats {
  subjectCount: number;
  documentCount: number;
  sessionCount: number;
  totalSeconds: number;
  weekSeconds: number;
  weekSessions: number;
  subjectTotals: Record<string, number>;
}

/** `weekSeconds` covers the last seven days, measured from each session's end. */
export function studyStats(data: StudyData, now = Date.now()): StudyStats {
  const weekStart = now - 7 * 24 * 60 * 60 * 1000;
  const subjectTotals: Record<string, number> = {};
  let totalSeconds = 0;
  let weekSeconds = 0;
  let weekSessions = 0;
  for (const session of data.sessions) {
    totalSeconds += session.seconds;
    if (session.subjectId) subjectTotals[session.subjectId] = (subjectTotals[session.subjectId] ?? 0) + session.seconds;
    if (session.endedAt >= weekStart) {
      weekSeconds += session.seconds;
      weekSessions += 1;
    }
  }
  return {
    subjectCount: data.subjects.length,
    documentCount: data.documents.length,
    sessionCount: data.sessions.length,
    totalSeconds,
    weekSeconds,
    weekSessions,
    subjectTotals,
  };
}

export function formatStudyDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) return `${safe} s`;
  if (safe < 3600) return `${Math.round(safe / 60)} min`;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.round((safe % 3600) / 60);
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/** Timer readout: 04:12, or 1:04:12 past the hour. */
export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const rest = safe % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${pad(minutes)}:${pad(rest)}`;
}

export function documentTitleFromFile(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "").trim();
  return (base || "Untitled material").slice(0, MAX_DOCUMENT_TITLE);
}
