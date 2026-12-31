import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { RichMessage } from "../rich/RichMessage";
import { StudyModelPicker } from "./StudyModelPicker";
import { MAX_DOCUMENT_NOTES } from "./studyData";
import type { StudyConversation, StudyData, StudyDocument } from "./studyData";
import { documentFormat, formatLabel } from "./studyFormats";
import type { StudyProviderOption } from "./studyChat";
import { StudyMenuTrigger, useStudyMenu } from "./StudyContextMenu";
import type { StudyMenuAction } from "./StudyContextMenu";
import { cardMenuActions, messageMenuActions } from "./studyMenu";
import type { StudyMenuDeps } from "./studyMenu";
import { CONTEXT_MODE_LABELS, contextSizeLabel, selectionPreview, type StudyContextMode, type StudySelection } from "./studySelection";
import { describeScreenshot } from "../screenshot/meta";
import type { ScreenshotDraft } from "../screenshot/types";

export type StudyRightTab = "ask" | "notes" | "details" | "related" | "annotations";

const TABS: { id: StudyRightTab; label: string }[] = [
  { id: "ask", label: "Ask" },
  { id: "notes", label: "Notes" },
  { id: "details", label: "Details" },
  { id: "related", label: "Related" },
  { id: "annotations", label: "Annotations" },
];

/** The "new" Study interface (Settings → Appearance → Study Mode interface)
 *  merges Details, Related and Annotations into one Info tab. */
const TABS_NEW: { id: StudyRightTab; label: string }[] = [
  { id: "ask", label: "Ask" },
  { id: "notes", label: "Notes" },
  { id: "details", label: "Info" },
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
  selection,
  contextChars,
  onClearSelection,
  onContextMode,
  onAsk,
  onStop,
  onNotes,
  onOpenLibrary,
  onPractice,
  onOpenSubject,
  onOpenSettings,
  onRefreshProviders,
  onChange,
  onNotice,
  webProviderName,
  onOpenWebWindow,
  screenshots = [],
  onRemoveScreenshot,
  newInterface = false,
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
  selection: StudySelection | null;
  contextChars: number;
  onClearSelection: () => void;
  onContextMode: (mode: StudyContextMode) => void;
  onAsk: (question: string) => void;
  onStop: () => void;
  onNotes: (notes: string) => void;
  onOpenLibrary: () => void;
  onPractice: (subjectId: string, mode: "due" | "all") => void;
  onOpenSubject: (subjectId: string) => void;
  onOpenSettings: () => void;
  onRefreshProviders: () => void;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
  /** Set when the chosen provider is a browser chat (ChatGPT, Claude…). */
  webProviderName: string;
  onOpenWebWindow?: () => void;
  /** Screenshots captured in Study Mode, shown as a preview until sent. */
  screenshots?: ScreenshotDraft[];
  onRemoveScreenshot?: (id: string) => void;
  /** "new" merges Details/Related/Annotations into one Info tab. */
  newInterface?: boolean;
}) {
  const [question, setQuestion] = useState("");
  const menu = useStudyMenu();
  const logRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messages = conversation?.messages ?? [];
  const attached = document !== null && includeDocument;
  const activeSelection = selection && document && selection.documentId === document.id ? selection : null;

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [conversation?.id, messages.length, sending]);

  // A draft belongs to the conversation it was typed in.
  useEffect(() => {
    setQuestion("");
  }, [conversation?.id]);

  const addNote = (text: string) => {
    if (!document) return;
    const quote = text.trim();
    if (!quote) return;
    const next = `${document.notes ? `${document.notes}\n\n` : ""}${quote}`.slice(0, MAX_DOCUMENT_NOTES);
    onNotes(next);
    onTab("notes");
    onNotice("Added to the document notes.");
  };

  const hasShots = screenshots.length > 0;

  const submit = () => {
    const text = question.trim();
    if ((!text && !hasShots) || sending) return;
    if (!providerId) return;
    onAsk(text || "Explain the attached screenshot.");
    setQuestion("");
  };

  const relatedCards = document
    ? data.cards.filter((card) => card.documentId === document.id || card.subjectId === document.subjectId)
    : [];
  const subjectCards = document ? data.cards.filter((card) => card.subjectId === document.subjectId) : [];
  const menuDeps: StudyMenuDeps = {
    data,
    menu,
    onChange,
    onNotice,
    openSubject: onOpenSubject,
    openDocument: () => undefined,
    openConversation: () => undefined,
    openPractice: onPractice,
    onAddNote: addNote,
    onOpenNotes: () => onTab("notes"),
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

  // The "new" interface maps the merged ids onto one Info tab, so a stored
  // Details/Related/Annotations selection still resolves while merging.
  const merged = newInterface && (tab === "details" || tab === "related" || tab === "annotations");
  const activeTab = merged ? "info" : tab;
  // Shared pane bodies: the classic tabs render them one at a time; the
  // "new" interface stacks them under the single Info tab.
  const detailsBody = <div class="study-aside-body">
          {document ? (
            <dl class="study-details">
              <dt>Title</dt><dd>{document.title}</dd>
              <dt>Subject</dt><dd>{subjectName || "No subject"}</dd>
              <dt>Type</dt><dd>{formatLabel(documentFormat(document))}</dd>
              {document.kind === "pdf" ? (<><dt>Pages</dt><dd>{document.pages > 0 ? document.pages : "Not opened yet"}</dd></>) : null}
              {document.sourceName ? (<><dt>File</dt><dd>{document.sourceName}</dd></>) : null}
              <dt>Text</dt><dd>{document.text ? `${document.text.length.toLocaleString()} characters` : "No selectable text"}</dd>
              <dt>Added</dt><dd>{new Date(document.addedAt).toLocaleDateString()}</dd>
              <dt>Cards</dt><dd>{relatedCards.length === 1 ? "1 card" : `${relatedCards.length} cards`}</dd>
            </dl>
          ) : (
            <p class="study-empty">Open a file to see its details.</p>
          )}
        </div>;
  const relatedBody = <div class="study-aside-body">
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
                  {relatedCards.slice(0, 12).map((card) => {
                    const actions = cardMenuActions(menuDeps, card);
                    return (
                      <li
                        class="study-menu-row"
                        key={card.id}
                        onContextMenu={(event: any) => openContext(event, `aside:card:${card.id}`, card.front, actions)}
                        onKeyDown={(event: any) => onRowKey(event, `aside:card:${card.id}`, card.front, actions)}
                      >
                        <div class="study-related-card-main">
                          <b>{card.front}</b>
                          <p>{card.back}</p>
                        </div>
                        <StudyMenuTrigger
                          menuKey={`aside:card:${card.id}`}
                          label={card.front}
                          getRequest={() => ({ title: card.front, actions })}
                        />
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </>
          ) : (
            <p class="study-empty">Open a file to see the cards and materials linked to it.</p>
          )}
        </div>;
  const annotationsBody = <div class="study-aside-body">
          {document ? (
            <>
              <p class="study-aside-lede">Highlights for “{document.title}”.</p>
              <p class="study-empty">
                You can select and copy text in the document. Saved highlights are not available yet; use the Notes tab to keep a quote or a page, slide or cell reference.
              </p>
            </>
          ) : (
            <p class="study-empty">Open a file to see its highlights.</p>
          )}
        </div>;

  return (
    <aside class="study-aside" aria-label="Study panel">
      <div class="settings-subtabs study-aside-tabs" role="tablist" aria-label="Study panel sections">
        {(newInterface ? TABS_NEW : TABS).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={activeTab === item.id}
            class={activeTab === item.id ? "active" : ""}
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
              messages.map((message) => {
                const actions = messageMenuActions(menuDeps, message, {
                  onAsk: (prompt) => {
                    setQuestion(prompt);
                    queueMicrotask(() => textareaRef.current?.focus());
                  },
                  onOpenNotes: () => onTab("notes"),
                });
                const openMessageMenu = (event: any) => {
                  event.preventDefault();
                  event.stopPropagation();
                  menu.openMenu({
                    key: `message:${message.id}`,
                    anchor: { x: event.clientX || 0, y: event.clientY || 0 },
                    title: message.role === "assistant" ? "Assistant response" : "Your message",
                    actions,
                    returnFocus: event.currentTarget as HTMLElement,
                  });
                };
                const onMessageKey = (event: any) => {
                  if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
                    openMessageMenu(event);
                  }
                };
                return message.role === "user" ? (
                  <div
                    class="study-msg study-msg-user study-msg-menu"
                    key={message.id}
                    tabIndex={0}
                    onContextMenu={openMessageMenu}
                    onKeyDown={onMessageKey}
                  >
                    <div class="bubble-user study-bubble">{message.text}</div>
                  </div>
                ) : (
                  <div
                    class={`msg-block study-msg study-msg-assistant study-msg-menu${message.failed ? " study-msg-failed" : ""}`}
                    key={message.id}
                    tabIndex={0}
                    onContextMenu={openMessageMenu}
                    onKeyDown={onMessageKey}
                  >
                    {message.failed ? (
                      <div class="study-msg-error" role="alert">
                        <b>The answer failed.</b>
                        <p>{message.text}</p>
                      </div>
                    ) : (
                      <RichMessage text={message.text} messageId={`study-${message.id}`} source="assistant" />
                    )}
                  </div>
                );
              })
            )}
            {sending ? (
              <div class="study-msg study-msg-assistant study-msg-pending" role="status">
                <span class="study-typing" aria-hidden="true"><i /><i /><i /></span>
                Waiting for the model…
              </div>
            ) : null}
          </div>

          {/* Mandatory AI accuracy disclaimer (Conversational Interface 2.0, P5):
              once, directly above the composer; presentation only — never a
              transcript entry, never stored, never focused. */}
          <p class="ai-disclaimer">AI can make mistakes. Treat responses as reference material, not verified facts. Verify important information independently.</p>
          <form
            class="composer-box study-composer"
            onSubmit={(event: Event) => {
              event.preventDefault();
              submit();
            }}
          >
            {activeSelection && document ? (
              <div class="study-context-card" role="group" aria-label="Selected AI context">
                <div class="study-context-head">
                  <Icon name="spark" size={13} />
                  <span class="study-context-label" title={activeSelection.label}>{activeSelection.label}</span>
                  <button
                    type="button"
                    class="study-context-remove"
                    aria-label="Remove selected context"
                    title="Remove selected context"
                    onClick={onClearSelection}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>
                <p class="study-context-preview">{selectionPreview(activeSelection)}</p>
                <div class="study-context-meta">
                  <span title={document.title}>{document.title}</span>
                  <span>{contextSizeLabel(contextChars)}</span>
                </div>
                <label class="study-context-mode">
                  <span>Context</span>
                  <select
                    aria-label="Context mode"
                    value={activeSelection.contextMode}
                    onChange={(event: any) => onContextMode(event.currentTarget.value as StudyContextMode)}
                  >
                    {(Object.keys(CONTEXT_MODE_LABELS) as StudyContextMode[]).map((mode) => (
                      <option key={mode} value={mode}>{CONTEXT_MODE_LABELS[mode]}</option>
                    ))}
                  </select>
                </label>
              </div>
            ) : attached && document ? (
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
            {hasShots ? (
              <div class="study-shot-strip" role="group" aria-label="Attached screenshots">
                {screenshots.map((shot) => {
                  const label = describeScreenshot(shot.meta);
                  return (
                    <div class="study-shot-chip" key={shot.id}>
                      <img src={shot.dataUrl} alt={label} />
                      <span class="study-shot-label" title={label}>{label}</span>
                      {onRemoveScreenshot ? (
                        <button
                          type="button"
                          aria-label="Remove screenshot"
                          title="Remove screenshot"
                          onClick={() => onRemoveScreenshot(shot.id)}
                        >
                          <Icon name="close" size={11} />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
            <textarea
              ref={textareaRef}
              rows={2}
              aria-label="Ask a question"
              placeholder={hasShots ? "Ask about the screenshots, or leave empty for an explanation…" : activeSelection ? "Ask about the selected content…" : attached ? "Ask about files in view…" : "Ask anything…"}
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
              <StudyModelPicker
                providers={providers}
                value={providerId}
                disabled={sending}
                onRefresh={onRefreshProviders}
                onChange={onProvider}
              />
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
                  disabled={(!question.trim() && !hasShots) || !providerId}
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

      {activeTab === "details" ? <div class="study-aside-body">{detailsBody}</div> : null}

      {activeTab === "related" ? <div class="study-aside-body">{relatedBody}</div> : null}

      {activeTab === "annotations" ? <div class="study-aside-body">{annotationsBody}</div> : null}

      {activeTab === "info" ? (
        <div class="study-aside-body study-aside-info">
          <h4 class="study-info-head">Details</h4>
          {detailsBody}
          <h4 class="study-info-head">Cards and materials</h4>
          {relatedBody}
          <h4 class="study-info-head">Highlights</h4>
          {annotationsBody}
        </div>
      ) : null}
    </aside>
  );
}

export default StudyAside;
