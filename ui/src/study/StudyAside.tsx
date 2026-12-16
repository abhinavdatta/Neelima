import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { ChatMarkdown } from "../components/ChatMarkdown";
import { MAX_DOCUMENT_NOTES } from "./studyData";
import type { StudyConversation, StudyData, StudyDocument } from "./studyData";
import type { StudyProviderOption } from "./studyChat";

export type StudyRightTab = "ask" | "notes" | "details" | "related" | "annotations";

const TABS: { id: StudyRightTab; label: string }[] = [
  { id: "ask", label: "Ask" },
  { id: "notes", label: "Notes" },
  { id: "details", label: "Details" },
  { id: "related", label: "Related" },
  { id: "annotations", label: "Annotations" },
];

const EXAMPLE_PROMPTS = [
  "Explain this document simply.",
  "Make five practice questions from it.",
  "What are the key formulas or definitions?",
];

/** Right-hand Study panel: Ask, Notes, Details, Related and Annotations.
 *  Ask sends a real question through the Rust Study path; nothing is sent
 *  until the person presses send. */
export function StudyAside({
  data,
  document,
  subjectName,
  tab,
  onTab,
  conversation,
  onNewChat,
  providers,
  providerId,
  onProvider,
  sending,
  includeDocument,
  onIncludeDocument,
  onAsk,
  onStop,
  onNotes,
  onOpenLibrary,
  onPractice,
  onOpenSettings,
  onRefreshProviders,
  webProviderName,
  onOpenWebWindow,
}: {
  data: StudyData;
  document: StudyDocument | null;
  subjectName: string;
  tab: StudyRightTab;
  onTab: (tab: StudyRightTab) => void;
  conversation: StudyConversation | null;
  onNewChat: () => void;
  providers: StudyProviderOption[];
  providerId: string;
  onProvider: (id: string) => void;
  sending: boolean;
  includeDocument: boolean;
  onIncludeDocument: (value: boolean) => void;
  onAsk: (question: string) => void;
  onStop: () => void;
  onNotes: (notes: string) => void;
  onOpenLibrary: () => void;
  onPractice: (subjectId: string, mode: "due" | "all") => void;
  onOpenSettings: () => void;
  onRefreshProviders: () => void;
  /** Set when the chosen provider is a browser chat (ChatGPT, Claude…). */
  webProviderName: string;
  onOpenWebWindow?: () => void;
}) {
  const [question, setQuestion] = useState("");
  const logRef = useRef<HTMLDivElement | null>(null);
  const messages = conversation?.messages ?? [];
  const attached = document !== null && includeDocument;

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [conversation?.id, messages.length, sending]);

  // A draft belongs to the conversation it was typed in.
  useEffect(() => {
    setQuestion("");
  }, [conversation?.id]);

  const submit = () => {
    const text = question.trim();
    if (!text || sending) return;
    if (!providerId) return;
    onAsk(text);
    setQuestion("");
  };

  const relatedCards = document
    ? data.cards.filter((card) => card.documentId === document.id || card.subjectId === document.subjectId)
    : [];
  const subjectCards = document ? data.cards.filter((card) => card.subjectId === document.subjectId) : [];

  return (
    <aside class="study-aside" aria-label="Study panel">
      <div class="settings-subtabs study-aside-tabs" role="tablist" aria-label="Study panel sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            class={tab === item.id ? "active" : ""}
            onClick={() => onTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "ask" ? (
        <div class="study-ask">
          <header class="study-aside-head">
            <h2 title={conversation?.title ?? "Ask about your files"}>
              {conversation?.title ?? (document ? document.title : "Ask about your files")}
            </h2>
            <button type="button" class="study-aside-icon" aria-label="New chat" title="New chat" onClick={onNewChat}>
              <Icon name="add" size={17} />
            </button>
          </header>

          <div class="study-chat-log" ref={logRef} role="log" aria-label="Conversation">
            {messages.length === 0 ? (
              <div class="study-chat-empty">
                <p class="study-chat-empty-title">
                  {document ? `Ask about “${document.title}”` : "Ask a study question"}
                </p>
                <p class="dim">
                  {document
                    ? "The open file is attached to your first question. You choose the model below."
                    : "Open a file from the sidebar to ask about it, or type a question on its own."}
                </p>
                <ul class="study-chat-examples">
                  {EXAMPLE_PROMPTS.map((example) => (
                    <li key={example}>
                      <button type="button" onClick={() => setQuestion(example)}>{example}</button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              messages.map((message) =>
                message.role === "user" ? (
                  <div class="study-msg study-msg-user" key={message.id}>
                    <div class="bubble-user study-bubble">{message.text}</div>
                  </div>
                ) : (
                  <div class={`msg-block study-msg study-msg-assistant${message.failed ? " study-msg-failed" : ""}`} key={message.id}>
                    {message.failed ? (
                      <div class="study-msg-error" role="alert">
                        <b>The answer failed.</b>
                        <p>{message.text}</p>
                      </div>
                    ) : (
                      <ChatMarkdown text={message.text} />
                    )}
                  </div>
                ),
              )
            )}
            {sending ? (
              <div class="study-msg study-msg-assistant study-msg-pending" role="status">
                <span class="study-typing" aria-hidden="true"><i /><i /><i /></span>
                Waiting for the model…
              </div>
            ) : null}
          </div>

          <form
            class="composer-box study-composer"
            onSubmit={(event: Event) => {
              event.preventDefault();
              submit();
            }}
          >
            {attached && document ? (
              <div class="study-composer-chip">
                <Icon name="file" size={13} />
                <span title={document.title}>{document.title}</span>
                <button
                  type="button"
                  aria-label="Do not attach this file to the question"
                  title="Remove this file from the question"
                  onClick={() => onIncludeDocument(false)}
                >
                  <Icon name="close" size={11} />
                </button>
              </div>
            ) : null}
            <textarea
              rows={2}
              aria-label="Ask a question"
              placeholder={attached ? "Ask about files in view…" : "Ask anything…"}
              value={question}
              disabled={sending}
              maxLength={8_000}
              onInput={(event: any) => setQuestion(event.currentTarget.value)}
              onKeyDown={(event: any) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
            <div class="study-composer-bar">
              <label class="study-model">
                <select
                  aria-label="Model"
                  value={providerId}
                  disabled={sending}
                  onFocus={onRefreshProviders}
                  onChange={(event: any) => onProvider(event.currentTarget.value)}
                >
                  {providers.length === 0 ? <option value="">No model set up</option> : null}
                  {providers.map((option) => (
                    <option key={option.id} value={option.id}>{`${option.label} · ${option.model}`}</option>
                  ))}
                </select>
                <Icon name="chevron" size={13} />
              </label>
              <span class="study-composer-gap" />
              {document && !includeDocument ? (
                <button
                  type="button"
                  class="study-composer-icon"
                  title="Attach the open file to your question"
                  aria-label="Attach the open file to your question"
                  onClick={() => onIncludeDocument(true)}
                >
                  @
                </button>
              ) : null}
              {onOpenWebWindow ? (
                <button
                  type="button"
                  class="study-composer-icon"
                  title={`Open the ${webProviderName || "browser"} window`}
                  aria-label={`Open the ${webProviderName || "browser"} window`}
                  onClick={onOpenWebWindow}
                >
                  <Icon name="compass" size={15} />
                </button>
              ) : null}
              <button type="button" class="study-composer-icon" aria-label="New chat" title="New chat" onClick={onNewChat}>
                <Icon name="add" size={16} />
              </button>
              {sending ? (
                <button
                  type="button"
                  class="study-stop-btn"
                  aria-label="Stop generating"
                  title="Stop generating"
                  onClick={onStop}
                >
                  <span class="study-stop-square" aria-hidden="true" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  class="send-btn study-send"
                  disabled={!question.trim() || !providerId}
                  aria-label="Send question"
                  title="Send question"
                >
                  <Icon name="send" size={15} />
                </button>
              )}
            </div>
          </form>
          {onOpenWebWindow ? (
            <p class="study-composer-note">
              {webProviderName} answers in its own window inside Neelima.{" "}
              <button type="button" class="study-link" onClick={onOpenWebWindow}>
                Open {webProviderName} window
              </button>{" "}
              to sign in or check the chat.
            </p>
          ) : null}
          {providers.length === 0 ? (
            <p class="study-composer-note" role="status">
              Study answers need a browser chat, an API provider or a local model.{" "}
              <button type="button" class="study-link" onClick={onOpenSettings}>Open Settings</button>
              {" "}to add one.
            </p>
          ) : null}
        </div>
      ) : null}

      {tab === "notes" ? (
        <div class="study-aside-body">
          {document ? (
            <>
              <p class="study-aside-lede">Notes for “{document.title}”. They stay on this computer.</p>
              <label class="study-field">
                <span>Your notes</span>
                <textarea
                  rows={14}
                  maxLength={MAX_DOCUMENT_NOTES}
                  value={document.notes}
                  placeholder="Write what matters here: a definition, a page to revisit, a question for later."
                  onInput={(event: any) => onNotes(event.currentTarget.value)}
                />
              </label>
              <p class="dim">{document.notes.length.toLocaleString()} of {MAX_DOCUMENT_NOTES.toLocaleString()} characters · saved with this file</p>
            </>
          ) : (
            <p class="study-empty">Open a file to write notes for it.</p>
          )}
        </div>
      ) : null}

      {tab === "details" ? (
        <div class="study-aside-body">
          {document ? (
            <dl class="study-details">
              <dt>Title</dt><dd>{document.title}</dd>
              <dt>Subject</dt><dd>{subjectName || "No subject"}</dd>
              <dt>Type</dt><dd>{document.kind === "pdf" ? "PDF" : "Text material"}</dd>
              {document.kind === "pdf" ? (<><dt>Pages</dt><dd>{document.pages > 0 ? document.pages : "Not opened yet"}</dd></>) : null}
              <dt>Text</dt><dd>{document.text.length.toLocaleString()} characters</dd>
              <dt>Added</dt><dd>{new Date(document.addedAt).toLocaleDateString()}</dd>
              <dt>Cards</dt><dd>{relatedCards.length === 1 ? "1 card" : `${relatedCards.length} cards`}</dd>
            </dl>
          ) : (
            <p class="study-empty">Open a file to see its details.</p>
          )}
        </div>
      ) : null}

      {tab === "related" ? (
        <div class="study-aside-body">
          {document ? (
            <>
              <p class="study-aside-lede">
                {relatedCards.length === 0 ? "No cards for this subject yet." : `${relatedCards.length === 1 ? "1 card" : `${relatedCards.length} cards`} in ${subjectName || "this subject"}.`}
              </p>
              {subjectCards.length > 0 ? (
                <div class="study-related-actions">
                  <button type="button" class="study-primary" onClick={() => onPractice(document.subjectId, "due")}>
                    Practice cards
                  </button>
                  <button type="button" class="ghost" onClick={onOpenLibrary}>Manage in Library</button>
                </div>
              ) : (
                <button type="button" class="ghost" onClick={onOpenLibrary}>Add cards in Library</button>
              )}
              {relatedCards.length > 0 ? (
                <ul class="study-related-list">
                  {relatedCards.slice(0, 12).map((card) => (
                    <li key={card.id}>
                      <b>{card.front}</b>
                      <p>{card.back}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p class="study-empty">Open a file to see the cards and materials linked to it.</p>
          )}
        </div>
      ) : null}

      {tab === "annotations" ? (
        <div class="study-aside-body">
          {document ? (
            <>
              <p class="study-aside-lede">Highlights for “{document.title}”.</p>
              <p class="study-empty">
                Text highlights are not available yet. Use the Notes tab to keep a quote or a page reference in the meantime.
              </p>
            </>
          ) : (
            <p class="study-empty">Open a file to see its highlights.</p>
          )}
        </div>
      ) : null}
    </aside>
  );
}

export default StudyAside;
