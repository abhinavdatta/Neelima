import { useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import type { StudyData } from "./studyData";
import { documentFormat, formatIcon, formatLabel } from "./studyFormats";
import { StudyMenuTrigger, useStudyMenu } from "./StudyContextMenu";
import type { StudyMenuAction } from "./StudyContextMenu";
import {
  conversationMenuActions,
  documentMenuActions,
  subjectMenuActions,
} from "./studyMenu";
import type { StudyMenuDeps } from "./studyMenu";

/** Study sidebar: workspace scope, the four destinations, and the Files/Chats
 *  tree. It reads Study data only and never shows Coding folders or tasks. */
export function StudySidebar({
  data,
  view,
  leftTab,
  activeDocumentId,
  activeConversationId,
  scopeSubjectId,
  onScope,
  onTab,
  onHome,
  onLibrary,
  onSearch,
  onNewChat,
  onOpenDocument,
  onOpenConversation,
  onOpenSubject,
  onOpenPractice,
  onChange,
  onNotice,
  onConversationRemoved,
  onSubjectRemoved,
  onOpenSettings,
  onHide,
}: {
  data: StudyData;
  view: "home" | "library" | "search" | "reader";
  leftTab: "files" | "chats";
  activeDocumentId: string | null;
  activeConversationId: string | null;
  scopeSubjectId: string | null;
  onScope: (subjectId: string | null) => void;
  onTab: (tab: "files" | "chats") => void;
  onHome: () => void;
  onLibrary: () => void;
  onSearch: () => void;
  onNewChat: () => void;
  onOpenDocument: (documentId: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onOpenSubject: (subjectId: string) => void;
  onOpenPractice: (subjectId: string, mode: "due" | "all") => void;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
  onConversationRemoved: (conversationId: string) => void;
  onSubjectRemoved: (subjectId: string) => void;
  onOpenSettings: () => void;
  onHide: () => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const menu = useStudyMenu();
  const subjects = scopeSubjectId ? data.subjects.filter((subject) => subject.id === scopeSubjectId) : data.subjects;
  const scopeName = scopeSubjectId ? data.subjects.find((subject) => subject.id === scopeSubjectId)?.name ?? "All subjects" : "All subjects";
  const deps: StudyMenuDeps = {
    data,
    menu,
    onChange,
    onNotice,
    openSubject: onOpenSubject,
    openDocument: onOpenDocument,
    openConversation: onOpenConversation,
    openPractice: onOpenPractice,
    onConversationRemoved,
    onSubjectRemoved,
  };

  const navigationActions: StudyMenuAction[] = [
    { id: "new-chat", label: "New chat", icon: "edit", onSelect: onNewChat },
    { id: "home", label: "Home", icon: "compass", onSelect: onHome },
    { id: "library", label: "Library", icon: "folder", onSelect: onLibrary },
    { id: "search", label: "Search", icon: "search", onSelect: onSearch },
    {
      id: "collapse-all",
      label: "Collapse all subjects",
      icon: "chevron",
      disabled: data.subjects.length === 0,
      disabledReason: data.subjects.length === 0 ? "No subjects yet." : undefined,
      onSelect: () => setCollapsed(Object.fromEntries(data.subjects.map((subject) => [subject.id, true]))),
    },
    {
      id: "expand-all",
      label: "Expand all subjects",
      icon: "chevron-right",
      disabled: data.subjects.length === 0,
      disabledReason: data.subjects.length === 0 ? "No subjects yet." : undefined,
      onSelect: () => setCollapsed({}),
    },
    { id: "hide", label: "Hide navigation", icon: "panel-left-close", separatorBefore: true, onSelect: onHide },
    { id: "settings", label: "Settings", icon: "settings", onSelect: onOpenSettings },
  ];

  const openContext = (
    event: any,
    key: string,
    title: string,
    actions: StudyMenuAction[],
  ) => {
    event.preventDefault();
    event.stopPropagation();
    menu.openMenu({
      key,
      anchor: event.currentTarget as HTMLElement,
      title,
      actions,
      returnFocus: globalThis.document?.activeElement as HTMLElement | null,
    });
  };
  const onRowKey = (
    event: any,
    key: string,
    title: string,
    actions: StudyMenuAction[],
  ) => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      openContext(event, key, title, actions);
    }
  };

  return (
    <aside id="study-navigation" class="study-sidebar" aria-label="Study navigation">
      <div class="study-sidebar-head">
        <label class="study-scope">
          <span class="study-scope-mark" aria-hidden="true">N</span>
          <select
            aria-label="Study workspace scope"
            title={scopeName}
            value={scopeSubjectId ?? ""}
            onChange={(event: any) => onScope(event.currentTarget.value || null)}
          >
            <option value="">All subjects</option>
            {data.subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>{subject.name}</option>
            ))}
          </select>
          <Icon name="chevron" size={14} />
        </label>
        <StudyMenuTrigger
          menuKey="sidebar:navigation"
          label="Study navigation"
          getRequest={() => ({ title: "Study navigation", actions: navigationActions })}
          class="study-sidebar-menu-trigger"
        />
      </div>

      <nav class="study-nav" aria-label="Study destinations">
        <button type="button" class="study-nav-item" onClick={onNewChat}>
          <Icon name="edit" size={17} /><span>New chat</span>
        </button>
        <button type="button" class={`study-nav-item${view === "home" ? " active" : ""}`} aria-current={view === "home" ? "page" : undefined} onClick={onHome}>
          <Icon name="compass" size={17} /><span>Home</span>
        </button>
        <button type="button" class={`study-nav-item${view === "library" ? " active" : ""}`} aria-current={view === "library" ? "page" : undefined} onClick={onLibrary}>
          <Icon name="folder" size={17} /><span>Library</span>
        </button>
        <button type="button" class={`study-nav-item${view === "search" ? " active" : ""}`} aria-current={view === "search" ? "page" : undefined} onClick={onSearch}>
          <Icon name="search" size={17} /><span>Search</span>
        </button>
      </nav>

      <div class="settings-subtabs study-segment" role="tablist" aria-label="Sidebar list">
        <button type="button" role="tab" aria-selected={leftTab === "files"} class={leftTab === "files" ? "active" : ""} onClick={() => onTab("files")}>Files</button>
        <button type="button" role="tab" aria-selected={leftTab === "chats"} class={leftTab === "chats" ? "active" : ""} onClick={() => onTab("chats")}>Chats</button>
      </div>

      {leftTab === "files" ? (
        <div class="study-tree" role="region" aria-label="Study files">
          {subjects.length === 0 ? (
            <p class="study-tree-empty">
              No subjects yet. <button type="button" class="study-link" onClick={onLibrary}>Add one in Library</button>.
            </p>
          ) : (
            <ul class="study-tree-list">
              {subjects.map((subject) => {
                const documents = data.documents.filter((document) => document.subjectId === subject.id);
                const open = !collapsed[subject.id];
                const subjectActions = subjectMenuActions(deps, subject);
                return (
                  <li key={subject.id}>
                    <div
                      class="study-tree-row study-menu-row"
                      onContextMenu={(event: any) => openContext(event, `sidebar:subject:${subject.id}`, subject.name, subjectActions)}
                      onKeyDown={(event: any) => onRowKey(event, `sidebar:subject:${subject.id}`, subject.name, subjectActions)}
                    >
                      <button
                        type="button"
                        class="study-tree-subject"
                        aria-expanded={open}
                        onClick={() => setCollapsed((state) => ({ ...state, [subject.id]: open }))}
                      >
                        <Icon name={open ? "chevron" : "chevron-right"} size={12} />
                        <Icon name="folder" size={15} />
                        <span>{subject.name}</span>
                        <small>{documents.length}</small>
                      </button>
                      <StudyMenuTrigger
                        menuKey={`sidebar:subject:${subject.id}`}
                        label={subject.name}
                        getRequest={() => ({ title: subject.name, actions: subjectActions })}
                      />
                    </div>
                    {open ? (
                      documents.length === 0 ? (
                        <p class="study-tree-empty">No files yet</p>
                      ) : (
                        <ul class="study-tree-docs">
                          {documents.map((document) => {
                            const actions = documentMenuActions(deps, document);
                            return (
                              <li key={document.id}>
                                <div
                                  class="study-tree-row study-menu-row"
                                  onContextMenu={(event: any) => openContext(event, `sidebar:document:${document.id}`, document.title, actions)}
                                  onKeyDown={(event: any) => onRowKey(event, `sidebar:document:${document.id}`, document.title, actions)}
                                >
                                  <button
                                    type="button"
                                    class={`study-tree-doc${document.id === activeDocumentId && view === "reader" ? " active" : ""}`}
                                    title={`${document.title} · ${formatLabel(documentFormat(document))}`}
                                    data-format={documentFormat(document)}
                                    onClick={() => onOpenDocument(document.id)}
                                  >
                                    <Icon name={formatIcon(documentFormat(document))} size={14} />
                                    <span>{document.title}</span>
                                  </button>
                                  <StudyMenuTrigger
                                    menuKey={`sidebar:document:${document.id}`}
                                    label={document.title}
                                    getRequest={() => ({ title: document.title, actions })}
                                  />
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <div class="study-tree" role="region" aria-label="Study chats">
          {data.conversations.length === 0 ? (
            <p class="study-tree-empty">No chats yet. Start one with “New chat”.</p>
          ) : (
            <ul class="study-tree-list">
              {data.conversations.map((conversation) => {
                const actions = conversationMenuActions(deps, conversation);
                return (
                  <li key={conversation.id} class={`study-chat-row study-menu-row${conversation.id === activeConversationId ? " active" : ""}`}>
                    <div
                      class="study-tree-row"
                      onContextMenu={(event: any) => openContext(event, `sidebar:chat:${conversation.id}`, conversation.title, actions)}
                      onKeyDown={(event: any) => onRowKey(event, `sidebar:chat:${conversation.id}`, conversation.title, actions)}
                    >
                      <button type="button" class="study-chat-open" title={conversation.title} onClick={() => onOpenConversation(conversation.id)}>
                        <span>{conversation.title}</span>
                        <small>{new Date(conversation.updatedAt).toLocaleDateString()}</small>
                      </button>
                      <StudyMenuTrigger
                        menuKey={`sidebar:chat:${conversation.id}`}
                        label={conversation.title}
                        getRequest={() => ({ title: conversation.title, actions })}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div class="study-sidebar-foot">
        <button type="button" class="study-nav-item" onClick={onOpenSettings}>
          <Icon name="settings" size={17} /><span>Settings</span>
        </button>
      </div>
    </aside>
  );
}

export default StudySidebar;
