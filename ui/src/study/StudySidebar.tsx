import { useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import type { StudyData } from "./studyData";
import { documentFormat, formatIcon, formatLabel } from "./studyFormats";

/** Study sidebar: workspace scope, the four destinations, and the Files/Chats
 *  tree. It reads Study data only and never shows Coding folders or tasks. */
export function StudySidebar({
  data,
  view,
  leftTab,
  activeDocumentId,
  activeConversationId,
  scopeSubjectId,
  confirmConversationId,
  onScope,
  onTab,
  onHome,
  onLibrary,
  onSearch,
  onNewChat,
  onOpenDocument,
  onOpenConversation,
  onDeleteConversation,
  onConfirmConversation,
  onOpenSettings,
}: {
  data: StudyData;
  view: "home" | "library" | "search" | "reader";
  leftTab: "files" | "chats";
  activeDocumentId: string | null;
  activeConversationId: string | null;
  scopeSubjectId: string | null;
  confirmConversationId: string | null;
  onScope: (subjectId: string | null) => void;
  onTab: (tab: "files" | "chats") => void;
  onHome: () => void;
  onLibrary: () => void;
  onSearch: () => void;
  onNewChat: () => void;
  onOpenDocument: (documentId: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
  onConfirmConversation: (conversationId: string | null) => void;
  onOpenSettings: () => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const subjects = scopeSubjectId ? data.subjects.filter((subject) => subject.id === scopeSubjectId) : data.subjects;

  return (
    <aside class="study-sidebar" aria-label="Study navigation">
      <label class="study-scope">
        <span class="study-scope-mark" aria-hidden="true">N</span>
        <select
          aria-label="Study workspace scope"
          value={scopeSubjectId ?? ""}
          onChange={(event: any) => onScope(event.currentTarget.value || null)}
        >
          <option value="">Study workspace</option>
          {data.subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>{subject.name}</option>
          ))}
        </select>
        <Icon name="chevron" size={14} />
      </label>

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
                return (
                  <li key={subject.id}>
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
                    {open ? (
                      documents.length === 0 ? (
                        <p class="study-tree-empty">No files yet</p>
                      ) : (
                        <ul class="study-tree-docs">
                          {documents.map((document) => (
                            <li key={document.id}>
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
                            </li>
                          ))}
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
                const confirming = confirmConversationId === conversation.id;
                return (
                  <li key={conversation.id} class={`study-chat-row${conversation.id === activeConversationId ? " active" : ""}`}>
                    <button type="button" class="study-chat-open" title={conversation.title} onClick={() => onOpenConversation(conversation.id)}>
                      <span>{conversation.title}</span>
                      <small>{new Date(conversation.updatedAt).toLocaleDateString()}</small>
                    </button>
                    <button
                      type="button"
                      class={`study-chat-delete${confirming ? " confirming" : ""}`}
                      aria-label={confirming ? `Confirm delete ${conversation.title}` : `Delete chat ${conversation.title}`}
                      title={confirming ? "Click again to delete" : "Delete chat"}
                      onClick={() => {
                        if (confirming) {
                          onConfirmConversation(null);
                          onDeleteConversation(conversation.id);
                        } else {
                          onConfirmConversation(conversation.id);
                        }
                      }}
                    >
                      <Icon name={confirming ? "check" : "close"} size={12} />
                    </button>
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
