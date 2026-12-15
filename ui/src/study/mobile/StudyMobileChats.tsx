import { useState } from "preact/hooks";
import { Icon } from "../../components/Icon";
import type { StudyData } from "../studyData";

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
  onDeleteConversation,
}: {
  data: StudyData;
  onOpenConversation: (conversationId: string) => void;
  onNewChat: () => void;
  onOpenLibrary: () => void;
  onDeleteConversation: (conversationId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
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
            const confirming = confirmId === chat.id;
            return (
              <li class="study-m-chat-card" key={chat.id}>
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
                <button
                  type="button"
                  class={`study-m-icon-btn study-m-delete${confirming ? " confirming" : ""}`}
                  aria-label={confirming ? `Confirm delete ${chat.title}` : `Delete chat ${chat.title}`}
                  title={confirming ? "Tap again to delete" : "Delete chat"}
                  onClick={() => {
                    if (confirming) {
                      setConfirmId(null);
                      onDeleteConversation(chat.id);
                    } else {
                      setConfirmId(chat.id);
                    }
                  }}
                >
                  <Icon name={confirming ? "check" : "close"} size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default StudyMobileChats;
