import { useState } from "preact/hooks";
import { Icon } from "../../components/Icon";
import type { StudyData } from "../studyData";
import { StudyMenuTrigger, useStudyMenu } from "../StudyContextMenu";
import type { StudyMenuAction } from "../StudyContextMenu";
import { conversationMenuActions } from "../studyMenu";
import type { StudyMenuDeps } from "../studyMenu";

const preview = (text: string, max = 120): string => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

/** Chats destination: conversation history, search and a clear new-chat entry. */
export function StudyMobileChats({
  data,
  onOpenConversation,
  onNewChat,
  onOpenLibrary,
  onChange,
  onNotice,
  onConversationRemoved,
}: {
  data: StudyData;
  onOpenConversation: (conversationId: string) => void;
  onNewChat: () => void;
  onOpenLibrary: () => void;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
  onConversationRemoved: (conversationId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const menu = useStudyMenu();
  const deps: StudyMenuDeps = {
    data,
    menu,
    onChange,
    onNotice,
    openSubject: () => undefined,
    openDocument: () => undefined,
    openConversation: onOpenConversation,
    openPractice: () => undefined,
    onConversationRemoved,
  };
  const openContext = (event: any, key: string, title: string, actions: StudyMenuAction[]) => {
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
  const onRowKey = (event: any, key: string, title: string, actions: StudyMenuAction[]) => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      openContext(event, key, title, actions);
    }
  };
  const needle = query.trim().toLowerCase();
  const chats = [...data.conversations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((chat) => {
      if (!needle) return true;
      return (
        chat.title.toLowerCase().includes(needle) ||
        chat.messages.some((message) => message.text.toLowerCase().includes(needle))
      );
    });

  const subjectName = (id: string | null) => data.subjects.find((subject) => subject.id === id)?.name ?? "";
  const documentTitle = (id: string | null) => data.documents.find((doc) => doc.id === id)?.title ?? "";

  return (
    <div class="study-m-scroll study-m-chats">
      <div class="study-m-page-head">
        <div>
          <p class="study-m-eyebrow">AI TUTORING</p>
          <h1>Chats</h1>
        </div>
        <button class="study-m-primary study-m-compact" type="button" onClick={onNewChat}>
          <Icon name="add" size={17} /> New chat
        </button>
      </div>

      {data.conversations.length > 0 ? (
        <div class="study-m-search">
          <Icon name="search" size={17} />
          <input
            aria-label="Search chats"
            placeholder="Search conversations"
            value={query}
            onInput={(event: any) => setQuery(event.currentTarget.value)}
          />
          {query ? (
            <button type="button" aria-label="Clear search" onClick={() => setQuery("")}>
              <Icon name="close" size={14} />
            </button>
          ) : null}
        </div>
      ) : null}

      {data.conversations.length === 0 ? (
        <div class="study-m-empty study-m-empty-large">
          <span class="study-m-empty-icon" aria-hidden="true"><Icon name="chat" size={28} /></span>
          <h2>No conversations yet</h2>
          <p>Ask about a document or any study question. Your chats stay on this device.</p>
          <div class="study-m-inline-actions">
            <button class="study-m-primary" type="button" onClick={onNewChat}>Start a chat</button>
            <button class="study-m-secondary" type="button" onClick={onOpenLibrary}>Add material</button>
          </div>
        </div>
      ) : chats.length === 0 ? (
        <div class="study-m-empty">
          <p>No chats match “{query.trim()}”.</p>
          <button class="study-m-secondary" type="button" onClick={() => setQuery("")}>Clear search</button>
        </div>
      ) : (
        <ul class="study-m-chat-list">
          {chats.map((chat) => {
            const last = chat.messages[chat.messages.length - 1];
            const subject = subjectName(chat.subjectId);
            const doc = documentTitle(chat.documentId);
            const actions = conversationMenuActions(deps, chat);
            const menuKey = `mchats:chat:${chat.id}`;
            return (
              <li
                class="study-m-chat-card study-menu-row"
                key={chat.id}
                onContextMenu={(event: any) => openContext(event, menuKey, chat.title, actions)}
                onKeyDown={(event: any) => onRowKey(event, menuKey, chat.title, actions)}
              >
                <button class="study-m-chat-card-open" type="button" onClick={() => onOpenConversation(chat.id)}>
                  <span class="study-m-chat-card-title">
                    <span class="study-m-row-icon" aria-hidden="true"><Icon name="chat" size={17} /></span>
                    <b>{chat.title}</b>
                  </span>
                  <span class="study-m-chat-card-meta">
                    {[subject, doc].filter(Boolean).join(" · ") || "General study"}
                    {" · "}{chat.messages.length === 1 ? "1 message" : `${chat.messages.length} messages`}
                    {" · "}{new Date(chat.updatedAt).toLocaleDateString()}
                  </span>
                  {last ? <span class="study-m-chat-card-preview">{preview(last.text)}</span> : <span class="study-m-chat-card-preview">No messages yet</span>}
                </button>
                <StudyMenuTrigger
                  menuKey={menuKey}
                  label={chat.title}
                  getRequest={() => ({ title: chat.title, actions })}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default StudyMobileChats;
