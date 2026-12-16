import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../../components/Icon";
import { ChatMarkdown } from "../../components/ChatMarkdown";
import type { StudyConversation, StudyDocument, StudySubject } from "../studyData";
import type { StudyProviderOption } from "../studyChat";

export interface MobileChatMemory {
  drafts: Record<string, string>;
  scroll: Record<string, number>;
}

const EXAMPLE_PROMPTS = [
  "Explain this document simply.",
  "Make five practice questions from it.",
  "What are the key formulas or definitions?",
];

const excerpt = (text: string, max = 100): string => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

/** Full-screen mobile conversation. The transcript stays with the Study
 *  conversation record; only the unsent draft and scroll position are kept in
 *  the parent for the life of the app session. Nothing is sent until Send. */
export function StudyMobileChat({
  conversation,
  document,
  documents,
  subjects,
  providers,
  providerId,
  sending,
  memory,
  onProvider,
  onAsk,
  onStop,
  onNewChat,
  onBack,
  onPickDocument,
  onOpenSettings,
  onRefreshProviders,
  webProviderName,
  onOpenWebWindow,
}: {
  conversation: StudyConversation | null;
  document: StudyDocument | null;
  documents: StudyDocument[];
  subjects: StudySubject[];
  providers: StudyProviderOption[];
  providerId: string;
  sending: boolean;
  memory: MobileChatMemory;
  onProvider: (id: string) => void;
  onAsk: (question: string) => void;
  onStop: () => void;
  onNewChat: () => void;
  onBack: () => void;
  onPickDocument: (documentId: string | null) => void;
  onOpenSettings: () => void;
  onRefreshProviders: () => void;
  /** Set when the chosen provider is a browser chat (ChatGPT, Claude…). */
  webProviderName?: string;
  onOpenWebWindow?: () => void;
}) {
  const conversationId = conversation?.id ?? "";
  const [question, setQuestion] = useState(() => memory.drafts[conversationId] ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const logRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastConvRef = useRef<string>("");
  const lastCountRef = useRef(0);
  const messages = conversation?.messages ?? [];
  const subjectName = conversation?.subjectId
    ? subjects.find((subject) => subject.id === conversation.subjectId)?.name ?? ""
    : "";

  // Draft loads in the initial state above. This screen is keyed by
  // conversation in StudyMode, so it remounts when the conversation changes.
  // An effect keyed on conversationId would re-run after typing (the parent
  // re-renders) and clear the draft with a stale value.

  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    if (lastConvRef.current !== conversationId) {
      lastConvRef.current = conversationId;
      lastCountRef.current = messages.length;
      const saved = memory.scroll[conversationId];
      log.scrollTop = saved ?? log.scrollHeight;
    } else if (messages.length !== lastCountRef.current) {
      lastCountRef.current = messages.length;
      log.scrollTop = log.scrollHeight;
    }
  }, [conversationId, messages.length]);

  useEffect(() => {
    if (sending && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [sending]);

  const keepBottomOnKeyboard = () => {
    const log = logRef.current;
    if (!log) return;
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 140;
    if (nearBottom) log.scrollTop = log.scrollHeight;
  };
  useEffect(() => {
    window.visualViewport?.addEventListener("resize", keepBottomOnKeyboard);
    return () => window.visualViewport?.removeEventListener("resize", keepBottomOnKeyboard);
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(160, Math.max(44, el.scrollHeight))}px`;
  }, [question]);

  const setDraft = (value: string) => {
    setQuestion(value);
    if (conversationId) memory.drafts[conversationId] = value;
  };

  const submit = () => {
    const text = question.trim();
    if (!text || sending || !providerId) return;
    onAsk(text);
    setDraft("");
    if (textareaRef.current) textareaRef.current.style.height = "44px";
  };

  const openSettings = () => {
    setPickerOpen(false);
    onOpenSettings();
  };

  return (
    <section class="study-m-chat" aria-label="Study conversation">
      <header class="study-m-sub-head study-m-chat-head">
        <button type="button" class="study-m-icon-btn" aria-label="Back to chats" onClick={onBack}>
          <Icon name="arrow-left" size={20} />
        </button>
        <div class="study-m-chat-head-main">
          <h1 title={conversation?.title ?? "New chat"}>{conversation?.title ?? "New chat"}</h1>
          <p class="study-m-chat-context">
            {subjectName || "Study chat"}
            {document ? ` · ${document.title}` : ""}
          </p>
        </div>
        <button type="button" class="study-m-icon-btn" aria-label="New chat" title="New chat" onClick={onNewChat}>
          <Icon name="add" size={20} />
        </button>
      </header>

      {conversation ? (
        <>
          <div
            class="study-m-chat-log"
            ref={logRef}
            role="log"
            aria-label="Conversation"
            aria-live="polite"
            onScroll={(event: any) => {
              if (conversationId) memory.scroll[conversationId] = event.currentTarget.scrollTop;
            }}
          >
            {messages.length === 0 ? (
              <div class="study-m-chat-empty">
                <span class="study-m-empty-icon" aria-hidden="true"><Icon name="spark" size={26} /></span>
                <h2>{document ? `Ask about “${document.title}”` : "Ask a study question"}</h2>
                <p>
                  {document
                    ? "The attached document is sent only when you press Send."
                    : "Attach a document below, or type a question on its own."}
                </p>
                <ul class="study-m-chat-examples">
                  {EXAMPLE_PROMPTS.map((example) => (
                    <li key={example}>
                      <button type="button" onClick={() => setDraft(example)}>{example}</button>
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
              <div class="study-msg study-msg-assistant study-msg-pending study-m-pending" role="status">
                <span class="study-typing" aria-hidden="true"><i /><i /><i /></span>
                Waiting for the model…
              </div>
            ) : null}
          </div>

          <div class="study-m-composer-wrap">
            <form
              class="composer-box study-composer study-m-composer"
              onSubmit={(event: Event) => {
                event.preventDefault();
                submit();
              }}
            >
              {document ? (
                <div class="study-composer-chip study-m-chip">
                  <Icon name="file" size={14} />
                  <span title={document.title}>{document.title}</span>
                  <button
                    type="button"
                    aria-label="Remove document from this question"
                    title="Remove document"
                    disabled={sending}
                    onClick={() => onPickDocument(null)}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
              ) : null}
              <textarea
                ref={textareaRef}
                rows={1}
                aria-label="Ask a question"
                placeholder={document ? "Ask about this document…" : "Ask anything…"}
                value={question}
                disabled={sending}
                maxLength={8_000}
                onInput={(event: any) => setDraft(event.currentTarget.value)}
                onKeyDown={(event: any) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    submit();
                  }
                }}
              />
              <div class="study-composer-bar study-m-composer-bar">
                <label class="study-model study-m-model">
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
                {onOpenWebWindow ? (
                  <button
                    type="button"
                    class="study-m-composer-icon"
                    aria-label={`Open the ${webProviderName || "browser"} window`}
                    title={`Open the ${webProviderName || "browser"} window`}
                    disabled={sending}
                    onClick={onOpenWebWindow}
                  >
                    <Icon name="compass" size={19} />
                  </button>
                ) : null}
                <button
                  type="button"
                  class="study-m-composer-icon"
                  aria-label="Choose document context"
                  title="Attach a document"
                  disabled={sending}
                  onClick={() => setPickerOpen(true)}
                >
                  <Icon name="file" size={19} />
                </button>
                <button
                  type="button"
                  class="study-m-composer-icon"
                  aria-label="New chat"
                  title="New chat"
                  disabled={sending}
                  onClick={onNewChat}
                >
                  <Icon name="add" size={19} />
                </button>
                {sending ? (
                  <button type="button" class="study-m-stop-btn" aria-label="Stop generating" onClick={onStop}>
                    <span class="study-m-stop-square" aria-hidden="true" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    class="send-btn study-send study-m-send"
                    disabled={!question.trim() || !providerId}
                    aria-label="Send question"
                    title="Send question"
                  >
                    <Icon name="send" size={17} />
                  </button>
                )}
              </div>
            </form>
            {onOpenWebWindow && webProviderName ? (
              <p class="study-m-composer-note">
                {webProviderName} answers in its own window inside Neelima.{" "}
                <button type="button" class="study-link" onClick={onOpenWebWindow}>
                  Open {webProviderName} window
                </button>{" "}
                to sign in or check the chat.
              </p>
            ) : null}
            {providers.length === 0 ? (
              <p class="study-m-composer-note" role="status">
                Study answers need a browser chat, an API provider or a local model.{" "}
                <button type="button" class="study-link" onClick={openSettings}>Open Settings</button>{" "}
                to add one.
              </p>
            ) : null}
          </div>
        </>
      ) : (
        <div class="study-m-chat-missing">
          <div class="study-m-empty study-m-empty-large">
            <p>No conversation is selected.</p>
            <button class="study-m-primary" type="button" onClick={onNewChat}>Start a new chat</button>
          </div>
        </div>
      )}

      {pickerOpen ? (
        <div class="study-m-sheet-backdrop" onClick={() => setPickerOpen(false)}>
          <section
            class="study-m-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Choose document context"
            onClick={(event: any) => event.stopPropagation()}
          >
            <header class="study-m-sheet-head">
              <div>
                <p class="study-m-eyebrow">CONTEXT</p>
                <h2>Attach a document</h2>
              </div>
              <button type="button" class="study-m-icon-btn" aria-label="Close document picker" onClick={() => setPickerOpen(false)}>
                <Icon name="close" size={19} />
              </button>
            </header>
            <p class="study-m-sheet-note">
              Only the chosen document is sent with your next question, and only when you press Send.
            </p>
            <div class="study-m-sheet-scroll">
              <button
                type="button"
                class={`study-m-sheet-option${!document ? " selected" : ""}`}
                onClick={() => {
                  onPickDocument(null);
                  setPickerOpen(false);
                }}
              >
                <span class="study-m-row-icon" aria-hidden="true"><Icon name="close" size={17} /></span>
                <span class="study-m-row-main">
                  <b>No document</b>
                  <small>Ask without attached material</small>
                </span>
                {!document ? <Icon name="check" size={18} /> : null}
              </button>
              {documents.length === 0 ? (
                <div class="study-m-empty study-m-empty-compact">
                  <p>No documents yet. Import material in Library first.</p>
                </div>
              ) : (
                documents.map((item) => {
                  const subject = subjects.find((entry) => entry.id === item.subjectId)?.name;
                  const selected = document?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      class={`study-m-sheet-option${selected ? " selected" : ""}`}
                      onClick={() => {
                        onPickDocument(item.id);
                        setPickerOpen(false);
                      }}
                    >
                      <span class="study-m-row-icon" aria-hidden="true"><Icon name="file" size={17} /></span>
                      <span class="study-m-row-main">
                        <b>{item.title}</b>
                        <small>{subject || "Study material"} · {item.kind === "pdf" ? "PDF" : "Text"}</small>
                      </span>
                      {selected ? <Icon name="check" size={18} /> : null}
                    </button>
                  );
                })
              )}
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}

export default StudyMobileChat;
