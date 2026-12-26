import type { StudyMenuAction, StudyMenuApi } from "./StudyContextMenu";
import {
  MAX_CONVERSATION_TITLE,
  MAX_DOCUMENT_TITLE,
  MAX_SUBJECT_NAME,
  MAX_TAB_GROUP_NAME,
  SUBJECT_COLORS,
  assignDocumentsToTabGroup,
  createTabGroup,
  deleteConversation,
  duplicateCard,
  moveCard,
  moveConversation,
  moveDocument,
  removeCard,
  removeDocument,
  removeSession,
  removeSubject,
  removeTabGroup,
  renameConversation,
  renameDocument,
  renameSubject,
  renameTabGroup,
  setSubjectColor,
  setTabGroupCollapsed,
  setTabGroupColor,
  updateCard,
} from "./studyData";
import type {
  StudyCard,
  StudyChange,
  StudyConversation,
  StudyData,
  StudyDocument,
  StudyMessage,
  StudySessionRecord,
  StudySubject,
  StudyTabGroup,
} from "./studyData";
import { deleteStudyFile } from "./studyFiles";
import { documentFormat, formatLabel } from "./studyFormats";
import { selectionFromPages, selectionFromSheet, splitSheets } from "./studySelection";
import type { StudySelection } from "./studySelection";

const COLOR_NAMES: Record<string, string> = {
  "#14a866": "Green",
  "#536ba8": "Slate blue",
  "#b26b2f": "Amber",
  "#7b5bb8": "Violet",
  "#2f8f9d": "Teal",
  "#c0495f": "Rose",
};

const short = (text: string, max = 70) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString();

export interface StudyMenuDeps {
  data: StudyData;
  menu: StudyMenuApi;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
  openSubject: (subjectId: string) => void;
  openDocument: (documentId: string) => void;
  openConversation: (conversationId: string) => void;
  openPractice: (subjectId: string, mode: "due" | "all") => void;
  /** Reader tab actions. */
  onCloseTab?: (documentId: string) => void;
  onCloseOtherTabs?: (documentId: string) => void;
  /** Tab strip grouping (Chromium-style groups in the header). */
  onAssignTabGroup?: (documentId: string, groupId: string | null) => void;
  onCreateTabGroupFromTab?: (documentId: string, name: string) => void;
  onCloseGroupTabs?: (documentIds: string[]) => void;
  /** Called after a destructive action changes the selected item. */
  onSubjectRemoved?: (subjectId: string) => void;
  onDocumentRemoved?: (documentId: string) => void;
  onConversationRemoved?: (conversationId: string) => void;
  onSelectPage?: (page: number) => void;
  onSelectSheet?: (sheet: string) => void;
  onClearSelection?: () => void;
  onAddNote?: (text: string) => void;
  onOpenNotes?: () => void;
  onCopyText?: (text: string) => Promise<void>;
}

function applyChange<T>(
  deps: StudyMenuDeps,
  change: StudyChange<T>,
  okMessage?: string,
): boolean {
  if (!change.ok) {
    deps.onNotice(change.error ?? "That change could not be saved.", "warn");
    return false;
  }
  deps.onChange(change.data);
  if (okMessage) deps.onNotice(okMessage);
  return true;
}

function subjectNameOf(data: StudyData, subjectId: string | null): string {
  return data.subjects.find((subject) => subject.id === subjectId)?.name ?? "No subject";
}

function moveSubjectChoices(
  deps: StudyMenuDeps,
  currentId: string | null,
  emptyReason: string,
  onPick: (subjectId: string | null) => void,
): StudyMenuAction[] {
  return [
    {
      id: "move-none",
      label: "No subject",
      icon: currentId === null ? "check" : "folder",
      disabled: currentId === null,
      disabledReason: currentId === null ? "Already has no subject." : undefined,
      onSelect: () => onPick(null),
    },
    ...deps.data.subjects.map((subject) => ({
      id: `move-${subject.id}`,
      label: subject.name,
      icon: currentId === subject.id ? "check" : "folder",
      disabled: currentId === subject.id,
      disabledReason: currentId === subject.id ? "Already in this subject." : undefined,
      onSelect: () => onPick(subject.id),
    })),
  ].filter((item, index) => index === 0 || !item.disabled || item.id === `move-${currentId}`) as StudyMenuAction[] ||
    [{ id: "move-none-disabled", label: emptyReason, disabled: true }];
}

function subjectMoveParent(
  deps: StudyMenuDeps,
  currentId: string | null,
  onPick: (subjectId: string | null) => void,
): StudyMenuAction {
  const hasTargets = deps.data.subjects.some((subject) => subject.id !== currentId) || currentId !== null;
  const children = moveSubjectChoices(deps, currentId, "No subjects available.", onPick);
  if (!hasTargets) {
    return {
      id: "move",
      label: "Move to subject",
      icon: "move",
      disabled: true,
      disabledReason: "No other subject exists yet.",
    };
  }
  return { id: "move", label: "Move to subject", icon: "move", children };
}

export function subjectMenuActions(deps: StudyMenuDeps, subject: StudySubject): StudyMenuAction[] {
  const { data, menu } = deps;
  const documents = data.documents.filter((document) => document.subjectId === subject.id);
  const cards = data.cards.filter((card) => card.subjectId === subject.id);
  const sessions = data.sessions.filter((session) => session.subjectId === subject.id);
  const linkedChats = data.conversations.filter(
    (chat) => chat.subjectId === subject.id || (chat.documentId && documents.some((doc) => doc.id === chat.documentId)),
  );
  return [
    {
      id: "open",
      label: "Open",
      icon: "folder",
      onSelect: () => deps.openSubject(subject.id),
    },
    {
      id: "rename",
      label: "Rename",
      icon: "edit",
      onSelect: () =>
        menu.prompt({
          title: "Rename subject",
          label: "Subject name",
          initialValue: subject.name,
          maxLength: MAX_SUBJECT_NAME,
          confirmLabel: "Rename",
          onConfirm: (value) => {
            if (value === subject.name) return;
            applyChange(
              deps,
              renameSubject(data, subject.id, value),
              `Renamed to “${short(value, 80)}”.`,
            );
          },
        }),
    },
    {
      id: "color",
      label: "Change color",
      icon: "spark",
      children: SUBJECT_COLORS.map((color) => ({
        id: `color-${color}`,
        label: COLOR_NAMES[color] ?? color,
        icon: color === subject.color ? "check" : undefined,
        disabled: color === subject.color,
        disabledReason: color === subject.color ? "Current color." : undefined,
        onSelect: () => {
          applyChange(deps, setSubjectColor(data, subject.id, color), "Subject color changed.");
        },
      })),
    },
    {
      id: "details",
      label: "View details",
      icon: "info",
      onSelect: () =>
        menu.details({
          title: subject.name,
          rows: [
            { label: "Type", value: "Subject" },
            { label: "Materials", value: String(documents.length) },
            { label: "Cards", value: String(cards.length) },
            { label: "Sessions", value: String(sessions.length) },
            { label: "Created", value: formatDate(subject.createdAt) },
          ],
        }),
    },
    {
      id: "delete",
      label: "Delete subject…",
      icon: "close",
      danger: true,
      separatorBefore: true,
      onSelect: () =>
        menu.confirm({
          title: `Delete “${subject.name}”?`,
          message: `This permanently removes the subject, its ${documents.length === 1 ? "1 material" : `${documents.length} materials`} (including stored files), its ${cards.length === 1 ? "1 card" : `${cards.length} cards`} and its ${sessions.length === 1 ? "1 session" : `${sessions.length} sessions`} from this device. ${linkedChats.length === 1 ? "1 conversation stays in Chats without this subject." : `${linkedChats.length} conversations stay in Chats without this subject.`} This cannot be undone.`,
          confirmLabel: "Delete subject",
          onConfirm: () => {
            for (const document of documents) void deleteStudyFile(document.id);
            deps.onChange(removeSubject(data, subject.id));
            deps.onSubjectRemoved?.(subject.id);
            deps.onNotice(`Deleted “${subject.name}” and its material.`);
          },
        }),
    },
  ];
}

/** Tab-group actions appended to a document tab's context menu. Shown only
 *  when the surface wired the group callbacks, so Library/search menus are
 *  unaffected. */
function tabGroupMenuChoices(
  deps: StudyMenuDeps,
  document: StudyDocument,
): StudyMenuAction[] {
  const { data, menu } = deps;
  if (!deps.onAssignTabGroup) return [];
  const currentGroup = data.tabGroups.find((group) => group.memberIds.includes(document.id)) ?? null;
  const otherGroups = data.tabGroups.filter((group) => group.id !== currentGroup?.id);
  const actions: StudyMenuAction[] = [
    {
      id: "tab-group-new",
      label: "Add to new group…",
      icon: "add",
      onSelect: () =>
        menu.prompt({
          title: "New tab group",
          label: "Group name",
          initialValue: "",
          maxLength: MAX_TAB_GROUP_NAME,
          confirmLabel: "Create group",
          onConfirm: (value) => {
            if (deps.onCreateTabGroupFromTab) deps.onCreateTabGroupFromTab(document.id, value);
          },
        }),
    },
  ];
  if (otherGroups.length > 0) {
    actions.push({
      id: "tab-group-move",
      label: "Move to group",
      icon: "move",
      children: otherGroups.map((group) => ({
        id: `tab-group-move-${group.id}`,
        label: group.name,
        icon: "folder",
        onSelect: () => deps.onAssignTabGroup?.(document.id, group.id),
      })),
    });
  }
  if (currentGroup) {
    actions.push({
      id: "tab-group-remove",
      label: `Remove from “${short(currentGroup.name, 30)}”`,
      icon: "close",
      onSelect: () => deps.onAssignTabGroup?.(document.id, null),
    });
  }
  return actions.length > 0 ? [{ ...actions[0], separatorBefore: true }, ...actions.slice(1)] : [];
}

/** Menu for a tab-group chip in the Study header strip: rename, recolor,
 *  collapse, close every tab in the group, or dissolve the group (its tabs
 *  stay open, ungrouped). */
export function tabGroupMenuActions(deps: StudyMenuDeps, group: StudyTabGroup): StudyMenuAction[] {
  const { data, menu } = deps;
  const memberTabs = group.memberIds.filter((id) => data.documents.some((document) => document.id === id));
  const actions: StudyMenuAction[] = [
    {
      id: "group-collapse",
      label: group.collapsed ? "Expand group" : "Collapse group",
      icon: group.collapsed ? "chevron-right" : "chevron",
      onSelect: () => {
        applyChange(deps, { ok: true, data: setTabGroupCollapsed(data, group.id, !group.collapsed) });
      },
    },
    {
      id: "group-rename",
      label: "Rename group",
      icon: "edit",
      onSelect: () =>
        menu.prompt({
          title: "Rename tab group",
          label: "Group name",
          initialValue: group.name,
          maxLength: MAX_TAB_GROUP_NAME,
          confirmLabel: "Rename",
          onConfirm: (value) => {
            if (value === group.name) return;
            applyChange(deps, renameTabGroup(data, group.id, value));
          },
        }),
    },
    {
      id: "group-color",
      label: "Group color",
      icon: "pen",
      children: SUBJECT_COLORS.map((color) => ({
        id: `group-color-${color}`,
        label: COLOR_NAMES[color] ?? color,
        icon: group.color === color ? "check" : "circle",
        onSelect: () => {
          applyChange(deps, { ok: true, data: setTabGroupColor(data, group.id, color) });
        },
      })),
    },
    {
      id: "group-close-tabs",
      label: "Close all tabs in group",
      icon: "close",
      disabled: memberTabs.length === 0,
      disabledReason: memberTabs.length === 0 ? "No open tabs in this group." : undefined,
      onSelect: () => deps.onCloseGroupTabs?.(memberTabs),
    },
    {
      id: "group-remove",
      label: "Remove group",
      icon: "close",
      danger: true,
      separatorBefore: true,
      onSelect: () => {
        applyChange(deps, { ok: true, data: removeTabGroup(data, group.id) }, "Group removed; its tabs stay open.");
      },
    },
  ];
  return actions;
}

export function documentMenuActions(
  deps: StudyMenuDeps,
  document: StudyDocument,
  options: { inTab?: boolean; openTabCount?: number } = {},
): StudyMenuAction[] {
  const { data, menu } = deps;
  const format = documentFormat(document);
  const subject = data.subjects.find((item) => item.id === document.subjectId) ?? null;
  const otherSubjects = data.subjects.filter((subjectItem) => subjectItem.id !== document.subjectId);
  const linkedCards = data.cards.filter((card) => card.documentId === document.id).length;
  const linkedChats = data.conversations.filter((chat) => chat.documentId === document.id).length;
  const actions: StudyMenuAction[] = [
    {
      id: "open",
      label: "Open",
      icon: "file",
      onSelect: () => deps.openDocument(document.id),
    },
  ];
  if (options.inTab && deps.onCloseTab) {
    actions.push({
      id: "close-tab",
      label: "Close tab",
      icon: "close",
      onSelect: () => deps.onCloseTab?.(document.id),
    });
    if ((options.openTabCount ?? 1) > 1 && deps.onCloseOtherTabs) {
      actions.push({
        id: "close-other-tabs",
        label: "Close other tabs",
        icon: "close",
        onSelect: () => deps.onCloseOtherTabs?.(document.id),
      });
    }
    actions.push(...tabGroupMenuChoices(deps, document));
  }
  actions.push(
    {
      id: "rename",
      label: "Rename",
      icon: "edit",
      onSelect: () =>
        menu.prompt({
          title: "Rename material",
          label: "Material title",
          initialValue: document.title,
          maxLength: MAX_DOCUMENT_TITLE,
          confirmLabel: "Rename",
          onConfirm: (value) => {
            if (value === document.title) return;
            applyChange(deps, renameDocument(data, document.id, value), `Renamed to “${short(value, 80)}”.`);
          },
        }),
    },
    otherSubjects.length > 0
      ? {
          id: "move",
          label: "Move to subject",
          icon: "move",
          children: otherSubjects.map((target) => ({
            id: `move-${target.id}`,
            label: target.name,
            icon: "folder",
            onSelect: () => {
              applyChange(deps, moveDocument(data, document.id, target.id), `Moved to “${target.name}”.`);
            },
          })),
        }
      : {
          id: "move",
          label: "Move to subject",
          icon: "move",
          disabled: true,
          disabledReason: "No other subject exists yet.",
        },
    {
      id: "copy-reference",
      label: "Copy reference",
      icon: "copy",
      onSelect: async () => {
        const reference = `${document.title} — ${subject?.name ?? "No subject"} (${formatLabel(format)})`;
        const clipboard = globalThis.navigator?.clipboard;
        if (!clipboard?.writeText) throw new Error("The clipboard is not available in this window.");
        await clipboard.writeText(reference);
        deps.onNotice("Copied the document reference.");
      },
    },
    {
      id: "details",
      label: "View details",
      icon: "info",
      onSelect: () => {
        const rows = [
          { label: "Title", value: document.title },
          { label: "Subject", value: subject?.name ?? "No subject" },
          { label: "Type", value: formatLabel(format) },
          ...(document.pages > 0 ? [{ label: "Pages", value: String(document.pages) }] : []),
          ...(document.sourceName ? [{ label: "File", value: document.sourceName }] : []),
          ...(document.sourceSize ? [{ label: "Size", value: `${Math.max(1, Math.round(document.sourceSize / 1024)).toLocaleString()} KB` }] : []),
          { label: "Text", value: document.text ? `${document.text.length.toLocaleString()} characters` : "No selectable text" },
          { label: "Notes", value: document.notes ? `${document.notes.length.toLocaleString()} characters` : "No notes" },
          { label: "Cards", value: String(linkedCards) },
          { label: "Chats", value: String(linkedChats) },
          { label: "Added", value: formatDate(document.addedAt) },
        ];
        menu.details({ title: document.title, rows });
      },
    },
    {
      id: "remove",
      label: "Remove material…",
      icon: "close",
      danger: true,
      separatorBefore: true,
      onSelect: () =>
        menu.confirm({
          title: `Remove “${document.title}”?`,
          message: `This permanently removes this material from the Study library on this device, including its stored file. ${linkedCards === 0 ? "No cards are linked." : linkedCards === 1 ? "Its 1 linked card stays, without the material link." : `Its ${linkedCards} linked cards stay, without the material link.`} ${linkedChats === 0 ? "No conversations are linked." : linkedChats === 1 ? "Its 1 linked conversation stays." : `Its ${linkedChats} linked conversations stay.`} This cannot be undone.`,
          confirmLabel: "Remove material",
          onConfirm: () => {
            void deleteStudyFile(document.id);
            deps.onChange(removeDocument(data, document.id));
            deps.onDocumentRemoved?.(document.id);
            deps.onNotice(`Removed “${document.title}”.`);
          },
        }),
    },
  );
  return actions;
}

export function conversationMenuActions(deps: StudyMenuDeps, conversation: StudyConversation): StudyMenuAction[] {
  const { data, menu } = deps;
  const subject = subjectNameOf(data, conversation.subjectId);
  const linkedDocument = data.documents.find((document) => document.id === conversation.documentId) ?? null;
  return [
    {
      id: "open",
      label: "Open",
      icon: "chat",
      onSelect: () => deps.openConversation(conversation.id),
    },
    {
      id: "rename",
      label: "Rename",
      icon: "edit",
      onSelect: () =>
        menu.prompt({
          title: "Rename conversation",
          label: "Conversation title",
          initialValue: conversation.title,
          maxLength: MAX_CONVERSATION_TITLE,
          confirmLabel: "Rename",
          onConfirm: (value) => {
            if (value === conversation.title) return;
            applyChange(
              deps,
              renameConversation(data, conversation.id, value),
              `Renamed to “${short(value, 80)}”.`,
            );
          },
        }),
    },
    subjectMoveParent(deps, conversation.subjectId, (subjectId) => {
      applyChange(
        deps,
        moveConversation(data, conversation.id, subjectId),
        subjectId ? `Moved to “${subjectNameOf(data, subjectId)}”.` : "Moved to No subject.",
      );
    }),
    {
      id: "details",
      label: "View details",
      icon: "info",
      onSelect: () =>
        menu.details({
          title: conversation.title,
          rows: [
            { label: "Type", value: "Conversation" },
            { label: "Subject", value: subject },
            { label: "Material", value: linkedDocument?.title ?? "No linked material" },
            {
              label: "Messages",
              value: conversation.messages.length === 1 ? "1 message" : `${conversation.messages.length} messages`,
            },
            { label: "Updated", value: new Date(conversation.updatedAt).toLocaleString() },
          ],
        }),
    },
    {
      id: "delete",
      label: "Delete conversation…",
      icon: "close",
      danger: true,
      separatorBefore: true,
      onSelect: () =>
        menu.confirm({
          title: `Delete “${conversation.title}”?`,
          message: `This permanently deletes this conversation and its ${conversation.messages.length === 1 ? "1 message" : `${conversation.messages.length} messages`} from this device. Materials, cards and other conversations stay. This cannot be undone.`,
          confirmLabel: "Delete conversation",
          onConfirm: () => {
            deps.onChange(deleteConversation(data, conversation.id));
            deps.onConversationRemoved?.(conversation.id);
            deps.onNotice("Conversation deleted.");
          },
        }),
    },
  ];
}

export function cardMenuActions(deps: StudyMenuDeps, card: StudyCard): StudyMenuAction[] {
  const { data, menu } = deps;
  const subject = subjectNameOf(data, card.subjectId);
  const linkedDocument = data.documents.find((document) => document.id === card.documentId) ?? null;
  const otherSubjects = data.subjects.filter((subjectItem) => subjectItem.id !== card.subjectId);
  return [
    {
      id: "open",
      label: "Open in subject",
      icon: "folder",
      onSelect: () => deps.openSubject(card.subjectId),
    },
    {
      id: "edit",
      label: "Edit",
      icon: "edit",
      onSelect: () =>
        menu.editCard({
          card,
          onSave: (input) => {
            applyChange(deps, updateCard(data, card.id, input), "Card updated.");
          },
        }),
    },
    {
      id: "duplicate",
      label: "Duplicate",
      icon: "copy",
      onSelect: () => {
        const result = duplicateCard(data, card.id);
        if (!result.ok) {
          deps.onNotice(result.error ?? "The card could not be duplicated.", "warn");
          return;
        }
        deps.onChange(result.data);
        deps.onNotice("Card duplicated with the same review schedule.");
      },
    },
    otherSubjects.length > 0
      ? {
          id: "move",
          label: "Move to subject",
          icon: "move",
          children: otherSubjects.map((target) => ({
            id: `move-${target.id}`,
            label: target.name,
            icon: "folder",
            onSelect: () => {
              applyChange(deps, moveCard(data, card.id, target.id), `Moved to “${target.name}”.`);
            },
          })),
        }
      : {
          id: "move",
          label: "Move to subject",
          icon: "move",
          disabled: true,
          disabledReason: "No other subject exists yet.",
        },
    {
      id: "details",
      label: "View details",
      icon: "info",
      onSelect: () =>
        menu.details({
          title: short(card.front, 80),
          rows: [
            { label: "Type", value: card.kind === "question" ? "Question card" : "Flashcard" },
            { label: "Subject", value: subject },
            { label: "Material", value: linkedDocument?.title ?? "No linked material" },
            { label: "Stage", value: `Box ${card.box + 1}` },
            { label: "Reviews", value: String(card.reviews) },
            { label: "Due", value: card.dueAt <= Date.now() ? "Due now" : formatDate(card.dueAt) },
            { label: "Created", value: formatDate(card.createdAt) },
          ],
        }),
    },
    {
      id: "delete",
      label: "Delete card…",
      icon: "close",
      danger: true,
      separatorBefore: true,
      onSelect: () =>
        menu.confirm({
          title: "Delete this card?",
          message: `This permanently deletes the card “${short(card.front)}” from “${subject}”. Its review progress is removed with it. Materials, conversations and other cards stay. This cannot be undone.`,
          confirmLabel: "Delete card",
          onConfirm: () => {
            deps.onChange(removeCard(data, card.id));
            deps.onNotice("Card removed.");
          },
        }),
    },
  ];
}

export function deckMenuActions(deps: StudyMenuDeps, subject: StudySubject): StudyMenuAction[] {
  const { data, menu } = deps;
  const cards = data.cards.filter((card) => card.subjectId === subject.id);
  const due = cards.filter((card) => card.dueAt <= Date.now()).length;
  return [
    {
      id: "practice-due",
      label: due > 0 ? `Practice ${due} due` : "Practice due cards",
      icon: "layers",
      disabled: due === 0,
      disabledReason: due === 0 ? "No cards are due right now." : undefined,
      onSelect: () => deps.openPractice(subject.id, "due"),
    },
    {
      id: "practice-all",
      label: "Practice all cards",
      icon: "play",
      disabled: cards.length === 0,
      disabledReason: cards.length === 0 ? "This subject has no cards yet." : undefined,
      onSelect: () => deps.openPractice(subject.id, "all"),
    },
    {
      id: "open-subject",
      label: "Open subject",
      icon: "folder",
      onSelect: () => deps.openSubject(subject.id),
    },
    {
      id: "details",
      label: "View details",
      icon: "info",
      onSelect: () =>
        menu.details({
          title: subject.name,
          rows: [
            { label: "Type", value: "Flashcard deck" },
            { label: "Cards", value: String(cards.length) },
            { label: "Due now", value: String(due) },
            { label: "Materials", value: String(data.documents.filter((doc) => doc.subjectId === subject.id).length) },
          ],
        }),
    },
  ];
}

export function sessionMenuActions(deps: StudyMenuDeps, session: StudySessionRecord): StudyMenuAction[] {
  const { data, menu } = deps;
  const subject = subjectNameOf(data, session.subjectId);
  return [
    {
      id: "details",
      label: "View details",
      icon: "info",
      onSelect: () =>
        menu.details({
          title: "Study session",
          rows: [
            { label: "Subject", value: subject },
            { label: "Type", value: session.kind === "review" ? "Review session" : "Focus session" },
            { label: "Started", value: new Date(session.startedAt).toLocaleString() },
            { label: "Ended", value: new Date(session.endedAt).toLocaleString() },
            { label: "Duration", value: `${Math.round(session.seconds / 60)} min` },
            { label: "Notes", value: session.notes || "No notes" },
          ],
        }),
    },
    {
      id: "delete",
      label: "Delete session…",
      icon: "close",
      danger: true,
      separatorBefore: true,
      onSelect: () =>
        menu.confirm({
          title: "Delete this session?",
          message: `This permanently removes this ${Math.round(session.seconds / 60)}-minute session from your study history and statistics. This cannot be undone.`,
          confirmLabel: "Delete session",
          onConfirm: () => {
            deps.onChange(removeSession(data, session.id));
            deps.onNotice("Session deleted.");
          },
        }),
    },
  ];
}

/* ---------- document viewer, selection and AI message menus ---------- */

async function copyText(deps: StudyMenuDeps, text: string, message: string): Promise<void> {
  if (deps.onCopyText) {
    await deps.onCopyText(text);
    deps.onNotice(message);
    return;
  }
  const clipboard = globalThis.navigator?.clipboard ?? globalThis.window?.navigator?.clipboard;
  if (!clipboard?.writeText) throw new Error("The clipboard is not available in this window.");
  await clipboard.writeText(text);
  deps.onNotice(message);
}

export interface DocumentViewerMenuOptions {
  page: number;
  selection: StudySelection | null;
  /** Send an AI question with an explicit context selection (null = whole document). */
  onAsk: (prompt: string, selection?: StudySelection | null) => void;
  onSelectPage: (page: number) => void;
  onSelectSheet?: (sheet: string) => void;
  onClearSelection: () => void;
  onOpenNotes: () => void;
}

/** Context menu for the document surface. It changes with the target: selected
 *  text, a selected page/slide/range, or the document itself. */
export function documentViewerMenuActions(
  deps: StudyMenuDeps,
  document: StudyDocument,
  options: DocumentViewerMenuOptions,
): StudyMenuAction[] {
  const { menu } = deps;
  const format = documentFormat(document);
  const isDeck = format === "pptx" || format === "odp";
  const isWorkbook = format === "xlsx" || format === "xls" || format === "ods" || format === "csv";
  const selection = options.selection && options.selection.documentId === document.id ? options.selection : null;
  const ask = (prompt: string, contextSelection: StudySelection | null = selection) => {
    options.onAsk(prompt, contextSelection);
  };

  if (selection) {
    const hasText = selection.text.trim().length > 0;
    const actions: StudyMenuAction[] = [];
    if (selection.kind === "text") {
      actions.push(
        {
          id: "copy-selection",
          label: "Copy selected text",
          icon: "copy",
          disabled: !hasText,
          disabledReason: !hasText ? "No text is selected." : undefined,
          onSelect: () => copyText(deps, selection.text, "Copied the selected text."),
        },
        {
          id: "ask-selection",
          label: "Ask AI about selection",
          icon: "spark",
          onSelect: () => ask("Explain this selection."),
        },
        {
          id: "explain-selection",
          label: "Explain selection",
          icon: "spark",
          onSelect: () => ask("Explain this selection."),
        },
        {
          id: "simplify-selection",
          label: "Simplify selection",
          icon: "spark",
          onSelect: () => ask("Simplify this selection."),
        },
        {
          id: "summarize-selection",
          label: "Summarize selection",
          icon: "file",
          onSelect: () => ask("Summarize this selection."),
        },
        {
          id: "questions-selection",
          label: "Generate practice questions",
          icon: "layers",
          onSelect: () => ask("Generate practice questions from this selection."),
        },
        {
          id: "formulas-selection",
          label: "Extract important formulas",
          icon: "grid",
          onSelect: () => ask("Extract the important formulas from this selection."),
        },
        {
          id: "note-selection",
          label: "Add to notes",
          icon: "edit",
          disabled: !deps.onAddNote,
          disabledReason: !deps.onAddNote ? "Notes are not available for this document." : undefined,
          onSelect: () => deps.onAddNote?.(selection.text),
        },
        {
          id: "clear-selection",
          label: "Clear selection",
          icon: "close",
          separatorBefore: true,
          onSelect: options.onClearSelection,
        },
      );
      return actions;
    }

    const unit = selection.kind === "slide" ? "slide" : selection.kind === "pages" ? "page" : selection.kind === "range" || selection.kind === "sheet" ? "data" : "selection";
    actions.push(
      {
        id: "ask-selection",
        label: selection.kind === "slide" ? "Ask AI about selected slides" : selection.kind === "pages" ? "Ask AI about selected pages" : selection.kind === "range" || selection.kind === "sheet" ? "Ask AI about selected data" : "Ask AI about selection",
        icon: "spark",
        onSelect: () => ask(selection.kind === "slide" ? (selection.pages?.length === 1 ? "Explain this slide." : "Explain these slides.") : selection.kind === "pages" ? (selection.pages?.length === 1 ? "Explain this page." : "Explain these pages.") : "Explain this data."),
      },
      {
        id: "summarize-selection",
        label: selection.kind === "slide" ? "Summarize selected slides" : selection.kind === "pages" ? "Summarize selected pages" : "Summarize selected data",
        icon: "file",
        onSelect: () => ask(selection.kind === "slide" ? "Summarize these slides." : selection.kind === "pages" ? "Summarize these pages." : "Summarize this data."),
      },
      {
        id: "questions-selection",
        label: "Generate practice questions",
        icon: "layers",
        onSelect: () => ask("Generate practice questions from this selection."),
      },
    );
    if (selection.kind === "range" || selection.kind === "sheet") {
      actions.push({
        id: "formulas-selection",
        label: "Explain formulas",
        icon: "grid",
        onSelect: () => ask("Explain the formulas in this selection."),
      });
    }
    if (hasText) {
      actions.push({
        id: "copy-selection",
        label: "Copy selected content",
        icon: "copy",
        onSelect: () => copyText(deps, selection.text, "Copied the selected content."),
      });
    }
    actions.push({
      id: "clear-selection",
      label: "Clear selection",
      icon: "close",
      separatorBefore: true,
      onSelect: options.onClearSelection,
    });
    return actions;
  }

  const actions: StudyMenuAction[] = [
    {
      id: "ask-document",
      label: "Ask AI about this document",
      icon: "spark",
      onSelect: () => ask("Explain this document."),
    },
    {
      id: "summarize-document",
      label: "Summarize document",
      icon: "file",
      onSelect: () => ask("Summarize this document."),
    },
    {
      id: "explain-document",
      label: "Explain document",
      icon: "spark",
      onSelect: () => ask("Explain this document."),
    },
    {
      id: "questions-document",
      label: "Generate practice questions",
      icon: "layers",
      onSelect: () => ask("Generate practice questions from this document."),
    },
    {
      id: "revision-document",
      label: "Generate revision notes",
      icon: "edit",
      onSelect: () => ask("Create revision notes for this document."),
    },
  ];

  if (format === "pdf" || isDeck) {
    const unit = isDeck ? "slide" : "page";
    const pageSelection = selectionFromPages(document, [options.page]);
    actions.push(
      {
        id: "select-page",
        label: `Select this ${unit} for AI context`,
        icon: "check",
        separatorBefore: true,
        onSelect: () => options.onSelectPage(options.page),
      },
      {
        id: "ask-page",
        label: `Ask AI about this ${unit}`,
        icon: "spark",
        onSelect: () => {
          ask(`Explain this ${unit}.`, pageSelection);
        },
      },
      {
        id: "summarize-page",
        label: `Summarize this ${unit}`,
        icon: "file",
        onSelect: () => {
          ask(`Summarize this ${unit}.`, pageSelection);
        },
      },
      {
        id: "questions-page",
        label: `Generate questions from this ${unit}`,
        icon: "layers",
        onSelect: () => {
          ask(`Generate practice questions from this ${unit}.`, pageSelection);
        },
      },
    );
  } else if (isWorkbook && options.onSelectSheet) {
    const sheetName = document.text.match(/\[Sheet:\s*([^\]]+)\]/)?.[1]?.trim() || "Sheet 1";
    actions.push(
      {
        id: "select-sheet",
        label: "Select this sheet for AI context",
        icon: "grid",
        separatorBefore: true,
        onSelect: () => options.onSelectSheet?.(sheetName),
      },
      {
        id: "ask-sheet",
        label: "Ask AI about this sheet",
        icon: "spark",
        onSelect: () => {
          const sheetSelection = selectionFromSheet(document, sheetName, "", splitSheets(document.text)[sheetName] ?? "");
          ask("Explain this worksheet.", sheetSelection);
        },
      },
    );
  }

  actions.push(
    {
      id: "add-note",
      label: "Add note",
      icon: "edit",
      separatorBefore: true,
      onSelect: options.onOpenNotes,
    },
    {
      id: "document-info",
      label: "View document information",
      icon: "info",
      onSelect: () =>
        menu.details({
          title: document.title,
          rows: [
            { label: "Type", value: formatLabel(format) },
            { label: "Pages", value: document.pages > 0 ? String(document.pages) : "Not opened yet" },
            { label: "Text", value: document.text ? `${document.text.length.toLocaleString()} characters` : "No selectable text" },
            { label: "Notes", value: document.notes ? `${document.notes.length.toLocaleString()} characters` : "No notes" },
            { label: "Added", value: formatDate(document.addedAt) },
          ],
        }),
    },
  );
  return actions;
}

export interface MessageMenuOptions {
  onAsk: (prompt: string) => void;
  onOpenNotes?: () => void;
}

/** Context menu for one Study conversation message. Only real actions are
 *  shown; edit/delete/regenerate are omitted because the Study store does not
 *  support them yet. */
export function messageMenuActions(
  deps: StudyMenuDeps,
  message: StudyMessage,
  options: MessageMenuOptions,
): StudyMenuAction[] {
  const text = message.text.trim();
  if (message.role === "user") {
    return [
      {
        id: "copy-message",
        label: "Copy message",
        icon: "copy",
        disabled: !text,
        disabledReason: !text ? "This message is empty." : undefined,
        onSelect: () => copyText(deps, text, "Copied the message."),
      },
    ];
  }
  const actions: StudyMenuAction[] = [
    {
      id: "copy-response",
      label: "Copy response",
      icon: "copy",
      disabled: !text,
      disabledReason: !text ? "This response is empty." : undefined,
      onSelect: () => copyText(deps, text, "Copied the response."),
    },
    {
      id: "copy-markdown",
      label: "Copy as Markdown",
      icon: "copy",
      disabled: !text,
      disabledReason: !text ? "This response is empty." : undefined,
      onSelect: () => copyText(deps, text, "Copied the response as Markdown."),
    },
    {
      id: "explain-response",
      label: "Explain response",
      icon: "spark",
      onSelect: () => options.onAsk(`Explain this response:\n\n${short(text, 1200)}`),
    },
    {
      id: "summarize-response",
      label: "Summarize response",
      icon: "file",
      onSelect: () => options.onAsk(`Summarize this response:\n\n${short(text, 1200)}`),
    },
    {
      id: "questions-response",
      label: "Generate questions",
      icon: "layers",
      onSelect: () => options.onAsk(`Generate practice questions from this response:\n\n${short(text, 1200)}`),
    },
  ];
  if (deps.onAddNote) {
    actions.push({
      id: "save-note",
      label: "Save to study notes",
      icon: "edit",
      onSelect: () => deps.onAddNote?.(text),
    });
  }
  if (options.onOpenNotes) {
    actions.push({
      id: "open-notes",
      label: "Open notes",
      icon: "edit",
      onSelect: options.onOpenNotes,
    });
  }
  return actions;
}

