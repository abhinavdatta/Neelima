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
  MAX_DOCUMENT_NOTES,
  appendConversationMessage,
  cardStats,
  createConversation,
  elapsedSeconds,
  startTimer,
  setDocumentNotes,
  setDocumentPages,
} from "../study/studyData";
import type { StudyData, StudyDocument } from "../study/studyData";
import { StudyMenuProvider, StudyMenuTrigger, useStudyMenu } from "../study/StudyContextMenu";
import type { StudyMenuAction } from "../study/StudyContextMenu";
import { cardMenuActions, conversationMenuActions, documentMenuActions, documentViewerMenuActions } from "../study/studyMenu";
import type { StudyMenuDeps } from "../study/studyMenu";
import {
  buildStudyContext,
  formatPageList,
  selectionFromDocument,
  selectionFromPages,
  selectionFromSheet,
  selectionFromText,
  splitSheets,
  type StudyContextMode,
  type StudySelection,
} from "../study/studySelection";
import { extractPdfPageTexts } from "../study/studyPdfText";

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
  onChange,
  onNotice,
  onPractice,
  compact,
}: {
  data: StudyData;
  query: string;
  onOpenDocument: (documentId: string) => void;
  onOpenSubject: (subjectId: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
  onPractice: (subjectId: string, mode: "due" | "all") => void;
  compact?: boolean;
}) {
  const menu = useStudyMenu();
  const deps: StudyMenuDeps = {
    data,
    menu,
    onChange,
    onNotice,
    openSubject: onOpenSubject,
    openDocument: onOpenDocument,
    openConversation: onOpenConversation,
    openPractice: onPractice,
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
                  {documents.slice(0, 20).map((doc) => {
                    const actions = documentMenuActions(deps, doc);
                    return (
                      <li
                        class="study-doc study-menu-row study-search-row"
                        key={doc.id}
                        onContextMenu={(event: any) => openContext(event, `search:document:${doc.id}`, doc.title, actions)}
                        onKeyDown={(event: any) => onRowKey(event, `search:document:${doc.id}`, doc.title, actions)}
                      >
                        <button class="study-doc-open" type="button" onClick={() => onOpenDocument(doc.id)}>
                          <b>{doc.title}</b>
                          <span class="dim">{excerpt(doc.text) || `${doc.text.length.toLocaleString()} characters`}</span>
                        </button>
                        <StudyMenuTrigger
                          menuKey={`search:document:${doc.id}`}
                          label={doc.title}
                          getRequest={() => ({ title: doc.title, actions })}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            {cards.length > 0 ? (
              <section class="study-section">
                <div class="study-section-head"><h2>Cards</h2><span class="dim">{cards.length}</span></div>
                <ul class="study-docs">
                  {cards.slice(0, 20).map((card) => {
                    const actions = cardMenuActions(deps, card);
                    return (
                      <li
                        class="study-doc study-menu-row study-search-row"
                        key={card.id}
                        onContextMenu={(event: any) => openContext(event, `search:card:${card.id}`, card.front, actions)}
                        onKeyDown={(event: any) => onRowKey(event, `search:card:${card.id}`, card.front, actions)}
                      >
                        <button class="study-doc-open" type="button" onClick={() => onOpenSubject(card.subjectId)}>
                          <b>{card.front}</b>
                          <span class="dim">{card.back.slice(0, 120)}</span>
                        </button>
                        <StudyMenuTrigger
                          menuKey={`search:card:${card.id}`}
                          label={card.front}
                          getRequest={() => ({ title: card.front, actions })}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            {chats.length > 0 ? (
              <section class="study-section">
                <div class="study-section-head"><h2>Chats</h2><span class="dim">{chats.length}</span></div>
                <ul class="study-docs">
                  {chats.slice(0, 20).map((chat) => {
                    const actions = conversationMenuActions(deps, chat);
                    return (
                      <li
                        class="study-doc study-menu-row study-search-row"
                        key={chat.id}
                        onContextMenu={(event: any) => openContext(event, `search:chat:${chat.id}`, chat.title, actions)}
                        onKeyDown={(event: any) => onRowKey(event, `search:chat:${chat.id}`, chat.title, actions)}
                      >
                        <button class="study-doc-open" type="button" onClick={() => onOpenConversation(chat.id)}>
                          <b>{chat.title}</b>
                          <span class="dim">
                            {chat.messages.length === 1 ? "1 message" : `${chat.messages.length} messages`} ·{" "}
                            {excerpt(chat.messages.map((message) => message.text).join(" ")) || new Date(chat.updatedAt).toLocaleDateString()}
                          </span>
                        </button>
                        <StudyMenuTrigger
                          menuKey={`search:chat:${chat.id}`}
                          label={chat.title}
                          getRequest={() => ({ title: chat.title, actions })}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

export function StudyMode(props: {
  onChangeMode: () => void;
  onReturnToCoding: () => void;
  codingActivity: "running" | "approval" | null;
  /** Test/preview hook. Production uses the runtime OS (Android/iOS). */
  mobile?: boolean;
}) {
  const mobile = props.mobile ?? isMobilePlatform();
  // The provider holds only transient menu state. Study data stays in the
  // surface, so menu open/close never writes to the Study record.
  const notice = useRef<((text: string, tone?: "ok" | "warn") => void) | null>(null);
  return (
    <StudyMenuProvider
      mobile={mobile}
      onNotice={(text, tone) => notice.current?.(text, tone ?? "warn")}
    >
      <StudyModeSurface {...props} noticeSink={notice} />
    </StudyMenuProvider>
  );
}

function StudyModeSurface({
  onChangeMode,
  onReturnToCoding,
  codingActivity,
  mobile: mobileOverride,
  noticeSink,
}: {
  onChangeMode: () => void;
  onReturnToCoding: () => void;
  codingActivity: "running" | "approval" | null;
  /** Test/preview hook. Production uses the runtime OS (Android/iOS). */
  mobile?: boolean;
  noticeSink: { current: ((text: string, tone?: "ok" | "warn") => void) | null };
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
  const [practice, setPractice] = useState<{ subjectId: string; all: boolean } | null>(null);
  const menu = useStudyMenu();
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
  const [selection, setSelection] = useState<StudySelection | null>(null);
  const [pageTexts, setPageTexts] = useState<Record<string, Record<number, string>>>({});
  const [composerSeed, setComposerSeed] = useState<{ text: string; token: number } | null>(null);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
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
  noticeSink.current = say;

  const activeSelection = activeDocument && selection && selection.documentId === activeDocument.id ? selection : null;
  const selectionContext = activeDocument && activeSelection
    ? buildStudyContext(activeDocument, activeSelection, pageTexts[activeDocument.id] ?? {})
    : null;

  const clearSelection = () => {
    setSelection(null);
    setRangeOpen(false);
  };

  const setContextMode = (mode: StudyContextMode) => {
    setSelection((current) => (current ? { ...current, contextMode: mode } : current));
  };

  const seedComposer = (text: string) => {
    setRightTab("ask");
    setRightOpen(true);
    setComposerSeed({ text, token: Date.now() + Math.random() });
  };

  const selectPageForContext = (pageNumber: number) => {
    if (!activeDocument || (activeFormat !== "pdf" && !activeIsDeck)) return;
    const existing = activeSelection && (activeSelection.kind === "pages" || activeSelection.kind === "slide")
      ? activeSelection.pages ?? []
      : [];
    const next = existing.includes(pageNumber)
      ? existing.filter((item) => item !== pageNumber)
      : [...existing, pageNumber].sort((a, b) => a - b);
    const nextSelection = selectionFromPages(activeDocument, next);
    if (nextSelection && activeSelection) nextSelection.contextMode = activeSelection.contextMode;
    setSelection(nextSelection);
  };

  const addPageRange = () => {
    if (!activeDocument || (activeFormat !== "pdf" && !activeIsDeck) || activePageCount <= 0) return;
    const from = Math.max(1, Math.min(activePageCount, Math.round(Number(rangeFrom) || page)));
    const to = Math.max(1, Math.min(activePageCount, Math.round(Number(rangeTo) || page)));
    const start = Math.min(from, to);
    const end = Math.max(from, to);
    const existing = activeSelection && (activeSelection.kind === "pages" || activeSelection.kind === "slide")
      ? activeSelection.pages ?? []
      : [];
    const next = [...new Set([...existing, ...Array.from({ length: end - start + 1 }, (_, index) => start + index)])].sort((a, b) => a - b);
    const nextSelection = selectionFromPages(activeDocument, next);
    if (nextSelection && activeSelection) nextSelection.contextMode = activeSelection.contextMode;
    setSelection(nextSelection);
    setRangeOpen(false);
  };

  const selectAllPages = () => {
    if (!activeDocument || activePageCount <= 0) return;
    const nextSelection = selectionFromPages(activeDocument, Array.from({ length: activePageCount }, (_, index) => index + 1));
    if (nextSelection && activeSelection) nextSelection.contextMode = activeSelection.contextMode;
    setSelection(nextSelection);
    setRangeOpen(false);
  };

  const selectSheetForContext = (sheetName: string) => {
    if (!activeDocument) return;
    const sheets = splitSheets(activeDocument.text);
    const text = sheets[sheetName] ?? "";
    const next = selectionFromSheet(activeDocument, sheetName, "", text);
    if (activeSelection) next.contextMode = activeSelection.contextMode;
    setSelection(next);
  };

  const addSelectionToNotes = (text: string) => {
    if (!activeDocument) return;
    const quote = text.trim();
    if (!quote) return;
    update((latest) => {
      const current = latest.documents.find((document) => document.id === activeDocument.id)?.notes ?? "";
      const next = `${current ? `${current}\n\n` : ""}${quote}`.slice(0, MAX_DOCUMENT_NOTES);
      return setDocumentNotes(latest, activeDocument.id, next);
    });
    setRightTab("notes");
    setRightOpen(true);
    say("Added to the document notes.");
  };

  const captureTextSelection = () => {
    if (!activeDocument) return;
    const selected = globalThis.getSelection?.();
    const text = selected?.toString().trim() ?? "";
    if (!text) return;
    const node: any = selected?.anchorNode;
    const element: Element | null = node instanceof Element ? node : node?.parentElement ?? null;
    if (!element?.closest(".study-reader")) return;
    const next = selectionFromText(activeDocument, text, activeFormat === "pdf" || activeIsDeck ? page : undefined);
    if (activeSelection) next.contextMode = activeSelection.contextMode;
    setSelection(next);
  };

  // A selection belongs to one document. Switching tabs or closing the file
  // never carries the old selection to another document.
  useEffect(() => {
    setSelection(null);
    setRangeOpen(false);
  }, [activeDocumentId]);

  useEffect(() => {
    if (!activeDocument) return;
    const onSelectionChange = () => captureTextSelection();
    globalThis.document?.addEventListener("selectionchange", onSelectionChange);
    return () => globalThis.document?.removeEventListener("selectionchange", onSelectionChange);
  }, [activeDocument?.id, page, activeFormat]);

  // A page range can include pages the reader has not shown yet. Extract only
  // those missing pages for the selected PDF context.
  useEffect(() => {
    if (!activeDocument || !activeSelection || activeSelection.kind !== "pages") return;
    if (documentFormat(activeDocument) !== "pdf") return;
    const known = pageTexts[activeDocument.id] ?? {};
    const missing = (activeSelection.pages ?? []).filter((pageNumber) => !known[pageNumber]);
    if (missing.length === 0) return;
    let cancelled = false;
    void extractPdfPageTexts(activeDocument.id, missing)
      .then((extracted) => {
        if (cancelled || Object.keys(extracted).length === 0) return;
        setPageTexts((current) => ({
          ...current,
          [activeDocument.id]: { ...(current[activeDocument.id] ?? {}), ...extracted },
        }));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [activeDocument?.id, activeSelection?.id, activeSelection?.pages?.join(",")]);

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
    const attachmentDocument = mobile
      ? mobileDocument
      : activeDocument && includeDocument
        ? activeDocument
        : null;
    let payload: { title: string; text: string } | null = null;
    if (attachmentDocument) {
      const docFormat = documentFormat(attachmentDocument);
      const selected = selection && selection.documentId === attachmentDocument.id ? selection : null;
      if (selected) {
        let texts = pageTexts[attachmentDocument.id] ?? {};
        if (docFormat === "pdf" && (selected.kind === "pages" || selected.kind === "slide")) {
          const missing = (selected.pages ?? []).filter((pageNumber) => !texts[pageNumber]);
          if (missing.length > 0) {
            try {
              const extracted = await extractPdfPageTexts(attachmentDocument.id, missing);
              texts = { ...texts, ...extracted };
              if (Object.keys(extracted).length > 0) {
                setPageTexts((current) => ({
                  ...current,
                  [attachmentDocument.id]: { ...(current[attachmentDocument.id] ?? {}), ...extracted },
                }));
              }
            } catch {
              // The empty-text check below reports the problem without sending.
            }
          }
        }
        const built = buildStudyContext(attachmentDocument, selected, texts);
        if (!built.text.trim()) {
          say("The selected content has no readable text yet. Open the page or choose another selection.", "warn");
          return;
        }
        payload = { title: built.title, text: built.text };
      } else {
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
    }
    if (!addMessage(conversationId, { role: "user", text: question })) return;
    stopRequestedRef.current = false;
    setSending(true);
    try {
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
  const closeOtherTabs = (documentId: string) => {
    setOpenTabs([documentId]);
    setActiveDocumentId(documentId);
    setView("reader");
  };
  const clearActiveConversation = (conversationId: string) => {
    setActiveConversationId((current) => (current === conversationId ? null : current));
  };
  const handleSubjectRemoved = (subjectId: string) => {
    setLibrarySubjectId((current) => (current === subjectId ? null : current));
    setScopeSubjectId((current) => (current === subjectId ? null : current));
    setPractice((current) => (current?.subjectId === subjectId ? null : current));
  };
  const menuDeps: StudyMenuDeps = {
    data,
    menu,
    onChange: update,
    onNotice: say,
    openSubject,
    openDocument,
    openConversation: mobile ? openMobileConversation : openConversation,
    openPractice,
    onCloseTab: closeTab,
    onCloseOtherTabs: closeOtherTabs,
    onSubjectRemoved: handleSubjectRemoved,
    onDocumentRemoved: closeTab,
    onConversationRemoved: clearActiveConversation,
    onSelectPage: selectPageForContext,
    onSelectSheet: selectSheetForContext,
    onClearSelection: clearSelection,
    onAddNote: addSelectionToNotes,
    onOpenNotes: () => setRightTab("notes"),
  };

  const openDocumentContext = (event: any) => {
    if (!activeDocument) return;
    const target = event.target as Element | null;
    if (!target?.closest?.(".study-page-scroll, .study-deck, .study-book")) return;
    event.preventDefault();
    event.stopPropagation();
    captureTextSelection();
    const selectedNow = globalThis.getSelection?.()?.toString().trim() ?? "";
    const effectiveSelection = selectedNow
      ? selectionFromText(activeDocument, selectedNow, activeFormat === "pdf" || activeIsDeck ? page : undefined)
      : activeSelection;
    if (effectiveSelection && effectiveSelection !== activeSelection) {
      if (activeSelection) effectiveSelection.contextMode = activeSelection.contextMode;
      setSelection(effectiveSelection);
    }
    const actions = documentViewerMenuActions(menuDeps, activeDocument, {
      page,
      selection: effectiveSelection,
      onAsk: (prompt) => seedComposer(prompt),
      onSelectPage: selectPageForContext,
      onSelectSheet: selectSheetForContext,
      onClearSelection: clearSelection,
      onOpenNotes: () => setRightTab("notes"),
    });
    menu.openMenu({
      key: `viewer:${activeDocument.id}`,
      anchor: { x: event.clientX || 0, y: event.clientY || 0 },
      title: activeDocument.title,
      actions,
      returnFocus: globalThis.document?.activeElement as HTMLElement | null,
    });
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
        onPageText={(pageNumber, text) => {
          if (!activeDocument) return;
          setPageTexts((current) => ({
            ...current,
            [activeDocument.id]: { ...(current[activeDocument.id] ?? {}), [pageNumber]: text },
          }));
        }}
        onCellSelection={(cell) => {
          if (!activeDocument) return;
          if (!cell) {
            setSelection((current) => current && current.documentId === activeDocument.id && (current.kind === "range" || current.kind === "sheet") ? null : current);
            return;
          }
          const next = selectionFromSheet(activeDocument, cell.sheet, cell.range, cell.text);
          setSelection((current) => {
            if (current && current.documentId === activeDocument.id) next.contextMode = current.contextMode;
            return next;
          });
        }}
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
            onChange={update}
            onNotice={say}
            onConversationRemoved={clearActiveConversation}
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
            onChange={update}
            onNotice={say}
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
          onChange={update}
          onNotice={say}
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
                onChange={update}
                onNotice={say}
                onPractice={openPractice}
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
              {openDocuments.map((document) => {
                const actions = documentMenuActions(menuDeps, document, {
                  inTab: true,
                  openTabCount: openDocuments.length,
                });
                const menuKey = `tab:${document.id}`;
                return (
                  <div
                    class={`study-doc-tab study-menu-row${document.id === activeDocumentId ? " active" : ""}`}
                    key={document.id}
                    onContextMenu={(event: any) => openContext(event, menuKey, document.title, actions)}
                    onKeyDown={(event: any) => onRowKey(event, menuKey, document.title, actions)}
                  >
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
                    <StudyMenuTrigger
                      menuKey={menuKey}
                      label={`${document.title} tab`}
                      getRequest={() => ({ title: document.title, actions })}
                      class="study-tab-menu-trigger"
                    />
                  </div>
                );
              })}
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
          onScope={setScopeSubjectId}
          onTab={setLeftTab}
          onHome={() => setView("home")}
          onLibrary={() => setView("library")}
          onSearch={() => setView("search")}
          onNewChat={newChat}
          onOpenDocument={openDocument}
          onOpenConversation={openConversation}
          onOpenSubject={openSubject}
          onOpenPractice={openPractice}
          onChange={update}
          onNotice={say}
          onConversationRemoved={clearActiveConversation}
          onSubjectRemoved={handleSubjectRemoved}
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
                onChange={update}
                onNotice={say}
                onPractice={openPractice}
              />
            </div>
          ) : null}

          {view === "reader" ? (
            <div
              class="study-reader"
              onContextMenu={openDocumentContext}
              onMouseUp={captureTextSelection}
              onKeyUp={captureTextSelection}
            >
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
                    {activeDocument && (activeFormat === "pdf" || activeIsDeck) && activePageCount > 0 ? (
                      <div class="study-page-select" role="group" aria-label="Select pages for AI context">
                        <button
                          type="button"
                          class={`study-page-select-btn${activeSelection && (activeSelection.kind === "pages" || activeSelection.kind === "slide") ? " active" : ""}`}
                          aria-label={`Select current ${activeIsDeck ? "slide" : "page"} for AI context`}
                          aria-pressed={Boolean(activeSelection && (activeSelection.kind === "pages" || activeSelection.kind === "slide") && (activeSelection.pages ?? []).includes(page))}
                          title={`Add the current ${activeIsDeck ? "slide" : "page"} to the AI context`}
                          onClick={() => selectPageForContext(page)}
                        >
                          <Icon name="check" size={14} />
                          <span>{activeIsDeck ? "Select slide" : "Select page"}</span>
                        </button>
                        <button
                          type="button"
                          class="study-page-select-btn"
                          aria-label={`Select a ${activeIsDeck ? "slide" : "page"} range for AI context`}
                          aria-expanded={rangeOpen}
                          onClick={() => setRangeOpen((open) => !open)}
                        >
                          <Icon name="layers" size={14} />
                          <span>Range</span>
                        </button>
                        {rangeOpen ? (
                          <div class="study-page-range" role="group" aria-label={`${activeIsDeck ? "Slide" : "Page"} range`}>
                            <label>
                              <span>From</span>
                              <input
                                type="number"
                                min={1}
                                max={activePageCount}
                                value={rangeFrom}
                                placeholder={String(page)}
                                onInput={(event: any) => setRangeFrom(event.currentTarget.value)}
                              />
                            </label>
                            <label>
                              <span>To</span>
                              <input
                                type="number"
                                min={1}
                                max={activePageCount}
                                value={rangeTo}
                                placeholder={String(page)}
                                onInput={(event: any) => setRangeTo(event.currentTarget.value)}
                              />
                            </label>
                            <button type="button" class="study-primary" onClick={addPageRange}>Add range</button>
                            <button type="button" class="ghost" onClick={selectAllPages}>All</button>
                            <button type="button" class="ghost" onClick={clearSelection}>Clear</button>
                          </div>
                        ) : null}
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
            selection={activeSelection}
            contextChars={selectionContext?.chars ?? 0}
            onClearSelection={clearSelection}
            onContextMode={setContextMode}
            seed={composerSeed}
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
            onOpenSubject={openSubject}
            onOpenSettings={() => setState({ settingsOpen: true })}
            onRefreshProviders={() => void refreshProviders()}
            onChange={update}
            onNotice={say}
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
