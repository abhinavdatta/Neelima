import { useEffect, useRef, useState } from "preact/hooks";
import { BackgroundCodingNotice } from "./BackgroundCodingNotice";
import ModeWindowControls from "./ModeWindowControls";
import { Icon } from "./Icon";
import { setState, useStore } from "../store";
import { cmd } from "../tauri";
import { readStudyData, writeStudyData } from "../study/studyStore";
import { PracticeLoop } from "../study/PracticeLoop";
import { PdfReader } from "../study/PdfReader";
import { StudySidebar } from "../study/StudySidebar";
import { StudyAside } from "../study/StudyAside";
import type { StudyRightTab } from "../study/StudyAside";
import { StudyHome } from "../study/StudyHome";
import { StudyLibrary } from "../study/StudyLibrary";
import { defaultStudyProvider, studyProviderOptions, studyTurns } from "../study/studyChat";
import type { StudyProviderOption } from "../study/studyChat";
import {
  appendConversationMessage,
  cardStats,
  createConversation,
  deleteConversation,
  elapsedSeconds,
  startTimer,
  setDocumentNotes,
  setDocumentPages,
} from "../study/studyData";
import type { StudyData, StudyDocument } from "../study/studyData";

/** Study routes that are not the reader. The reader itself is chosen by the
 *  active document. Coding keeps its own route and never shares this state. */
type StudyView = "home" | "library" | "search" | "reader";

type Notice = { tone: "ok" | "warn"; text: string } | null;

function SearchResults({
  data,
  query,
  onOpenDocument,
  onOpenSubject,
  onOpenConversation,
}: {
  data: StudyData;
  query: string;
  onOpenDocument: (documentId: string) => void;
  onOpenSubject: (subjectId: string) => void;
  onOpenConversation: (conversationId: string) => void;
}) {
  const needle = query.trim().toLowerCase();
  const documents = needle
    ? data.documents.filter((doc) => doc.title.toLowerCase().includes(needle) || doc.text.toLowerCase().includes(needle))
    : [];
  const cards = needle
    ? data.cards.filter((card) => card.front.toLowerCase().includes(needle) || card.back.toLowerCase().includes(needle))
    : [];
  const chats = needle
    ? data.conversations.filter(
        (chat) =>
          chat.title.toLowerCase().includes(needle) ||
          chat.messages.some((message) => message.text.toLowerCase().includes(needle)),
      )
    : [];
  const excerpt = (text: string) => {
    if (!needle) return "";
    const at = text.toLowerCase().indexOf(needle);
    if (at < 0) return "";
    const start = Math.max(0, at - 40);
    return text.slice(start, start + 120).replace(/\s+/g, " ");
  };
  const total = documents.length + cards.length + chats.length;

  return (
    <div class="study-scroll">
      <div class="study-shell study-search">
        <p class="mode-eyebrow">SEARCH</p>
        <h1>Search your study space</h1>
        <p class="study-lede">Find a file, a card or a conversation. Everything stays on this computer.</p>
        {!needle ? (
          <p class="study-empty">Type in the search box to see results.</p>
        ) : total === 0 ? (
          <p class="study-empty">Nothing matches “{query.trim()}”.</p>
        ) : (
          <div>
            {documents.length > 0 ? (
              <section class="study-section">
                <div class="study-section-head"><h2>Files</h2><span class="dim">{documents.length}</span></div>
                <ul class="study-docs">
                  {documents.slice(0, 20).map((doc) => (
                    <li class="study-doc" key={doc.id}>
                      <button class="study-doc-open" type="button" onClick={() => onOpenDocument(doc.id)}>
                        <b>{doc.title}</b>
                        <span class="dim">{excerpt(doc.text) || `${doc.text.length.toLocaleString()} characters`}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {cards.length > 0 ? (
              <section class="study-section">
                <div class="study-section-head"><h2>Cards</h2><span class="dim">{cards.length}</span></div>
                <ul class="study-docs">
                  {cards.slice(0, 20).map((card) => (
                    <li class="study-doc" key={card.id}>
                      <button class="study-doc-open" type="button" onClick={() => onOpenSubject(card.subjectId)}>
                        <b>{card.front}</b>
                        <span class="dim">{card.back.slice(0, 120)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {chats.length > 0 ? (
              <section class="study-section">
                <div class="study-section-head"><h2>Chats</h2><span class="dim">{chats.length}</span></div>
                <ul class="study-docs">
                  {chats.slice(0, 20).map((chat) => (
                    <li class="study-doc" key={chat.id}>
                      <button class="study-doc-open" type="button" onClick={() => onOpenConversation(chat.id)}>
                        <b>{chat.title}</b>
                        <span class="dim">
                          {chat.messages.length === 1 ? "1 message" : `${chat.messages.length} messages`} ·{" "}
                          {excerpt(chat.messages.map((message) => message.text).join(" ")) || new Date(chat.updatedAt).toLocaleDateString()}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

export function StudyMode({
  onChangeMode,
  onReturnToCoding,
  codingActivity,
}: {
  onChangeMode: () => void;
  onReturnToCoding: () => void;
  codingActivity: "running" | "approval" | null;
}) {
  // The Study surface owns its record. Storage is read once on mount and
  // written once per change, so no other component holds a second copy.
  const [data, setData] = useState<StudyData>(() => readStudyData());
  const update = (next: StudyData | ((data: StudyData) => StudyData)): StudyData => {
    const value = writeStudyData(typeof next === "function" ? next(data) : next);
    setData(value);
    return value;
  };
  const [view, setView] = useState<StudyView>(() => (data.documents.length > 0 ? "reader" : "home"));
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(() => data.documents[0]?.id ?? null);
  const [openTabs, setOpenTabs] = useState<string[]>(() => (data.documents[0] ? [data.documents[0].id] : []));
  const [activeConversationId, setActiveConversationId] = useState<string | null>(() => data.conversations[0]?.id ?? null);
  const [leftTab, setLeftTab] = useState<"files" | "chats">("files");
  const [rightTab, setRightTab] = useState<StudyRightTab>("ask");
  const [rightOpen, setRightOpen] = useState(true);
  const [scopeSubjectId, setScopeSubjectId] = useState<string | null>(null);
  const [librarySubjectId, setLibrarySubjectId] = useState<string | null>(null);
  const [confirmConversationId, setConfirmConversationId] = useState<string | null>(null);
  const [practice, setPractice] = useState<{ subjectId: string; all: boolean } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [tabFade, setTabFade] = useState({ left: false, right: false });
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const [includeDocument, setIncludeDocument] = useState(true);
  const [providers, setProviders] = useState<StudyProviderOption[]>([]);
  const [providerId, setProviderId] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const store = useStore();

  const activeDocument = data.documents.find((document) => document.id === activeDocumentId) ?? null;
  const activeConversation = data.conversations.find((conversation) => conversation.id === activeConversationId) ?? null;
  const activeSubjectForDoc = activeDocument
    ? data.subjects.find((subject) => subject.id === activeDocument.subjectId) ?? null
    : null;
  const openDocuments = openTabs
    .map((id) => data.documents.find((document) => document.id === id) ?? null)
    .filter((document): document is StudyDocument => document !== null);

  const say = (text: string, tone: "ok" | "warn" = "ok") => setNotice({ tone, text });

  // Study answers use the configured API providers and local models only. The
  // list is re-read when Settings closes, so a newly added provider appears
  // without a restart.
  const refreshProviders = async () => {
    try {
      const list: any = await cmd.providersList();
      const options = studyProviderOptions(list);
      setProviders(options);
      setProviderId((current) => defaultStudyProvider(options, current, list?.api_default));
    } catch {
      setProviders([]);
    }
  };

  useEffect(() => {
    void refreshProviders();
  }, [store.settingsOpen]);

  // Header tabs scroll sideways when the window is narrow. The fade classes
  // show which side still has tabs.
  useEffect(() => {
    const strip = tabsRef.current;
    if (!strip) return;
    const update = () => {
      const left = strip.scrollLeft > 1;
      const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
      setTabFade((current) => (current.left === left && current.right === right ? current : { left, right }));
    };
    update();
    strip.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    observer?.observe(strip);
    return () => {
      strip.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [view, openTabs.length, rightOpen]);

  // A document opened from the sidebar brings its tab into view.
  useEffect(() => {
    const strip = tabsRef.current;
    const active = strip?.querySelector<HTMLElement>(".study-doc-tab.active");
    if (!strip || !active) return;
    const stripRect = strip.getBoundingClientRect();
    const tabRect = active.getBoundingClientRect();
    if (tabRect.left < stripRect.left) strip.scrollLeft -= stripRect.left - tabRect.left + 8;
    else if (tabRect.right > stripRect.right) strip.scrollLeft += tabRect.right - stripRect.right + 8;
  }, [activeDocumentId, view, rightOpen]);

  // A deleted material must not leave the surface on a dead document.
  useEffect(() => {
    if (!activeDocumentId) return;
    if (data.documents.some((document) => document.id === activeDocumentId)) return;
    setOpenTabs((tabs) => {
      const remaining = tabs.filter((id) => data.documents.some((document) => document.id === id));
      setActiveDocumentId(remaining[0] ?? null);
      return remaining;
    });
  }, [data.documents, activeDocumentId]);

  const openDocument = (documentId: string) => {
    // Read the stored record: a file added in the same step (an import calls
    // onOpenDocument right after saving) is not in this render's data yet.
    const latest = readStudyData();
    if (!latest.documents.some((document) => document.id === documentId)) return;
    setActiveDocumentId(documentId);
    setOpenTabs((tabs) => (tabs.includes(documentId) ? tabs : [...tabs, documentId]));
    setView("reader");
    setPage(1);
    setZoom(1);
    setIncludeDocument(true);
  };

  const closeTab = (documentId: string) => {
    setOpenTabs((tabs) => {
      const remaining = tabs.filter((id) => id !== documentId);
      if (documentId === activeDocumentId) {
        const nextId = remaining[0] ?? null;
        setActiveDocumentId(nextId);
        setPage(1);
      }
      return remaining;
    });
  };

  const newChat = () => {
    const created = createConversation(data, {
      subjectId: activeDocument?.subjectId ?? librarySubjectId,
      documentId: activeDocument?.id ?? null,
    });
    if (!created.ok) {
      say(created.error ?? "Could not start a chat.", "warn");
      return;
    }
    update(created.data);
    setActiveConversationId(created.value?.id ?? null);
    setRightTab("ask");
    setRightOpen(true);
    setIncludeDocument(true);
  };

  const openConversation = (conversationId: string) => {
    const conversation = data.conversations.find((item) => item.id === conversationId);
    if (!conversation) return;
    setActiveConversationId(conversationId);
    setRightTab("ask");
    setRightOpen(true);
    bindConversationDocument(conversation.documentId);
  };

  const bindConversationDocument = (documentId: string | null) => {
    if (!documentId) return;
    openDocument(documentId);
  };

  const removeConversation = (conversationId: string) => {
    update(deleteConversation(data, conversationId));
    if (conversationId === activeConversationId) setActiveConversationId(null);
  };

  const addMessage = (
    conversationId: string,
    input: { role: "user" | "assistant"; text: string; failed?: boolean },
  ): boolean => {
    // Read the stored record for the latest state: an answer can arrive after
    // other Study changes (notes, cards, timer) have been saved.
    const latest = readStudyData();
    const result = appendConversationMessage(latest, conversationId, input);
    if (!result.ok) {
      say(result.error ?? "The message could not be saved.", "warn");
      return false;
    }
    update(result.data);
    return true;
  };

  const ask = async (question: string) => {
    if (sending) return;
    if (!providerId) {
      say("Set up an API provider or a local model in Settings first.", "warn");
      return;
    }
    let conversation = activeConversation;
    if (!conversation) {
      const created = createConversation(data, {
        subjectId: activeDocument?.subjectId ?? null,
        documentId: activeDocument?.id ?? null,
      });
      if (!created.ok || !created.value) {
        say(created.error ?? "Could not start a chat.", "warn");
        return;
      }
      update(created.data);
      conversation = created.value;
      setActiveConversationId(conversation.id);
    }
    const conversationId = conversation.id;
    const history = studyTurns(conversation.messages);
    if (!addMessage(conversationId, { role: "user", text: question })) return;
    setSending(true);
    try {
      const document = activeDocument && includeDocument
        ? { title: activeDocument.title, text: activeDocument.text }
        : null;
      const answer = await cmd.studyAsk({ providerId, conversationId, question, document, history });
      addMessage(conversationId, {
        role: "assistant",
        text: answer && answer.trim() ? answer : "(The model returned an empty answer.)",
      });
    } catch (error) {
      const message = String(error);
      addMessage(conversationId, { role: "assistant", text: message, failed: true });
      say(`The answer failed: ${message}`, "warn");
    } finally {
      setSending(false);
    }
  };

  // One entry point for both practice buttons. A subject with nothing due
  // still starts a full round; a subject with no cards is told to add one.
  const openPractice = (subjectId: string, mode: "due" | "all") => {
    const subject = data.subjects.find((item) => item.id === subjectId);
    if (!subject) return;
    const totals = cardStats(data, Date.now()).perSubject[subjectId] ?? { total: 0, due: 0 };
    if (totals.total === 0) {
      say("Add a card first, then start a round.", "warn");
      return;
    }
    const full = mode === "all" || totals.due === 0;
    if (mode === "due" && totals.due === 0) say("Nothing is due yet. This round takes every card.");
    if (data.timer.startedAt === null && elapsedSeconds(data.timer, Date.now()) === 0) {
      update(startTimer(data, subjectId, "review", Date.now()));
    }
    setPractice({ subjectId, all: full });
  };

  const openSubject = (subjectId: string) => {
    setLibrarySubjectId(subjectId);
    setView("library");
  };

  const practiceSubject = practice ? data.subjects.find((subject) => subject.id === practice.subjectId) ?? null : null;

  const rememberPages = (count: number) => {
    if (!activeDocument || activeDocument.pages === count) return;
    update((latest) => setDocumentPages(latest, activeDocument.id, count));
  };

  const readerBody = () => {
    if (!activeDocument) {
      return (
        <div class="study-reader-empty">
          <Icon name="file" size={30} />
          <h2>No document open</h2>
          <p>Choose a file from the sidebar, or add one in Library.</p>
          <button class="study-primary" type="button" onClick={() => setView("library")}>Open Library</button>
        </div>
      );
    }
    if (activeDocument.kind === "pdf") {
      return (
        <div class="study-page-scroll">
          <PdfReader documentId={activeDocument.id} page={page} zoom={zoom} onPages={rememberPages} />
        </div>
      );
    }
    return (
      <div class="study-page-scroll">
        <article class="study-text-page">
          {activeDocument.text.split(/\n{2,}/).slice(0, 600).map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </article>
      </div>
    );
  };

  return (
    <main class="study-mode-surface" aria-label="Study Mode" data-study-route={view}>
      <header class="mode-surface-header">
        <div class="mode-drag-region" data-tauri-drag-region aria-hidden="true" />
        <div class="mode-brand">
          <span class="titlebar-mark" aria-hidden="true">N</span>
          <span>Neelima</span>
          <span class="mode-header-divider study-brand-suffix">/</span>
          <span class="study-brand-suffix">Study Mode</span>
        </div>
        <div
          ref={tabsRef}
          class={`study-header-tabs${tabFade.left ? " fade-left" : ""}${tabFade.right ? " fade-right" : ""}`}
          role={view === "reader" ? "tablist" : undefined}
          aria-label={view === "reader" ? "Open documents" : undefined}
        >
          {view === "reader" ? (
            <>
              {openDocuments.map((document) => (
                <div class={`study-doc-tab${document.id === activeDocumentId ? " active" : ""}`} key={document.id}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={document.id === activeDocumentId}
                    title={document.title}
                    onClick={() => { setActiveDocumentId(document.id); setPage(1); }}
                  >
                    <Icon name="file" size={13} />
                    <span>{document.title}</span>
                  </button>
                  <button
                    type="button"
                    class="study-doc-tab-close"
                    aria-label={`Close ${document.title}`}
                    onClick={() => closeTab(document.id)}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>
              ))}
              <button class="study-doc-tab-add" type="button" aria-label="Add a document in Library" title="Add a document in Library" onClick={() => setView("library")}>
                <Icon name="add" size={15} />
              </button>
            </>
          ) : null}
        </div>
        <div class="mode-header-actions">
          <button class="mode-link-button" type="button" onClick={onChangeMode}>Change mode</button>
          <ModeWindowControls />
        </div>
      </header>

      <div class={`study-workspace${rightOpen ? "" : " aside-closed"}`}>
        <StudySidebar
          data={data}
          view={view}
          leftTab={leftTab}
          activeDocumentId={activeDocumentId}
          activeConversationId={activeConversationId}
          scopeSubjectId={scopeSubjectId}
          confirmConversationId={confirmConversationId}
          onScope={setScopeSubjectId}
          onTab={setLeftTab}
          onHome={() => setView("home")}
          onLibrary={() => setView("library")}
          onSearch={() => setView("search")}
          onNewChat={newChat}
          onOpenDocument={openDocument}
          onOpenConversation={openConversation}
          onDeleteConversation={removeConversation}
          onConfirmConversation={setConfirmConversationId}
          onOpenSettings={() => setState({ settingsOpen: true })}
        />

        <section class="study-center" aria-label="Study workspace">
          {notice ? (
            <p class={`study-notice study-notice-${notice.tone}`} role="status">
              {notice.text}
              <button class="study-notice-close" type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}>×</button>
            </p>
          ) : null}

          {view === "home" ? (
            <StudyHome
              data={data}
              onChange={update}
              onNotice={say}
              onOpenSubject={openSubject}
              onOpenLibrary={() => setView("library")}
            />
          ) : null}

          {view === "library" ? (
            <StudyLibrary
              data={data}
              subjectId={librarySubjectId}
              onChange={update}
              onNotice={say}
              onSelectSubject={setLibrarySubjectId}
              onOpenDocument={openDocument}
              onPractice={openPractice}
            />
          ) : null}

          {view === "search" ? (
            <div class="study-search-wrap">
              <div class="study-search-bar">
                <Icon name="search" size={16} />
                <input
                  aria-label="Search study space"
                  placeholder="Search files, cards and chats"
                  value={searchQuery}
                  autoFocus
                  onInput={(event: any) => setSearchQuery(event.currentTarget.value)}
                />
              </div>
              <SearchResults
                data={data}
                query={searchQuery}
                onOpenDocument={openDocument}
                onOpenSubject={openSubject}
                onOpenConversation={openConversation}
              />
            </div>
          ) : null}

          {view === "reader" ? (
            <div class="study-reader">
              {activeDocument ? (
                <>
                  <div class="study-reader-bar">
                    <div class="study-zoom-group" role="group" aria-label="Zoom">
                      <button type="button" aria-label="Zoom out" onClick={() => setZoom((value) => Math.max(0.5, Math.round((value - 0.1) * 10) / 10))}>−</button>
                      <span class="study-zoom" aria-live="polite">{Math.round(zoom * 100)}%</span>
                      <button type="button" aria-label="Zoom in" onClick={() => setZoom((value) => Math.min(2.5, Math.round((value + 0.1) * 10) / 10))}>+</button>
                    </div>
                    <span class="study-reader-title" title={activeDocument.title}>{activeDocument.title}</span>
                    {activeDocument.kind === "pdf" && activeDocument.pages > 0 ? (
                      <div class="study-pager" role="group" aria-label="Pages">
                        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
                          <Icon name="chevron-left" size={15} />
                        </button>
                        <input
                          type="number"
                          aria-label="Page number"
                          min={1}
                          max={activeDocument.pages}
                          value={page}
                          onChange={(event: any) => {
                            const next = Number(event.currentTarget.value);
                            if (Number.isFinite(next)) setPage(Math.min(activeDocument.pages, Math.max(1, Math.round(next))));
                          }}
                        />
                        <span>of {activeDocument.pages}</span>
                        <button type="button" aria-label="Next page" disabled={page >= activeDocument.pages} onClick={() => setPage((value) => Math.min(activeDocument.pages, value + 1))}>
                          <Icon name="chevron-right" size={15} />
                        </button>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      class="study-reader-panel-toggle"
                      aria-label={rightOpen ? "Hide the study panel" : "Show the study panel"}
                      aria-pressed={rightOpen}
                      title={rightOpen ? "Hide the study panel" : "Show the study panel"}
                      onClick={() => setRightOpen((value) => !value)}
                    >
                      <Icon name={rightOpen ? "panel-left-close" : "panel-left-open"} size={17} />
                    </button>
                  </div>
                  {readerBody()}
                </>
              ) : (
                readerBody()
              )}
            </div>
          ) : null}
        </section>

        {rightOpen ? (
          <StudyAside
            data={data}
            document={activeDocument}
            subjectName={activeSubjectForDoc?.name ?? ""}
            tab={rightTab}
            onTab={setRightTab}
            conversation={activeConversation}
            onNewChat={newChat}
            providers={providers}
            providerId={providerId}
            onProvider={setProviderId}
            sending={sending}
            includeDocument={includeDocument}
            onIncludeDocument={setIncludeDocument}
            onAsk={(question) => void ask(question)}
            onNotes={(notes) => {
              if (activeDocument) update((latest) => setDocumentNotes(latest, activeDocument.id, notes));
            }}
            onOpenLibrary={() => {
              if (activeDocument) setLibrarySubjectId(activeDocument.subjectId);
              setView("library");
            }}
            onPractice={openPractice}
            onOpenSettings={() => setState({ settingsOpen: true })}
            onRefreshProviders={() => void refreshProviders()}
          />
        ) : null}
      </div>

      {practice && practiceSubject ? (
        <div class="study-practice-overlay" role="dialog" aria-modal="true" aria-label="Practice">
          <div class="study-practice-dialog">
            <PracticeLoop
              key={`${practiceSubject.id}-${practice.all ? "all" : "due"}`}
              data={data}
              subject={practiceSubject}
              includeFuture={practice.all}
              onChange={update}
              onExit={() => setPractice(null)}
              onNotice={say}
            />
          </div>
        </div>
      ) : null}

      {codingActivity ? <BackgroundCodingNotice activity={codingActivity} onReturn={onReturnToCoding} /> : null}
    </main>
  );
}

export default StudyMode;
