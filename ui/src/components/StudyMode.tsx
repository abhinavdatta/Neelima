import { useEffect, useRef, useState } from "preact/hooks";
import { BackgroundCodingNotice } from "./BackgroundCodingNotice";
import ModeWindowControls from "./ModeWindowControls";
import { AuroraFlower } from "./AuroraFlower";
import { Icon } from "./Icon";
import { setState, useStore } from "../store";
import { cmd, listen } from "../tauri";
import { readStudyData, writeStudyData } from "../study/studyStore";
import { PracticeLoop } from "../study/PracticeLoop";
import { StudyDocumentView } from "../study/StudyDocumentView";
import { StudySidebar } from "../study/StudySidebar";
import { documentFormat, formatBadge, formatIcon, formatLabel } from "../study/studyFormats";
import { StudyAside } from "../study/StudyAside";
import type { StudyRightTab } from "../study/StudyAside";
import { StudyHome } from "../study/StudyHome";
import { StudyLibrary } from "../study/StudyLibrary";
import { isMobilePlatform } from "../platform";
import { useMobileVisualViewport } from "../study/mobile/mobileHooks";
import { StudyMobileNav } from "../study/mobile/StudyMobileNav";
import type { MobileTab } from "../study/mobile/StudyMobileNav";
import { StudyMobileHome } from "../study/mobile/StudyMobileHome";
import { StudyMobileChats } from "../study/mobile/StudyMobileChats";
import { StudyMobileLibrary } from "../study/mobile/StudyMobileLibrary";
import { StudyMobilePractice } from "../study/mobile/StudyMobilePractice";
import { StudyMobileReader } from "../study/mobile/StudyMobileReader";
import { StudyMobileChat } from "../study/mobile/StudyMobileChat";
import { StudyMobileFocus } from "../study/mobile/StudyMobileFocus";
import { defaultStudyProvider, isWebProvider, studyProviderOptions, studyTurns, webProfileIdOf } from "../study/studyChat";
import type { StudyProviderOption } from "../study/studyChat";
import { StudyWebWindow } from "../study/StudyWebWindow";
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

interface DocViewState {
  page: number;
  zoom: number;
  sheetIndex: number;
}

const FRESH_VIEW: DocViewState = { page: 1, zoom: 1, sheetIndex: 0 };

function SearchResults({
  data,
  query,
  onOpenDocument,
  onOpenSubject,
  onOpenConversation,
  compact,
}: {
  data: StudyData;
  query: string;
  onOpenDocument: (documentId: string) => void;
  onOpenSubject: (subjectId: string) => void;
  onOpenConversation: (conversationId: string) => void;
  compact?: boolean;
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
        {compact ? null : (
          <>
            <p class="mode-eyebrow">SEARCH</p>
            <h1>Search your study space</h1>
            <p class="study-lede">Find a file, a card or a conversation. Everything stays on this computer.</p>
          </>
        )}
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
  mobile: mobileOverride,
}: {
  onChangeMode: () => void;
  onReturnToCoding: () => void;
  codingActivity: "running" | "approval" | null;
  /** Test/preview hook. Production uses the runtime OS (Android/iOS). */
  mobile?: boolean;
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
  // One view state per open document: switching tabs keeps page, zoom and
  // selected worksheet for each file.
  const [docViews, setDocViews] = useState<Record<string, DocViewState>>({});
  const [slideCounts, setSlideCounts] = useState<Record<string, number>>({});
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [panelWidths, setPanelWidths] = useState<{ left?: number; right?: number }>({});
  const activeView = activeDocumentId ? docViews[activeDocumentId] ?? FRESH_VIEW : FRESH_VIEW;
  const page = activeView.page;
  const zoom = activeView.zoom;
  const sheetIndex = activeView.sheetIndex;
  const patchActiveView = (patch: Partial<DocViewState> | ((view: DocViewState) => DocViewState)) => {
    const id = activeDocumentId;
    if (!id) return;
    setDocViews((views) => {
      const current = views[id] ?? FRESH_VIEW;
      const next = typeof patch === "function" ? patch(current) : { ...current, ...patch };
      return { ...views, [id]: next };
    });
  };
  const setPage = (value: number | ((current: number) => number)) =>
    patchActiveView((view) => ({ ...view, page: typeof value === "function" ? value(view.page) : value }));
  const setZoom = (value: number | ((current: number) => number)) =>
    patchActiveView((view) => ({ ...view, zoom: typeof value === "function" ? value(view.zoom) : value }));
  const setSheetIndex = (value: number) => patchActiveView((view) => ({ ...view, sheetIndex: value }));
  const [tabFade, setTabFade] = useState({ left: false, right: false });
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const [includeDocument, setIncludeDocument] = useState(true);
  const [providers, setProviders] = useState<StudyProviderOption[]>([]);
  const [providerId, setProviderId] = useState("");
  const [sending, setSending] = useState(false);
  const [webWindowOpen, setWebWindowOpen] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const store = useStore();
  const mobile = mobileOverride ?? isMobilePlatform();
  const mobileRootRef = useRef<HTMLElement | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>("home");
  const [mobileSub, setMobileSub] = useState<"chat" | "reader" | "search" | "focus" | null>(null);
  const [mobileDocumentId, setMobileDocumentId] = useState<string | null>(null);
  const mobileChatMemory = useRef<{ drafts: Record<string, string>; scroll: Record<string, number> }>({ drafts: {}, scroll: {} });
  const stopRequestedRef = useRef(false);
  useMobileVisualViewport(mobileRootRef);

  // The browser profile behind the current picker choice, when it is one.
  const webProfileId = webProfileIdOf(providerId);
  const webProviderName = providers.find((option) => option.id === providerId)?.label ?? "Browser chat";
  const providerIdRef = useRef(providerId);
  providerIdRef.current = providerId;
  const webProviderNameRef = useRef(webProviderName);
  webProviderNameRef.current = webProviderName;

  const activeDocument = data.documents.find((document) => document.id === activeDocumentId) ?? null;
  const activeFormat = activeDocument ? documentFormat(activeDocument) : null;
  const activeIsDeck = activeFormat === "pptx" || activeFormat === "odp";
  const activePageCount = activeDocument
    ? activeFormat === "pdf"
      ? activeDocument.pages
      : activeIsDeck
        ? slideCounts[activeDocument.id] ?? 0
        : 0
    : 0;
  const mobileDocument = mobileDocumentId
    ? data.documents.find((document) => document.id === mobileDocumentId) ?? null
    : null;
  const activeConversation = data.conversations.find((conversation) => conversation.id === activeConversationId) ?? null;
  const activeSubjectForDoc = activeDocument
    ? data.subjects.find((subject) => subject.id === activeDocument.subjectId) ?? null
    : null;
  const openDocuments = openTabs
    .map((id) => data.documents.find((document) => document.id === id) ?? null)
    .filter((document): document is StudyDocument => document !== null);

  const say = (text: string, tone: "ok" | "warn" = "ok") => setNotice({ tone, text });

  // Study answers use the configured API providers, browser chats and local
  // models. The list is re-read when Settings closes, so a newly added
  // provider appears without a restart.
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

  // A browser chat that needs sign-in opens its window inside Study instead of
  // waiting unseen, so the person can finish sign-in and let the answer run.
  useEffect(() => {
    let disposed = false;
    let off: (() => void) | null = null;
    void listen("evt", (event: any) => {
      const payload = event?.payload;
      if (!payload || payload.kind !== "provider-login-required" || payload.silent) return;
      if (!isWebProvider(providerIdRef.current)) return;
      setWebWindowOpen(true);
      say(
        `Sign in to ${webProviderNameRef.current} in the window that opened. Neelima will continue the question when you are signed in.`,
        "warn",
      );
    })
      .then((unlisten) => {
        if (disposed) unlisten?.();
        else off = unlisten;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      off?.();
    };
  }, []);

  // A non-browser provider has no provider window to show.
  useEffect(() => {
    if (!webProfileId) setWebWindowOpen(false);
  }, [webProfileId]);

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
    setIncludeDocument(true);
    if (mobile) {
      setMobileDocumentId(documentId);
      setMobileSub("reader");
    }
  };

  const startPanelResize = (side: "left" | "right", event: any) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const rect = workspace.getBoundingClientRect();
    const sidebar = workspace.querySelector<HTMLElement>(".study-sidebar");
    const aside = workspace.querySelector<HTMLElement>(".study-aside");
    const startX = Number(event.clientX) || 0;
    const startWidth = side === "left"
      ? sidebar?.getBoundingClientRect().width ?? 232
      : aside?.getBoundingClientRect().width ?? 384;
    const otherWidth = side === "left"
      ? aside?.getBoundingClientRect().width ?? 0
      : sidebar?.getBoundingClientRect().width ?? 0;
    const minWidth = side === "left" ? 180 : 288;
    const maxWidth = Math.max(minWidth, Math.min(side === "left" ? 340 : 520, rect.width - otherWidth - 380));
    const move = (ev: any) => {
      const delta = (Number(ev.clientX) || 0) - startX;
      const raw = side === "left" ? startWidth + delta : startWidth - delta;
      const width = Math.round(Math.max(minWidth, Math.min(maxWidth, raw)));
      setPanelWidths((current) => (current[side] === width ? current : { ...current, [side]: width }));
    };
    const stop = () => {
      globalThis.removeEventListener("pointermove", move);
      globalThis.removeEventListener("pointerup", stop);
      globalThis.removeEventListener("pointercancel", stop);
      globalThis.document.body.classList.remove("study-resizing");
    };
    globalThis.document.body.classList.add("study-resizing");
    globalThis.addEventListener("pointermove", move);
    globalThis.addEventListener("pointerup", stop);
    globalThis.addEventListener("pointercancel", stop);
  };
  const nudgePanel = (side: "left" | "right", delta: number) => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const current = side === "left"
      ? workspace.querySelector<HTMLElement>(".study-sidebar")?.getBoundingClientRect().width ?? 232
      : workspace.querySelector<HTMLElement>(".study-aside")?.getBoundingClientRect().width ?? 384;
    const width = Math.round(Math.max(side === "left" ? 180 : 288, Math.min(side === "left" ? 340 : 520, current + delta)));
    setPanelWidths((widths) => ({ ...widths, [side]: width }));
  };
  const closeTab = (documentId: string) => {
    setOpenTabs((tabs) => {
      const remaining = tabs.filter((id) => id !== documentId);
      if (documentId === activeDocumentId) {
        setActiveDocumentId(remaining[0] ?? null);
      }
      return remaining;
    });
    setDocViews((views) => {
      if (!(documentId in views)) return views;
      const next = { ...views };
      delete next[documentId];
      return next;
    });
    setSlideCounts((counts) => {
      if (!(documentId in counts)) return counts;
      const next = { ...counts };
      delete next[documentId];
      return next;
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
    if (mobile) {
      setMobileDocumentId(activeDocumentId);
      setMobileTab("chats");
      setMobileSub("chat");
    }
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

  /** Mobile chat history opens the conversation in place. The linked document
   *  is bound as context without switching the screen to the Reader. */
  const openMobileConversation = (conversationId: string) => {
    const conversation = data.conversations.find((item) => item.id === conversationId);
    if (!conversation) return;
    setActiveConversationId(conversationId);
    setRightTab("ask");
    setRightOpen(true);
    setIncludeDocument(true);
    const linked = conversation.documentId
      ? data.documents.find((document) => document.id === conversation.documentId) ?? null
      : null;
    if (linked) {
      setActiveDocumentId(linked.id);
      setOpenTabs((tabs) => (tabs.includes(linked.id) ? tabs : [...tabs, linked.id]));
      setMobileDocumentId(linked.id);
    } else {
      setMobileDocumentId(null);
    }
    setMobileTab("chats");
    setMobileSub("chat");
  };

  /** Reader -> Ask AI opens or creates the document's conversation. No request
   *  is sent here; the question and the document leave only on Send. */
  const askAboutDocument = (document: StudyDocument) => {
    setActiveDocumentId(document.id);
    setMobileDocumentId(document.id);
    setOpenTabs((tabs) => (tabs.includes(document.id) ? tabs : [...tabs, document.id]));
    let conversation = [...data.conversations]
      .filter((item) => item.documentId === document.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
    if (!conversation) {
      const created = createConversation(data, { subjectId: document.subjectId, documentId: document.id });
      if (!created.ok || !created.value) {
        say(created.error ?? "Could not start a chat.", "warn");
        return;
      }
      update(created.data);
      conversation = created.value;
    }
    setActiveConversationId(conversation.id);
    setRightTab("ask");
    setRightOpen(true);
    setIncludeDocument(true);
    setMobileTab("chats");
    setMobileSub("chat");
  };

  const startMobileFocus = (subjectId: string) => {
    const latest = readStudyData();
    const elapsed = elapsedSeconds(latest.timer, Date.now());
    if (latest.timer.startedAt === null && elapsed === 0) {
      update(startTimer(latest, subjectId, "focus", Date.now()));
    }
    setMobileSub("focus");
  };

  const stopAnswer = () => {
    if (!sending) return;
    stopRequestedRef.current = true;
    void cmd.studyStop().catch(() => undefined);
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
      say("Set up a browser chat, an API provider or a local model in Settings first.", "warn");
      return;
    }
    // A browser answer runs with the provider page hidden. Close the Study
    // window first; closing hides the page without reloading it.
    if (isWebProvider(providerId)) setWebWindowOpen(false);
    let conversation = activeConversation;
    if (!conversation) {
      const seedDocument = mobile ? mobileDocument : activeDocument;
      const created = createConversation(data, {
        subjectId: seedDocument?.subjectId ?? null,
        documentId: seedDocument?.id ?? null,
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
    stopRequestedRef.current = false;
    setSending(true);
    try {
      const attachmentDocument = mobile
        ? mobileDocument
        : activeDocument && includeDocument
          ? activeDocument
          : null;
      let payload: { title: string; text: string } | null = null;
      if (attachmentDocument) {
        const docFormat = documentFormat(attachmentDocument);
        let text = attachmentDocument.text;
        if (docFormat === "pdf" && attachmentDocument.pages > 0) {
          text = `[Viewer: PDF, page ${page} of ${attachmentDocument.pages}]\n${text}`;
        } else if (docFormat === "pptx" || docFormat === "odp") {
          const slides = slideCounts[attachmentDocument.id];
          text = `[Viewer: presentation, slide ${page}${slides ? ` of ${slides}` : ""}]\n${text}`;
        }
        if (!text.trim()) text = `[Viewer: ${formatLabel(docFormat)}; no selectable text was extracted from this file.]`;
        payload = { title: attachmentDocument.title, text };
      }
      const answer = await cmd.studyAsk({ providerId, conversationId, question, document: payload, history });
      if (stopRequestedRef.current) {
        say("Answer stopped.");
        return;
      }
      addMessage(conversationId, {
        role: "assistant",
        text: answer && answer.trim() ? answer : "(The model returned an empty answer.)",
      });
    } catch (error) {
      if (stopRequestedRef.current) {
        say("Answer stopped.");
      } else {
        const message = String(error);
        addMessage(conversationId, { role: "assistant", text: message, failed: true });
        say(`The answer failed: ${message}`, "warn");
      }
    } finally {
      stopRequestedRef.current = false;
      setSending(false);
    }
  };

  const openWebWindow = () => {
    if (!webProfileId) return;
    setWebWindowOpen(true);
  };
  const closeWebWindow = () => setWebWindowOpen(false);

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
    if (mobile) {
      setMobileTab("library");
      setMobileSub(null);
    }
  };

  const practiceSubject = practice ? data.subjects.find((subject) => subject.id === practice.subjectId) ?? null : null;

  const rememberPages = (count: number) => {
    if (!activeDocument || activeDocument.pages === count) return;
    update((latest) => setDocumentPages(latest, activeDocument.id, count));
  };

  const handleDocumentPages = (count: number) => {
    if (!activeDocument) return;
    const docFormat = documentFormat(activeDocument);
    if (docFormat === "pdf") {
      rememberPages(count);
    } else {
      setSlideCounts((counts) =>
        counts[activeDocument.id] === count ? counts : { ...counts, [activeDocument.id]: count },
      );
    }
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
    return (
      <StudyDocumentView
        key={activeDocument.id}
        document={activeDocument}
        zoom={zoom}
        page={page}
        sheetIndex={sheetIndex}
        onPage={setPage}
        onPages={handleDocumentPages}
        onSheetIndex={setSheetIndex}
        onZoom={setZoom}
        onError={(message) => say(message, "warn")}
      />
    );
  };

  if (mobile) {
    const readerSubjectName = activeDocument
      ? data.subjects.find((subject) => subject.id === activeDocument.subjectId)?.name ?? ""
      : "";
    const readerCardCount = activeDocument
      ? data.cards.filter((card) => card.documentId === activeDocument.id || card.subjectId === activeDocument.subjectId).length
      : 0;
    const openMobileLibraryRoot = () => {
      setLibrarySubjectId(null);
      setView("library");
      setMobileTab("library");
      setMobileSub(null);
    };
    const selectMobileTab = (tab: MobileTab) => {
      setMobileSub(null);
      setMobileTab(tab);
      if (tab === "home") setView("home");
      if (tab === "library") {
        setLibrarySubjectId(null);
        setView("library");
      }
    };

    const renderMobileRoot = () => {
      if (mobileTab === "chats") {
        return (
          <StudyMobileChats
            data={data}
            onOpenConversation={openMobileConversation}
            onNewChat={newChat}
            onOpenLibrary={openMobileLibraryRoot}
            onDeleteConversation={removeConversation}
          />
        );
      }
      if (mobileTab === "library") {
        return (
          <StudyMobileLibrary
            data={data}
            subjectId={librarySubjectId}
            onChange={update}
            onNotice={say}
            onSelectSubject={setLibrarySubjectId}
            onOpenDocument={openDocument}
            onPractice={openPractice}
            onStartFocus={startMobileFocus}
            onOpenSearch={() => setMobileSub("search")}
          />
        );
      }
      if (mobileTab === "practice") {
        return (
          <StudyMobilePractice
            data={data}
            onPractice={openPractice}
            onOpenSubject={openSubject}
            onOpenLibrary={openMobileLibraryRoot}
            onOpenFocus={() => setMobileSub("focus")}
          />
        );
      }
      return (
        <StudyMobileHome
          data={data}
          openTabs={openTabs}
          onNewChat={newChat}
          onOpenChat={openMobileConversation}
          onOpenDocument={openDocument}
          onOpenSubject={openSubject}
          onOpenLibrary={openMobileLibraryRoot}
          onOpenPracticeTab={() => selectMobileTab("practice")}
          onOpenFocus={() => setMobileSub("focus")}
          onPractice={openPractice}
        />
      );
    };

    return (
      <main
        ref={mobileRootRef}
        class="study-mode-surface study-mobile"
        aria-label="Study Mode"
        data-study-route={mobileSub ?? mobileTab}
      >
        {notice ? (
          <p class={`study-notice study-notice-${notice.tone} study-m-notice`} role="status">
            {notice.text}
            <button class="study-notice-close" type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}>×</button>
          </p>
        ) : null}

        {mobileSub === "chat" ? (
          <StudyMobileChat
            key={activeConversationId ?? "new"}
            conversation={activeConversation}
            document={mobileDocument}
            documents={data.documents}
            subjects={data.subjects}
            providers={providers}
            providerId={providerId}
            sending={sending}
            memory={mobileChatMemory.current}
            onProvider={setProviderId}
            onAsk={(question) => void ask(question)}
            onStop={stopAnswer}
            onNewChat={newChat}
            onBack={() => { setMobileTab("chats"); setMobileSub(null); }}
            onPickDocument={setMobileDocumentId}
            onOpenSettings={() => setState({ settingsOpen: true })}
            onRefreshProviders={() => void refreshProviders()}
            webProviderName={webProfileId ? webProviderName : ""}
            onOpenWebWindow={webProfileId ? openWebWindow : undefined}
          />
        ) : mobileSub === "reader" ? (
          <StudyMobileReader
            document={activeDocument}
            subjectName={readerSubjectName}
            page={page}
            zoom={zoom}
            cardCount={readerCardCount}
            onPage={setPage}
            onZoom={setZoom}
            onPages={rememberPages}
            onNotes={(notes) => {
              if (activeDocument) update((latest) => setDocumentNotes(latest, activeDocument.id, notes));
            }}
            onBack={() => setMobileSub(null)}
            onAsk={askAboutDocument}
            onOpenLibrary={openMobileLibraryRoot}
          />
        ) : mobileSub === "focus" ? (
          <StudyMobileFocus
            data={data}
            onChange={update}
            onNotice={say}
            onBack={() => setMobileSub(null)}
          />
        ) : mobileSub === "search" ? (
          <section class="study-m-substudy" aria-label="Search study space">
            <header class="study-m-sub-head">
              <button type="button" class="study-m-icon-btn" aria-label="Back to Library" onClick={() => setMobileSub(null)}>
                <Icon name="arrow-left" size={20} />
              </button>
              <div class="study-m-chat-head-main">
                <h1>Search</h1>
                <p class="study-m-chat-context">Files, cards and chats</p>
              </div>
            </header>
            <div class="study-m-subscroll">
              <div class="study-search-bar" style={{ margin: "14px 16px 4px" }}>
                <Icon name="search" size={16} />
                <input
                  aria-label="Search study space"
                  placeholder="Search files, cards and chats"
                  value={searchQuery}
                  onInput={(event: any) => setSearchQuery(event.currentTarget.value)}
                />
              </div>
              <SearchResults
                data={data}
                query={searchQuery}
                compact
                onOpenDocument={openDocument}
                onOpenSubject={openSubject}
                onOpenConversation={openMobileConversation}
              />
            </div>
          </section>
        ) : (
          <>
            <header class="study-m-appbar">
              <div class="study-m-brand">
                <span class="titlebar-mark" aria-hidden="true">N</span>
                <span>Study</span>
              </div>
              <button
                type="button"
                class="study-m-icon-btn"
                aria-label="Study settings"
                title="Settings"
                onClick={() => setState({ settingsOpen: true })}
              >
                <Icon name="settings" size={21} />
              </button>
            </header>
            <div class="study-m-content">{renderMobileRoot()}</div>
            <StudyMobileNav active={mobileTab} onSelect={selectMobileTab} />
          </>
        )}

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

        {webWindowOpen && webProfileId ? (
          <StudyWebWindow profileId={webProfileId} name={webProviderName} onClose={closeWebWindow} />
        ) : null}
      </main>
    );
  }

  return (
    <main class="study-mode-surface" aria-label="Study Mode" data-study-route={view}>
      <header class="mode-surface-header">
        <div class="mode-drag-region" data-tauri-drag-region aria-hidden="true" />
        <div class="mode-brand">
          <span class="titlebar-brand" title="Neelima">
            <span class="titlebar-mark" aria-hidden="true">N</span>
            <span class="titlebar-wordmark">Neelima</span>
          </span>
          <span class="mode-header-divider study-brand-suffix">/</span>
          <span class="study-brand-suffix study-header-context">Study Mode</span>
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
                    title={`${document.title} · ${formatLabel(documentFormat(document))}`}
                    onClick={() => setActiveDocumentId(document.id)}
                  >
                    <Icon name={formatIcon(documentFormat(document))} size={13} />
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
          <button class="mode-switch-control" type="button" onClick={onChangeMode}>Change mode</button>
          <ModeWindowControls />
        </div>
      </header>

      <div
        ref={workspaceRef}
        class={`study-workspace${rightOpen ? "" : " aside-closed"}`}
        style={{
          ...(panelWidths.left !== undefined ? { "--study-sidebar-w": `${panelWidths.left}px` } : {}),
          ...(panelWidths.right !== undefined ? { "--study-aside-w": `${panelWidths.right}px` } : {}),
        } as any}
      >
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

        <div
          class="study-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize navigation panel"
          title="Drag to resize · double-click to reset"
          tabIndex={0}
          onPointerDown={(event: any) => startPanelResize("left", event)}
          onDblClick={() => setPanelWidths((widths) => ({ ...widths, left: undefined }))}
          onKeyDown={(event: any) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              nudgePanel("left", event.key === "ArrowRight" ? 16 : -16);
            }
          }}
        />

        <section class="study-center" aria-label="Study workspace">
          {/* The same ambient aurora as the Coding main panel. No spot carriers:
              the static anchors keep the decorative light behind the content
              while the user's aurora style, speed and brightness tokens apply. */}
          <div class="aurora-waves" aria-hidden="true">
            <span class="aurora-glow aurora-glow-1" />
            <span class="aurora-ripple aurora-ripple-1" />
            <span class="aurora-glow aurora-glow-2" />
            <span class="aurora-ripple aurora-ripple-2" />
            <span class="aurora-glow aurora-glow-3" />
            <span class="aurora-ripple aurora-ripple-3" />
            <span class="aurora-wash aurora-wash-1" />
            <span class="aurora-wash aurora-wash-2" />
            <span class="aurora-wash aurora-wash-3" />
            <AuroraFlower />
          </div>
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
                    {activeFormat ? <span class="study-reader-format">{formatBadge(activeFormat)}</span> : null}
                    {activePageCount > 0 ? (
                      <div class="study-pager" role="group" aria-label={activeIsDeck ? "Slides" : "Pages"}>
                        <button
                          type="button"
                          aria-label={activeIsDeck ? "Previous slide" : "Previous page"}
                          disabled={page <= 1}
                          onClick={() => setPage((value) => Math.max(1, value - 1))}
                        >
                          <Icon name="chevron-left" size={15} />
                        </button>
                        <input
                          type="number"
                          aria-label={activeIsDeck ? "Slide number" : "Page number"}
                          min={1}
                          max={activePageCount}
                          value={Math.min(activePageCount, Math.max(1, page))}
                          onChange={(event: any) => {
                            const next = Number(event.currentTarget.value);
                            if (Number.isFinite(next)) setPage(Math.min(activePageCount, Math.max(1, Math.round(next))));
                          }}
                        />
                        <span>of {activePageCount}</span>
                        <button
                          type="button"
                          aria-label={activeIsDeck ? "Next slide" : "Next page"}
                          disabled={page >= activePageCount}
                          onClick={() => setPage((value) => Math.min(activePageCount, value + 1))}
                        >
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
          <div
            class="study-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize assistant panel"
            title="Drag to resize · double-click to reset"
            tabIndex={0}
            onPointerDown={(event: any) => startPanelResize("right", event)}
            onDblClick={() => setPanelWidths((widths) => ({ ...widths, right: undefined }))}
            onKeyDown={(event: any) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                nudgePanel("right", event.key === "ArrowLeft" ? 16 : -16);
              }
            }}
          />
        ) : null}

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
            onStop={stopAnswer}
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
            webProviderName={webProfileId ? webProviderName : ""}
            onOpenWebWindow={webProfileId ? openWebWindow : undefined}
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

      {webWindowOpen && webProfileId ? (
        <StudyWebWindow profileId={webProfileId} name={webProviderName} onClose={closeWebWindow} />
      ) : null}
    </main>
  );
}

export default StudyMode;
